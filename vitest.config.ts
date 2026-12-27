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
    // External HTTP (e.g. Frankfurter ECB FX) is stubbed in integration tests;
    // 15s guards hung promises without masking slow failures behind 30s waits.
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
