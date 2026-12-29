import express from "express";
import mongoose from "mongoose";

export function createApp() {
  const app = express();

  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      success: true,
      data: {
        status: "ok",
        db: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
      },
    });
  });

  return app;
}
