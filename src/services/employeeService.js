import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Shift } from '../models/Shift.js';
import { TrolleyEntry } from '../models/TrolleyEntry.js';
import { ApprovalRequest } from '../models/ApprovalRequest.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { ShiftAssignmentHistory } from '../models/ShiftAssignmentHistory.js';
import { Counter, getNextSequence } from '../models/Counter.js';
import { AppError } from '../utils/apiResponse.js';
import {
  formatShiftTiming,
  getISTComponents,
  getISTDayBoundsInUTC,
  getOperationalShiftDateIST,
  getOperationalShiftWindowUTC,
} from '../utils/shiftUtils.js';
import { applyDueShiftAssignments, getShiftByCode, getShiftsWithCurrent } from './shiftService.js';

const getMaxExistingEmployeeSequence = async () => {
  const existing = await User.find({ employeeId: /^EMP-\d+$/ })
    .select('employeeId')
    .lean();

  let maxSeq = 0;
  for (const row of existing) {
    const match = /^EMP-(\d+)$/.exec(row.employeeId || '');
    if (match) {
      const num = Number(match[1]);
      if (num > maxSeq) maxSeq = num;
    }
  }
  return maxSeq;
};

const formatEmployeeId = (seq) => `EMP-${String(seq).padStart(4, '0')}`;
const formatUserId = (seq) => `USR-EMP-${String(seq).padStart(4, '0')}`;

export const suggestLoginIdFromName = (fullName, seq) => {
  const firstWord = (fullName || 'emp')
    .trim()
    .toLowerCase()
    .split(/\s+/)[0]
    .replace(/[^a-z0-9]/g, '');
  const prefix = firstWord.length >= 2 ? firstWord.slice(0, 12) : 'emp';
  return `${prefix}${String(seq).padStart(4, '0')}`;
};

export const previewNextEmployeeCredentials = async (fullName = '') => {
  const [counterDoc, maxExisting] = await Promise.all([
    Counter.findById('EMPLOYEE_ID').lean(),
    getMaxExistingEmployeeSequence(),
  ]);
  const nextSeq = Math.max(counterDoc?.seq || 0, maxExisting) + 1;
  return {
    nextEmployeeId: formatEmployeeId(nextSeq),
    suggestedUsername: suggestLoginIdFromName(fullName, nextSeq),
  };
};

const resolveEmployeeDoc = async (idParam) => {
  let user = null;
  if (mongoose.Types.ObjectId.isValid(idParam)) {
    user = await User.findOne({ _id: idParam, role: 'EMPLOYEE' });
  }
  if (!user) {
    user = await User.findOne({
      role: 'EMPLOYEE',
      $or: [{ employeeId: String(idParam).toUpperCase() }, { userId: String(idParam) }],
    });
  }
  if (!user) {
    throw new AppError(404, 'Employee account not found.', 'EMPLOYEE_NOT_FOUND');
  }
  return user;
};

export const getEmployeeStats = async () => {
  await applyDueShiftAssignments();
  const now = new Date();
  const { currentShift } = await getShiftsWithCurrent(now);

  const [totalEmployees, activeEmployees, inactiveEmployees, shiftCounts] = await Promise.all([
    User.countDocuments({ role: 'EMPLOYEE' }),
    User.countDocuments({ role: 'EMPLOYEE', status: 'ACTIVE' }),
    User.countDocuments({ role: 'EMPLOYEE', status: 'INACTIVE' }),
    User.aggregate([
      { $match: { role: 'EMPLOYEE' } },
      { $group: { _id: '$assignedShift', count: { $sum: 1 } } },
    ]),
  ]);

  const shiftMap = new Map(shiftCounts.map((s) => [s._id, s.count]));

  return {
    totalEmployees,
    activeEmployees,
    inactiveEmployees,
    shiftACount: shiftMap.get('SHIFT_A') || 0,
    shiftBCount: shiftMap.get('SHIFT_B') || 0,
    shiftCCount: shiftMap.get('SHIFT_C') || 0,
    currentShiftCount: shiftMap.get(currentShift.shiftCode) || 0,
    currentShift,
  };
};

const buildEmployeeFilterQuery = ({ search, shift, status, designation }) => {
  const query = { role: 'EMPLOYEE' };
  if (shift && ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'].includes(shift)) {
    query.assignedShift = shift;
  }
  if (status && ['ACTIVE', 'INACTIVE'].includes(status)) {
    query.status = status;
  }
  if (designation && designation !== 'ALL') {
    query.designation = designation;
  }
  if (search && search.trim()) {
    const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    query.$or = [
      { fullName: regex },
      { employeeId: regex },
      { username: regex },
      { mobile: regex },
      { email: regex },
    ];
  }
  return query;
};

