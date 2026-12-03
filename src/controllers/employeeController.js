import {
  assignShiftToEmployee,
  createEmployee,
  exportEmployeesCsv,
  getEmployeeActivityLogsList,
  getEmployeeApprovalRequestsList,
  getEmployeeDetails,
  getEmployeeEntriesHistory,
  getEmployeeSelfProfile,
  getEmployeeShiftHistoryList,
  getEmployeeShiftSummaryData,
  getEmployeeStats,
  listEmployees,
  previewNextEmployeeCredentials,
  resetEmployeePasswordByAdmin,
  updateEmployeeDetails,
  updateEmployeeStatus,
} from '../services/employeeService.js';
import { sendSuccess } from '../utils/apiResponse.js';

const getRequestMeta = (req) => ({
  ipAddress: req.ip || req.socket?.remoteAddress || '',
  userAgent: req.get('user-agent') || '',
});

// --- Master Admin Employee Management ---

export const listEmployeesController = async (req, res, next) => {
  try {
    const result = await listEmployees(req.query);
    return sendSuccess(res, result, 'Employees retrieved successfully.');
  } catch (error) {
    return next(error);
  }
};

export const getEmployeeStatsController = async (_req, res, next) => {
  try {
    const stats = await getEmployeeStats();
    return sendSuccess(res, stats, 'Employee statistics retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const previewNextEmployeeController = async (req, res, next) => {
  try {
    const preview = await previewNextEmployeeCredentials(req.query.fullName || '');
    return sendSuccess(res, preview, 'Next employee ID preview generated.');
  } catch (error) {
    return next(error);
  }
};

export const exportEmployeesController = async (req, res, next) => {
  try {
    const csv = await exportEmployeesCsv(req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="sugarflow-employees.csv"');
    return res.status(200).send(csv);
  } catch (error) {
    return next(error);
  }
};

export const createEmployeeController = async (req, res, next) => {
  try {
    const employee = await createEmployee({
      payload: req.validatedBody,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(res, { employee }, 'Employee registered successfully.', 201);
  } catch (error) {
    return next(error);
  }
};

export const getEmployeeByIdController = async (req, res, next) => {
  try {
    const data = await getEmployeeDetails(req.params.id);
    return sendSuccess(res, data, 'Employee profile retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const updateEmployeeController = async (req, res, next) => {
  try {
    const employee = await updateEmployeeDetails({
      idParam: req.params.id,
      payload: req.validatedBody,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(res, { employee }, 'Employee updated successfully.');
  } catch (error) {
    return next(error);
  }
};

export const updateEmployeeStatusController = async (req, res, next) => {
  try {
    const employee = await updateEmployeeStatus({
      idParam: req.params.id,
      status: req.validatedBody.status,
      reason: req.validatedBody.reason,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(
      res,
      { employee },
      `Employee account ${req.validatedBody.status === 'ACTIVE' ? 'activated' : 'deactivated'}.`
    );
  } catch (error) {
    return next(error);
  }
};

export const resetEmployeePasswordController = async (req, res, next) => {
  try {
    const result = await resetEmployeePasswordByAdmin({
      idParam: req.params.id,
      newPassword: req.validatedBody.newPassword,
      mustChangePassword: req.validatedBody.mustChangePassword,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(
      res,
      result,
      'Temporary password set and previous sessions invalidated.'
    );
  } catch (error) {
    return next(error);
  }
};

export const assignEmployeeShiftController = async (req, res, next) => {
  try {
    const result = await assignShiftToEmployee({
      idParam: req.params.id,
      newShiftCode: req.validatedBody.newShiftCode,
      effectiveFrom: req.validatedBody.effectiveFrom,
      reason: req.validatedBody.reason,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(
      res,
      result,
      result.mode === 'SCHEDULED'
        ? 'Shift assignment scheduled for effective date.'
        : 'Employee shift updated successfully.'
    );
  } catch (error) {
    return next(error);
  }
};

export const getEmployeeEntriesController = async (req, res, next) => {
  try {
    const data = await getEmployeeEntriesHistory(req.params.id, req.query);
    return sendSuccess(res, data, 'Employee trolley entries retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getEmployeeShiftHistoryController = async (req, res, next) => {
  try {
    const history = await getEmployeeShiftHistoryList(req.params.id);
    return sendSuccess(res, { history }, 'Shift assignment history retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getEmployeeActivityController = async (req, res, next) => {
  try {
    const logs = await getEmployeeActivityLogsList(req.params.id, req.query);
    return sendSuccess(res, { logs }, 'Employee activity logs retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getEmployeeApprovalRequestsController = async (req, res, next) => {
  try {
    const requests = await getEmployeeApprovalRequestsList(req.params.id);
    return sendSuccess(res, { requests }, 'Employee approval requests retrieved.');
  } catch (error) {
    return next(error);
  }
};

// --- Employee Self-Service ---

export const getSelfProfileController = async (req, res, next) => {
  try {
    const data = await getEmployeeSelfProfile(req.user);
    return sendSuccess(res, data, 'Employee profile retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getSelfShiftSummaryController = async (req, res, next) => {
  try {
    const data = await getEmployeeShiftSummaryData(req.user, req.query);
    return sendSuccess(res, data, 'Employee shift summary retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getSelfEntriesController = async (req, res, next) => {
  try {
    const data = await getEmployeeEntriesHistory(req.user._id.toString(), req.query);
    return sendSuccess(res, data, 'Your weighment entries retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getSelfRequestsController = async (req, res, next) => {
  try {
    const requests = await getEmployeeApprovalRequestsList(req.user._id.toString());
    return sendSuccess(res, { requests }, 'Your approval requests retrieved.');
  } catch (error) {
    return next(error);
  }
};
