import dotenv from 'dotenv';
import { z } from 'zod';

if (process.env.NODE_ENV !== 'test') {
  dotenv.config();
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    FIREBASE_PROJECT_ID: z.string().min(1).optional(),
    FIREBASE_DATABASE_URL: z.string().url().optional(),
    GOOGLE_APPLICATION_CREDENTIALS: z.string().min(1).optional(),
    FIREBASE_DATABASE_EMULATOR_HOST: z.string().min(1).optional(),
    FIREBASE_AUTH_EMULATOR_HOST: z.string().min(1).optional(),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
    FEEDING_ENABLED: z
      .enum(['true', 'false'])
      .optional(),
    DEVICE_ID: z.string().min(1).optional(),
    TANK_ID: z.string().min(1).optional(),
    DEVICE_API_KEY: z.string().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (data.FIREBASE_DATABASE_EMULATOR_HOST || data.FIREBASE_AUTH_EMULATOR_HOST) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Emulator hosts must not be set in production',
          path: ['FIREBASE_DATABASE_EMULATOR_HOST'],
        });
      }
      if (!data.FIREBASE_DATABASE_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'FIREBASE_DATABASE_URL is required in production',
          path: ['FIREBASE_DATABASE_URL'],
        });
      }
    }
    if (data.NODE_ENV === 'development' && !data.FIREBASE_DATABASE_URL && !data.FIREBASE_DATABASE_EMULATOR_HOST) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'FIREBASE_DATABASE_URL or FIREBASE_DATABASE_EMULATOR_HOST is required in development',
        path: ['FIREBASE_DATABASE_URL'],
      });
    }
  });

export interface AppEnv {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  firebaseProjectId?: string;
  firebaseDatabaseUrl?: string;
  googleApplicationCredentials?: string;
  firebaseDatabaseEmulatorHost?: string;
  firebaseAuthEmulatorHost?: string;
  corsOrigins: string[];
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  feedingEnabled: boolean;
  deviceId?: string;
  tankId?: string;
  deviceApiKey?: string;
}

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const d = parsed.data;
  const corsOrigins = d.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return {
    nodeEnv: d.NODE_ENV,
    port: d.PORT,
    firebaseProjectId: d.FIREBASE_PROJECT_ID,
    firebaseDatabaseUrl: d.FIREBASE_DATABASE_URL,
    googleApplicationCredentials: d.GOOGLE_APPLICATION_CREDENTIALS,
    firebaseDatabaseEmulatorHost: d.FIREBASE_DATABASE_EMULATOR_HOST,
    firebaseAuthEmulatorHost: d.FIREBASE_AUTH_EMULATOR_HOST,
    corsOrigins,
    logLevel: d.LOG_LEVEL ?? (d.NODE_ENV === 'test' ? 'silent' : 'info'),
    feedingEnabled: d.FEEDING_ENABLED ? d.FEEDING_ENABLED === 'true' : d.NODE_ENV !== 'test',
    deviceId: d.DEVICE_ID,
    tankId: d.TANK_ID,
    deviceApiKey: d.DEVICE_API_KEY,
  };
}
