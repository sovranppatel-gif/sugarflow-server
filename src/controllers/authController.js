import {
  authenticatePortalUser,
  changeUserPassword,
  enrichUserPayload,
  logUserLogout,
  skipInitialPasswordChange,
} from '../services/authService.js';
import { getShiftsWithCurrent } from '../services/shiftService.js';
import {
  clearAuthCookies,
  generateCsrfToken,
  getCookieOptions,
  setAuthCookies,
} from '../utils/cookieUtils.js';
import { sendSuccess } from '../utils/apiResponse.js';

const getRequestMeta = (req) => ({
  ipAddress: req.ip || req.socket?.remoteAddress || '',
  userAgent: req.get('user-agent') || '',
});

export const adminLogin = async (req, res, next) => {
  try {
    const { identifier, password, rememberMe } = req.validatedBody;
    const result = await authenticatePortalUser({
      identifier,
      password,
      expectedRole: 'MASTER_ADMIN',
      rememberMe,
      reqMeta: getRequestMeta(req),
    });

    setAuthCookies(res, result.token, result.csrfToken, rememberMe);

    return sendSuccess(
      res,
      {
        user: result.user,
        currentShift: result.currentShift,
        csrfToken: result.csrfToken,
      },
      'Master Admin login successful.'
    );
  } catch (error) {
    return next(error);
  }
};

export const employeeLogin = async (req, res, next) => {
  try {
    const { employeeLoginId, password, rememberMe } = req.validatedBody;
    const result = await authenticatePortalUser({
      identifier: employeeLoginId,
      password,
      expectedRole: 'EMPLOYEE',
      rememberMe,
      reqMeta: getRequestMeta(req),
    });

    setAuthCookies(res, result.token, result.csrfToken, rememberMe);

    return sendSuccess(
      res,
      {
        user: result.user,
        currentShift: result.currentShift,
        csrfToken: result.csrfToken,
      },
      'Employee login successful.'
    );
  } catch (error) {
    return next(error);
  }
};

export const getMe = async (req, res, next) => {
  try {
    const user = await enrichUserPayload(req.user);
    const { currentShift } = await getShiftsWithCurrent();

    let csrfToken = req.cookies?.sugarflow_csrf;
    if (!csrfToken) {
      csrfToken = generateCsrfToken();
      res.cookie('sugarflow_csrf', csrfToken, getCookieOptions(false));
    }

    return sendSuccess(res, { user, currentShift, csrfToken }, 'Authenticated session active.');
  } catch (error) {
    return next(error);
  }
};

export const logout = async (req, res, next) => {
  try {
    await logUserLogout(req.user, getRequestMeta(req));
    clearAuthCookies(res);
    return sendSuccess(res, {}, 'Logged out successfully.');
  } catch (error) {
    return next(error);
  }
};

export const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.validatedBody;
    const updatedUser = await changeUserPassword({
      userId: req.user._id,
      currentPassword,
      newPassword,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(res, { user: updatedUser }, 'Password updated successfully.');
  } catch (error) {
    return next(error);
  }
};

export const skipPasswordChange = async (req, res, next) => {
  try {
    const updatedUser = await skipInitialPasswordChange({
      userId: req.user._id,
      reqMeta: getRequestMeta(req),
    });
    return sendSuccess(
      res,
      { user: updatedUser },
      'Password change skipped for now. You can update your password anytime from My Profile.'
    );
  } catch (error) {
    return next(error);
  }
};
