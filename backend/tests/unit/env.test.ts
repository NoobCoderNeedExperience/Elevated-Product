import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env';

describe('loadEnv', () => {
  it('loads valid test environment with defaults', () => {
    const env = loadEnv({ NODE_ENV: 'test' });
    expect(env.nodeEnv).toBe('test');
    expect(env.port).toBe(3000);
    expect(env.feedingEnabled).toBe(false);
    expect(env.logLevel).toBe('silent');
  });

  it('rejects emulator hosts in production', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        FIREBASE_DATABASE_URL: 'https://example.firebaseio.com',
        FIREBASE_DATABASE_EMULATOR_HOST: '127.0.0.1:9000',
      }),
    ).toThrow(/Emulator hosts must not be set in production/);
  });

  it('requires FIREBASE_DATABASE_URL in production', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
      }),
    ).toThrow(/FIREBASE_DATABASE_URL is required in production/);
  });
});
