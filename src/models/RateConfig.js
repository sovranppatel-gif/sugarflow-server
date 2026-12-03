import mongoose from 'mongoose';

const rateConfigSchema = new mongoose.Schema(
  {
    rateCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    season: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Season',
      required: true,
    },
    ratePerQuintal: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: 'INR',
    },
    effectiveFrom: {
      type: Date,
      required: true,
    },
    effectiveTo: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    remarks: {
      type: String,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isSynthetic: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export const RateConfig = mongoose.model('RateConfig', rateConfigSchema);
