import mongoose from 'mongoose';

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 60 },
    // URL-safe key used in API queries (?category=home-kitchen).
    slug: { type: String, trim: true, lowercase: true, unique: true, sparse: true },
    // Inactive categories keep their history but are skipped by the 48h refresh
    // and hidden from users.
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);

export function slugify(name) {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

categorySchema.pre('validate', function setSlug() {
  if (!this.slug && this.name) this.slug = slugify(this.name);
});

export function toPublicCategory(category) {
  return {
    id: String(category._id),
    name: category.name,
    slug: category.slug ?? slugify(category.name),
    active: category.active !== false,
  };
}

export const Category = mongoose.model('Category', categorySchema);