export const listEmployees = async ({
  page = 1,
  limit = 10,
  search = '',
  shift = '',
  status = '',
  designation = '',
  sortBy = 'createdAt',
  sortOrder = 'desc',
}) => {
  await applyDueShiftAssignments();

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 10));
  const query = buildEmployeeFilterQuery({ search, shift, status, designation });

  const allowedSortFields = new Set([
    'employeeId',
    'fullName',
    'joiningDate',
    'lastLogin',
    'status',
    'assignedShift',
    'createdAt',
  ]);
  const resolvedSortField = allowedSortFields.has(sortBy) ? sortBy : 'createdAt';
  const resolvedSortDir = sortOrder === 'asc' ? 1 : -1;

  const [total, rows, shiftsData] = await Promise.all([
    User.countDocuments(query),
    User.find(query)
      .select('-passwordHash')
      .sort({ [resolvedSortField]: resolvedSortDir })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    getShiftsWithCurrent(),
  ]);

  const shiftMap = new Map(shiftsData.shifts.map((s) => [s.shiftCode, s]));
  const { startUtc, endUtc } = getISTDayBoundsInUTC(new Date());
  const employeeObjectIds = rows.map((r) => r._id);

  // Count distinct trolley entries touched today by each employee
  const todayEntriesDocs = await TrolleyEntry.find({
    isDeleted: false,
    $or: [
      { recordedBy: { $in: employeeObjectIds }, loadedAt: { $gte: startUtc, $lte: endUtc } },
      { completedBy: { $in: employeeObjectIds }, emptyAt: { $gte: startUtc, $lte: endUtc } },
    ],
  })
    .select('recordedBy completedBy loadedAt emptyAt')
    .lean();

  const todayCountMap = new Map();
  for (const entry of todayEntriesDocs) {
    const recId = entry.recordedBy ? String(entry.recordedBy) : null;
    const compId = entry.completedBy ? String(entry.completedBy) : null;
    if (recId && entry.loadedAt >= startUtc && entry.loadedAt <= endUtc) {
      todayCountMap.set(recId, (todayCountMap.get(recId) || 0) + 1);
    } else if (compId && entry.emptyAt && entry.emptyAt >= startUtc && entry.emptyAt <= endUtc && compId !== recId) {
      todayCountMap.set(compId, (todayCountMap.get(compId) || 0) + 1);
    }
  }

  const employees = rows.map((emp) => {
    const shiftInfo = emp.assignedShift ? shiftMap.get(emp.assignedShift) : null;
    return {
      ...emp,
      shiftTiming: shiftInfo ? shiftInfo.timingLabel : 'Not Assigned',
      todayEntryCount: todayCountMap.get(String(emp._id)) || 0,
    };
  });

  return {
    employees,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
};

