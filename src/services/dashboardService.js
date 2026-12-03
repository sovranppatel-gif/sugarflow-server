import { Farmer } from '../models/Farmer.js';
import { TrolleyEntry } from '../models/TrolleyEntry.js';
import { Payment } from '../models/Payment.js';
import { ApprovalRequest } from '../models/ApprovalRequest.js';
import { User } from '../models/User.js';
import { Season } from '../models/Season.js';
import { RateConfig } from '../models/RateConfig.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { getShiftsWithCurrent, getShiftByCode, applyDueShiftAssignments } from './shiftService.js';
import { getCurrentApplicableRate } from './rateService.js';
import { getISTComponents, getISTDayBoundsInUTC, formatRemainingDuration } from '../utils/shiftUtils.js';
import { sanitizeFarmer } from '../utils/maskingUtils.js';

const buildLast7ISTDays = (now = new Date()) => {
  const days = [];
  for (let i = 6; i >= 0; i -= 1) {
    const refDate = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const ist = getISTComponents(refDate);
    const label = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
    }).format(refDate);
    days.push({
      isoDate: ist.isoDateIST,
      label,
      quintals: 0,
      entries: 0,
      amount: 0,
    });
  }
  return days;
};

export const getAdminDashboardData = async () => {
  const now = new Date();
  const { startUtc, endUtc } = getISTDayBoundsInUTC(now);
  const sevenDaysAgo = new Date(startUtc.getTime() - 6 * 24 * 60 * 60 * 1000);

  const [
    activeSeason,
    activeRate,
    shiftsData,
    totalRegisteredFarmers,
    farmersRegisteredToday,
    totalTrolleys,
    todayTrolleyEntries,
    pendingWeighment,
    activeEmployees,
    pendingApprovalRequests,
    todayCompletedAgg,
    seasonCompletedAgg,
    paymentCompletedAgg,
    dailyProcurementRaw,
    paymentModeRaw,
    shiftWiseRaw,
    recentTrolleyEntries,
    recentCompletedReceipts,
    recentPaymentsRaw,
    pendingApprovalsRaw,
    recentActivityLogs,
  ] = await Promise.all([
    Season.findOne({ status: 'ACTIVE' }).sort({ startDate: -1 }).lean(),
    getCurrentApplicableRate({ asOfDate: now }).then((res) => res.activeRate),
    getShiftsWithCurrent(now),
    Farmer.countDocuments(),
    Farmer.countDocuments({ registrationDate: { $gte: startUtc, $lte: endUtc } }),
    TrolleyEntry.countDocuments({ isDeleted: false, weighmentStatus: { $ne: 'CANCELLED' } }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      loadedAt: { $gte: startUtc, $lte: endUtc },
    }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      weighmentStatus: 'PENDING_WEIGHMENT',
    }),
    User.countDocuments({ role: 'EMPLOYEE', status: 'ACTIVE' }),
    ApprovalRequest.countDocuments({ status: 'PENDING' }),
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
          totalQuintals: { $sum: '$netWeightQuintals' },
          totalAmount: { $sum: '$purchaseAmount' },
        },
      },
    ]),
    TrolleyEntry.aggregate([
      {
        $match: {
          isDeleted: false,
          weighmentStatus: 'COMPLETED',
        },
      },
      {
        $group: {
          _id: null,
          totalQuintals: { $sum: '$netWeightQuintals' },
          totalAmount: { $sum: '$purchaseAmount' },
        },
      },
    ]),
    Payment.aggregate([
      {
        $match: {
          status: 'COMPLETED',
        },
      },
      {
        $group: {
          _id: null,
          totalPaid: { $sum: '$amount' },
        },
      },
    ]),
    TrolleyEntry.aggregate([
      {
        $match: {
          isDeleted: false,
          loadedAt: { $gte: sevenDaysAgo, $lte: endUtc },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$loadedAt',
              timezone: 'Asia/Kolkata',
            },
          },
          entries: { $sum: 1 },
          quintals: {
            $sum: {
              $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, '$netWeightQuintals', 0],
            },
          },
          amount: {
            $sum: {
              $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, '$purchaseAmount', 0],
            },
          },
        },
      },
    ]),
    Payment.aggregate([
      {
        $match: { status: 'COMPLETED' },
      },
      {
        $group: {
          _id: '$paymentMode',
          totalAmount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
    TrolleyEntry.aggregate([
      {
        $match: { isDeleted: false },
      },
      {
        $group: {
          _id: '$shiftCode',
          totalEntries: { $sum: 1 },
          completedEntries: {
            $sum: { $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, 1, 0] },
          },
          pendingEntries: {
            $sum: { $cond: [{ $eq: ['$weighmentStatus', 'PENDING_WEIGHMENT'] }, 1, 0] },
          },
          totalQuintals: { $sum: '$netWeightQuintals' },
        },
      },
    ]),
    TrolleyEntry.find({ isDeleted: false })
      .sort({ loadedAt: -1 })
      .limit(8)
      .populate('recordedBy', 'fullName employeeId username')
      .populate('completedBy', 'fullName employeeId username')
      .lean(),
    TrolleyEntry.find({ isDeleted: false, weighmentStatus: 'COMPLETED' })
      .sort({ completedAt: -1, emptyAt: -1, updatedAt: -1 })
      .limit(8)
      .populate('recordedBy', 'fullName employeeId username')
      .populate('completedBy', 'fullName employeeId username')
      .lean(),
    Payment.find()
      .sort({ paymentDate: -1 })
      .limit(6)
      .populate('farmer', 'farmerId fullName village bankName bankAccountNumber')
      .lean(),
    ApprovalRequest.find({ status: 'PENDING' })
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('requestedBy', 'fullName employeeId username')
      .lean(),
    ActivityLog.find()
      .sort({ createdAt: -1 })
      .limit(8)
      .lean(),
  ]);

  const todayCompletedWeighments = todayCompletedAgg[0]?.count || 0;
  const todaySugarcanePurchaseQuintals = Number(
    (todayCompletedAgg[0]?.totalQuintals || 0).toFixed(2)
  );
  const todayPurchaseAmount = Number((todayCompletedAgg[0]?.totalAmount || 0).toFixed(2));
  const totalSeasonSugarcanePurchaseQuintals = Number(
    (seasonCompletedAgg[0]?.totalQuintals || 0).toFixed(2)
  );
  const totalPurchaseAmount = Number((seasonCompletedAgg[0]?.totalAmount || 0).toFixed(2));
  const totalPaymentDone = Number((paymentCompletedAgg[0]?.totalPaid || 0).toFixed(2));
  const totalPendingPayment = Number(Math.max(0, totalPurchaseAmount - totalPaymentDone).toFixed(2));

  const dailyMap = new Map(dailyProcurementRaw.map((item) => [item._id, item]));
  const dailyProcurementChart = buildLast7ISTDays(now).map((day) => {
    const match = dailyMap.get(day.isoDate);
    return {
      ...day,
      entries: match?.entries || 0,
      quintals: Number((match?.quintals || 0).toFixed(2)),
      amount: Number((match?.amount || 0).toFixed(2)),
    };
  });

  const paymentOverviewChart = [
    {
      name: 'Payment Done',
      amount: totalPaymentDone,
      fill: '#15803D',
    },
    {
      name: 'Pending Payment',
      amount: totalPendingPayment,
      fill: '#F59E0B',
    },
  ];

  const paymentModeBreakdown = paymentModeRaw.map((m) => ({
    mode: m._id,
    totalAmount: Number(m.totalAmount.toFixed(2)),
    count: m.count,
  }));

  const shiftStatsMap = new Map(shiftWiseRaw.map((item) => [item._id, item]));
  const shiftWiseSummary = shiftsData.shifts.map((shift) => {
    const stats = shiftStatsMap.get(shift.shiftCode);
    return {
      shiftCode: shift.shiftCode,
      shiftName: shift.shiftName,
      timingLabel: shift.timingLabel,
      isOvernight: shift.isOvernight,
      totalEntries: stats?.totalEntries || 0,
      completedEntries: stats?.completedEntries || 0,
      pendingEntries: stats?.pendingEntries || 0,
      totalQuintals: Number((stats?.totalQuintals || 0).toFixed(2)),
    };
  });

  const recentFarmerPayments = recentPaymentsRaw.map((payment) => ({
    ...payment,
    farmer: payment.farmer ? sanitizeFarmer(payment.farmer) : null,
  }));

  return {
    summary: {
      totalRegisteredFarmers,
      farmersRegisteredToday,
      totalTrolleys,
      todayTrolleyEntries,
      todayLoadedEntries: todayTrolleyEntries,
      todayCompletedWeighments,
      pendingWeighment,
      totalPendingWeighments: pendingWeighment,
      todaySugarcanePurchaseQuintals,
      todayNetSugarcaneQuintals: todaySugarcanePurchaseQuintals,
      todayPurchaseAmount,
      totalSeasonSugarcanePurchaseQuintals,
      totalPurchaseAmount,
      totalPaymentDone,
      totalPendingPayment,
      activeEmployees,
      pendingApprovalRequests,
    },
    activeSeason,
    activeRate,
    currentShift: shiftsData.currentShift,
    dailyProcurementChart,
    paymentOverviewChart,
    paymentModeBreakdown,
    shiftWiseSummary,
    recentTrolleyEntries,
    recentCompletedReceipts,
    recentFarmerPayments,
    pendingApprovalsList: pendingApprovalsRaw,
    recentActivityLogs,
  };
};

