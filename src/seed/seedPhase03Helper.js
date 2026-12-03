import { Season } from '../models/Season.js';
import { RateConfig } from '../models/RateConfig.js';
import { Farmer } from '../models/Farmer.js';
import { TrolleyEntry } from '../models/TrolleyEntry.js';
import { Payment } from '../models/Payment.js';
import { ApprovalRequest } from '../models/ApprovalRequest.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { Counter } from '../models/Counter.js';
import { encryptSensitiveText, hashSensitiveText } from '../utils/cryptoUtils.js';
import { getISTDayBoundsInUTC } from '../utils/shiftUtils.js';

const NARSINGHPUR_VILLAGES = [
  'Kareli',
  'Gadarwara',
  'Gotegaon',
  'Tendukheda',
  'Barman',
  'Bhainsa',
  'Sainkheda',
  'Chawarpatha',
  'Babai',
  'Singhpur',
];

const FIRST_NAMES = [
  'Rajesh', 'Mahendra', 'Devendra', 'Brijesh', 'Kamlesh', 'Harshvardhan',
  'Shailendra', 'Gajendra', 'Bhupendra', 'Surendra', 'Mukesh', 'Lokesh',
  'Raghav', 'Pankaj', 'Narendra', 'Arvind', 'Dilip', 'Pradeep', 'Satish', 'Kailash',
];

const LAST_NAMES = [
  'Patel', 'Lodhi', 'Kurmi', 'Thakur', 'Tiwari', 'Dubey', 'Verma', 'Kaurav', 'Mishra', 'Jain',
];

const BANKS = [
  { name: 'Demo Narmada Gramin Bank', branch: 'Narsinghpur Main', ifsc: 'DEMO0004001' },
  { name: 'Demo State Co-op Bank', branch: 'Kareli Mandi', ifsc: 'DEMO0004002' },
  { name: 'Demo Central Rural Bank', branch: 'Gadarwara Bazar', ifsc: 'DEMO0004003' },
];

const hoursOffsetFromIstStart = (startUtc, dayOffset, hourInDay) => {
  const dayMs = dayOffset * 24 * 60 * 60 * 1000;
  return new Date(startUtc.getTime() - dayMs + hourInDay * 60 * 60 * 1000);
};

const buildShiftSnapshot = (shiftDoc) => ({
  shiftCode: shiftDoc.shiftCode,
  shiftName: shiftDoc.shiftName,
  startTime: shiftDoc.startTime,
  endTime: shiftDoc.endTime,
});