export const exportEmployeesCsv = async (filters) => {
  await applyDueShiftAssignments();
  const query = buildEmployeeFilterQuery(filters);
  const [rows, shiftsData] = await Promise.all([
    User.find(query).select('-passwordHash').sort({ employeeId: 1 }).lean(),
    getShiftsWithCurrent(),
  ]);
  const shiftMap = new Map(shiftsData.shifts.map((s) => [s.shiftCode, s]));

  const escapeCsv = (val) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = [
    'Employee ID',
    'Full Name',
    'Login ID',
    'Mobile',
    'Email',
    'Designation',
    'Assigned Shift',
    'Shift Timing',
    'Status',
    'Joining Date',
    'Last Login',
  ];

  const lines = [headers.join(',')];
  for (const emp of rows) {
    const shiftInfo = emp.assignedShift ? shiftMap.get(emp.assignedShift) : null;
    lines.push(
      [
        emp.employeeId || '',
        emp.fullName,
        emp.username,
        emp.mobile || '',
        emp.email || '',
        emp.designation || '',
        shiftInfo?.shiftName || emp.assignedShift || '',
        shiftInfo?.timingLabel || '',
        emp.status,
        emp.joiningDate ? new Date(emp.joiningDate).toISOString().split('T')[0] : '',
        emp.lastLogin ? new Date(emp.lastLogin).toISOString() : '',
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  return lines.join('\n');
};

export const createEmployee = async ({ payload, adminUser, reqMeta = {} }) => {
  const normalizedUsername = payload.username.trim().toLowerCase();
  const normalizedEmail = payload.email ? payload.email.trim().toLowerCase() : '';

  const existingUsername = await User.findOne({ username: normalizedUsername }).lean();
  if (existingUsername) {
    throw new AppError(409, `Login ID "${normalizedUsername}" is already in use.`, 'DUPLICATE_USERNAME');
  }

  if (normalizedEmail) {
    const existingEmail = await User.findOne({ email: normalizedEmail }).lean();
    if (existingEmail) {
      throw new AppError(409, `Email "${normalizedEmail}" is already registered.`, 'DUPLICATE_EMAIL');
    }
  }

  const maxExisting = await getMaxExistingEmployeeSequence();
  const seq = await getNextSequence('EMPLOYEE_ID', maxExisting);
  const employeeId = formatEmployeeId(seq);
  const userId = formatUserId(seq);

  const passwordHash = await bcrypt.hash(payload.password, 10);
  const joiningDate = payload.joiningDate ? new Date(payload.joiningDate) : new Date();

  const shiftDoc = await Shift.findOne({ shiftCode: payload.assignedShift }).lean();
  if (!shiftDoc) {
    throw new AppError(400, `Shift ${payload.assignedShift} is not configured.`, 'SHIFT_NOT_FOUND');
  }

  const created = await User.create({
    userId,
    employeeId,
    fullName: payload.fullName,
    fathersName: payload.fathersName || '',
    username: normalizedUsername,
    email: normalizedEmail || undefined,
    mobile: payload.mobile,
    alternateMobile: payload.alternateMobile || '',
    address: payload.address || '',
    villageCity: payload.villageCity || '',
    district: payload.district || '',
    state: payload.state || '',
    photoUrl: payload.photoUrl || '',
    passwordHash,
    role: 'EMPLOYEE', // Always locked to EMPLOYEE
    designation: payload.designation,
    joiningDate,
    assignedShift: payload.assignedShift,
    status: payload.status || 'ACTIVE',
    remarks: payload.remarks || '',
    mustChangePassword: payload.mustChangePassword ?? true,
    sessionVersion: 1,
    createdBy: adminUser._id,
    isSynthetic: false,
  });

  await ShiftAssignmentHistory.create({
    employeeId: created._id,
    employeeCode: employeeId,
    previousShiftId: null,
    previousShiftCode: null,
    newShiftId: shiftDoc._id,
    newShiftCode: shiftDoc.shiftCode,
    effectiveFrom: joiningDate,
    effectiveTo: null,
    status: 'ACTIVE',
    assignedBy: adminUser._id,
    reason: 'Initial shift assignment on employee registration',
    isSynthetic: false,
  });

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action: 'EMPLOYEE_CREATED',
    module: 'EMPLOYEES',
    description: `Registered employee ${created.fullName} (${employeeId}) assigned to ${shiftDoc.shiftName}`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetUserId: created._id,
      employeeId,
      username: created.username,
      assignedShift: created.assignedShift,
      designation: created.designation,
    },
  });

  const shiftDetails = await getShiftByCode(created.assignedShift);
  const sanitized = created.toJSON();
  return {
    ...sanitized,
    assignedShiftDetails: shiftDetails,
  };
};

export const getEmployeeDetails = async (idParam) => {
  const employee = await resolveEmployeeDoc(idParam);
  await applyDueShiftAssignments(employee._id);
  const refreshed = await User.findById(employee._id).select('-passwordHash').lean();

  const { startUtc, endUtc } = getISTDayBoundsInUTC(new Date());

  const [
    assignedShiftDetails,
    scheduledAssignment,
    entriesInitiatedCount,
    weighmentsCompletedCount,
    totalDistinctEntriesCount,
    todayEntriesCount,
    pendingWeighmentsCount,
    caneRecordedAgg,
    editRequestsCount,
    deleteRequestsCount,
    approvedRequestsCount,
    rejectedRequestsCount,
  ] = await Promise.all([
    getShiftByCode(refreshed.assignedShift),
    ShiftAssignmentHistory.findOne({
      employeeId: refreshed._id,
      status: 'SCHEDULED',
    })
      .sort({ effectiveFrom: 1 })
      .lean(),
    TrolleyEntry.countDocuments({ isDeleted: false, recordedBy: refreshed._id }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      completedBy: refreshed._id,
      weighmentStatus: 'COMPLETED',
    }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      $or: [{ recordedBy: refreshed._id }, { completedBy: refreshed._id }],
    }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      $or: [
        { recordedBy: refreshed._id, loadedAt: { $gte: startUtc, $lte: endUtc } },
        { completedBy: refreshed._id, emptyAt: { $gte: startUtc, $lte: endUtc } },
      ],
    }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      recordedBy: refreshed._id,
      weighmentStatus: 'PENDING_WEIGHMENT',
    }),
    TrolleyEntry.aggregate([
      {
        $match: {
          isDeleted: false,
          weighmentStatus: 'COMPLETED',
          $or: [{ recordedBy: refreshed._id }, { completedBy: refreshed._id }],
        },
      },
      {
        $group: {
          _id: null,
          totalQuintals: { $sum: '$netWeightQuintals' },
        },
      },
    ]),
    ApprovalRequest.countDocuments({ requestedBy: refreshed._id, requestType: 'EDIT_RECEIPT' }),
    ApprovalRequest.countDocuments({ requestedBy: refreshed._id, requestType: 'DELETE_RECEIPT' }),
    ApprovalRequest.countDocuments({ requestedBy: refreshed._id, status: 'APPROVED' }),
    ApprovalRequest.countDocuments({ requestedBy: refreshed._id, status: 'REJECTED' }),
  ]);

  return {
    employee: {
      ...refreshed,
      assignedShiftDetails,
      scheduledAssignment,
    },
    summary: {
      totalTrolleyEntries: totalDistinctEntriesCount,
      entriesInitiated: entriesInitiatedCount,
      weighmentsCompleted: weighmentsCompletedCount,
      todayEntries: todayEntriesCount,
      completedWeighments: weighmentsCompletedCount,
      pendingWeighments: pendingWeighmentsCount,
      totalSugarcaneRecordedQuintals: Number((caneRecordedAgg[0]?.totalQuintals || 0).toFixed(2)),
      editRequests: editRequestsCount,
      deleteRequests: deleteRequestsCount,
      approvedRequests: approvedRequestsCount,
      rejectedRequests: rejectedRequestsCount,
    },
  };
};

