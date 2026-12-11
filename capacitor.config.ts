import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.localaudio.player',
  appName: 'Sonora Music Player',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
