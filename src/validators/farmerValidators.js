import { z } from 'zod';

const cleanDigits = (val) => String(val || '').replace(/[\s-]/g, '');

const mobileField = z
  .string()
  .trim()
  .refine((val) => /^\d{10}$/.test(cleanDigits(val)), 'Mobile number must be 10 digits');

const optionalMobileField = z
  .string()
  .trim()
  .optional()
  .default('')
  .refine(
    (val) => !val || /^\d{10}$/.test(cleanDigits(val)),
    'Alternate mobile number must be 10 digits'
  );

const optionalPinField = z
  .string()
  .trim()
  .optional()
  .default('')
  .refine((val) => !val || /^\d{6}$/.test(val), 'PIN Code must be 6 digits');

const optionalIfscField = z
  .string()
  .trim()
  .toUpperCase()
  .optional()
  .default('')
  .refine(
    (val) => !val || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(val),
    'IFSC code must be 11 characters (e.g., SBIN0001234)'
  );

const optionalNumberField = z.preprocess((val) => {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : val;
}, z.number().min(0).nullable().optional());

export const createFarmerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Farmer full name is required').max(120),
    fathersName: z.string().trim().max(120).optional().default(''),
    mobile: mobileField,
    alternateMobile: optionalMobileField,
    photoUrl: z.string().trim().max(100000).optional().default(''),
    remarks: z.string().trim().max(500).optional().default(''),
    // Address
    village: z.string().trim().min(2, 'Village is required').max(120),
    postOffice: z.string().trim().max(120).optional().default(''),
    gramPanchayat: z.string().trim().max(120).optional().default(''),
    tehsil: z.string().trim().max(120).optional().default(''),
    district: z.string().trim().max(120).optional().default('Narsinghpur'),
    state: z.string().trim().max(100).optional().default('Madhya Pradesh'),
    pinCode: optionalPinField,
    address: z.string().trim().max(300).optional().default(''),
    // Bank Details (Optional during registration)
    bankAccountHolderName: z.string().trim().max(120).optional().default(''),
    bankName: z.string().trim().max(120).optional().default(''),
    bankBranchName: z.string().trim().max(120).optional().default(''),
    bankAccountNumber: z.string().trim().max(30).optional().default(''),
    confirmBankAccountNumber: z.string().trim().max(30).optional().default(''),
    ifscCode: optionalIfscField,
    bankAccountType: z.enum(['SAVINGS', 'CURRENT', 'OTHER', '']).optional().default(''),
    // Agriculture (Optional)
    totalLandArea: optionalNumberField,
    sugarcaneCultivationArea: optionalNumberField,
    landUnit: z.enum(['ACRE', 'HECTARE']).optional().default('ACRE'),
    sugarcaneVariety: z.string().trim().max(80).optional().default(''),
    estimatedSupplyQuintals: optionalNumberField,
    preferredTractorNumber: z.string().trim().toUpperCase().max(30).optional().default(''),
    // Duplicate resolution
    allowDuplicateWithReason: z.boolean().optional().default(false),
    duplicateReason: z.string().trim().max(300).optional().default(''),
  })
  .superRefine((data, ctx) => {
    const acc = cleanDigits(data.bankAccountNumber);
    const confirmAcc = cleanDigits(data.confirmBankAccountNumber);
    if (acc || confirmAcc) {
      if (!/^\d{9,18}$/.test(acc)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['bankAccountNumber'],
          message: 'Bank account number must be 9 to 18 digits',
        });
      }
      if (acc !== confirmAcc) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmBankAccountNumber'],
          message: 'Account numbers do not match',
        });
      }
      if (!data.bankName) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['bankName'],
          message: 'Bank name is required when providing an account number',
        });
      }
      if (!data.ifscCode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ifscCode'],
          message: 'IFSC code is required when providing an account number',
        });
      }
    }
  });

