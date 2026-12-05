import mongoose from 'mongoose';

import { MARKETPLACE_IDS } from '../config/constants.js';

/**
 * One reading of a product, taken by a refresh run. The history of snapshots
 * feeds the line charts (price / rank over time) and the trend score.
 */
const productSnapshotSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    run: { type: mongoose.Schema.Types.ObjectId, ref: 'RefreshRun' },
    marketplace: { type: String, enum: MARKETPLACE_IDS, required: true },
    category: { type: String, trim: true },
    rank: Number,
    price: Number,
    currency: String,
    rating: Number,
    reviewCount: Number,
    estSales: Number,
    trendScore: Number,
    takenAt: { type: Date, required: true },
  },
  { timestamps: false },
);

productSnapshotSchema.index({ product: 1, takenAt: -1 });

export const ProductSnapshot = mongoose.model('ProductSnapshot', productSnapshotSchema);
