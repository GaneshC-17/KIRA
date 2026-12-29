import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const isTest = process.env.NODE_ENV === "test";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  MONGO_URI: isTest
    ? z.string().default("mongodb://127.0.0.1:27017/kira_test")
    : z.string().min(1, "MONGO_URI is required"),
  JWT_SECRET: isTest
    ? z.string().min(16).default("test_jwt_secret_for_vitest_runs_only")
    : z.string().min(16, "JWT_SECRET must be at least 16 characters"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  OSRM_BASE_URL: z.string().url().default("https://router.project-osrm.org"),
  SIMULATION_TICK_MS: z.coerce.number().int().min(100).default(800),
  CORRIDOR_RADIUS_METERS: z.coerce.number().int().min(50).default(600),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
