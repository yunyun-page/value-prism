import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import path from 'node:path';

const remoteApiTarget = process.env.VITE_API_PROXY_TARGET?.trim();

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ...(remoteApiTarget ? [] : [cloudflare()]),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  environments: {
    value_prism: {
      build: {
        minify: true,
        sourcemap: false,
      },
    },
  },
  build: {
    // The Cloudflare Vite plugin emits Worker source maps by default; opt out explicitly so
    // production builds never ship source maps (3+ MB) alongside the Worker bundle.
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/lightweight-charts')) return 'charts-vendor';
          if (id.includes('node_modules/lucide-react')) return 'icons-vendor';
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/react-router')
          ) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    ...(remoteApiTarget
      ? {
          proxy: {
            '/api': {
              target: remoteApiTarget,
              changeOrigin: true,
              secure: true,
            },
          },
        }
      : {}),
  },
});
