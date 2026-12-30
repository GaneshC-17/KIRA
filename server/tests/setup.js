import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { connectDB, disconnectDB } from "../src/config/db.js";
import { User } from "../src/models/User.js";
import { Ambulance } from "../src/models/Ambulance.js";
import { Hospital } from "../src/models/Hospital.js";
import { Incident } from "../src/models/Incident.js";
import { CommuterPresence } from "../src/models/CommuterPresence.js";
import { NotificationLog } from "../src/models/NotificationLog.js";
import { OutboxEvent } from "../src/models/OutboxEvent.js";

let mongoServer;

export async function setupTestDB() {
  mongoServer = await MongoMemoryServer.create();
  await connectDB(mongoServer.getUri());

  await Promise.all([
    User.syncIndexes(),
    Ambulance.syncIndexes(),
    Hospital.syncIndexes(),
    Incident.syncIndexes(),
    CommuterPresence.syncIndexes(),
    NotificationLog.syncIndexes(),
    OutboxEvent.syncIndexes(),
  ]);
}

export async function clearTestDB() {
  await Promise.all([
    User.deleteMany({}),
    Ambulance.deleteMany({}),
    Hospital.deleteMany({}),
    Incident.deleteMany({}),
    CommuterPresence.deleteMany({}),
    NotificationLog.deleteMany({}),
    OutboxEvent.deleteMany({}),
  ]);
}

export async function teardownTestDB() {
  await disconnectDB();
  if (mongoServer) {
    await mongoServer.stop();
  }
}

export async function createAuthAgent(
  app,
  { name, email, role = "victim", password = "TestPassword@123", emergencyContacts = [] }
) {
  const agent = request.agent(app);

  // Responders cannot self-register publicly — provision directly like an admin/seed
  if (role === "responder") {
    const passwordHash = await bcrypt.hash(password, 10);
    await User.create({
      name,
      email: email.toLowerCase(),
      passwordHash,
      role: "responder",
      emergencyContacts,
    });
    const loginRes = await agent.post("/api/auth/login").send({ email, password });
    if (loginRes.status !== 200) {
      throw new Error(
        `Failed to login responder agent (${email}): ${loginRes.status} ${JSON.stringify(loginRes.body)}`
      );
    }
    return { agent, user: loginRes.body.data.user };
  }

  const res = await agent.post("/api/auth/register").send({
    name,
    email,
    password,
    role,
    emergencyContacts,
  });

  if (res.status !== 201) {
    throw new Error(
      `Failed to create auth agent (${email}): ${res.status} ${JSON.stringify(res.body)}`
    );
  }

  return { agent, user: res.body.data.user };
}
