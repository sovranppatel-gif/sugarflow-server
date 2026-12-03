import mongoose from 'mongoose';

const shiftSnapshotSchema = new mongoose.Schema(
  {
    shiftCode: { type: String, trim: true },
    shiftName: { type: String, trim: true },
    startTime: { type: String, trim: true },
    endTime: { type: String, trim: true },
  },
  { _id: false }
);

const farmerSchema = new mongoose.Schema(
  {
    farmerId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    normalizedName: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    fathersName: {
      type: String,
      trim: true,
      default: '',
    },
    mobile: {
      type: String,
      required: true,
      trim: true,
    },
    alternateMobile: {
      type: String,
      trim: true,
      default: '',
    },
    photoUrl: {
      type: String,
      trim: true,
      default: '',
    },
    registrationDate: {
      type: Date,
      default: Date.now,
    },
    remarks: {
      type: String,
      trim: true,
      default: '',
    },
    // Address Information
    village: {
      type: String,
      trim: true,
      default: '',
    },
    postOffice: {
      type: String,
      trim: true,
      default: '',
    },
    gramPanchayat: {
      type: String,
      trim: true,
      default: '',
    },
    tehsil: {
      type: String,
      trim: true,
      default: '',
    },
    district: {
      type: String,
      trim: true,
      default: '',
    },
    state: {
      type: String,
      trim: true,
      default: 'Madhya Pradesh',
    },
    pinCode: {
      type: String,
      trim: true,
      default: '',
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    // Bank Details (AES-256-GCM encrypted at rest; masked in APIs)
    bankAccountHolderName: {
      type: String,
      trim: true,
      default: '',
    },
    bankName: {
      type: String,
      trim: true,
      default: '',
    },
    bankBranchName: {
      type: String,
      trim: true,
      default: '',
    },
    bankAccountNumber: {
      type: String,
      trim: true,
      default: '',
      select: false,
    },
    bankAccountEncrypted: {
      type: String,
      default: '',
      select: false,
    },
    bankAccountHash: {
      type: String,
      default: '',
      select: false,
    },
    bankAccountLast4: {
      type: String,
      trim: true,
      default: '',
    },
    ifscCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    bankAccountType: {
      type: String,
      enum: ['SAVINGS', 'CURRENT', 'OTHER', ''],
      default: '',
    },
    bankDetailsStatus: {
      type: String,
      enum: ['PROVIDED', 'PENDING'],
      default: 'PENDING',
    },
    bankUpdatedAt: {
      type: Date,
      default: null,
    },
    // Agriculture Information (Optional)
    totalLandArea: {
      type: Number,
      default: null,
      min: 0,
    },
    sugarcaneCultivationArea: {
      type: Number,
      default: null,
      min: 0,
    },
    landUnit: {
      type: String,
      enum: ['ACRE', 'HECTARE'],
      default: 'ACRE',
    },
    sugarcaneVariety: {
      type: String,
      trim: true,
      default: '',
    },
    estimatedSupplyQuintals: {
      type: Number,
      default: null,
      min: 0,
    },
    preferredTractorNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    // Status & Versioning
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE',
    },
    statusReason: {
      type: String,
      trim: true,
      default: '',
    },
    deactivatedAt: {
      type: Date,
      default: null,
    },
    deactivatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    version: {
      type: Number,
      default: 1,
    },
    // Registration Audit Metadata
    registeredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    registeredByUserId: {
      type: String,
      trim: true,
      default: '',
    },
    registeredByName: {
      type: String,
      trim: true,
      default: '',
    },
    registeredByRole: {
      type: String,
      trim: true,
      default: '',
    },
    registrationShiftCode: {
      type: String,
      enum: ['SHIFT_A', 'SHIFT_B', 'SHIFT_C', null],
      default: null,
    },
    registrationShiftSnapshot: {
      type: shiftSnapshotSchema,
      default: null,
    },
    isSynthetic: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.bankAccountNumber;
        delete ret.bankAccountEncrypted;
        delete ret.bankAccountHash;
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform(_doc, ret) {
        delete ret.bankAccountNumber;
        delete ret.bankAccountEncrypted;
        delete ret.bankAccountHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

farmerSchema.pre('validate', function normalizeFarmerFields(next) {
  if (this.fullName) {
    this.normalizedName = this.fullName.trim().toLowerCase().replace(/\s+/g, ' ');
  }
  if (!this.registrationDate) {
    this.registrationDate = this.createdAt || new Date();
  }
  const hasBank = Boolean(
    (this.bankAccountLast4 || this.bankAccountEncrypted || this.bankAccountNumber) &&
      this.bankName
  );
  this.bankDetailsStatus = hasBank ? 'PROVIDED' : 'PENDING';
  next();
});

farmerSchema.index({ normalizedName: 1 });
farmerSchema.index({ mobile: 1 });
farmerSchema.index({ alternateMobile: 1 });
farmerSchema.index({ village: 1 });
farmerSchema.index({ district: 1 });
farmerSchema.index({ status: 1 });
farmerSchema.index({ registrationDate: -1 });
farmerSchema.index({ bankAccountHash: 1 }, { sparse: true });
farmerSchema.index({ preferredTractorNumber: 1 }, { sparse: true });

export const Farmer = mongoose.model('Farmer', farmerSchema);
