import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.minimessage.app",
  appName: "Mini Message",
  webDir: "public",
  backgroundColor: "#0B0A10",
  server: {
    url: "https://mini-message.vercel.app",
    cleartext: false,
    allowNavigation: ["*.vercel.app"],
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 400,
      launchAutoHide: true,
      launchFadeOutDuration: 150,
      backgroundColor: "#0B0A10",
      showSpinner: false,
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
