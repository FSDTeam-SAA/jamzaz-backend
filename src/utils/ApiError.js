export class ApiError extends Error {
  /**
   * @param {number} statusCode HTTP status
   * @param {string} message Safe, user-facing message
   * @param {{ code?: string, errors?: Record<string, string> }} [options]
   */
  constructor(statusCode, message, { code, errors } = {}) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.errors = errors;
  }

  static badRequest(message, options) {
    return new ApiError(400, message, options);
  }

  static unauthorized(message = 'Authentication required', options) {
    return new ApiError(401, message, options);
  }

  static forbidden(message = 'You do not have permission to do this', options) {
    return new ApiError(403, message, options);
  }

  static notFound(message = 'Resource not found', options) {
    return new ApiError(404, message, options);
  }

  static conflict(message, options) {
    return new ApiError(409, message, options);
  }

  static tooMany(message, options) {
    return new ApiError(429, message, options);
  }
}
