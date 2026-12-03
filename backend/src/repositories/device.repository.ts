import type { RtdbDatabase } from '../config/firebase';
import type { DeviceRecord } from '../types';
import { stripNulls } from '../utils/rtdb';

export class DeviceRepository {
  constructor(private readonly db: RtdbDatabase) {}

  async findById(deviceId: string): Promise<DeviceRecord | null> {
    const snap = await this.db.ref(`devices/${deviceId}`).get();
    if (!snap.exists()) {
      return null;
    }
    return snap.val() as DeviceRecord;
  }

  async findByTankId(tankId: string): Promise<DeviceRecord[]> {
    const snap = await this.db
      .ref('devices')
      .orderByChild('tank_id')
      .equalTo(tankId)
      .get();
    if (!snap.exists()) {
      return [];
    }
    const raw = snap.val() as Record<string, DeviceRecord>;
    return Object.values(raw);
  }

  async updateLastSeen(deviceId: string, tankId: string, lastSeenAt: string): Promise<void> {
    await this.db.ref(`devices/${deviceId}`).update({
      device_id: deviceId,
      tank_id: tankId,
      last_seen_at: lastSeenAt,
    });
  }

  async saveDevice(record: DeviceRecord): Promise<void> {
    await this.db.ref(`devices/${record.device_id}`).set(stripNulls(record));
  }
}
