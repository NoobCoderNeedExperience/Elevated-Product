# Elevated Smart Aquarium — Backend API Documentation (v1)

Base URL (local development): `http://localhost:3000/api/v1`

All JSON payloads use UTF-8, `snake_case` field names, and UTC ISO 8601 timestamps (`2026-12-03T07:00:00Z`).

---

## 1. Authentication

### Device Authentication (ESP32)
Used for `/api/v1/devices/{device_id}/*`:
```http
Authorization: Bearer <DEVICE_TOKEN>
```
- Tokens are verified against SHA-256 `token_hash` in `devices/{device_id}` (or single-device `.env` fallback in local dev).
- `device_id` in URL, JSON payload, and credential must match.

### User Authentication (Website & Analytics)
Used for `/api/v1/tanks/{tank_id}/*`:
```http
Authorization: Bearer <FIREBASE_ID_TOKEN>
```
- Verified via Firebase Admin SDK (`auth.verifyIdToken`).
- Tank authorization is checked against `tank_members/{tank_id}/{uid}` (`admin` or `viewer`).

---

## 2. Error Format

All errors return a consistent JSON structure:
```json
{
  "error": {
    "code": "INVALID_READING",
    "message": "Request body is invalid",
    "details": {}
  }
}
```
Status codes: `400` (validation), `401` (unauthenticated), `403` (unauthorized/forbidden), `404` (not found), `409` (conflict), `429` (rate limited), `500` (internal error), `503` (feature disabled).

---

## 3. Endpoints

### Health Check
- `GET /api/v1/health` (no auth)
- Response `200`:
```json
{
  "status": "ok",
  "service": "elevated-backend",
  "timestamp": "2026-12-03T07:00:00.000Z"
}
```

### ESP32 Telemetry (Contract 1)
- `POST /api/v1/devices/{device_id}/readings` (Device Auth)
  - Rejects `measured_at` more than **60 seconds** in the future (`400 INVALID_READING`); minor future clock skew (<= 60s) is accepted but never extends `is_stale` freshness beyond `received_at`.
- Body:
```json
{
  "schema_version": 1,
  "message_id": "dev-01-1042",
  "device_id": "dev-01",
  "tank_id": "tank-01",
  "uptime_ms": 1042000,
  "measured_at": "2026-12-03T07:00:00Z",
  "temperature": { "value": 26.2, "unit": "degC", "status": "ok", "error_code": null },
  "ph": { "value": null, "unit": "pH", "status": "error", "error_code": "READ_TIMEOUT", "calibration_id": "ph-cal-01" }
}
```
- Responses: `201` (created), `200` (identical duplicate), `409` (conflicting duplicate), `400`/`401`/`403`.

### Website Latest & History (Contract 3)
- `GET /api/v1/tanks/{tank_id}/latest` (User Auth, `viewer` or `admin`)
  - Computes `device_online` (telemetry within 45s) and per-sensor `is_stale` (>30s since last valid sample) dynamically.
  - Missing/error sensors return `value: null`.
- `GET /api/v1/tanks/{tank_id}/readings?from=...&to=...&limit=100&cursor=...` (User Auth, `viewer` or `admin`)
  - Sorted by `received_at` ascending, then `message_id` ascending. `limit` default 100, max 500.
- `GET /api/v1/tanks/{tank_id}/alerts` (User Auth, `viewer` or `admin`)
  - Returns deduplicated active/resolved alerts for the tank.

### Analytics & Calibration (Contract 4)
- `GET /api/v1/tanks/{tank_id}/analytics/aggregates?from=...&to=...&format=json|csv` (User Auth, `viewer` or `admin`)
- `GET /api/v1/tanks/{tank_id}/analytics/readings?from=...&to=...&format=json|csv` (User Auth, `viewer` or `admin`) — full `readings` dataset with `quality_flags` and `calibration_id`.
- `GET /api/v1/tanks/{tank_id}/analytics/feed-events?from=...&to=...&format=json|csv` (User Auth, `viewer` or `admin`) — full `feed_events` dataset with `source`, `final_status`, `reason`, `reported_at`.
- `POST /api/v1/tanks/{tank_id}/analytics/aggregates/recompute` (User Auth, `admin`)
- `GET /api/v1/tanks/{tank_id}/calibrations` (User Auth, `viewer` or `admin`)
- `POST /api/v1/tanks/{tank_id}/calibrations` (User Auth, `admin`) — checks `|measured_ph - standard_ph| <= 0.1`.

### Feeding Commands & Schedule (Contract 2 & 3 — controlled by `FEEDING_ENABLED`)
- `GET /api/v1/tanks/{tank_id}/feed-commands?from=...&to=...&limit=100&cursor=...` (User Auth, `viewer` or `admin`) — paginated feeding command history.
- `POST /api/v1/tanks/{tank_id}/feed-commands` (User Auth, `admin`) — `{"idempotency_key":"click-1","source":"manual"}` → `202` (`200` on idempotent retry, `409` on conflicting payload). Manual HTTP clients cannot send `source: "schedule"`.
- `GET /api/v1/tanks/{tank_id}/feed-commands/{command_id}` (User Auth, `viewer` or `admin`)
- `GET /api/v1/tanks/{tank_id}/feeding-schedule` (User Auth, `viewer` or `admin`)
- `PUT /api/v1/tanks/{tank_id}/feeding-schedule` (User Auth, `admin`)
- `GET /api/v1/devices/{device_id}/feed-commands/pending` (Device Auth) — returns only non-expired `pending` commands for this device; commands are never visible until idempotency reservation is durable.
- `POST /api/v1/devices/{device_id}/feed-commands/{command_id}/events` (Device Auth) — deduplicates by `(command_id, event_id)`, returns `409 EVENT_ID_CONFLICT` if the same `event_id` is reused with a different payload, reconciles failed command updates on retry, and enforces monotonic status transitions (`pending` → `accepted` → terminal `completed | blocked | failed | expired | duplicate`; delayed non-terminal events never regress a terminal command status). Backend never claims servo completion or food drop without ESP32 event confirmation; ESP32 owns the temperature safety gate.

