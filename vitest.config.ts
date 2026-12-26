import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup-i18n.ts'],
    globals: false,
    // Integration tests exercise live read paths (e.g. the ECB/Frankfurter FX
    // fetch behind /api/stocks/:figi); 5s is flaky under CI network variance.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
