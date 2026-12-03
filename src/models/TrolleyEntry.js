import mongoose from 'mongoose';
import {
  calculateWeighmentTotals,
  normalizeVehicleDisplay,
  normalizeVehicleKey,
} from '../utils/weighmentUtils.js';

const shiftSnapshotSchema = new mongoose.Schema(
  {
    shiftCode: { type: String, trim: true },
    shiftName: { type: String, trim: true },
    startTime: { type: String, trim: true },
    endTime: { type: String, trim: true },
  },
  { _id: false }
);

const operatorSnapshotSchema = new mongoose.Schema(
  {
    userId: { type: String, trim: true },
    employeeId: { type: String, trim: true },
    fullName: { type: String, trim: true },
    role: { type: String, trim: true },
    assignedShift: { type: String, trim: true, default: null },
  },
  { _id: false }
);

const trolleyEntrySchema = new mongoose.Schema(
  {
    receiptNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    season: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Season',
      required: true,
    },
    farmer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Farmer',
      required: true,
    },
    farmerIdCode: {
      type: String,
      required: true,
      trim: true,
    },
    farmerName: {
      type: String,
      required: true,
      trim: true,
    },
    vehicleNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    vehicleNumberNormalized: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    trolleyNumber: {
      type: String,
      trim: true,
      default: '',
    },
    driverName: {
      type: String,
      trim: true,
      default: '',
    },
    caneVariety: {
      type: String,
      default: 'CO-86032',
    },
    remarks: {
      type: String,
      trim: true,
      default: '',
    },
    completionRemarks: {
      type: String,
      trim: true,
      default: '',
    },
    weightEntryMode: {
      type: String,
      enum: ['MANUAL'],
      default: 'MANUAL',
    },
    loadedWeightKg: {
      type: Number,
      required: true,
      min: 0,
    },
    emptyWeightKg: {
      type: Number,
      default: null,
      min: 0,
    },
    netWeightKg: {
      type: Number,
      default: 0,
      min: 0,
    },
    netWeightQuintals: {
      type: Number,
      default: 0,
      min: 0,
    },
    rateConfig: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RateConfig',
      default: null,
    },
    appliedRatePerQuintal: {
      type: Number,
      required: true,
      min: 0,
    },
    rateEffectiveDate: {
      type: Date,
      default: null,
    },
    purchaseAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    weighmentStatus: {
      type: String,
      enum: ['PENDING_WEIGHMENT', 'COMPLETED', 'CANCELLED'],
      default: 'PENDING_WEIGHMENT',
    },
    shiftCode: {
      type: String,
      enum: ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'],
      required: true,
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    completedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    loadedAt: {
      type: Date,
      required: true,
    },
    emptyAt: {
      type: Date,
      default: null,
    },
    // Phase 02 & 04 Shift Handover & Snapshot Tracking
    loadedWeightEnteredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    loadedWeightEnteredBySnapshot: {
      type: operatorSnapshotSchema,
      default: null,
    },
    loadedWeightEnteredAt: {
      type: Date,
      default: null,
    },
    loadedWeightShiftId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shift',
      default: null,
    },
    loadedWeightShiftSnapshot: {
      type: shiftSnapshotSchema,
      default: null,
    },
    emptyWeightEnteredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    emptyWeightEnteredBySnapshot: {
      type: operatorSnapshotSchema,
      default: null,
    },
    emptyWeightEnteredAt: {
      type: Date,
      default: null,
    },
    emptyWeightShiftId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shift',
      default: null,
    },
    emptyWeightShiftSnapshot: {
      type: shiftSnapshotSchema,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    inactiveFarmerOverride: {
      type: Boolean,
      default: false,
    },
    recordVersion: {
      type: Number,
      default: 1,
    },
    idempotencyKey: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    paymentStatus: {
      type: String,
      enum: ['UNPAID', 'PARTIAL', 'PAID'],
      default: 'UNPAID',
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    isSynthetic: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

trolleyEntrySchema.pre('validate', function syncAndCalculate(next) {
  if (this.vehicleNumber) {
    this.vehicleNumber = normalizeVehicleDisplay(this.vehicleNumber);
    this.vehicleNumberNormalized = normalizeVehicleKey(this.vehicleNumber);
  }
  if (!this.loadedWeightEnteredBy && this.recordedBy) {
    this.loadedWeightEnteredBy = this.recordedBy;
  }
  if (!this.loadedWeightEnteredAt && this.loadedAt) {
    this.loadedWeightEnteredAt = this.loadedAt;
  }
  if (!this.emptyWeightEnteredBy && this.completedBy) {
    this.emptyWeightEnteredBy = this.completedBy;
  }
  if (!this.emptyWeightEnteredAt && this.emptyAt) {
    this.emptyWeightEnteredAt = this.emptyAt;
  }
  if (!this.completedAt && this.emptyAt && this.weighmentStatus === 'COMPLETED') {
    this.completedAt = this.emptyAt;
  }

  if (
    this.weighmentStatus === 'COMPLETED' &&
    this.emptyWeightKg !== null &&
    this.emptyWeightKg !== undefined
  ) {
    const totals = calculateWeighmentTotals({
      loadedWeightKg: this.loadedWeightKg,
      emptyWeightKg: this.emptyWeightKg,
      appliedRatePerQuintal: this.appliedRatePerQuintal,
    });
    this.netWeightKg = totals.netWeightKg;
    this.netWeightQuintals = totals.netWeightQuintals;
    this.purchaseAmount = totals.purchaseAmount;
  } else {
    this.netWeightKg = 0;
    this.netWeightQuintals = 0;
    this.purchaseAmount = 0;
  }
  next();
});

trolleyEntrySchema.index({ recordedBy: 1, loadedAt: -1 });
trolleyEntrySchema.index({ completedBy: 1, emptyAt: -1 });
trolleyEntrySchema.index({ loadedWeightEnteredBy: 1, loadedAt: -1 });
trolleyEntrySchema.index({ emptyWeightEnteredBy: 1, completedAt: -1 });
trolleyEntrySchema.index({ weighmentStatus: 1, isDeleted: 1, loadedAt: -1 });
trolleyEntrySchema.index({ weighmentStatus: 1, isDeleted: 1, completedAt: -1 });
trolleyEntrySchema.index({ shiftCode: 1, loadedAt: -1 });
trolleyEntrySchema.index({ farmer: 1, season: 1, loadedAt: -1 });
trolleyEntrySchema.index({ vehicleNumber: 1 });
trolleyEntrySchema.index({ vehicleNumberNormalized: 1, weighmentStatus: 1, isDeleted: 1 });

export const TrolleyEntry = mongoose.model('TrolleyEntry', trolleyEntrySchema);
