import mongoose from 'mongoose';

const approvalRequestSchema = new mongoose.Schema(
  {
    requestNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    requestType: {
      type: String,
      enum: ['EDIT_RECEIPT', 'DELETE_RECEIPT', 'FARMER_PROFILE_UPDATE'],
      required: true,
    },
    trolleyEntry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TrolleyEntry',
      required: function isTrolleyRequired() {
        return this.requestType !== 'FARMER_PROFILE_UPDATE';
      },
      default: null,
    },
    receiptNumber: {
      type: String,
      required: function isReceiptRequired() {
        return this.requestType !== 'FARMER_PROFILE_UPDATE';
      },
      trim: true,
      default: '',
    },
    targetFarmer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Farmer',
      default: null,
    },
    farmerIdCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    farmerRecordVersion: {
      type: Number,
      default: 1,
    },
    originalValues: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    requestedByShift: {
      type: String,
      enum: ['SHIFT_A', 'SHIFT_B', 'SHIFT_C', null],
      default: null,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    proposedChanges: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewNotes: {
      type: String,
      default: '',
    },
    isSynthetic: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

approvalRequestSchema.index({ targetFarmer: 1, status: 1, createdAt: -1 });
approvalRequestSchema.index({ requestType: 1, status: 1, createdAt: -1 });

export const ApprovalRequest = mongoose.model('ApprovalRequest', approvalRequestSchema);
