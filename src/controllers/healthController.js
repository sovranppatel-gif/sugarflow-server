import { pingDatabase } from '../config/db.js';

export const getHealth = (_req, res) => {
  return res.status(200).json({
    success: true,
    service: 'sugarflow-server',
    status: 'healthy',
    message: 'API is healthy.',
    data: {
      status: 'ok',
      service: 'sugarflow-server',
      version: 'Basic ERP V1.0',
      timestamp: new Date().toISOString(),
    },
  });
};

export const getDbHealth = async (_req, res) => {
  try {
    await pingDatabase();
    return res.status(200).json({
      success: true,
      database: 'connected',
      status: 'connected',
    });
  } catch (_error) {
    return res.status(503).json({
      success: false,
      database: 'disconnected',
      status: 'disconnected',
    });
  }
};
