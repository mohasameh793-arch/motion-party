import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev: Vite on 5173 proxies the game socket and model files to the game server (47240).
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, proxy: { '/ws': { target: 'ws://127.0.0.1:47240', ws: true }, '/models': 'http://127.0.0.1:47240' } },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
});
