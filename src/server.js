import { env, validateRuntimeEnv } from './config/env.js';
import { connectDatabase } from './config/db.js';
import { createApp } from './app.js';

const startServer = async () => {
  try {
    validateRuntimeEnv();
    await connectDatabase();
    console.log('[SugarFlow ERP] MongoDB connected successfully.');

    const app = createApp();
    app.listen(env.port, () => {
      console.log(`[SugarFlow ERP] Server listening on http://localhost:${env.port}`);
    });
  } catch (error) {
    console.error('[SugarFlow ERP] Failed to start server:', error.message);
    process.exit(1);
  }
};

startServer();
