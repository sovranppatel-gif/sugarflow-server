import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { connectDatabase, getDatabaseStatus } from './config/db.js';
import apiRoutes from './routes/index.js';
import { apiRateLimiter } from './middleware/rateLimitMiddleware.js';
import { errorHandler, notFoundHandler } from './middleware/errorMiddleware.js';
import { AppError } from './utils/apiResponse.js';

const isAllowedCorsOrigin = (origin) => {
  if (!origin) return true; // Server-to-server, curl, or health checks
  const normalized = origin.replace(/\/+$/, '');
  if (env.frontendUrls.includes(normalized)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)) {
    return true;
  }
  if (env.allowVercelPreviews && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(normalized)) {
    return true;
  }
  return false;
};

const ensureDatabaseMiddleware = async (req, _res, next) => {
  const pathWithoutQuery = (req.originalUrl || req.url || '').split('?')[0];
  if (
    pathWithoutQuery === '/' ||
    pathWithoutQuery === '/api/health' ||
    pathWithoutQuery === '/api/health/db'
  ) {
    return next();
  }

  if (!env.mongodbUri || getDatabaseStatus() === 'connected') {
    return next();
  }

  try {
    await connectDatabase();
    return next();
  } catch (_error) {
    return next(
      new AppError(503, 'Database service is currently unavailable.', 'DATABASE_UNAVAILABLE')
    );
  }
};

const app = express();

app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

app.use(
  cors({
      origin: (origin, callback) => {
        if (isAllowedCorsOrigin(origin)) {
          return callback(null, true);
        }
        return callback(new AppError(403, `CORS blocked origin: ${origin}`, 'CORS_BLOCKED'));
      },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Authorization'],
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    service: 'sugarflow-server',
    status: 'healthy',
    health: '/api/health',
    databaseHealth: '/api/health/db',
  });
});

app.use('/api', apiRateLimiter);
app.use('/api', ensureDatabaseMiddleware);
app.use('/api', apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export const createApp = () => app;
export default app;