export const updateEmployeeDetails = async ({ idParam, payload, adminUser, reqMeta = {} }) => {
  const employee = await resolveEmployeeDoc(idParam);
  await applyDueShiftAssignments(employee._id);

  if (payload.username && payload.username !== employee.username) {
    const dup = await User.findOne({
      username: payload.username.toLowerCase(),
      _id: { $ne: employee._id },
    }).lean();
    if (dup) {
      throw new AppError(409, `Login ID "${payload.username}" is already taken.`, 'DUPLICATE_USERNAME');
    }
  }

  if (payload.email && payload.email !== employee.email) {
    const dupEmail = await User.findOne({
      email: payload.email.toLowerCase(),
      _id: { $ne: employee._id },
    }).lean();
    if (dupEmail) {
      throw new AppError(409, `Email "${payload.email}" is already registered.`, 'DUPLICATE_EMAIL');
    }
  }

  const trackedFields = [
    'fullName',
    'fathersName',
    'mobile',
    'alternateMobile',
    'email',
    'address',
    'villageCity',
    'district',
    'state',
    'photoUrl',
    'designation',
    'assignedShift',
    'status',
    'remarks',
    'username',
  ];

  const changes = {};
  for (const field of trackedFields) {
    if (payload[field] !== undefined) {
      const nextVal = field === 'email' && payload[field] === '' ? undefined : payload[field];
      const prevVal = employee[field];
      if (String(prevVal ?? '') !== String(nextVal ?? '')) {
        changes[field] = { from: prevVal ?? '', to: nextVal ?? '' };
      }
      employee[field] = nextVal;
    }
  }

  if (payload.joiningDate) {
    const nextDate = new Date(payload.joiningDate);
    if (String(employee.joiningDate?.toISOString().split('T')[0]) !== payload.joiningDate) {
      changes.joiningDate = { from: employee.joiningDate, to: nextDate };
    }
    employee.joiningDate = nextDate;
  }

  if (changes.status?.to === 'INACTIVE') {
    employee.deactivatedAt = new Date();
    employee.deactivatedBy = adminUser._id;
    employee.sessionVersion = (employee.sessionVersion || 1) + 1;
  }

  if (changes.assignedShift) {
    const [prevShiftDoc, newShiftDoc] = await Promise.all([
      changes.assignedShift.from ? Shift.findOne({ shiftCode: changes.assignedShift.from }).lean() : null,
      Shift.findOne({ shiftCode: changes.assignedShift.to }).lean(),
    ]);
    if (newShiftDoc) {
      const now = new Date();
      await ShiftAssignmentHistory.updateMany(
        { employeeId: employee._id, status: 'ACTIVE' },
        { $set: { status: 'SUPERSEDED', effectiveTo: now } }
      );
      await ShiftAssignmentHistory.create({
        employeeId: employee._id,
        employeeCode: employee.employeeId,
        previousShiftId: prevShiftDoc?._id || null,
        previousShiftCode: changes.assignedShift.from || null,
        newShiftId: newShiftDoc._id,
        newShiftCode: newShiftDoc.shiftCode,
        effectiveFrom: now,
        effectiveTo: null,
        status: 'ACTIVE',
        assignedBy: adminUser._id,
        reason: payload.shiftChangeReason || 'Updated from Edit Employee form',
        isSynthetic: false,
      });
    }
  }

  await employee.save();

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action: 'EMPLOYEE_UPDATED',
    module: 'EMPLOYEES',
    description: `Updated profile for ${employee.fullName} (${employee.employeeId})`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetUserId: employee._id,
      employeeId: employee.employeeId,
      changes,
    },
  });

  const assignedShiftDetails = await getShiftByCode(employee.assignedShift);
  return {
    ...employee.toJSON(),
    assignedShiftDetails,
  };
};

