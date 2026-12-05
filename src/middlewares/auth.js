import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { ACCESS_COOKIE } from '../utils/authCookies.js';
import { verifyAccessToken } from '../utils/jwt.js';

function readAccessToken(req) {
  const fromCookie = req.cookies?.[ACCESS_COOKIE];
  if (fromCookie) return fromCookie;

  // Bearer header is accepted too (Postman, scripts). Browsers use the cookie.
  const header = req.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return null;
}

/**
 * Verifies the access token and loads the user on every request, so a ban
 * takes effect immediately instead of when the token expires.
 */
export async function requireAuth(req, _res, next) {
  const payload = verifyAccessToken(readAccessToken(req));
  if (!payload) {
    throw ApiError.unauthorized('Your session has expired. Please log in again.', { code: 'TOKEN_INVALID' });
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    throw ApiError.unauthorized('Your session has expired. Please log in again.', { code: 'TOKEN_INVALID' });
  }
  if (user.status === 'suspended') {
    throw ApiError.forbidden('Your account has been suspended. Please contact support.', {
      code: 'ACCOUNT_SUSPENDED',
    });
  }

  req.user = user;
  next();
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      throw ApiError.forbidden();
    }
    next();
  };
}
