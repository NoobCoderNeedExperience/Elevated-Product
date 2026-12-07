import * as React from 'react';
import { DEFAULT_REFERENCE_RANGES } from '@/lib/aquarium-status';
import type { ReferenceRanges } from '@/types/aquarium';
import { useAppRuntime } from './app-runtime-context';
import { useAuth } from './auth-context';
import { SelectedTankContext } from './selected-tank-context';

const RANGES_STORAGE_PREFIX = 'elevated_ref_ranges_v1_';
const TANKS_STORAGE_KEY = 'elevated_configured_tanks_v1';

function loadStoredRanges(tankId: string): ReferenceRanges {
  if (typeof window === 'undefined') return DEFAULT_REFERENCE_RANGES;
  const raw = window.localStorage.getItem(`${RANGES_STORAGE_PREFIX}${tankId}`);
  if (!raw) return DEFAULT_REFERENCE_RANGES;
  try {
    const parsed = JSON.parse(raw) as Partial<ReferenceRanges>;
    if (
      typeof parsed.tempMin === 'number' &&
      typeof parsed.tempMax === 'number' &&
      typeof parsed.phMin === 'number' &&
      typeof parsed.phMax === 'number' &&
      parsed.tempMin < parsed.tempMax &&
      parsed.phMin < parsed.phMax
    ) {
      return parsed as ReferenceRanges;
    }
  } catch {
    // ignore malformed local preference
  }
  return DEFAULT_REFERENCE_RANGES;
}

export function SelectedTankProvider({ children }: { children: React.ReactNode }) {
  const { config, queryClient } = useAppRuntime();
  const { user } = useAuth();

  const [availableTanks, setAvailableTanks] = React.useState<string[]>(() => {
    if (typeof window === 'undefined') return config.configuredTanks;
    const raw = window.localStorage.getItem(TANKS_STORAGE_KEY);
    if (!raw) return config.configuredTanks;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.every((x) => typeof x === 'string' && x.trim())) {
        return Array.from(new Set([...config.configuredTanks, ...parsed]));
      }
    } catch {
      // ignore
    }
    return config.configuredTanks;
  });

  const [selectedTankId, setSelectedTankIdState] = React.useState<string>(config.defaultTankId);
  const [referenceRanges, setReferenceRangesState] = React.useState<ReferenceRanges>(() =>
    loadStoredRanges(config.defaultTankId),
  );

  // Reset selected tank on logout so a subsequent user never inherits the previous user's tank selection
  React.useEffect(() => {
    if (!user) {
      setSelectedTankIdState(config.defaultTankId);
      setReferenceRangesState(loadStoredRanges(config.defaultTankId));
    }
  }, [config.defaultTankId, user]);

  const setSelectedTankId = React.useCallback(
    (nextTankId: string) => {
      const trimmed = nextTankId.trim();
      if (!trimmed || trimmed === selectedTankId) return;
      // Cancel in-flight queries for the previous tank to prevent cross-aquarium leakage
      void queryClient.cancelQueries({ queryKey: ['tank', selectedTankId] });
      setSelectedTankIdState(trimmed);
      setReferenceRangesState(loadStoredRanges(trimmed));
    },
    [queryClient, selectedTankId],
  );

  const addConfiguredTank = React.useCallback((tankId: string) => {
    const trimmed = tankId.trim();
    if (!trimmed) return;
    setAvailableTanks((prev) => {
      if (prev.includes(trimmed)) return prev;
      const next = [...prev, trimmed];
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(TANKS_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });
  }, []);

  const setReferenceRanges = React.useCallback(
    (ranges: ReferenceRanges) => {
      setReferenceRangesState(ranges);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          `${RANGES_STORAGE_PREFIX}${selectedTankId}`,
          JSON.stringify(ranges),
        );
      }
    },
    [selectedTankId],
  );

  const resetReferenceRanges = React.useCallback(() => {
    setReferenceRanges(DEFAULT_REFERENCE_RANGES);
  }, [setReferenceRanges]);

  return (
    <SelectedTankContext.Provider
      value={{
        selectedTankId,
        setSelectedTankId,
        availableTanks,
        addConfiguredTank,
        referenceRanges,
        setReferenceRanges,
        resetReferenceRanges,
      }}
    >
      {children}
    </SelectedTankContext.Provider>
  );
}
