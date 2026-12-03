import {
  getShiftEmployeesList,
  getShiftHandoverQueue,
  getShiftOverviewData,
  getShiftSummaryReport,
  getShiftsWithCurrent,
  resolveShiftDoc,
  updateCoordinatedShiftSchedule,
} from '../services/shiftService.js';
import { bulkAssignEmployeesToShift } from '../services/employeeService.js';
import { formatShiftTiming, getShiftDurationMinutes } from '../utils/shiftUtils.js';
import { sendSuccess } from '../utils/apiResponse.js';

const getRequestMeta = (req) => ({
  ipAddress: req.ip || req.socket?.remoteAddress || '',
  userAgent: req.get('user-agent') || '',
});

export const getCurrentShift = async (_req, res, next) => {
  try {
    const data = await getShiftsWithCurrent(new Date());
    return sendSuccess(res, data, 'Shift configuration retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const listShiftsController = async (_req, res, next) => {
  try {
    const data = await getShiftsWithCurrent(new Date());
    return sendSuccess(res, data, 'Shifts retrieved successfully.');
  } catch (error) {
    return next(error);
  }
};

export const getShiftOverviewController = async (_req, res, next) => {
  try {
    const data = await getShiftOverviewData();
    return sendSuccess(res, data, 'Shift overview retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getShiftByIdController = async (req, res, next) => {
  try {
    const shift = await resolveShiftDoc(req.params.id);
    return sendSuccess(
      res,
      {
        shift: {
          ...shift,
          durationHours: Math.round(getShiftDurationMinutes(shift.startTime, shift.endTime) / 60),
          timingLabel: formatShiftTiming(shift),
        },
      },
      'Shift details retrieved.'
    );
  } catch (error) {
    return next(error);
  }
};

export const updateShiftScheduleController = async (req, res, next) => {
  try {
    const result = await updateCoordinatedShiftSchedule({
      schedules: req.validatedBody.schedules,
      reason: req.validatedBody.reason,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(res, result, 'Shift schedule updated successfully.');
  } catch (error) {
    return next(error);
  }
};

export const bulkAssignShiftController = async (req, res, next) => {
  try {
    const results = await bulkAssignEmployeesToShift({
      employeeIds: req.validatedBody.employeeIds,
      newShiftCode: req.validatedBody.newShiftCode,
      effectiveFrom: req.validatedBody.effectiveFrom,
      reason: req.validatedBody.reason,
      adminUser: req.user,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(res, { results }, 'Bulk shift assignment processed.');
  } catch (error) {
    return next(error);
  }
};

export const getShiftEmployeesController = async (req, res, next) => {
  try {
    const data = await getShiftEmployeesList(req.params.id);
    return sendSuccess(res, data, 'Shift employees retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getShiftSummaryController = async (req, res, next) => {
  try {
    const data = await getShiftSummaryReport(req.params.id, req.query);
    return sendSuccess(res, data, 'Shift summary retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getHandoverQueueController = async (_req, res, next) => {
  try {
    const data = await getShiftHandoverQueue();
    return sendSuccess(res, data, 'Shift handover queue retrieved.');
  } catch (error) {
    return next(error);
  }
};
