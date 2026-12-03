export type SensorStatus = 'ok' | 'error' | 'missing';

export type UserRole = 'admin' | 'viewer';

export interface TemperatureReadingInput {
  value: number | null;
  unit: 'degC';
  status: SensorStatus;
  error_code: string | null;
}

export interface PhReadingInput {
  value: number | null;
  unit: 'pH';
  status: SensorStatus;
  error_code: string | null;
  calibration_id?: string | null;
}

export interface TelemetryReadingPayload {
  schema_version: 1;
  message_id: string;
  device_id: string;
  tank_id: string;
  uptime_ms: number | null;
  measured_at: string | null;
  temperature: TemperatureReadingInput;
  ph: PhReadingInput;
}

export type QualityFlag =
  | 'invalid'
  | 'missing'
  | 'stale'
  | 'uncalibrated'
  | 'time_unverified'
  | 'backfilled';

export interface StoredReading extends TelemetryReadingPayload {
  received_at: string;
  payload_hash: string;
  quality_flags?: QualityFlag[];
}

export interface LatestSensorState {
  value: number | null;
  unit: 'degC' | 'pH';
  status: SensorStatus;
  error_code: string | null;
  is_stale: boolean;
  measured_at: string | null;
  received_at: string | null;
  time_unverified: boolean;
  calibration_id?: string | null;
}

export interface LatestTankResponse {
  tank_id: string;
  device_online: boolean;
  temperature: LatestSensorState;
  ph: LatestSensorState;
}

export interface StoredLatestSensor {
  value?: number;
  unit: 'degC' | 'pH';
  status: SensorStatus;
  error_code?: string;
  measured_at?: string;
  received_at?: string;
  time_unverified?: boolean;
  calibration_id?: string;
  last_valid_at?: string;
}

export interface StoredLatestTank {
  tank_id: string;
  temperature?: StoredLatestSensor;
  ph?: StoredLatestSensor;
}

export interface DeviceRecord {
  device_id: string;
  tank_id: string;
  token_hash?: string;
  revoked?: boolean;
  last_seen_at?: string;
  created_at?: string;
}

export interface CalibrationRecord {
  calibration_id: string;
  tank_id: string;
  device_id?: string;
  standard_ph: number;
  measured_ph: number;
  deviation: number;
  is_valid: boolean;
  calibrated_at: string;
  calibrated_by?: string;
}

export interface MinuteSensorAggregate {
  valid_count: number;
  error_count: number;
  missing_count: number;
  avg: number | null;
  min: number | null;
  max: number | null;
}

export interface MinuteAggregateBucket {
  bucket_start: string;
  temperature: MinuteSensorAggregate;
  ph: MinuteSensorAggregate;
}

export type AlertType =
  | 'sensor_disconnected'
  | 'sensor_read_timeout'
  | 'invalid_reading'
  | 'device_offline'
  | 'stale_data'
  | 'ph_calibration_issue'
  | 'threshold_exceeded';

export type AlertSeverity = 'info' | 'warning' | 'critical';
export type AlertStatus = 'active' | 'resolved';

export interface AlertRecord {
  alert_id: string;
  tank_id: string;
  device_id: string;
  type: AlertType;
  resource: string;
  severity: AlertSeverity;
  status: AlertStatus;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  message: string;
}

export type FeedCommandStatus =
  | 'pending'
  | 'accepted'
  | 'blocked'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'duplicate';

export interface FeedCommandRecord {
  schema_version: 1;
  command_id: string;
  device_id: string;
  tank_id: string;
  type: 'feed_once';
  source: 'manual' | 'schedule';
  idempotency_key: string;
  status: FeedCommandStatus;
  reason: string | null;
  created_at: string;
  expires_at: string;
  reported_at: string | null;
  received_at: string | null;
}

export interface FeedEventRecord {
  event_id: string;
  command_id: string;
  device_id: string;
  tank_id: string;
  status: Exclude<FeedCommandStatus, 'pending'>;
  reason: string | null;
  reported_at: string | null;
  uptime_ms: number | null;
  received_at: string;
}

export interface FeedingSchedule {
  schedule_id: string;
  enabled: boolean;
  timezone: 'Asia/Ho_Chi_Minh';
  days_of_week: number[];
  times: string[];
  updated_at?: string;
}

export interface AuthenticatedUser {
  uid: string;
  email?: string;
  role: UserRole;
}
