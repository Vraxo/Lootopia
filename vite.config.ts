import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: {
      '/play': { target: 'ws://127.0.0.1:4173', ws: true, changeOrigin: true },
    },
  },
  preview: { host: '0.0.0.0', allowedHosts: true },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 700 },
});
