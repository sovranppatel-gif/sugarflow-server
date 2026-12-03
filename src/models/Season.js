import mongoose from 'mongoose';

const seasonSchema = new mongoose.Schema(
  {
    seasonCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    seasonName: {
      type: String,
      required: true,
      trim: true,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'CLOSED', 'UPCOMING'],
      default: 'ACTIVE',
    },
    targetQuintals: {
      type: Number,
      default: 0,
    },
    isSynthetic: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

export const Season = mongoose.model('Season', seasonSchema);
