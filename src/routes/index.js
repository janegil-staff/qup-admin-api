// src/routes/index.js
import express, { Router } from "express";
import mongoose from "mongoose";
import { login, logout, me } from "../controllers/authController.js";
import { collectHandler } from "../controllers/collectController.js";
import { stats as packageStats, sync as packageSync } from "../controllers/packagesController.js";
import { live, summary } from "../controllers/statsController.js";
import { authenticate } from "../middleware/auth.js";
import { apiLimiter, authLimiter, hitLimiter, syncLimiter } from "../middleware/security.js";

const router = Router();

router.get("/health", (req, res) => {
  res.json({ ok: true, db: mongoose.connection.readyState === 1 ? "up" : "down" });
});

// Beacons are sent as text/plain (no CORS preflight), so the JSON is parsed in the controller
router.post("/hit", hitLimiter, express.text({ type: () => true, limit: "8kb" }), collectHandler);

router.post("/auth/login", authLimiter, login);
router.post("/auth/logout", logout);
router.get("/auth/me", apiLimiter, authenticate, me);

router.get("/stats/summary", apiLimiter, authenticate, summary);
router.get("/stats/live", apiLimiter, authenticate, live);

router.get("/packages/stats", apiLimiter, authenticate, packageStats);
router.post("/packages/sync", syncLimiter, authenticate, packageSync);

export default router;
