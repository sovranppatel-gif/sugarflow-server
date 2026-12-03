import { getAdminDashboardData, getEmployeeDashboardData } from '../services/dashboardService.js';
import { sendSuccess } from '../utils/apiResponse.js';

export const getAdminDashboard = async (_req, res, next) => {
  try {
    const data = await getAdminDashboardData();
    return sendSuccess(res, data, 'Master Admin dashboard metrics retrieved.');
  } catch (error) {
    return next(error);
  }
};

export const getEmployeeDashboard = async (req, res, next) => {
  try {
    const data = await getEmployeeDashboardData(req.user);
    return sendSuccess(res, data, 'Employee dashboard metrics retrieved.');
  } catch (error) {
    return next(error);
  }
};
