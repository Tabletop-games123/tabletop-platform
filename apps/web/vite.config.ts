import { fileURLToPath, URL } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  const apiTarget = process.env.API_PROXY_TARGET ?? process.env.VITE_API_ORIGIN ?? 'http://127.0.0.1:3001';
  return {
    plugins: [react()],
    ...(mode !== 'frontend'
      ? {
          server: {
            proxy: {
              '/api': { target: apiTarget, changeOrigin: true },
              '/socket.io': { target: apiTarget, changeOrigin: true, ws: true },
            },
          },
        }
      : {}),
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
  };
});
