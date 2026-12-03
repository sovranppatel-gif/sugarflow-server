import { z } from 'zod';

export const loadedWeightSchema = z.object({
  farmerId: z.string().trim().min(1, 'Farmer selection is required'),
  vehicleNumber: z
    .string()
    .trim()
    .min(4, 'Tractor / vehicle registration number is required')
    .max(30),
  loadedWeightKg: z.preprocess(
    (val) => Number(val),
    z.number().int('Loaded weight must be a whole number (kg)').positive('Loaded weight must be greater than 0')
  ),
  trolleyNumber: z.string().trim().max(40).optional().default(''),
  driverName: z.string().trim().max(100).optional().default(''),
  caneVariety: z.string().trim().max(60).optional().default('CO-86032'),
  remarks: z.string().trim().max(400).optional().default(''),
  idempotencyKey: z.string().trim().max(120).optional(),
});

export const completeWeighmentSchema = z.object({
  emptyWeightKg: z.preprocess(
    (val) => Number(val),
    z.number().int('Empty weight must be a whole number (kg)').positive('Empty weight must be greater than 0')
  ),
  completionRemarks: z.string().trim().max(400).optional().default(''),
  allowInactiveFarmerOverride: z.boolean().optional().default(false),
  expectedRecordVersion: z.number().int().positive().optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
});
