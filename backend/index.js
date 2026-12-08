/**
 * @deprecated Legacy CommonJS prototype. Use `npm run dev` (src/server.ts) or `npm run build && npm start` (dist/src/server.js).
 */
console.warn('[DEPRECATED] backend/index.js is a legacy prototype. Run `npm run dev` or `npm start` instead.');

require('dotenv').config();

const crypto = require('node:crypto');
const express = require('express');
const { auth, db } = require('./firebase');

const app = express();
const port = Number(process.env.PORT || 3000);
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

const SENSOR_STATUSES = new Set(['ok', 'error', 'missing']);
const ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;

function apiError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function validId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

function validateSensor(sensor, expectedUnit) {
  if (!sensor || typeof sensor !== 'object' || Array.isArray(sensor)) return false;
  if (sensor.unit !== expectedUnit || !SENSOR_STATUSES.has(sensor.status)) return false;
  if (sensor.status === 'ok') {
    return typeof sensor.value === 'number' && Number.isFinite(sensor.value) && sensor.error_code == null;
  }
  return sensor.value == null && (sensor.error_code == null || typeof sensor.error_code === 'string');
}

function stripNulls(value) {
  if (Array.isArray(value)) return value.map(stripNulls);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, child]) => child !== null && child !== undefined)
      .map(([key, child]) => [key, stripNulls(child)]),
  );
}

function requireDevice(req, res, next) {
  const expectedKey = process.env.DEVICE_API_KEY;
  const configuredDevice = process.env.DEVICE_ID;
  const configuredTank = process.env.TANK_ID;
  const authorization = req.get('authorization') || '';
  const suppliedKey = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';

  if (!expectedKey || !configuredDevice || !configuredTank) {
    return apiError(res, 503, 'DEVICE_AUTH_NOT_CONFIGURED', 'Chưa cấu hình xác thực thiết bị trong .env');
  }
  const expected = Buffer.from(expectedKey);
  const supplied = Buffer.from(suppliedKey);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    return apiError(res, 401, 'UNAUTHORIZED_DEVICE', 'Thiết bị chưa được xác thực');
  }
  if (req.params.device_id !== configuredDevice) {
    return apiError(res, 403, 'DEVICE_NOT_ALLOWED', 'Thiết bị không được đăng ký');
  }
  req.deviceId = configuredDevice;
  req.tankId = configuredTank;
  next();
}

