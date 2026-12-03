import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { TrolleyEntry } from '../models/TrolleyEntry.js';
import { Farmer } from '../models/Farmer.js';
import { Shift } from '../models/Shift.js';
import { Season } from '../models/Season.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { VehicleWeighmentLock } from '../models/VehicleWeighmentLock.js';
import { getNextSequence } from '../models/Counter.js';
import { AppError } from '../utils/apiResponse.js';
import {
  calculateWeighmentTotals,
  normalizeVehicleDisplay,
  normalizeVehicleKey,
} from '../utils/weighmentUtils.js';
import { formatRemainingDuration, getISTDayBoundsInUTC } from '../utils/shiftUtils.js';
import { getCurrentApplicableRate } from './rateService.js';
import { getShiftsWithCurrent } from './shiftService.js';
import { computeFarmerFinancialAggregates } from './farmerService.js';
import { maskMobileNumber } from '../utils/maskingUtils.js';

const escapeRegex = (str) => String(str || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildOperatorSnapshot = (user) => ({
  userId: user.userId,
  employeeId: user.employeeId || '',
  fullName: user.fullName,
  role: user.role,
  assignedShift: user.assignedShift || null,
});

const getMaxExistingReceiptSequence = async () => {
  const rows = await TrolleyEntry.find({ receiptNumber: /^RCP-2026-\d+$/ })
    .select('receiptNumber')
    .lean();
  let maxSeq = 0;
  for (const r of rows) {
    const match = /^RCP-2026-(\d+)$/.exec(r.receiptNumber || '');
    if (match) {
      const n = Number(match[1]);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return maxSeq;
};

const resolveEntryDoc = async (idParam) => {
  let entry = null;
  if (mongoose.Types.ObjectId.isValid(idParam)) {
    entry = await TrolleyEntry.findOne({ _id: idParam, isDeleted: false });
  }
  if (!entry) {
    entry = await TrolleyEntry.findOne({
      receiptNumber: String(idParam).trim().toUpperCase(),
      isDeleted: false,
    });
  }
  if (!entry) {
    throw new AppError(404, 'Trolley weighment receipt not found.', 'RECEIPT_NOT_FOUND');
  }
  return entry;
};

export const getWeightLimits = () => ({
  minLoadedWeightKg: env.minLoadedWeightKg,
  maxLoadedWeightKg: env.maxLoadedWeightKg,
  minEmptyWeightKg: env.minEmptyWeightKg,
  maxEmptyWeightKg: env.maxEmptyWeightKg,
  unusualNetLowKg: env.unusualNetLowKg,
  unusualNetHighKg: env.unusualNetHighKg,
});

export const getWeighmentStats = async () => {
  const now = new Date();
  const { startUtc, endUtc } = getISTDayBoundsInUTC(now);
  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const fourHoursAgo = new Date(now.getTime() - 4 * 60 * 60 * 1000);

  const [
    shiftsData,
    rateData,
    todayLoadedEntries,
    todayCompletedAgg,
    pendingEntries,
  ] = await Promise.all([
    getShiftsWithCurrent(now),
    getCurrentApplicableRate({ asOfDate: now }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      loadedAt: { $gte: startUtc, $lte: endUtc },
    }),
    TrolleyEntry.aggregate([
      {
        $match: {
          isDeleted: false,
          weighmentStatus: 'COMPLETED',
          $or: [
            { completedAt: { $gte: startUtc, $lte: endUtc } },
            { emptyAt: { $gte: startUtc, $lte: endUtc } },
          ],
        },
      },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          totalKg: { $sum: '$netWeightKg' },
          totalQuintals: { $sum: '$netWeightQuintals' },
          totalAmount: { $sum: '$purchaseAmount' },
        },
      },
    ]),
    TrolleyEntry.find({
      isDeleted: false,
      weighmentStatus: 'PENDING_WEIGHMENT',
    })
      .select('shiftCode loadedAt loadedWeightShiftSnapshot')
      .lean(),
  ]);

  const currentShiftCode = shiftsData.currentShift.shiftCode;
  let currentShiftPending = 0;
  let previousShiftPending = 0;
  let pendingOver2Hours = 0;
  let pendingOver4Hours = 0;

  for (const p of pendingEntries) {
    const origShift = p.loadedWeightShiftSnapshot?.shiftCode || p.shiftCode;
    if (origShift === currentShiftCode) currentShiftPending += 1;
    else previousShiftPending += 1;

    const loadedAtDate = new Date(p.loadedAt);
    if (loadedAtDate <= twoHoursAgo) pendingOver2Hours += 1;
    if (loadedAtDate <= fourHoursAgo) pendingOver4Hours += 1;
  }

  const stats = {
    todayLoadedEntries,
    todayCompletedWeighments: todayCompletedAgg[0]?.count || 0,
    todayNetSugarcaneKg: Math.round(todayCompletedAgg[0]?.totalKg || 0),
    todayNetSugarcaneQuintals: Number((todayCompletedAgg[0]?.totalQuintals || 0).toFixed(2)),
    todayPurchaseAmount: Number((todayCompletedAgg[0]?.totalAmount || 0).toFixed(2)),
    totalPendingWeighments: pendingEntries.length,
    currentShiftPending,
    previousShiftPending,
    pendingOver2Hours,
    pendingOver4Hours,
  };

  return {
    currentShift: shiftsData.currentShift,
    activeSeason: rateData.activeSeason,
    activeRate: rateData.activeRate,
    weightLimits: getWeightLimits(),
    stats,
    ...stats,
  };
};

