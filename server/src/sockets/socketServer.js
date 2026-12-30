import jwt from "jsonwebtoken";
import { Server } from "socket.io";
import { env } from "../config/env.js";
import { COOKIE_NAME } from "../middleware/auth.js";
import { CommuterPresence } from "../models/CommuterPresence.js";
import { isValidLngLat, toGeoJsonPoint } from "../utils/geoUtils.js";
import { coordToCellId, isValidCellId } from "../utils/gridCell.js";

let ioInstance = null;
const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

export function getIO() {
  return ioInstance;
}

function parseCookieHeader(header = "") {
  const result = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

export function initSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    },
  });

  // Optional handshake auth: attaches user identity & joins responders room if valid cookie exists
  io.use((socket, next) => {
    try {
      const cookies = parseCookieHeader(socket.handshake.headers?.cookie || "");
      const token = cookies[COOKIE_NAME];
      if (token) {
        const payload = jwt.verify(token, env.JWT_SECRET);
        socket.data.user = { id: payload.sub, role: payload.role };
      }
    } catch {
      // Public tracking links remain accessible without auth
      socket.data.user = null;
    }
    next();
  });

  io.on("connection", (socket) => {
    if (socket.data.user?.role === "responder") {
      socket.join("responders");
    }

    const joinCellRoom = (nextCellId) => {
      if (!isValidCellId(nextCellId)) return;
      const prevCellId = socket.data.cellId;
      if (prevCellId === nextCellId) return;
      if (prevCellId) {
        socket.leave(prevCellId);
      }
      socket.join(nextCellId);
      socket.data.cellId = nextCellId;
    };

    // O(cells) zero-DB-write subscription: client joins its ~165m grid square room
    socket.on("cell:subscribe", (payload) => {
      if (payload?.cellId && isValidCellId(payload.cellId)) {
        joinCellRoom(payload.cellId);
        return;
      }
      const lng = Number(payload?.lng);
      const lat = Number(payload?.lat);
      if (isValidLngLat([lng, lat])) {
        joinCellRoom(coordToCellId([lng, lat]));
      }
    });

    socket.on("commuter:location", async (payload) => {
      try {
        const lng = Number(payload?.lng);
        const lat = Number(payload?.lat);
        if (!isValidLngLat([lng, lat])) return;

        // Always keep socket subscribed to its O(cells) grid room
        joinCellRoom(coordToCellId([lng, lat]));

        await CommuterPresence.findOneAndUpdate(
          { socketId: socket.id },
          {
            $set: {
              userId: socket.data.user?.id || null,
              location: toGeoJsonPoint(lng, lat),
              updatedAt: new Date(),
            },
          },
          { upsert: true, new: true, runValidators: true }
        );
      } catch (err) {
        if (env.NODE_ENV !== "test") {
          console.error("[SOCKET] commuter:location error:", err.message);
        }
      }
    });

    socket.on("incident:subscribe", (payload) => {
      const incidentId = payload?.incidentId;
      if (typeof incidentId === "string" && OBJECT_ID_RE.test(incidentId)) {
        socket.join(`incident:${incidentId}`);
      }
    });

    socket.on("incident:unsubscribe", (payload) => {
      const incidentId = payload?.incidentId;
      if (typeof incidentId === "string" && OBJECT_ID_RE.test(incidentId)) {
        socket.leave(`incident:${incidentId}`);
      }
    });

    socket.on("disconnect", () => {
      CommuterPresence.deleteOne({ socketId: socket.id }).catch(() => {});
    });
  });

  ioInstance = io;
  return io;
}
