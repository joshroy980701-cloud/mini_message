import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.minimessage.app",
  appName: "Mini Message",
  webDir: "public",
  server: {
    url: "https://minimessage.vercel.app/",
    cleartext: false,
    allowNavigation: ["*.vercel.app"],
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
