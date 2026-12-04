import { fetch } from 'expo/fetch';
import { createApiClient } from './api-client';
import { configuredApiBase } from './config';

// Expo fetch implements native redirect rejection and cookie omission.
export const apiClient = createApiClient(configuredApiBase(), {
  fetch: (url, init) => fetch(url, init) as unknown as Promise<Response>,
});
