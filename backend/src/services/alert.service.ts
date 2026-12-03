import type { TankRepository } from '../repositories/tank.repository';
import type { AlertRecord, AlertSeverity, AlertType, TelemetryReadingPayload } from '../types';
import type { Clock } from '../utils/clock';

export class AlertService {
  constructor(
    private readonly tankRepo: TankRepository,
    private readonly clock: Clock,
  ) {}

  private buildAlertId(type: AlertType, resource: string): string {
    return `${type}__${resource}`;
  }

  async raiseAlert(
    tankId: string,
    deviceId: string,
    type: AlertType,
    resource: string,
    severity: AlertSeverity,
    message: string,
  ): Promise<AlertRecord> {
    const alertId = this.buildAlertId(type, resource);
    const existing = (await this.tankRepo.listAlerts(tankId)).find(
      (a) => a.alert_id === alertId,
    );
    const nowIso = this.clock.nowIso();

    if (existing && existing.status === 'active') {
      const updated: AlertRecord = {
        ...existing,
        severity,
        message,
        updated_at: nowIso,
      };
      await this.tankRepo.upsertAlert(updated);
      return updated;
    }

    const created: AlertRecord = {
      alert_id: alertId,
      tank_id: tankId,
      device_id: deviceId,
      type,
      resource,
      severity,
      status: 'active',
      created_at: nowIso,
      updated_at: nowIso,
      resolved_at: null,
      message,
    };
    await this.tankRepo.upsertAlert(created);
    return created;
  }

  async resolveAlert(tankId: string, type: AlertType, resource: string): Promise<void> {
    const alertId = this.buildAlertId(type, resource);
    const existing = (await this.tankRepo.listAlerts(tankId)).find(
      (a) => a.alert_id === alertId,
    );
    if (!existing || existing.status === 'resolved') {
      return;
    }
    const nowIso = this.clock.nowIso();
    await this.tankRepo.upsertAlert({
      ...existing,
      status: 'resolved',
      updated_at: nowIso,
      resolved_at: nowIso,
    });
  }

  async evaluateTelemetry(
    payload: TelemetryReadingPayload,
    phUncalibrated: boolean,
  ): Promise<void> {
    const { tank_id: tankId, device_id: deviceId } = payload;

    // Device sent telemetry -> resolve device_offline if active
    await this.resolveAlert(tankId, 'device_offline', deviceId);

    await this.evaluateSensor(tankId, deviceId, 'temperature', payload.temperature.status, payload.temperature.error_code);
    await this.evaluateSensor(tankId, deviceId, 'ph', payload.ph.status, payload.ph.error_code);

    if (phUncalibrated) {
      await this.raiseAlert(
        tankId,
        deviceId,
        'ph_calibration_issue',
        'ph',
        'warning',
        'pH calibration deviation exceeds +/-0.1 pH tolerance',
      );
    } else {
      await this.resolveAlert(tankId, 'ph_calibration_issue', 'ph');
    }
  }

  private async evaluateSensor(
    tankId: string,
    deviceId: string,
    resource: 'temperature' | 'ph',
    status: 'ok' | 'error' | 'missing',
    errorCode: string | null,
  ): Promise<void> {
    if (status === 'ok') {
      await this.resolveAlert(tankId, 'sensor_disconnected', resource);
      await this.resolveAlert(tankId, 'sensor_read_timeout', resource);
      await this.resolveAlert(tankId, 'invalid_reading', resource);
      return;
    }

    if (status === 'missing' || errorCode === 'SENSOR_DISCONNECTED' || errorCode === 'SENSOR_NOT_CONFIGURED') {
      await this.raiseAlert(
        tankId,
        deviceId,
        'sensor_disconnected',
        resource,
        'critical',
        `${resource} sensor is disconnected or missing (${errorCode ?? status})`,
      );
      return;
    }

    if (errorCode === 'READ_TIMEOUT') {
      await this.raiseAlert(
        tankId,
        deviceId,
        'sensor_read_timeout',
        resource,
        'warning',
        `${resource} sensor read timeout`,
      );
      return;
    }

    await this.raiseAlert(
      tankId,
      deviceId,
      'invalid_reading',
      resource,
      'warning',
      `${resource} sensor reported error (${errorCode ?? 'UNKNOWN'})`,
    );
  }

  async listAlerts(tankId: string): Promise<AlertRecord[]> {
    return this.tankRepo.listAlerts(tankId);
  }
}
