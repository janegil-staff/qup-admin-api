// src/models/DailySalt.js
// A random salt per day for visitor hashes. Old salts are deleted after two days,
// so a hash can't be traced back to an IP address afterwards.
import mongoose from "mongoose";

const saltSchema = new mongoose.Schema(
  {
    day: { type: String, required: true, unique: true }, // YYYY-MM-DD (UTC)
    salt: { type: String, required: true },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 48 },
  },
  { versionKey: false }
);

export const DailySalt = mongoose.models.DailySalt || mongoose.model("DailySalt", saltSchema);
