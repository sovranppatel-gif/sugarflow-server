import { z } from 'zod';

export const createRateSchema = z.object({
  seasonId: z.string().trim().optional(),
  ratePerQuintal: z.preprocess(
    (val) => Number(val),
    z.number().positive('Rate per quintal must be greater than 0').max(100000)
  ),
  effectiveFrom: z.string().trim().optional(),
  remarks: z.string().trim().max(300).optional().default(''),
});
