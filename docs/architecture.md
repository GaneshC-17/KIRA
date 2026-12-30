# KIRA — System Architecture & Engineering Decisions

## 1. High-Level System Architecture

```mermaid
flowchart LR
  subgraph Client["React + Vite Client (Leaflet + Socket.IO)"]
    SOS["Victim SOS (/sos)"]
    DISP["Responder Dispatch (/dispatch)"]
    COMM["Commuter Alerts (/commuter)"]
    FAM["Family Track (/track/:token)"]
  end

  subgraph Server["Node.js + Express + Socket.IO Server"]
    MW["Helmet · CORS · Rate Limit · Zod · HTTP-Only JWT Auth"]
    REST["REST Controllers & Routes"]
    SOCK["Socket.IO Server (Rooms & Presence)"]
    subgraph Services["Domain Services"]
      FSM["incidentFsm.js"]
      DISP_SVC["dispatchService.js"]
      CORR["corridorService.js"]
      ROUTE["routeService.js"]
      NOTIF["notificationAdapter.js"]
      SIM["simulatorService.js"]
    end
  end

  DB[("MongoDB\n(2dsphere · unique · TTL)")]
  OSRM["OSRM Public API\n(3s timeout + fallback)"]

  SOS & DISP & COMM & FAM <-->|"REST (Cookie Auth)"| MW
  MW --> REST
  SOS & DISP & COMM & FAM <-->|"WebSockets"| SOCK

  REST --> DISP_SVC & FSM & CORR & NOTIF & SIM
  SIM --> DISP_SVC & CORR
  DISP_SVC --> FSM & ROUTE & NOTIF
  ROUTE -->|"Driving geometry"| OSRM
  DISP_SVC & CORR & NOTIF & SOCK --> DB
```

---

## 2. Incident Finite State Machine (FSM)

All incident status changes pass through `server/src/services/incidentFsm.js`. Any transition outside this graph is rejected with **`409 INVALID_TRANSITION`**.

```mermaid
stateDiagram-v2
  [*] --> ACTIVE: POST /api/incidents (Idempotency-Key)
  ACTIVE --> DISPATCHED: Atomic Accept Lock
  ACTIVE --> CANCELLED: Reporter cancels
  DISPATCHED --> EN_ROUTE_TO_SCENE: Responder / Simulator starts
  DISPATCHED --> ACTIVE: Released / Reassigned
  DISPATCHED --> CANCELLED: Reporter cancels
  EN_ROUTE_TO_SCENE --> PATIENT_PICKED_UP: Reached accident scene
  EN_ROUTE_TO_SCENE --> ACTIVE: Released / Reassigned
  PATIENT_PICKED_UP --> EN_ROUTE_TO_HOSPITAL: Departing to hospital
  EN_ROUTE_TO_HOSPITAL --> RESOLVED: Arrived at hospital
  RESOLVED --> [*]
  CANCELLED --> [*]
```

Terminal states (`RESOLVED`, `CANCELLED`) automatically free the assigned ambulance (`status: "AVAILABLE"`, `activeIncidentId: null`), stop any running simulation timer, and emit `corridor:clear` to previously alerted commuter sockets.

---

## 3. Core Data Model & Indexes

| Collection | Purpose | Key Indexes |
| :--- | :--- | :--- |
| `users` | Auth & emergency contacts | `{ email: 1 }` unique |
| `ambulances` | Fleet location & availability | `{ location: "2dsphere" }`, `{ status: 1 }`, `{ responderId: 1 }` |
| `hospitals` | Emergency hospitals & bed counts | `{ location: "2dsphere" }` |
| `incidents` | SOS events, routes, FSM timeline | `{ location: "2dsphere" }`, `{ idempotencyKey: 1 }` unique, `{ trackingToken: 1 }` unique, `{ status: 1, createdAt: -1 }` |
| `commuterpresences` | Active driver socket positions | `{ socketId: 1 }` unique, `{ location: "2dsphere" }`, `{ updatedAt: 1 }` TTL (300s) |
| `notificationlogs` | Audit trail for external adapters | `{ incidentId: 1, createdAt: -1 }` |

---

## 4. Key Engineering Decisions & Trade-Offs

### 4.1 Atomic Conditional Updates Over Distributed Locks
- **Decision:** `acceptIncident` reserves the ambulance with `Ambulance.findOneAndUpdate({ _id, status: "AVAILABLE" }, ...)` and locks the incident with `Incident.findOneAndUpdate({ _id, status: "ACTIVE", assignedAmbulanceId: null }, ...)`, rolling back the ambulance if the race is lost.
- **Why:** Guarantees zero double-dispatch under concurrent requests without introducing Redis/Redlock infrastructure on a pure MERN stack. Proven by `tests/concurrency.test.js` (**20 parallel accepts → 1 × `200`, 19 × `409`**).

