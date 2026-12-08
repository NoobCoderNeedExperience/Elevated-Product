import { useMutation, useQuery } from '@tanstack/react-query';
import { useAppRuntime } from '@/app/providers/app-runtime-context';
import { useAuth } from '@/app/providers/auth-context';
import type { ReadingsQueryParams } from '@/services/adapters/aquarium-service';
import type { FeedingSchedule } from '@/types/aquarium';

export const TELEMETRY_POLL_INTERVAL_MS = 15_000;

export function useLatestTelemetry(tankId: string) {
  const { aquariumService } = useAppRuntime();
  const { user } = useAuth();

  return useQuery({
    queryKey: ['tank', tankId, 'latest'],
    queryFn: ({ signal }) => aquariumService.getLatest(tankId, signal),
    enabled: Boolean(user && tankId),
    refetchInterval: TELEMETRY_POLL_INTERVAL_MS,
  });
}

export function useTankReadings(tankId: string, params: ReadingsQueryParams) {
  const { aquariumService } = useAppRuntime();
  const { user } = useAuth();

  return useQuery({
    queryKey: ['tank', tankId, 'readings', params.from ?? '', params.to ?? '', params.limit ?? 100, params.cursor ?? ''],
    queryFn: ({ signal }) => aquariumService.getReadings(tankId, params, signal),
    enabled: Boolean(user && tankId),
  });
}

export function useFeedCommands(tankId: string, params: ReadingsQueryParams = { limit: 20 }) {
  const { aquariumService } = useAppRuntime();
  const { user } = useAuth();

  return useQuery({
    queryKey: ['tank', tankId, 'feed-commands', params.limit ?? 20, params.cursor ?? ''],
    queryFn: ({ signal }) => aquariumService.listFeedCommands(tankId, params, signal),
    enabled: Boolean(user && tankId),
  });
}

export function useFeedingSchedule(tankId: string) {
  const { aquariumService } = useAppRuntime();
  const { user } = useAuth();

  return useQuery({
    queryKey: ['tank', tankId, 'feeding-schedule'],
    queryFn: ({ signal }) => aquariumService.getFeedingSchedule(tankId, signal),
    enabled: Boolean(user && tankId),
  });
}

export function useUpdateFeedingSchedule(tankId: string) {
  const { aquariumService, queryClient } = useAppRuntime();

  return useMutation({
    mutationFn: (schedule: Omit<FeedingSchedule, 'updated_at'> & { schedule_id: string }) =>
      aquariumService.putFeedingSchedule(tankId, schedule),
    onSuccess: (saved) => {
      queryClient.setQueryData(['tank', tankId, 'feeding-schedule'], saved);
    },
  });
}

export function useTankAlerts(tankId: string) {
  const { aquariumService } = useAppRuntime();
  const { user } = useAuth();

  return useQuery({
    queryKey: ['tank', tankId, 'alerts'],
    queryFn: ({ signal }) => aquariumService.getAlerts(tankId, signal),
    enabled: Boolean(user && tankId),
    refetchInterval: TELEMETRY_POLL_INTERVAL_MS,
  });
}
