declare const __VARENDAL_APP_VERSION__: string | undefined;
declare const __VARENDAL_OTA_VERSION__: string | undefined;

/**
 * Centralized brand identity so Varendal can be updated cleanly in one file across
 * Web, PWA, Android, and iOS — or overridden via VITE_* environment variables.
 */
export const BRAND_CONFIG = {
  gameTitle: (import.meta.env.VITE_GAME_TITLE as string | undefined)?.trim() || "Varendal",
  gameTagline:
    (import.meta.env.VITE_GAME_TAGLINE as string | undefined)?.trim() ||
    "2D Pixel-Art MMORPG",
  appVersion:
    (import.meta.env.VITE_APP_VERSION as string | undefined)?.trim() ||
    (typeof __VARENDAL_APP_VERSION__ === "string" ? __VARENDAL_APP_VERSION__ : "0.2.1"),
  buildOtaVersion:
    typeof __VARENDAL_OTA_VERSION__ === "string" ? __VARENDAL_OTA_VERSION__ : "dev",
  otaManifestUrl:
    (import.meta.env.VITE_OTA_MANIFEST_URL as string | undefined)?.trim() ||
    (typeof window !== "undefined" ? `${window.location.origin}/ota/manifest.json` : ""),
} as const;
