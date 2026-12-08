# Elevated Smart Aquarium — Backend API

TypeScript + Express + Firebase Admin SDK modular monolith backend for the Elevated Smart Aquarium system.

> **Note:** Active entry points are `src/server.ts` (`npm run dev`) and `dist/src/server.js` (`npm start`). Legacy files `index.js` and `firebase.js` are deprecated prototypes kept only for reference.

## Prerequisites

- Node.js LTS (v20+ or v22+)
- npm 10+
- (Optional) Java + Firebase CLI for local Firebase Emulator

## Installation

```bash
cd backend
npm install
```

## Environment Variables

Copy `.env.example` to `.env` and fill in your local values (never commit `.env` or `secrets/`):

```bash
cp .env.example .env
```

Key variables:
- `NODE_ENV`: `development` | `test` | `production`
- `PORT`: HTTP port (default `3000`)
- `FIREBASE_PROJECT_ID`: Firebase project ID
- `FIREBASE_DATABASE_URL`: RTDB URL
- `GOOGLE_APPLICATION_CREDENTIALS`: Path to service account JSON (production/dev)
- `FIREBASE_DATABASE_EMULATOR_HOST`: e.g. `127.0.0.1:9000` (dev/test only; blocked in production)
- `FIREBASE_AUTH_EMULATOR_HOST`: e.g. `127.0.0.1:9099` (dev/test only; blocked in production)
- `DEVICE_ID`, `TANK_ID`, `DEVICE_API_KEY`: Single-device local fallback auth
- `CORS_ORIGINS`: Comma-separated allowed origins (default `http://localhost:5173`)
- `FEEDING_ENABLED`: `true` | `false`

## Firebase Emulator Setup

If using Firebase Emulator locally:
1. Start RTDB & Auth emulators on `127.0.0.1:9000` and `127.0.0.1:9099`.
2. Uncomment `FIREBASE_DATABASE_EMULATOR_HOST` and `FIREBASE_AUTH_EMULATOR_HOST` in `backend/.env`.
3. Seed sample device, membership, and calibration data:
   ```bash
   npm run seed
   ```

## Run Development Server

```bash
npm run dev
```

Verify health endpoint:
```bash
curl http://localhost:3000/api/v1/health
```

## Run Mock ESP32 Device

Send telemetry every 15 seconds to local backend:
```bash
npm run mock:device
```

Run a specific scenario once:
```bash
npx tsx scripts/mock-device.ts --scenario ph-error --once
```
Supported scenarios: `normal`, `temp-error`, `ph-error`, `missing-sensor`, `unsynced-time`, `duplicate`, `conflicting-duplicate`, `backfilled`, `offline`, `invalid-payload`.

## Run Tests, Typecheck & Lint

```bash
npm run verify:fast   # typecheck + lint + 53 unit/in-memory tests + build
npm run test:emulator # real Firebase Auth & RTDB Emulator tests (requires Java 21)
npm run test:rules    # Firebase Security Rules tests (requires Java 21)
npm run test:e2e      # real HTTP E2E workflows against Firebase Emulators
npm run verify:full   # verify:fast + test:emulator
```

## Build Production

```bash
npm run build
npm start
```

## Feeding Scheduler & 12-Month Retention Cleanup

- **Automatic Feeding Scheduler**: When `FEEDING_ENABLED=true`, `src/server.ts` runs `FeedingScheduler` every 15 seconds, evaluating `tanks/{tank_id}/feeding_schedule` in `Asia/Ho_Chi_Minh`. Each `(schedule_id, local_date, HH:mm)` creates at most one command (safe across multiple server instances via RTDB transactions) and does not backfill missed schedules. **Important**: The backend host must remain running continuously for scheduled feeds to fire when browsers are closed.
- **12-Month Retention Cleanup (CLI Script)**:
  - Retention cleanup is **not** an automatic background cron inside the server; an operator must configure an external cron/scheduled job if periodic execution is desired.
  - Dry-run (default, safe): `npm run cleanup`
  - Execute deletion (non-production): `npx tsx scripts/cleanup.ts --execute`
  - Production execution requires explicit `--execute --confirm-production`.
  - Cleans expired `readings`, `feed_commands`, `feed_events`, `feed_idempotency`, and `feeding_occurrences` (> 12 months) in bounded batches while preserving `aggregates/`.

## Firebase Security Rules & Roles

`firebase.rules.json` denies all direct RTDB writes from clients (`.write: false`). All Website and ESP32 operations go through this Backend API via Firebase Admin SDK, which enforces `admin` vs `viewer` roles from `tank_members/{tank_id}/{uid}` and per-device SHA-256 `token_hash` from `devices/{device_id}`.

## API Examples

See [docs/api.md](../docs/api.md) for full endpoint reference, schemas, and curl examples for ESP32, Frontend, and Data Analytics.

## Troubleshooting

- **`401 UNAUTHORIZED_DEVICE`**: Ensure `DEVICE_API_KEY` matches `Authorization: Bearer <token>` and `device_id` matches `devices/{device_id}` or `.env`.
- **`403 FORBIDDEN` on `/tanks/*`**: Ensure `tank_members/{tank_id}/{uid}` exists in RTDB.
- **Emulator error in production**: Remove `FIREBASE_*_EMULATOR_HOST` when `NODE_ENV=production`.