export const updateEmployeeStatus = async ({ idParam, status, reason, adminUser, reqMeta = {} }) => {
  const employee = await resolveEmployeeDoc(idParam);

  if (status === 'INACTIVE' && (!reason || reason.trim().length < 3)) {
    throw new AppError(400, 'Please provide a reason for deactivating this account.', 'REASON_REQUIRED');
  }

  const prevStatus = employee.status;
  employee.status = status;
  employee.statusReason = reason || (status === 'ACTIVE' ? 'Reactivated by Master Admin' : '');

  if (status === 'INACTIVE') {
    employee.deactivatedAt = new Date();
    employee.deactivatedBy = adminUser._id;
    employee.sessionVersion = (employee.sessionVersion || 1) + 1;
  } else {
    employee.deactivatedAt = null;
    employee.deactivatedBy = null;
  }

  await employee.save();

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action: status === 'INACTIVE' ? 'EMPLOYEE_DEACTIVATED' : 'EMPLOYEE_REACTIVATED',
    module: 'EMPLOYEES',
    description: `${status === 'INACTIVE' ? 'Deactivated' : 'Reactivated'} ${employee.fullName} (${employee.employeeId})${reason ? `: ${reason}` : ''}`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetUserId: employee._id,
      employeeId: employee.employeeId,
      previousStatus: prevStatus,
      newStatus: status,
      reason: employee.statusReason,
    },
  });

  return employee.toJSON();
};

export const resetEmployeePasswordByAdmin = async ({
  idParam,
  newPassword,
  mustChangePassword = true,
  adminUser,
  reqMeta = {},
}) => {
  const employee = await resolveEmployeeDoc(idParam);

  employee.passwordHash = await bcrypt.hash(newPassword, 10);
  employee.mustChangePassword = Boolean(mustChangePassword);
  employee.sessionVersion = (employee.sessionVersion || 1) + 1;
  employee.passwordResetAt = new Date();
  await employee.save();

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action: 'PASSWORD_RESET_BY_ADMIN',
    module: 'EMPLOYEES',
    description: `Master Admin reset password for ${employee.fullName} (${employee.employeeId}); all prior sessions invalidated`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetUserId: employee._id,
      employeeId: employee.employeeId,
      mustChangePassword: employee.mustChangePassword,
      sessionVersion: employee.sessionVersion,
    },
  });

  return {
    employeeId: employee.employeeId,
    fullName: employee.fullName,
    username: employee.username,
    mustChangePassword: employee.mustChangePassword,
    passwordResetAt: employee.passwordResetAt,
  };
};

