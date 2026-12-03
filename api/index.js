import { validateRuntimeEnv } from '../src/config/env.js';
import { connectDatabase } from '../src/config/db.js';
import { createApp } from '../src/app.js';

let cachedApp = null;

export default async function handler(req, res) {
  try {
    validateRuntimeEnv();
    await connectDatabase();
    if (!cachedApp) {
      cachedApp = createApp();
    }

    return await new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        if (err) reject(err);
        else resolve();
      };

      res.once('finish', () => done());
      res.once('close', () => done());
      cachedApp(req, res, (err) => {
        if (err) done(err);
      });
    });
  } catch (error) {
    console.error('[Vercel API Handler] Error:', error);
    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        code: 'SERVER_INIT_ERROR',
        message: error?.message || 'Server initialization failed.',
      });
    }
  }
}
