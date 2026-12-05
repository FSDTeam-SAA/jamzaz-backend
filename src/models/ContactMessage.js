import mongoose from 'mongoose';

export const CONTACT_STATUSES = ['new', 'read', 'replied'];

// Messages sent from the website's Contact page. Admins read them in the admin
// dashboard (Messages).
const contactMessageSchema = new mongoose.Schema(
  {
    firstName: { type: String, required: true, trim: true, maxlength: 50 },
    lastName: { type: String, required: true, trim: true, maxlength: 50 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    phone: { type: String, trim: true, maxlength: 30, default: '' },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    status: { type: String, enum: CONTACT_STATUSES, default: 'new' },
    // Set when the sender was logged in.
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

contactMessageSchema.index({ status: 1, createdAt: -1 });
contactMessageSchema.index({ createdAt: -1 });

export function toPublicMessage(doc) {
  return {
    id: String(doc._id),
    name: `${doc.firstName} ${doc.lastName}`.trim(),
    firstName: doc.firstName,
    lastName: doc.lastName,
    email: doc.email,
    phone: doc.phone || null,
    message: doc.message,
    status: doc.status,
    createdAt: doc.createdAt,
  };
}

export const ContactMessage = mongoose.model('ContactMessage', contactMessageSchema);
