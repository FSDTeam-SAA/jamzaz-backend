import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subscription: { type: mongoose.Schema.Types.ObjectId, ref: 'Subscription' },
    // Minor units (pence) — never store money as floating point.
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'GBP' },
    status: { type: String, enum: ['paid', 'refunded', 'failed'], default: 'paid' },
    paidAt: { type: Date, required: true },
    stripeInvoiceId: { type: String },
  },
  { timestamps: true },
);

paymentSchema.index({ status: 1, paidAt: -1 });
// Stripe may send the same invoice event twice; record each invoice once.
paymentSchema.index({ stripeInvoiceId: 1 }, { unique: true, sparse: true });

export const Payment = mongoose.model('Payment', paymentSchema);
