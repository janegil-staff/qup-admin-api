// src/controllers/authController.js
// Dashboard sign-in: email + password. Accounts lock for 15 minutes after 5 wrong passwords.
import bcrypt from "bcryptjs";
import { z } from "zod";
import { HttpError } from "../lib/HttpError.js";
import { clearSession, issueSession } from "../lib/session.js";
import { Admin, toPublicAdmin } from "../models/Admin.js";

export const BCRYPT_ROUNDS = 12;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, "Enter your email").max(254),
  password: z.string().min(1, "Enter your password").max(200),
});

// POST /api/auth/login
export async function login(req, res) {
  const { email, password } = loginSchema.parse(req.body ?? {});
  const admin = await Admin.findOne({ email }).select("+passwordHash");
  const invalid = new HttpError(401, "Invalid email or password", "INVALID_CREDENTIALS");

  if (!admin) {
    await bcrypt.compare(password, DUMMY_HASH); // same timing as a real check
    throw invalid;
  }
  if (admin.lockUntil && admin.lockUntil > new Date()) {
    throw new HttpError(423, `Too many attempts. Try again in ${LOCK_MINUTES} minutes.`, "LOCKED");
  }
  if (!(await bcrypt.compare(password, admin.passwordHash))) {
    const failed = admin.failedLogins + 1;
    await Admin.updateOne(
      { _id: admin._id },
      { $set: failed >= MAX_FAILED ? { failedLogins: 0, lockUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : { failedLogins: failed } }
    );
    throw invalid;
  }

  admin.failedLogins = 0;
  admin.lockUntil = null;
  admin.lastLoginAt = new Date();
  await admin.save();
  await issueSession(res, admin);
  res.json({ admin: toPublicAdmin(admin) });
}

// GET /api/auth/me
export function me(req, res) {
  res.json({ admin: toPublicAdmin(req.admin) });
}

// POST /api/auth/logout
export function logout(req, res) {
  clearSession(res);
  res.json({ ok: true });
}
