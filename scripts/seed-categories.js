/**
 * Adds the default categories (safe to run more than once, also in production).
 * Existing categories are left untouched.
 *
 *   npm run seed:categories
 */
import { connectDB, disconnectDB } from '../src/config/db.js';
import { DEFAULT_CATEGORIES } from '../src/config/defaultCategories.js';
import { env } from '../src/config/env.js';
import { Category, slugify } from '../src/models/Category.js';

await connectDB(env.MONGODB_URI);
try {
  await Category.init();
  let added = 0;
  for (const [index, name] of DEFAULT_CATEGORIES.entries()) {
    const result = await Category.updateOne(
      { slug: slugify(name) },
      { $setOnInsert: { name, slug: slugify(name), active: true, sortOrder: index + 1 } },
      { upsert: true },
    );
    added += result.upsertedCount;
  }
  console.info(`Categories ready: ${added} added, ${DEFAULT_CATEGORIES.length - added} already existed.`);
} finally {
  await disconnectDB();
}
