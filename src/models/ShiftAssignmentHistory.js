import mongoose from 'mongoose';

const shiftAssignmentHistorySchema = new mongoose.Schema(
  {
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    employeeCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    previousShiftId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shift',
      default: null,
    },
    previousShiftCode: {
      type: String,
      enum: ['SHIFT_A', 'SHIFT_B', 'SHIFT_C', null],
      default: null,
    },
    newShiftId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shift',
      required: true,
    },
    newShiftCode: {
      type: String,
      enum: ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'],
      required: true,
    },
    effectiveFrom: {
      type: Date,
      required: true,
    },
    effectiveTo: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'SCHEDULED', 'SUPERSEDED', 'CANCELLED'],
      default: 'ACTIVE',
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      default: '',
    },
    isSynthetic: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

shiftAssignmentHistorySchema.index({ employeeId: 1, effectiveFrom: -1 });
shiftAssignmentHistorySchema.index({ status: 1, effectiveFrom: 1 });
shiftAssignmentHistorySchema.index({ newShiftCode: 1, status: 1 });

export const ShiftAssignmentHistory = mongoose.model(
  'ShiftAssignmentHistory',
  shiftAssignmentHistorySchema
);
