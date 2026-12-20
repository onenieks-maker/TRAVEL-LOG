import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages project site: https://onenieks-maker.github.io/TRAVEL-LOG/
export default defineConfig({
  base: '/TRAVEL-LOG/',
  plugins: [react()],
  build: {
    target: 'es2020',
    // Keep the initial app in a single JS request (fewer parallel asset fetches on GitHub Pages CDN);
    // heic2any stays a lazy dynamic chunk loaded only for HEIC files.
    chunkSizeWarningLimit: 1500,
  },
});
