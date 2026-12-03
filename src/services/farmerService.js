import mongoose from 'mongoose';
import { Farmer } from '../models/Farmer.js';
import { TrolleyEntry } from '../models/TrolleyEntry.js';
import { Payment } from '../models/Payment.js';
import { Season } from '../models/Season.js';
import { ApprovalRequest } from '../models/ApprovalRequest.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { Counter, getNextSequence } from '../models/Counter.js';
import { AppError } from '../utils/apiResponse.js';
import { encryptSensitiveText, hashSensitiveText } from '../utils/cryptoUtils.js';
import { maskMobileNumber, sanitizeFarmer } from '../utils/maskingUtils.js';
import { getISTDayBoundsInUTC } from '../utils/shiftUtils.js';
import { getShiftsWithCurrent } from './shiftService.js';

const cleanDigits = (val) => String(val || '').replace(/[\s-]/g, '');
const normalizeName = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
const escapeRegex = (str) => String(str || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getMaxExistingFarmerSequence = async () => {
  const existing = await Farmer.find({ farmerId: /^FMR-\d+$/ })
    .select('farmerId')
    .lean();

  let maxSeq = 0;
  for (const row of existing) {
    const match = /^FMR-(\d+)$/.exec(row.farmerId || '');
    if (match) {
      const n = Number(match[1]);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return maxSeq;
};

export const previewNextFarmerId = async () => {
  const [counterDoc, maxSeq] = await Promise.all([
    Counter.findById('FARMER_ID').lean(),
    getMaxExistingFarmerSequence(),
  ]);
  const nextSeq = Math.max(counterDoc?.seq || 0, maxSeq) + 1;
  return `FMR-${String(nextSeq).padStart(6, '0')}`;
};

export const resolveFarmerDoc = async (idParam, { includeSecrets = false } = {}) => {
  const selector = includeSecrets
    ? '+bankAccountEncrypted +bankAccountHash +bankAccountNumber'
    : '';

  let farmer = null;
  if (mongoose.Types.ObjectId.isValid(idParam)) {
    farmer = await Farmer.findById(idParam).select(selector);
  }
  if (!farmer) {
    farmer = await Farmer.findOne({ farmerId: String(idParam).trim().toUpperCase() }).select(
      selector
    );
  }
  if (!farmer) {
    throw new AppError(404, 'Farmer account not found.', 'FARMER_NOT_FOUND');
  }
  return farmer;
};

export const resolveSeasonIds = async (seasonParam = 'ALL') => {
  if (!seasonParam || seasonParam === 'ALL') {
    return null; // All seasons
  }
  if (seasonParam === 'CURRENT') {
    const active = await Season.find({ status: 'ACTIVE' }).select('_id').lean();
    return active.map((s) => s._id);
  }
  if (seasonParam === 'PREVIOUS') {
    const prev = await Season.find({ status: { $ne: 'ACTIVE' } }).select('_id').lean();
    return prev.map((s) => s._id);
  }
  if (mongoose.Types.ObjectId.isValid(seasonParam)) {
    return [new mongoose.Types.ObjectId(seasonParam)];
  }
  const byCode = await Season.findOne({ seasonCode: seasonParam }).select('_id').lean();
  return byCode ? [byCode._id] : [];
};

export const computeFarmerFinancialAggregates = async (
  farmerObjectIds = null,
  seasonIds = null
) => {
  const trolleyMatch = {
    isDeleted: false,
    weighmentStatus: { $ne: 'CANCELLED' },
  };
  const paymentMatch = {
    status: 'COMPLETED',
  };

  if (Array.isArray(farmerObjectIds)) {
    if (farmerObjectIds.length === 0) return new Map();
    trolleyMatch.farmer = { $in: farmerObjectIds };
    paymentMatch.farmer = { $in: farmerObjectIds };
  }

  if (Array.isArray(seasonIds)) {
    trolleyMatch.season = { $in: seasonIds };
    paymentMatch.season = { $in: seasonIds };
  }

  const [trolleyAgg, paymentAgg] = await Promise.all([
    TrolleyEntry.aggregate([
      { $match: trolleyMatch },
      {
        $group: {
          _id: '$farmer',
          totalTrolleys: { $sum: 1 },
          completedTrolleys: {
            $sum: { $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, 1, 0] },
          },
          pendingWeighments: {
            $sum: { $cond: [{ $eq: ['$weighmentStatus', 'PENDING_WEIGHMENT'] }, 1, 0] },
          },
          totalSugarcaneKg: {
            $sum: { $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, '$netWeightKg', 0] },
          },
          totalSugarcaneQuintals: {
            $sum: {
              $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, '$netWeightQuintals', 0],
            },
          },
          totalPurchaseAmount: {
            $sum: {
              $cond: [{ $eq: ['$weighmentStatus', 'COMPLETED'] }, '$purchaseAmount', 0],
            },
          },
          lastVisit: { $max: '$loadedAt' },
        },
      },
    ]),
    Payment.aggregate([
      { $match: paymentMatch },
      {
        $group: {
          _id: '$farmer',
          totalPaidAmount: { $sum: '$amount' },
          paymentCount: { $sum: 1 },
          lastPaymentDate: { $max: '$paymentDate' },
        },
      },
    ]),
  ]);

  const trolleyMap = new Map(trolleyAgg.map((t) => [String(t._id), t]));
  const paymentMap = new Map(paymentAgg.map((p) => [String(p._id), p]));

  const allKeys = new Set([...trolleyMap.keys(), ...paymentMap.keys()]);
  const resultMap = new Map();

  for (const key of allKeys) {
    const t = trolleyMap.get(key) || {};
    const p = paymentMap.get(key) || {};
    const totalPurchaseAmount = Number((t.totalPurchaseAmount || 0).toFixed(2));
    const totalPaidAmount = Number((p.totalPaidAmount || 0).toFixed(2));
    const netBalance = Number((totalPurchaseAmount - totalPaidAmount).toFixed(2));
    const outstandingAmount = netBalance > 0 ? netBalance : 0;
    const advanceBalance = netBalance < 0 ? Number(Math.abs(netBalance).toFixed(2)) : 0;

    let derivedPaymentStatus = 'NO_PURCHASE';
    if (advanceBalance > 0) {
      derivedPaymentStatus = 'ADVANCE';
    } else if (totalPurchaseAmount > 0 && outstandingAmount === 0) {
      derivedPaymentStatus = 'PAID';
    } else if (totalPaidAmount > 0 && outstandingAmount > 0) {
      derivedPaymentStatus = 'PARTIAL';
    } else if (totalPurchaseAmount > 0 && totalPaidAmount === 0) {
      derivedPaymentStatus = 'UNPAID';
    }

    resultMap.set(key, {
      totalTrolleys: t.totalTrolleys || 0,
      completedTrolleys: t.completedTrolleys || 0,
      pendingWeighments: t.pendingWeighments || 0,
      totalSugarcaneKg: Number((t.totalSugarcaneKg || 0).toFixed(2)),
      totalSugarcaneQuintals: Number((t.totalSugarcaneQuintals || 0).toFixed(2)),
      totalPurchaseAmount,
      totalPaidAmount,
      netBalance,
      outstandingAmount,
      advanceBalance,
      paymentStatus: derivedPaymentStatus,
      lastVisit: t.lastVisit || null,
      paymentCount: p.paymentCount || 0,
      lastPaymentDate: p.lastPaymentDate || null,
    });
  }

  return resultMap;
};

