import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { AUTH_COOKIE_NAME, clearAuthCookies } from '../utils/cookieUtils.js';
import { AppError } from '../utils/apiResponse.js';

export const requireAuth = async (req, res, next) => {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) {
      return next(new AppError(401, 'Authentication required. Please log in.', 'UNAUTHORIZED'));
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.jwtSecret);
    } catch (err) {
      clearAuthCookies(res);
      if (err.name === 'TokenExpiredError') {
        return next(
          new AppError(401, 'Your session has expired. Please log in again.', 'SESSION_EXPIRED')
        );
      }
      return next(new AppError(401, 'Invalid authentication session.', 'UNAUTHORIZED'));
    }

    const user = await User.findById(decoded.sub);
    if (!user) {
      clearAuthCookies(res);
      return next(new AppError(401, 'User account not found.', 'UNAUTHORIZED'));
    }

    if (user.status !== 'ACTIVE') {
      clearAuthCookies(res);
      return next(
        new AppError(
          403,
          'Your account is inactive. Please contact Master Admin.',
          'ACCOUNT_INACTIVE'
        )
      );
    }

    const tokenSessionVersion = decoded.sessionVersion ?? 1;
    const currentSessionVersion = user.sessionVersion ?? 1;
    if (tokenSessionVersion !== currentSessionVersion) {
      clearAuthCookies(res);
      return next(
        new AppError(
          401,
          'Your session was invalidated due to a security update or password reset. Please log in again.',
          'SESSION_INVALIDATED'
        )
      );
    }

    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};

export const optionalAuth = async (req, _res, next) => {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) return next();

    const decoded = jwt.verify(token, env.jwtSecret);
    const user = await User.findById(decoded.sub);
    const tokenSessionVersion = decoded.sessionVersion ?? 1;
    const currentSessionVersion = user?.sessionVersion ?? 1;
    if (user && user.status === 'ACTIVE' && tokenSessionVersion === currentSessionVersion) {
      req.user = user;
    }
    return next();
  } catch {
    return next();
  }
};

export const requireRole = (...allowedRoles) => {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required.', 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(403, 'You do not have permission to access this resource.', 'FORBIDDEN')
      );
    }
    return next();
  };
};

export const requirePasswordChanged = (req, _res, next) => {
  if (req.user?.role === 'EMPLOYEE' && req.user.mustChangePassword) {
    return next(
      new AppError(
        403,
        'You must change your temporary password before accessing operational modules.',
        'MUST_CHANGE_PASSWORD'
      )
    );
  }
  return next();
};