export const getEmployeeDashboardData = async (user) => {
  await applyDueShiftAssignments(user._id);
  const now = new Date();
  const { startUtc, endUtc } = getISTDayBoundsInUTC(now);

  const [
    shiftsData,
    assignedShiftDetails,
    activeSeason,
    activeRate,
    todayEntries,
    myLoadedEntries,
    completedWeighments,
    myCompletedByMeCount,
    pendingWeighments,
    allPendingShiftRows,
    recordedAgg,
    pendingEditRequests,
    pendingDeleteRequests,
    myRecentEntries,
    recentReceipts,
    pendingWeighmentQueueRaw,
    myRecentRequests,
    recentlyRegisteredFarmersRaw,
    farmersRegisteredByCurrentEmployee,
    recentFarmerActivity,
  ] = await Promise.all([
    getShiftsWithCurrent(now),
    getShiftByCode(user.assignedShift),
    Season.findOne({ status: 'ACTIVE' }).sort({ startDate: -1 }).lean(),
    getCurrentApplicableRate({ asOfDate: now }).then((res) => res.activeRate),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      $or: [
        { recordedBy: user._id, loadedAt: { $gte: startUtc, $lte: endUtc } },
        { completedBy: user._id, emptyAt: { $gte: startUtc, $lte: endUtc } },
      ],
    }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      recordedBy: user._id,
    }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      $or: [{ recordedBy: user._id }, { completedBy: user._id }],
      weighmentStatus: 'COMPLETED',
    }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      completedBy: user._id,
      weighmentStatus: 'COMPLETED',
    }),
    TrolleyEntry.countDocuments({
      isDeleted: false,
      weighmentStatus: 'PENDING_WEIGHMENT',
    }),
    TrolleyEntry.find({
      isDeleted: false,
      weighmentStatus: 'PENDING_WEIGHMENT',
    })
      .select('shiftCode loadedWeightShiftSnapshot.shiftCode')
      .lean(),
    TrolleyEntry.aggregate([
      {
        $match: {
          isDeleted: false,
          weighmentStatus: 'COMPLETED',
          $or: [{ recordedBy: user._id }, { completedBy: user._id }],
        },
      },
      {
        $group: {
          _id: null,
          totalQuintals: { $sum: '$netWeightQuintals' },
        },
      },
    ]),
    ApprovalRequest.countDocuments({
      requestedBy: user._id,
      requestType: 'EDIT_RECEIPT',
      status: 'PENDING',
    }),
    ApprovalRequest.countDocuments({
      requestedBy: user._id,
      requestType: 'DELETE_RECEIPT',
      status: 'PENDING',
    }),
    TrolleyEntry.find({
      isDeleted: false,
      $or: [{ recordedBy: user._id }, { completedBy: user._id }],
    })
      .sort({ loadedAt: -1 })
      .limit(8)
      .select(
        'receiptNumber farmerIdCode farmerName vehicleNumber caneVariety loadedWeightKg emptyWeightKg netWeightKg netWeightQuintals appliedRatePerQuintal purchaseAmount weighmentStatus shiftCode loadedAt completedAt emptyAt recordedBy completedBy loadedWeightShiftSnapshot emptyWeightShiftSnapshot'
      )
      .lean(),
    TrolleyEntry.find({
      isDeleted: false,
      weighmentStatus: 'COMPLETED',
    })
      .sort({ completedAt: -1, emptyAt: -1, updatedAt: -1 })
      .limit(8)
      .populate('recordedBy', 'fullName employeeId')
      .populate('completedBy', 'fullName employeeId')
      .select(
        'receiptNumber farmerIdCode farmerName vehicleNumber caneVariety loadedWeightKg emptyWeightKg netWeightKg netWeightQuintals appliedRatePerQuintal purchaseAmount weighmentStatus shiftCode loadedAt completedAt emptyAt recordedBy completedBy loadedWeightShiftSnapshot emptyWeightShiftSnapshot'
      )
      .lean(),
    TrolleyEntry.find({
      isDeleted: false,
      weighmentStatus: 'PENDING_WEIGHMENT',
    })
      .sort({ loadedAt: 1 })
      .limit(12)
      .populate('recordedBy', 'fullName employeeId')
      .select(
        'receiptNumber farmerIdCode farmerName vehicleNumber caneVariety loadedWeightKg shiftCode loadedAt weighmentStatus recordedBy loadedWeightShiftSnapshot'
      )
      .lean(),
    ApprovalRequest.find({ requestedBy: user._id })
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    Farmer.find()
      .sort({ registrationDate: -1 })
      .limit(5)
      .lean(),
    Farmer.countDocuments({ registeredBy: user._id }),
    ActivityLog.find({ module: 'FARMERS' })
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
  ]);

  const currentShiftCode = shiftsData.currentShift.shiftCode;
  const currentShiftEntries = await TrolleyEntry.countDocuments({
    isDeleted: false,
    $and: [
      {
        $or: [
          { loadedAt: { $gte: startUtc, $lte: endUtc } },
          { completedAt: { $gte: startUtc, $lte: endUtc } },
        ],
      },
      {
        $or: [
          { 'loadedWeightShiftSnapshot.shiftCode': currentShiftCode },
          { 'emptyWeightShiftSnapshot.shiftCode': currentShiftCode },
          { shiftCode: currentShiftCode },
        ],
      },
    ],
  });

  const previousShiftPendingCount = allPendingShiftRows.filter((row) => {
    const origShift = row.loadedWeightShiftSnapshot?.shiftCode || row.shiftCode;
    return origShift !== currentShiftCode;
  }).length;

  const pendingWeighmentQueue = pendingWeighmentQueueRaw.map((entry) => {
    const pendingMinutes = Math.max(
      0,
      Math.round((now.getTime() - new Date(entry.loadedAt).getTime()) / (60 * 1000))
    );
    const origShift = entry.loadedWeightShiftSnapshot?.shiftCode || entry.shiftCode;
    return {
      ...entry,
      originalShiftCode: origShift,
      isCarriedFromPreviousShift: origShift !== currentShiftCode,
      pendingDurationLabel: formatRemainingDuration(pendingMinutes),
    };
  });

  const previousShiftPendingEntries = pendingWeighmentQueue.filter(
    (entry) => entry.isCarriedFromPreviousShift
  );

  const myRecordedNetSugarcaneQuintals = Number((recordedAgg[0]?.totalQuintals || 0).toFixed(2));

  return {
    employee: {
      userId: user.userId,
      employeeId: user.employeeId,
      fullName: user.fullName,
      designation: user.designation,
      assignedShift: user.assignedShift,
      assignedShiftDetails,
    },
    currentShift: shiftsData.currentShift,
    activeSeason: activeSeason
      ? { seasonCode: activeSeason.seasonCode, seasonName: activeSeason.seasonName, status: activeSeason.status }
      : null,
    activeRate: activeRate
      ? { rateCode: activeRate.rateCode, ratePerQuintal: activeRate.ratePerQuintal }
      : null,
    summary: {
      todayEntries,
      myLoadedEntries,
      completedWeighments,
      myCompletedWeighments: completedWeighments,
      myCompletedByMeCount,
      pendingWeighments,
      currentShiftEntries,
      totalSugarcaneRecordedQuintals: myRecordedNetSugarcaneQuintals,
      myRecordedNetSugarcaneQuintals,
      pendingEditRequests,
      pendingDeleteRequests,
      myPendingApprovalRequests: pendingEditRequests + pendingDeleteRequests,
      previousShiftPendingCount,
      farmersRegisteredByCurrentEmployee,
    },
    myRecentEntries,
    recentReceipts,
    pendingWeighmentQueue,
    previousShiftPendingEntries,
    myRecentRequests,
    recentlyRegisteredFarmers: recentlyRegisteredFarmersRaw.map(sanitizeFarmer),
    recentFarmerActivity,
  };
};
