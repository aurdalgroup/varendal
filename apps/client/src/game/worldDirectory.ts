import { resolveServerHttpBase, resolveServerWsUrl } from "./contentClient.js";

export type WorldStatus = "online" | "draining" | "maintenance" | "offline";

export interface WorldDirectoryItem {
  id: string;
  name: string;
  region: string;
  httpUrl: string;
  wsUrl: string;
  playersOnline: number;
  maxPlayers: number;
  status: WorldStatus;
  contentVersion: number;
  appVersion: string;
  sortOrder: number;
  pingMs: number | null;
}

const SELECTED_WORLD_KEY = "varendal_selected_world_v1";

export function getSavedWorldId(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_WORLD_KEY) || null;
  } catch {
    return null;
  }
}

export function saveSelectedWorldId(worldId: string): void {
  try {
    window.localStorage.setItem(SELECTED_WORLD_KEY, worldId);
  } catch {
    // ignore storage errors
  }
}

async function probeWorldHealth(
  w: Omit<WorldDirectoryItem, "pingMs">
): Promise<WorldDirectoryItem> {
  const started = performance.now();
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`${w.httpUrl.replace(/\/+$/, "")}/health`, {
      cache: "no-store",
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    const rtt = Math.max(1, Math.round(performance.now() - started));
    if (res.ok || res.status === 503) {
      const json = (await res.json()) as {
        playersOnline?: number;
        maxPlayers?: number;
        status?: WorldStatus;
        world?: string;
        region?: string;
        contentVersion?: number;
        appVersion?: string;
      };
      return {
        ...w,
        name: json.world || w.name,
        region: json.region || w.region,
        playersOnline: Number(json.playersOnline ?? w.playersOnline),
        maxPlayers: Number(json.maxPlayers ?? w.maxPlayers),
        status: json.status ?? (res.ok ? "online" : "draining"),
        contentVersion: Number(json.contentVersion ?? w.contentVersion),
        appVersion: json.appVersion || w.appVersion,
        pingMs: rtt,
      };
    }
    return { ...w, status: "offline", pingMs: null };
  } catch {
    return { ...w, status: "offline", pingMs: null };
  }
}

/**
 * Fetches all registered game worlds from Supabase `game_worlds` (works across 1..N worlds!)
 * with graceful fallback to the configured default World Server `/worlds` endpoint.
 * Measures live ping RTT & player count against each world's `/health` endpoint.
 */
export async function fetchWorldDirectory(): Promise<WorldDirectoryItem[]> {
  const rawWorlds: Array<Omit<WorldDirectoryItem, "pingMs">> = [];

  // 1. Try reading directly from Supabase public read-only `game_worlds` table
  const supaUrl = String(import.meta.env.VITE_SUPABASE_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  const supaKey = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "").trim();

  if (supaUrl && supaKey) {
    try {
      const res = await fetch(
        `${supaUrl}/rest/v1/game_worlds?select=*&order=sort_order.asc,name.asc`,
        {
          headers: {
            apikey: supaKey,
            Authorization: `Bearer ${supaKey}`,
          },
          cache: "no-store",
        }
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        const nowMs = Date.now();
        for (const r of rows) {
          const httpUrl = String(r.http_url ?? "").replace(/\/+$/, "");
          const wsUrl = String(r.ws_url ?? "");
          if (!httpUrl || !wsUrl) continue;
          // Ignore localhost entries when running on a remote HTTPS host (mobile/Vercel)
          const onRemote =
            window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1";
          if (onRemote && /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(httpUrl)) {
            continue;
          }
          const hbMs = Date.parse(String(r.last_heartbeat_at ?? ""));
          const stale = Number.isFinite(hbMs) && nowMs - hbMs > 90_000;
          const status = (r.status as WorldStatus) ?? "online";
          rawWorlds.push({
            id: String(r.id),
            name: String(r.name),
            region: String(r.region ?? "EU"),
            httpUrl,
            wsUrl,
            playersOnline: Number(r.players_online ?? 0),
            maxPlayers: Number(r.max_players ?? 500),
            status: stale && status === "online" ? "offline" : status,
            contentVersion: Number(r.content_version ?? 1),
            appVersion: String(r.app_version ?? "0.2.0"),
            sortOrder: Number(r.sort_order ?? 1),
          });
        }
      }
    } catch {
      // Fall through to default world endpoint
    }
  }

  // 2. Fallback to default configured World Server `/worlds` or single default entry
  if (rawWorlds.length === 0) {
    const baseHttp = resolveServerHttpBase();
    const baseWs = resolveServerWsUrl();
    try {
      const res = await fetch(`${baseHttp}/worlds`, { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as { worlds?: Array<Omit<WorldDirectoryItem, "pingMs">> };
        if (Array.isArray(json.worlds) && json.worlds.length > 0) {
          for (const w of json.worlds) {
            rawWorlds.push(w);
          }
        }
      }
    } catch {
      // Build single fallback entry
    }
    if (rawWorlds.length === 0) {
      rawWorlds.push({
        id: "eu-1",
        name: "World 1 (EU)",
        region: "EU",
        httpUrl: baseHttp,
        wsUrl: baseWs,
        playersOnline: 0,
        maxPlayers: 500,
        status: "online",
        contentVersion: 1,
        appVersion: "0.2.0",
        sortOrder: 1,
      });
    }
  }

  const probed = await Promise.all(rawWorlds.map((w) => probeWorldHealth(w)));
  probed.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  return probed;
}

export function pickInitialWorld(worlds: WorldDirectoryItem[]): WorldDirectoryItem | null {
  if (worlds.length === 0) return null;
  const savedId = getSavedWorldId();
  if (savedId) {
    const saved = worlds.find((w) => w.id === savedId && w.status === "online");
    if (saved) return saved;
  }
  return worlds.find((w) => w.status === "online") ?? worlds[0] ?? null;
}
