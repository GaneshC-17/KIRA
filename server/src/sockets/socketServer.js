import { Server } from "socket.io";
import { env } from "../config/env.js";
import { CommuterPresence } from "../models/CommuterPresence.js";
import { isValidLngLat, toGeoJsonPoint } from "../utils/geoUtils.js";

let ioInstance = null;

export function getIO() {
  return ioInstance;
}

export function initSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    },
  });

  io.on("connection", (socket) => {
    socket.on("commuter:location", async (payload) => {
      try {
        const lng = Number(payload?.lng);
        const lat = Number(payload?.lat);
        if (!isValidLngLat([lng, lat])) return;

        await CommuterPresence.findOneAndUpdate(
          { socketId: socket.id },
          {
            $set: {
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
      if (typeof incidentId === "string" && incidentId.length > 0) {
        socket.join(`incident:${incidentId}`);
      }
    });

    socket.on("incident:unsubscribe", (payload) => {
      const incidentId = payload?.incidentId;
      if (typeof incidentId === "string" && incidentId.length > 0) {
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
