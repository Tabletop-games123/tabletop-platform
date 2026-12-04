import { fileURLToPath, URL } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET ?? 'http://localhost:3001',
        changeOrigin: true,
      },
      '/socket.io': {
        target: process.env.API_PROXY_TARGET ?? 'http://localhost:3001',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@tabletop/game-codenames/core': fileURLToPath(
        new URL('../../packages/games/codenames/src/core.ts', import.meta.url),
      ),
      '@tabletop/game-codenames': fileURLToPath(
        new URL('../../packages/games/codenames/src/index.ts', import.meta.url),
      ),
    },
  },
});
