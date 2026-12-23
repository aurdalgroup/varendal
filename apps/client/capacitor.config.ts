/**
 * Capacitor Mobile Shell Configuration (Android Google Play Internal & iOS TestFlight).
 * Landscape-locked full-screen WebView wrapping the Vite + PixiJS v8 production build (`dist/`)
 * with self-hosted OTA updates served from Vercel (`/ota/manifest.json`).
 *
 * Brand / App ID can be updated in ONE place before generating the final Play Store `.aab`
 * via CAP_APP_ID and CAP_APP_NAME (or editing the defaults below).
 */
const appId = process.env.CAP_APP_ID || "com.aurdalgroup.varendal";
const appName = process.env.CAP_APP_NAME || "Varendal";

const config = {
  appId,
  appName,
  webDir: "dist",
  backgroundColor: "#0b0e18",
  server: {
    androidScheme: "https",
    iosScheme: "https",
  },
  plugins: {
    CapacitorUpdater: {
      // Self-hosted OTA handled explicitly by `src/game/otaUpdater.ts` against Vercel `/ota/manifest.json`
      autoUpdate: false,
      statsUrl: "",
      resetWhenUpdate: true,
    },
  },
  ios: {
    contentInset: "never",
    preferredContentMode: "mobile",
    allowsLinkPreview: false,
    scrollEnabled: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
