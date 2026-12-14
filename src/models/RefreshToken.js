import mongoose from 'mongoose';

const refreshTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    revokedAt: { type: Date, default: null },
    // 'rotated' = exchanged for a newer token (a short grace period applies, for
    // parallel refreshes). Anything else (logout, reuse detected, banned) is final.
    revokedReason: { type: String, enum: ['rotated', 'ended', null], default: null },
    userAgent: { type: String, maxlength: 300 },
    ip: { type: String, maxlength: 64 },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true },
);

export const RefreshToken = mongoose.model('RefreshToken', refreshTokenSchema);
