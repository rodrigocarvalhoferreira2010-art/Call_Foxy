import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.callfoxy.app',
  appName: 'CallFoxy',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: true,
    allowNavigation: [
      'callfoxy-teste.onrender.com',
      '*.onrender.com',
      '*.firebaseapp.com',
      '*.googleapis.com',
      'accounts.google.com',
    ],
  },
  android: {
    allowMixedContent: true,
    captureInput: true,
  },
};

export default config;
