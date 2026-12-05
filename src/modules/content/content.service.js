import { SiteContent } from '../../models/SiteContent.js';
import { CONTENT_SCHEMAS, DEFAULT_CONTENT } from './content.schemas.js';

function toPublic(key, doc) {
  // Saved content that no longer fits the schema (after a code change) falls back to the defaults.
  const parsed = doc ? CONTENT_SCHEMAS[key].safeParse(doc.data) : null;
  return {
    key,
    data: parsed?.success ? parsed.data : DEFAULT_CONTENT[key],
    updatedAt: parsed?.success ? doc.updatedAt : null,
  };
}

export async function getContent(key) {
  return toPublic(key, await SiteContent.findOne({ key }).lean());
}

export async function getContentForAdmin(key) {
  const doc = await SiteContent.findOne({ key }).populate('updatedBy', 'name email').lean();
  return {
    ...toPublic(key, doc),
    updatedBy: doc?.updatedBy ? { name: doc.updatedBy.name, email: doc.updatedBy.email } : null,
  };
}

/** `data` has already been checked against CONTENT_SCHEMAS[key]. */
export async function saveContent(admin, key, data) {
  await SiteContent.findOneAndUpdate({ key }, { data, updatedBy: admin._id }, { upsert: true, runValidators: true });
  return getContentForAdmin(key);
}

export async function resetContent(key) {
  await SiteContent.deleteOne({ key });
  return getContentForAdmin(key);
}
