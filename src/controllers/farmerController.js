import {
  checkDuplicateFarmer,
  createFarmer,
  createFarmerUpdateRequest,
  exportFarmersCsv,
  getFarmerActivityHistory,
  getFarmerCardData,
  getFarmerLedger,
  getFarmerPayments,
  getFarmerProfileById,
  getFarmerReceipts,
  getFarmerStatementData,
  getFarmerStats,
  getFarmerSummary,
  getFarmerTrolleys,
  listFarmers,
  listFarmerUpdateRequests,
  previewNextFarmerId,
  reviewFarmerUpdateRequest,
  searchFarmersFast,
  updateFarmerByAdmin,
  updateFarmerStatusByAdmin,
} from '../services/farmerService.js';
import { sendSuccess } from '../utils/apiResponse.js';

const getRequestMeta = (req) => ({
  ipAddress: req.ip || req.socket?.remoteAddress || '',
  userAgent: req.get('user-agent') || '',
});

export const getFarmerStatsController = async (req, res, next) => {
  try {
    const stats = await getFarmerStats(req.query);
    return sendSuccess(res, stats, 'Farmer statistics retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const previewNextFarmerIdController = async (_req, res, next) => {
  try {
    const nextFarmerId = await previewNextFarmerId();
    return sendSuccess(res, { nextFarmerId }, 'Next Farmer ID preview generated.');
  } catch (error) {
    return next(error);
  }
};

export const listFarmersController = async (req, res, next) => {
  try {
    const result = await listFarmers(req.query);
    return sendSuccess(res, result, 'Farmers retrieved successfully.');
  } catch (error) {
    return next(error);
  }
};

export const searchFarmersController = async (req, res, next) => {
  try {
    const farmers = await searchFarmersFast(req.query);
    return sendSuccess(res, { farmers }, 'Farmer search completed.');
  } catch (error) {
    return next(error);
  }
};

export const checkDuplicateFarmerController = async (req, res, next) => {
  try {
    const result = await checkDuplicateFarmer(req.validatedBody);
    return sendSuccess(res, result, 'Duplicate check completed.');
  } catch (error) {
    return next(error);
  }
};

export const createFarmerController = async (req, res, next) => {
  try {
    const farmer = await createFarmer({
      payload: req.validatedBody,
      actorUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(res, { farmer }, 'Farmer registered successfully.', 201);
  } catch (error) {
    return next(error);
  }
};

export const exportFarmersController = async (req, res, next) => {
  try {
    const csv = await exportFarmersCsv(req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="sugarflow-farmers.csv"');
    return res.status(200).send(csv);
  } catch (error) {
    return next(error);
  }
};

export const getFarmerByIdController = async (req, res, next) => {
  try {
    const data = await getFarmerProfileById(req.params.id, req.query);
    return sendSuccess(res, data, 'Farmer profile retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const updateFarmerController = async (req, res, next) => {
  try {
    const farmer = await updateFarmerByAdmin({
      idParam: req.params.id,
      payload: req.validatedBody,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(res, { farmer }, 'Farmer profile updated.');
  } catch (error) {
    return next(error);
  }
};

export const updateFarmerStatusController = async (req, res, next) => {
  try {
    const farmer = await updateFarmerStatusByAdmin({
      idParam: req.params.id,
      status: req.validatedBody.status,
      reason: req.validatedBody.reason,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(
      res,
      { farmer },
      `Farmer account ${req.validatedBody.status === 'ACTIVE' ? 'activated' : 'deactivated'}.`
    );
  } catch (error) {
    return next(error);
  }
};

export const getFarmerSummaryController = async (req, res, next) => {
  try {
    const data = await getFarmerSummary(req.params.id, req.query);
    return sendSuccess(res, data, 'Farmer financial summary retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getFarmerTrolleysController = async (req, res, next) => {
  try {
    const data = await getFarmerTrolleys(req.params.id, req.query);
    return sendSuccess(res, data, 'Farmer trolley entries retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getFarmerReceiptsController = async (req, res, next) => {
  try {
    const data = await getFarmerReceipts(req.params.id, req.query);
    return sendSuccess(res, data, 'Farmer procurement receipts retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getFarmerPaymentsController = async (req, res, next) => {
  try {
    const data = await getFarmerPayments(req.params.id, req.query);
    return sendSuccess(res, data, 'Farmer payment history retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getFarmerLedgerController = async (req, res, next) => {
  try {
    const data = await getFarmerLedger(req.params.id, req.query);
    return sendSuccess(res, data, 'Farmer ledger retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getFarmerActivityController = async (req, res, next) => {
  try {
    const data = await getFarmerActivityHistory(req.params.id);
    return sendSuccess(res, data, 'Farmer activity history retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getFarmerCardController = async (req, res, next) => {
  try {
    const card = await getFarmerCardData(req.params.id);
    return sendSuccess(res, { card }, 'Farmer card data retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getFarmerStatementController = async (req, res, next) => {
  try {
    const statement = await getFarmerStatementData(req.params.id, req.query);
    return sendSuccess(res, { statement }, 'Farmer statement retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const createFarmerUpdateRequestController = async (req, res, next) => {
  try {
    const request = await createFarmerUpdateRequest({
      idParam: req.params.id,
      payload: req.validatedBody,
      actorUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(res, { request }, 'Farmer update request submitted for Master Admin approval.', 201);
  } catch (error) {
    return next(error);
  }
};

export const listFarmerUpdateRequestsController = async (req, res, next) => {
  try {
    const requests = await listFarmerUpdateRequests(req.query);
    return sendSuccess(res, { requests }, 'Farmer profile update requests retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const reviewFarmerUpdateRequestController = async (req, res, next) => {
  try {
    const result = await reviewFarmerUpdateRequest({
      requestId: req.params.requestId,
      decision: req.validatedBody.decision,
      reviewNotes: req.validatedBody.reviewNotes,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(
      res,
      result,
      `Farmer update request ${req.validatedBody.decision.toLowerCase()}.`
    );
  } catch (error) {
    return next(error);
  }
};
