import type { QueryClient } from '@tanstack/react-query';
import * as React from 'react';
import type { AppConfig } from '@/lib/env';
import type { AquariumDataService } from '@/services/adapters/aquarium-service';
import type { MockScenarioId } from '@/types/aquarium';

export const MOCK_SCENARIO_STORAGE_KEY = 'elevated_dev_mock_scenario';

export function readInitialMockScenario(): MockScenarioId {
  if (typeof window === 'undefined') return 'normal';
  const stored = window.localStorage.getItem(MOCK_SCENARIO_STORAGE_KEY);
  return (stored as MockScenarioId) || 'normal';
}

export interface AppRuntimeContextValue {
  config: AppConfig;
  queryClient: QueryClient;
  aquariumService: AquariumDataService;
  mockScenario: MockScenarioId;
  setMockScenario: (scenario: MockScenarioId) => void;
  setTokenProvider: (
    provider: (forceRefresh?: boolean) => Promise<string | null>,
    onAuthFailure: () => void,
  ) => void;
}

export const AppRuntimeContext = React.createContext<AppRuntimeContextValue | null>(null);

export function useAppRuntime(): AppRuntimeContextValue {
  const ctx = React.useContext(AppRuntimeContext);
  if (!ctx) {
    throw new Error('useAppRuntime must be used inside AppRuntimeProvider');
  }
  return ctx;
}
