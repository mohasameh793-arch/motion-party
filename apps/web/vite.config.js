import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Static site (GitHub Pages at /<repo>/, set by BASE). Models live in public/models.
export default defineConfig({
  base: process.env.BASE ?? '/',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173 },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  // es2019 = old smart-TV browsers (LG webOS 5/6 run Chrome 68-79), they can't parse ?. ??= etc.
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000, target: 'es2019' },
});
