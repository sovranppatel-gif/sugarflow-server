import { env } from '../config/env.js';

export const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    code: 'NOT_FOUND',
    message: `Route ${req.method} ${req.originalUrl} not found`,
  });
};

export const errorHandler = (err, _req, res, _next) => {
  const statusCode = err.statusCode || 500;
  const code = err.code || (statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR');

  if (statusCode >= 500) {
    console.error('[Server Error]', err);
  }

  const payload = {
    success: false,
    code,
    message:
      statusCode >= 500 && env.isProduction
        ? 'An unexpected server error occurred.'
        : err.message || 'Request failed.',
  };

  if (err.details) {
    payload.details = err.details;
  }

  res.status(statusCode).json(payload);
};
