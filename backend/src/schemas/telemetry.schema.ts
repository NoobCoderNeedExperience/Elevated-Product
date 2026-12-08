import { z } from 'zod';

export const FIREBASE_KEY_REGEX = /^[A-Za-z0-9_-]{1,100}$/;
export const ISO_UTC_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export const firebaseIdSchema = z
  .string()
  .regex(FIREBASE_KEY_REGEX, 'ID must be 1-100 characters of [A-Za-z0-9_-]');

export const utcTimestampSchema = z
  .string()
  .regex(ISO_UTC_REGEX, 'Timestamp must be UTC ISO 8601 (ending in Z)')
  .refine((val) => !Number.isNaN(Date.parse(val)), 'Invalid date');

function createSensorSchema<U extends 'degC' | 'pH'>(expectedUnit: U, includeCalibrationId = false) {
  return z
    .object({
      value: z.number().finite().nullable(),
      unit: z.literal(expectedUnit),
      status: z.enum(['ok', 'error', 'missing']),
      error_code: z.string().min(1).max(64).nullable().optional().default(null),
      ...(includeCalibrationId
        ? { calibration_id: z.string().regex(FIREBASE_KEY_REGEX).nullable().optional() }
        : {}),
    })
    .superRefine((sensor, ctx) => {
      if (sensor.status === 'ok') {
        if (sensor.value === null || !Number.isFinite(sensor.value)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Sensor value must be a finite number when status is ok',
            path: ['value'],
          });
        }
        if (sensor.error_code !== null && sensor.error_code !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'error_code must be null when status is ok',
            path: ['error_code'],
          });
        }
      } else {
        if (sensor.value !== null) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Sensor value must be null when status is ${sensor.status}`,
            path: ['value'],
          });
        }
      }
    });
}

export const temperatureSensorSchema = createSensorSchema('degC', false);
export const phSensorSchema = createSensorSchema('pH', true);

export const telemetryPayloadSchema = z.object({
  schema_version: z.literal(1),
  message_id: firebaseIdSchema,
  device_id: firebaseIdSchema,
  tank_id: firebaseIdSchema,
  uptime_ms: z.number().int().min(0).nullable(),
  measured_at: utcTimestampSchema.nullable(),
  temperature: temperatureSensorSchema,
  ph: phSensorSchema,
});

export const deviceIdParamSchema = z.object({
  device_id: firebaseIdSchema,
});
