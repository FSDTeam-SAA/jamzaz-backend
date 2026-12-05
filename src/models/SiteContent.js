import mongoose from 'mongoose';

// Editable website content (About page, FAQ), one document per key. The shape
// of `data` is checked by the zod schemas in modules/content.
const siteContentSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, minimize: false },
);

export const SiteContent = mongoose.model('SiteContent', siteContentSchema);
