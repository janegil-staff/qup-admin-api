// src/models/PackageDay.js
// Downloads of one package on one day, as the registry reports them (UTC days).
// Only days with downloads are stored; the dashboard fills in the zeros.
import mongoose from "mongoose";

const packageDaySchema = new mongoose.Schema(
  {
    registry: { type: String, enum: ["npm", "crates"], required: true },
    name: { type: String, required: true, maxlength: 214 },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // YYYY-MM-DD (UTC)
    downloads: { type: Number, required: true, min: 0 },
  },
  { versionKey: false }
);

packageDaySchema.index({ registry: 1, name: 1, day: 1 }, { unique: true });
packageDaySchema.index({ day: 1 });

export const PackageDay = mongoose.models.PackageDay || mongoose.model("PackageDay", packageDaySchema);