export const assignShiftToEmployee = async ({
  idParam,
  newShiftCode,
  effectiveFrom,
  reason,
  adminUser,
  reqMeta = {},
}) => {
  const employee = await resolveEmployeeDoc(idParam);
  await applyDueShiftAssignments(employee._id);

  const effectiveDate = effectiveFrom ? new Date(effectiveFrom) : new Date();
  if (Number.isNaN(effectiveDate.getTime())) {
    throw new AppError(400, 'Invalid effectiveFrom date.', 'INVALID_DATE');
  }

  const now = new Date();
  const isFuture = effectiveDate.getTime() > now.getTime() + 60 * 1000;

  const [previousShiftDoc, newShiftDoc] = await Promise.all([
    employee.assignedShift ? Shift.findOne({ shiftCode: employee.assignedShift }).lean() : null,
    Shift.findOne({ shiftCode: newShiftCode }).lean(),
  ]);

  if (!newShiftDoc) {
    throw new AppError(404, `Shift ${newShiftCode} not found.`, 'SHIFT_NOT_FOUND');
  }

  if (!isFuture && employee.assignedShift === newShiftCode) {
    throw new AppError(
      400,
      `${employee.fullName} is already assigned to ${newShiftDoc.shiftName}.`,
      'SHIFT_UNCHANGED'
    );
  }

  if (isFuture) {
    // Prevent overlapping scheduled assignments within the same IST day
    const targetIstDate = getISTComponents(effectiveDate).isoDateIST;
    const existingScheduled = await ShiftAssignmentHistory.find({
      employeeId: employee._id,
      status: 'SCHEDULED',
    }).lean();

    const overlap = existingScheduled.find(
      (item) => getISTComponents(new Date(item.effectiveFrom)).isoDateIST === targetIstDate
    );
    if (overlap) {
      throw new AppError(
        409,
        `An overlapping shift assignment is already scheduled for ${targetIstDate}.`,
        'SHIFT_ASSIGNMENT_OVERLAP'
      );
    }

    const scheduled = await ShiftAssignmentHistory.create({
      employeeId: employee._id,
      employeeCode: employee.employeeId,
      previousShiftId: previousShiftDoc?._id || null,
      previousShiftCode: employee.assignedShift || null,
      newShiftId: newShiftDoc._id,
      newShiftCode: newShiftDoc.shiftCode,
      effectiveFrom: effectiveDate,
      effectiveTo: null,
      status: 'SCHEDULED',
      assignedBy: adminUser._id,
      reason,
      isSynthetic: false,
    });

    await ActivityLog.create({
      actor: adminUser._id,
      actorUsername: adminUser.username,
      actorRole: adminUser.role,
      action: 'SHIFT_SCHEDULED',
      module: 'SHIFTS',
      description: `Scheduled ${employee.fullName} (${employee.employeeId}) to ${newShiftDoc.shiftName} effective ${effectiveDate.toISOString()}`,
      ipAddress: reqMeta.ipAddress || '',
      userAgent: reqMeta.userAgent || '',
      metadata: {
        targetUserId: employee._id,
        employeeId: employee.employeeId,
        newShiftCode,
        effectiveFrom: effectiveDate,
        reason,
      },
    });

    return {
      mode: 'SCHEDULED',
      assignment: scheduled,
      assignedShift: employee.assignedShift,
    };
  }

  // Immediate activation
  await ShiftAssignmentHistory.updateMany(
    { employeeId: employee._id, status: 'ACTIVE' },
    { $set: { status: 'SUPERSEDED', effectiveTo: effectiveDate } }
  );

  const assignment = await ShiftAssignmentHistory.create({
    employeeId: employee._id,
    employeeCode: employee.employeeId,
    previousShiftId: previousShiftDoc?._id || null,
    previousShiftCode: employee.assignedShift || null,
    newShiftId: newShiftDoc._id,
    newShiftCode: newShiftDoc.shiftCode,
    effectiveFrom: effectiveDate,
    effectiveTo: null,
    status: 'ACTIVE',
    assignedBy: adminUser._id,
    reason,
    isSynthetic: false,
  });

  const prevShift = employee.assignedShift;
  employee.assignedShift = newShiftCode;
  await employee.save();

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action: 'SHIFT_ASSIGNED',
    module: 'SHIFTS',
    description: `Changed ${employee.fullName} (${employee.employeeId}) shift from ${prevShift || 'None'} to ${newShiftDoc.shiftName}: ${reason}`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetUserId: employee._id,
      employeeId: employee.employeeId,
      previousShiftCode: prevShift,
      newShiftCode,
      reason,
    },
  });

  return {
    mode: 'ACTIVE',
    assignment,
    assignedShift: employee.assignedShift,
  };
};

export const bulkAssignEmployeesToShift = async ({
  employeeIds,
  newShiftCode,
  effectiveFrom,
  reason,
  adminUser,
  reqMeta = {},
}) => {
  const results = [];
  for (const id of employeeIds) {
    try {
      const outcome = await assignShiftToEmployee({
        idParam: id,
        newShiftCode,
        effectiveFrom,
        reason,
        adminUser,
        reqMeta,
      });
      results.push({ id, success: true, mode: outcome.mode });
    } catch (err) {
      results.push({ id, success: false, message: err.message });
    }
  }
  return results;
};

