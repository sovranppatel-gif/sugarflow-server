import { RateConfig } from '../models/RateConfig.js';
import { Farmer } from '../models/Farmer.js';
import { TrolleyEntry } from '../models/TrolleyEntry.js';
import { VehicleWeighmentLock } from '../models/VehicleWeighmentLock.js';
import { Payment } from '../models/Payment.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { Counter } from '../models/Counter.js';
import { encryptSensitiveText, hashSensitiveText } from '../utils/cryptoUtils.js';
import { getISTDayBoundsInUTC } from '../utils/shiftUtils.js';
import {
  calculateWeighmentTotals,
  normalizeVehicleDisplay,
  normalizeVehicleKey,
} from '../utils/weighmentUtils.js';

const EXTRA_VILLAGES = [
  'Narsinghpur Bypass',
  'Chichli',
  'Barmankalan',
  'Khamaria',
  'Aamgaon',
  'Dangidhana',
  'Mungwani',
  'Hiranpur',
  'Deori',
  'Pipariya Cane Belt',
];

const EXTRA_NAMES = [
  'Virendra Thakur',
  'Dinesh Kurmi',
  'omprakash Patel',
  'Ramlal Dubey',
  'Hemant Verma',
  'Santram Lodhi',
  'Jagdish Tiwari',
  'Ravindra Kaurav',
  'Manohar Mishra',
  'Govind Jain',
];

const CANE_VARIETIES = ['CO-0238', 'CO-86032', 'CO-0118', 'COJ-64', 'COS-767'];

const buildShiftSnapshot = (shiftDoc) => ({
  shiftCode: shiftDoc.shiftCode,
  shiftName: shiftDoc.shiftName,
  startTime: shiftDoc.startTime,
  endTime: shiftDoc.endTime,
});

const buildUserSnapshot = (userDoc) => ({
  userId: userDoc.userId,
  employeeId: userDoc.employeeId || '',
  fullName: userDoc.fullName,
  username: userDoc.username,
  role: userDoc.role,
});

const hoursOffsetFromIstStart = (startUtc, dayOffset, hourInDay) => {
  const dayMs = dayOffset * 24 * 60 * 60 * 1000;
  return new Date(startUtc.getTime() - dayMs + hourInDay * 60 * 60 * 1000);
};

