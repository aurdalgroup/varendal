import { BRAND_CONFIG } from "./brandConfig.js";

export interface OtaUpdateState {
  phase: "idle" | "checking" | "downloading" | "applying" | "ready";
  version?: string;
  message?: string;
}

interface OtaManifest {
  version: string;
  url: string;
  builtAt?: string;
  notes?: string;
}

const APPLIED_OTA_VERSION_KEY = "varendal_ota_version_v1";
const PWA_RELOAD_GUARD_KEY = "varendal_pwa_reloaded_version_v1";

/**
 * Self-hosted OTA updater for BOTH Native Capacitor (Android/iOS) AND Web/Home Screen PWAs!
 * - On Native Capacitor:
 *   1. Calls `CapacitorUpdater.notifyAppReady()` so rollback protection knows the bundle booted cleanly.
 *   2. Fetches `/ota/manifest.json` from Vercel and downloads + applies `/ota/bundle-<ver>.zip`.
 * - On Web & iOS/Android Home Screen PWAs:
 *   1. Fetches `/ota/manifest.json?t=<now>` (`no-store`) on launch, foreground resume, and periodic ticks.
 *   2. Compares `manifest.version` against `BRAND_CONFIG.buildOtaVersion` baked into the active JS bundle.
 *   3. When a new Vercel deploy is live:
 *      - On the Title Screen (`!isInGame`): seamlessly reloads straight into the new version (once, loop-guarded).
 *      - Mid-session (`isInGame`): surfaces `phase: "ready"` so the player can tap to update without losing combat state!
 */
export async function checkAndApplyOtaUpdate(
  onStatus?: (state: OtaUpdateState) => void,
  opts?: { isInGame?: boolean }
): Promise<void> {
  const cap = (window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        CapacitorUpdater?: {
          notifyAppReady: () => Promise<void>;
          current: () => Promise<{ bundle?: { version?: string } }>;
          download: (opts: { url: string; version: string }) => Promise<{ id: string; version: string }>;
          set: (bundle: { id: string }) => Promise<void>;
        };
      };
    };
  }).Capacitor;

  const isNative = Boolean(cap?.isNativePlatform?.());
  const manifestUrl = isNative
    ? BRAND_CONFIG.otaManifestUrl
    : `${window.location.origin}/ota/manifest.json`;

  if (isNative) {
    const updater = cap?.Plugins?.CapacitorUpdater;
    if (!updater) return;

    try {
      // CRITICAL: Must always be called on native boot so Capgo never rolls back a healthy update
      await updater.notifyAppReady();
    } catch {
      // ignore if plugin already notified
    }

    if (!manifestUrl) return;

    try {
      onStatus?.({ phase: "checking" });
      const res = await fetch(`${manifestUrl}${manifestUrl.includes("?") ? "&" : "?"}t=${Date.now()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        onStatus?.({ phase: "idle" });
        return;
      }
      const manifest = (await res.json()) as OtaManifest;
      if (!manifest?.version || !manifest?.url) {
        onStatus?.({ phase: "idle" });
        return;
      }

      const currentInfo = await updater.current().catch(() => null);
      const installedVersion =
        currentInfo?.bundle?.version ||
        window.localStorage.getItem(APPLIED_OTA_VERSION_KEY) ||
        BRAND_CONFIG.buildOtaVersion;

      if (manifest.version === installedVersion) {
        onStatus?.({ phase: "idle" });
        return;
      }

      const bundleUrl = manifest.url.startsWith("http")
        ? manifest.url
        : new URL(manifest.url, manifestUrl).toString();

      onStatus?.({
        phase: "downloading",
        version: manifest.version,
        message: `Downloading update ${manifest.version}...`,
      });

      const bundle = await updater.download({
        url: bundleUrl,
        version: manifest.version,
      });

      window.localStorage.setItem(APPLIED_OTA_VERSION_KEY, manifest.version);
      onStatus?.({
        phase: "applying",
        version: manifest.version,
        message: `Applying update ${manifest.version}...`,
      });

      await updater.set({ id: bundle.id });
    } catch (err) {
      console.warn("[OTA] Native update check skipped:", err);
      onStatus?.({ phase: "idle" });
    }
    return;
  }

  // Web / iOS & Android Home Screen PWA live OTA version check
  if (BRAND_CONFIG.buildOtaVersion === "dev") return;

  try {
    const res = await fetch(`${manifestUrl}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const manifest = (await res.json()) as OtaManifest;
    if (!manifest?.version) return;

    if (manifest.version === BRAND_CONFIG.buildOtaVersion) {
      return;
    }

    // Never infinite-reload if a CDN edge cache hasn't refreshed index.html yet
    const alreadyReloaded = window.sessionStorage.getItem(PWA_RELOAD_GUARD_KEY);
    if (!opts?.isInGame && alreadyReloaded !== manifest.version) {
      window.sessionStorage.setItem(PWA_RELOAD_GUARD_KEY, manifest.version);
      onStatus?.({
        phase: "applying",
        version: manifest.version,
        message: `Updating to ${manifest.version}...`,
      });
      window.location.reload();
      return;
    }

    onStatus?.({
      phase: "ready",
      version: manifest.version,
      message: `Update ${manifest.version} ready — Tap to reload`,
    });
  } catch {
    // Offline or transient network blip — ignore cleanly
  }
}

export function applyPwaUpdateNow(version?: string): void {
  if (version) {
    try {
      window.sessionStorage.setItem(PWA_RELOAD_GUARD_KEY, version);
    } catch {
      // ignore storage restrictions
    }
  }
  window.location.reload();
}
