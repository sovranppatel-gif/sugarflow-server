import mongoose from 'mongoose';

const shiftScheduleItemSchema = new mongoose.Schema(
  {
    shiftId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shift', default: null },
    shiftCode: { type: String, enum: ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'], required: true },
    shiftName: { type: String, required: true, trim: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    isOvernight: { type: Boolean, default: false },
    description: { type: String, default: '' },
  },
  { _id: false }
);

const shiftConfigurationHistorySchema = new mongoose.Schema(
  {
    version: {
      type: Number,
      required: true,
    },
    schedules: {
      type: [shiftScheduleItemSchema],
      required: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      default: 'Shift timing configuration updated',
    },
    effectiveAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

shiftConfigurationHistorySchema.index({ version: -1 });

export const ShiftConfigurationHistory = mongoose.model(
  'ShiftConfigurationHistory',
  shiftConfigurationHistorySchema
);
