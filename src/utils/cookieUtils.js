import crypto from 'crypto';
import { env } from '../config/env.js';

export const AUTH_COOKIE_NAME = 'sugarflow_token';
export const CSRF_COOKIE_NAME = 'sugarflow_csrf';

export const generateCsrfToken = () => crypto.randomBytes(24).toString('hex');

export const getCookieOptions = (httpOnly = true, maxAgeMs) => {
  const options = {
    httpOnly,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/',
  };
  if (typeof maxAgeMs === 'number') {
    options.maxAge = maxAgeMs;
  }
  return options;
};

export const setAuthCookies = (res, token, csrfToken, rememberMe = false) => {
  const maxAgeMs = rememberMe ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;

  res.cookie(AUTH_COOKIE_NAME, token, getCookieOptions(true, maxAgeMs));
  res.cookie(CSRF_COOKIE_NAME, csrfToken, getCookieOptions(false, maxAgeMs));
};

export const clearAuthCookies = (res) => {
  res.clearCookie(AUTH_COOKIE_NAME, getCookieOptions(true));
  res.clearCookie(CSRF_COOKIE_NAME, getCookieOptions(false));
};
