# KIRA

**Real-time emergency dispatch & geofenced ambulance corridor system built on MERN + Socket.IO.**

KIRA models the core distributed-systems challenges behind emergency response: **idempotent SOS ingestion**, **double-dispatch prevention under concurrency**, **strict server-side state transitions**, **geospatial nearest-match & corridor geofencing**, and **real-time route telemetry** from accident scene to destination hospital—with zero paid external APIs.

---

## System Design Overview

```mermaid
flowchart LR
  subgraph Clients["React + Vite + Leaflet Clients"]
    SOS["/sos\nVictim"]
    DISP["/dispatch\nResponder"]
    COMM["/commuter\nDriver Pin"]
    FAM["/track/:token\nPublic Feed"]
  end

  subgraph API["Node.js + Express + Socket.IO"]
    SEC["Helmet · CORS · Rate Limit\nZod · HttpOnly JWT RBAC"]
    HTTP["REST API"]
    WS["Socket.IO\n(Geofenced Rooms)"]
    CORE["FSM · Atomic Dispatch · Corridor\nOSRM Route Fallback · Simulator"]
    ADAPT["Notification Adapter\n(SIMULATED)"]
  end

  DB[("MongoDB\n2dsphere · unique · TTL")]
  OSRM["OSRM Public API\n(3s timeout)"]

  SOS & DISP & COMM & FAM <-->|"REST (Cookie Auth)"| SEC
  SEC --> HTTP
  SOS & DISP & COMM & FAM <-->|"WebSockets"| WS
  HTTP --> CORE --> ADAPT
  CORE --> WS
  CORE -->|"Driving Geometry"| OSRM
  CORE & WS & ADAPT --> DB
```

Full diagrams (including the FSM graph and trade-off notes) live in **[docs/architecture.md](docs/architecture.md)**.

---

## Core Engineering Invariants

| Invariant | How It's Enforced | Proof |
| :--- | :--- | :--- |
| **Zero Double-Dispatch** | Two-step atomic reservation: `Ambulance.findOneAndUpdate({ _id, status: "AVAILABLE" })` → `Incident.findOneAndUpdate({ _id, status: "ACTIVE", assignedAmbulanceId: null })` with automatic ambulance rollback on race loss. | `tests/concurrency.test.js` (**20 parallel accepts → 1×`200`, 19×`409`**) |
| **Idempotent SOS Ingestion** | Required `Idempotency-Key` header backed by a unique MongoDB index. Sequential and concurrent duplicate keys (`11000` race) re-fetch and return `200 { replayed: true }` with the original `_id`. | `tests/idempotency.test.js` (**5 parallel identical keys → 1 doc, 0 `500`s**) |
| **Strict Incident FSM** | `incidentFsm.js` guards every transition via conditional `findOneAndUpdate({ _id, status: current })`. Illegal jumps return `409 INVALID_TRANSITION`. Terminal states free the ambulance and clear alerts. | `tests/fsm.test.js` |
| **Scoped Geofence Fan-Out** | Corridor alerts never broadcast globally. `corridorService.js` queries MongoDB `$near` + Haversine/polyline checks and emits strictly via `io.to(socketId).emit(...)`, sending `corridor:clear` when a driver exits. | `tests/geofence.test.js` |
| **Coordinate Order Contract** | Backend & MongoDB GeoJSON strictly use **`[lng, lat]`**. Leaflet strictly uses **`[lat, lng]`**. Conversion is isolated in `client/src/utils/geo.js` (`toLeaflet` / `toGeoJson`). | Centralized helper |
| **Resilient Routing** | OSRM driving geometry requests time out at `3000ms` via `AbortController` and deterministically fall back to 25-point linear interpolation (`NODE_ENV=test` uses fallback directly). | `routeService.js` |

---

## Incident State Machine

```text
ACTIVE ──► DISPATCHED ──► EN_ROUTE_TO_SCENE ──► PATIENT_PICKED_UP ──► EN_ROUTE_TO_HOSPITAL ──► RESOLVED
  │             │                  │
  └─► CANCELLED ├─► ACTIVE         └─► ACTIVE  (release / reassign)
                └─► CANCELLED
```

- `RESOLVED` and `CANCELLED` are terminal: assigned ambulance returns to `AVAILABLE`, active simulator interval stops, and previously alerted sockets receive `corridor:clear`.
- Victims may only cancel their own incident; responders may only transition their assigned incident; commuters are read-only (`403 Forbidden`).

---

## Data Model & Indexing Strategy

| Collection | Key Indexes | Design Rationale |
| :--- | :--- | :--- |
| `users` | `{ email: 1 }` unique | `passwordHash` excluded by default (`select: false`) |
| `ambulances` | `{ location: "2dsphere" }`, `{ status: 1 }`, `{ responderId: 1 }` | Fast nearest-unit lookups & atomic availability claims |
| `hospitals` | `{ location: "2dsphere" }`, `{ name: 1 }` unique | `$near` hospital selection at dispatch time |
| `incidents` | `{ location: "2dsphere" }`, `{ idempotencyKey: 1 }` unique, `{ trackingToken: 1 }` unique, `{ status: 1, createdAt: -1 }` | Prevents duplicate SOS creation; supports active board & public lookup |
| `commuterpresences` | `{ socketId: 1 }` unique, `{ location: "2dsphere" }`, `{ updatedAt: 1 }` **TTL (300s)** | Auto-expires stale driver sockets without manual cron cleanup |
| `notificationlogs` | `{ incidentId: 1, createdAt: -1 }` | Append-only audit log for adapter calls (`FAMILY_SMS`, `POLICE_CAD`, `HOSPITAL_ALERT`, `COMMUTER_PUSH`) |

