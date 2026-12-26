import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.fsforge.rackforge3d',
  appName: 'RackForge 3D',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#11151b',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
