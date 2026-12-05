import mongoose from 'mongoose';

import { OTP_PURPOSES } from '../config/constants.js';

const otpSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    purpose: { type: String, enum: OTP_PURPOSES, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    // Set once a reset code is verified; the code can then no longer be used,
    // only the short-lived reset token issued in exchange for it.
    verifiedAt: { type: Date, default: null },
    resetTokenHash: { type: String, default: null },
    // MongoDB removes the document automatically once this passes (TTL index).
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true },
);

otpSchema.index({ email: 1, purpose: 1 });

export const Otp = mongoose.model('Otp', otpSchema);