### 4.2 Idempotent SOS Creation
- **Decision:** `POST /api/incidents` requires an `Idempotency-Key` header backed by a unique MongoDB index. Duplicate keys (sequential or concurrent `11000` race) re-fetch and return the existing incident with `200 { replayed: true }`.
- **Why:** Flaky mobile networks during emergencies commonly retry POST requests; idempotency prevents duplicate dispatches.

### 4.3 GeoJSON `[lng, lat]` vs Leaflet `[lat, lng]` Invariant
- **Decision:** Backend APIs and MongoDB GeoJSON strictly use `[longitude, latitude]`. The frontend centralizes conversion in `client/src/utils/geo.js` (`toLeaflet` / `toGeoJson`).
- **Why:** Eliminates silent hemisphere/ocean plotting bugs across maps, routes, and geofence circles.

### 4.4 Leaflet + OpenStreetMap + OSRM Fallback
- **Decision:** Free OpenStreetMap tiles and public OSRM routing with a `3s` `AbortController` timeout and deterministic 25-point linear interpolation fallback (`NODE_ENV === "test"` uses fallback directly).
- **Why:** Zero paid API key barrier so any reviewer can clone and run the full app immediately.

### 4.5 Honest External Adapter Boundary
- **Decision:** `notificationAdapter.js` persists `FAMILY_SMS`, `POLICE_CAD`, `HOSPITAL_ALERT`, and `COMMUTER_PUSH` attempts with `status: "SIMULATED"`.
- **Why:** Real SMS billing (Twilio/SNS) and authorized `112` CAD endpoints cannot be called safely from a local assessment. Keeping a clean adapter interface makes production swap-in straightforward.

### 4.6 In-Memory Simulation Timers (MVP Trade-Off)
- **Decision:** `simulatorService.js` tracks active simulation intervals in a `Map<incidentId, state>` with an `isTicking` overlap guard and cleans up on stop, resolution, cancellation, and `SIGINT`/`SIGTERM`.
- **Production path:** For multi-instance horizontal scaling, move simulation ticks and socket fan-out to a Redis adapter + job queue (e.g., BullMQ).

### 4.7 HTTP-Only Cookie Auth & Multi-Role Demo Note
- **Decision:** JWTs are stored exclusively in `HttpOnly`, `SameSite` cookies (`gc_token`), never in `localStorage`.
- **Trade-off:** Protects against XSS. Because tabs in the same browser share one cookie jar, demonstrating multiple authenticated roles simultaneously uses separate browser windows/profiles (Normal, Incognito, secondary browser).

---

## 5. v1 MVP → v2 City-Scale Evolution

Where this single-node MERN MVP breaks at city scale (e.g., 100k concurrent drivers, 500 ambulances, flaky 3G networks) and the exact architecture required to fix each bottleneck:

| Bottleneck in v1 MVP | Failure Mode at Scale | v2 Production Architecture |
| :--- | :--- | :--- |
| **Single-node state (`Map` + local Socket.IO)** | Multi-instance split-brain: responder on Node A, commuter on Node B misses `corridor:alert` | `@socket.io/redis-adapter` (Redis Pub/Sub) + stateless BullMQ workers |
| **Hot commuter GPS in MongoDB `2dsphere`** | 100k drivers × 1 ping / 3s = ~33k writes/sec causing index churn & write amplification | **Redis GEO** (`GEOADD` / `GEOSEARCH`) with TTLs in RAM; MongoDB stores durable entities only |
| **Multi-step writes without transaction** | Process crash (`SIGKILL`/OOM) between ambulance claim, incident lock & route save leaves stuck `BUSY` unit or empty route | MongoDB multi-document transaction (`session.withTransaction`) + reconciliation sweeper |
| **Circular 600m corridor radius** | Alerts drivers *behind* the ambulance & on parallel streets; misses fast traffic > 1 km ahead | Predictive **directional corridor polygon** along the next 1–1.5 km of route matching driver heading |
| **Inline external notification dispatch** | Slow/failing Twilio or `112` CAD APIs block SOS creation or silently drop life-critical alerts | **Transactional Outbox Pattern** + async retry worker (exponential backoff, idempotency, DLQ) |
| **Unordered telemetry overwrites** | Delayed 3G GPS packet causes ambulance marker to jump backward | Monotonic `seq` / client `timestamp` with conditional update (`locationUpdatedAt < incomingTs`) |
| **Access-line logging only (`morgan`)** | Blind to emergency-critical latency and reliability regressions | Structured logs (`pino`) + domain SLO metrics (SOS-to-Dispatch p95, `409` conflict rate, OSRM fallback rate, fan-out latency) |
