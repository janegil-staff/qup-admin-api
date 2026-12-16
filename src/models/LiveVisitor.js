// src/models/LiveVisitor.js
// Who's on a site right now: refreshed by page views and the tracker's ping while the tab is open.
import mongoose from "mongoose";

export const LIVE_SECONDS = 5 * 60;

const liveSchema = new mongoose.Schema(
  {
    site: { type: String, required: true },
    visitor: { type: String, required: true },
    path: { type: String, required: true },
    seenAt: { type: Date, required: true },
  },
  { versionKey: false }
);

liveSchema.index({ site: 1, visitor: 1 }, { unique: true });
liveSchema.index({ seenAt: 1 }, { expireAfterSeconds: LIVE_SECONDS });

export const LiveVisitor = mongoose.models.LiveVisitor || mongoose.model("LiveVisitor", liveSchema);
