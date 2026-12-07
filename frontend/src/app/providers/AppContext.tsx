import { QueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { loadAppConfig, type AppConfig } from '@/lib/env';
import {
  LiveAquariumService,
  MockAquariumService,
  type AquariumDataService,
} from '@/services/adapters/aquarium-service';
import { AppApiError } from '@/services/api/errors';
import { HttpClient } from '@/services/api/http-client';
import type { MockScenarioId } from '@/types/aquarium';
import {
  AppRuntimeContext,
  MOCK_SCENARIO_STORAGE_KEY,
  readInitialMockScenario,
} from './app-runtime-context';

export function AppRuntimeProvider({
  children,
  initialConfig,
  initialService,
}: {
  children: React.ReactNode;
  initialConfig?: AppConfig;
  initialService?: AquariumDataService;
}) {
  const [config] = React.useState<AppConfig>(() => initialConfig ?? loadAppConfig());
  const [mockScenario, setMockScenarioState] = React.useState<MockScenarioId>(() =>
    config.mode === 'mock' ? readInitialMockScenario() : 'normal',
  );

  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (failureCount, error) => {
              if (
                error instanceof AppApiError &&
                error.status !== undefined &&
                error.status >= 400 &&
                error.status < 500 &&
                error.status !== 429
              ) {
                return false;
              }
              return failureCount < 1;
            },
            refetchOnWindowFocus: false,
            staleTime: 5_000,
          },
        },
      }),
  );

  const tokenProviderRef = React.useRef<(forceRefresh?: boolean) => Promise<string | null>>(
    async () => null,
  );
  const authFailureRef = React.useRef<() => void>(() => {});

  const mockServiceRef = React.useRef<MockAquariumService | null>(null);
  const liveServiceRef = React.useRef<LiveAquariumService | null>(null);

  if (config.mode === 'mock' && !mockServiceRef.current) {
    mockServiceRef.current = new MockAquariumService(mockScenario);
  }
  if (config.mode !== 'mock' && !liveServiceRef.current) {
    const http = new HttpClient({
      baseUrl: config.apiBaseUrl,
      getIdToken: (forceRefresh) => tokenProviderRef.current(forceRefresh),
      onAuthFailure: () => authFailureRef.current(),
    });
    liveServiceRef.current = new LiveAquariumService(http);
  }

  const aquariumService =
    initialService ??
    (config.mode === 'mock'
      ? (mockServiceRef.current as AquariumDataService)
      : (liveServiceRef.current as AquariumDataService));

  const setMockScenario = React.useCallback(
    (scenario: MockScenarioId) => {
      if (config.mode !== 'mock') return;
      setMockScenarioState(scenario);
      mockServiceRef.current?.setScenario(scenario);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(MOCK_SCENARIO_STORAGE_KEY, scenario);
      }
      void queryClient.invalidateQueries();
    },
    [config.mode, queryClient],
  );

  const setTokenProvider = React.useCallback(
    (
      provider: (forceRefresh?: boolean) => Promise<string | null>,
      onAuthFailure: () => void,
    ) => {
      tokenProviderRef.current = provider;
      authFailureRef.current = onAuthFailure;
    },
    [],
  );

  return (
    <AppRuntimeContext.Provider
      value={{
        config,
        queryClient,
        aquariumService,
        mockScenario,
        setMockScenario,
        setTokenProvider,
      }}
    >
      {children}
    </AppRuntimeContext.Provider>
  );
}
