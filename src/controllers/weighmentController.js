import { getCurrentApplicableRate } from '../services/rateService.js';
import {
  checkActivePendingVehicle,
  completeWeighmentEntry,
  createLoadedWeightEntry,
  exportReceiptsCsv,
  getCompletedReceiptData,
  getLoadedSlipData,
  getWeighmentActivityLogs,
  getWeighmentDetails,
  getWeighmentStats,
  listAllReceipts,
  listPendingWeighments,
  searchWeighments,
} from '../services/weighmentService.js';
import { sendSuccess } from '../utils/apiResponse.js';

const getRequestMeta = (req) => ({
  ipAddress: req.ip || req.socket?.remoteAddress || '',
  userAgent: req.get('user-agent') || '',
});

export const getWeighmentStatsController = async (_req, res, next) => {
  try {
    const data = await getWeighmentStats();
    return sendSuccess(res, data, 'Weighment statistics retrieved successfully.');
  } catch (error) {
    return next(error);
  }
};

export const getActiveRateForWeighmentController = async (req, res, next) => {
  try {
    const data = await getCurrentApplicableRate({ seasonId: req.query.seasonId });
    return sendSuccess(res, data, 'Active sugarcane rate retrieved successfully.');
  } catch (error) {
    return next(error);
  }
};

export const checkVehiclePendingController = async (req, res, next) => {
  try {
    const data = await checkActivePendingVehicle(req.query.vehicleNumber);
    return sendSuccess(res, data, 'Vehicle pending weighment check completed.');
  } catch (error) {
    return next(error);
  }
};

export const createLoadedWeightController = async (req, res, next) => {
  try {
    const { entry, isIdempotentReplay } = await createLoadedWeightEntry({
      payload: req.validatedBody,
      actorUser: req.user,
      reqMeta: getRequestMeta(req),
    });

    return sendSuccess(
      res,
      { entry, isIdempotentReplay },
      isIdempotentReplay
        ? 'Loaded weight entry retrieved (idempotent replay).'
        : 'Loaded weight entry saved successfully.',
      isIdempotentReplay ? 200 : 201
    );
  } catch (error) {
    return next(error);
  }
};

export const listPendingWeighmentsController = async (req, res, next) => {
  try {
    const data = await listPendingWeighments(req.query);
    return sendSuccess(res, data, 'Pending weighments retrieved successfully.');
  } catch (error) {
    return next(error);
  }
};

export const searchWeighmentsController = async (req, res, next) => {
  try {
    const data = await searchWeighments(req.query);
    return sendSuccess(res, data, 'Weighment search completed.');
  } catch (error) {
    return next(error);
  }
};

export const listAllReceiptsController = async (req, res, next) => {
  try {
    const data = await listAllReceipts(req.query);
    return sendSuccess(res, data, 'Weighment receipts retrieved successfully.');
  } catch (error) {
    return next(error);
  }
};

export const exportReceiptsController = async (req, res, next) => {
  try {
    const csv = await exportReceiptsCsv(req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sugarflow-receipts-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    return res.status(200).send(csv);
  } catch (error) {
    return next(error);
  }
};

export const completeWeighmentController = async (req, res, next) => {
  try {
    const data = await completeWeighmentEntry({
      idParam: req.params.id,
      payload: req.validatedBody,
      actorUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(
      res,
      data,
      'Empty weight recorded and weighment completed successfully.'
    );
  } catch (error) {
    return next(error);
  }
};

export const getWeighmentDetailsController = async (req, res, next) => {
  try {
    const data = await getWeighmentDetails(req.params.id);
    return sendSuccess(res, data, 'Weighment record details retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getLoadedSlipController = async (req, res, next) => {
  try {
    const data = await getLoadedSlipData(req.params.id);
    return sendSuccess(res, data, 'Temporary loaded weight slip retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getCompletedReceiptController = async (req, res, next) => {
  try {
    const data = await getCompletedReceiptData(req.params.id);
    return sendSuccess(res, data, 'Completed procurement receipt retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getWeighmentActivityController = async (req, res, next) => {
  try {
    const data = await getWeighmentActivityLogs(req.params.id);
    return sendSuccess(res, data, 'Weighment activity logs retrieved.');
  } catch (error) {
    return next(error);
  }
};