const emptyAggregates = () => ({
  totalTrolleys: 0,
  completedTrolleys: 0,
  pendingWeighments: 0,
  totalSugarcaneKg: 0,
  totalSugarcaneQuintals: 0,
  totalPurchaseAmount: 0,
  totalPaidAmount: 0,
  netBalance: 0,
  outstandingAmount: 0,
  advanceBalance: 0,
  paymentStatus: 'NO_PURCHASE',
  lastVisit: null,
  paymentCount: 0,
  lastPaymentDate: null,
});

export const getFarmerStats = async ({ season = 'ALL' } = {}) => {
  const now = new Date();
  const { startUtc, endUtc } = getISTDayBoundsInUTC(now);
  const seasonIds = await resolveSeasonIds(season);

  const [
    totalFarmers,
    activeFarmers,
    inactiveFarmers,
    registeredToday,
    allFarmerIds,
    seasons,
    distinctVillages,
    distinctDistricts,
  ] = await Promise.all([
    Farmer.countDocuments(),
    Farmer.countDocuments({ status: 'ACTIVE' }),
    Farmer.countDocuments({ status: 'INACTIVE' }),
    Farmer.countDocuments({ registrationDate: { $gte: startUtc, $lte: endUtc } }),
    Farmer.find().select('_id').lean(),
    Season.find().sort({ startDate: -1 }).lean(),
    Farmer.distinct('village', { village: { $ne: '' } }),
    Farmer.distinct('district', { district: { $ne: '' } }),
  ]);

  const aggMap = await computeFarmerFinancialAggregates(
    allFarmerIds.map((f) => f._id),
    seasonIds
  );

  let farmersWithPendingPayments = 0;
  let totalSugarcaneQuintals = 0;
  let totalPurchaseAmount = 0;
  let totalPaidAmount = 0;
  let totalOutstandingAmount = 0;

  for (const agg of aggMap.values()) {
    if (agg.outstandingAmount > 0) farmersWithPendingPayments += 1;
    totalSugarcaneQuintals += agg.totalSugarcaneQuintals;
    totalPurchaseAmount += agg.totalPurchaseAmount;
    totalPaidAmount += agg.totalPaidAmount;
    totalOutstandingAmount += agg.outstandingAmount;
  }

  return {
    totalFarmers,
    activeFarmers,
    inactiveFarmers,
    registeredToday,
    farmersWithPendingPayments,
    totalSugarcaneQuintals: Number(totalSugarcaneQuintals.toFixed(2)),
    totalPurchaseAmount: Number(totalPurchaseAmount.toFixed(2)),
    totalPaidAmount: Number(totalPaidAmount.toFixed(2)),
    totalOutstandingAmount: Number(totalOutstandingAmount.toFixed(2)),
    seasons,
    filtersMeta: {
      villages: distinctVillages.sort(),
      districts: distinctDistricts.sort(),
    },
  };
};

const resolveLinkedFarmerIdsFromSearch = async (search) => {
  const trimmed = String(search || '').trim();
  if (!trimmed) return [];
  const regex = new RegExp(escapeRegex(trimmed), 'i');

  const entries = await TrolleyEntry.find({
    isDeleted: false,
    $or: [{ receiptNumber: regex }, { vehicleNumber: regex }],
  })
    .select('farmer')
    .limit(50)
    .lean();

  return entries.map((e) => e.farmer);
};

