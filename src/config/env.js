import dotenv from 'dotenv';

const runningOnVercel = Boolean(
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL
);

if (!runningOnVercel) {
  dotenv.config();
}

const parseNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseOrigins = (raw) => {
  return String(raw || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
};

const nodeEnv = process.env.NODE_ENV || (runningOnVercel ? 'production' : 'development');
const isVercel = runningOnVercel;
const isProduction = nodeEnv === 'production';
const frontendUrls = parseOrigins(process.env.FRONTEND_URL || 'http://localhost:3000');

export const env = {
  port: parseNumber(process.env.PORT, 5000),
  nodeEnv,
  isVercel,
  isProduction,
  isHttpsRuntime: isProduction || isVercel,
  mongodbUri: process.env.MONGODB_URI || '',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  frontendUrl: frontendUrls[0] || 'http://localhost:3000',
  frontendUrls,
  allowVercelPreviews:
    process.env.ALLOW_VERCEL_PREVIEWS !== undefined
      ? process.env.ALLOW_VERCEL_PREVIEWS === 'true'
      : isVercel,
  cookieSameSite:
    process.env.COOKIE_SAME_SITE || (isProduction || isVercel ? 'none' : 'lax'),
  cookieSecure:
    process.env.COOKIE_SECURE !== undefined
      ? process.env.COOKIE_SECURE === 'true'
      : isProduction || isVercel,
  bankEncryptionKey: process.env.BANK_ENCRYPTION_KEY || '',
  minLoadedWeightKg: parseNumber(process.env.MIN_LOADED_WEIGHT_KG, 500),
  maxLoadedWeightKg: parseNumber(process.env.MAX_LOADED_WEIGHT_KG, 100000),
  minEmptyWeightKg: parseNumber(process.env.MIN_EMPTY_WEIGHT_KG, 300),
  maxEmptyWeightKg: parseNumber(process.env.MAX_EMPTY_WEIGHT_KG, 50000),
  unusualNetLowKg: parseNumber(process.env.UNUSUAL_NET_LOW_KG, 2000),
  unusualNetHighKg: parseNumber(process.env.UNUSUAL_NET_HIGH_KG, 30000),
  seedAdminUsername: process.env.SEED_ADMIN_USERNAME || 'admin',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || '',
  seedEmployeePassword: process.env.SEED_EMPLOYEE_PASSWORD || '',
};

export const validateRuntimeEnv = () => {
  const missing = [];
  if (!env.mongodbUri) missing.push('MONGODB_URI');
  if (!env.jwtSecret) missing.push('JWT_SECRET');
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  if (env.jwtSecret.length < 32) {
    console.warn('[Security Warning] JWT_SECRET should be at least 32 characters long.');
  }
};
