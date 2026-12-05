import mongoose from 'mongoose';

export const LEGAL_PAGE_KEYS = ['terms', 'privacy'];

// The Terms & Conditions and Privacy Policy pages. The admin edits them in the
// admin dashboard; `content` is HTML that was cleaned on save (see pages.service).
const legalPageSchema = new mongoose.Schema(
  {
    key: { type: String, enum: LEGAL_PAGE_KEYS, required: true, unique: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    summary: { type: String, trim: true, maxlength: 400, default: '' },
    content: { type: String, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

export const LegalPage = mongoose.model('LegalPage', legalPageSchema);
