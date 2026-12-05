/**
 * Every response follows the shape the frontend expects:
 *   { success, message, data }                       — single resource
 *   { success, message, data: [], pagination }       — lists
 */
export function sendSuccess(res, { data = null, message = 'OK', status = 200, pagination } = {}) {
  const body = { success: true, message, data };
  if (pagination) body.pagination = pagination;
  return res.status(status).json(body);
}

export function parsePagination({ page = 1, limit = 10 }) {
  return { page, limit, skip: (page - 1) * limit };
}

export function buildPagination(page, limit, total) {
  return { page, limit, total, pages: Math.max(Math.ceil(total / limit), 1) };
}

export function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
