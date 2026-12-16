// src/models/PackageInfo.js
// What we last learned about a package from its registry, and how the last sync went.
import mongoose from "mongoose";

const packageInfoSchema = new mongoose.Schema(
  {
    registry: { type: String, enum: ["npm", "crates"], required: true },
    name: { type: String, required: true, maxlength: 214 },
    version: { type: String, default: null },
    description: { type: String, default: null, maxlength: 500 },
    repository: { type: String, default: null, maxlength: 300 },
    // crates.io reports an all-time total; for npm it's the sum of the stored days
    total: { type: Number, default: null },
    syncedAt: { type: Date, default: null }, // last successful sync
    error: { type: String, default: null, maxlength: 300 }, // last failed sync, cleared on success
    errorAt: { type: Date, default: null },
  },
  { versionKey: false }
);

packageInfoSchema.index({ registry: 1, name: 1 }, { unique: true });

export const PackageInfo = mongoose.models.PackageInfo || mongoose.model("PackageInfo", packageInfoSchema);
