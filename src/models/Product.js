import mongoose from 'mongoose';

import { MARKETPLACE_IDS, MARKETPLACES } from '../config/constants.js';

const productSchema = new mongoose.Schema(
  {
    marketplace: { type: String, enum: MARKETPLACE_IDS, required: true },
    // ASIN for Amazon, item id for eBay / Walmart.
    externalId: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    image: { type: String },
    // Kept for reference only: users are not redirected to the marketplace.
    link: { type: String },
    category: { type: String, trim: true },
    // Admin edits are kept apart from API data, so the 48h refresh
    // can update `title`/`category` without wiping the admin's changes.
    adminOverrides: {
      title: { type: String, trim: true },
      category: { type: String, trim: true },
    },
    latest: {
      price: Number,
      currency: String,
      rank: Number,
      rating: Number,
      reviewCount: Number,
      estSales: Number,
    },
    trendScore: { type: Number, default: 0 },
    lastSeenAt: { type: Date },
  },
  { timestamps: true },
);

productSchema.index({ marketplace: 1, externalId: 1 }, { unique: true });
productSchema.index({ createdAt: -1 });

export function displayName(product) {
  return product.adminOverrides?.title || product.title;
}

export function displayCategory(product) {
  return product.adminOverrides?.category || product.category || null;
}

export function toAdminProduct(product) {
  return {
    id: String(product._id),
    name: displayName(product),
    category: displayCategory(product),
    marketplace: product.marketplace,
    platform: MARKETPLACES[product.marketplace],
    image: product.image ?? null,
    isEdited: Boolean(product.adminOverrides?.title || product.adminOverrides?.category),
    price: product.latest?.price ?? null,
    currency: product.latest?.currency ?? null,
    rating: product.latest?.rating ?? null,
    reviewCount: product.latest?.reviewCount ?? null,
    trendScore: product.trendScore ?? 0,
    lastSeenAt: product.lastSeenAt ?? null,
  };
}

/** What a subscriber sees. */
export function toPublicProduct(product) {
  return {
    id: String(product._id),
    name: displayName(product),
    category: displayCategory(product),
    marketplace: product.marketplace,
    platform: MARKETPLACES[product.marketplace],
    image: product.image ?? null,
    price: product.latest?.price ?? null,
    currency: product.latest?.currency ?? null,
    rating: product.latest?.rating ?? null,
    reviewCount: product.latest?.reviewCount ?? null,
    estSales: product.latest?.estSales ?? null,
    salesRank: product.latest?.rank ?? null,
    trendScore: product.trendScore ?? 0,
    lastSeenAt: product.lastSeenAt ?? null,
  };
}

export const Product = mongoose.model('Product', productSchema);
