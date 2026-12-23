import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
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
import type { VarendalSupabaseStore } from "@varendal/db";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONTENT_ROOT = resolve(__dirname, "../../../content");

export interface LoadedGameContent {
  raw: {
    ldtk: LdtkProject;
    xpTable: XpTableFile;
    items: ItemDef[];
    dyes: DyePalette[];
    cosmetics: CosmeticDef[];
    monsters: MonsterDef[];
    resourceNodes: ResourceNodeDef[];
    worldAssets: WorldAssetDef[];
  };
  world: CompiledWorld;
  itemsById: Map<string, ItemDef>;
  dyesById: Map<string, DyePalette>;
  cosmeticsById: Map<string, CosmeticDef>;
  monstersById: Map<string, MonsterDef>;
  nodesById: Map<string, ResourceNodeDef>;
  worldAssetsById: Map<string, WorldAssetDef>;
}

function readJson(relPath: string): unknown {
  const full = resolve(CONTENT_ROOT, relPath);
  return JSON.parse(readFileSync(full, "utf8"));
}

export function loadGameContent(): LoadedGameContent {
  const ldtk = LdtkProjectSchema.parse(readJson("world/varendal.ldtk"));
  const xpPath = resolve(CONTENT_ROOT, "config/xp-table.json");
  const xpTable = existsSync(xpPath)
    ? XpTableFileSchema.parse(JSON.parse(readFileSync(xpPath, "utf8")))
    : DEFAULT_COA_XP_TABLE;
  setActiveXpTable(xpTable);

  const itemsFile = ItemsFileSchema.parse(readJson("items/items.json"));
  const cosmeticsFile = CosmeticsFileSchema.parse(readJson("cosmetics/cosmetics.json"));
  const monstersFile = MonstersFileSchema.parse(readJson("monsters/monsters.json"));
  const nodesFile = ResourceNodesFileSchema.parse(readJson("resources/nodes.json"));
  const worldAssetsPath = resolve(CONTENT_ROOT, "world/world-assets.json");
  const worldAssetsFile = existsSync(worldAssetsPath)
    ? WorldAssetsFileSchema.parse(JSON.parse(readFileSync(worldAssetsPath, "utf8")))
    : { version: 1, assets: [] as WorldAssetDef[] };

  const world = compileLdtkWorld(ldtk);

  return {
    raw: {
      ldtk,
      xpTable,
      items: itemsFile.items,
      dyes: cosmeticsFile.dyes,
      cosmetics: cosmeticsFile.cosmetics,
      monsters: monstersFile.monsters,
      resourceNodes: nodesFile.nodes,
      worldAssets: worldAssetsFile.assets,
    },
    world,
    itemsById: new Map(itemsFile.items.map((i) => [i.id, i])),
    dyesById: new Map(cosmeticsFile.dyes.map((d) => [d.id, d])),
    cosmeticsById: new Map(cosmeticsFile.cosmetics.map((c) => [c.id, c])),
    monstersById: new Map(monstersFile.monsters.map((m) => [m.id, m])),
    nodesById: new Map(nodesFile.nodes.map((n) => [n.id, n])),
    worldAssetsById: new Map(worldAssetsFile.assets.map((w) => [w.id, w])),
  };
}

/**
 * Loads game configuration from Supabase Postgres when Phase 1 tables are populated,
 * falling back cleanly to local content/ JSON files for offline dev.
 */
export async function loadGameContentWithSupabase(
  store: VarendalSupabaseStore | null
): Promise<{ content: LoadedGameContent; source: "supabase" | "local" }> {
  const local = loadGameContent();
  if (!store) return { content: local, source: "local" };

  try {
    const [dbXp, dbMonsters, dbItems, dbWorldAssets] = await Promise.all([
      store.fetchXpTable(),
      store.fetchMonsters(),
      store.fetchItems(),
      store.fetchWorldAssets(),
    ]);

    if (!dbXp && !dbMonsters && !dbItems && !dbWorldAssets) {
      return { content: local, source: "local" };
    }

    const xpTable = dbXp ? XpTableFileSchema.parse(dbXp) : local.raw.xpTable;
    setActiveXpTable(xpTable);

    const monsters = dbMonsters
      ? MonstersFileSchema.shape.monsters.parse(dbMonsters)
      : local.raw.monsters;
    const items = dbItems ? ItemsFileSchema.shape.items.parse(dbItems) : local.raw.items;
    const worldAssets = dbWorldAssets
      ? WorldAssetsFileSchema.shape.assets.parse(dbWorldAssets)
      : local.raw.worldAssets;

    return {
      source: "supabase",
      content: {
        raw: {
          ...local.raw,
          xpTable,
          monsters,
          items,
          worldAssets,
        },
        world: local.world,
        itemsById: new Map(items.map((i) => [i.id, i])),
        dyesById: local.dyesById,
        cosmeticsById: local.cosmeticsById,
        monstersById: new Map(monsters.map((m) => [m.id, m])),
        nodesById: local.nodesById,
        worldAssetsById: new Map(worldAssets.map((w) => [w.id, w])),
      },
    };
  } catch {
    return { content: local, source: "local" };
  }
}
