import { QueryClientProvider } from '@tanstack/react-query';
import { AppRuntimeProvider } from '@/app/providers/AppContext';
import { useAppRuntime } from '@/app/providers/app-runtime-context';
import { AuthProvider } from '@/app/providers/AuthContext';
import { SelectedTankProvider } from '@/app/providers/SelectedTankContext';
import { AppRouter } from '@/app/router/AppRouter';
import { MotionProvider } from '@/components/motion/MotionProvider';

function AppProvidersInner() {
  const { queryClient } = useAppRuntime();

  return (
    <MotionProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <SelectedTankProvider>
            <AppRouter />
          </SelectedTankProvider>
        </AuthProvider>
      </QueryClientProvider>
    </MotionProvider>
  );
}

export function App() {
  return (
    <AppRuntimeProvider>
      <AppProvidersInner />
    </AppRuntimeProvider>
  );
}

export default App;
