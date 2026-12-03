import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema(
  {
    paymentNumber: {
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
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentMode: {
      type: String,
      enum: ['BANK_TRANSFER', 'NEFT', 'RTGS', 'CHEQUE', 'CASH'],
      default: 'BANK_TRANSFER',
    },
    transactionReference: {
      type: String,
      required: true,
      trim: true,
    },
    paymentDate: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['COMPLETED', 'PENDING', 'REVERSED'],
      default: 'COMPLETED',
    },
    remarks: {
      type: String,
      default: '',
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    isSynthetic: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

paymentSchema.index({ farmer: 1, season: 1, paymentDate: -1 });
paymentSchema.index({ status: 1, paymentDate: -1 });

export const Payment = mongoose.model('Payment', paymentSchema);