---

## 4. Integration Examples

### ESP32 (Hùng & Khoa)
```bash
curl -X POST http://localhost:3000/api/v1/devices/dev-01/readings \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $DEVICE_API_KEY" \
  -d '{"schema_version":1,"message_id":"dev-01-1","device_id":"dev-01","tank_id":"tank-01","uptime_ms":1000,"measured_at":"2026-12-03T07:00:00Z","temperature":{"value":26.2,"unit":"degC","status":"ok","error_code":null},"ph":{"value":7.1,"unit":"pH","status":"ok","error_code":null,"calibration_id":"ph-cal-01"}}'
```

### Frontend (Minh)
```bash
curl http://localhost:3000/api/v1/tanks/tank-01/latest \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN"
```

### Data Analytics (Hằng)
```bash
curl "http://localhost:3000/api/v1/tanks/tank-01/analytics/aggregates?format=csv" \
  -H "Authorization: Bearer $FIREBASE_ID_TOKEN"
```

---

## 5. Firebase RTDB Mapping & Null Handling

- `tanks/{tank_id}/readings/{message_id}` — raw readings
- `tanks/{tank_id}/latest` — latest per-sensor state + `last_valid_at`
- `tanks/{tank_id}/feed_commands/{command_id}` — feed commands
- `tanks/{tank_id}/feeding_schedule` — tank feeding schedule
- `tank_members/{tank_id}/{uid}` — `true`, `"admin"`, `"viewer"`, or `{ "role": "admin" | "viewer" }`
- `devices/{device_id}` — `{ device_id, tank_id, token_hash, revoked, last_seen_at }`
- `aggregates/{tank_id}/{bucket_key}` — 1-minute UTC aggregates
- `calibrations/{tank_id}/{calibration_id}` — pH calibration records
- `alerts/{tank_id}/{alert_id}` — deduplicated alerts

Firebase RTDB omits `null` keys. Repositories strip `null` values on write and restore `value: null`, `error_code: null`, `measured_at: null`, etc. on read.

---

## 6. Team Handoff Guides

### Minh — Frontend
- **Auth**: Sign in with Firebase Auth and send `Authorization: Bearer <FIREBASE_ID_TOKEN>`. Never call ESP32 directly.
- **Polling**: Poll `GET /api/v1/tanks/{tank_id}/latest` every **15s**. Render `is_stale: true` as `"Dữ liệu cũ"`, `value: null` as `"Không có dữ liệu hợp lệ"`, and `device_online: false` as `"Offline"`.
- **Feeding**: Send a unique `idempotency_key` per click (`POST /api/v1/tanks/{tank_id}/feed-commands`, `source: "manual"`). Treat `202` as `"pending"` only; poll `GET /api/v1/tanks/{tank_id}/feed-commands/{command_id}` for `accepted`, `completed`, `blocked`, `failed`, or `expired` + `reason`.

### Hùng & Khoa — ESP32 Firmware
- **Auth**: Send `Authorization: Bearer <DEVICE_TOKEN>` on `/api/v1/devices/{device_id}/*`.
- **Telemetry**: `POST /api/v1/devices/{device_id}/readings` every **15s**. Reuse the same `message_id` on network retry (`200` on identical retry, `409` if payload differs). Send `measured_at: null` + `uptime_ms` when RTC/NTP is unsynced. Never substitute `0` for failed/missing sensors.
- **Feeding**: Poll `GET /api/v1/devices/{device_id}/feed-commands/pending` every **2s**. Backend filters expired commands (`expires_at`, 10s TTL), but ESP32 is the final safety authority (local temp 24–28 °C, sample age <= 2s, 5-min cooldown, persistent `command_id` dedup for 24h). Report `accepted`, `blocked`, `completed`, `failed`, `expired`, or `duplicate` via `POST .../events` with a unique `event_id`.

### Hằng — Data Analytics
- **Boundary**: Backend (Quân) owns raw immutable storage, quality flagging (`invalid`, `missing`, `stale`, `uncalibrated`, `time_unverified`, `backfilled`), 1-minute UTC aggregation, 12-month retention cleanup, and authorized JSON/CSV export (`analytics/aggregates`, `analytics/readings`, `analytics/feed-events`). Hằng owns downstream statistical modeling, visualization, and reporting in `Asia/Ho_Chi_Minh`.
- **Quality rules**: `pH` calibrations with `|measured_ph - standard_ph| > 0.1` mark readings `uncalibrated` and exclude them from `avg`/`min`/`max`. Empty valid buckets return `avg: null, min: null, max: null`.