export const seedPhase04Data = async ({
  adminDoc,
  employees,
  shiftDocsByCode,
  activeSeasonDoc,
  activeRateDoc,
}) => {
  const now = new Date();
  const { startUtc } = getISTDayBoundsInUTC(now);

  const stats = {
    rates: 0,
    farmers: 0,
    trolleyEntries: 0,
    completedEntries: 0,
    pendingEntries: 0,
    crossShiftCompleted: 0,
    overnightCompleted: 0,
    payments: 0,
    vehicleLocks: 0,
    logs: 0,
  };

  // 1. Multiple historical RateConfig records (RATE-2026-01 = 345/Qtl earlier, RATE-2026-02 = 350/Qtl latest synthetic)
  const rate2EffectiveFrom = new Date(startUtc.getTime() - 3 * 24 * 60 * 60 * 1000);
  let rate2Doc = await RateConfig.findOne({ rateCode: 'RATE-2026-02' });
  const anyNonSyntheticActiveRate = await RateConfig.findOne({
    isActive: true,
    isSynthetic: { $ne: true },
  });

  if (!rate2Doc) {
    rate2Doc = await RateConfig.create({
      rateCode: 'RATE-2026-02',
      season: activeSeasonDoc._id,
      ratePerQuintal: 350,
      currency: 'INR',
      effectiveFrom: rate2EffectiveFrom,
      effectiveTo: null,
      isActive: !anyNonSyntheticActiveRate,
      remarks: 'Phase 04 updated crushing season synthetic FRP + mill cane rate (₹350/Qtl)',
      createdBy: adminDoc._id,
      isSynthetic: true,
    });
    stats.rates += 1;

    if (!anyNonSyntheticActiveRate && activeRateDoc && activeRateDoc.rateCode === 'RATE-2026-01') {
      await RateConfig.updateOne(
        { _id: activeRateDoc._id, effectiveTo: null },
        {
          $set: {
            effectiveTo: rate2EffectiveFrom,
            isActive: false,
          },
        }
      );
    }
  }

  const oldSeasonRateDoc = activeRateDoc || rate2Doc;
  const currentActiveRateDoc = rate2Doc || oldSeasonRateDoc;

  // 2. 10 Additional Synthetic Farmers (FMR-000041 .. FMR-000050) -> Total >= 60 farmers
  const newFarmers = [];
  for (let i = 41; i <= 50; i += 1) {
    const farmerId = `FMR-${String(i).padStart(6, '0')}`;
    const existingFarmer = await Farmer.findOne({ farmerId });
    if (existingFarmer) {
      newFarmers.push(existingFarmer);
      continue;
    }

    const idx = i - 41;
    const village = EXTRA_VILLAGES[idx % EXTRA_VILLAGES.length];
    const displayName = `${EXTRA_NAMES[idx].replace(/^./, (c) => c.toUpperCase())} (Demo)`;
    const regActor = idx % 3 === 0 ? adminDoc : employees[idx % employees.length];
    const shiftCode = ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'][idx % 3];
    const rawAcc = `000077778888${String(4100 + idx)}`;

    const created = await Farmer.create({
      farmerId,
      fullName: displayName,
      fathersName: `Shriram ${displayName.split(' ')[1] || 'Patel'}`,
      mobile: `90000-04${String(i).padStart(3, '0')}`,
      alternateMobile: idx % 2 === 0 ? `90000-05${String(i).padStart(3, '0')}` : '',
      registrationDate: new Date(startUtc.getTime() - (12 - idx) * 24 * 60 * 60 * 1000),
      remarks: `Synthetic Phase 04 registered cane grower #${i}`,
      village,
      postOffice: `${village} SO`,
      gramPanchayat: `${village} Gram Panchayat`,
      tehsil: idx % 2 === 0 ? 'Kareli' : 'Gadarwara',
      district: 'Narsinghpur',
      state: 'Madhya Pradesh',
      pinCode: `487${String(210 + idx)}`,
      address: `Plot ${10 + idx}, Cane Block ${idx + 1}, ${village}`,
      bankAccountHolderName: displayName.replace(' (Demo)', ''),
      bankName: idx % 2 === 0 ? 'Demo Narmada Gramin Bank' : 'Demo State Co-op Bank',
      bankBranchName: `${village} Branch`,
      bankAccountNumber: '',
      bankAccountEncrypted: encryptSensitiveText(rawAcc),
      bankAccountHash: hashSensitiveText(rawAcc),
      bankAccountLast4: rawAcc.slice(-4),
      ifscCode: idx % 2 === 0 ? 'DEMO0004001' : 'DEMO0004002',
      upiId: '',
      farmerCategory: idx % 4 === 0 ? 'LARGE' : 'MEDIUM',
      landAreaAcres: 4.5 + idx * 0.6,
      estimatedSupplyQuintals: 320 + idx * 25,
      registrationShiftCode: shiftCode,
      registrationShiftSnapshot: buildShiftSnapshot(shiftDocsByCode[shiftCode]),
      status: 'ACTIVE',
      registeredBy: regActor._id,
      updatedBy: regActor._id,
      version: 1,
      isSynthetic: true,
    });
    stats.farmers += 1;
    newFarmers.push(created);
  }

  // Load active synthetic farmers pool excluding specific Phase 03 scenario farmers (FMR-000001..FMR-000013)
  const scenarioExcludedIds = Array.from(
    { length: 13 },
    (_, idx) => `FMR-${String(idx + 1).padStart(6, '0')}`
  );
  const farmerPool = await Farmer.find({
    status: 'ACTIVE',
    isSynthetic: true,
    farmerId: { $nin: scenarioExcludedIds },
  })
    .sort({ farmerId: 1 })
    .limit(55);
  const activePool = farmerPool.length > 0 ? farmerPool : newFarmers;

  // Ensure Farmer ID sequence floor >= 50
  await Counter.updateOne(
    { _id: 'FARMER_ID', seq: { $lt: 50 } },
    { $set: { seq: 50 } },
    { upsert: true }
  ).catch(async () => {
    await Counter.updateOne({ _id: 'FARMER_ID', seq: { $lt: 50 } }, { $set: { seq: 50 } });
  });

  // Ensure RATE_CODE_ID counter floor >= 2
  await Counter.updateOne(
    { _id: 'RATE_CODE_ID', seq: { $lt: 2 } },
    { $set: { seq: 2 } },
    { upsert: true }
  ).catch(async () => {
    await Counter.updateOne({ _id: 'RATE_CODE_ID', seq: { $lt: 2 } }, { $set: { seq: 2 } });
  });

  // 3. Create 94 Trolley Entries (RCP-2026-0159 .. RCP-2026-0252) -> >= 250 total (202 Completed, 50 Pending)
  const shiftEmp = {
    SHIFT_A: employees[0],
    SHIFT_B: employees[1],
    SHIFT_C: employees[2],
  };

  const completedCreatedEntries = [];

  for (let seq = 159; seq <= 252; seq += 1) {
    const receiptNumber = `RCP-2026-${String(seq).padStart(4, '0')}`;
    const existing = await TrolleyEntry.findOne({ receiptNumber });
    if (existing) {
      if (existing.weighmentStatus === 'COMPLETED') {
        completedCreatedEntries.push(existing);
      }
      continue;
    }

    const offset = seq - 159; // 0..93
    const farmer = activePool[(offset * 3) % activePool.length];
    const isPending = seq >= 234; // 234..252 => 19 pending entries (+ 31 existing = 50 pending)

    if (!isPending) {
      // 75 completed entries (159..233)
      const isCrossShift = offset < 35; // 35 cross-shift completed entries
      const isOvernight = offset < 14; // 14 overnight completions (crossing midnight IST)

      let loadedShiftCode = 'SHIFT_A';
      let emptyShiftCode = 'SHIFT_A';
      let loadedAt;
      let emptyAt;
      let completionRemarks = 'Standard empty tare weighment verified (Synthetic Phase 04 Demo)';

      if (isOvernight) {
        loadedShiftCode = 'SHIFT_C';
        emptyShiftCode = offset % 2 === 0 ? 'SHIFT_A' : 'SHIFT_C';
        const dayOff = 4 + (offset % 10);
        const loadedHour = 22.5 + (offset % 3) * 0.4; // 22:30 - 23:18 IST
        const durationHrs = emptyShiftCode === 'SHIFT_A' ? 7.75 : 3.25; // crosses midnight IST into next day!
        loadedAt = hoursOffsetFromIstStart(startUtc, dayOff, loadedHour);
        emptyAt = new Date(loadedAt.getTime() + durationHrs * 60 * 60 * 1000);
        completionRemarks =
          emptyShiftCode === 'SHIFT_A'
            ? 'Overnight Shift C loaded trolley completed in morning Shift A (Synthetic Demo)'
            : 'Overnight post-midnight tare completion inside Shift C (Synthetic Demo)';
        stats.overnightCompleted += 1;
        stats.crossShiftCompleted += 1;
      } else if (isCrossShift) {
        const pairIdx = offset % 3;
        if (pairIdx === 0) {
          loadedShiftCode = 'SHIFT_A';
          emptyShiftCode = 'SHIFT_B';
          loadedAt = hoursOffsetFromIstStart(startUtc, 4 + (offset % 8), 13.5);
          emptyAt = new Date(loadedAt.getTime() + 95 * 60 * 1000);
        } else if (pairIdx === 1) {
          loadedShiftCode = 'SHIFT_B';
          emptyShiftCode = 'SHIFT_C';
          loadedAt = hoursOffsetFromIstStart(startUtc, 4 + (offset % 8), 21.4);
          emptyAt = new Date(loadedAt.getTime() + 85 * 60 * 1000);
        } else {
          loadedShiftCode = 'SHIFT_C';
          emptyShiftCode = 'SHIFT_A';
          loadedAt = hoursOffsetFromIstStart(startUtc, 4 + (offset % 8), 5.3);
          emptyAt = new Date(loadedAt.getTime() + 100 * 60 * 1000);
        }
        completionRemarks = `Cross-shift weighment completion ${loadedShiftCode} -> ${emptyShiftCode} (Synthetic Demo)`;
        stats.crossShiftCompleted += 1;
      } else {
        // Recent entries within last 0..3 days using active ₹350 rate
        const recentShiftCycle = ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'][offset % 3];
        loadedShiftCode = recentShiftCycle;
        emptyShiftCode = recentShiftCycle;
        const recentDayOff = offset % 3; // 0, 1, 2 (within last 3 days!)
        const baseHour =
          recentShiftCycle === 'SHIFT_A'
            ? 8 + (offset % 4)
            : recentShiftCycle === 'SHIFT_B'
              ? 15 + (offset % 5)
              : 1 + (offset % 4);
        loadedAt = hoursOffsetFromIstStart(startUtc, recentDayOff, baseHour);
        // Keep today's entries in the past relative to `now`
        if (loadedAt > now) {
          loadedAt = new Date(now.getTime() - (2 + (offset % 5)) * 60 * 60 * 1000);
        }
        emptyAt = new Date(Math.min(now.getTime() - 10 * 60 * 1000, loadedAt.getTime() + 50 * 60 * 1000));
      }

      const recEmp = shiftEmp[loadedShiftCode] || employees[0];
      const compEmp = shiftEmp[emptyShiftCode] || employees[1];
      const rateDocToUse = offset < 35 ? oldSeasonRateDoc : currentActiveRateDoc;

      const emptyWeightKg = 4150 + (offset % 8) * 125;
      const netWeightKg = 10200 + (offset % 15) * 320;
      const loadedWeightKg = emptyWeightKg + netWeightKg;

      const calc = calculateWeighmentTotals({
        loadedWeightKg,
        emptyWeightKg,
        appliedRatePerQuintal: rateDocToUse.ratePerQuintal,
      });

      const vehicleNumber = normalizeVehicleDisplay(
        `MP-49-SC-${String(3000 + offset).padStart(4, '0')}`
      );
      const payStatus = offset % 4 === 0 ? 'PAID' : offset % 4 === 1 ? 'PARTIAL' : 'UNPAID';

      const createdEntry = await TrolleyEntry.create({
        receiptNumber,
        farmer: farmer._id,
        farmerIdCode: farmer.farmerId,
        farmerName: farmer.fullName,
        season: activeSeasonDoc._id,
        vehicleNumber,
        vehicleNumberNormalized: normalizeVehicleKey(vehicleNumber),
        trolleyNumber: `TRL-${String((offset % 40) + 1).padStart(2, '0')}`,
        driverName: `Driver ${farmer.fullName.split(' ')[0]}`,
        caneVariety: CANE_VARIETIES[offset % CANE_VARIETIES.length],
        loadedWeightKg: calc.loadedWeightKg,
        emptyWeightKg: calc.emptyWeightKg,
        netWeightKg: calc.netWeightKg,
        netWeightQuintals: calc.netWeightQuintals,
        rateConfig: rateDocToUse._id,
        appliedRatePerQuintal: rateDocToUse.ratePerQuintal,
        rateEffectiveDate: rateDocToUse.effectiveFrom,
        purchaseAmount: calc.purchaseAmount,
        weighmentStatus: 'COMPLETED',
        paymentStatus: payStatus,
        shift: shiftDocsByCode[loadedShiftCode]._id,
        shiftCode: loadedShiftCode,
        recordedBy: recEmp._id,
        completedBy: compEmp._id,
        loadedWeightEnteredBy: recEmp._id,
        emptyWeightEnteredBy: compEmp._id,
        loadedWeightEnteredBySnapshot: buildUserSnapshot(recEmp),
        emptyWeightEnteredBySnapshot: buildUserSnapshot(compEmp),
        loadedWeightShiftSnapshot: buildShiftSnapshot(shiftDocsByCode[loadedShiftCode]),
        emptyWeightShiftSnapshot: buildShiftSnapshot(shiftDocsByCode[emptyShiftCode]),
        loadedAt,
        emptyAt,
        completedAt: emptyAt,
        remarks: `Phase 04 synthetic procurement entry #${seq}`,
        completionRemarks,
        weightEntryMode: 'MANUAL',
        recordVersion: 2,
        isSynthetic: true,
      });

      completedCreatedEntries.push(createdEntry);
      stats.trolleyEntries += 1;
      stats.completedEntries += 1;
    } else {
      // 19 pending entries (234..252) with varying pending durations (30m -> 9h) across A, B, C
      const pIdx = seq - 234; // 0..18
      const pendingHoursList = [0.5, 1.2, 2.3, 3.1, 4.4, 5.8, 7.2, 8.5, 1.6, 2.8, 4.9, 6.3, 0.8, 3.6, 5.1, 7.8, 2.2, 4.1, 9.0];
      const pendingHours = pendingHoursList[pIdx % pendingHoursList.length];
      const loadedAt = new Date(now.getTime() - pendingHours * 60 * 60 * 1000);
      const shiftCode = ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'][pIdx % 3];
      const recEmp = shiftEmp[shiftCode] || employees[0];
      const loadedWeightKg = 14800 + pIdx * 240;
      const vehicleNumber = normalizeVehicleDisplay(
        `MP-49-P4-${String(pIdx + 1).padStart(3, '0')}`
      );
      const vehicleNorm = normalizeVehicleKey(vehicleNumber);

      const createdPending = await TrolleyEntry.create({
        receiptNumber,
        farmer: farmer._id,
        farmerIdCode: farmer.farmerId,
        farmerName: farmer.fullName,
        season: activeSeasonDoc._id,
        vehicleNumber,
        vehicleNumberNormalized: vehicleNorm,
        trolleyNumber: `TRL-P${String(pIdx + 1).padStart(2, '0')}`,
        driverName: `Driver ${farmer.fullName.split(' ')[0]}`,
        caneVariety: CANE_VARIETIES[pIdx % CANE_VARIETIES.length],
        loadedWeightKg,
        emptyWeightKg: null,
        netWeightKg: 0,
        netWeightQuintals: 0,
        rateConfig: currentActiveRateDoc._id,
        appliedRatePerQuintal: currentActiveRateDoc.ratePerQuintal,
        rateEffectiveDate: currentActiveRateDoc.effectiveFrom,
        purchaseAmount: 0,
        weighmentStatus: 'PENDING_WEIGHMENT',
        paymentStatus: 'UNPAID',
        shift: shiftDocsByCode[shiftCode]._id,
        shiftCode,
        recordedBy: recEmp._id,
        completedBy: null,
        loadedWeightEnteredBy: recEmp._id,
        emptyWeightEnteredBy: null,
        loadedWeightEnteredBySnapshot: buildUserSnapshot(recEmp),
        emptyWeightEnteredBySnapshot: null,
        loadedWeightShiftSnapshot: buildShiftSnapshot(shiftDocsByCode[shiftCode]),
        emptyWeightShiftSnapshot: null,
        loadedAt,
        emptyAt: null,
        completedAt: null,
        remarks: `Pending tare weighment seeded in ${shiftCode} (${pendingHours}h queue demo)`,
        completionRemarks: '',
        weightEntryMode: 'MANUAL',
        recordVersion: 1,
        isSynthetic: true,
      });

      const lockRes = await VehicleWeighmentLock.updateOne(
        { vehicleNumberNormalized: vehicleNorm },
        {
          $setOnInsert: {
            vehicleNumberNormalized: vehicleNorm,
            vehicleNumber,
            trolleyEntry: createdPending._id,
            receiptNumber,
            lockedAt: loadedAt,
          },
        },
        { upsert: true }
      );
      if (lockRes.upsertedCount > 0) stats.vehicleLocks += 1;

      stats.trolleyEntries += 1;
      stats.pendingEntries += 1;
    }
  }

  // Ensure locks exist for existing active pending entries too (without failing on historical duplicate vehicle numbers)
  const existingPending = await TrolleyEntry.find({
    weighmentStatus: 'PENDING_WEIGHMENT',
    isDeleted: false,
  })
    .sort({ loadedAt: -1 })
    .lean();

  for (const pend of existingPending) {
    const vNorm = pend.vehicleNumberNormalized || normalizeVehicleKey(pend.vehicleNumber);
    if (!vNorm) continue;
    const lockRes = await VehicleWeighmentLock.updateOne(
      { vehicleNumberNormalized: vNorm },
      {
        $setOnInsert: {
          vehicleNumberNormalized: vNorm,
          vehicleNumber: normalizeVehicleDisplay(pend.vehicleNumber),
          trolleyEntry: pend._id,
          receiptNumber: pend.receiptNumber,
          lockedAt: pend.loadedAt || new Date(),
        },
      },
      { upsert: true }
    );
    if (lockRes.upsertedCount > 0) stats.vehicleLocks += 1;
  }

  // Ensure RECEIPT_NUMBER Counter floor >= 252
  await Counter.updateOne(
    { _id: 'RECEIPT_NUMBER', seq: { $lt: 252 } },
    { $set: { seq: 252 } },
    { upsert: true }
  ).catch(async () => {
    await Counter.updateOne({ _id: 'RECEIPT_NUMBER', seq: { $lt: 252 } }, { $set: { seq: 252 } });
  });

  // 4. 12 Additional Synthetic Payments (PAY-2026-0065 .. PAY-2026-0076) -> >= 75 payments total
  const paidCandidates = completedCreatedEntries.filter(
    (entry) => entry.paymentStatus === 'PAID' || entry.paymentStatus === 'PARTIAL'
  );
  const fallbackPool = paidCandidates.length > 0 ? paidCandidates : completedCreatedEntries;

  for (let p = 65; p <= 76; p += 1) {
    const paymentNumber = `PAY-2026-${String(p).padStart(4, '0')}`;
    const existingPay = await Payment.findOne({ paymentNumber });
    if (existingPay) continue;

    const targetEntry = fallbackPool[(p - 65) % fallbackPool.length];
    if (!targetEntry) break;

    const payAmount =
      targetEntry.paymentStatus === 'PAID'
        ? targetEntry.purchaseAmount
        : Math.round(targetEntry.purchaseAmount * 0.55);

    await Payment.create({
      paymentNumber,
      farmer: targetEntry.farmer,
      farmerIdCode: targetEntry.farmerIdCode,
      farmerName: targetEntry.farmerName,
      season: activeSeasonDoc._id,
      linkedTrolleys: [targetEntry._id],
      amount: payAmount,
      paymentMode: ['BANK_TRANSFER', 'RTGS', 'NEFT', 'CASH'][p % 4],
      transactionReference: `UTR-P4-${String(20260000 + p)}`,
      paymentDate: new Date((targetEntry.completedAt || now).getTime() + 6 * 60 * 60 * 1000),
      status: 'COMPLETED',
      remarks: `Synthetic Phase 04 settlement payment for ${targetEntry.receiptNumber}`,
      recordedBy: adminDoc._id,
      isSynthetic: true,
    });
    stats.payments += 1;
  }

  await Counter.updateOne(
    { _id: 'PAYMENT_ID', seq: { $lt: 76 } },
    { $set: { seq: 76 } },
    { upsert: true }
  ).catch(async () => {
    await Counter.updateOne({ _id: 'PAYMENT_ID', seq: { $lt: 76 } }, { $set: { seq: 76 } });
  });

  // 5. Phase 04 Weighment & Rate Activity Logs (idempotent via metadata.seedKey)
  for (let i = 1; i <= 15; i += 1) {
    const seedKey = `SYN-P4-LOG-${String(i).padStart(4, '0')}`;
    const existingLog = await ActivityLog.findOne({ 'metadata.seedKey': seedKey });
    if (existingLog) continue;

    const isRate = i === 1;
    const actor = isRate ? adminDoc : employees[i % 3];
    const targetEntry = completedCreatedEntries[i % Math.max(1, completedCreatedEntries.length)];

    await ActivityLog.create({
      actor: actor._id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action: isRate
        ? 'RATE_CONFIG_CREATED'
        : i % 2 === 0
          ? 'CROSS_SHIFT_WEIGHMENT_COMPLETED'
          : 'LOADED_WEIGHT_RECORDED',
      module: isRate ? 'RATES' : 'WEIGHMENT',
      description: isRate
        ? 'Configured synthetic crushing season rate RATE-2026-02 at ₹350/Quintal'
        : `${i % 2 === 0 ? 'Completed cross-shift empty weighment' : 'Recorded loaded trolley weight'} for ${targetEntry?.receiptNumber || 'RCP-2026-0159'}`,
      metadata: {
        seedKey,
        receiptNumber: targetEntry?.receiptNumber,
      },
      createdAt: new Date(now.getTime() - i * 2 * 60 * 60 * 1000),
      isSynthetic: true,
    });
    stats.logs += 1;
  }

  return stats;
};
