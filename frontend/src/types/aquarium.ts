export type AppMode = 'mock' | 'emulator' | 'live';

export type SensorStatus = 'ok' | 'error' | 'missing';

export type QualityFlag =
  | 'invalid'
  | 'missing'
  | 'stale'
  | 'uncalibrated'
  | 'time_unverified'
  | 'backfilled';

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

export interface ReadingTemperature {
  value: number | null;
  unit: 'degC';
  status: SensorStatus;
  error_code: string | null;
}

export interface ReadingPh {
  value: number | null;
  unit: 'pH';
  status: SensorStatus;
  error_code: string | null;
  calibration_id?: string | null;
}

export interface ReadingItem {
  device_id: string;
  message_id: string;
  measured_at: string | null;
  received_at: string;
  uptime_ms?: number | null;
  temperature: ReadingTemperature;
  ph: ReadingPh;
  quality_flags?: QualityFlag[];
}

export interface ReadingsPageResponse {
  items: ReadingItem[];
  next_cursor: string | null;
}

export type FeedCommandStatus =
  | 'pending'
  | 'accepted'
  | 'blocked'
  | 'completed'
  | 'failed'
  | 'expired'
  | 'duplicate';

export interface CreateFeedCommandResponse {
  command_id: string;
  status: FeedCommandStatus;
  created_at: string;
  expires_at: string;
}

export interface FeedCommandStatusResponse {
  command_id: string;
  status: FeedCommandStatus;
  reason: string | null;
  created_at: string;
  reported_at: string | null;
  received_at: string | null;
}

export interface FeedCommandRecord {
  schema_version?: 1;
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

export interface FeedCommandsPageResponse {
  items: FeedCommandRecord[];
  next_cursor: string | null;
}

export interface FeedingSchedule {
  schedule_id: string | null;
  enabled: boolean;
  timezone: 'Asia/Ho_Chi_Minh';
  days_of_week: number[];
  times: string[];
  updated_at?: string;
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

export interface AlertsResponse {
  items: AlertRecord[];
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

export interface CalibrationsResponse {
  items: CalibrationRecord[];
}

export interface ReferenceRanges {
  tempMin: number;
  tempMax: number;
  phMin: number;
  phMax: number;
}

export type MockScenarioId =
  | 'normal'
  | 'high_temp'
  | 'low_temp'
  | 'out_of_range_ph'
  | 'ph_read_timeout'
  | 'missing_sensor'
  | 'stale_data'
  | 'device_offline'
  | 'empty_db'
  | 'unverified_timestamp'
  | 'feed_completed'
  | 'feed_blocked'
  | 'feed_failed'
  | 'feed_expired'
  | 'feed_duplicate'
  | 'ambiguous_network'
  | 'unauthorized';
