import { z } from 'zod';

const timeField = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Time must be in 24-hour HH:mm format');

export const updateShiftScheduleSchema = z.object({
  schedules: z
    .array(
      z.object({
        shiftCode: z.enum(['SHIFT_A', 'SHIFT_B', 'SHIFT_C']),
        shiftName: z.string().trim().min(2, 'Shift name is required').max(50),
        startTime: timeField,
        endTime: timeField,
        description: z.string().trim().max(300).optional().default(''),
      })
    )
    .length(3, 'All three shifts (Shift A, Shift B, Shift C) are required'),
  reason: z.string().trim().max(300).optional().default('Shift configuration updated by Master Admin'),
});

export const bulkAssignShiftSchema = z.object({
  employeeIds: z.array(z.string().trim().min(1)).min(1, 'Select at least one employee'),
  newShiftCode: z.enum(['SHIFT_A', 'SHIFT_B', 'SHIFT_C']),
  effectiveFrom: z.string().trim().optional(),
  reason: z.string().trim().min(2, 'Assignment reason is required').max(300),
});
