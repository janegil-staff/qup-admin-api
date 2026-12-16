// src/lib/session.js
// Signed session cookie for the dashboard's admins.
import { SignJWT, jwtVerify } from "jose";
import { env } from "../config/env.js";

export const SESSION_COOKIE = "qup_admin_session";
const TTL_SECONDS = 60 * 60 * 12; // 12 hours

const key = () => {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must be set and at least 32 characters long");
  return new TextEncoder().encode(secret);
};

export function signSession({ sub, tv }) {
  return new SignJWT({ typ: "session", tv })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime(`${TTL_SECONDS}s`)
    .sign(key());
}

export async function verifySession(token) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (payload.typ !== "session" || typeof payload.sub !== "string") return null;
    return { sub: payload.sub, tv: Number(payload.tv) || 0 };
  } catch {
    return null;
  }
}

const cookieOptions = () => ({ httpOnly: true, secure: env.isProd, sameSite: "lax", path: "/" });

export async function issueSession(res, admin) {
  const token = await signSession({ sub: String(admin._id), tv: admin.tokenVersion });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: TTL_SECONDS * 1000 });
}

export function clearSession(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}
