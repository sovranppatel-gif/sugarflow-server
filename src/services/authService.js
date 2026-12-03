import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { AppError } from '../utils/apiResponse.js';
import { generateCsrfToken } from '../utils/cookieUtils.js';
import { getShiftByCode, getShiftsWithCurrent } from './shiftService.js';

const recordAuthLog = async ({
  actor = null,
  actorUsername = 'unknown',
  actorRole = 'UNKNOWN',
  action,
  description,
  reqMeta = {},
  metadata = {},
}) => {
  try {
    await ActivityLog.create({
      actor,
      actorUsername,
      actorRole,
      action,
      module: 'AUTH',
      description,
      ipAddress: reqMeta.ipAddress || '',
      userAgent: reqMeta.userAgent || '',
      metadata,
      isSynthetic: false,
    });
  } catch (err) {
    console.error('[ActivityLog Error]', err.message);
  }
};

export const enrichUserPayload = async (userDoc) => {
  const user = userDoc.toJSON ? userDoc.toJSON() : { ...userDoc };
  delete user.passwordHash;
  const assignedShiftDetails = user.assignedShift
    ? await getShiftByCode(user.assignedShift)
    : null;
  return {
    ...user,
    assignedShiftDetails,
  };
};

export const authenticatePortalUser = async ({
  identifier,
  password,
  expectedRole,
  rememberMe = false,
  reqMeta = {},
}) => {
  const trimmed = identifier.trim();
  const lower = trimmed.toLowerCase();
  const upper = trimmed.toUpperCase();

  const query =
    expectedRole === 'MASTER_ADMIN'
      ? { $or: [{ username: lower }, { email: lower }] }
      : { $or: [{ username: lower }, { employeeId: upper }] };

  const user = await User.findOne(query).select('+passwordHash');

  if (!user) {
    await recordAuthLog({
      actorUsername: lower,
      actorRole: expectedRole,
      action: 'LOGIN_FAILED',
      description: `Failed ${expectedRole} login attempt for unknown identifier "${trimmed}"`,
      reqMeta,
    });
    throw new AppError(401, 'Invalid credentials. Please check your login ID and password.', 'INVALID_CREDENTIALS');
  }

  const passwordValid = await bcrypt.compare(password, user.passwordHash);
  if (!passwordValid) {
    await recordAuthLog({
      actor: user._id,
      actorUsername: user.username,
      actorRole: user.role,
      action: 'LOGIN_FAILED',
      description: `Invalid password entered for account "${user.username}"`,
      reqMeta,
    });
    throw new AppError(401, 'Invalid credentials. Please check your login ID and password.', 'INVALID_CREDENTIALS');
  }

  if (user.role !== expectedRole) {
    await recordAuthLog({
      actor: user._id,
      actorUsername: user.username,
      actorRole: user.role,
      action: 'ROLE_MISMATCH',
      description: `Account "${user.username}" (${user.role}) attempted login via ${expectedRole} portal`,
      reqMeta,
    });
    throw new AppError(
      403,
      expectedRole === 'MASTER_ADMIN'
        ? 'Access denied. This portal is restricted to Master Admin accounts.'
        : 'Access denied. Master Admin accounts must use the Master Admin login portal.',
      'ROLE_MISMATCH'
    );
  }

  if (user.status !== 'ACTIVE') {
    await recordAuthLog({
      actor: user._id,
      actorUsername: user.username,
      actorRole: user.role,
      action: 'LOGIN_INACTIVE',
      description: `Inactive account "${user.username}" attempted to log in`,
      reqMeta,
    });
    throw new AppError(
      403,
      'Your account is currently inactive. Please contact Master Admin.',
      'ACCOUNT_INACTIVE'
    );
  }

  user.lastLogin = new Date();
  await user.save();

  const expiresIn = rememberMe ? '7d' : env.jwtExpiresIn;
  const token = jwt.sign(
    {
      sub: user._id.toString(),
      userId: user.userId,
      role: user.role,
      sessionVersion: user.sessionVersion || 1,
    },
    env.jwtSecret,
    { expiresIn }
  );

  const csrfToken = generateCsrfToken();

  await recordAuthLog({
    actor: user._id,
    actorUsername: user.username,
    actorRole: user.role,
    action: 'LOGIN_SUCCESS',
    description: `${user.fullName} (${user.role}) logged in successfully`,
    reqMeta,
    metadata: { rememberMe },
  });

  const enrichedUser = await enrichUserPayload(user);
  const { currentShift } = await getShiftsWithCurrent();

  return {
    user: enrichedUser,
    currentShift,
    token,
    csrfToken,
  };
};

export const changeUserPassword = async ({ userId, currentPassword, newPassword, reqMeta = {} }) => {
  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new AppError(404, 'User not found.', 'USER_NOT_FOUND');
  }

  const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isMatch) {
    throw new AppError(400, 'Current password is incorrect.', 'INVALID_CURRENT_PASSWORD');
  }

  if (currentPassword === newPassword) {
    throw new AppError(400, 'New password must be different from current password.', 'PASSWORD_UNCHANGED');
  }

  user.passwordHash = await bcrypt.hash(newPassword, 10);
  user.mustChangePassword = false;
  await user.save();

  await recordAuthLog({
    actor: user._id,
    actorUsername: user.username,
    actorRole: user.role,
    action: 'PASSWORD_CHANGED',
    description: `${user.fullName} updated their account password`,
    reqMeta,
  });

  return enrichUserPayload(user);
};

export const skipInitialPasswordChange = async ({ userId, reqMeta = {} }) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError(404, 'User not found.', 'USER_NOT_FOUND');
  }

  if (user.mustChangePassword) {
    user.mustChangePassword = false;
    await user.save();

    await recordAuthLog({
      actor: user._id,
      actorUsername: user.username,
      actorRole: user.role,
      action: 'PASSWORD_CHANGE_SKIPPED',
      description: `${user.fullName} skipped the initial temporary password change prompt`,
      reqMeta,
    });
  }

  return enrichUserPayload(user);
};

export const logUserLogout = async (user, reqMeta = {}) => {
  if (!user) return;
  await recordAuthLog({
    actor: user._id,
    actorUsername: user.username,
    actorRole: user.role,
    action: 'LOGOUT',
    description: `${user.fullName} logged out`,
    reqMeta,
  });
};
