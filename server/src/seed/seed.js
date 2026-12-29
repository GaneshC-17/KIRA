import bcrypt from "bcryptjs";
import { connectDB, disconnectDB } from "../config/db.js";
import { User } from "../models/User.js";
import { Hospital } from "../models/Hospital.js";
import { Ambulance } from "../models/Ambulance.js";
import { Incident } from "../models/Incident.js";
import { CommuterPresence } from "../models/CommuterPresence.js";
import { NotificationLog } from "../models/NotificationLog.js";
import { toGeoJsonPoint } from "../utils/geoUtils.js";

const DEMO_PASSWORD = "Demo@1234";

const HOSPITALS = [
  {
    name: "Victoria Hospital",
    address: "Fort, K.R. Market, Bengaluru",
    availableBeds: 12,
    emergencyPhone: "108",
    location: toGeoJsonPoint(77.5738, 12.9634),
  },
  {
    name: "Manipal Hospital (Old Airport Rd)",
    address: "98 HAL Old Airport Rd, Bengaluru",
    availableBeds: 8,
    emergencyPhone: "108",
    location: toGeoJsonPoint(77.6486, 12.9592),
  },
  {
    name: "St. John's Medical College Hospital",
    address: "Sarjapur Road, Koramangala, Bengaluru",
    availableBeds: 15,
    emergencyPhone: "108",
    location: toGeoJsonPoint(77.6203, 12.9298),
  },
];

async function seed() {
  let exitCode = 0;
  try {
    await connectDB();

    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

    const demoUsers = [
      {
        name: "Arjun Rao",
        email: "victim@demo.com",
        role: "victim",
        phone: "+91-9876543210",
        emergencyContacts: [
          { name: "Ananya Rao", phone: "+91-9876543211", relation: "Sister" },
          { name: "Ramesh Rao", phone: "+91-9876543212", relation: "Father" },
        ],
      },
      {
        name: "Dr. Meera Nair",
        email: "responder1@demo.com",
        role: "responder",
        phone: "+91-9876500101",
        emergencyContacts: [],
      },
      {
        name: "Karthik Gowda",
        email: "responder2@demo.com",
        role: "responder",
        phone: "+91-9876500102",
        emergencyContacts: [],
      },
      {
        name: "Priya Menon",
        email: "commuter@demo.com",
        role: "commuter",
        phone: "+91-9876500201",
        emergencyContacts: [],
      },
    ];

    const usersByEmail = {};
    for (const u of demoUsers) {
      const doc = await User.findOneAndUpdate(
        { email: u.email },
        {
          $set: {
            name: u.name,
            role: u.role,
            phone: u.phone,
            emergencyContacts: u.emergencyContacts,
            passwordHash,
          },
        },
        { upsert: true, new: true, runValidators: true }
      );
      usersByEmail[u.email] = doc;
    }

    for (const h of HOSPITALS) {
      await Hospital.findOneAndUpdate(
        { name: h.name },
        { $set: h },
        { upsert: true, new: true, runValidators: true }
      );
    }

    const ambulances = [
      {
        code: "AMB-KA01-101",
        responderId: usersByEmail["responder1@demo.com"]._id,
        status: "AVAILABLE",
        location: toGeoJsonPoint(77.5946, 12.9716),
        activeIncidentId: null,
      },
      {
        code: "AMB-KA01-102",
        responderId: usersByEmail["responder2@demo.com"]._id,
        status: "AVAILABLE",
        location: toGeoJsonPoint(77.6101, 12.9352),
        activeIncidentId: null,
      },
    ];

    for (const a of ambulances) {
      await Ambulance.findOneAndUpdate(
        { code: a.code },
        { $set: a },
        { upsert: true, new: true, runValidators: true }
      );
    }

    await Promise.all([
      User.syncIndexes(),
      Hospital.syncIndexes(),
      Ambulance.syncIndexes(),
      Incident.syncIndexes(),
      CommuterPresence.syncIndexes(),
      NotificationLog.syncIndexes(),
    ]);

    const [userCount, hospitalCount, ambulanceCount] = await Promise.all([
      User.countDocuments(),
      Hospital.countDocuments(),
      Ambulance.countDocuments(),
    ]);

    console.log("Seed completed successfully (idempotent):");
    console.table([
      { collection: "users", count: userCount },
      { collection: "hospitals", count: hospitalCount },
      { collection: "ambulances", count: ambulanceCount },
    ]);
    console.log("Demo accounts (password: Demo@1234):");
    console.log("  victim@demo.com     (victim)");
    console.log("  responder1@demo.com (responder -> AMB-KA01-101)");
    console.log("  responder2@demo.com (responder -> AMB-KA01-102)");
    console.log("  commuter@demo.com   (commuter)");
  } catch (err) {
    console.error("Seed failed:", err);
    exitCode = 1;
  } finally {
    await disconnectDB();
    process.exit(exitCode);
  }
}

seed();
