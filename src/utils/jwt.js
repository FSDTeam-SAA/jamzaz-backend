import jwt from 'jsonwebtoken';

import { env } from '../config/env.js';

const ISSUER = 'trendburst-api';

export function signAccessToken(user) {
  return jwt.sign({ role: user.role }, env.JWT_ACCESS_SECRET, {
    subject: String(user._id),
    expiresIn: `${env.ACCESS_TOKEN_TTL_MINUTES}m`,
    issuer: ISSUER,
    algorithm: 'HS256',
  });
}

/** Returns the payload, or null when the token is missing, invalid or expired. */
export function verifyAccessToken(token) {
  if (!token) return null;
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: ISSUER, algorithms: ['HS256'] });
  } catch {
    return null;
  }
}