export const getEmployeeEntriesHistory = async (
  idParam,
  {
    startDate,
    endDate,
    roleInEntry = 'ALL',
    weighmentStatus = 'ALL',
    shiftScope = 'ALL',
    search = '',
    page = 1,
    limit = 15,
  } = {}
) => {
  const employee = await resolveEmployeeDoc(idParam);
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 15));

  const shiftsData = await getShiftsWithCurrent(new Date());
  const currentShiftCode = shiftsData.currentShift.shiftCode;

  const baseConditions = [{ isDeleted: false }];
  if (roleInEntry === 'INITIATED') {
    baseConditions.push({ recordedBy: employee._id });
  } else if (roleInEntry === 'COMPLETED') {
    baseConditions.push({ completedBy: employee._id, weighmentStatus: 'COMPLETED' });
  } else {
    baseConditions.push({ $or: [{ recordedBy: employee._id }, { completedBy: employee._id }] });
  }

  if (weighmentStatus && weighmentStatus !== 'ALL') {
    baseConditions.push({ weighmentStatus });
  }

  if (shiftScope === 'CURRENT_SHIFT') {
    baseConditions.push({
      $or: [
        { 'loadedWeightShiftSnapshot.shiftCode': currentShiftCode },
        { 'emptyWeightShiftSnapshot.shiftCode': currentShiftCode },
        { shiftCode: currentShiftCode },
      ],
    });
  } else if (shiftScope === 'PREVIOUS_SHIFTS') {
    baseConditions.push({
      $and: [
        {
          $or: [
            { 'loadedWeightShiftSnapshot.shiftCode': { $ne: currentShiftCode } },
            { 'emptyWeightShiftSnapshot.shiftCode': { $ne: currentShiftCode } },
          ],
        },
        { shiftCode: { $ne: currentShiftCode } },
      ],
    });
  } else if (['SHIFT_A', 'SHIFT_B', 'SHIFT_C'].includes(shiftScope)) {
    baseConditions.push({
      $or: [
        { 'loadedWeightShiftSnapshot.shiftCode': shiftScope },
        { 'emptyWeightShiftSnapshot.shiftCode': shiftScope },
        { shiftCode: shiftScope },
      ],
    });
  }

  const trimmedSearch = String(search || '').trim();
  if (trimmedSearch) {
    const escaped = trimmedSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    baseConditions.push({
      $or: [
        { receiptNumber: regex },
        { farmerIdCode: regex },
        { farmerName: regex },
        { vehicleNumber: regex },
      ],
    });
  }

  if (startDate || endDate) {
    const dateFilter = {};
    if (startDate) {
      dateFilter.$gte = getISTDayBoundsInUTC(new Date(`${startDate}T00:00:00+05:30`)).startUtc;
    }
    if (endDate) {
      dateFilter.$lte = getISTDayBoundsInUTC(new Date(`${endDate}T00:00:00+05:30`)).endUtc;
    }
    baseConditions.push({ loadedAt: dateFilter });
  }

  const query = baseConditions.length === 1 ? baseConditions[0] : { $and: baseConditions };

  const [total, entries, summaryAgg] = await Promise.all([
    TrolleyEntry.countDocuments(query),
    TrolleyEntry.find(query)
      .sort({ loadedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .populate('recordedBy', 'fullName employeeId')
      .populate('completedBy', 'fullName employeeId')
      .lean(),
    TrolleyEntry.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          loadedCount: {
            $sum: { $cond: [{ $eq: ['$recordedBy', employee._id] }, 1, 0] },
          },
          completedCount: {
            $sum: { $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, 1, 0] },
          },
          pendingCount: {
            $sum: { $cond: [{ $eq: ['$weighmentStatus', 'PENDING_WEIGHMENT'] }, 1, 0] },
          },
          netSugarcaneQuintals: {
            $sum: {
              $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, '$netWeightQuintals', 0],
            },
          },
        },
      },
    ]),
  ]);

  const enriched = entries.map((e) => ({
    ...e,
    initiatedByThisEmployee: String(e.recordedBy?._id || e.recordedBy) === String(employee._id),
    completedByThisEmployee:
      Boolean(e.completedBy) && String(e.completedBy?._id || e.completedBy) === String(employee._id),
  }));

  const statsRow = summaryAgg[0] || {};

  return {
    currentShift: shiftsData.currentShift,
    summary: {
      totalEntries: total,
      loadedCount: statsRow.loadedCount || 0,
      completedCount: statsRow.completedCount || 0,
      pendingCount: statsRow.pendingCount || 0,
      netSugarcaneQuintals: Number((statsRow.netSugarcaneQuintals || 0).toFixed(2)),
    },
    entries: enriched,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
};

export const getEmployeeShiftHistoryList = async (idParam) => {
  const employee = await resolveEmployeeDoc(idParam);
  await applyDueShiftAssignments(employee._id);

  const history = await ShiftAssignmentHistory.find({ employeeId: employee._id })
    .sort({ effectiveFrom: -1, createdAt: -1 })
    .populate('previousShiftId', 'shiftName shiftCode startTime endTime')
    .populate('newShiftId', 'shiftName shiftCode startTime endTime')
    .populate('assignedBy', 'fullName username')
    .lean();

  return history.map((h) => ({
    ...h,
    newShiftTiming: h.newShiftId ? formatShiftTiming(h.newShiftId) : '',
    previousShiftTiming: h.previousShiftId ? formatShiftTiming(h.previousShiftId) : '',
  }));
};

export const getEmployeeActivityLogsList = async (idParam, { module = '' } = {}) => {
  const employee = await resolveEmployeeDoc(idParam);
  const query = {
    $or: [{ actor: employee._id }, { 'metadata.targetUserId': employee._id }],
  };
  if (module) {
    query.module = module;
  }

  return ActivityLog.find(query)
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
};

export const getEmployeeApprovalRequestsList = async (idParam) => {
  const employee = await resolveEmployeeDoc(idParam);
  return ApprovalRequest.find({ requestedBy: employee._id })
    .sort({ createdAt: -1 })
    .populate('reviewedBy', 'fullName username')
    .lean();
};

