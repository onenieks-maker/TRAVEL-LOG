import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.jugu.tlog',
  appName: 'T-Log',
  webDir: 'dist',
  android: {
    // The app is fully local-first (IndexedDB); it needs no cleartext/mixed content.
    allowMixedContent: false,
  },
};

export default config;
