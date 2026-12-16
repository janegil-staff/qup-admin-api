// src/models/Hit.js
// One page view or event. No IP address, cookie or user id is stored:
// `visitor` is a hash that changes every day (see lib/visitor.js).
import mongoose from "mongoose";

const hitSchema = new mongoose.Schema(
  {
    site: { type: String, required: true },
    type: { type: String, enum: ["pageview", "event"], required: true },
    name: { type: String, default: null, maxlength: 60 }, // events, e.g. app_store_click
    path: { type: String, required: true, maxlength: 300 },
    source: { type: String, default: null, maxlength: 120 }, // utm_source, or the referring site
    medium: { type: String, default: null, maxlength: 120 },
    campaign: { type: String, default: null, maxlength: 120 },
    props: { type: mongoose.Schema.Types.Mixed, default: undefined },
    country: { type: String, default: null, maxlength: 2 },
    device: { type: String, enum: ["mobile", "tablet", "desktop"], required: true },
    browser: { type: String, default: "Other" },
    os: { type: String, default: "Other" },
    visitor: { type: String, required: true },
    ts: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false }
);

hitSchema.index({ site: 1, ts: 1 });
hitSchema.index({ ts: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 400 }); // keep about 13 months

export const Hit = mongoose.models.Hit || mongoose.model("Hit", hitSchema);
