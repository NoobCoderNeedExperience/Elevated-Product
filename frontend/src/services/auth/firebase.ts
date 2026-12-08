import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  type Auth,
} from 'firebase/auth';
import type { AppConfig } from '@/lib/env';

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let emulatorConnected = false;

export function getFirebaseAuthInstance(config: AppConfig): Auth | null {
  if (config.mode === 'mock') {
    return null;
  }

  if (!config.isFirebaseConfigured && config.mode === 'live') {
    return null;
  }

  if (cachedAuth) {
    return cachedAuth;
  }

  const firebaseConfig =
    config.mode === 'emulator' && !config.isFirebaseConfigured
      ? {
          apiKey: 'demo-api-key',
          authDomain: 'demo-elevated-product.firebaseapp.com',
          projectId: 'demo-elevated-product',
          appId: '1:123456:web:demo',
        }
      : config.firebaseConfig;

  cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
  cachedAuth = getAuth(cachedApp);

  if (config.mode === 'emulator' && config.authEmulatorHost && !emulatorConnected) {
    connectAuthEmulator(cachedAuth, config.authEmulatorHost, { disableWarnings: true });
    emulatorConnected = true;
  }

  return cachedAuth;
}
