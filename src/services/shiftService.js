import mongoose from 'mongoose';
import { Shift } from '../models/Shift.js';
import { User } from '../models/User.js';
import { TrolleyEntry } from '../models/TrolleyEntry.js';
import { ShiftAssignmentHistory } from '../models/ShiftAssignmentHistory.js';
import { ShiftConfigurationHistory } from '../models/ShiftConfigurationHistory.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { AppError } from '../utils/apiResponse.js';
import {
  DEFAULT_SHIFTS,
  formatRemainingDuration,
  formatShiftTiming,
  getISTDayBoundsInUTC,
  getOperationalShiftDateIST,
  getOperationalShiftWindowUTC,
  getShiftDurationMinutes,
  resolveCurrentShift,
  validateCoordinatedThreeShiftSchedule,
} from '../utils/shiftUtils.js';

/**
 * Transitions any due future-dated shift assignments (`effectiveFrom <= now`)
 * to ACTIVE and updates User.assignedShift accordingly.
 */
export const applyDueShiftAssignments = async (employeeObjectId = null) => {
  const now = new Date();
  const query = {
    status: 'SCHEDULED',
    effectiveFrom: { $lte: now },
  };
  if (employeeObjectId) {
    query.employeeId = employeeObjectId;
  }

  const dueAssignments = await ShiftAssignmentHistory.find(query).sort({ effectiveFrom: 1 });
  for (const assignment of dueAssignments) {
    // Supersede any currently ACTIVE assignment for this employee
    await ShiftAssignmentHistory.updateMany(
      {
        employeeId: assignment.employeeId,
        status: 'ACTIVE',
        _id: { $ne: assignment._id },
      },
      {
        $set: {
          status: 'SUPERSEDED',
          effectiveTo: assignment.effectiveFrom,
        },
      }
    );

    assignment.status = 'ACTIVE';
    await assignment.save();

    await User.updateOne(
      { _id: assignment.employeeId },
      { $set: { assignedShift: assignment.newShiftCode } }
    );
  }
};

export const getShiftsWithCurrent = async (referenceDate = new Date()) => {
  let shifts = await Shift.find().sort({ shiftCode: 1 }).lean();
  if (!shifts || shifts.length === 0) {
    shifts = DEFAULT_SHIFTS;
  }

  const currentShift = resolveCurrentShift(shifts, referenceDate);
  const currentIdx = shifts.findIndex((s) => s.shiftCode === currentShift.shiftCode);
  const upcomingShiftRaw =
    currentIdx >= 0 ? shifts[(currentIdx + 1) % shifts.length] : shifts[0];

  const formattedShifts = shifts.map((shift) => ({
    ...shift,
    durationHours: Math.round(getShiftDurationMinutes(shift.startTime, shift.endTime) / 60),
    timingLabel: formatShiftTiming(shift),
  }));

  return {
    currentShift: {
      ...currentShift,
      upcomingShift: upcomingShiftRaw
        ? {
            shiftCode: upcomingShiftRaw.shiftCode,
            shiftName: upcomingShiftRaw.shiftName,
            timingLabel: formatShiftTiming(upcomingShiftRaw),
          }
        : null,
    },
    shifts: formattedShifts,
  };
};

export const getShiftByCode = async (shiftCode) => {
  if (!shiftCode) return null;
  const shift = await Shift.findOne({ shiftCode }).lean();
  const target = shift || DEFAULT_SHIFTS.find((s) => s.shiftCode === shiftCode);
  if (!target) return null;
  return {
    ...target,
    durationHours: Math.round(getShiftDurationMinutes(target.startTime, target.endTime) / 60),
    timingLabel: formatShiftTiming(target),
  };
};

export const resolveShiftDoc = async (idOrCode) => {
  if (mongoose.Types.ObjectId.isValid(idOrCode)) {
    const byId = await Shift.findById(idOrCode).lean();
    if (byId) return byId;
  }
  const byCode = await Shift.findOne({ shiftCode: String(idOrCode).toUpperCase() }).lean();
  if (!byCode) {
    throw new AppError(404, 'Shift not found.', 'SHIFT_NOT_FOUND');
  }
  return byCode;
};

