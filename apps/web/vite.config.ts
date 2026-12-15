import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  // Standard Vite loading of apps/web/.env, .env.local and .env.[mode] for dev, build and
  // preview (process environment variables, e.g. on Render or CI, take precedence). Tests never
  // read local env files, so a developer's provider keys cannot change test behaviour.
  ...(mode === 'test' ? { envDir: false as const } : {}),
  server: { proxy: { '/api': { target: 'http://localhost:8000', changeOrigin: false } } },
  preview: { proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    clearMocks: true,
    restoreMocks: true,
  },
}));
