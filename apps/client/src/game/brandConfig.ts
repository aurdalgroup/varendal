/**
 * Centralized brand, app version, and update endpoint configuration.
 * Keep ALL user-facing game branding here so renaming the game or attaching
 * a custom domain requires changing ONE place (or setting VITE_* env vars).
 */
export const BRAND_CONFIG = {
  gameTitle: (import.meta.env.VITE_GAME_TITLE as string | undefined)?.trim() || "Varendal",
  gameTagline:
    (import.meta.env.VITE_GAME_TAGLINE as string | undefined)?.trim() ||
    "2D Pixel-Art MMORPG",
  appVersion: (import.meta.env.VITE_APP_VERSION as string | undefined)?.trim() || "0.2.0",
  /**
   * Self-hosted Capacitor OTA manifest URL served by Vercel (e.g. https://play.<domain>/ota/manifest.json).
   * Empty on web dev builds; automatically set in production mobile builds.
   */
  otaManifestUrl:
    (import.meta.env.VITE_OTA_MANIFEST_URL as string | undefined)?.trim() || "",
} as const;
