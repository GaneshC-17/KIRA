import bcrypt from "bcryptjs";
import { z } from "zod";
import { User } from "../models/User.js";
import { Ambulance } from "../models/Ambulance.js";
import { AppError } from "../utils/AppError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { clearAuthCookie, setAuthCookie, signToken } from "../middleware/auth.js";

const emergencyContactSchema = z.object({
  name: z.string().trim().min(1).max(80),
  phone: z.string().trim().min(5).max(20),
  relation: z.string().trim().max(40).default("Family"),
});

export const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(8).max(128),
    // Public self-registration is restricted to victim/commuter; responders are admin-provisioned
    role: z.enum(["victim", "commuter"]).default("victim"),
    phone: z.string().trim().max(20).optional().default(""),
    emergencyContacts: z.array(emergencyContactSchema).max(5).optional().default([]),
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(1, "Password is required"),
  }),
});

function sanitizeUser(userDoc) {
  const obj = userDoc.toObject ? userDoc.toObject() : { ...userDoc };
  delete obj.passwordHash;
  delete obj.__v;
  return obj;
}

export const register = asyncHandler(async (req, res) => {
  const { name, email, password, role, phone, emergencyContacts } = req.body;

  const existing = await User.findOne({ email });
  if (existing) {
    throw new AppError(409, "DUPLICATE_RESOURCE", "An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({
    name,
    email,
    passwordHash,
    role,
    phone,
    emergencyContacts,
  });

  const token = signToken(user);
  setAuthCookie(res, token);

  res.status(201).json({
    success: true,
    data: {
      user: sanitizeUser(user),
    },
  });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const ambulance =
    user.role === "responder" ? await Ambulance.findOne({ responderId: user._id }) : null;

  const token = signToken(user);
  setAuthCookie(res, token);

  res.status(200).json({
    success: true,
    data: {
      user: sanitizeUser(user),
      ambulance,
    },
  });
});

export const logout = asyncHandler(async (_req, res) => {
  clearAuthCookie(res);
  res.status(200).json({
    success: true,
    data: { message: "Logged out successfully" },
  });
});

export const me = asyncHandler(async (req, res) => {
  const ambulance =
    req.user.role === "responder" ? await Ambulance.findOne({ responderId: req.user._id }) : null;

  res.status(200).json({
    success: true,
    data: {
      user: sanitizeUser(req.user),
      ambulance,
    },
  });
});
