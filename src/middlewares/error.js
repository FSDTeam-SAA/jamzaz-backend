import mongoose from 'mongoose';
import { ZodError } from 'zod';

import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

export function notFound(req, _res, next) {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
}

function zodErrors(error) {
  const errors = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'form';
    errors[key] ??= issue.message;
  }
  return errors;
}

// Express recognises error handlers by their 4 arguments.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  let status = 500;
  let body = { success: false, message: 'Something went wrong. Please try again.' };

  if (err instanceof ApiError) {
    status = err.statusCode;
    body = { success: false, message: err.message, code: err.code, errors: err.errors };
  } else if (err instanceof ZodError) {
    const errors = zodErrors(err);
    status = 400;
    body = { success: false, message: Object.values(errors)[0] ?? 'Invalid input', code: 'VALIDATION_ERROR', errors };
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    body = { success: false, message: 'Invalid id', code: 'INVALID_ID' };
  } else if (err?.code === 11000) {
    status = 409;
    body = { success: false, message: 'This record already exists', code: 'DUPLICATE' };
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    body = { success: false, message: 'Malformed JSON body', code: 'INVALID_JSON' };
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    body = { success: false, message: 'Request body too large', code: 'PAYLOAD_TOO_LARGE' };
  }

  if (status >= 500 && !env.isTest) {
    console.error('[error]', err);
  }

  res.status(status).json(body);
}