export const getShiftOverviewData = async () => {
  await applyDueShiftAssignments();
  const now = new Date();
  const { startUtc, endUtc } = getISTDayBoundsInUTC(now);
  const { currentShift, shifts } = await getShiftsWithCurrent(now);

  const [employees, todayEntryStats, configHistory] = await Promise.all([
    User.find({ role: 'EMPLOYEE' })
      .select('userId employeeId fullName username designation assignedShift status')
      .sort({ employeeId: 1 })
      .lean(),
    TrolleyEntry.aggregate([
      {
        $match: {
          isDeleted: false,
          loadedAt: { $gte: startUtc, $lte: endUtc },
        },
      },
      {
        $group: {
          _id: '$shiftCode',
          totalEntries: { $sum: 1 },
          completedWeighments: {
            $sum: { $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, 1, 0] },
          },
          pendingWeighments: {
            $sum: { $cond: [{ $eq: ['$weighmentStatus', 'PENDING_WEIGHMENT'] }, 1, 0] },
          },
        },
      },
    ]),
    ShiftConfigurationHistory.find()
      .sort({ version: -1 })
      .limit(10)
      .populate('changedBy', 'fullName username')
      .lean(),
  ]);

  const statsByShift = new Map(todayEntryStats.map((s) => [s._id, s]));

  const enrichedShifts = shifts.map((shift) => {
    const assigned = employees.filter((e) => e.assignedShift === shift.shiftCode);
    const activeAssigned = assigned.filter((e) => e.status === 'ACTIVE');
    const entryStats = statsByShift.get(shift.shiftCode);
    return {
      ...shift,
      assignedEmployeeCount: assigned.length,
      activeEmployeeCount: activeAssigned.length,
      employees: assigned,
      todayEntries: entryStats?.totalEntries || 0,
      completedWeighments: entryStats?.completedWeighments || 0,
      pendingWeighments: entryStats?.pendingWeighments || 0,
      isCurrent: shift.shiftCode === currentShift.shiftCode,
    };
  });

  const currentShiftObj = enrichedShifts.find((s) => s.shiftCode === currentShift.shiftCode);
  const totalTodayEntries = enrichedShifts.reduce((sum, s) => sum + s.todayEntries, 0);
  const totalCompletedToday = enrichedShifts.reduce((sum, s) => sum + s.completedWeighments, 0);
  const totalPendingToday = await TrolleyEntry.countDocuments({
    isDeleted: false,
    weighmentStatus: 'PENDING_WEIGHMENT',
  });

  return {
    currentShift,
    summary: {
      currentShiftName: currentShift.shiftName,
      startTime: currentShift.startTime,
      endTime: currentShift.endTime,
      timingLabel: currentShift.timingLabel,
      remainingLabel: currentShift.remainingLabel,
      assignedEmployeesInCurrentShift: currentShiftObj?.assignedEmployeeCount || 0,
      activeAccountsInCurrentShift: currentShiftObj?.activeEmployeeCount || 0,
      todayTrolleyEntries: totalTodayEntries,
      completedWeighmentsToday: totalCompletedToday,
      pendingWeighmentsTotal: totalPendingToday,
    },
    shifts: enrichedShifts,
    configurationHistory: configHistory,
  };
};

export const updateCoordinatedShiftSchedule = async ({ schedules, reason, adminUser, reqMeta = {} }) => {
  const validation = validateCoordinatedThreeShiftSchedule(schedules);
  if (!validation.valid) {
    throw new AppError(400, validation.message, 'INVALID_SHIFT_SCHEDULE');
  }

  const updatedShifts = [];
  for (const item of validation.normalized) {
    const updated = await Shift.findOneAndUpdate(
      { shiftCode: item.shiftCode },
      {
        $set: {
          shiftName: item.shiftName,
          startTime: item.startTime,
          endTime: item.endTime,
          isOvernight: item.isOvernight,
          description: item.description || '',
          timezone: 'Asia/Kolkata',
        },
      },
      { new: true, upsert: true }
    ).lean();
    updatedShifts.push(updated);
  }

  const latestVersion = await ShiftConfigurationHistory.findOne().sort({ version: -1 }).lean();
  const nextVersion = (latestVersion?.version || 0) + 1;

  const historyRecord = await ShiftConfigurationHistory.create({
    version: nextVersion,
    schedules: updatedShifts.map((s) => ({
      shiftId: s._id,
      shiftCode: s.shiftCode,
      shiftName: s.shiftName,
      startTime: s.startTime,
      endTime: s.endTime,
      isOvernight: s.isOvernight,
      description: s.description,
    })),
    changedBy: adminUser._id,
    reason,
    effectiveAt: new Date(),
  });

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action: 'SHIFT_SCHEDULE_UPDATED',
    module: 'SHIFTS',
    description: `Updated 24-hour 3-shift schedule (v${nextVersion}): ${reason}`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      version: nextVersion,
      schedules: updatedShifts.map((s) => ({
        shiftCode: s.shiftCode,
        startTime: s.startTime,
        endTime: s.endTime,
      })),
    },
  });

  return {
    shifts: updatedShifts.map((s) => ({
      ...s,
      durationHours: 8,
      timingLabel: formatShiftTiming(s),
    })),
    historyRecord,
  };
};