---

## API & Real-Time Contracts

### REST Endpoints
| Method | Path | Auth | Behavior |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server + MongoDB connectivity check |
| `POST` | `/api/auth/register` / `login` / `logout` | Public | Issues/clears `HttpOnly` JWT cookie (`gc_token`) |
| `GET` | `/api/auth/me` | Auth | Hydrates user + linked ambulance (responders) |
| `POST` | `/api/incidents` | Auth + `Idempotency-Key` | Creates `ACTIVE` incident (`201`) or replays (`200`), logs adapter alerts |
| `GET` | `/api/incidents/active` | Auth | Active incidents (optional `$near` via `?lng&lat&radiusKm`) |
| `GET` | `/api/incidents/track/:token` | Public | Read-only family snapshot (no private emails/phones) |
| `GET` | `/api/incidents/:id` | Auth | Incident detail populated with unit & hospital |
| `POST` | `/api/incidents/:id/accept` | `responder` | Atomic reservation + lock (`200` winner / `409` race loss) |
| `PATCH` | `/api/incidents/:id/status` | Auth (role-scoped) | FSM-validated transition (`409` on illegal jump) |
| `POST` | `/api/incidents/:id/simulate` | `responder` | `{ action: "start" \| "stop" }` GPS telemetry simulator |
| `GET` | `/api/incidents/:id/notifications` | Auth | Adapter dispatch audit trail |
| `GET` | `/api/hospitals/nearest` | Public | Nearest hospitals via `$near` |
| `POST` | `/api/commuters/location` | Public | Upserts `CommuterPresence` coordinate |

### Socket.IO Events
| Event | Direction | Scope |
| :--- | :--- | :--- |
| `commuter:location` | Client → Server | Upserts driver `[lng, lat]` in `CommuterPresence` |
| `incident:subscribe` / `unsubscribe` | Client → Server | Joins/leaves room `incident:<id>` |
| `incident:created` / `incident:updated` | Server → Clients | Live board & timeline synchronization |
| `ambulance:moved` | Server → `incident:<id>` | Streams `{ phase, location, progress, etaSeconds }` |
| `corridor:alert` / `corridor:clear` | Server → **Geofenced sockets only** | Targeted proximity warnings & exit clears |

---

## Security & Failure-Mode Design

- **Auth:** JWT signed with `HS256` stored strictly in `HttpOnly`, `SameSite` cookies (`gc_token`), never in `localStorage`. Generic `401` messages prevent email enumeration.
- **Validation:** Every body, query, and ObjectId param passes Zod validation middleware (`400 VALIDATION_ERROR`). Mongoose `CastError` (`400`), `11000` (`409`), and JWT errors (`401`) normalize to a single JSON error envelope `{ success: false, error: { code, message, details? } }`.
- **Hardening:** `helmet`, credentialed `cors`, `100kb` JSON body limit, rate limiting on `/api/auth` and `POST /api/incidents`, graceful shutdown clearing simulation timers & DB sockets.
- **Simulator Concurrency:** `isTicking` re-entrancy guard prevents overlapping `setInterval` ticks during slow DB writes.

---

## Local Setup

```bash
git clone https://github.com/GaneshC-17/KIRA.git
cd KIRA

npm install
npm --prefix server install
npm --prefix client install
```

Create `server/.env` and `client/.env` from `.env.example` (set `MONGO_URI` to MongoDB Atlas, local MongoDB, or start Docker with `npm run db:up`).

```bash
npm run seed          # Idempotent: 3 Bengaluru hospitals, 4 users, 2 ambulances
npm run dev:server    # http://localhost:5000
npm run dev:client    # http://localhost:5173
```

**Seeded Demo Accounts** (password: `Demo@1234`): `victim@demo.com` · `responder1@demo.com` · `responder2@demo.com` · `commuter@demo.com`.

> **Testing all 3 roles simultaneously:** Because auth uses `HttpOnly` cookies, tabs in one browser share a cookie jar. Open **Normal** (Victim `/sos`), **Incognito** (Responder `/dispatch`), and a **second browser/Guest profile** (Commuter `/commuter`). `/track/:token` is public and works anywhere.

---

## Verification & Quality

```bash
npm test              # Vitest + Supertest + mongodb-memory-server
npm run lint          # ESLint (0 errors, 0 warnings)
npm run format:check  # Prettier verification
npm run build         # Vite production bundle
```

Latest automated test run:
```text
 ✓ tests/concurrency.test.js (1) 2894ms
 ✓ tests/fsm.test.js (3)
 ✓ tests/geofence.test.js (3)
 ✓ tests/idempotency.test.js (3) 1552ms

 Test Files  4 passed (4)
      Tests  10 passed (10)
```

---

## Known Limitations & Scaling Path

| Current MVP Boundary | Production Architecture |
| :--- | :--- |
| Manual SOS / simulated impact trigger | Native mobile app (Kotlin/Swift) reading background accelerometer/gyroscope telemetry |
| `notificationAdapter.js` runs in `SIMULATED` mode | Plug-in providers for Twilio/SNS SMS and authorized `112` CAD dispatch APIs |
| In-memory simulation timer `Map` | Redis-backed Socket.IO adapter + BullMQ worker queue for horizontal multi-instance scaling |
| Single-node `HttpOnly` cookie session | Refresh-token rotation + Redis session revocation list |
| Public OSRM routing endpoint | Self-hosted OSRM/Valhalla instance with live traffic edge weights |

---

## Screenshots / Demo

> *(Add live demo URL, 60–90s recording, or screenshots here.)*

---


