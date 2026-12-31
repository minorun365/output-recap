import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  build: { outDir: '../dist/web', emptyOutDir: true },
  // 手元の画面から、API_ORIGIN に渡したデプロイ済みの API を呼ぶ（WAF は localhost の Origin を通す）
  server: process.env.API_ORIGIN ? { proxy: { '/api': { target: process.env.API_ORIGIN, changeOrigin: true } } } : {},
});
