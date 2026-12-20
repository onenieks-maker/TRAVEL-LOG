import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages project site: https://onenieks-maker.github.io/TRAVEL-LOG/
export default defineConfig({
  base: '/TRAVEL-LOG/',
  plugins: [react()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          leaflet: ['leaflet'],
          zip: ['jszip'],
          exif: ['exifr'],
        },
      },
    },
  },
});
