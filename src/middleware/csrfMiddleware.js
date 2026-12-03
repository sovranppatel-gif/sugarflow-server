import crypto from 'crypto';
import { CSRF_COOKIE_NAME } from '../utils/cookieUtils.js';
import { AppError } from '../utils/apiResponse.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const verifyCsrfToken = (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.get('x-csrf-token');

  if (!cookieToken || !headerToken) {
    return next(
      new AppError(403, 'CSRF validation failed. Missing security token.', 'CSRF_INVALID')
    );
  }

  const cookieBuf = Buffer.from(String(cookieToken));
  const headerBuf = Buffer.from(String(headerToken));

  if (cookieBuf.length !== headerBuf.length || !crypto.timingSafeEqual(cookieBuf, headerBuf)) {
    return next(
      new AppError(403, 'CSRF validation failed. Invalid security token.', 'CSRF_INVALID')
    );
  }

  return next();
};

export const verifyCsrfIfAuthenticated = (req, res, next) => {
  if (!req.cookies?.sugarflow_token) {
    return next();
  }
  return verifyCsrfToken(req, res, next);
};
