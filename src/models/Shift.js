import mongoose from 'mongoose';

const shiftSchema = new mongoose.Schema(
  {
    shiftCode: {
      type: String,
      enum: ['SHIFT_A', 'SHIFT_B', 'SHIFT_C'],
      required: true,
      unique: true,
    },
    shiftName: {
      type: String,
      required: true,
      trim: true,
    },
    startTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):([0-5]\d)$/,
    },
    endTime: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):([0-5]\d)$/,
    },
    isOvernight: {
      type: Boolean,
      default: false,
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    description: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

export const Shift = mongoose.model('Shift', shiftSchema);
