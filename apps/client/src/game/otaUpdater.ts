import { BRAND_CONFIG } from "./brandConfig.js";

export interface OtaUpdateState {
  phase: "idle" | "checking" | "downloading" | "applying";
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

/**
 * Self-hosted Capacitor OTA updater (zero SaaS fees!).
 * - On Web / PWA: no-op (browser always fetches the latest deploy from Vercel).
 * - On Native Android / iOS Capacitor shell:
 *   1. Immediately calls `CapacitorUpdater.notifyAppReady()` so automatic rollback
 *      protection knows the current bundle booted cleanly.
 *   2. Fetches `${BRAND_CONFIG.otaManifestUrl}` (served by Vercel at `/ota/manifest.json`).
 *   3. If a newer version exists, downloads the ZIP bundle in the background and applies it!
 */
export async function checkAndApplyOtaUpdate(
  onStatus?: (state: OtaUpdateState) => void
): Promise<void> {
  // Detect Capacitor native runtime safely without hard-requiring native packages on Web builds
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

  if (!cap?.isNativePlatform?.()) return;
  const updater = cap.Plugins?.CapacitorUpdater;
  if (!updater) return;

  try {
    // CRITICAL: Must always be called on native boot so Capgo never rolls back a healthy update
    await updater.notifyAppReady();
  } catch {
    // ignore if plugin already notified
  }

  const manifestUrl = BRAND_CONFIG.otaManifestUrl;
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
      BRAND_CONFIG.appVersion;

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
    console.warn("[OTA] Update check skipped:", err);
    onStatus?.({ phase: "idle" });
  }
}
