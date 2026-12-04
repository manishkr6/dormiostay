import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../components/ui/toast';
import { WakingBanner } from '../components/ui/waking-banner';
import { StartupProbe } from '../components/ui/startup-probe';
import { AuthProvider } from '../lib/auth-context';
export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, refetchOnWindowFocus: false, staleTime: 30_000 },
          mutations: { retry: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <AuthProvider>
        <ToastProvider>
          <StartupProbe />
          <WakingBanner />
          {children}
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
