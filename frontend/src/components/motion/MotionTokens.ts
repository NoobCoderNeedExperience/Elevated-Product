export interface SpringPreset {
  mass: number;
  tension: number;
  friction: number;
  clamp?: boolean;
}

/**
 * Centralized spring presets for Elevated's Apple-inspired motion system.
 * Values are tuned for @react-spring/web physics simulation.
 */
export const MOTION_SPRINGS = {
  toolbar: {
    mass: 0.85,
    tension: 320,
    friction: 30,
  } satisfies SpringPreset,
  island: {
    mass: 0.8,
    tension: 380,
    friction: 28,
  } satisfies SpringPreset,
  selection: {
    mass: 0.6,
    tension: 500,
    friction: 35,
  } satisfies SpringPreset,
  selectionDrag: {
    mass: 0.25,
    tension: 900,
    friction: 42,
  } satisfies SpringPreset,
  control: {
    mass: 0.6,
    tension: 320,
    friction: 26,
  } satisfies SpringPreset,
  gentle: {
    mass: 1,
    tension: 180,
    friction: 24,
  } satisfies SpringPreset,
  sheet: {
    mass: 0.85,
    tension: 290,
    friction: 28,
  } satisfies SpringPreset,
  instant: {
    mass: 0.1,
    tension: 900,
    friction: 80,
    clamp: true,
  } satisfies SpringPreset,
} as const;

export const MOTION_DURATIONS_MS = {
  micro: 120,
  short: 180,
  medium: 260,
  completedCollapseDelay: 3500,
} as const;
