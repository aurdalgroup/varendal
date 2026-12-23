import {
  CosmeticsFileSchema,
  ItemsFileSchema,
  LdtkProjectSchema,
  MonstersFileSchema,
  ResourceNodesFileSchema,
  WorldAssetsFileSchema,
  XpTableFileSchema,
  type CosmeticDef,
  type DyePalette,
  type ItemDef,
  type LdtkProject,
  type MonsterDef,
  type ResourceNodeDef,
  type WorldAssetDef,
  type XpTableFile,
} from "@varendal/content-schema";
import {
  compileLdtkWorld,
  DEFAULT_COA_XP_TABLE,
  setActiveXpTable,
  type CompiledWorld,
} from "@varendal/shared";

export interface ClientGameContent {
  contentVersion: number;
  ldtk: LdtkProject;
  xpTable: XpTableFile;
  world: CompiledWorld;
  items: ItemDef[];
  itemsById: Map<string, ItemDef>;
  dyes: DyePalette[];
  dyesById: Map<string, DyePalette>;
  cosmetics: CosmeticDef[];
  cosmeticsById: Map<string, CosmeticDef>;
  monsters: MonsterDef[];
  monstersById: Map<string, MonsterDef>;
  resourceNodes: ResourceNodeDef[];
  nodesById: Map<string, ResourceNodeDef>;
  worldAssets: WorldAssetDef[];
  worldAssetsById: Map<string, WorldAssetDef>;
}

let activeWorldHttpBase: string | null = null;
let activeWorldWsUrl: string | null = null;

export function setActiveWorldServer(httpUrl: string, wsUrl: string): void {
  activeWorldHttpBase = httpUrl.replace(/\/+$/, "");
  activeWorldWsUrl = wsUrl;
}

export function resolveServerHttpBase(): string {
  if (activeWorldHttpBase) return activeWorldHttpBase;
  const envUrl = import.meta.env.VITE_WORLD_HTTP_URL as string | undefined;
  if (envUrl) return envUrl.replace(/\/$/, "");
  // In local Vite dev (port 5173), talk directly to local world-server on :3001
  if (window.location.port === "5173") {
    return `${window.location.protocol}//${window.location.hostname}:3001`;
  }
  return "/api";
}

export function resolveServerWsUrl(): string {
  if (activeWorldWsUrl) return activeWorldWsUrl;
  const envWs = import.meta.env.VITE_WORLD_WS_URL as string | undefined;
  if (envWs) return envWs;
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  if (window.location.port === "5173") {
    return `${proto}//${window.location.hostname}:3001/ws`;
  }
  return `${proto}//${window.location.host}/ws`;
}

export async function fetchClientGameContent(explicitHttpBase?: string): Promise<ClientGameContent> {
  const base = (explicitHttpBase || resolveServerHttpBase()).replace(/\/+$/, "");
  const primary = `${base}/content`;
  const fallback = primary.startsWith("/api")
    ? `http://${window.location.hostname}:3001/content`
    : "/api/content";

  let raw: Record<string, unknown> | null = null;
  let lastErr: unknown;

  for (const url of [primary, fallback]) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        raw = (await res.json()) as Record<string, unknown>;
        break;
      }
    } catch (err) {
      lastErr = err;
    }
  }

  if (!raw) {
    throw new Error(`Could not load game content from world server: ${String(lastErr)}`);
  }

  const ldtk = LdtkProjectSchema.parse(raw.ldtk);
  const xpTable = raw.xpTable ? XpTableFileSchema.parse(raw.xpTable) : DEFAULT_COA_XP_TABLE;
  setActiveXpTable(xpTable);
  const items = ItemsFileSchema.shape.items.parse(raw.items);
  const dyes = CosmeticsFileSchema.shape.dyes.parse(raw.dyes);
  const cosmetics = CosmeticsFileSchema.shape.cosmetics.parse(raw.cosmetics);
  const monsters = MonstersFileSchema.shape.monsters.parse(raw.monsters);
  const resourceNodes = ResourceNodesFileSchema.shape.nodes.parse(raw.resourceNodes);
  const worldAssets = Array.isArray(raw.worldAssets)
    ? WorldAssetsFileSchema.shape.assets.parse(raw.worldAssets)
    : [];

  const world = compileLdtkWorld(ldtk);

  return {
    contentVersion: Number(raw.contentVersion ?? 1),
    ldtk,
    xpTable,
    world,
    items,
    itemsById: new Map(items.map((i) => [i.id, i])),
    dyes,
    dyesById: new Map(dyes.map((d) => [d.id, d])),
    cosmetics,
    cosmeticsById: new Map(cosmetics.map((c) => [c.id, c])),
    monsters,
    monstersById: new Map(monsters.map((m) => [m.id, m])),
    resourceNodes,
    nodesById: new Map(resourceNodes.map((n) => [n.id, n])),
    worldAssets,
    worldAssetsById: new Map(worldAssets.map((w) => [w.id, w])),
  };
}
