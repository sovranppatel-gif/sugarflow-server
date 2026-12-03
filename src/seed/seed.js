import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { connectDatabase } from '../config/db.js';
import { User } from '../models/User.js';
import { Shift } from '../models/Shift.js';
import { Season } from '../models/Season.js';
import { RateConfig } from '../models/RateConfig.js';
import { Farmer } from '../models/Farmer.js';
import { TrolleyEntry } from '../models/TrolleyEntry.js';
import { Payment } from '../models/Payment.js';
import { ApprovalRequest } from '../models/ApprovalRequest.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { ShiftAssignmentHistory } from '../models/ShiftAssignmentHistory.js';
import { ShiftConfigurationHistory } from '../models/ShiftConfigurationHistory.js';
import { Counter } from '../models/Counter.js';
import { DEFAULT_SHIFTS, getISTDayBoundsInUTC } from '../utils/shiftUtils.js';
import { seedPhase03Data } from './seedPhase03Helper.js';
import { seedPhase04Data } from './seedPhase04Helper.js';

const upsertByKey = async (Model, filter, docData) => {
  const existing = await Model.findOne(filter);
  if (existing) {
    return { doc: existing, created: false };
  }
  const createdDoc = await Model.create(docData);
  return { doc: createdDoc, created: true };
};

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