export const checkActivePendingVehicle = async (vehicleNumber) => {
  const vDisplay = normalizeVehicleDisplay(vehicleNumber);
  const vKey = normalizeVehicleKey(vehicleNumber);
  if (!vKey) {
    return { hasActivePending: false, pendingEntry: null };
  }

  const pendingEntry = await TrolleyEntry.findOne({
    isDeleted: false,
    weighmentStatus: 'PENDING_WEIGHMENT',
    $or: [{ vehicleNumberNormalized: vKey }, { vehicleNumber: vDisplay }],
  })
    .select('receiptNumber farmerIdCode farmerName vehicleNumber loadedWeightKg loadedAt shiftCode')
    .lean();

  return {
    normalizedVehicleNumber: vDisplay,
    hasActivePending: Boolean(pendingEntry),
    pendingEntry,
  };
};

export const createLoadedWeightEntry = async ({ payload, actorUser, reqMeta = {} }) => {
  const now = new Date();
  const idempotencyKey = payload.idempotencyKey?.trim() || null;

  // 1. Idempotent replay check
  if (idempotencyKey) {
    const existingByKey = await TrolleyEntry.findOne({ idempotencyKey })
      .populate('farmer', 'farmerId fullName village status')
      .populate('season', 'seasonCode seasonName')
      .lean();
    if (existingByKey) {
      return { entry: existingByKey, isIdempotentReplay: true };
    }
  }

  // 2. Validate farmer exists and is ACTIVE
  let farmer = null;
  if (mongoose.Types.ObjectId.isValid(payload.farmerId)) {
    farmer = await Farmer.findById(payload.farmerId).lean();
  } else {
    farmer = await Farmer.findOne({
      farmerId: String(payload.farmerId).trim().toUpperCase(),
    }).lean();
  }
  if (!farmer) {
    throw new AppError(404, 'Selected farmer account not found.', 'FARMER_NOT_FOUND');
  }
  if (farmer.status !== 'ACTIVE') {
    throw new AppError(
      403,
      `Farmer ${farmer.fullName} (${farmer.farmerId}) is INACTIVE and cannot initiate new procurement entries.`,
      'FARMER_INACTIVE'
    );
  }

  // 3. Verify active season & valid active RateConfig
  const { activeSeason, activeRate } = await getCurrentApplicableRate({ asOfDate: now });
  if (!activeSeason) {
    throw new AppError(
      400,
      'No active crushing season is configured. Please ask Master Admin to activate a season.',
      'NO_ACTIVE_SEASON'
    );
  }
  if (!activeRate || Number(activeRate.ratePerQuintal) <= 0) {
    throw new AppError(
      400,
      'No active sugarcane rate is configured for the current season. Master Admin must configure a rate before recording loaded weight.',
      'NO_ACTIVE_RATE'
    );
  }

  // 4. Validate loaded weight within operational limits
  const loadedKg = Math.round(Number(payload.loadedWeightKg));
  if (!Number.isFinite(loadedKg) || loadedKg <= 0) {
    throw new AppError(400, 'Loaded weight must be greater than zero.', 'INVALID_WEIGHT');
  }
  if (loadedKg < env.minLoadedWeightKg || loadedKg > env.maxLoadedWeightKg) {
    throw new AppError(
      400,
      `Loaded weight must be between ${env.minLoadedWeightKg} Kg and ${env.maxLoadedWeightKg} Kg.`,
      'WEIGHT_OUT_OF_LIMITS'
    );
  }

  // 5. Normalize vehicle and prevent duplicate active pending weighment
  const vDisplay = normalizeVehicleDisplay(payload.vehicleNumber);
  const vKey = normalizeVehicleKey(payload.vehicleNumber);
  if (vKey.length < 4) {
    throw new AppError(400, 'Invalid tractor / vehicle registration number.', 'INVALID_VEHICLE');
  }

  const existingPending = await TrolleyEntry.findOne({
    isDeleted: false,
    weighmentStatus: 'PENDING_WEIGHMENT',
    $or: [{ vehicleNumberNormalized: vKey }, { vehicleNumber: vDisplay }],
  })
    .select('receiptNumber vehicleNumber')
    .lean();

  if (existingPending) {
    throw new AppError(
      409,
      `Vehicle ${vDisplay} already has an active pending weighment (${existingPending.receiptNumber}). Complete empty weighment before starting a new trip.`,
      'DUPLICATE_PENDING_VEHICLE'
    );
  }

  // Acquire atomic vehicle lock for concurrency safety
  let lockAcquired = false;
  try {
    await VehicleWeighmentLock.create({
      vehicleNumberNormalized: vKey,
      vehicleNumber: vDisplay,
      receiptNumber: 'RESERVING',
    });
    lockAcquired = true;
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError(
        409,
        `Vehicle ${vDisplay} is currently being weighed on another terminal or has an open pending entry.`,
        'DUPLICATE_PENDING_VEHICLE'
      );
    }
    throw err;
  }

  try {
    // 6. Generate concurrency-safe unique receipt number
    const maxExistingSeq = await getMaxExistingReceiptSequence();
    const seq = await getNextSequence('RECEIPT_NUMBER', maxExistingSeq);
    const receiptNumber = `RCP-2026-${String(seq).padStart(4, '0')}`;

    // 7. Resolve operational shift & Shift doc
    const { currentShift } = await getShiftsWithCurrent(now);
    const shiftDoc = await Shift.findOne({ shiftCode: currentShift.shiftCode }).lean();

    const created = await TrolleyEntry.create({
      receiptNumber,
      season: activeSeason._id,
      farmer: farmer._id,
      farmerIdCode: farmer.farmerId,
      farmerName: farmer.fullName,
      vehicleNumber: vDisplay,
      vehicleNumberNormalized: vKey,
      trolleyNumber: payload.trolleyNumber || '',
      driverName: payload.driverName || '',
      caneVariety: payload.caneVariety || farmer.sugarcaneVariety || 'CO-86032',
      remarks: payload.remarks || '',
      weightEntryMode: 'MANUAL',
      loadedWeightKg: loadedKg,
      emptyWeightKg: null,
      rateConfig: activeRate._id,
      appliedRatePerQuintal: activeRate.ratePerQuintal,
      rateEffectiveDate: activeRate.effectiveFrom,
      weighmentStatus: 'PENDING_WEIGHMENT',
      shiftCode: currentShift.shiftCode,
      recordedBy: actorUser._id,
      loadedAt: now,
      loadedWeightEnteredBy: actorUser._id,
      loadedWeightEnteredBySnapshot: buildOperatorSnapshot(actorUser),
      loadedWeightEnteredAt: now,
      loadedWeightShiftId: shiftDoc?._id || null,
      loadedWeightShiftSnapshot: {
        shiftCode: currentShift.shiftCode,
        shiftName: currentShift.shiftName,
        startTime: currentShift.startTime,
        endTime: currentShift.endTime,
      },
      recordVersion: 1,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      paymentStatus: 'UNPAID',
      isDeleted: false,
      isSynthetic: false,
    });

    await VehicleWeighmentLock.updateOne(
      { vehicleNumberNormalized: vKey },
      { $set: { receiptNumber: created.receiptNumber, trolleyEntryId: created._id } }
    );

    await ActivityLog.create({
      actor: actorUser._id,
      actorUsername: actorUser.username,
      actorRole: actorUser.role,
      action: 'LOADED_WEIGHT_RECORDED',
      module: 'WEIGHMENT',
      description: `Recorded loaded weight ${loadedKg} Kg for ${farmer.farmerId} (${vDisplay}) · Receipt ${created.receiptNumber}`,
      ipAddress: reqMeta.ipAddress || '',
      userAgent: reqMeta.userAgent || '',
      metadata: {
        trolleyEntryId: created._id,
        receiptNumber: created.receiptNumber,
        farmerId: farmer.farmerId,
        vehicleNumber: vDisplay,
        loadedWeightKg: loadedKg,
        shiftCode: currentShift.shiftCode,
      },
    });

    const populated = await TrolleyEntry.findById(created._id)
      .populate('farmer', 'farmerId fullName village mobile status')
      .populate('season', 'seasonCode seasonName')
      .populate('recordedBy', 'fullName employeeId username role')
      .lean();

    return { entry: populated, isIdempotentReplay: false };
  } catch (err) {
    if (lockAcquired) {
      await VehicleWeighmentLock.deleteOne({ vehicleNumberNormalized: vKey }).catch(() => {});
    }
    if (err?.code === 11000 && idempotencyKey) {
      const replay = await TrolleyEntry.findOne({ idempotencyKey }).lean();
      if (replay) return { entry: replay, isIdempotentReplay: true };
    }
    throw err;
  }
};

