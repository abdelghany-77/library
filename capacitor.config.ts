const config = {
  appId: 'com.waraq.reader',
  appName: 'وَرَق',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#141210',
  },
};

export default config;
