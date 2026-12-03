import { z } from 'zod';

export const adminLoginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username or Email is required'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional().default(false),
});

export const employeeLoginSchema = z.object({
  employeeLoginId: z.string().trim().min(1, 'Employee Login ID is required'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional().default(false),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(8, 'New password must be at least 8 characters long')
    .max(128, 'New password is too long'),
});
