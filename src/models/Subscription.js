import mongoose from 'mongoose';

import { BILLING_CYCLES, PLAN_IDS, SUBSCRIPTION_STATUSES } from '../config/constants.js';

const subscriptionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    plan: { type: String, enum: PLAN_IDS, required: true, index: true },
    billingCycle: { type: String, enum: BILLING_CYCLES, default: 'monthly' },
    status: { type: String, enum: SUBSCRIPTION_STATUSES, required: true, index: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date },
    trialEndsAt: { type: Date },
    // Where it came from: the free trial, a Stripe payment, or set by hand.
    source: { type: String, enum: ['trial', 'stripe', 'manual'], default: 'manual' },
    // Filled in once Stripe billing is connected.
    stripeCustomerId: { type: String },
    stripeSubscriptionId: { type: String },
  },
  { timestamps: true },
);

subscriptionSchema.index({ user: 1, createdAt: -1 });

export const Subscription = mongoose.model('Subscription', subscriptionSchema);
