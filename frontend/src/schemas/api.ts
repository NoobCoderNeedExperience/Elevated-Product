import { z } from 'zod';

export const sensorStatusSchema = z.enum(['ok', 'error', 'missing']);

export const qualityFlagSchema = z.enum([
  'invalid',
  'missing',
  'stale',
  'uncalibrated',
  'time_unverified',
  'backfilled',
]);

export const latestSensorStateSchema = z.object({
  value: z.number().finite().nullable(),
  unit: z.enum(['degC', 'pH']),
  status: sensorStatusSchema,
  error_code: z.string().nullable(),
  is_stale: z.boolean(),
  measured_at: z.string().nullable(),
  received_at: z.string().nullable(),
  time_unverified: z.boolean(),
  calibration_id: z.string().nullable().optional(),
});

export const latestTankResponseSchema = z.object({
  tank_id: z.string(),
  device_online: z.boolean(),
  temperature: latestSensorStateSchema,
  ph: latestSensorStateSchema,
});

export const readingItemSchema = z.object({
  device_id: z.string(),
  message_id: z.string(),
  measured_at: z.string().nullable(),
  received_at: z.string(),
  uptime_ms: z.number().nullable().optional(),
  temperature: z.object({
    value: z.number().finite().nullable(),
    unit: z.literal('degC').optional().default('degC'),
    status: sensorStatusSchema,
    error_code: z.string().nullable().optional().default(null),
  }),
  ph: z.object({
    value: z.number().finite().nullable(),
    unit: z.literal('pH').optional().default('pH'),
    status: sensorStatusSchema,
    error_code: z.string().nullable().optional().default(null),
    calibration_id: z.string().nullable().optional(),
  }),
  quality_flags: z.array(qualityFlagSchema).optional().default([]),
});

export const readingsPageResponseSchema = z.object({
  items: z.array(readingItemSchema),
  next_cursor: z.string().nullable(),
});

export const feedCommandStatusSchema = z.enum([
  'pending',
  'accepted',
  'blocked',
  'completed',
  'failed',
  'expired',
  'duplicate',
]);

export const createFeedCommandResponseSchema = z.object({
  command_id: z.string(),
  status: feedCommandStatusSchema,
  created_at: z.string(),
  expires_at: z.string(),
});

export const feedCommandStatusResponseSchema = z.object({
  command_id: z.string(),
  status: feedCommandStatusSchema,
  reason: z.string().nullable(),
  created_at: z.string(),
  reported_at: z.string().nullable(),
  received_at: z.string().nullable(),
});

export const feedCommandRecordSchema = z.object({
  schema_version: z.literal(1).optional(),
  command_id: z.string(),
  device_id: z.string(),
  tank_id: z.string(),
  type: z.literal('feed_once'),
  source: z.enum(['manual', 'schedule']),
  idempotency_key: z.string(),
  status: feedCommandStatusSchema,
  reason: z.string().nullable(),
  created_at: z.string(),
  expires_at: z.string(),
  reported_at: z.string().nullable(),
  received_at: z.string().nullable(),
});

export const feedCommandsPageResponseSchema = z.object({
  items: z.array(feedCommandRecordSchema),
  next_cursor: z.string().nullable(),
});

export const feedingScheduleResponseSchema = z.object({
  schedule_id: z.string().nullable(),
  enabled: z.boolean(),
  timezone: z.literal('Asia/Ho_Chi_Minh'),
  days_of_week: z.array(z.number().int().min(1).max(7)),
  times: z.array(z.string()),
  updated_at: z.string().optional(),
});

export const alertRecordSchema = z.object({
  alert_id: z.string(),
  tank_id: z.string(),
  device_id: z.string(),
  type: z.enum([
    'sensor_disconnected',
    'sensor_read_timeout',
    'invalid_reading',
    'device_offline',
    'stale_data',
    'ph_calibration_issue',
    'threshold_exceeded',
  ]),
  resource: z.string(),
  severity: z.enum(['info', 'warning', 'critical']),
  status: z.enum(['active', 'resolved']),
  created_at: z.string(),
  updated_at: z.string(),
  resolved_at: z.string().nullable(),
  message: z.string(),
});

export const alertsResponseSchema = z.object({
  items: z.array(alertRecordSchema),
});

export const calibrationRecordSchema = z.object({
  calibration_id: z.string(),
  tank_id: z.string(),
  device_id: z.string().optional(),
  standard_ph: z.number(),
  measured_ph: z.number(),
  deviation: z.number(),
  is_valid: z.boolean(),
  calibrated_at: z.string(),
  calibrated_by: z.string().optional(),
});

export const calibrationsResponseSchema = z.object({
  items: z.array(calibrationRecordSchema),
});

export const apiErrorPayloadSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.unknown()).optional(),
  }),
});