export const seedPhase03Data = async ({
  adminDoc,
  employees,
  shiftDocsByCode,
  activeSeasonDoc,
  activeRateDoc,
}) => {
  const now = new Date();
  const { startUtc } = getISTDayBoundsInUTC(now);

  const stats = {
    seasons: 0,
    rates: 0,
    farmers: 0,
    trolleyEntries: 0,
    payments: 0,
    farmerApprovals: 0,
    farmerLogs: 0,
  };

  // 1. Previous Crushing Season (CLOSED) so 2 seasons exist with only 1 active
  let prevSeasonDoc = await Season.findOne({ seasonCode: 'SS-2025-26' });
  if (!prevSeasonDoc) {
    prevSeasonDoc = await Season.create({
      seasonCode: 'SS-2025-26',
      seasonName: 'Crushing Season 2025-26 (Previous Season Demo)',
      startDate: new Date(now.getFullYear() - 1, 9, 15),
      endDate: new Date(now.getFullYear(), 3, 25),
      status: 'CLOSED',
      targetQuintals: 220000,
      isSynthetic: true,
      createdBy: adminDoc._id,
    });
    stats.seasons += 1;
  }

  let prevRateDoc = await RateConfig.findOne({ rateCode: 'RATE-2025-01' });
  if (!prevRateDoc) {
    prevRateDoc = await RateConfig.create({
      rateCode: 'RATE-2025-01',
      season: prevSeasonDoc._id,
      ratePerQuintal: 325,
      currency: 'INR',
      effectiveFrom: new Date(now.getFullYear() - 1, 9, 15),
      effectiveTo: new Date(now.getFullYear(), 3, 25),
      isActive: false,
      remarks: 'Previous season synthetic cane rate',
      createdBy: adminDoc._id,
      isSynthetic: true,
    });
    stats.rates += 1;
  }

  // 2. 40 Additional Synthetic Farmers (FMR-000001 .. FMR-000040) -> 50 total farmers
  const phase03Farmers = [];
  for (let i = 1; i <= 40; i += 1) {
    const farmerId = `FMR-${String(i).padStart(6, '0')}`;
    const regUser = i % 3 === 0 ? adminDoc : employees[i % employees.length];
    const shiftCode = ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'][i % 3];
    const shiftDoc = shiftDocsByCode[shiftCode];

    let fullName = `${FIRST_NAMES[(i - 1) % FIRST_NAMES.length]} ${LAST_NAMES[(i * 3) % LAST_NAMES.length]} (Demo)`;
    let fathersName = `${FIRST_NAMES[(i + 5) % FIRST_NAMES.length]} ${LAST_NAMES[(i * 3) % LAST_NAMES.length]}`;
    let mobile = `90000-01${String(i).padStart(3, '0')}`;
    let village = NARSINGHPUR_VILLAGES[(i - 1) % NARSINGHPUR_VILLAGES.length];
    let status = 'ACTIVE';
    let statusReason = '';
    let includeBank = true;

    // Specific required scenarios
    if (i === 1) fullName = 'Narmada Prasad Tiwari (Demo)'; // 0 trolleys
    if (i === 9 || i === 10) includeBank = false; // Missing bank details
    if (i === 13) {
      status = 'INACTIVE';
      statusReason = 'Land leased out for current season (Synthetic Demo)';
    }
    if (i === 14) {
      fullName = 'Kamal Kishore Patel (Demo)';
      fathersName = 'Ramlal Patel';
      mobile = '90000-00999'; // Shared family mobile #1
      village = 'Bhainsa';
    }
    if (i === 15) {
      fullName = 'Sunita Devi Patel (Demo)';
      fathersName = 'Kamal Kishore Patel';
      mobile = '90000-00999'; // Shared family mobile #2
      village = 'Bhainsa';
    }
    if (i === 16) {
      fullName = 'Rajesh Patel (Demo)';
      fathersName = 'Mohanlal Patel';
      village = 'Kareli'; // Similar name, different village #1
    }
    if (i === 17) {
      fullName = 'Rajesh Patel (Demo)';
      fathersName = 'Harinarayan Patel';
      village = 'Gotegaon'; // Similar name, different village #2
    }

    const bankInfo = BANKS[i % BANKS.length];
    const rawAcc = includeBank ? `000055556666${String(4000 + i)}` : '';
    const regDate = new Date(now.getTime() - ((45 - i) * 24 + (i % 8)) * 60 * 60 * 1000);

    let farmerDoc = await Farmer.findOne({ farmerId });
    if (!farmerDoc) {
      farmerDoc = await Farmer.create({
        farmerId,
        fullName,
        fathersName,
        mobile,
        alternateMobile: i % 4 === 0 ? `90000-02${String(i).padStart(3, '0')}` : '',
        registrationDate: i >= 39 ? new Date(startUtc.getTime() + (i - 38) * 60 * 60 * 1000) : regDate,
        remarks: `Synthetic Phase 03 farmer scenario #${i}`,
        village,
        postOffice: `${village} SO`,
        gramPanchayat: `${village} Gram Panchayat`,
        tehsil: i % 2 === 0 ? 'Kareli' : 'Gadarwara',
        district: 'Narsinghpur',
        state: 'Madhya Pradesh',
        pinCode: `487${String(100 + (i % 90)).slice(0, 3)}`,
        address: `Ward ${(i % 12) + 1}, Near Cane Center, ${village}`,
        bankAccountHolderName: includeBank ? fullName.replace(' (Demo)', '') : '',
        bankName: includeBank ? bankInfo.name : '',
        bankBranchName: includeBank ? bankInfo.branch : '',
        bankAccountNumber: '',
        bankAccountEncrypted: includeBank ? encryptSensitiveText(rawAcc) : '',
        bankAccountHash: includeBank ? hashSensitiveText(rawAcc) : '',
        bankAccountLast4: includeBank ? rawAcc.slice(-4) : '',
        ifscCode: includeBank ? bankInfo.ifsc : '',
        bankAccountType: includeBank ? 'SAVINGS' : '',
        bankDetailsStatus: includeBank ? 'PROVIDED' : 'PENDING',
        bankUpdatedAt: includeBank ? regDate : null,
        totalLandArea: Number((3 + (i % 12) * 0.5).toFixed(1)),
        sugarcaneCultivationArea: Number((2 + (i % 8) * 0.5).toFixed(1)),
        landUnit: i % 5 === 0 ? 'HECTARE' : 'ACRE',
        sugarcaneVariety: i % 2 === 0 ? 'CO-86032' : 'CO-0238',
        estimatedSupplyQuintals: 250 + (i % 10) * 80,
        preferredTractorNumber: `MP-49-AA-${2000 + i}`,
        status,
        statusReason,
        deactivatedAt: status === 'INACTIVE' ? new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000) : null,
        deactivatedBy: status === 'INACTIVE' ? adminDoc._id : null,
        version: 1,
        registeredBy: regUser._id,
        registeredByUserId: regUser.userId,
        registeredByName: regUser.fullName,
        registeredByRole: regUser.role,
        registrationShiftCode: shiftCode,
        registrationShiftSnapshot: buildShiftSnapshot(shiftDoc),
        isSynthetic: true,
      });
      stats.farmers += 1;
    }
    phase03Farmers.push(farmerDoc);
  }

  // Ensure Counter floor for FARMER_ID >= 40
  await Counter.updateOne(
    { _id: 'FARMER_ID', seq: { $lt: 40 } },
    { $set: { seq: 40 } },
    { upsert: true }
  ).catch(async () => {
    await Counter.updateOne({ _id: 'FARMER_ID', seq: { $lt: 40 } }, { $set: { seq: 40 } });
  });

  // 3. Build 125 New Trolley Entries (RCP-2026-0032 .. RCP-2026-0156) -> 156 Total!
  //    Target: ~104 Completed + ~21 Pending here => Total 125 Completed + 31 Pending!
  const trolleySpecs = [];
  let seqIdx = 32;

  const pushSpec = ({
    farmerIdx,
    season = activeSeasonDoc,
    rate = activeRateDoc.ratePerQuintal,
    dayOffset,
    hour,
    netQuintals,
    pending = false,
    payStatus = 'UNPAID',
  }) => {
    const emptyKg = 4200 + (seqIdx % 6) * 100;
    const loadedKg = emptyKg + Math.round(netQuintals * 100);
    const shiftIdx = seqIdx % 3;
    const recEmpIdx = shiftIdx;
    const compEmpIdx = seqIdx % 5 === 0 ? (shiftIdx + 1) % 3 : shiftIdx;
    trolleySpecs.push({
      idx: seqIdx,
      farmerDoc: phase03Farmers[farmerIdx],
      season,
      rate,
      dayOffset,
      hour,
      loadedKg,
      emptyKg: pending ? null : emptyKg,
      status: pending ? 'PENDING_WEIGHMENT' : 'COMPLETED',
      shiftIdx,
      recEmp: employees[recEmpIdx],
      compEmp: pending ? null : employees[compEmpIdx],
      payStatus,
    });
    seqIdx += 1;
  };

  // FMR-000001 (idx 0): 0 trolleys (new farmer scenario)
  // FMR-000002 (idx 1): 1 trolley (104.5 Qtl, partial)
  pushSpec({ farmerIdx: 1, dayOffset: 5, hour: 9, netQuintals: 104.5, payStatus: 'PARTIAL' });

  // FMR-000003 (idx 2): 10 trolleys (all completed, realistic 110-142 Qtl)
  for (let t = 0; t < 10; t += 1) {
    pushSpec({ farmerIdx: 2, dayOffset: 10 + t, hour: 8 + (t % 10), netQuintals: 112 + (t % 6) * 5.2, payStatus: 'PARTIAL' });
  }

  // FMR-000004 (idx 3): 16 trolleys (15+ trolley scenario)
  for (let t = 0; t < 16; t += 1) {
    pushSpec({ farmerIdx: 3, dayOffset: 2 + t, hour: 7 + (t % 12), netQuintals: 118 + (t % 7) * 4.5, payStatus: 'PARTIAL' });
  }

  // FMR-000005 (idx 4): 4 trolleys (Fully PAID)
  for (let t = 0; t < 4; t += 1) {
    pushSpec({ farmerIdx: 4, dayOffset: 8 + t, hour: 10, netQuintals: 125 + t * 3, payStatus: 'PAID' });
  }

  // FMR-000006 (idx 5): 4 trolleys (Partial Payment)
  for (let t = 0; t < 4; t += 1) {
    pushSpec({ farmerIdx: 5, dayOffset: 6 + t, hour: 11, netQuintals: 130 + t * 2.5, payStatus: 'PARTIAL' });
  }

  // FMR-000007 (idx 6): 3 trolleys (UNPAID)
  for (let t = 0; t < 3; t += 1) {
    pushSpec({ farmerIdx: 6, dayOffset: 3 + t, hour: 14, netQuintals: 120 + t * 4, payStatus: 'UNPAID' });
  }

  // FMR-000008 (idx 7): 2 trolleys (Advance Payment scenario - paid more than purchase!)
  for (let t = 0; t < 2; t += 1) {
    pushSpec({ farmerIdx: 7, dayOffset: 4 + t, hour: 12, netQuintals: 105 + t * 5, payStatus: 'PAID' });
  }

  // FMR-000009 (idx 8) & FMR-000010 (idx 9): Missing bank details with entries
  pushSpec({ farmerIdx: 8, dayOffset: 2, hour: 9, netQuintals: 115, payStatus: 'UNPAID' });
  pushSpec({ farmerIdx: 9, dayOffset: 1, hour: 15, netQuintals: 122, payStatus: 'UNPAID' });

  // FMR-000011 (idx 10): Pending weighments
  pushSpec({ farmerIdx: 10, dayOffset: 0, hour: 10, netQuintals: 132, pending: true });
  pushSpec({ farmerIdx: 10, dayOffset: 3, hour: 16, netQuintals: 124, payStatus: 'PAID' });

  // FMR-000012 (idx 11): Previous season SS-2025-26 records + current season
  pushSpec({ farmerIdx: 11, season: prevSeasonDoc, rate: prevRateDoc.ratePerQuintal, dayOffset: 220, hour: 11, netQuintals: 138, payStatus: 'PAID' });
  pushSpec({ farmerIdx: 11, season: prevSeasonDoc, rate: prevRateDoc.ratePerQuintal, dayOffset: 210, hour: 14, netQuintals: 141, payStatus: 'PAID' });
  pushSpec({ farmerIdx: 11, dayOffset: 2, hour: 10, netQuintals: 128, payStatus: 'UNPAID' });

  // FMR-000013 (idx 12): Inactive farmer with historical completed trolleys
  pushSpec({ farmerIdx: 12, dayOffset: 20, hour: 9, netQuintals: 116, payStatus: 'PAID' });
  pushSpec({ farmerIdx: 12, dayOffset: 18, hour: 15, netQuintals: 121, payStatus: 'UNPAID' });

  // Remaining farmers (idx 13..39): ~78 more entries (mixing completed + 20 pending)
  let pendingNeeded = 20;
  for (let fIdx = 13; fIdx < 40; fIdx += 1) {
    const countForFarmer = fIdx % 3 === 0 ? 4 : 2;
    for (let k = 0; k < countForFarmer; k += 1) {
      const makePending = pendingNeeded > 0 && k === countForFarmer - 1 && fIdx % 2 === 1;
      if (makePending) pendingNeeded -= 1;
      pushSpec({
        farmerIdx: fIdx,
        dayOffset: (fIdx + k) % 14,
        hour: 6 + ((fIdx * 3 + k * 5) % 17),
        netQuintals: Number((102 + ((fIdx * 7 + k * 11) % 45)).toFixed(1)),
        pending: makePending,
        payStatus: makePending ? 'UNPAID' : k === 0 ? 'PAID' : 'PARTIAL',
      });
    }
  }
  // Top up any remaining pending weighments to ensure >= 30 total pending
  while (pendingNeeded > 0) {
    pushSpec({
      farmerIdx: 15 + pendingNeeded,
      dayOffset: 0,
      hour: 13,
      netQuintals: 118,
      pending: true,
    });
    pendingNeeded -= 1;
  }

  for (const spec of trolleySpecs) {
    const receiptNumber = `RCP-2026-${String(spec.idx).padStart(4, '0')}`;
    const existing = await TrolleyEntry.findOne({ receiptNumber });
    if (!existing) {
      const shiftCodes = ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'];
      const loadedShiftCode = shiftCodes[spec.shiftIdx];
      const loadedShiftDoc = shiftDocsByCode[loadedShiftCode];
      const compShiftCode = spec.compEmp?.assignedShift || loadedShiftCode;
      const compShiftDoc = shiftDocsByCode[compShiftCode] || loadedShiftDoc;
      const loadedAt = hoursOffsetFromIstStart(startUtc, spec.dayOffset, spec.hour);
      const emptyAt = spec.status === 'COMPLETED' ? new Date(loadedAt.getTime() + 40 * 60 * 1000) : null;

      await TrolleyEntry.create({
        receiptNumber,
        season: spec.season._id,
        farmer: spec.farmerDoc._id,
        farmerIdCode: spec.farmerDoc.farmerId,
        farmerName: spec.farmerDoc.fullName,
        vehicleNumber: spec.farmerDoc.preferredTractorNumber || `MP-49-AA-${2000 + spec.idx}`,
        caneVariety: spec.farmerDoc.sugarcaneVariety || 'CO-86032',
        loadedWeightKg: spec.loadedKg,
        emptyWeightKg: spec.emptyKg,
        appliedRatePerQuintal: spec.rate,
        weighmentStatus: spec.status,
        shiftCode: loadedShiftCode,
        recordedBy: spec.recEmp._id,
        completedBy: spec.compEmp?._id || null,
        loadedAt,
        emptyAt,
        loadedWeightEnteredBy: spec.recEmp._id,
        loadedWeightEnteredAt: loadedAt,
        loadedWeightShiftId: loadedShiftDoc._id,
        loadedWeightShiftSnapshot: buildShiftSnapshot(loadedShiftDoc),
        emptyWeightEnteredBy: spec.compEmp?._id || null,
        emptyWeightEnteredAt: emptyAt,
        emptyWeightShiftId: spec.compEmp ? compShiftDoc._id : null,
        emptyWeightShiftSnapshot: spec.compEmp ? buildShiftSnapshot(compShiftDoc) : null,
        completedAt: emptyAt,
        paymentStatus: spec.payStatus,
        isDeleted: false,
        isSynthetic: true,
      });
      stats.trolleyEntries += 1;
    }
  }

  // 4. 54+ Additional Synthetic Payment Records (PAY-2026-0009 .. PAY-2026-0062) -> 62 Total!
  const paymentPlan = [];
  let payIdx = 9;

  const addPayment = (farmerDoc, amount, dayOffset, mode = 'NEFT', season = activeSeasonDoc, remarks = 'Synthetic cane settlement') => {
    paymentPlan.push({
      paymentNumber: `PAY-2026-${String(payIdx).padStart(4, '0')}`,
      farmerDoc,
      amount: Number(amount.toFixed(2)),
      dayOffset,
      mode,
      season,
      remarks,
    });
    payIdx += 1;
  };

  // Query exact totals for scenario farmers so financial math is 100% consistent
  const getCompletedPurchaseTotal = async (farmerObjId, seasonId = null) => {
    const match = { farmer: farmerObjId, isDeleted: false, weighmentStatus: 'COMPLETED' };
    if (seasonId) match.season = seasonId;
    const agg = await TrolleyEntry.aggregate([
      { $match: match },
      { $group: { _id: null, total: { $sum: '$purchaseAmount' } } },
    ]);
    return Number((agg[0]?.total || 0).toFixed(2));
  };

  // FMR-000002 (idx 1): partial payment
  const f2Total = await getCompletedPurchaseTotal(phase03Farmers[1]._id);
  addPayment(phase03Farmers[1], Math.round(f2Total * 0.5), 4, 'BANK_TRANSFER');

  // FMR-000003 (idx 2): 3 partial payouts
  const f3Total = await getCompletedPurchaseTotal(phase03Farmers[2]._id);
  addPayment(phase03Farmers[2], Math.round(f3Total * 0.25), 14, 'NEFT');
  addPayment(phase03Farmers[2], Math.round(f3Total * 0.25), 9, 'RTGS');
  addPayment(phase03Farmers[2], Math.round(f3Total * 0.2), 3, 'NEFT');

  // FMR-000004 (idx 3): 4 partial payouts
  const f4Total = await getCompletedPurchaseTotal(phase03Farmers[3]._id);
  addPayment(phase03Farmers[3], Math.round(f4Total * 0.2), 12, 'BANK_TRANSFER');
  addPayment(phase03Farmers[3], Math.round(f4Total * 0.2), 8, 'NEFT');
  addPayment(phase03Farmers[3], Math.round(f4Total * 0.2), 4, 'RTGS');
  addPayment(phase03Farmers[3], Math.round(f4Total * 0.15), 1, 'NEFT');

  // FMR-000005 (idx 4): 2 payouts totaling 100% (Fully Paid!)
  const f5Total = await getCompletedPurchaseTotal(phase03Farmers[4]._id);
  const f5Part1 = Math.round(f5Total * 0.6);
  addPayment(phase03Farmers[4], f5Part1, 6, 'NEFT');
  addPayment(phase03Farmers[4], Number((f5Total - f5Part1).toFixed(2)), 2, 'RTGS', activeSeasonDoc, 'Final settlement (Paid in full)');

  // FMR-000006 (idx 5): 50% partial payment
  const f6Total = await getCompletedPurchaseTotal(phase03Farmers[5]._id);
  addPayment(phase03Farmers[5], Math.round(f6Total * 0.5), 3, 'BANK_TRANSFER');

  // FMR-000007 (idx 6): 0 payments (Unpaid balance!)

  // FMR-000008 (idx 7): Advance payment (Paid = purchase + Rs 15,000 advance!)
  const f8Total = await getCompletedPurchaseTotal(phase03Farmers[7]._id);
  addPayment(phase03Farmers[7], f8Total, 3, 'NEFT', activeSeasonDoc, 'Cane procurement settlement');
  addPayment(phase03Farmers[7], 15000, 1, 'CHEQUE', activeSeasonDoc, 'Advance credit for next supply');

  // FMR-000011 (idx 10): Paid for completed trolley
  const f11Total = await getCompletedPurchaseTotal(phase03Farmers[10]._id);
  addPayment(phase03Farmers[10], f11Total, 2, 'NEFT');

  // FMR-000012 (idx 11): Paid for previous season
  const f12PrevTotal = await getCompletedPurchaseTotal(phase03Farmers[11]._id, prevSeasonDoc._id);
  addPayment(phase03Farmers[11], f12PrevTotal, 200, 'RTGS', prevSeasonDoc, 'Season 2025-26 full settlement');

  // FMR-000013 (idx 12 - Inactive): Partial payment
  const f13Total = await getCompletedPurchaseTotal(phase03Farmers[12]._id);
  addPayment(phase03Farmers[12], Math.round(f13Total * 0.45), 16, 'BANK_TRANSFER');

  // Farmers 13..39: 40+ more payments to reach >= 60 total payments
  const modes = ['NEFT', 'RTGS', 'BANK_TRANSFER', 'CHEQUE'];
  for (let fIdx = 13; fIdx < 40; fIdx += 1) {
    const fTotal = await getCompletedPurchaseTotal(phase03Farmers[fIdx]._id);
    if (fTotal <= 0) continue;
    addPayment(phase03Farmers[fIdx], Math.round(fTotal * 0.4), 5, modes[fIdx % modes.length]);
    if (fIdx % 2 === 0) {
      addPayment(phase03Farmers[fIdx], Math.round(fTotal * 0.35), 2, modes[(fIdx + 1) % modes.length]);
    }
  }

  for (const p of paymentPlan) {
    const existing = await Payment.findOne({ paymentNumber: p.paymentNumber });
    if (!existing) {
      await Payment.create({
        paymentNumber: p.paymentNumber,
        season: p.season._id,
        farmer: p.farmerDoc._id,
        farmerIdCode: p.farmerDoc.farmerId,
        farmerName: p.farmerDoc.fullName,
        amount: p.amount,
        paymentMode: p.mode,
        transactionReference: `TXN-SYN-${p.paymentNumber}`,
        paymentDate: hoursOffsetFromIstStart(startUtc, p.dayOffset, 13),
        status: 'COMPLETED',
        remarks: p.remarks,
        recordedBy: adminDoc._id,
        isSynthetic: true,
      });
      stats.payments += 1;
    }
  }

  // 5. 10 Farmer Profile Update Requests (APR-FMR-00001 .. APR-FMR-00010)
  for (let i = 1; i <= 10; i += 1) {
    const requestNumber = `APR-FMR-${String(i).padStart(5, '0')}`;
    const existing = await ApprovalRequest.findOne({ requestNumber });
    if (!existing) {
      const targetFarmer = phase03Farmers[i];
      const emp = employees[i % employees.length];
      const status = i <= 5 ? 'PENDING' : i <= 8 ? 'APPROVED' : 'REJECTED';
      await ApprovalRequest.create({
        requestNumber,
        requestType: 'FARMER_PROFILE_UPDATE',
        targetFarmer: targetFarmer._id,
        farmerIdCode: targetFarmer.farmerId,
        farmerRecordVersion: targetFarmer.version || 1,
        originalValues: {
          village: targetFarmer.village,
          estimatedSupplyQuintals: targetFarmer.estimatedSupplyQuintals,
        },
        proposedChanges: {
          estimatedSupplyQuintals: (targetFarmer.estimatedSupplyQuintals || 300) + 50,
          remarks: `Verified updated cane acreage survey #${i} (Synthetic Demo)`,
        },
        requestedBy: emp._id,
        requestedByShift: emp.assignedShift || 'SHIFT_A',
        reason: `Synthetic farmer profile correction request #${i}`,
        status,
        reviewedBy: status !== 'PENDING' ? adminDoc._id : null,
        reviewedAt: status !== 'PENDING' ? new Date(now.getTime() - i * 4 * 60 * 60 * 1000) : null,
        reviewNotes: status !== 'PENDING' ? 'Reviewed in synthetic dataset' : '',
        isSynthetic: true,
      });
      stats.farmerApprovals += 1;
    }
  }

  await Counter.updateOne(
    { _id: 'APPROVAL_REQUEST_ID', seq: { $lt: 10 } },
    { $set: { seq: 10 } },
    { upsert: true }
  ).catch(async () => {
    await Counter.updateOne({ _id: 'APPROVAL_REQUEST_ID', seq: { $lt: 10 } }, { $set: { seq: 10 } });
  });

  // 6. Farmer Activity Logs (idempotent via metadata.seedKey)
  for (let i = 1; i <= 12; i += 1) {
    const seedKey = `SYN-FARMER-LOG-${String(i).padStart(4, '0')}`;
    const existing = await ActivityLog.findOne({ 'metadata.seedKey': seedKey });
    if (!existing) {
      const targetFarmer = phase03Farmers[i];
      const actor = i % 2 === 0 ? adminDoc : employees[i % employees.length];
      await ActivityLog.create({
        actor: actor._id,
        actorUsername: actor.username,
        actorRole: actor.role,
        action: i === 12 ? 'FARMER_DEACTIVATED' : 'FARMER_REGISTERED',
        module: 'FARMERS',
        description: `${i === 12 ? 'Deactivated' : 'Registered'} farmer ${targetFarmer.fullName} (${targetFarmer.farmerId})`,
        metadata: {
          seedKey,
          targetFarmerId: targetFarmer._id,
          farmerId: targetFarmer.farmerId,
        },
        createdAt: new Date(now.getTime() - i * 5 * 60 * 60 * 1000),
        isSynthetic: true,
      });
      stats.farmerLogs += 1;
    }
  }

  return stats;
};
