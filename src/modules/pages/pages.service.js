import sanitizeHtml from 'sanitize-html';

import { LegalPage } from '../../models/LegalPage.js';
import { DEFAULT_PAGES } from './defaultPages.js';

// What the admin's rich-text editor can produce. Anything else (scripts, event
// handlers, styles, iframes, images) is removed before the HTML is stored.
const SANITIZE_OPTIONS = {
  allowedTags: ['h2', 'h3', 'h4', 'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'a', 'ul', 'ol', 'li', 'blockquote'],
  allowedAttributes: { a: ['href', 'target', 'rel'], li: ['data-list'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: {
        href: attribs.href,
        ...(attribs.target === '_blank' ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
      },
    }),
  },
};

/**
 * Quill 2 writes every list as <ol> and marks bullet items with
 * data-list="bullet". Turn those back into a normal <ul> so the website does
 * not need Quill's CSS.
 */
function normaliseQuillLists(html) {
  return html.replace(/<ol>((?:(?!<\/ol>)[\s\S])*)<\/ol>/g, (whole, inner) => {
    if (!inner.includes('data-list="bullet"')) return whole.replace(/ data-list="ordered"/g, '');
    if (inner.includes('data-list="ordered"')) return whole; // mixed: leave as is
    return `<ul>${inner.replace(/ data-list="bullet"/g, '')}</ul>`;
  });
}

export function cleanHtml(html) {
  const safe = sanitizeHtml(html, SANITIZE_OPTIONS);
  return normaliseQuillLists(safe)
    .replace(/ data-list="[a-z]+"/g, '')
    .replace(/<p>(\s|<br\s*\/?>)*<\/p>/g, '') // empty lines left by the editor
    .trim();
}

function toPublicPage(key, page) {
  const fallback = DEFAULT_PAGES[key];
  return {
    key,
    title: page?.title ?? fallback.title,
    summary: page?.summary ?? fallback.summary,
    content: page?.content ?? fallback.content,
    // null = still the built-in text: nobody has saved this page yet.
    updatedAt: page?.updatedAt ?? null,
  };
}

export async function getPage(key) {
  return toPublicPage(key, await LegalPage.findOne({ key }).lean());
}

export async function getPageForAdmin(key) {
  const page = await LegalPage.findOne({ key }).populate('updatedBy', 'name email').lean();
  return {
    ...toPublicPage(key, page),
    updatedBy: page?.updatedBy ? { name: page.updatedBy.name, email: page.updatedBy.email } : null,
  };
}

export async function savePage(admin, key, { title, summary, content }) {
  await LegalPage.findOneAndUpdate(
    { key },
    { title, summary: summary ?? '', content: cleanHtml(content), updatedBy: admin._id },
    { upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  return getPageForAdmin(key);
}
