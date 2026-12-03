import mongoose from 'mongoose';

const vehicleWeighmentLockSchema = new mongoose.Schema(
  {
    vehicleNumberNormalized: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    vehicleNumber: {
      type: String,
      required: true,
      trim: true,
    },
    receiptNumber: {
      type: String,
      required: true,
      trim: true,
    },
    trolleyEntryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TrolleyEntry',
      default: null,
    },
  },
  { timestamps: true }
);

export const VehicleWeighmentLock = mongoose.model(
  'VehicleWeighmentLock',
  vehicleWeighmentLockSchema
);
