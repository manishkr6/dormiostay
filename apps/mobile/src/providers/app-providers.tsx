import { useEffect, useState, type ReactNode } from 'react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FeedbackProvider } from './feedback';
import { AuthProvider } from './auth-context';
import { NotificationsProvider } from './notifications-context';
import { SavedPropertiesProvider } from './saved-properties-context';
import { SessionProvider } from './session-context';
export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, staleTime: 30000 },
          mutations: { retry: false },
        },
      }),
  );
  useEffect(() => {
    onlineManager.setEventListener((setOnline) => {
      let mounted = true;
      // Rely on connection state so Android Wi-Fi validation delays (isInternetReachable: false)
      // do not show a false offline banner or block writes on working networks; real dead-network
      // requests still fail with NETWORK_ERROR/TIMEOUT.
      const update = (state: Network.NetworkState) => setOnline(state.isConnected !== false);
      void Network.getNetworkStateAsync()
        .then((state) => {
          if (mounted) update(state);
        })
        .catch(() => {});
      const subscription = Network.addNetworkStateListener(update);
      return () => {
        mounted = false;
        subscription.remove();
      };
    });
    return () => {
      onlineManager.setEventListener(() => () => {});
      client.clear();
    };
  }, [client]);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <NotificationsProvider>
            <SessionProvider>
              <FeedbackProvider>
                <SavedPropertiesProvider>{children}</SavedPropertiesProvider>
              </FeedbackProvider>
            </SessionProvider>
          </NotificationsProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
