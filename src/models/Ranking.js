import mongoose from 'mongoose';

import { MARKETPLACE_IDS } from '../config/constants.js';

/**
 * The current Top 10 of one list: a marketplace + a category (or "all").
 * Rewritten by every refresh run, so reads are a single document.
 */
const rankingSchema = new mongoose.Schema(
  {
    marketplace: { type: String, enum: MARKETPLACE_IDS, required: true },
    // Category slug, or ALL_CATEGORIES for the overall list.
    category: { type: String, required: true },
    items: [
      {
        _id: false,
        product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
        rank: { type: Number, required: true },
        trendScore: Number,
      },
    ],
    run: { type: mongoose.Schema.Types.ObjectId, ref: 'RefreshRun' },
    refreshedAt: { type: Date, required: true },
  },
  { timestamps: false },
);

rankingSchema.index({ marketplace: 1, category: 1 }, { unique: true });

export const Ranking = mongoose.model('Ranking', rankingSchema);
