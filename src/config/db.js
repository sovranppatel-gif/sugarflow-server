import dns from 'dns';
import mongoose from 'mongoose';
import { env } from './env.js';

const ensureSrvDnsResolution = () => {
  if (!env.mongodbUri.startsWith('mongodb+srv://')) return;
  const servers = dns.getServers();
  const onlyLoopback =
    servers.length === 0 ||
    servers.every((s) => s === '127.0.0.1' || s === '::1');
  if (onlyLoopback) {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  }
};

const globalCache = globalThis.__sugarflowMongooseCache || {
  conn: null,
  promise: null,
};
globalThis.__sugarflowMongooseCache = globalCache;

export const connectDatabase = async () => {
  if (!env.mongodbUri) {
    throw new Error('MONGODB_URI is not configured in environment variables.');
  }

  if (mongoose.connection.readyState === 1 && globalCache.conn) {
    return globalCache.conn;
  }

  if (!globalCache.promise) {
    ensureSrvDnsResolution();
    mongoose.set('strictQuery', true);
    globalCache.promise = mongoose
      .connect(env.mongodbUri, {
        serverSelectionTimeoutMS: 8000,
      })
      .then((m) => m.connection)
      .catch((err) => {
        globalCache.promise = null;
        throw err;
      });
  }

  globalCache.conn = await globalCache.promise;
  return globalCache.conn;
};

export const pingDatabase = async () => {
  await connectDatabase();
  if (!mongoose.connection?.db) {
    throw new Error('Database handle unavailable.');
  }
  await mongoose.connection.db.admin().ping();
  return true;
};

export const getDatabaseStatus = () => {
  const stateMap = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return stateMap[mongoose.connection.readyState] || 'disconnected';
};
