import {
  createRateConfig,
  getCurrentApplicableRate,
  listRateConfigs,
} from '../services/rateService.js';
import { sendSuccess } from '../utils/apiResponse.js';

const getRequestMeta = (req) => ({
  ipAddress: req.ip || req.socket?.remoteAddress || '',
  userAgent: req.get('user-agent') || '',
});

export const getCurrentRateController = async (req, res, next) => {
  try {
    const result = await getCurrentApplicableRate({
      seasonId: req.query.seasonId,
    });
    return sendSuccess(res, result, 'Current sugarcane rate retrieved successfully.');
  } catch (error) {
    return next(error);
  }
};

export const listRateConfigsController = async (_req, res, next) => {
  try {
    const result = await listRateConfigs();
    return sendSuccess(res, result, 'Sugarcane rate configurations retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const createRateConfigController = async (req, res, next) => {
  try {
    const created = await createRateConfig({
      ...req.validatedBody,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(
      res,
      { rateConfig: created },
      'Sugarcane rate configuration saved successfully.',
      201
    );
  } catch (error) {
    return next(error);
  }
};