async function requireTankMember(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return apiError(res, 401, 'UNAUTHENTICATED', 'Cần đăng nhập để truy cập bể');
    const decoded = await auth.verifyIdToken(token);
    const allowed = (await db.ref(`tank_members/${req.params.tank_id}/${decoded.uid}`).get()).val() === true;
    if (!allowed) return apiError(res, 403, 'FORBIDDEN', 'Bạn không có quyền truy cập bể này');
    req.user = decoded;
    next();
  } catch (error) {
    if (error.code && String(error.code).startsWith('auth/')) {
      return apiError(res, 401, 'INVALID_TOKEN', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
    }
    next(error);
  }
}

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.post('/api/v1/devices/:device_id/readings', requireDevice, async (req, res, next) => {
  try {
    const body = req.body;
    if (!body || body.schema_version !== 1 || !validId(body.message_id) ||
        body.device_id !== req.deviceId || body.tank_id !== req.tankId ||
        !(body.measured_at === null || (typeof body.measured_at === 'string' && !Number.isNaN(Date.parse(body.measured_at)))) ||
        !(body.uptime_ms === null || (Number.isSafeInteger(body.uptime_ms) && body.uptime_ms >= 0)) ||
        !validateSensor(body.temperature, 'degC') || !validateSensor(body.ph, 'pH') ||
        !(body.ph.calibration_id == null || typeof body.ph.calibration_id === 'string')) {
      return apiError(res, 400, 'INVALID_READING', 'Bản tin không đúng schema readings v1');
    }

    const payload = {
      schema_version: 1,
      message_id: body.message_id,
      device_id: body.device_id,
      tank_id: body.tank_id,
      uptime_ms: body.uptime_ms ?? null,
      measured_at: body.measured_at ?? null,
      temperature: {
        value: body.temperature.value ?? null,
        unit: 'degC',
        status: body.temperature.status,
        error_code: body.temperature.error_code ?? null,
      },
      ph: {
        value: body.ph.value ?? null,
        unit: 'pH',
        status: body.ph.status,
        error_code: body.ph.error_code ?? null,
        calibration_id: body.ph.calibration_id ?? null,
      },
    };
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    const readingRef = db.ref(`tanks/${req.tankId}/readings/${body.message_id}`);
    const existing = await readingRef.get();
    if (existing.exists()) {
      if (existing.child('payload_hash').val() !== fingerprint) {
        return apiError(res, 409, 'MESSAGE_ID_CONFLICT', 'message_id đã được dùng với nội dung khác');
      }
      return res.status(200).json({ message_id: body.message_id, received_at: existing.child('received_at').val(), duplicate: true });
    }

    const receivedAt = new Date().toISOString();
    const stored = stripNulls({ ...payload, received_at: receivedAt, payload_hash: fingerprint });
    await readingRef.set(stored);
    await db.ref(`devices/${req.deviceId}`).update({
      device_id: req.deviceId,
      tank_id: req.tankId,
      last_seen_at: receivedAt,
    });

    const latestRef = db.ref(`tanks/${req.tankId}/latest`);
    const latestSnapshot = await latestRef.get();
    const previousMeasuredAt = latestSnapshot.child('temperature/measured_at').val();
    const mayUpdateLatest = !payload.measured_at || !previousMeasuredAt || Date.parse(payload.measured_at) >= Date.parse(previousMeasuredAt);
    if (mayUpdateLatest) {
      const current = {
        tank_id: req.tankId,
        device_online: true,
        temperature: { ...payload.temperature, measured_at: payload.measured_at, received_at: receivedAt, time_unverified: !payload.measured_at, is_stale: false },
        ph: { ...payload.ph, measured_at: payload.measured_at, received_at: receivedAt, time_unverified: !payload.measured_at, is_stale: false },
      };
      await latestRef.update(stripNulls(current));
    }

    return res.status(201).json({ message_id: body.message_id, received_at: receivedAt, duplicate: false });
  } catch (error) {
    next(error);
  }
});

app.get('/api/v1/tanks/:tank_id/latest', requireTankMember, async (req, res, next) => {
  try {
    const snapshot = await db.ref(`tanks/${req.params.tank_id}/latest`).get();
    const lastSeen = (await db.ref(`devices`).orderByChild('tank_id').equalTo(req.params.tank_id).limitToFirst(1).get()).val();
    const device = lastSeen ? Object.values(lastSeen)[0] : null;
    const deviceOnline = Boolean(device?.last_seen_at && Date.now() - Date.parse(device.last_seen_at) <= 45_000);
    const latest = snapshot.val() || { tank_id: req.params.tank_id };
    const toSensor = (sensor) => {
      const item = sensor || {};
      const receivedAt = item.received_at || null;
      const isStale = item.status !== 'ok' || !receivedAt || Date.now() - Date.parse(receivedAt) > 30_000;
      return { ...item, value: item.value ?? null, received_at: receivedAt, measured_at: item.measured_at ?? null,
        time_unverified: item.time_unverified ?? !item.measured_at, is_stale: isStale };
    };
    return res.json({ tank_id: req.params.tank_id, device_online: deviceOnline,
      temperature: toSensor(latest.temperature), ph: toSensor(latest.ph) });
  } catch (error) {
    next(error);
  }
});

app.use((error, _req, res, _next) => {
  console.error('API error:', error.message);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ' } });
});

app.listen(port, () => console.log(`Aquarium API đang chạy tại http://localhost:${port}`));