export const completeWeighmentEntry = async ({ idParam, payload, actorUser, reqMeta = {} }) => {
  const now = new Date();
  const entry = await resolveEntryDoc(idParam);

  if (entry.weighmentStatus === 'COMPLETED') {
    throw new AppError(
      409,
      `Receipt ${entry.receiptNumber} has already been completed and cannot be completed again.`,
      'ALREADY_COMPLETED'
    );
  }
  if (entry.weighmentStatus === 'CANCELLED' || entry.isDeleted) {
    throw new AppError(
      400,
      `Cancelled receipt ${entry.receiptNumber} cannot be completed.`,
      'ENTRY_CANCELLED'
    );
  }

  const emptyKg = Math.round(Number(payload.emptyWeightKg));
  if (!Number.isFinite(emptyKg) || emptyKg <= 0) {
    throw new AppError(400, 'Empty weight must be greater than zero.', 'INVALID_WEIGHT');
  }
  if (emptyKg < env.minEmptyWeightKg || emptyKg > env.maxEmptyWeightKg) {
    throw new AppError(
      400,
      `Empty weight must be between ${env.minEmptyWeightKg} Kg and ${env.maxEmptyWeightKg} Kg.`,
      'WEIGHT_OUT_OF_LIMITS'
    );
  }
  if (emptyKg >= entry.loadedWeightKg) {
    throw new AppError(
      400,
      `Empty weight (${emptyKg} Kg) must be strictly less than loaded weight (${entry.loadedWeightKg} Kg).`,
      'EMPTY_EXCEEDS_LOADED'
    );
  }

  const farmer = await Farmer.findById(entry.farmer).lean();
  if (!farmer) {
    throw new AppError(404, 'Linked farmer record not found.', 'FARMER_NOT_FOUND');
  }

  let inactiveOverride = false;
  if (farmer.status !== 'ACTIVE') {
    if (actorUser.role !== 'MASTER_ADMIN') {
      throw new AppError(
        403,
        `Farmer ${farmer.fullName} (${farmer.farmerId}) was deactivated after loaded entry. Master Admin authorization is required to complete this physical weighment.`,
        'FARMER_INACTIVE_COMPLETION'
      );
    }
    inactiveOverride = true;
  }

  // Server-side independent calculation using the LOCKED appliedRatePerQuintal on the receipt
  const totals = calculateWeighmentTotals({
    loadedWeightKg: entry.loadedWeightKg,
    emptyWeightKg: emptyKg,
    appliedRatePerQuintal: entry.appliedRatePerQuintal,
  });

  if (totals.netWeightKg <= 0) {
    throw new AppError(400, 'Net sugarcane weight must be greater than zero.', 'INVALID_NET_WEIGHT');
  }

  const { currentShift } = await getShiftsWithCurrent(now);
  const shiftDoc = await Shift.findOne({ shiftCode: currentShift.shiftCode }).lean();

  const updateFields = {
    emptyWeightKg: totals.emptyWeightKg,
    netWeightKg: totals.netWeightKg,
    netWeightQuintals: totals.netWeightQuintals,
    purchaseAmount: totals.purchaseAmount,
    weighmentStatus: 'COMPLETED',
    completedBy: actorUser._id,
    emptyAt: now,
    emptyWeightEnteredBy: actorUser._id,
    emptyWeightEnteredBySnapshot: buildOperatorSnapshot(actorUser),
    emptyWeightEnteredAt: now,
    emptyWeightShiftId: shiftDoc?._id || null,
    emptyWeightShiftSnapshot: {
      shiftCode: currentShift.shiftCode,
      shiftName: currentShift.shiftName,
      startTime: currentShift.startTime,
      endTime: currentShift.endTime,
    },
    completedAt: now,
    completionRemarks: payload.completionRemarks || '',
    inactiveFarmerOverride: inactiveOverride,
  };

  let updatedEntry = null;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const updated = await TrolleyEntry.findOneAndUpdate(
        {
          _id: entry._id,
          isDeleted: false,
          weighmentStatus: 'PENDING_WEIGHMENT',
          recordVersion: entry.recordVersion || 1,
        },
        {
          $set: updateFields,
          $inc: { recordVersion: 1 },
        },
        { new: true, session }
      );

      if (!updated) {
        throw new AppError(
          409,
          `Receipt ${entry.receiptNumber} was just completed or modified by another terminal.`,
          'CONCURRENT_COMPLETION'
        );
      }

      const vKey = entry.vehicleNumberNormalized || normalizeVehicleKey(entry.vehicleNumber);
      await VehicleWeighmentLock.deleteMany(
        { $or: [{ trolleyEntryId: entry._id }, { vehicleNumberNormalized: vKey }] },
        { session }
      );

      updatedEntry = updated;
    });
  } finally {
    await session.endSession();
  }

  await ActivityLog.create({
    actor: actorUser._id,
    actorUsername: actorUser.username,
    actorRole: actorUser.role,
    action: inactiveOverride
      ? 'WEIGHMENT_COMPLETED_INACTIVE_OVERRIDE'
      : 'WEIGHMENT_COMPLETED',
    module: 'WEIGHMENT',
    description: `Completed weighment ${entry.receiptNumber} (${totals.netWeightQuintals} Qtl, Rs. ${totals.purchaseAmount}) in ${currentShift.shiftName}`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      trolleyEntryId: entry._id,
      receiptNumber: entry.receiptNumber,
      farmerId: entry.farmerIdCode,
      loadedWeightKg: entry.loadedWeightKg,
      emptyWeightKg: totals.emptyWeightKg,
      netWeightKg: totals.netWeightKg,
      netWeightQuintals: totals.netWeightQuintals,
      purchaseAmount: totals.purchaseAmount,
      appliedRatePerQuintal: entry.appliedRatePerQuintal,
      loadedShift: entry.loadedWeightShiftSnapshot?.shiftCode || entry.shiftCode,
      completedShift: currentShift.shiftCode,
      inactiveFarmerOverride: inactiveOverride,
    },
  });

  const populated = await TrolleyEntry.findById(updatedEntry._id)
    .populate('farmer', 'farmerId fullName village status')
    .populate('season', 'seasonCode seasonName')
    .populate('recordedBy', 'fullName employeeId username role')
    .populate('completedBy', 'fullName employeeId username role')
    .lean();

  const unusualWeightWarning =
    totals.netWeightKg < env.unusualNetLowKg || totals.netWeightKg > env.unusualNetHighKg
      ? `Notice: Net weight (${totals.netWeightKg} Kg) is outside typical trolley range (${env.unusualNetLowKg}–${env.unusualNetHighKg} Kg).`
      : null;

  return { entry: populated, unusualWeightWarning };
};

