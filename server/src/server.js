import http from "http";
import { env } from "./config/env.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { createApp } from "./app.js";
import { initSocketServer } from "./sockets/socketServer.js";
import { stopAllSimulations } from "./services/simulatorService.js";
import { startOutboxWorker, stopOutboxWorker } from "./services/outboxWorker.js";
import {
  startReconciliationSweeper,
  stopReconciliationSweeper,
} from "./services/reconciliationService.js";

async function bootstrap() {
  await connectDB();

  const app = createApp();
  const httpServer = http.createServer(app);
  const io = initSocketServer(httpServer);

  startOutboxWorker();
  startReconciliationSweeper();

  httpServer.listen(env.PORT, () => {
    console.log(`KIRA server listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal) => {
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);
    stopAllSimulations(io);
    stopOutboxWorker();
    stopReconciliationSweeper();
    httpServer.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

bootstrap().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
