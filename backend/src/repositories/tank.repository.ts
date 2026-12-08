import type { RtdbDatabase } from '../config/firebase';
import type {
  AlertRecord,
  CalibrationRecord,
  MinuteAggregateBucket,
  UserRole,
} from '../types';
import { stripNulls } from '../utils/rtdb';

export class TankRepository {
  constructor(private readonly db: RtdbDatabase) {}

  async getMemberRole(tankId: string, uid: string): Promise<UserRole | null> {
    const snap = await this.db.ref(`tank_members/${tankId}/${uid}`).get();
    if (!snap.exists()) {
      return null;
    }
    const val = snap.val();
    if (val === true || val === 'admin') {
      return 'admin';
    }
    if (val === 'viewer') {
      return 'viewer';
    }
    if (val && typeof val === 'object' && 'role' in val) {
      const role = (val as { role?: unknown }).role;
      if (role === 'admin' || role === 'viewer') {
        return role;
      }
    }
    return null;
  }

  async saveCalibration(record: CalibrationRecord): Promise<void> {
    await this.db
      .ref(`calibrations/${record.tank_id}/${record.calibration_id}`)
      .set(stripNulls(record));
  }

  async getCalibration(tankId: string, calibrationId: string): Promise<CalibrationRecord | null> {
    const snap = await this.db.ref(`calibrations/${tankId}/${calibrationId}`).get();
    if (!snap.exists()) {
      return null;
    }
    return snap.val() as CalibrationRecord;
  }

  async listCalibrations(tankId: string): Promise<CalibrationRecord[]> {
    const snap = await this.db.ref(`calibrations/${tankId}`).get();
    if (!snap.exists()) {
      return [];
    }
    const map = snap.val() as Record<string, CalibrationRecord>;
    return Object.values(map).sort((a, b) =>
      a.calibrated_at < b.calibrated_at ? 1 : -1,
    );
  }

  async saveMinuteAggregate(
    tankId: string,
    bucketKey: string,
    bucket: MinuteAggregateBucket,
  ): Promise<void> {
    await this.db.ref(`aggregates/${tankId}/${bucketKey}`).set(stripNulls(bucket));
  }

  async listMinuteAggregates(
    tankId: string,
    from?: string,
    to?: string,
  ): Promise<MinuteAggregateBucket[]> {
    const snap = await this.db.ref(`aggregates/${tankId}`).get();
    if (!snap.exists()) {
      return [];
    }
    const map = snap.val() as Record<string, MinuteAggregateBucket>;
    let items = Object.values(map).map((b) => ({
      bucket_start: b.bucket_start,
      temperature: {
        valid_count: b.temperature?.valid_count ?? 0,
        error_count: b.temperature?.error_count ?? 0,
        missing_count: b.temperature?.missing_count ?? 0,
        avg: b.temperature?.avg ?? null,
        min: b.temperature?.min ?? null,
        max: b.temperature?.max ?? null,
      },
      ph: {
        valid_count: b.ph?.valid_count ?? 0,
        error_count: b.ph?.error_count ?? 0,
        missing_count: b.ph?.missing_count ?? 0,
        avg: b.ph?.avg ?? null,
        min: b.ph?.min ?? null,
        max: b.ph?.max ?? null,
      },
    }));

    if (from) {
      const fromMs = Date.parse(from);
      items = items.filter((i) => Date.parse(i.bucket_start) >= fromMs);
    }
    if (to) {
      const toMs = Date.parse(to);
      items = items.filter((i) => Date.parse(i.bucket_start) <= toMs);
    }

    return items.sort((a, b) => (a.bucket_start < b.bucket_start ? -1 : 1));
  }

  async listAlerts(tankId: string): Promise<AlertRecord[]> {
    const snap = await this.db.ref(`alerts/${tankId}`).get();
    if (!snap.exists()) {
      return [];
    }
    const map = snap.val() as Record<string, AlertRecord>;
    return Object.values(map)
      .map((a) => ({
        ...a,
        resolved_at: a.resolved_at ?? null,
      }))
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  }

  async upsertAlert(alert: AlertRecord): Promise<void> {
    await this.db.ref(`alerts/${alert.tank_id}/${alert.alert_id}`).set(stripNulls(alert));
  }
}