export const listPendingWeighments = async ({
  page = 1,
  limit = 15,
  search = '',
  receiptNumber = '',
  farmerName = '',
  mobile = '',
  vehicleNumber = '',
  shiftScope = 'ALL',
  originalShift = '',
  durationFilter = 'ALL',
  operatorId = '',
  startDate = '',
  endDate = '',
  minPendingHours = '',
  sortOrder = 'asc',
} = {}) => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 15));
  const now = new Date();
  const { currentShift } = await getShiftsWithCurrent(now);

  const query = {
    isDeleted: false,
    weighmentStatus: 'PENDING_WEIGHMENT',
  };

  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    const vKeySearch = normalizeVehicleKey(search);
    query.$and = [
      ...(query.$and || []),
      {
        $or: [
          { receiptNumber: regex },
          { farmerName: regex },
          { farmerIdCode: regex },
          { vehicleNumber: regex },
          ...(vKeySearch ? [{ vehicleNumberNormalized: new RegExp(escapeRegex(vKeySearch), 'i') }] : []),
        ],
      },
    ];
  }

  if (receiptNumber) query.receiptNumber = new RegExp(escapeRegex(receiptNumber), 'i');
  if (farmerName) {
    const r = new RegExp(escapeRegex(farmerName), 'i');
    query.$or = [{ farmerName: r }, { farmerIdCode: r }];
  }
  if (vehicleNumber) {
    const vKey = normalizeVehicleKey(vehicleNumber);
    query.$and = [
      ...(query.$and || []),
      {
        $or: [
          { vehicleNumber: new RegExp(escapeRegex(vehicleNumber), 'i') },
          ...(vKey ? [{ vehicleNumberNormalized: new RegExp(escapeRegex(vKey), 'i') }] : []),
        ],
      },
    ];
  }
  const shiftFilter = originalShift || shiftScope;
  if (shiftFilter && ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'].includes(shiftFilter)) {
    query.shiftCode = shiftFilter;
  } else if (shiftFilter === 'CURRENT_SHIFT') {
    query.shiftCode = currentShift.shiftCode;
  } else if (shiftFilter === 'PREVIOUS_SHIFTS') {
    query.shiftCode = { $ne: currentShift.shiftCode };
  }
  if (operatorId && mongoose.Types.ObjectId.isValid(operatorId)) {
    query.recordedBy = new mongoose.Types.ObjectId(operatorId);
  }
  if (mobile) {
    const matchingFarmers = await Farmer.find({
      $or: [
        { mobile: new RegExp(escapeRegex(mobile), 'i') },
        { alternateMobile: new RegExp(escapeRegex(mobile), 'i') },
      ],
    })
      .select('_id')
      .lean();
    query.farmer = { $in: matchingFarmers.map((f) => f._id) };
  }

  const resolvedHours =
    Number(minPendingHours) > 0
      ? Number(minPendingHours)
      : durationFilter === 'OVER_4H'
        ? 4
        : durationFilter === 'OVER_2H'
          ? 2
          : 0;

  const dateFilter = {};
  if (startDate) {
    dateFilter.$gte = getISTDayBoundsInUTC(new Date(`${startDate}T00:00:00+05:30`)).startUtc;
  }
  if (endDate) {
    dateFilter.$lte = getISTDayBoundsInUTC(new Date(`${endDate}T00:00:00+05:30`)).endUtc;
  }
  if (resolvedHours > 0) {
    const cutoff = new Date(now.getTime() - resolvedHours * 60 * 60 * 1000);
    dateFilter.$lte = dateFilter.$lte ? new Date(Math.min(dateFilter.$lte, cutoff)) : cutoff;
  }
  if (Object.keys(dateFilter).length > 0) {
    query.loadedAt = dateFilter;
  }

  const sortDir = sortOrder === 'desc' || sortOrder === 'NEWEST_FIRST' ? -1 : 1; // Oldest pending first by default

  const [total, rows] = await Promise.all([
    TrolleyEntry.countDocuments(query),
    TrolleyEntry.find(query)
      .sort({ loadedAt: sortDir, _id: sortDir })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .populate('farmer', 'farmerId fullName village mobile status')
      .populate('recordedBy', 'fullName employeeId username role')
      .populate('season', 'seasonCode seasonName')
      .lean(),
  ]);

  const entries = rows.map((entry) => {
    const pendingMinutes = Math.max(
      0,
      Math.round((now.getTime() - new Date(entry.loadedAt).getTime()) / (60 * 1000))
    );
    const origShift = entry.loadedWeightShiftSnapshot?.shiftCode || entry.shiftCode;
    const pendingBucket =
      pendingMinutes >= 240 ? 'OVER_4H' : pendingMinutes >= 120 ? 'OVER_2H' : 'UNDER_2H';
    return {
      ...entry,
      originalShiftCode: origShift,
      isCarriedFromPreviousShift: origShift !== currentShift.shiftCode,
      pendingMinutes,
      pendingDurationMinutes: pendingMinutes,
      pendingDurationLabel: formatRemainingDuration(pendingMinutes),
      pendingBucket,
    };
  });

  return {
    currentShift,
    entries,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
};