export const listFarmers = async ({
  page = 1,
  limit = 15,
  search = '',
  village = '',
  district = '',
  status = '',
  paymentStatus = '',
  season = 'ALL',
  startDate = '',
  endDate = '',
  sortBy = 'registrationDate',
  sortOrder = 'desc',
} = {}) => {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 15));
  const seasonIds = await resolveSeasonIds(season);

  const query = {};
  if (village) query.village = village;
  if (district) query.district = district;
  if (status && ['ACTIVE', 'INACTIVE'].includes(status)) query.status = status;

  if (startDate || endDate) {
    const regFilter = {};
    if (startDate) {
      regFilter.$gte = getISTDayBoundsInUTC(new Date(`${startDate}T00:00:00+05:30`)).startUtc;
    }
    if (endDate) {
      regFilter.$lte = getISTDayBoundsInUTC(new Date(`${endDate}T00:00:00+05:30`)).endUtc;
    }
    query.registrationDate = regFilter;
  }

  if (search && search.trim()) {
    const trimmed = search.trim();
    const regex = new RegExp(escapeRegex(trimmed), 'i');
    const digits = cleanDigits(trimmed);
    const linkedFarmerIds = await resolveLinkedFarmerIdsFromSearch(trimmed);

    const orClauses = [
      { farmerId: regex },
      { fullName: regex },
      { normalizedName: regex },
      { fathersName: regex },
      { village: regex },
      { mobile: regex },
      { alternateMobile: regex },
      { preferredTractorNumber: regex },
    ];
    if (digits.length >= 4) {
      const digitRegex = new RegExp(digits.split('').join('[-\\s]*'), 'i');
      orClauses.push({ mobile: digitRegex }, { alternateMobile: digitRegex });
    }
    if (linkedFarmerIds.length > 0) {
      orClauses.push({ _id: { $in: linkedFarmerIds } });
    }
    query.$or = orClauses;
  }

  // When filtering or sorting by computed financial fields, hydrate matching farmers cleanly
  const isComputedFilterOrSort =
    Boolean(paymentStatus) ||
    ['totalTrolleys', 'totalSugarcaneQuintals', 'totalPurchaseAmount', 'totalPaidAmount', 'outstandingAmount', 'lastVisit'].includes(
      sortBy
    );

  if (isComputedFilterOrSort) {
    const allMatched = await Farmer.find(query).lean();
    const aggMap = await computeFarmerFinancialAggregates(
      allMatched.map((f) => f._id),
      seasonIds
    );

    let enriched = allMatched.map((f) => ({
      ...sanitizeFarmer(f),
      financials: aggMap.get(String(f._id)) || emptyAggregates(),
    }));

    if (paymentStatus) {
      if (paymentStatus === 'PENDING') {
        enriched = enriched.filter((f) => f.financials.outstandingAmount > 0);
      } else {
        enriched = enriched.filter((f) => f.financials.paymentStatus === paymentStatus);
      }
    }

    const dir = sortOrder === 'asc' ? 1 : -1;
    enriched.sort((a, b) => {
      if (sortBy === 'lastVisit') {
        const tA = a.financials.lastVisit ? new Date(a.financials.lastVisit).getTime() : 0;
        const tB = b.financials.lastVisit ? new Date(b.financials.lastVisit).getTime() : 0;
        return (tA - tB) * dir;
      }
      if (sortBy in a.financials) {
        return (Number(a.financials[sortBy]) - Number(b.financials[sortBy])) * dir;
      }
      return String(a[sortBy] || '').localeCompare(String(b[sortBy] || '')) * dir;
    });

    const total = enriched.length;
    const paged = enriched.slice((safePage - 1) * safeLimit, safePage * safeLimit);

    return {
      farmers: paged,
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  const allowedDbSort = new Set(['farmerId', 'fullName', 'village', 'registrationDate', 'status']);
  const dbSortField = allowedDbSort.has(sortBy) ? sortBy : 'registrationDate';
  const dbSortDir = sortOrder === 'asc' ? 1 : -1;

  const [total, rows] = await Promise.all([
    Farmer.countDocuments(query),
    Farmer.find(query)
      .sort({ [dbSortField]: dbSortDir, _id: 1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  const aggMap = await computeFarmerFinancialAggregates(
    rows.map((r) => r._id),
    seasonIds
  );

  const farmers = rows.map((f) => ({
    ...sanitizeFarmer(f),
    financials: aggMap.get(String(f._id)) || emptyAggregates(),
  }));

  return {
    farmers,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
};

export const searchFarmersFast = async ({ q = '', limit = 15 } = {}) => {
  const trimmed = String(q || '').trim();
  const safeLimit = Math.min(30, Math.max(1, Number(limit) || 15));

  let query = {};
  let matchedByReceipt = new Map();

  if (trimmed) {
    const regex = new RegExp(escapeRegex(trimmed), 'i');
    const digits = cleanDigits(trimmed);

    const linkedEntries = await TrolleyEntry.find({
      isDeleted: false,
      $or: [{ receiptNumber: regex }, { vehicleNumber: regex }],
    })
      .select('farmer receiptNumber vehicleNumber')
      .limit(30)
      .lean();

    for (const entry of linkedEntries) {
      const fid = String(entry.farmer);
      if (!matchedByReceipt.has(fid)) {
        matchedByReceipt.set(fid, entry.receiptNumber);
      }
    }

    const orClauses = [
      { farmerId: regex },
      { fullName: regex },
      { normalizedName: regex },
      { mobile: regex },
      { alternateMobile: regex },
      { preferredTractorNumber: regex },
    ];
    if (digits.length >= 4) {
      const digitRegex = new RegExp(digits.split('').join('[-\\s]*'), 'i');
      orClauses.push({ mobile: digitRegex }, { alternateMobile: digitRegex });
    }
    if (linkedEntries.length > 0) {
      orClauses.push({ _id: { $in: linkedEntries.map((e) => e.farmer) } });
    }
    query = { $or: orClauses };
  }

  const rows = await Farmer.find(query)
    .sort({ registrationDate: -1 })
    .limit(safeLimit)
    .lean();

  const aggMap = await computeFarmerFinancialAggregates(rows.map((r) => r._id));

  return rows.map((f) => ({
    ...sanitizeFarmer(f),
    matchedReceiptNumber: matchedByReceipt.get(String(f._id)) || null,
    financials: aggMap.get(String(f._id)) || emptyAggregates(),
  }));
};

export const checkDuplicateFarmer = async ({
  fullName = '',
  fathersName = '',
  mobile = '',
  alternateMobile = '',
  village = '',
  bankAccountNumber = '',
  excludeFarmerId = null,
} = {}) => {
  const normName = normalizeName(fullName);
  const normFather = normalizeName(fathersName);
  const normVillage = normalizeName(village);
  const cleanPrimary = cleanDigits(mobile);
  const cleanAlt = cleanDigits(alternateMobile);
  const bankHash = bankAccountNumber ? hashSensitiveText(cleanDigits(bankAccountNumber)) : '';

  const orConditions = [];
  for (const num of [cleanPrimary, cleanAlt].filter((n) => n.length >= 7)) {
    const digitRegex = new RegExp(`^${num.split('').join('[-\\s]*')}$`);
    orConditions.push({ mobile: digitRegex }, { alternateMobile: digitRegex });
  }
  if (normName.length >= 2) {
    orConditions.push({ normalizedName: new RegExp(escapeRegex(normName), 'i') });
  }
  if (bankHash) {
    orConditions.push({ bankAccountHash: bankHash });
  }

  if (orConditions.length === 0) {
    return { hasDuplicates: false, hasHighConfidence: false, matches: [] };
  }

  const query = { $or: orConditions };
  if (excludeFarmerId) {
    query._id = { $ne: excludeFarmerId };
  }

  const candidates = await Farmer.find(query)
    .select('+bankAccountHash')
    .limit(20)
    .lean();

  const aggMap = await computeFarmerFinancialAggregates(candidates.map((c) => c._id));

  const matches = [];
  for (const cand of candidates) {
    const reasons = [];
    let high = false;

    const candMobile = cleanDigits(cand.mobile);
    const candAlt = cleanDigits(cand.alternateMobile);
    const mobileMatch =
      (cleanPrimary && (candMobile === cleanPrimary || candAlt === cleanPrimary)) ||
      (cleanAlt && (candMobile === cleanAlt || candAlt === cleanAlt));

    const candName = normalizeName(cand.fullName);
    const candVillage = normalizeName(cand.village);
    const candFather = normalizeName(cand.fathersName);

    const exactNameMatch = normName && candName === normName;
    const partialNameMatch =
      normName && (candName.includes(normName) || normName.includes(candName));
    const villageMatch = normVillage && candVillage === normVillage;
    const fatherMatch = normFather && candFather && candFather === normFather;
    const bankMatch = bankHash && cand.bankAccountHash === bankHash;

    if (bankMatch) {
      reasons.push('Same Bank Account Number');
      high = true;
    }
    if (exactNameMatch && villageMatch) {
      reasons.push('Same Farmer Name & Village');
      high = true;
    } else if (mobileMatch && (exactNameMatch || partialNameMatch || fatherMatch)) {
      reasons.push('Matching Mobile Number & Name/Father');
      high = true;
    } else if (mobileMatch) {
      reasons.push('Shared Mobile Number (Different Name — Possible Family Member)');
    } else if (partialNameMatch && villageMatch) {
      reasons.push('Similar Name in Same Village');
    } else if (exactNameMatch) {
      reasons.push('Same Farmer Name in Different Village');
    }

    if (reasons.length > 0) {
      const sanitized = sanitizeFarmer(cand);
      const financials = aggMap.get(String(cand._id)) || emptyAggregates();
      matches.push({
        ...sanitized,
        mobileMasked: maskMobileNumber(cand.mobile),
        totalTrolleys: financials.totalTrolleys,
        confidence: high ? 'HIGH' : 'MEDIUM',
        matchReasons: reasons,
      });
    }
  }

  matches.sort((a, b) => (a.confidence === 'HIGH' ? -1 : 1) - (b.confidence === 'HIGH' ? -1 : 1));

  return {
    hasDuplicates: matches.length > 0,
    hasHighConfidence: matches.some((m) => m.confidence === 'HIGH'),
    matches,
  };
};

export const createFarmer = async ({ payload, actorUser, reqMeta = {} }) => {
  const dupCheck = await checkDuplicateFarmer({
    fullName: payload.fullName,
    fathersName: payload.fathersName,
    mobile: payload.mobile,
    alternateMobile: payload.alternateMobile,
    village: payload.village,
    bankAccountNumber: payload.bankAccountNumber,
  });

  if (dupCheck.hasHighConfidence && actorUser.role !== 'MASTER_ADMIN') {
    throw new AppError(
      409,
      'High-confidence duplicate farmer detected. Employees cannot bypass high-confidence duplicates; please open the existing farmer or request Master Admin authorization.',
      'DUPLICATE_FARMER_BLOCKED',
      { matches: dupCheck.matches }
    );
  }

  if (dupCheck.hasDuplicates && !payload.allowDuplicateWithReason) {
    throw new AppError(
      409,
      'Possible existing farmer record found. Review matching farmers or confirm registration with a valid reason.',
      'DUPLICATE_FARMER_WARNING',
      { matches: dupCheck.matches }
    );
  }

  if (dupCheck.hasDuplicates && payload.allowDuplicateWithReason && !payload.duplicateReason?.trim()) {
    throw new AppError(
      400,
      'Please provide a reason for continuing registration despite duplicate warning.',
      'DUPLICATE_REASON_REQUIRED'
    );
  }

  const maxSeq = await getMaxExistingFarmerSequence();
  const seq = await getNextSequence('FARMER_ID', maxSeq);
  const farmerId = `FMR-${String(seq).padStart(6, '0')}`;

  const cleanAcc = cleanDigits(payload.bankAccountNumber);
  const bankAccountEncrypted = cleanAcc ? encryptSensitiveText(cleanAcc) : '';
  const bankAccountHash = cleanAcc ? hashSensitiveText(cleanAcc) : '';
  const bankAccountLast4 = cleanAcc ? cleanAcc.slice(-4) : '';

  const { currentShift } = await getShiftsWithCurrent(new Date());

  const created = await Farmer.create({
    farmerId,
    fullName: payload.fullName,
    fathersName: payload.fathersName || '',
    mobile: payload.mobile,
    alternateMobile: payload.alternateMobile || '',
    photoUrl: payload.photoUrl || '',
    registrationDate: new Date(),
    remarks: payload.remarks || '',
    village: payload.village,
    postOffice: payload.postOffice || '',
    gramPanchayat: payload.gramPanchayat || '',
    tehsil: payload.tehsil || '',
    district: payload.district || 'Narsinghpur',
    state: payload.state || 'Madhya Pradesh',
    pinCode: payload.pinCode || '',
    address: payload.address || '',
    bankAccountHolderName: payload.bankAccountHolderName || '',
    bankName: payload.bankName || '',
    bankBranchName: payload.bankBranchName || '',
    bankAccountNumber: '',
    bankAccountEncrypted,
    bankAccountHash,
    bankAccountLast4,
    ifscCode: payload.ifscCode || '',
    bankAccountType: payload.bankAccountType || '',
    bankDetailsStatus: cleanAcc && payload.bankName ? 'PROVIDED' : 'PENDING',
    bankUpdatedAt: cleanAcc ? new Date() : null,
    totalLandArea: payload.totalLandArea ?? null,
    sugarcaneCultivationArea: payload.sugarcaneCultivationArea ?? null,
    landUnit: payload.landUnit || 'ACRE',
    sugarcaneVariety: payload.sugarcaneVariety || '',
    estimatedSupplyQuintals: payload.estimatedSupplyQuintals ?? null,
    preferredTractorNumber: payload.preferredTractorNumber || '',
    status: 'ACTIVE',
    version: 1,
    registeredBy: actorUser._id,
    registeredByUserId: actorUser.userId,
    registeredByName: actorUser.fullName,
    registeredByRole: actorUser.role,
    registrationShiftCode: currentShift.shiftCode,
    registrationShiftSnapshot: {
      shiftCode: currentShift.shiftCode,
      shiftName: currentShift.shiftName,
      startTime: currentShift.startTime,
      endTime: currentShift.endTime,
    },
    isSynthetic: false,
  });

  await ActivityLog.create({
    actor: actorUser._id,
    actorUsername: actorUser.username,
    actorRole: actorUser.role,
    action: 'FARMER_REGISTERED',
    module: 'FARMERS',
    description: `Registered farmer ${created.fullName} (${created.farmerId}) from village ${created.village}`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetFarmerId: created._id,
      farmerId: created.farmerId,
      village: created.village,
      bankDetailsStatus: created.bankDetailsStatus,
      duplicateOverrideReason: payload.duplicateReason || undefined,
    },
  });

  return sanitizeFarmer(created);
};

export const getFarmerProfileById = async (idParam, { season = 'ALL' } = {}) => {
  const farmer = await resolveFarmerDoc(idParam);
  const seasonIds = await resolveSeasonIds(season);

  const [aggMap, seasons, recentTrolleys, recentPayments] = await Promise.all([
    computeFarmerFinancialAggregates([farmer._id], seasonIds),
    Season.find().sort({ startDate: -1 }).lean(),
    TrolleyEntry.find({
      farmer: farmer._id,
      isDeleted: false,
      ...(Array.isArray(seasonIds) ? { season: { $in: seasonIds } } : {}),
    })
      .sort({ loadedAt: -1 })
      .limit(5)
      .populate('recordedBy', 'fullName employeeId')
      .populate('completedBy', 'fullName employeeId')
      .lean(),
    Payment.find({
      farmer: farmer._id,
      ...(Array.isArray(seasonIds) ? { season: { $in: seasonIds } } : {}),
    })
      .sort({ paymentDate: -1 })
      .limit(5)
      .populate('recordedBy', 'fullName username')
      .lean(),
  ]);

  return {
    farmer: sanitizeFarmer(farmer),
    summary: aggMap.get(String(farmer._id)) || emptyAggregates(),
    seasons,
    recentTrolleys,
    recentPayments,
  };
};

export const getFarmerSummary = async (idParam, { season = 'ALL' } = {}) => {
  const farmer = await resolveFarmerDoc(idParam);
  const seasonIds = await resolveSeasonIds(season);
  const aggMap = await computeFarmerFinancialAggregates([farmer._id], seasonIds);
  return {
    farmerId: farmer.farmerId,
    summary: aggMap.get(String(farmer._id)) || emptyAggregates(),
  };
};

export const getFarmerTrolleys = async (
  idParam,
  { season = 'ALL', startDate = '', endDate = '', vehicleNumber = '', status = '', page = 1, limit = 20 } = {}
) => {
  const farmer = await resolveFarmerDoc(idParam);
  const seasonIds = await resolveSeasonIds(season);
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));

  const query = { farmer: farmer._id, isDeleted: false };
  if (Array.isArray(seasonIds)) query.season = { $in: seasonIds };
  if (status && ['PENDING_WEIGHMENT', 'COMPLETED', 'CANCELLED'].includes(status)) {
    query.weighmentStatus = status;
  }
  if (vehicleNumber) {
    query.vehicleNumber = new RegExp(escapeRegex(vehicleNumber), 'i');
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

  const [total, entries] = await Promise.all([
    TrolleyEntry.countDocuments(query),
    TrolleyEntry.find(query)
      .sort({ loadedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .populate('recordedBy', 'fullName employeeId')
      .populate('completedBy', 'fullName employeeId')
      .populate('season', 'seasonCode seasonName')
      .lean(),
  ]);

  return {
    entries,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
};

export const getFarmerReceipts = async (idParam, { season = 'ALL' } = {}) => {
  const farmer = await resolveFarmerDoc(idParam);
  const seasonIds = await resolveSeasonIds(season);
  const query = {
    farmer: farmer._id,
    isDeleted: false,
  };
  if (Array.isArray(seasonIds)) query.season = { $in: seasonIds };

  const receipts = await TrolleyEntry.find(query)
    .sort({ loadedAt: -1 })
    .populate('recordedBy', 'fullName employeeId')
    .populate('completedBy', 'fullName employeeId')
    .populate('season', 'seasonCode seasonName')
    .lean();

  return { receipts };
};

export const getFarmerPayments = async (idParam, { season = 'ALL' } = {}) => {
  const farmer = await resolveFarmerDoc(idParam);
  const seasonIds = await resolveSeasonIds(season);
  const query = { farmer: farmer._id };
  if (Array.isArray(seasonIds)) query.season = { $in: seasonIds };

  const payments = await Payment.find(query)
    .sort({ paymentDate: -1 })
    .populate('recordedBy', 'fullName username')
    .populate('season', 'seasonCode seasonName')
    .lean();

  return { payments };
};

export const getFarmerLedger = async (
  idParam,
  { season = 'ALL', startDate = '', endDate = '' } = {}
) => {
  const farmer = await resolveFarmerDoc(idParam);
  const seasonIds = await resolveSeasonIds(season);

  const trolleyQuery = {
    farmer: farmer._id,
    isDeleted: false,
    weighmentStatus: 'COMPLETED',
  };
  const paymentQuery = {
    farmer: farmer._id,
    status: 'COMPLETED',
  };

  if (Array.isArray(seasonIds)) {
    trolleyQuery.season = { $in: seasonIds };
    paymentQuery.season = { $in: seasonIds };
  }

  const [trolleys, payments] = await Promise.all([
    TrolleyEntry.find(trolleyQuery).lean(),
    Payment.find(paymentQuery).lean(),
  ]);

  const rawTx = [];
  for (const t of trolleys) {
    const txDate = t.completedAt || t.emptyAt || t.loadedAt;
    rawTx.push({
      id: String(t._id),
      date: new Date(txDate),
      txPriority: 1,
      transactionType: 'PURCHASE',
      referenceNumber: t.receiptNumber,
      description: `Sugarcane Purchase (${t.vehicleNumber} · ${t.netWeightQuintals} Qtl @ ₹${t.appliedRatePerQuintal})`,
      purchaseAmount: Number(t.purchaseAmount || 0),
      paymentAmount: 0,
    });
  }

  for (const p of payments) {
    rawTx.push({
      id: String(p._id),
      date: new Date(p.paymentDate),
      txPriority: 2,
      transactionType: 'PAYMENT',
      referenceNumber: p.paymentNumber,
      description: `Farmer Payment (${p.paymentMode} · ${p.transactionReference})`,
      purchaseAmount: 0,
      paymentAmount: Number(p.amount || 0),
    });
  }

  // Deterministic chronological ordering with stable tie-breaker
  rawTx.sort((a, b) => {
    const timeDiff = a.date.getTime() - b.date.getTime();
    if (timeDiff !== 0) return timeDiff;
    if (a.txPriority !== b.txPriority) return a.txPriority - b.txPriority;
    return a.referenceNumber.localeCompare(b.referenceNumber);
  });

  const startUtc = startDate
    ? getISTDayBoundsInUTC(new Date(`${startDate}T00:00:00+05:30`)).startUtc
    : null;
  const endUtc = endDate
    ? getISTDayBoundsInUTC(new Date(`${endDate}T00:00:00+05:30`)).endUtc
    : null;

  let openingBalance = 0;
  const rows = [];
  let runningBalance = 0;

  for (const tx of rawTx) {
    const delta = tx.purchaseAmount - tx.paymentAmount;
    if (startUtc && tx.date < startUtc) {
      openingBalance = Number((openingBalance + delta).toFixed(2));
      runningBalance = openingBalance;
      continue;
    }
    if (endUtc && tx.date > endUtc) {
      continue;
    }
    runningBalance = Number((runningBalance + delta).toFixed(2));
    rows.push({
      ...tx,
      date: tx.date.toISOString(),
      runningBalance,
    });
  }

  const totalPurchaseInRange = Number(
    rows.reduce((s, r) => s + r.purchaseAmount, 0).toFixed(2)
  );
  const totalPaymentInRange = Number(
    rows.reduce((s, r) => s + r.paymentAmount, 0).toFixed(2)
  );

  return {
    farmer: sanitizeFarmer(farmer),
    openingBalance,
    closingBalance: runningBalance,
    totalPurchaseInRange,
    totalPaymentInRange,
    entries: rows,
  };
};

export const getFarmerActivityHistory = async (idParam) => {
  const farmer = await resolveFarmerDoc(idParam);
  const logs = await ActivityLog.find({
    $or: [
      { 'metadata.targetFarmerId': farmer._id },
      { 'metadata.farmerId': farmer.farmerId },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(60)
    .lean();

  const requests = await ApprovalRequest.find({
    targetFarmer: farmer._id,
    requestType: 'FARMER_PROFILE_UPDATE',
  })
    .sort({ createdAt: -1 })
    .populate('requestedBy', 'fullName employeeId username')
    .populate('reviewedBy', 'fullName username')
    .lean();

  return { logs, updateRequests: requests };
};

export const getFarmerCardData = async (idParam) => {
  const farmer = await resolveFarmerDoc(idParam);
  return {
    factoryName: 'SugarFlow Sugar Mill',
    farmerId: farmer.farmerId,
    fullName: farmer.fullName,
    fathersName: farmer.fathersName,
    village: farmer.village,
    district: farmer.district,
    state: farmer.state,
    mobileMasked: maskMobileNumber(farmer.mobile),
    registrationDate: farmer.registrationDate || farmer.createdAt,
    status: farmer.status,
    // QR encodes ONLY the permanent Farmer ID lookup token — zero sensitive personal/bank info
    qrPayload: farmer.farmerId,
  };
};

export const getFarmerStatementData = async (idParam, { season = 'ALL' } = {}) => {
  const farmer = await resolveFarmerDoc(idParam);
  const seasonIds = await resolveSeasonIds(season);

  let seasonLabel = 'All Crushing Seasons';
  if (season === 'CURRENT') {
    const active = await Season.findOne({ status: 'ACTIVE' }).lean();
    seasonLabel = active ? `${active.seasonName} (${active.seasonCode})` : 'Current Season';
  } else if (season === 'PREVIOUS') {
    seasonLabel = 'Previous Crushing Seasons';
  } else if (season && season !== 'ALL') {
    const target = await Season.findById(seasonIds?.[0]).lean().catch(() => null);
    if (target) seasonLabel = `${target.seasonName} (${target.seasonCode})`;
  }

  const [aggMap, { entries: procurements }, { payments }, ledger] = await Promise.all([
    computeFarmerFinancialAggregates([farmer._id], seasonIds),
    getFarmerTrolleys(idParam, { season, limit: 100 }),
    getFarmerPayments(idParam, { season }),
    getFarmerLedger(idParam, { season }),
  ]);

  return {
    factoryName: 'SugarFlow Sugar Mill (Grow Skills Tech ERP)',
    statementDate: new Date().toISOString(),
    seasonLabel,
    farmer: sanitizeFarmer(farmer),
    summary: aggMap.get(String(farmer._id)) || emptyAggregates(),
    procurements,
    payments,
    ledger,
  };
};

export const updateFarmerByAdmin = async ({ idParam, payload, adminUser, reqMeta = {} }) => {
  const farmer = await resolveFarmerDoc(idParam, { includeSecrets: true });

  const editableFields = [
    'fullName',
    'fathersName',
    'mobile',
    'alternateMobile',
    'photoUrl',
    'remarks',
    'village',
    'postOffice',
    'gramPanchayat',
    'tehsil',
    'district',
    'state',
    'pinCode',
    'address',
    'bankAccountHolderName',
    'bankName',
    'bankBranchName',
    'ifscCode',
    'bankAccountType',
    'totalLandArea',
    'sugarcaneCultivationArea',
    'landUnit',
    'sugarcaneVariety',
    'estimatedSupplyQuintals',
    'preferredTractorNumber',
    'status',
  ];

  const changedFields = [];
  for (const field of editableFields) {
    if (payload[field] !== undefined && String(farmer[field] ?? '') !== String(payload[field] ?? '')) {
      changedFields.push(field);
      farmer[field] = payload[field];
    }
  }

  let bankUpdated = false;
  if (payload.bankAccountNumber !== undefined && payload.bankAccountNumber.trim() !== '') {
    const cleanAcc = cleanDigits(payload.bankAccountNumber);
    farmer.bankAccountEncrypted = encryptSensitiveText(cleanAcc);
    farmer.bankAccountHash = hashSensitiveText(cleanAcc);
    farmer.bankAccountLast4 = cleanAcc.slice(-4);
    farmer.bankAccountNumber = '';
    farmer.bankUpdatedAt = new Date();
    bankUpdated = true;
    changedFields.push('bankAccountNumber(encrypted)');
  }

  farmer.version = (farmer.version || 1) + 1;
  await farmer.save();

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action: bankUpdated ? 'FARMER_BANK_AND_PROFILE_UPDATED' : 'FARMER_PROFILE_UPDATED',
    module: 'FARMERS',
    description: `Master Admin updated farmer ${farmer.fullName} (${farmer.farmerId})`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetFarmerId: farmer._id,
      farmerId: farmer.farmerId,
      changedFields,
      newVersion: farmer.version,
    },
  });

  return sanitizeFarmer(farmer);
};

export const updateFarmerStatusByAdmin = async ({
  idParam,
  status,
  reason,
  adminUser,
  reqMeta = {},
}) => {
  const farmer = await resolveFarmerDoc(idParam);
  if (status === 'INACTIVE' && (!reason || reason.trim().length < 3)) {
    throw new AppError(400, 'Please provide a reason for deactivating this farmer.', 'REASON_REQUIRED');
  }

  farmer.status = status;
  farmer.statusReason = reason || (status === 'ACTIVE' ? 'Reactivated by Master Admin' : '');
  if (status === 'INACTIVE') {
    farmer.deactivatedAt = new Date();
    farmer.deactivatedBy = adminUser._id;
  } else {
    farmer.deactivatedAt = null;
    farmer.deactivatedBy = null;
  }
  farmer.version = (farmer.version || 1) + 1;
  await farmer.save();

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action: status === 'INACTIVE' ? 'FARMER_DEACTIVATED' : 'FARMER_REACTIVATED',
    module: 'FARMERS',
    description: `${status === 'INACTIVE' ? 'Deactivated' : 'Reactivated'} farmer ${farmer.fullName} (${farmer.farmerId})${reason ? `: ${reason}` : ''}`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetFarmerId: farmer._id,
      farmerId: farmer.farmerId,
      status,
      reason: farmer.statusReason,
    },
  });

  return sanitizeFarmer(farmer);
};

export const createFarmerUpdateRequest = async ({ idParam, payload, actorUser, reqMeta = {} }) => {
  const farmer = await resolveFarmerDoc(idParam);
  const proposed = payload.proposedChanges || {};

  const originalValues = {};
  for (const key of Object.keys(proposed)) {
    originalValues[key] = farmer[key] ?? '';
  }

  const maxApr = await ApprovalRequest.countDocuments();
  const seq = await getNextSequence('APPROVAL_REQUEST_ID', maxApr);
  const requestNumber = `APR-FMR-${String(seq).padStart(5, '0')}`;
  const { currentShift } = await getShiftsWithCurrent(new Date());

  const reqDoc = await ApprovalRequest.create({
    requestNumber,
    requestType: 'FARMER_PROFILE_UPDATE',
    targetFarmer: farmer._id,
    farmerIdCode: farmer.farmerId,
    farmerRecordVersion: farmer.version || 1,
    originalValues,
    proposedChanges: proposed,
    requestedBy: actorUser._id,
    requestedByShift: currentShift.shiftCode,
    reason: payload.reason,
    status: 'PENDING',
    isSynthetic: false,
  });

  await ActivityLog.create({
    actor: actorUser._id,
    actorUsername: actorUser.username,
    actorRole: actorUser.role,
    action: 'FARMER_UPDATE_REQUEST_SUBMITTED',
    module: 'FARMERS',
    description: `Submitted profile update request ${requestNumber} for ${farmer.fullName} (${farmer.farmerId})`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetFarmerId: farmer._id,
      farmerId: farmer.farmerId,
      requestNumber,
      fields: Object.keys(proposed),
    },
  });

  return reqDoc;
};

export const listFarmerUpdateRequests = async ({ status = '', farmerId = '' } = {}) => {
  const query = { requestType: 'FARMER_PROFILE_UPDATE' };
  if (status && ['PENDING', 'APPROVED', 'REJECTED'].includes(status)) {
    query.status = status;
  }
  if (farmerId) {
    if (mongoose.Types.ObjectId.isValid(farmerId)) {
      query.targetFarmer = farmerId;
    } else {
      query.farmerIdCode = String(farmerId).toUpperCase();
    }
  }

  return ApprovalRequest.find(query)
    .sort({ createdAt: -1 })
    .populate('targetFarmer', 'farmerId fullName village version')
    .populate('requestedBy', 'fullName employeeId username')
    .populate('reviewedBy', 'fullName username')
    .lean();
};

export const reviewFarmerUpdateRequest = async ({
  requestId,
  decision,
  reviewNotes = '',
  adminUser,
  reqMeta = {},
}) => {
  const reqDoc = await ApprovalRequest.findOne({
    _id: requestId,
    requestType: 'FARMER_PROFILE_UPDATE',
  });
  if (!reqDoc) {
    throw new AppError(404, 'Farmer update request not found.', 'REQUEST_NOT_FOUND');
  }
  if (reqDoc.status !== 'PENDING') {
    throw new AppError(400, `Request is already ${reqDoc.status}.`, 'REQUEST_ALREADY_REVIEWED');
  }

  const farmer = await Farmer.findById(reqDoc.targetFarmer);
  if (!farmer) {
    throw new AppError(404, 'Target farmer record not found.', 'FARMER_NOT_FOUND');
  }

  if (decision === 'APPROVED') {
    // Version check prevents stale requests from overwriting newer changes
    if ((farmer.version || 1) !== (reqDoc.farmerRecordVersion || 1)) {
      throw new AppError(
        409,
        'This update request is stale because the farmer record was updated after submission. Please reject it or ask the operator to submit a fresh request.',
        'STALE_APPROVAL_REQUEST'
      );
    }

    const allowedKeys = [
      'fullName',
      'fathersName',
      'mobile',
      'alternateMobile',
      'village',
      'postOffice',
      'gramPanchayat',
      'tehsil',
      'district',
      'state',
      'pinCode',
      'address',
      'totalLandArea',
      'sugarcaneCultivationArea',
      'landUnit',
      'sugarcaneVariety',
      'estimatedSupplyQuintals',
      'preferredTractorNumber',
      'remarks',
    ];

    for (const key of allowedKeys) {
      if (reqDoc.proposedChanges && reqDoc.proposedChanges[key] !== undefined) {
        farmer[key] = reqDoc.proposedChanges[key];
      }
    }
    farmer.version = (farmer.version || 1) + 1;
    await farmer.save();
  }

  reqDoc.status = decision;
  reqDoc.reviewedBy = adminUser._id;
  reqDoc.reviewedAt = new Date();
  reqDoc.reviewNotes = reviewNotes || '';
  await reqDoc.save();

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action:
      decision === 'APPROVED'
        ? 'FARMER_UPDATE_REQUEST_APPROVED'
        : 'FARMER_UPDATE_REQUEST_REJECTED',
    module: 'FARMERS',
    description: `${decision} farmer profile update ${reqDoc.requestNumber} for ${farmer.farmerId}`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      targetFarmerId: farmer._id,
      farmerId: farmer.farmerId,
      requestNumber: reqDoc.requestNumber,
      decision,
      reviewNotes,
    },
  });

  return { request: reqDoc, farmer: sanitizeFarmer(farmer) };
};

