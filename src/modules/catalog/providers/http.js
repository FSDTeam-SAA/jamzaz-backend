/**
 * Small HTTP helpers shared by the real data providers.
 * Error messages end up in the admin's "last refresh" failures list, so they
 * name the provider and never include API keys or other secrets.
 */

const DEFAULT_TIMEOUT_MS = 30_000;

export class ProviderError extends Error {
  constructor(message, { status } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

/** GET/POST returning parsed JSON. Throws ProviderError with a readable message. */
export async function requestJson(label, url, { method = 'GET', headers, body, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  let response;
  try {
    response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const reason = error?.name === 'TimeoutError' ? `timed out after ${timeoutMs / 1000}s` : 'could not be reached';
    throw new ProviderError(`${label}: the API ${reason}`);
  }

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON body (HTML error page etc.): fall through to the status check.
  }

  if (!response.ok) {
    throw new ProviderError(`${label}: HTTP ${response.status}${describeError(data)}`, { status: response.status });
  }
  if (data === null) throw new ProviderError(`${label}: the API returned an empty or non-JSON response`);
  return data;
}

function describeError(data) {
  if (!data || typeof data !== 'object') return '';
  const message =
    data.request_info?.message ??
    data.error_description ??
    data.errors?.[0]?.longMessage ??
    data.errors?.[0]?.message ??
    data.message ??
    data.error;
  return typeof message === 'string' && message ? ` (${message.slice(0, 200)})` : '';
}

/** Runs `worker` over `items` with at most `limit` running at once; keeps order. */
export async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

/** "a:1,b:2" → { a: '1', b: '2' }. Used for the *_CATEGORY_MAP settings. */
export function parseMap(text) {
  const map = {};
  for (const pair of String(text ?? '').split(',')) {
    const at = pair.indexOf(':');
    if (at <= 0) continue;
    const key = pair.slice(0, at).trim();
    const value = pair.slice(at + 1).trim();
    if (key && value) map[key] = value;
  }
  return map;
}

/** First finite number among the arguments, else undefined. */
export function toNumber(...values) {
  for (const value of values) {
    const number = typeof value === 'string' ? Number.parseFloat(value.replace(/[^0-9.]/g, '')) : value;
    if (typeof number === 'number' && Number.isFinite(number)) return number;
  }
  return undefined;
}

/** Only https image/link URLs are kept (the site loads them over https). */
export function httpsUrl(value) {
  return typeof value === 'string' && value.startsWith('https://') ? value : undefined;
}
