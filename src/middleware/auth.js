// src/middleware/auth.js
import { HttpError } from "../lib/HttpError.js";
import { SESSION_COOKIE, verifySession } from "../lib/session.js";
import { Admin } from "../models/Admin.js";

/** Requires a signed-in admin; sets req.admin. */
export async function authenticate(req, res, next) {
  const session = await verifySession(req.cookies?.[SESSION_COOKIE]);
  const admin = session && (await Admin.findById(session.sub));
  if (!admin || admin.tokenVersion !== session.tv) throw new HttpError(401, "Not signed in", "UNAUTHENTICATED");
  req.admin = admin;
  next();
}
