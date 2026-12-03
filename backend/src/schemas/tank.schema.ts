import { z } from 'zod';
import { firebaseIdSchema, utcTimestampSchema } from './telemetry.schema';

export const tankIdParamSchema = z.object({
  tank_id: firebaseIdSchema,
});

export const readingsQuerySchema = z
  .object({
    from: utcTimestampSchema.optional(),
    to: utcTimestampSchema.optional(),
    limit: z.coerce.number().int().min(1).max(500).default(100),
    cursor: z.string().min(1).max(256).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.from && q.to && Date.parse(q.from) > Date.parse(q.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'from must be less than or equal to to',
        path: ['from'],
      });
    }
  });

export const analyticsQuerySchema = z
  .object({
    from: utcTimestampSchema.optional(),
    to: utcTimestampSchema.optional(),
    format: z.enum(['json', 'csv']).default('json'),
  })
  .superRefine((q, ctx) => {
    if (q.from && q.to && Date.parse(q.from) > Date.parse(q.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'from must be less than or equal to to',
        path: ['from'],
      });
    }
  });

export const calibrationInputSchema = z.object({
  calibration_id: firebaseIdSchema,
  device_id: firebaseIdSchema.optional(),
  standard_ph: z.number().finite().min(0).max(14),
  measured_ph: z.number().finite().min(0).max(14),
  calibrated_at: utcTimestampSchema.optional(),
});