export const searchWeighments = async ({
  q = '',
  status = 'PENDING_WEIGHMENT',
  weighmentStatus = '',
  limit = 15,
} = {}) => {
  const trimmed = String(q || '').trim();
  const safeLimit = Math.min(30, Math.max(1, Number(limit) || 15));
  const query = { isDeleted: false };
  const resolved = weighmentStatus || status;
  if (resolved && ['PENDING_WEIGHMENT', 'COMPLETED', 'CANCELLED'].includes(resolved)) {
    query.weighmentStatus = resolved;
  }

  if (trimmed) {
    const regex = new RegExp(escapeRegex(trimmed), 'i');
    const vKey = normalizeVehicleKey(trimmed);
    const farmerMatches = await Farmer.find({
      $or: [{ mobile: regex }, { fullName: regex }, { farmerId: regex }],
    })
      .select('_id')
      .limit(20)
      .lean();

    query.$or = [
      { receiptNumber: regex },
      { farmerIdCode: regex },
      { farmerName: regex },
      { vehicleNumber: regex },
      ...(vKey ? [{ vehicleNumberNormalized: new RegExp(escapeRegex(vKey), 'i') }] : []),
      ...(farmerMatches.length > 0 ? [{ farmer: { $in: farmerMatches.map((f) => f._id) } }] : []),
    ];
  }

  const entries = await TrolleyEntry.find(query)
    .sort({ loadedAt: status === 'PENDING_WEIGHMENT' ? 1 : -1 })
    .limit(safeLimit)
    .populate('farmer', 'farmerId fullName village mobile status')
    .populate('recordedBy', 'fullName employeeId username role')
    .populate('season', 'seasonCode seasonName')
    .lean();

  return { entries };
};

