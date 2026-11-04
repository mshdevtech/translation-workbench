import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { devFs } from './dev-fs-plugin.ts';

// Port 1420 is what tauri.conf.json expects for `tauri dev`.
export default defineConfig({
  plugins: [react(), tailwindcss(), devFs()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: 'localhost' },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  // The bundle is served from disk by the desktop shell, so AG Grid's size is not a network cost.
  build: { target: 'es2022', chunkSizeWarningLimit: 3000 },
});
