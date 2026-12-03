import { z } from 'zod';

export const DESIGNATION_OPTIONS = [
  'Entry Operator',
  'Weighment Operator',
  'Data Entry Operator',
  'Supervisor',
  'Accountant',
  'Other',
];

const shiftCodeEnum = z.enum(['SHIFT_A', 'SHIFT_B', 'SHIFT_C']);
const statusEnum = z.enum(['ACTIVE', 'INACTIVE']);

export const createEmployeeSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(100),
  fathersName: z.string().trim().max(100).optional().default(''),
  mobile: z.string().trim().min(7, 'Valid mobile number is required').max(20),
  alternateMobile: z.string().trim().max(20).optional().default(''),
  email: z
    .string()
    .trim()
    .email('Invalid email address')
    .optional()
    .or(z.literal(''))
    .default(''),
  address: z.string().trim().max(300).optional().default(''),
  villageCity: z.string().trim().max(100).optional().default(''),
  district: z.string().trim().max(100).optional().default(''),
  state: z.string().trim().max(100).optional().default(''),
  photoUrl: z.string().trim().max(100000).optional().default(''),
  designation: z.string().trim().min(2, 'Designation is required').max(80),
  joiningDate: z.string().trim().optional(),
  assignedShift: shiftCodeEnum,
  status: statusEnum.optional().default('ACTIVE'),
  remarks: z.string().trim().max(500).optional().default(''),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Login ID must be at least 3 characters')
    .max(40)
    .regex(/^[a-z0-9._-]+$/, 'Login ID can only contain lowercase letters, numbers, ., _, -'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(128),
  mustChangePassword: z.boolean().optional().default(true),
});

export const updateEmployeeSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  fathersName: z.string().trim().max(100).optional(),
  mobile: z.string().trim().min(7).max(20).optional(),
  alternateMobile: z.string().trim().max(20).optional(),
  email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
  address: z.string().trim().max(300).optional(),
  villageCity: z.string().trim().max(100).optional(),
  district: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  photoUrl: z.string().trim().max(100000).optional(),
  designation: z.string().trim().min(2).max(80).optional(),
  joiningDate: z.string().trim().optional(),
  assignedShift: shiftCodeEnum.optional(),
  status: statusEnum.optional(),
  remarks: z.string().trim().max(500).optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(40)
    .regex(/^[a-z0-9._-]+$/, 'Login ID can only contain lowercase letters, numbers, ., _, -')
    .optional(),
  shiftChangeReason: z.string().trim().max(300).optional(),
});

export const updateEmployeeStatusSchema = z.object({
  status: statusEnum,
  reason: z.string().trim().max(300).optional().default(''),
});

export const resetEmployeePasswordSchema = z.object({
  newPassword: z
    .string()
    .min(8, 'Temporary password must be at least 8 characters')
    .max(128),
  mustChangePassword: z.boolean().optional().default(true),
});

export const assignEmployeeShiftSchema = z.object({
  newShiftCode: shiftCodeEnum,
  effectiveFrom: z.string().trim().optional(),
  reason: z.string().trim().min(2, 'Assignment reason is required').max(300),
});
