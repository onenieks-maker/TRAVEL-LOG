import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Web (GitHub Pages project site): https://onenieks-maker.github.io/TRAVEL-LOG/ -> base '/TRAVEL-LOG/'
// Android (Capacitor, CAPACITOR_BUILD=1): WebView loads the bundle from a local origin -> relative base './'
const isCapacitorBuild = process.env.CAPACITOR_BUILD === '1';

export default defineConfig({
  base: isCapacitorBuild ? './' : '/TRAVEL-LOG/',
  plugins: [react()],
  build: {
    target: 'es2020',
    // Keep the initial app in a single JS request (fewer parallel asset fetches on GitHub Pages CDN);
    // heic2any stays a lazy dynamic chunk loaded only for HEIC files.
    chunkSizeWarningLimit: 1500,
  },
});
