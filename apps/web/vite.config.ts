import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  // Standard Vite loading of apps/web/.env, .env.local and .env.[mode] for dev, build and
  // preview (process environment variables, e.g. on Render or CI, take precedence). Tests never
  // read local env files, so a developer's provider keys cannot change test behaviour.
  ...(mode === 'test' ? { envDir: false as const } : {}),
  server: { proxy: { '/api': { target: 'http://localhost:8000', changeOrigin: false } } },
  preview: { proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Shared schemas get chunks of their own, which run before the body of the entry chunk.
          // Next to Zod itself, src/lib/zod-config.ts runs before every chunk that uses Zod.
          groups: [
            { name: 'zod', test: /node_modules[\\/]zod[\\/]|src[\\/]lib[\\/]zod-config\.ts$/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    // Playwright runs these against a real browser and API (scripts/e2e).
    exclude: [...configDefaults.exclude, 'e2e/**'],
    setupFiles: ['./src/test-setup.ts'],
    clearMocks: true,
    restoreMocks: true,
  },
}));