export const listAllReceipts = async ({
  page = 1,
  limit = 15,
  startDate = '',
  endDate = '',
  season = '',
  farmer = '',
  search = '',
  vehicleNumber = '',
  receiptNumber = '',
  employee = '',
  shift = '',
  shiftCode = '',
  status = '',
  weighmentStatus = '',
  paymentStatus = '',
} = {}) => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 15));

  const query = { isDeleted: false };
  const resolvedStatus = weighmentStatus || status;
  if (resolvedStatus && ['PENDING_WEIGHMENT', 'COMPLETED', 'CANCELLED'].includes(resolvedStatus)) {
    query.weighmentStatus = resolvedStatus;
  }
  if (paymentStatus && ['UNPAID', 'PARTIAL', 'PAID'].includes(paymentStatus)) {
    query.paymentStatus = paymentStatus;
  }
  const resolvedShift = shiftCode || shift;
  if (resolvedShift === 'CROSS_SHIFT') {
    query.$expr = {
      $and: [
        { $ne: ['$emptyWeightShiftSnapshot.shiftCode', null] },
        { $ne: ['$loadedWeightShiftSnapshot.shiftCode', '$emptyWeightShiftSnapshot.shiftCode'] },
      ],
    };
  } else if (resolvedShift && ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'].includes(resolvedShift)) {
    query.shiftCode = resolvedShift;
  }
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    const vKeySearch = normalizeVehicleKey(search);
    query.$and = [
      ...(query.$and || []),
      {
        $or: [
          { receiptNumber: regex },
          { farmerName: regex },
          { farmerIdCode: regex },
          { vehicleNumber: regex },
          ...(vKeySearch ? [{ vehicleNumberNormalized: new RegExp(escapeRegex(vKeySearch), 'i') }] : []),
        ],
      },
    ];
  }
  if (receiptNumber) {
    query.receiptNumber = new RegExp(escapeRegex(receiptNumber), 'i');
  }
  if (vehicleNumber) {
    query.vehicleNumber = new RegExp(escapeRegex(vehicleNumber), 'i');
  }
  if (farmer) {
    const r = new RegExp(escapeRegex(farmer), 'i');
    query.$and = [
      ...(query.$and || []),
      { $or: [{ farmerName: r }, { farmerIdCode: r }] },
    ];
  }
  if (season && season !== 'ALL') {
    if (mongoose.Types.ObjectId.isValid(season)) {
      query.season = new mongoose.Types.ObjectId(season);
    } else if (season === 'CURRENT') {
      const act = await Season.findOne({ status: 'ACTIVE' }).select('_id').lean();
      if (act) query.season = act._id;
    }
  }
  if (employee && mongoose.Types.ObjectId.isValid(employee)) {
    const empId = new mongoose.Types.ObjectId(employee);
    query.$and = [
      ...(query.$and || []),
      { $or: [{ recordedBy: empId }, { completedBy: empId }] },
    ];
  }
  if (startDate || endDate) {
    const dateFilter = {};
    if (startDate) {
      dateFilter.$gte = getISTDayBoundsInUTC(new Date(`${startDate}T00:00:00+05:30`)).startUtc;
    }
    if (endDate) {
      dateFilter.$lte = getISTDayBoundsInUTC(new Date(`${endDate}T00:00:00+05:30`)).endUtc;
    }
    query.loadedAt = dateFilter;
  }

  const [total, entries, summaryAgg, seasons] = await Promise.all([
    TrolleyEntry.countDocuments(query),
    TrolleyEntry.find(query)
      .sort({ loadedAt: -1, _id: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .populate('farmer', 'farmerId fullName village status')
      .populate('recordedBy', 'fullName employeeId username role')
      .populate('completedBy', 'fullName employeeId username role')
      .populate('season', 'seasonCode seasonName')
      .lean(),
    TrolleyEntry.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$weighmentStatus',
          count: { $sum: 1 },
          totalKg: { $sum: '$netWeightKg' },
          totalQuintals: { $sum: '$netWeightQuintals' },
          totalAmount: { $sum: '$purchaseAmount' },
        },
      },
    ]),
    Season.find().sort({ startDate: -1 }).lean(),
  ]);

  const byStatus = new Map(summaryAgg.map((s) => [s._id, s]));
  const completedStats = byStatus.get('COMPLETED') || { count: 0, totalKg: 0, totalQuintals: 0, totalAmount: 0 };
  const pendingStats = byStatus.get('PENDING_WEIGHMENT') || { count: 0 };
  const cancelledStats = byStatus.get('CANCELLED') || { count: 0 };
  const netKg = Math.round(completedStats.totalKg || 0);
  const netQtl = Number((completedStats.totalQuintals || 0).toFixed(2));
  const purchaseVal = Number((completedStats.totalAmount || 0).toFixed(2));

  return {
    entries,
    summary: {
      totalEntries: total,
      completedCount: completedStats.count,
      pendingCount: pendingStats.count,
      totalNetKg: netKg,
      totalNetQuintals: netQtl,
      totalPurchaseAmount: purchaseVal,
      totalReceipts: total,
      completedReceipts: completedStats.count,
      pendingWeighments: pendingStats.count,
      cancelledReceipts: cancelledStats.count,
      totalNetSugarcaneQuintals: netQtl,
    },
    seasons,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
};