export const exportFarmersCsv = async (filters = {}) => {
  const { farmers } = await listFarmers({ ...filters, page: 1, limit: 100 });

  const escapeCsvFormulaSafe = (val) => {
    let str = String(val ?? '');
    // Protect against spreadsheet formula injection (=, +, -, @, tab, CR)
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = [
    'Farmer ID',
    'Farmer Name',
    'Father Name',
    'Mobile',
    'Village',
    'District',
    'State',
    'Bank Status',
    'Masked Bank Account',
    'Total Trolleys',
    'Total Sugarcane (Qtl)',
    'Total Purchase (INR)',
    'Total Paid (INR)',
    'Outstanding (INR)',
    'Advance Balance (INR)',
    'Status',
    'Registration Date',
  ];

  const lines = [headers.join(',')];
  for (const f of farmers) {
    lines.push(
      [
        f.farmerId,
        f.fullName,
        f.fathersName || '',
        f.mobile || '',
        f.village || '',
        f.district || '',
        f.state || '',
        f.bankDetailsStatus,
        f.bankAccountMasked,
        f.financials.totalTrolleys,
        f.financials.totalSugarcaneQuintals,
        f.financials.totalPurchaseAmount,
        f.financials.totalPaidAmount,
        f.financials.outstandingAmount,
        f.financials.advanceBalance,
        f.status,
        f.registrationDate ? new Date(f.registrationDate).toISOString().split('T')[0] : '',
      ]
        .map(escapeCsvFormulaSafe)
        .join(',')
    );
  }

  return lines.join('\n');
};