const runSeed = async () => {
  if (env.nodeEnv === 'production') {
    console.error('[Seed Aborted] Seed script is strictly blocked in production environments.');
    process.exit(1);
  }

  if (!env.mongodbUri) {
    console.error('[Seed Error] MONGODB_URI is required in environment variables.');
    process.exit(1);
  }

  if (!env.seedAdminPassword || !env.seedEmployeePassword) {
    console.error(
      '[Seed Error] SEED_ADMIN_PASSWORD and SEED_EMPLOYEE_PASSWORD must be configured in environment variables.'
    );
    process.exit(1);
  }

  const conn = await connectDatabase();
  const dbName = conn.name || '';
  if (/prod(uction)?/i.test(dbName)) {
    console.error(`[Seed Aborted] Database "${dbName}" looks like a production database.`);
    await mongoose.disconnect();
    process.exit(1);
  }
  console.log(`[Seed] Connected to MongoDB development/demo database: ${dbName}`);

  const stats = {
    users: 0,
    shifts: 0,
    shiftAssignments: 0,
    shiftConfigHistory: 0,
    seasons: 0,
    rates: 0,
    farmers: 0,
    trolleyEntries: 0,
    payments: 0,
    approvals: 0,
    logs: 0,
  };

  // 1. Shifts
  const shiftDocsByCode = {};
  for (const shiftDef of DEFAULT_SHIFTS) {
    const res = await upsertByKey(Shift, { shiftCode: shiftDef.shiftCode }, shiftDef);
    if (res.created) stats.shifts += 1;
    shiftDocsByCode[shiftDef.shiftCode] = res.doc;
  }

  // 2. Master Admin & 12 Synthetic Employees (10 ACTIVE, 2 INACTIVE across Shifts A, B, C)
  const adminPasswordHash = await bcrypt.hash(env.seedAdminPassword, 10);
  const employeePasswordHash = await bcrypt.hash(env.seedEmployeePassword, 10);

  const adminRes = await upsertByKey(
    User,
    { username: env.seedAdminUsername.toLowerCase() },
    {
      userId: 'USR-ADMIN-001',
      fullName: 'Vikramaditya Deshmukh',
      username: env.seedAdminUsername.toLowerCase(),
      email: 'admin@sugarflow-demo.local',
      mobile: '90000-00001',
      passwordHash: adminPasswordHash,
      role: 'MASTER_ADMIN',
      designation: 'Chief Cane Manager',
      assignedShift: null,
      status: 'ACTIVE',
      mustChangePassword: false,
      isSynthetic: true,
    }
  );
  if (adminRes.created) stats.users += 1;

  // Initial Shift Configuration History v1
  const existingConfigV1 = await ShiftConfigurationHistory.findOne({ version: 1 });
  if (!existingConfigV1) {
    await ShiftConfigurationHistory.create({
      version: 1,
      schedules: DEFAULT_SHIFTS.map((s) => ({
        shiftId: shiftDocsByCode[s.shiftCode]._id,
        shiftCode: s.shiftCode,
        shiftName: s.shiftName,
        startTime: s.startTime,
        endTime: s.endTime,
        isOvernight: s.isOvernight,
        description: s.description,
      })),
      changedBy: adminRes.doc._id,
      reason: 'Initial 24-hour 3-shift mill schedule (Synthetic Demo)',
      effectiveAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
    });
    stats.shiftConfigHistory += 1;
  }

  const now = new Date();
  const employeeSpecs = [
    // Phase 01 preserved employees (1..3)
    {
      userId: 'USR-EMP-001',
      employeeId: 'EMP-001',
      fullName: 'Amit Sharma',
      fathersName: 'Rajesh Sharma',
      username: 'emp001',
      email: 'emp001@sugarflow-demo.local',
      mobile: '90000-00011',
      villageCity: 'Kopargaon',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Weighment Operator',
      assignedShift: 'SHIFT_A',
      status: 'ACTIVE',
      joiningDaysAgo: 180,
    },
    {
      userId: 'USR-EMP-002',
      employeeId: 'EMP-002',
      fullName: 'Rahul Patel',
      fathersName: 'Kishore Patel',
      username: 'emp002',
      email: 'emp002@sugarflow-demo.local',
      mobile: '90000-00012',
      villageCity: 'Rahata',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Weighment Operator',
      assignedShift: 'SHIFT_B',
      status: 'ACTIVE',
      joiningDaysAgo: 150,
    },
    {
      userId: 'USR-EMP-003',
      employeeId: 'EMP-003',
      fullName: 'Deepak Verma',
      fathersName: 'Suresh Verma',
      username: 'emp003',
      email: 'emp003@sugarflow-demo.local',
      mobile: '90000-00013',
      villageCity: 'Shrirampur',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Entry Operator',
      assignedShift: 'SHIFT_C',
      status: 'ACTIVE',
      joiningDaysAgo: 120,
    },
    // Phase 02 additional synthetic employees (4..12)
    {
      userId: 'USR-EMP-0004',
      employeeId: 'EMP-0004',
      fullName: 'Sanjay Kulkarni',
      fathersName: 'Madhav Kulkarni',
      username: 'sanjay0004',
      email: 'emp004@sugarflow-demo.local',
      mobile: '90000-00014',
      villageCity: 'Pravaranagar',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Supervisor',
      assignedShift: 'SHIFT_A',
      status: 'ACTIVE',
      joiningDaysAgo: 210,
    },
    {
      userId: 'USR-EMP-0005',
      employeeId: 'EMP-0005',
      fullName: 'Manoj Deshmukh',
      fathersName: 'Prabhakar Deshmukh',
      username: 'manoj0005',
      email: 'emp005@sugarflow-demo.local',
      mobile: '90000-00015',
      villageCity: 'Loni',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Data Entry Operator',
      assignedShift: 'SHIFT_A',
      status: 'ACTIVE',
      joiningDaysAgo: 95,
    },
    {
      userId: 'USR-EMP-0006',
      employeeId: 'EMP-0006',
      fullName: 'Vikas Jadhav',
      fathersName: 'Baban Jadhav',
      username: 'vikas0006',
      email: 'emp006@sugarflow-demo.local',
      mobile: '90000-00016',
      villageCity: 'Nevasa',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Entry Operator',
      assignedShift: 'SHIFT_A',
      status: 'ACTIVE',
      joiningDaysAgo: 88,
    },
    {
      userId: 'USR-EMP-0007',
      employeeId: 'EMP-0007',
      fullName: 'Prashant Shinde',
      fathersName: 'Dinkar Shinde',
      username: 'prashant0007',
      email: 'emp007@sugarflow-demo.local',
      mobile: '90000-00017',
      villageCity: 'Sangamner',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Supervisor',
      assignedShift: 'SHIFT_B',
      status: 'ACTIVE',
      joiningDaysAgo: 190,
    },
    {
      userId: 'USR-EMP-0008',
      employeeId: 'EMP-0008',
      fullName: 'Nikhil Pawar',
      fathersName: 'Anil Pawar',
      username: 'nikhil0008',
      email: 'emp008@sugarflow-demo.local',
      mobile: '90000-00018',
      villageCity: 'Puntamba',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Data Entry Operator',
      assignedShift: 'SHIFT_B',
      status: 'ACTIVE',
      joiningDaysAgo: 70,
    },
    {
      userId: 'USR-EMP-0009',
      employeeId: 'EMP-0009',
      fullName: 'Kiran Bhosale',
      fathersName: 'Vasant Bhosale',
      username: 'kiran0009',
      email: 'emp009@sugarflow-demo.local',
      mobile: '90000-00019',
      villageCity: 'Belapur',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Weighment Operator',
      assignedShift: 'SHIFT_C',
      status: 'ACTIVE',
      joiningDaysAgo: 64,
    },
    {
      userId: 'USR-EMP-0010',
      employeeId: 'EMP-0010',
      fullName: 'Rohan More',
      fathersName: 'Subhash More',
      username: 'rohan0010',
      email: 'emp010@sugarflow-demo.local',
      mobile: '90000-00020',
      villageCity: 'Yeola',
      district: 'Nashik',
      state: 'Maharashtra',
      designation: 'Accountant',
      assignedShift: 'SHIFT_C',
      status: 'ACTIVE',
      joiningDaysAgo: 55,
    },
    // 2 Inactive synthetic employees
    {
      userId: 'USR-EMP-0011',
      employeeId: 'EMP-0011',
      fullName: 'Harish Chavan',
      fathersName: 'Ganpat Chavan',
      username: 'harish0011',
      email: 'emp011@sugarflow-demo.local',
      mobile: '90000-00021',
      villageCity: 'Rahuri',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Entry Operator',
      assignedShift: 'SHIFT_B',
      status: 'INACTIVE',
      statusReason: 'Seasonal contract concluded (Synthetic Demo)',
      joiningDaysAgo: 240,
    },
    {
      userId: 'USR-EMP-0012',
      employeeId: 'EMP-0012',
      fullName: 'Yogesh Gaikwad',
      fathersName: 'Tukaram Gaikwad',
      username: 'yogesh0012',
      email: 'emp012@sugarflow-demo.local',
      mobile: '90000-00022',
      villageCity: 'Kopargaon',
      district: 'Ahilyanagar',
      state: 'Maharashtra',
      designation: 'Weighment Operator',
      assignedShift: 'SHIFT_C',
      status: 'INACTIVE',
      statusReason: 'Transferred off weighbridge duty (Synthetic Demo)',
      joiningDaysAgo: 200,
    },
  ];

  const employees = [];
  for (const emp of employeeSpecs) {
    const joiningDate = new Date(now.getTime() - emp.joiningDaysAgo * 24 * 60 * 60 * 1000);
    const res = await upsertByKey(
      User,
      { username: emp.username },
      {
        userId: emp.userId,
        employeeId: emp.employeeId,
        fullName: emp.fullName,
        fathersName: emp.fathersName,
        username: emp.username,
        email: emp.email,
        mobile: emp.mobile,
        villageCity: emp.villageCity,
        district: emp.district,
        state: emp.state,
        address: `${emp.villageCity} Cane Weighbridge Zone (Synthetic Demo)`,
        passwordHash: employeePasswordHash,
        role: 'EMPLOYEE',
        designation: emp.designation,
        joiningDate,
        assignedShift: emp.assignedShift,
        status: emp.status,
        statusReason: emp.statusReason || '',
        deactivatedAt: emp.status === 'INACTIVE' ? new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000) : null,
        deactivatedBy: emp.status === 'INACTIVE' ? adminRes.doc._id : null,
        mustChangePassword: false,
        sessionVersion: 1,
        createdBy: adminRes.doc._id,
        remarks: 'Synthetic Phase 02 demo employee record',
        isSynthetic: true,
      }
    );
    if (res.created) stats.users += 1;
    employees.push(res.doc);
  }

  // Ensure Counter floor for EMPLOYEE_ID >= 12
  await Counter.updateOne(
    { _id: 'EMPLOYEE_ID', seq: { $lt: 12 } },
    { $set: { seq: 12 } },
    { upsert: true }
  ).catch(async () => {
    await Counter.updateOne({ _id: 'EMPLOYEE_ID', seq: { $lt: 12 } }, { $set: { seq: 12 } });
  });

  // 2b. 15 Synthetic Shift Assignment History records (12 current ACTIVE + 3 past SUPERSEDED)
  const historicalTransferSpecs = [
    { empIdx: 0, prevShift: 'SHIFT_B', newShift: 'SHIFT_A', daysAgoStart: 180, daysAgoEnd: 90, reason: 'Initial onboarding in Shift B (Synthetic)' },
    { empIdx: 1, prevShift: 'SHIFT_C', newShift: 'SHIFT_B', daysAgoStart: 150, daysAgoEnd: 75, reason: 'Night rotation completed (Synthetic)' },
    { empIdx: 2, prevShift: 'SHIFT_A', newShift: 'SHIFT_C', daysAgoStart: 120, daysAgoEnd: 60, reason: 'Assigned to cover Shift C weighbridge (Synthetic)' },
  ];

  for (const ht of historicalTransferSpecs) {
    const emp = employees[ht.empIdx];
    const startDate = new Date(now.getTime() - ht.daysAgoStart * 24 * 60 * 60 * 1000);
    const endDate = new Date(now.getTime() - ht.daysAgoEnd * 24 * 60 * 60 * 1000);
    const res = await upsertByKey(
      ShiftAssignmentHistory,
      {
        employeeId: emp._id,
        status: 'SUPERSEDED',
        reason: ht.reason,
      },
      {
        employeeId: emp._id,
        employeeCode: emp.employeeId,
        previousShiftId: null,
        previousShiftCode: null,
        newShiftId: shiftDocsByCode[ht.prevShift]._id,
        newShiftCode: ht.prevShift,
        effectiveFrom: startDate,
        effectiveTo: endDate,
        status: 'SUPERSEDED',
        assignedBy: adminRes.doc._id,
        reason: ht.reason,
        isSynthetic: true,
      }
    );
    if (res.created) stats.shiftAssignments += 1;
  }

  for (let i = 0; i < employees.length; i += 1) {
    const emp = employees[i];
    const targetShift = emp.assignedShift || 'SHIFT_A';
    const previousShift = i < 3 ? historicalTransferSpecs[i].prevShift : null;
    const effectiveFrom =
      i < 3
        ? new Date(now.getTime() - historicalTransferSpecs[i].daysAgoEnd * 24 * 60 * 60 * 1000)
        : emp.joiningDate || new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    const res = await upsertByKey(
      ShiftAssignmentHistory,
      {
        employeeId: emp._id,
        status: 'ACTIVE',
      },
      {
        employeeId: emp._id,
        employeeCode: emp.employeeId,
        previousShiftId: previousShift ? shiftDocsByCode[previousShift]._id : null,
        previousShiftCode: previousShift,
        newShiftId: shiftDocsByCode[targetShift]._id,
        newShiftCode: targetShift,
        effectiveFrom,
        effectiveTo: null,
        status: 'ACTIVE',
        assignedBy: adminRes.doc._id,
        reason: previousShift
          ? 'Rotated to primary shift (Synthetic Demo)'
          : 'Initial shift assignment (Synthetic Demo)',
        isSynthetic: true,
      }
    );
    if (res.created) stats.shiftAssignments += 1;
  }

  // 3. Active Crushing Season
  const seasonRes = await upsertByKey(
    Season,
    { seasonCode: 'SS-2026-27' },
    {
      seasonCode: 'SS-2026-27',
      seasonName: 'Crushing Season 2026-27 (Synthetic Demo)',
      startDate: new Date(now.getFullYear(), 9, 15),
      endDate: new Date(now.getFullYear() + 1, 3, 30),
      status: 'ACTIVE',
      targetQuintals: 250000,
      isSynthetic: true,
      createdBy: adminRes.doc._id,
    }
  );
  if (seasonRes.created) stats.seasons += 1;

  // 4. Sugarcane Rate Config
  const rateRes = await upsertByKey(
    RateConfig,
    { rateCode: 'RATE-2026-01' },
    {
      rateCode: 'RATE-2026-01',
      season: seasonRes.doc._id,
      ratePerQuintal: 345,
      currency: 'INR',
      effectiveFrom: new Date(now.getFullYear(), 9, 15),
      isActive: true,
      remarks: 'Synthetic FRP + Mill Cane Rate per Quintal for Season 2026-27',
      createdBy: adminRes.doc._id,
      isSynthetic: true,
    }
  );
  if (rateRes.created) stats.rates += 1;

  // 5. 10 Synthetic Farmer Records
  const syntheticFarmersData = [
    { farmerId: 'FRM-2026-0001', fullName: 'Rameshwar Kulkarni (Demo)', mobile: '90000-00101', village: 'Kopargaon East', address: 'Plot 12, Synthetic Cane Zone A', bankName: 'Demo Co-op Bank', bankAccountNumber: '0000111122223101', ifscCode: 'DEMO0001001' },
    { farmerId: 'FRM-2026-0002', fullName: 'Suresh Bhosale (Demo)', mobile: '90000-00102', village: 'Rahata Sector', address: 'Plot 19, Synthetic Cane Zone A', bankName: 'Demo State Bank', bankAccountNumber: '0000111122223102', ifscCode: 'DEMO0001002' },
    { farmerId: 'FRM-2026-0003', fullName: 'Mahesh Jadhav (Demo)', mobile: '90000-00103', village: 'Shrirampur West', address: 'Plot 04, Synthetic Cane Zone B', bankName: 'Demo Co-op Bank', bankAccountNumber: '0000111122223103', ifscCode: 'DEMO0001001' },
    { farmerId: 'FRM-2026-0004', fullName: 'Prakash Shinde (Demo)', mobile: '90000-00104', village: 'Nevasa North', address: 'Plot 27, Synthetic Cane Zone B', bankName: 'Demo Rural Bank', bankAccountNumber: '0000111122223104', ifscCode: 'DEMO0001003' },
    { farmerId: 'FRM-2026-0005', fullName: 'Ganesh Pawar (Demo)', mobile: '90000-00105', village: 'Sangamner South', address: 'Plot 08, Synthetic Cane Zone C', bankName: 'Demo State Bank', bankAccountNumber: '0000111122223105', ifscCode: 'DEMO0001002' },
    { farmerId: 'FRM-2026-0006', fullName: 'Dattatray More (Demo)', mobile: '90000-00106', village: 'Pravaranagar', address: 'Plot 33, Synthetic Cane Zone C', bankName: 'Demo Co-op Bank', bankAccountNumber: '0000111122223106', ifscCode: 'DEMO0001001' },
    { farmerId: 'FRM-2026-0007', fullName: 'Nitin Chavan (Demo)', mobile: '90000-00107', village: 'Loni Khurd', address: 'Plot 15, Synthetic Cane Zone D', bankName: 'Demo Rural Bank', bankAccountNumber: '0000111122223107', ifscCode: 'DEMO0001003' },
    { farmerId: 'FRM-2026-0008', fullName: 'Ashok Gaikwad (Demo)', mobile: '90000-00108', village: 'Belapur Cane Belt', address: 'Plot 41, Synthetic Cane Zone D', bankName: 'Demo State Bank', bankAccountNumber: '0000111122223108', ifscCode: 'DEMO0001002' },
    { farmerId: 'FRM-2026-0009', fullName: 'Vijay Deshpande (Demo)', mobile: '90000-00109', village: 'Puntamba Block', address: 'Plot 06, Synthetic Cane Zone E', bankName: 'Demo Co-op Bank', bankAccountNumber: '0000111122223109', ifscCode: 'DEMO0001001' },
    { farmerId: 'FRM-2026-0010', fullName: 'Santosh Kale (Demo)', mobile: '90000-00110', village: 'Yeola Border', address: 'Plot 22, Synthetic Cane Zone E', bankName: 'Demo Rural Bank', bankAccountNumber: '0000111122223110', ifscCode: 'DEMO0001003' },
  ];

  const farmers = [];
  for (let i = 0; i < syntheticFarmersData.length; i += 1) {
    const f = syntheticFarmersData[i];
    const res = await upsertByKey(
      Farmer,
      { farmerId: f.farmerId },
      {
        ...f,
        status: 'ACTIVE',
        registeredBy: employees[i % 3]._id,
        isSynthetic: true,
      }
    );
    if (res.created) stats.farmers += 1;
    farmers.push(res.doc);
  }

  // 6. 30 Synthetic Trolley Entry Records (20 COMPLETED including cross-shift + 10 PENDING_WEIGHMENT)
  const { startUtc } = getISTDayBoundsInUTC(now);
  const shiftCodes = ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'];

  const entrySpecs = [
    // Phase 01 entries (1..20): 16 completed, 4 pending
    { idx: 1, dayOffset: 0, hour: 7, farmerIdx: 0, recEmpIdx: 0, compEmpIdx: 0, shiftIdx: 0, compShiftIdx: 0, loadedKg: 14800, emptyKg: 4200, status: 'COMPLETED', payStatus: 'PAID' },
    { idx: 2, dayOffset: 0, hour: 9, farmerIdx: 1, recEmpIdx: 0, compEmpIdx: 0, shiftIdx: 0, compShiftIdx: 0, loadedKg: 15600, emptyKg: 4400, status: 'COMPLETED', payStatus: 'PARTIAL' },
    { idx: 3, dayOffset: 0, hour: 11, farmerIdx: 2, recEmpIdx: 0, compEmpIdx: null, shiftIdx: 0, compShiftIdx: null, loadedKg: 13900, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' },
    { idx: 4, dayOffset: 0, hour: 13.75, farmerIdx: 3, recEmpIdx: 0, compEmpIdx: 1, shiftIdx: 0, compShiftIdx: 1, loadedKg: 16200, emptyKg: 4500, status: 'COMPLETED', payStatus: 'UNPAID' }, // Cross-shift A -> B!
    { idx: 5, dayOffset: 0, hour: 17, farmerIdx: 4, recEmpIdx: 1, compEmpIdx: null, shiftIdx: 1, compShiftIdx: null, loadedKg: 15100, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' },
    { idx: 6, dayOffset: 1, hour: 8, farmerIdx: 5, recEmpIdx: 3, compEmpIdx: 3, shiftIdx: 0, compShiftIdx: 0, loadedKg: 17200, emptyKg: 4600, status: 'COMPLETED', payStatus: 'PAID' },
    { idx: 7, dayOffset: 1, hour: 16, farmerIdx: 6, recEmpIdx: 6, compEmpIdx: 6, shiftIdx: 1, compShiftIdx: 1, loadedKg: 15900, emptyKg: 4300, status: 'COMPLETED', payStatus: 'PAID' },
    { idx: 8, dayOffset: 1, hour: 23, farmerIdx: 7, recEmpIdx: 2, compEmpIdx: null, shiftIdx: 2, compShiftIdx: null, loadedKg: 16400, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' },
    { idx: 9, dayOffset: 2, hour: 7, farmerIdx: 8, recEmpIdx: 4, compEmpIdx: 4, shiftIdx: 0, compShiftIdx: 0, loadedKg: 14900, emptyKg: 4100, status: 'COMPLETED', payStatus: 'PAID' },
    { idx: 10, dayOffset: 2, hour: 14, farmerIdx: 9, recEmpIdx: 7, compEmpIdx: 7, shiftIdx: 1, compShiftIdx: 1, loadedKg: 18100, emptyKg: 4700, status: 'COMPLETED', payStatus: 'PARTIAL' },
    { idx: 11, dayOffset: 2, hour: 22, farmerIdx: 0, recEmpIdx: 8, compEmpIdx: 8, shiftIdx: 2, compShiftIdx: 2, loadedKg: 15300, emptyKg: 4250, status: 'COMPLETED', payStatus: 'PAID' },
    { idx: 12, dayOffset: 3, hour: 10, farmerIdx: 1, recEmpIdx: 5, compEmpIdx: 5, shiftIdx: 0, compShiftIdx: 0, loadedKg: 16800, emptyKg: 4550, status: 'COMPLETED', payStatus: 'PARTIAL' },
    { idx: 13, dayOffset: 3, hour: 19, farmerIdx: 2, recEmpIdx: 1, compEmpIdx: 1, shiftIdx: 1, compShiftIdx: 1, loadedKg: 14600, emptyKg: 4150, status: 'COMPLETED', payStatus: 'UNPAID' },
    { idx: 14, dayOffset: 4, hour: 8, farmerIdx: 3, recEmpIdx: 0, compEmpIdx: 0, shiftIdx: 0, compShiftIdx: 0, loadedKg: 17500, emptyKg: 4650, status: 'COMPLETED', payStatus: 'PAID' },
    { idx: 15, dayOffset: 4, hour: 16, farmerIdx: 4, recEmpIdx: 10, compEmpIdx: 10, shiftIdx: 1, compShiftIdx: 1, loadedKg: 15200, emptyKg: 4300, status: 'COMPLETED', payStatus: 'UNPAID' }, // Inactive EMP-0011 history preserved!
    { idx: 16, dayOffset: 4, hour: 23, farmerIdx: 5, recEmpIdx: 11, compEmpIdx: null, shiftIdx: 2, compShiftIdx: null, loadedKg: 14400, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' }, // Inactive EMP-0012 history preserved!
    { idx: 17, dayOffset: 5, hour: 9, farmerIdx: 6, recEmpIdx: 3, compEmpIdx: 3, shiftIdx: 0, compShiftIdx: 0, loadedKg: 16100, emptyKg: 4400, status: 'COMPLETED', payStatus: 'PAID' },
    { idx: 18, dayOffset: 5, hour: 22, farmerIdx: 7, recEmpIdx: 2, compEmpIdx: 0, shiftIdx: 2, compShiftIdx: 0, loadedKg: 15800, emptyKg: 4350, status: 'COMPLETED', payStatus: 'PARTIAL' }, // Cross-shift C -> A!
    { idx: 19, dayOffset: 6, hour: 11, farmerIdx: 8, recEmpIdx: 0, compEmpIdx: 0, shiftIdx: 0, compShiftIdx: 0, loadedKg: 16900, emptyKg: 4500, status: 'COMPLETED', payStatus: 'PAID' },
    { idx: 20, dayOffset: 6, hour: 18, farmerIdx: 9, recEmpIdx: 1, compEmpIdx: 1, shiftIdx: 1, compShiftIdx: 1, loadedKg: 15500, emptyKg: 4250, status: 'COMPLETED', payStatus: 'PARTIAL' },

    // Phase 02 additional entries (21..30): 4 completed (cross-shift) + 6 pending (handover)
    { idx: 21, dayOffset: 0, hour: 13.8, farmerIdx: 0, recEmpIdx: 0, compEmpIdx: 1, shiftIdx: 0, compShiftIdx: 1, loadedKg: 16500, emptyKg: 4450, status: 'COMPLETED', payStatus: 'UNPAID' }, // Cross-shift A -> B
    { idx: 22, dayOffset: 0, hour: 21.75, farmerIdx: 2, recEmpIdx: 1, compEmpIdx: 2, shiftIdx: 1, compShiftIdx: 2, loadedKg: 17100, emptyKg: 4550, status: 'COMPLETED', payStatus: 'UNPAID' }, // Cross-shift B -> C
    { idx: 23, dayOffset: 1, hour: 5.75, farmerIdx: 4, recEmpIdx: 2, compEmpIdx: 0, shiftIdx: 2, compShiftIdx: 0, loadedKg: 15400, emptyKg: 4200, status: 'COMPLETED', payStatus: 'UNPAID' }, // Cross-shift C -> A
    { idx: 24, dayOffset: 1, hour: 13.7, farmerIdx: 6, recEmpIdx: 4, compEmpIdx: 6, shiftIdx: 0, compShiftIdx: 1, loadedKg: 16700, emptyKg: 4500, status: 'COMPLETED', payStatus: 'UNPAID' }, // Cross-shift A -> B
    { idx: 25, dayOffset: 0, hour: 13.85, farmerIdx: 1, recEmpIdx: 0, compEmpIdx: null, shiftIdx: 0, compShiftIdx: null, loadedKg: 15900, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' },
    { idx: 26, dayOffset: 0, hour: 21.8, farmerIdx: 3, recEmpIdx: 1, compEmpIdx: null, shiftIdx: 1, compShiftIdx: null, loadedKg: 16300, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' },
    { idx: 27, dayOffset: 0, hour: 22.5, farmerIdx: 5, recEmpIdx: 2, compEmpIdx: null, shiftIdx: 2, compShiftIdx: null, loadedKg: 14750, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' },
    { idx: 28, dayOffset: 1, hour: 13.9, farmerIdx: 7, recEmpIdx: 5, compEmpIdx: null, shiftIdx: 0, compShiftIdx: null, loadedKg: 17050, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' },
    { idx: 29, dayOffset: 1, hour: 21.9, farmerIdx: 8, recEmpIdx: 7, compEmpIdx: null, shiftIdx: 1, compShiftIdx: null, loadedKg: 15850, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' },
    { idx: 30, dayOffset: 2, hour: 5.8, farmerIdx: 9, recEmpIdx: 8, compEmpIdx: null, shiftIdx: 2, compShiftIdx: null, loadedKg: 16050, emptyKg: null, status: 'PENDING_WEIGHMENT', payStatus: 'UNPAID' },
    { idx: 31, dayOffset: 6, hour: 15.5, farmerIdx: 4, recEmpIdx: 10, compEmpIdx: 10, shiftIdx: 1, compShiftIdx: 1, loadedKg: 15400, emptyKg: 4300, status: 'COMPLETED', payStatus: 'UNPAID' }, // Inactive EMP-0011 preserved historical entry
  ];

  const trolleyEntries = [];
  for (const spec of entrySpecs) {
    const receiptNumber = `RCP-2026-${String(spec.idx).padStart(4, '0')}`;
    const farmer = farmers[spec.farmerIdx];
    const recEmp = employees[spec.recEmpIdx];
    const compEmp = spec.compEmpIdx !== null ? employees[spec.compEmpIdx] : null;
    const loadedShiftCode = shiftCodes[spec.shiftIdx];
    const compShiftCode = spec.compShiftIdx !== null ? shiftCodes[spec.compShiftIdx] : null;
    const loadedShiftDoc = shiftDocsByCode[loadedShiftCode];
    const compShiftDoc = compShiftCode ? shiftDocsByCode[compShiftCode] : null;

    const loadedAt = hoursOffsetFromIstStart(startUtc, spec.dayOffset, spec.hour);
    const emptyAt = spec.status === 'COMPLETED' ? new Date(loadedAt.getTime() + 45 * 60 * 1000) : null;

    const existing = await TrolleyEntry.findOne({ receiptNumber });
    if (existing) {
      // Backfill Phase 02 handover snapshot fields cleanly without altering Phase 01 calculations
      let needsSave = false;
      if (!existing.loadedWeightShiftSnapshot && loadedShiftDoc) {
        existing.loadedWeightEnteredBy = existing.recordedBy;
        existing.loadedWeightEnteredAt = existing.loadedAt;
        existing.loadedWeightShiftId = loadedShiftDoc._id;
        existing.loadedWeightShiftSnapshot = buildShiftSnapshot(loadedShiftDoc);
        needsSave = true;
      }
      if (existing.weighmentStatus === 'COMPLETED' && !existing.emptyWeightShiftSnapshot && compShiftDoc) {
        existing.emptyWeightEnteredBy = existing.completedBy;
        existing.emptyWeightEnteredAt = existing.emptyAt;
        existing.emptyWeightShiftId = compShiftDoc._id;
        existing.emptyWeightShiftSnapshot = buildShiftSnapshot(compShiftDoc);
        existing.completedAt = existing.emptyAt;
        needsSave = true;
      }
      if (needsSave) await existing.save();
      trolleyEntries.push(existing);
    } else {
      const created = await TrolleyEntry.create({
        receiptNumber,
        season: seasonRes.doc._id,
        farmer: farmer._id,
        farmerIdCode: farmer.farmerId,
        farmerName: farmer.fullName,
        vehicleNumber: `MH-17-TR-${1000 + spec.idx}`,
        caneVariety: spec.idx % 2 === 0 ? 'CO-86032' : 'CO-M-0265',
        loadedWeightKg: spec.loadedKg,
        emptyWeightKg: spec.emptyKg,
        appliedRatePerQuintal: rateRes.doc.ratePerQuintal,
        weighmentStatus: spec.status,
        shiftCode: loadedShiftCode,
        recordedBy: recEmp._id,
        completedBy: compEmp?._id || null,
        loadedAt,
        emptyAt,
        loadedWeightEnteredBy: recEmp._id,
        loadedWeightEnteredAt: loadedAt,
        loadedWeightShiftId: loadedShiftDoc._id,
        loadedWeightShiftSnapshot: buildShiftSnapshot(loadedShiftDoc),
        emptyWeightEnteredBy: compEmp?._id || null,
        emptyWeightEnteredAt: emptyAt,
        emptyWeightShiftId: compShiftDoc?._id || null,
        emptyWeightShiftSnapshot: compShiftDoc ? buildShiftSnapshot(compShiftDoc) : null,
        completedAt: emptyAt,
        paymentStatus: spec.payStatus,
        isDeleted: false,
        isSynthetic: true,
      });
      stats.trolleyEntries += 1;
      trolleyEntries.push(created);
    }
  }

  // 7. 8 Synthetic Payment Records
  const paymentSpecs = [
    { idx: 1, farmerIdx: 0, amount: 36570, mode: 'NEFT', dayOffset: 0 },
    { idx: 2, farmerIdx: 1, amount: 25000, mode: 'BANK_TRANSFER', dayOffset: 0 },
    { idx: 3, farmerIdx: 5, amount: 43470, mode: 'RTGS', dayOffset: 1 },
    { idx: 4, farmerIdx: 6, amount: 40020, mode: 'NEFT', dayOffset: 1 },
    { idx: 5, farmerIdx: 8, amount: 37260, mode: 'BANK_TRANSFER', dayOffset: 2 },
    { idx: 6, farmerIdx: 9, amount: 30000, mode: 'CHEQUE', dayOffset: 2 },
    { idx: 7, farmerIdx: 3, amount: 44332.5, mode: 'NEFT', dayOffset: 4 },
    { idx: 8, farmerIdx: 7, amount: 22000, mode: 'BANK_TRANSFER', dayOffset: 5 },
  ];

  for (const p of paymentSpecs) {
    const paymentNumber = `PAY-2026-${String(p.idx).padStart(4, '0')}`;
    const farmer = farmers[p.farmerIdx];
    const res = await upsertByKey(
      Payment,
      { paymentNumber },
      {
        paymentNumber,
        season: seasonRes.doc._id,
        farmer: farmer._id,
        farmerIdCode: farmer.farmerId,
        farmerName: farmer.fullName,
        amount: p.amount,
        paymentMode: p.mode,
        transactionReference: `TXN-SYN-2026-${String(p.idx).padStart(4, '0')}`,
        paymentDate: hoursOffsetFromIstStart(startUtc, p.dayOffset, 13),
        status: 'COMPLETED',
        remarks: 'Synthetic demo disbursement for Season 2026-27',
        recordedBy: adminRes.doc._id,
        isSynthetic: true,
      }
    );
    if (res.created) stats.payments += 1;
  }

  // 8. 10 Synthetic Approval Request Records (mixed statuses)
  const approvalSpecs = [
    { idx: 1, type: 'EDIT_RECEIPT', entryIdx: 1, empIdx: 0, shift: 'SHIFT_A', reason: 'Synthetic correction: vehicle plate digit mistyped as TR-1002 instead of TR-1020', proposedChanges: { vehicleNumber: 'MH-17-TR-1020' }, status: 'PENDING' },
    { idx: 2, type: 'DELETE_RECEIPT', entryIdx: 4, empIdx: 1, shift: 'SHIFT_B', reason: 'Synthetic cancellation: duplicate trolley gate pass issued during shift handover', proposedChanges: { isDeleted: true }, status: 'PENDING' },
    { idx: 3, type: 'EDIT_RECEIPT', entryIdx: 10, empIdx: 2, shift: 'SHIFT_C', reason: 'Synthetic correction: cane variety recorded as CO-M-0265 instead of CO-86032', proposedChanges: { caneVariety: 'CO-86032' }, status: 'PENDING' },
    { idx: 4, type: 'EDIT_RECEIPT', entryIdx: 5, empIdx: 0, shift: 'SHIFT_A', reason: 'Synthetic correction: empty weight re-verified on weighbridge slip', proposedChanges: { emptyWeightKg: 4600 }, status: 'APPROVED' },
    { idx: 5, type: 'DELETE_RECEIPT', entryIdx: 12, empIdx: 1, shift: 'SHIFT_B', reason: 'Synthetic deletion: test entry check (rejected by Master Admin)', proposedChanges: { isDeleted: true }, status: 'REJECTED' },
    { idx: 6, type: 'EDIT_RECEIPT', entryIdx: 8, empIdx: 4, shift: 'SHIFT_A', reason: 'Synthetic correction: update cane variety tag from field slip', proposedChanges: { caneVariety: 'CO-86032' }, status: 'APPROVED' },
    { idx: 7, type: 'EDIT_RECEIPT', entryIdx: 9, empIdx: 7, shift: 'SHIFT_B', reason: 'Synthetic correction: tractor trailer registration prefix fix', proposedChanges: { vehicleNumber: 'MH-17-TR-1010' }, status: 'PENDING' },
    { idx: 8, type: 'DELETE_RECEIPT', entryIdx: 14, empIdx: 10, shift: 'SHIFT_B', reason: 'Synthetic cancellation: wrong farmer account tagged on weighbridge', proposedChanges: { isDeleted: true }, status: 'REJECTED' },
    { idx: 9, type: 'EDIT_RECEIPT', entryIdx: 21, empIdx: 2, shift: 'SHIFT_C', reason: 'Synthetic correction: tare weight recheck during night shift handover', proposedChanges: { emptyWeightKg: 4520 }, status: 'APPROVED' },
    { idx: 10, type: 'DELETE_RECEIPT', entryIdx: 24, empIdx: 0, shift: 'SHIFT_A', reason: 'Synthetic cancellation: farmer cancelled unloading due to mechanical delay', proposedChanges: { isDeleted: true }, status: 'PENDING' },
  ];

  for (const apr of approvalSpecs) {
    const requestNumber = `APR-2026-${String(apr.idx).padStart(4, '0')}`;
    const entry = trolleyEntries[apr.entryIdx];
    const emp = employees[apr.empIdx];
    const res = await upsertByKey(
      ApprovalRequest,
      { requestNumber },
      {
        requestNumber,
        requestType: apr.type,
        trolleyEntry: entry._id,
        receiptNumber: entry.receiptNumber,
        requestedBy: emp._id,
        requestedByShift: apr.shift,
        reason: apr.reason,
        proposedChanges: apr.proposedChanges,
        status: apr.status,
        reviewedBy: apr.status !== 'PENDING' ? adminRes.doc._id : null,
        reviewedAt: apr.status !== 'PENDING' ? hoursOffsetFromIstStart(startUtc, 1, 14) : null,
        reviewNotes: apr.status !== 'PENDING' ? 'Reviewed in synthetic demo dataset' : '',
        isSynthetic: true,
      }
    );
    if (res.created) stats.approvals += 1;
  }

  // 9. At least 30 Synthetic Employee Activity Logs (deterministic metadata.seedKey for idempotency)
  const logActions = [
    { action: 'TROLLEY_ENTRY_CREATED', module: 'WEIGHMENT', desc: 'Recorded loaded trolley weight' },
    { action: 'WEIGHMENT_COMPLETED', module: 'WEIGHMENT', desc: 'Completed empty tare weighment' },
    { action: 'APPROVAL_REQUEST_SUBMITTED', module: 'APPROVALS', desc: 'Submitted receipt modification request' },
    { action: 'LOGIN_SUCCESS', module: 'AUTH', desc: 'Authenticated on weighbridge terminal' },
    { action: 'SHIFT_HANDOVER_CHECK', module: 'SHIFTS', desc: 'Reviewed pending shift handover queue' },
  ];

  for (let i = 1; i <= 32; i += 1) {
    const seedKey = `SYN-LOG-${String(i).padStart(4, '0')}`;
    const emp = employees[(i - 1) % employees.length];
    const template = logActions[(i - 1) % logActions.length];
    const res = await upsertByKey(
      ActivityLog,
      { 'metadata.seedKey': seedKey },
      {
        actor: emp._id,
        actorUsername: emp.username,
        actorRole: emp.role,
        action: template.action,
        module: template.module,
        description: `${template.desc} (${emp.employeeId} · Synthetic Demo #${i})`,
        metadata: { seedKey, employeeId: emp.employeeId },
        createdAt: new Date(now.getTime() - i * 3 * 60 * 60 * 1000),
        isSynthetic: true,
      }
    );
    if (res.created) stats.logs += 1;
  }

  const phase03Stats = await seedPhase03Data({
    adminDoc: adminRes.doc,
    employees,
    shiftDocsByCode,
    activeSeasonDoc: seasonRes.doc,
    activeRateDoc: rateRes.doc,
  });

  const phase04Stats = await seedPhase04Data({
    adminDoc: adminRes.doc,
    employees,
    shiftDocsByCode,
    activeSeasonDoc: seasonRes.doc,
    activeRateDoc: rateRes.doc,
  });

  console.log(
    '[Seed] Completed idempotent seed:',
    JSON.stringify({ phase01And02: stats, phase03: phase03Stats, phase04: phase04Stats })
  );
  await mongoose.disconnect();
};

runSeed().catch(async (err) => {
  console.error('[Seed Failed]', err);
  await mongoose.disconnect();
  process.exit(1);
});
