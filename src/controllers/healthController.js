import { getDatabaseStatus } from '../config/db.js';
import { sendSuccess } from '../utils/apiResponse.js';

export const getHealth = (_req, res) => {
  return sendSuccess(
    res,
    {
      status: 'ok',
      service: 'SugarFlow ERP Backend',
      version: 'Basic ERP V1.0',
      timestamp: new Date().toISOString(),
    },
    'API is healthy.'
  );
};

export const getDbHealth = (_req, res) => {
  const dbStatus = getDatabaseStatus();
  const isConnected = dbStatus === 'connected';
  return res.status(isConnected ? 200 : 503).json({
    success: isConnected,
    status: dbStatus,
  });
};
