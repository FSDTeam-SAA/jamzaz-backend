import mongoose from 'mongoose';

import { ACTIVITY_ACTIONS } from '../config/constants.js';
import { notifyActivity } from '../realtime/socket.js';

const activityLogSchema = new mongoose.Schema(
  {
    // The user the event is about (e.g. the user who signed up, or who was banned).
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // The admin who performed the action, when it was not the user themselves.
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    action: { type: String, enum: ACTIVITY_ACTIONS, required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    meta: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ action: 1, createdAt: -1 });
activityLogSchema.index({ user: 1, createdAt: -1 });

export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);

/** Fire-and-forget audit entry: a logging failure must never break the request. */
export async function logActivity(entry) {
  try {
    await ActivityLog.create(entry);
  } catch (error) {
    console.error('[activity] failed to write log', error);
  }
  try {
    notifyActivity(entry); // live update for the websites
  } catch (error) {
    console.error('[realtime] notify failed', error);
  }
}