export const getWeighmentDetails = async (idParam) => {
  const entryDoc = await resolveEntryDoc(idParam);
  const entry = await TrolleyEntry.findById(entryDoc._id)
    .populate('farmer', 'farmerId fullName fathersName village district state mobile status')
    .populate('season', 'seasonCode seasonName status')
    .populate('rateConfig', 'rateCode ratePerQuintal effectiveFrom')
    .populate('recordedBy', 'fullName employeeId username role')
    .populate('completedBy', 'fullName employeeId username role')
    .lean();

  const [farmerAggMap, logs] = await Promise.all([
    computeFarmerFinancialAggregates([entry.farmer._id]),
    ActivityLog.find({
      $or: [
        { 'metadata.trolleyEntryId': entry._id },
        { 'metadata.receiptNumber': entry.receiptNumber },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
  ]);

  return {
    entry,
    farmerSummary: farmerAggMap.get(String(entry.farmer._id)) || null,
    activityLogs: logs,
  };
};

const formatDocumentEntry = (entry) => {
  const loadedShiftCode = entry.loadedWeightShiftSnapshot?.shiftCode || entry.shiftCode;
  const emptyShiftCode = entry.emptyWeightShiftSnapshot?.shiftCode || null;
  const loadedOpName =
    entry.loadedWeightEnteredBySnapshot?.fullName || entry.recordedBy?.fullName || '—';
  const loadedOpCode =
    entry.loadedWeightEnteredBySnapshot?.employeeId || entry.recordedBy?.employeeId || '';
  const emptyOpName =
    entry.emptyWeightEnteredBySnapshot?.fullName || entry.completedBy?.fullName || '—';
  const emptyOpCode =
    entry.emptyWeightEnteredBySnapshot?.employeeId || entry.completedBy?.employeeId || '';

  return {
    ...entry,
    village: entry.farmer?.village || '',
    district: entry.farmer?.district || '',
    fathersName: entry.farmer?.fathersName || '',
    mobileMasked: maskMobileNumber(entry.farmer?.mobile || ''),
    seasonCode: entry.season?.seasonCode || '',
    seasonName: entry.season?.seasonName || '',
    rateCode: entry.rateConfig?.rateCode || '',
    loadedShiftCode,
    loadedShiftLabel:
      entry.loadedWeightShiftSnapshot?.shiftName || loadedShiftCode.replace('_', ' '),
    loadedOperatorName: loadedOpName,
    loadedOperatorCode: loadedOpCode,
    emptyShiftCode,
    emptyShiftLabel: emptyShiftCode
      ? entry.emptyWeightShiftSnapshot?.shiftName || emptyShiftCode.replace('_', ' ')
      : '',
    emptyOperatorName: emptyOpName,
    emptyOperatorCode: emptyOpCode,
    isCrossShiftCompleted: Boolean(emptyShiftCode && emptyShiftCode !== loadedShiftCode),
  };
};

export const getLoadedSlipData = async (idParam) => {
  const { entry } = await getWeighmentDetails(idParam);
  const formatted = formatDocumentEntry(entry);
  delete formatted.farmer;
  return {
    factoryName: 'SugarFlow Sugar Mill',
    factoryTagline: 'Smart Sugarcane Procurement & Payment Management',
    slipType: 'TEMPORARY_LOADED_WEIGHT_SLIP',
    disclaimer: 'Temporary Loaded Weight Slip – Final Weighment Pending',
    entry: formatted,
  };
};

export const getCompletedReceiptData = async (idParam) => {
  const { entry } = await getWeighmentDetails(idParam);
  if (entry.weighmentStatus !== 'COMPLETED') {
    throw new AppError(
      400,
      'Completed procurement receipt is available only after empty weight is recorded.',
      'WEIGHMENT_NOT_COMPLETED'
    );
  }
  const formatted = formatDocumentEntry(entry);
  delete formatted.farmer;
  return {
    factoryName: 'SugarFlow Sugar Mill',
    factoryTagline: 'Smart Sugarcane Procurement & Payment Management',
    factoryAddress: 'Narsinghpur Cane Crushing Division, Madhya Pradesh',
    disclaimer:
      'Procurement Weighment Receipt — Certifies sugarcane weighment only; does not certify payment disbursement.',
    entry: formatted,
  };
};

export const getWeighmentActivityLogs = async (idParam) => {
  const entry = await resolveEntryDoc(idParam);
  const logs = await ActivityLog.find({
    $or: [
      { 'metadata.trolleyEntryId': entry._id },
      { 'metadata.receiptNumber': entry.receiptNumber },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();
  return { logs };
};

export const exportReceiptsCsv = async (filters = {}) => {
  const { entries } = await listAllReceipts({ ...filters, page: 1, limit: 100 });

  const escapeCsvSafe = (val) => {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = [
    'Receipt Number',
    'Farmer ID',
    'Farmer Name',
    'Tractor Number',
    'Loaded Weight (Kg)',
    'Empty Weight (Kg)',
    'Net Weight (Kg)',
    'Quintals',
    'Applied Rate (INR/Qtl)',
    'Purchase Amount (INR)',
    'Status',
    'Loaded Shift',
    'Loaded At',
    'Completed Shift',
    'Completed At',
  ];

  const lines = [headers.join(',')];
  for (const e of entries) {
    lines.push(
      [
        e.receiptNumber,
        e.farmerIdCode,
        e.farmerName,
        e.vehicleNumber,
        e.loadedWeightKg,
        e.emptyWeightKg ?? '',
        e.netWeightKg,
        e.netWeightQuintals,
        e.appliedRatePerQuintal,
        e.purchaseAmount,
        e.weighmentStatus,
        e.loadedWeightShiftSnapshot?.shiftCode || e.shiftCode,
        e.loadedAt ? new Date(e.loadedAt).toISOString() : '',
        e.emptyWeightShiftSnapshot?.shiftCode || '',
        e.completedAt ? new Date(e.completedAt).toISOString() : '',
      ]
        .map(escapeCsvSafe)
        .join(',')
    );
  }
  return lines.join('\n');
};
