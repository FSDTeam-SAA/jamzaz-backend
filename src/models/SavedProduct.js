import mongoose from 'mongoose';

/** A product a user saved to follow ("My products" / wishlist). */
const savedProductSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    // Price and rank when saved, so we can show how it moved since.
    savedPrice: Number,
    savedRank: Number,
  },
  { timestamps: true },
);

savedProductSchema.index({ user: 1, product: 1 }, { unique: true });
savedProductSchema.index({ user: 1, createdAt: -1 });

export const SavedProduct = mongoose.model('SavedProduct', savedProductSchema);
