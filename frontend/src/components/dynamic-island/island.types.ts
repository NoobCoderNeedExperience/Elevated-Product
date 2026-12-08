export type IslandActivityKind =
  | 'connection'
  | 'telemetry'
  | 'feeding'
  | 'warning'
  | 'schedule'
  | 'authentication'
  | 'feedback';

export type IslandPresentation = 'minimal' | 'compact' | 'expanded' | 'split';

export type IslandTone = 'neutral' | 'healthy' | 'warning' | 'critical' | 'active';

export interface IslandActivity {
  id: string;
  kind: IslandActivityKind;
  tankId?: string;
  userId?: string;
  title: string;
  description?: string;
  metricText?: string;
  statusLabel?: string;
  tone?: IslandTone;
  priority: number;
  createdAt: number;
  expiresAt?: number;
  persistent: boolean;
  isIndeterminate?: boolean;
  actionLabel?: string;
  actionTo?: string;
}

export const ISLAND_PRIORITY = {
  AUTH_REVOKED: 100,
  CRITICAL_WARNING: 90,
  FEED_ERROR_OR_BLOCKED: 80,
  FEED_ACTIVE: 70,
  FEED_COMPLETED: 60,
  SCHEDULE_REMINDER: 40,
  ROUTINE_TELEMETRY: 10,
} as const;
