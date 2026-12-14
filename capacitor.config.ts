import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.stayaktiv.radarme",
  appName: "RADARMe",
  webDir: "dist/client",
  bundledWebRuntime: false,
  server: {
    androidScheme: "https",
  },
  android: {
    backgroundColor: "#070709",
    allowMixedContent: false,
  },
};

export default config;