export const checkDuplicateSchema = z.object({
  fullName: z.string().trim().optional().default(''),
  fathersName: z.string().trim().optional().default(''),
  mobile: z.string().trim().optional().default(''),
  alternateMobile: z.string().trim().optional().default(''),
  village: z.string().trim().optional().default(''),
  bankAccountNumber: z.string().trim().optional().default(''),
});

export const updateFarmerSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    fathersName: z.string().trim().max(120).optional(),
    mobile: mobileField.optional(),
    alternateMobile: optionalMobileField.optional(),
    photoUrl: z.string().trim().max(100000).optional(),
    remarks: z.string().trim().max(500).optional(),
    village: z.string().trim().min(2).max(120).optional(),
    postOffice: z.string().trim().max(120).optional(),
    gramPanchayat: z.string().trim().max(120).optional(),
    tehsil: z.string().trim().max(120).optional(),
    district: z.string().trim().max(120).optional(),
    state: z.string().trim().max(100).optional(),
    pinCode: optionalPinField.optional(),
    address: z.string().trim().max(300).optional(),
    bankAccountHolderName: z.string().trim().max(120).optional(),
    bankName: z.string().trim().max(120).optional(),
    bankBranchName: z.string().trim().max(120).optional(),
    bankAccountNumber: z.string().trim().max(30).optional(),
    confirmBankAccountNumber: z.string().trim().max(30).optional(),
    ifscCode: optionalIfscField.optional(),
    bankAccountType: z.enum(['SAVINGS', 'CURRENT', 'OTHER', '']).optional(),
    totalLandArea: optionalNumberField,
    sugarcaneCultivationArea: optionalNumberField,
    landUnit: z.enum(['ACRE', 'HECTARE']).optional(),
    sugarcaneVariety: z.string().trim().max(80).optional(),
    estimatedSupplyQuintals: optionalNumberField,
    preferredTractorNumber: z.string().trim().toUpperCase().max(30).optional(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.bankAccountNumber !== undefined && data.bankAccountNumber !== '') {
      const acc = cleanDigits(data.bankAccountNumber);
      const confirmAcc = cleanDigits(data.confirmBankAccountNumber);
      if (!/^\d{9,18}$/.test(acc)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['bankAccountNumber'],
          message: 'Bank account number must be 9 to 18 digits',
        });
      }
      if (data.confirmBankAccountNumber !== undefined && acc !== confirmAcc) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['confirmBankAccountNumber'],
          message: 'Account numbers do not match',
        });
      }
    }
  });

export const updateFarmerStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']),
  reason: z.string().trim().max(300).optional().default(''),
});

export const createFarmerUpdateRequestSchema = z.object({
  reason: z.string().trim().min(5, 'Please provide a clear reason (min 5 characters)').max(300),
  proposedChanges: z
    .object({
      fullName: z.string().trim().min(2).max(120).optional(),
      fathersName: z.string().trim().max(120).optional(),
      mobile: mobileField.optional(),
      alternateMobile: optionalMobileField.optional(),
      village: z.string().trim().min(2).max(120).optional(),
      postOffice: z.string().trim().max(120).optional(),
      gramPanchayat: z.string().trim().max(120).optional(),
      tehsil: z.string().trim().max(120).optional(),
      district: z.string().trim().max(120).optional(),
      state: z.string().trim().max(100).optional(),
      pinCode: optionalPinField.optional(),
      address: z.string().trim().max(300).optional(),
      totalLandArea: optionalNumberField,
      sugarcaneCultivationArea: optionalNumberField,
      landUnit: z.enum(['ACRE', 'HECTARE']).optional(),
      sugarcaneVariety: z.string().trim().max(80).optional(),
      estimatedSupplyQuintals: optionalNumberField,
      preferredTractorNumber: z.string().trim().toUpperCase().max(30).optional(),
      remarks: z.string().trim().max(500).optional(),
    })
    .refine((obj) => Object.keys(obj).length > 0, 'Select at least one field to update'),
});

export const reviewFarmerApprovalSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  reviewNotes: z.string().trim().max(300).optional().default(''),
});
