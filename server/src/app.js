import crypto from "crypto";
import express from "express";
import mongoose from "mongoose";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import { env } from "./config/env.js";
import { OutboxEvent } from "./models/OutboxEvent.js";
import { metrics } from "./services/metricsService.js";
import authRoutes from "./routes/authRoutes.js";
import incidentRoutes from "./routes/incidentRoutes.js";
import hospitalRoutes from "./routes/hospitalRoutes.js";
import commuterRoutes from "./routes/commuterRoutes.js";
import corridorRoutes from "./routes/corridorRoutes.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    })
  );
  app.use((req, res, next) => {
    const reqId = req.header("X-Request-Id") || crypto.randomUUID();
    req.id = reqId;
    res.setHeader("X-Request-Id", reqId);
    next();
  });
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  if (env.NODE_ENV !== "test") {
    app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev"));
  }

  if (env.NODE_ENV !== "test") {
    const authLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: {
          code: "RATE_LIMITED",
          message: "Too many auth requests. Please try again later.",
        },
      },
    });
    app.use("/api/auth", authLimiter);

    const sosLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 20,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: {
          code: "RATE_LIMITED",
          message: "Too many SOS requests. Please try again shortly.",
        },
      },
    });
    app.post("/api/incidents", sosLimiter);
  }

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      success: true,
      data: {
        status: "ok",
        db: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
      },
    });
  });

  app.get("/api/metrics", async (_req, res, next) => {
    try {
      const [pending, processing, completed, deadLetter] =
        mongoose.connection.readyState === 1
          ? await Promise.all([
              OutboxEvent.countDocuments({ status: "PENDING" }),
              OutboxEvent.countDocuments({ status: "PROCESSING" }),
              OutboxEvent.countDocuments({ status: "COMPLETED" }),
              OutboxEvent.countDocuments({ status: "DEAD_LETTER" }),
            ])
          : [0, 0, 0, 0];

      res.status(200).json({
        success: true,
        data: {
          ...metrics.snapshot(),
          outbox: { pending, processing, completed, deadLetter },
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/incidents", incidentRoutes);
  app.use("/api/hospitals", hospitalRoutes);
  app.use("/api/commuters", commuterRoutes);
  app.use("/api/corridors", corridorRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
