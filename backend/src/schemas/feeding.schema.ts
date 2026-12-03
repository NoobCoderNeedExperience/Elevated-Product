import { z } from 'zod';
import { firebaseIdSchema, utcTimestampSchema } from './telemetry.schema';

export const createFeedCommandSchema = z.object({
  idempotency_key: firebaseIdSchema,
  source: z.literal('manual').default('manual'),
});

export const commandIdParamSchema = z.object({
  tank_id: firebaseIdSchema,
  command_id: firebaseIdSchema,
});

export const deviceCommandIdParamSchema = z.object({
  device_id: firebaseIdSchema,
  command_id: firebaseIdSchema,
});

export const feedEventInputSchema = z.object({
  event_id: firebaseIdSchema,
  status: z.enum(['accepted', 'blocked', 'completed', 'failed', 'expired', 'duplicate']),
  reason: z.string().min(1).max(100).nullable().optional().default(null),
  reported_at: utcTimestampSchema.nullable().optional().default(null),
  uptime_ms: z.number().int().min(0).nullable().optional().default(null),
});

const HH_MM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const feedingScheduleSchema = z.object({
  schedule_id: firebaseIdSchema,
  enabled: z.boolean(),
  timezone: z.literal('Asia/Ho_Chi_Minh'),
  days_of_week: z
    .array(z.number().int().min(1).max(7))
    .min(1)
    .max(7)
    .transform((days) => Array.from(new Set(days)).sort((a, b) => a - b)),
  times: z
    .array(z.string().regex(HH_MM_REGEX, 'Time must be HH:mm (00:00 - 23:59)'))
    .min(1)
    .max(24)
    .transform((times) => Array.from(new Set(times)).sort()),
});
