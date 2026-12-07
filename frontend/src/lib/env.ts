import type { AppMode } from '@/types/aquarium';

export interface AppConfig {
  mode: AppMode;
  apiBaseUrl: string;
  defaultTankId: string;
  configuredTanks: string[];
  firebaseConfig: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    appId: string;
  };
  authEmulatorHost?: string;
  enableGoogleSignIn: boolean;
  isFirebaseConfigured: boolean;
}

export function resolveAppMode(rawMode: string | undefined, isProd: boolean): AppMode {
  if (isProd) {
    // Production builds must never silently activate mock mode or emulator mode.
    if (rawMode === 'live' || !rawMode) return 'live';
    return 'live';
  }
  if (rawMode === 'emulator' || rawMode === 'live' || rawMode === 'mock') {
    return rawMode;
  }
  return 'mock';
}

export function loadAppConfig(): AppConfig {
  const isProd = import.meta.env.PROD;
  const mode = resolveAppMode(import.meta.env.VITE_APP_MODE, isProd);
  const apiBaseUrl =
    (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
    'http://localhost:3000/api/v1';

  const defaultTankId =
    (import.meta.env.VITE_DEFAULT_TANK_ID as string | undefined)?.trim() || 'tank-01';

  const rawTanks = (import.meta.env.VITE_CONFIGURED_TANKS as string | undefined) ?? defaultTankId;
  const configuredTanks = Array.from(
    new Set(
      rawTanks
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
  if (!configuredTanks.includes(defaultTankId)) {
    configuredTanks.unshift(defaultTankId);
  }

  const firebaseConfig = {
    apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) ?? '',
    authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) ?? '',
    projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) ?? '',
    appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined) ?? '',
  };

  const isFirebaseConfigured = Boolean(
    firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId,
  );

  const authEmulatorHost =
    mode === 'emulator'
      ? (import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST as string | undefined) ||
        'http://127.0.0.1:9099'
      : undefined;

  return {
    mode,
    apiBaseUrl,
    defaultTankId,
    configuredTanks,
    firebaseConfig,
    authEmulatorHost,
    enableGoogleSignIn: import.meta.env.VITE_ENABLE_GOOGLE_SIGN_IN === 'true',
    isFirebaseConfigured,
  };
}