// --- Employee Self-Service ---

export const getEmployeeSelfProfile = async (user) => {
  await applyDueShiftAssignments(user._id);
  const freshUser = await User.findById(user._id).select('-passwordHash').lean();
  const [assignedShiftDetails, shiftsData] = await Promise.all([
    getShiftByCode(freshUser.assignedShift),
    getShiftsWithCurrent(),
  ]);

  return {
    profile: {
      ...freshUser,
      assignedShiftDetails,
    },
    currentShift: shiftsData.currentShift,
  };
};

export const getEmployeeShiftSummaryData = async (
  user,
  { preset = 'today', startDate, endDate } = {}
) => {
  await applyDueShiftAssignments(user._id);
  const now = new Date();
  const { currentShift, shifts } = await getShiftsWithCurrent(now);
  const assignedShiftDetails = await getShiftByCode(user.assignedShift);

  const currentShiftObj = shifts.find((s) => s.shiftCode === currentShift.shiftCode) || shifts[0];
  let operationalDateIST = getOperationalShiftDateIST(currentShiftObj, now);
  let windowStartUtc;
  let windowEndUtc;

  if (preset === 'previous') {
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    operationalDateIST = getOperationalShiftDateIST(currentShiftObj, yesterday);
    const window = getOperationalShiftWindowUTC(currentShiftObj, operationalDateIST);
    windowStartUtc = window.startUtc;
    windowEndUtc = window.endUtc;
  } else if (preset === 'custom' && startDate && endDate) {
    windowStartUtc = getISTDayBoundsInUTC(new Date(`${startDate}T00:00:00+05:30`)).startUtc;
    windowEndUtc = getISTDayBoundsInUTC(new Date(`${endDate}T00:00:00+05:30`)).endUtc;
    operationalDateIST = `${startDate} to ${endDate}`;
  } else {
    const window = getOperationalShiftWindowUTC(currentShiftObj, operationalDateIST);
    windowStartUtc = window.startUtc;
    windowEndUtc = window.endUtc;
  }

  const [
    entriesInWindow,
    pendingHandoverEntries,
    myApprovalRequestsCount,
  ] = await Promise.all([
    TrolleyEntry.find({
      isDeleted: false,
      $or: [
        { recordedBy: user._id, loadedAt: { $gte: windowStartUtc, $lte: windowEndUtc } },
        { completedBy: user._id, emptyAt: { $gte: windowStartUtc, $lte: windowEndUtc } },
      ],
    })
      .sort({ loadedAt: -1 })
      .populate('recordedBy', 'fullName employeeId')
      .populate('completedBy', 'fullName employeeId')
      .lean(),
    TrolleyEntry.find({
      isDeleted: false,
      weighmentStatus: 'PENDING_WEIGHMENT',
    })
      .sort({ loadedAt: 1 })
      .populate('recordedBy', 'fullName employeeId')
      .lean(),
    ApprovalRequest.countDocuments({
      requestedBy: user._id,
      status: 'PENDING',
    }),
  ]);

  const entriesInitiated = entriesInWindow.filter(
    (e) =>
      String(e.recordedBy?._id || e.recordedBy) === String(user._id) &&
      new Date(e.loadedAt) >= windowStartUtc &&
      new Date(e.loadedAt) <= windowEndUtc
  ).length;

  const weighmentsCompletedDocs = entriesInWindow.filter(
    (e) =>
      e.weighmentStatus === 'COMPLETED' &&
      e.completedBy &&
      String(e.completedBy?._id || e.completedBy) === String(user._id) &&
      e.emptyAt &&
      new Date(e.emptyAt) >= windowStartUtc &&
      new Date(e.emptyAt) <= windowEndUtc
  );

  const totalNetWeightCompletedQuintals = Number(
    weighmentsCompletedDocs
      .reduce((sum, e) => sum + Number(e.netWeightQuintals || 0), 0)
      .toFixed(2)
  );

  const previousShiftPendingEntries = pendingHandoverEntries.filter(
    (e) => (e.loadedWeightShiftSnapshot?.shiftCode || e.shiftCode) !== currentShift.shiftCode
  );

  return {
    employee: {
      employeeId: user.employeeId,
      fullName: user.fullName,
      designation: user.designation,
      assignedShift: user.assignedShift,
      assignedShiftDetails,
    },
    operationalDateIST,
    currentShift,
    preset,
    metrics: {
      entriesInitiated,
      weighmentsCompleted: weighmentsCompletedDocs.length,
      pendingEntries: pendingHandoverEntries.length,
      previousShiftPendingCount: previousShiftPendingEntries.length,
      totalNetWeightCompletedQuintals,
      myApprovalRequestsCount,
    },
    entries: entriesInWindow,
    previousShiftPendingEntries,
  };
};
