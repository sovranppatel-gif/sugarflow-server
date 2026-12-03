import mongoose from 'mongoose';
import { RateConfig } from '../models/RateConfig.js';
import { Season } from '../models/Season.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { Counter, getNextSequence } from '../models/Counter.js';
import { AppError } from '../utils/apiResponse.js';
import { getISTComponents } from '../utils/shiftUtils.js';

export const getCurrentApplicableRate = async ({ seasonId = null, asOfDate = new Date() } = {}) => {
  let targetSeason = null;
  if (seasonId && mongoose.Types.ObjectId.isValid(seasonId)) {
    targetSeason = await Season.findById(seasonId).lean();
  } else {
    targetSeason = await Season.findOne({ status: 'ACTIVE' }).sort({ startDate: -1 }).lean();
  }

  if (!targetSeason) {
    return { activeSeason: null, activeRate: null };
  }

  const activeRate = await RateConfig.findOne({
    season: targetSeason._id,
    isActive: true,
    effectiveFrom: { $lte: asOfDate },
    $or: [{ effectiveTo: null }, { effectiveTo: { $gte: asOfDate } }],
  })
    .sort({ effectiveFrom: -1, createdAt: -1 })
    .lean();

  return { activeSeason: targetSeason, activeRate };
};

export const listRateConfigs = async () => {
  const [rates, seasons] = await Promise.all([
    RateConfig.find()
      .sort({ effectiveFrom: -1, createdAt: -1 })
      .populate('season', 'seasonCode seasonName status')
      .populate('createdBy', 'fullName username')
      .lean(),
    Season.find().sort({ startDate: -1 }).lean(),
  ]);

  const { activeSeason, activeRate } = await getCurrentApplicableRate();

  return {
    activeSeason,
    activeRate,
    rates,
    seasons,
  };
};

export const createRateConfig = async ({
  seasonId,
  ratePerQuintal,
  effectiveFrom,
  remarks = '',
  adminUser,
  reqMeta = {},
}) => {
  const targetSeason = seasonId
    ? await Season.findById(seasonId)
    : await Season.findOne({ status: 'ACTIVE' }).sort({ startDate: -1 });

  if (!targetSeason) {
    throw new AppError(400, 'No active crushing season found.', 'NO_ACTIVE_SEASON');
  }

  const effectiveDate = effectiveFrom ? new Date(effectiveFrom) : new Date();
  if (Number.isNaN(effectiveDate.getTime())) {
    throw new AppError(400, 'Invalid effective date.', 'INVALID_DATE');
  }

  const targetIstDay = getISTComponents(effectiveDate).isoDateIST;
  const existingSeasonRates = await RateConfig.find({
    season: targetSeason._id,
    isActive: true,
  }).lean();

  const sameDayConflict = existingSeasonRates.find(
    (r) => getISTComponents(new Date(r.effectiveFrom)).isoDateIST === targetIstDay
  );
  if (sameDayConflict) {
    throw new AppError(
      409,
      `An active rate (${sameDayConflict.rateCode}) is already configured for ${targetIstDay}. Choose a distinct effective date to avoid ambiguity.`,
      'OVERLAPPING_RATE_DATE'
    );
  }

  const now = new Date();
  if (effectiveDate <= now) {
    await RateConfig.updateMany(
      {
        season: targetSeason._id,
        isActive: true,
        effectiveFrom: { $lte: effectiveDate },
      },
      {
        $set: {
          effectiveTo: effectiveDate,
          isActive: false,
        },
      }
    );
  }

  const existingCount = await RateConfig.countDocuments();
  const seq = await getNextSequence('RATE_CODE_ID', existingCount);
  const rateCode = `RATE-${new Date().getFullYear()}-${String(seq).padStart(3, '0')}`;

  const created = await RateConfig.create({
    rateCode,
    season: targetSeason._id,
    ratePerQuintal: Number(Number(ratePerQuintal).toFixed(2)),
    currency: 'INR',
    effectiveFrom: effectiveDate,
    effectiveTo: null,
    isActive: true,
    remarks: remarks || 'Configured by Master Admin (Synthetic Demo Rate)',
    createdBy: adminUser._id,
    isSynthetic: false,
  });

  await ActivityLog.create({
    actor: adminUser._id,
    actorUsername: adminUser.username,
    actorRole: adminUser.role,
    action: 'RATE_CONFIGURED',
    module: 'RATES',
    description: `Configured sugarcane rate ${created.rateCode}: Rs. ${created.ratePerQuintal}/Qtl for ${targetSeason.seasonCode} effective ${targetIstDay}`,
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
    metadata: {
      rateCode: created.rateCode,
      ratePerQuintal: created.ratePerQuintal,
      seasonCode: targetSeason.seasonCode,
      effectiveFrom: effectiveDate,
    },
  });

  return created.toObject();
};
