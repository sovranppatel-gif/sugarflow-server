import { validateRuntimeEnv } from '../src/config/env.js';
import { connectDatabase } from '../src/config/db.js';
import { createApp } from '../src/app.js';

validateRuntimeEnv();
const app = createApp();

export default async function handler(req, res) {
  try {
    await connectDatabase();
    return app(req, res);
  } catch (error) {
    console.error('[Vercel API Handler] Initialization error:', error);
    return res.status(500).json({
      success: false,
      code: 'SERVER_INIT_ERROR',
      message: 'Database connection failed during serverless request.',
    });
  }
}