export const getShiftEmployeesList = async (idOrCode) => {
  await applyDueShiftAssignments();
  const shift = await resolveShiftDoc(idOrCode);
  const employees = await User.find({ role: 'EMPLOYEE', assignedShift: shift.shiftCode })
    .select('-passwordHash')
    .sort({ employeeId: 1 })
    .lean();

  return {
    shift: {
      ...shift,
      timingLabel: formatShiftTiming(shift),
    },
    employees,
  };
};

export const getShiftSummaryReport = async (idOrCode, { date } = {}) => {
  await applyDueShiftAssignments();
  const shift = await resolveShiftDoc(idOrCode);
  const targetDate = date || getOperationalShiftDateIST(shift, new Date());
  const { startUtc, endUtc } = getOperationalShiftWindowUTC(shift, targetDate);

  const [entries, pendingHandoverCount, assignedCount] = await Promise.all([
    TrolleyEntry.find({
      isDeleted: false,
      $or: [
        { loadedAt: { $gte: startUtc, $lte: endUtc }, shiftCode: shift.shiftCode },
        { emptyAt: { $gte: startUtc, $lte: endUtc } },
      ],
    })
      .sort({ loadedAt: -1 })
      .populate('recordedBy', 'fullName employeeId')
      .populate('completedBy', 'fullName employeeId')
      .lean(),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      weighmentStatus: 'PENDING_WEIGHMENT',
    }),
    User.countDocuments({
      role: 'EMPLOYEE',
      assignedShift: shift.shiftCode,
      status: 'ACTIVE',
    }),
  ]);

  const initiatedInShift = entries.filter(
    (e) =>
      e.shiftCode === shift.shiftCode &&
      new Date(e.loadedAt) >= startUtc &&
      new Date(e.loadedAt) <= endUtc
  );
  const completedInWindow = entries.filter(
    (e) =>
      e.weighmentStatus === 'COMPLETED' &&
      e.emptyAt &&
      new Date(e.emptyAt) >= startUtc &&
      new Date(e.emptyAt) <= endUtc
  );
  const totalNetQuintals = completedInWindow.reduce(
    (sum, e) => sum + Number(e.netWeightQuintals || 0),
    0
  );

  return {
    shift: {
      ...shift,
      timingLabel: formatShiftTiming(shift),
    },
    operationalDateIST: targetDate,
    windowStartUtc: startUtc,
    windowEndUtc: endUtc,
    metrics: {
      activeAssignedEmployees: assignedCount,
      entriesInitiated: initiatedInShift.length,
      weighmentsCompleted: completedInWindow.length,
      pendingHandoverQueue: pendingHandoverCount,
      totalNetQuintals: Number(totalNetQuintals.toFixed(2)),
    },
    entries,
  };
};

export const getShiftHandoverQueue = async () => {
  const now = new Date();
  const { currentShift } = await getShiftsWithCurrent(now);

  const pendingEntries = await TrolleyEntry.find({
    isDeleted: false,
    weighmentStatus: 'PENDING_WEIGHMENT',
  })
    .sort({ loadedAt: 1 })
    .populate('recordedBy', 'fullName employeeId username assignedShift')
    .populate('loadedWeightEnteredBy', 'fullName employeeId username')
    .lean();

  const items = pendingEntries.map((entry) => {
    const enteredAt = entry.loadedWeightEnteredAt || entry.loadedAt;
    const pendingMinutes = Math.max(
      0,
      Math.round((now.getTime() - new Date(enteredAt).getTime()) / (60 * 1000))
    );
    const originalShiftCode = entry.loadedWeightShiftSnapshot?.shiftCode || entry.shiftCode;
    return {
      ...entry,
      originalShiftCode,
      isCarriedFromPreviousShift: originalShiftCode !== currentShift.shiftCode,
      pendingDurationMinutes: pendingMinutes,
      pendingDurationLabel: formatRemainingDuration(pendingMinutes),
    };
  });

  return {
    currentShift,
    totalPending: items.length,
    carriedOverCount: items.filter((i) => i.isCarriedFromPreviousShift).length,
    entries: items,
  };
};
