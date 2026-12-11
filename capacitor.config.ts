import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "church.keno.worship",
  appName: "Keno Worship",
  webDir: "dist",
  android: {
    allowMixedContent: false,
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
};

export default config;
