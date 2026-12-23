import { createServer } from "node:http";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import {
  buildGridAtlasJson,
  forgePixelSprite,
  type DirectionalMode,
  type ForgeOptions,
  type SpriteArchetypeId,
} from "@varendal/asset-forge";
import {
  CosmeticsFileSchema,
  ItemDefSchema,
  ItemsFileSchema,
  MonsterDefSchema,
  MonstersFileSchema,
  WorldAssetDefSchema,
  WorldAssetsFileSchema,
  XpTableFileSchema,
  type ItemDef,
  type MonsterDef,
  type WorldAssetDef,
  type XpTableFile,
} from "@varendal/content-schema";
import { DEFAULT_COA_XP_TABLE } from "@varendal/shared";
import { VarendalSupabaseStore, loadSupabaseEnv } from "@varendal/db";
import { compileNanoBananaPrompt, SPRITE_ARCHETYPES, type MotionStyle } from "../src/archetypes.js";
import { rebuildLdtkAutoLayer } from "./ldtkAutoLayer.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../../..");
const CONTENT_ROOT = resolve(REPO_ROOT, "content");
const PALETTE_PATH = resolve(REPO_ROOT, "tools/asset-forge/palette.json");
const COSMETICS_PATH = resolve(CONTENT_ROOT, "cosmetics/cosmetics.json");
const MONSTERS_PATH = resolve(CONTENT_ROOT, "monsters/monsters.json");
const ITEMS_PATH = resolve(CONTENT_ROOT, "items/items.json");
const WORLD_ASSETS_PATH = resolve(CONTENT_ROOT, "world/world-assets.json");
const LDTK_PATH = resolve(CONTENT_ROOT, "world/varendal.ldtk");
const XP_TABLE_PATH = resolve(CONTENT_ROOT, "config/xp-table.json");
const MIGRATION_PATH = resolve(
  REPO_ROOT,
  "supabase/migrations/20261221214000_varendal_phase1_init.sql"
);
const SPRITES_OUT_ROOT = resolve(CONTENT_ROOT, "sprites");
const PORT = Number(process.env.STUDIO_API_PORT ?? 3002);
const WORLD_SERVER_HTTP = process.env.WORLD_SERVER_HTTP ?? "http://localhost:3001";

interface PaletteFile {
  name: string;
  outline: string;
  colors: string[];
}

const paletteFile = JSON.parse(readFileSync(PALETTE_PATH, "utf8")) as PaletteFile;
const cosmeticsFile = CosmeticsFileSchema.parse(JSON.parse(readFileSync(COSMETICS_PATH, "utf8")));
function readMigrationSql(): string {
  return existsSync(MIGRATION_PATH) ? readFileSync(MIGRATION_PATH, "utf8") : "";
}

const supabaseEnv = loadSupabaseEnv(REPO_ROOT);
const supabaseStore = supabaseEnv ? new VarendalSupabaseStore(supabaseEnv) : null;

// =============================================================================
// Local content/ JSON readers & writers (mirror for git + offline dev)
// =============================================================================

function readLocalXpTable(): XpTableFile {
  if (!existsSync(XP_TABLE_PATH)) return DEFAULT_COA_XP_TABLE;
  return XpTableFileSchema.parse(JSON.parse(readFileSync(XP_TABLE_PATH, "utf8")));
}

function writeLocalXpTable(table: XpTableFile): void {
  mkdirSync(dirname(XP_TABLE_PATH), { recursive: true });
  writeFileSync(XP_TABLE_PATH, JSON.stringify(table, null, 2) + "\n", "utf8");
}

function readLocalMonsters(): MonsterDef[] {
  return MonstersFileSchema.parse(JSON.parse(readFileSync(MONSTERS_PATH, "utf8"))).monsters;
}

function writeLocalMonsters(monsters: MonsterDef[]): void {
  writeFileSync(MONSTERS_PATH, JSON.stringify({ version: 1, monsters }, null, 2) + "\n", "utf8");
}

function readLocalItems(): ItemDef[] {
  return ItemsFileSchema.parse(JSON.parse(readFileSync(ITEMS_PATH, "utf8"))).items;
}

function writeLocalItems(items: ItemDef[]): void {
  writeFileSync(ITEMS_PATH, JSON.stringify({ version: 1, items }, null, 2) + "\n", "utf8");
}

function readLocalWorldAssets(): WorldAssetDef[] {
  if (!existsSync(WORLD_ASSETS_PATH)) return [];
  return WorldAssetsFileSchema.parse(JSON.parse(readFileSync(WORLD_ASSETS_PATH, "utf8"))).assets;
}

function writeLocalWorldAssets(assets: WorldAssetDef[]): void {
  mkdirSync(dirname(WORLD_ASSETS_PATH), { recursive: true });
  writeFileSync(WORLD_ASSETS_PATH, JSON.stringify({ version: 1, assets }, null, 2) + "\n", "utf8");
}

/**
 * Keeps LDtk's Terrain IntGrid value table synchronized whenever a Ground Tile is added or edited
 * in Varendal Admin, so LDtk immediately exposes new tiles & updated swatch colors for map building.
 */
function syncGroundTileToLdtk(asset: WorldAssetDef): boolean {
  if (asset.kind !== "ground_tile" || !asset.ldtkIntGridId || !existsSync(LDTK_PATH)) {
    return false;
  }
  try {
    const ldtk = JSON.parse(readFileSync(LDTK_PATH, "utf8")) as {
      defs?: {
        layers?: Array<{
          identifier?: string;
          intGridValues?: Array<{
            value: number;
            identifier: string;
            color: string;
            tile: unknown;
            groupUid: number;
          }>;
        }>;
      };
    };
    const terrainLayer = ldtk.defs?.layers?.find((l) => l.identifier === "Terrain");
    if (!terrainLayer || !Array.isArray(terrainLayer.intGridValues)) return false;

    const existing = terrainLayer.intGridValues.find((v) => v.value === asset.ldtkIntGridId);
    if (existing) {
      existing.color = asset.swatchHex;
    } else {
      const ident =
        asset.name
          .replace(/[^a-zA-Z0-9]+/g, " ")
          .trim()
          .split(/\s+/)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join("") || `Tile${asset.ldtkIntGridId}`;
      terrainLayer.intGridValues.push({
        value: asset.ldtkIntGridId,
        identifier: ident,
        color: asset.swatchHex,
        tile: null,
        groupUid: 0,
      });
      terrainLayer.intGridValues.sort((a, b) => a.value - b.value);
    }
    writeFileSync(LDTK_PATH, JSON.stringify(ldtk, null, 2) + "\n", "utf8");
    return true;
  } catch {
    return false;
  }
}

async function notifyWorldServerReload(): Promise<boolean> {
  try {
    const res = await fetch(`${WORLD_SERVER_HTTP}/admin/reload`, { method: "POST" });
    return res.ok;
  } catch {
    return false;
  }
}

// =============================================================================
// Image & Demo Artwork Utilities
// =============================================================================

function pngToDataUrl(png: PNG): string {
  return `data:image/png;base64,${PNG.sync.write(png).toString("base64")}`;
}

function dataUrlToPng(dataUrl: string): PNG {
  const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1]! : dataUrl;
  return PNG.sync.read(Buffer.from(base64, "base64"));
}

function setRect(
  png: PNG,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a = 255
) {
  for (let y = Math.floor(y0); y < Math.floor(y0 + h); y++) {
    if (y < 0 || y >= png.height) continue;
    for (let x = Math.floor(x0); x < Math.floor(x0 + w); x++) {
      if (x < 0 || x >= png.width) continue;
      const idx = (y * png.width + x) * 4;
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = a;
    }
  }
}

function fillCircle(
  png: PNG,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  r: number,
  g: number,
  b: number
) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    if (y < 0 || y >= png.height) continue;
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      if (x < 0 || x >= png.width) continue;
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) {
        const idx = (y * png.width + x) * 4;
        png.data[idx] = r;
        png.data[idx + 1] = g;
        png.data[idx + 2] = b;
        png.data[idx + 3] = 255;
      }
    }
  }
}

function buildStyleAnchorBase64(): string {
  const png = new PNG({ width: 128, height: 64 });
  setRect(png, 0, 0, 128, 64, 240, 232, 208);
  setRect(png, 10, 14, 16, 12, 37, 118, 214);
  setRect(png, 12, 26, 12, 16, 76, 195, 255);
  setRect(png, 12, 42, 4, 8, 90, 56, 34);
  setRect(png, 20, 42, 4, 8, 90, 56, 34);
  for (let i = 0; i < 16; i++) setRect(png, 38 + i, 44 - i, 4, 4, 76, 195, 255);
  setRect(png, 36, 44, 10, 3, 224, 194, 110);
  fillCircle(png, 74, 38, 10, 11, 214, 40, 40);
  setRect(png, 70, 20, 8, 8, 215, 230, 242);
  setRect(png, 71, 16, 6, 4, 168, 115, 67);
  setRect(png, 104, 42, 8, 12, 102, 64, 38);
  setRect(png, 94, 30, 28, 14, 35, 79, 38);
  setRect(png, 98, 18, 20, 14, 53, 117, 54);
  setRect(png, 102, 10, 12, 10, 81, 156, 72);
  return PNG.sync.write(png).toString("base64");
}

const STYLE_ANCHOR_B64 = buildStyleAnchorBase64();

function synthesizeDemoArtwork(
  archetypeId: SpriteArchetypeId,
  sheetCols: number,
  sheetRows: number,
  directionalMode: DirectionalMode,
  chromaHex: string,
  prompt: string
): PNG {
  const chroma =
    chromaHex === "#ff00ff" ? { r: 245, g: 18, b: 240 } : { r: 24, g: 242, b: 36 };
  const lower = prompt.toLowerCase();

  const tint =
    lower.includes("fire") || lower.includes("inferno") || lower.includes("ruby") || lower.includes("red")
      ? { dark: [130, 28, 24], mid: [218, 62, 34], hi: [255, 168, 56], glow: [255, 236, 130] }
      : lower.includes("void") || lower.includes("purple") || lower.includes("shadow") || lower.includes("amethyst")
      ? { dark: [64, 24, 105], mid: [138, 52, 224], hi: [210, 130, 255], glow: [248, 208, 255] }
      : lower.includes("emerald") || lower.includes("poison") || lower.includes("goblin") || lower.includes("forest") || lower.includes("slime")
      ? { dark: [24, 78, 38], mid: [48, 150, 72], hi: [120, 224, 118], glow: [215, 255, 195] }
      : lower.includes("gold") || lower.includes("sun") || lower.includes("desert") || lower.includes("copper")
      ? { dark: [115, 68, 18], mid: [214, 148, 28], hi: [252, 212, 74], glow: [255, 246, 186] }
      : { dark: [22, 64, 128], mid: [44, 134, 226], hi: [104, 208, 255], glow: [210, 248, 255] };

  const fillBg = (png: PNG) => {
    for (let y = 0; y < png.height; y++) {
      for (let x = 0; x < png.width; x++) {
        const i = (y * png.width + x) * 4;
        png.data[i] = Math.min(255, chroma.r + ((x * 5 + y) % 7));
        png.data[i + 1] = Math.max(0, chroma.g - ((x + y * 3) % 8));
        png.data[i + 2] = Math.min(255, chroma.b + ((x * 3) % 7));
        png.data[i + 3] = 255;
      }
    }
  };

  if (archetypeId === "ground_tile") {
    const png = new PNG({ width: 256, height: 256 });
    const isCave = lower.includes("cave") || lower.includes("dungeon") || lower.includes("stone");
    const isSand = lower.includes("sand") || lower.includes("desert");
    const isWater = lower.includes("water") || lower.includes("ocean") || lower.includes("sea");
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const i = (y * 256 + x) * 4;
        const n = Math.sin(x * 0.14) * Math.cos(y * 0.14) + Math.sin((x + y) * 0.08) * 0.5;
        const brick =
          (Math.floor(x / 32) + Math.floor(y / 32)) % 2 === 0 && x % 32 > 3 && y % 32 > 3;
        if (isWater) {
          const wave = Math.sin(y * 0.25 + Math.sin(x * 0.12) * 2) > 0.7;
          png.data[i] = wave ? 120 : 34;
          png.data[i + 1] = wave ? 210 : 122;
          png.data[i + 2] = wave ? 248 : 196;
        } else if (isSand) {
          png.data[i] = 224 + Math.round(n * 14);
          png.data[i + 1] = 186 + Math.round(n * 12);
          png.data[i + 2] = 114 + Math.round(n * 10);
        } else if (isCave) {
          png.data[i] = (brick ? 64 : 44) + Math.round(n * 8);
          png.data[i + 1] = (brick ? 72 : 50) + Math.round(n * 8);
          png.data[i + 2] = (brick ? 98 : 70) + Math.round(n * 10);
        } else {
          png.data[i] = brick ? 158 : 112;
          png.data[i + 1] = brick ? 156 : 126;
          png.data[i + 2] = brick ? 148 : 96;
        }
        png.data[i + 3] = 255;
      }
    }
    return png;
  }

  if (archetypeId === "large_structure") {
    const png = new PNG({ width: 384, height: 384 });
    fillBg(png);
    setRect(png, 260, 42, 42, 110, 96, 102, 118);
    setRect(png, 254, 38, 54, 16, 130, 138, 156);
    for (let y = 70; y < 206; y++) {
      const t = (y - 70) / 136;
      const inset = Math.round((1 - t) * 58);
      const rowCol = y % 22 < 4 ? tint.dark : y % 22 < 14 ? tint.mid : tint.hi;
      setRect(png, 44 + inset, y, 296 - inset * 2, 1, rowCol[0]!, rowCol[1]!, rowCol[2]!);
    }
    setRect(png, 40, 198, 304, 16, 110, 68, 38);
    setRect(png, 64, 214, 256, 132, 178, 168, 148);
    setRect(png, 60, 314, 264, 34, 108, 112, 126);
    setRect(png, 64, 214, 18, 132, 104, 62, 34);
    setRect(png, 302, 214, 18, 132, 104, 62, 34);
    setRect(png, 182, 214, 16, 132, 104, 62, 34);
    setRect(png, 102, 256, 56, 90, 92, 54, 28);
    setRect(png, 110, 264, 40, 78, 132, 82, 44);
    fillCircle(png, 142, 304, 5, 5, 240, 200, 72);
    setRect(png, 218, 252, 64, 54, 58, 52, 64);
    setRect(png, 226, 260, 48, 38, 255, 118, 32);
    setRect(png, 236, 270, 28, 22, 255, 228, 108);
    setRect(png, 244, 276, 12, 12, 255, 255, 220);
    setRect(png, 228, 326, 46, 18, 72, 78, 94);
    setRect(png, 236, 318, 32, 10, 128, 138, 158);
    return png;
  }

  if (archetypeId === "paperdoll_equipment") {
    const cols = Math.max(1, sheetCols);
    const png = new PNG({ width: 256 * cols, height: 256 });
    fillBg(png);
    if (cols === 1) {
      for (let i = 0; i < 150; i++) {
        setRect(png, 68 + i, 186 - i, 24, 24, tint.mid[0]!, tint.mid[1]!, tint.mid[2]!);
        setRect(png, 74 + i, 184 - i, 10, 10, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
      }
      setRect(png, 44, 158, 76, 18, 228, 188, 78);
      setRect(png, 40, 184, 34, 34, 104, 62, 36);
      return png;
    }
    for (let c = 0; c < cols; c++) {
      const cx = c * 256 + 128;
      fillCircle(png, cx, 138, 62, 58, tint.mid[0]!, tint.mid[1]!, tint.mid[2]!);
      fillCircle(png, cx, 118, 46, 34, tint.hi[0]!, tint.hi[1]!, tint.hi[2]!);
      if (c !== 1) {
        fillCircle(png, cx - 64, 92, 22, 28, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
        fillCircle(png, cx + 64, 92, 22, 28, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
      } else {
        fillCircle(png, cx - 44, 86, 26, 22, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
      }
      if (c === 0) {
        setRect(png, cx - 34, 144, 68, 36, 34, 28, 42);
        setRect(png, cx - 6, 132, 12, 46, tint.dark[0]!, tint.dark[1]!, tint.dark[2]!);
      } else if (c === 1) {
        setRect(png, cx + 12, 144, 48, 34, 34, 28, 42);
      } else {
        setRect(png, cx - 44, 156, 88, 32, tint.dark[0]!, tint.dark[1]!, tint.dark[2]!);
      }
    }
    return png;
  }

  if (archetypeId === "mob_character") {
    const cols = Math.max(1, sheetCols);
    const rows = Math.max(1, sheetRows);
    const isChicken = lower.includes("chicken") || lower.includes("rooster") || lower.includes("hen");
    const png = new PNG({ width: 256 * cols, height: 256 * rows });
    fillBg(png);

    const getDirForCell = (r: number, c: number): "down" | "up" | "left" | "right" => {
      if (directionalMode === "4dir_mirror" && rows === 3) {
        return r === 0 ? "down" : r === 1 ? "up" : "right";
      }
      if (directionalMode === "4dir_full" && rows === 4) {
        return r === 0 ? "down" : r === 1 ? "up" : r === 2 ? "left" : "right";
      }
      if (directionalMode === "4dir_mirror" && rows === 1 && cols === 3) {
        return c === 0 ? "down" : c === 1 ? "up" : "right";
      }
      return "down";
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = c * 256 + 128;
        const cy = r * 256 + 128;
        const dir = getDirForCell(r, c);
        const step = c % 2 === 1 ? 1 : 0;
        const bob = step ? -8 : 0;

        if (isChicken) {
          const lFootY = cy + 68 + (step ? -10 : 0);
          const rFootY = cy + 68 + (step ? 0 : -10);
          setRect(png, cx - 32, lFootY, 20, 24, 232, 128, 30);
          setRect(png, cx + 12, rFootY, 20, 24, 232, 128, 30);
          if (dir === "down" || dir === "up") {
            fillCircle(png, cx, cy + 16 + bob, 66, 62, 198, 174, 146);
            fillCircle(png, cx, cy + 8 + bob, 54, 52, 240, 232, 214);
            fillCircle(png, cx, cy + 28 + bob, 32, 28, 250, 248, 242);
            setRect(png, cx - 78, cy - 10 + bob, 22, 54, 248, 246, 240);
            setRect(png, cx + 56, cy - 10 + bob, 22, 54, 248, 246, 240);
            setRect(png, cx - 22, cy - 72 + bob, 44, 34, 214, 34, 34);
            if (dir === "down") {
              setRect(png, cx - 40, cy - 22 + bob, 18, 18, 20, 17, 24);
              setRect(png, cx + 22, cy - 22 + bob, 18, 18, 20, 17, 24);
              setRect(png, cx - 24, cy - 6 + bob, 48, 18, 245, 146, 24);
              setRect(png, cx - 10, cy + 12 + bob, 20, 18, 245, 146, 24);
            } else {
              fillCircle(png, cx, cy + 40 + bob, 34, 24, 250, 248, 242);
            }
          } else {
            const s = dir === "left" ? -1 : 1;
            fillCircle(png, cx - s * 8, cy + 20 + bob, 64, 52, 198, 174, 146);
            fillCircle(png, cx - s * 4, cy + 12 + bob, 54, 44, 240, 232, 214);
            fillCircle(png, cx - s * 54, cy + 4 + bob, 26, 28, 248, 244, 234);
            fillCircle(png, cx + s * 28, cy - 26 + bob, 36, 34, 244, 238, 224);
            setRect(png, cx + s * 24 - 18, cy - 72 + bob, 36, 28, 214, 34, 34);
            setRect(png, cx + s * 36 - 8, cy - 34 + bob, 16, 16, 20, 17, 24);
            setRect(png, cx + s * 64 - 14, cy - 20 + bob, 28, 18, 245, 146, 24);
          }
          continue;
        }

        setRect(png, cx - 38, cy + 62 + (step ? -12 : 0), 26, 38, 86, 56, 34);
        setRect(png, cx + 12, cy + 62 + (step ? 0 : -12), 26, 38, 86, 56, 34);
        fillCircle(png, cx, cy + 20 + bob, 58, 52, tint.dark[0]!, tint.dark[1]!, tint.dark[2]!);
        fillCircle(png, cx, cy + 10 + bob, 48, 42, tint.mid[0]!, tint.mid[1]!, tint.mid[2]!);
        fillCircle(png, cx, cy - 40 + bob, 44, 38, tint.hi[0]!, tint.hi[1]!, tint.hi[2]!);
        if (dir === "down") {
          setRect(png, cx - 22, cy - 46 + bob, 14, 14, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
          setRect(png, cx + 8, cy - 46 + bob, 14, 14, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
        } else if (dir === "up") {
          setRect(png, cx - 32, cy - 10 + bob, 64, 54, tint.dark[0]!, tint.dark[1]!, tint.dark[2]!);
        } else {
          const s = dir === "left" ? -1 : 1;
          setRect(png, cx + s * 18 - 7, cy - 46 + bob, 14, 14, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
        }
      }
    }
    return png;
  }

  // Flat Item Icon (Sword, Ore, or Potion depending on prompt)
  const png = new PNG({ width: 256, height: 256 });
  fillBg(png);
  if (lower.includes("sword") || lower.includes("blade") || lower.includes("cleaver") || lower.includes("axe")) {
    for (let i = 0; i < 140; i++) {
      setRect(png, 70 + i, 182 - i, 24, 24, tint.mid[0]!, tint.mid[1]!, tint.mid[2]!);
      setRect(png, 76 + i, 180 - i, 10, 10, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
    }
    setRect(png, 48, 156, 72, 18, 224, 184, 76);
    setRect(png, 44, 180, 32, 32, 104, 62, 36);
  } else if (lower.includes("ore") || lower.includes("crystal") || lower.includes("stone")) {
    fillCircle(png, 128, 142, 74, 58, 92, 98, 114);
    fillCircle(png, 120, 130, 56, 44, 122, 130, 148);
    setRect(png, 86, 108, 34, 26, tint.mid[0]!, tint.mid[1]!, tint.mid[2]!);
    setRect(png, 136, 126, 36, 28, tint.hi[0]!, tint.hi[1]!, tint.hi[2]!);
    setRect(png, 94, 112, 14, 10, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
  } else {
    setRect(png, 108, 34, 40, 26, 166, 114, 64);
    setRect(png, 94, 58, 68, 28, 210, 228, 242);
    fillCircle(png, 128, 152, 76, 72, 196, 218, 236);
    fillCircle(png, 128, 160, 62, 56, tint.mid[0]!, tint.mid[1]!, tint.mid[2]!);
    fillCircle(png, 112, 140, 24, 18, tint.hi[0]!, tint.hi[1]!, tint.hi[2]!);
    fillCircle(png, 102, 130, 12, 10, tint.glow[0]!, tint.glow[1]!, tint.glow[2]!);
  }
  return png;
}

const GEMINI_ASPECT_RATIOS: Array<{ label: string; ratio: number }> = [
  { label: "1:1", ratio: 1 },
  { label: "2:3", ratio: 2 / 3 },
  { label: "3:2", ratio: 3 / 2 },
  { label: "3:4", ratio: 3 / 4 },
  { label: "4:3", ratio: 4 / 3 },
  { label: "4:5", ratio: 4 / 5 },
  { label: "5:4", ratio: 5 / 4 },
  { label: "9:16", ratio: 9 / 16 },
  { label: "16:9", ratio: 16 / 9 },
  { label: "21:9", ratio: 21 / 9 },
];

function resolveGeminiAspectRatio(totalWidth: number, totalHeight: number): string {
  const target = Math.max(0.25, totalWidth) / Math.max(0.25, totalHeight);
  let best = GEMINI_ASPECT_RATIOS[0]!;
  let bestDiff = Infinity;
  for (const candidate of GEMINI_ASPECT_RATIOS) {
    const diff = Math.abs(Math.log(target / candidate.ratio));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = candidate;
    }
  }
  return best.label;
}

async function callNanoBananaApi(params: {
  apiKey: string;
  model: string;
  prompt: string;
  useStyleAnchor: boolean;
  aspectRatio?: string;
}): Promise<{ rawPngDataUrl: string; textNote?: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model
  )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const parts: Array<Record<string, unknown>> = [{ text: params.prompt }];
  if (params.useStyleAnchor) {
    parts.push({
      inlineData: { mimeType: "image/png", data: STYLE_ANCHOR_B64 },
    });
  }

  const doRequest = (includeImageConfig: boolean) =>
    fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseModalities: ["IMAGE", "TEXT"],
          ...(includeImageConfig && params.aspectRatio
            ? { imageConfig: { aspectRatio: params.aspectRatio } }
            : {}),
        },
      }),
    });

  let res = await doRequest(Boolean(params.aspectRatio));
  if (!res.ok && res.status === 400 && params.aspectRatio) {
    const firstErr = await res.text();
    if (firstErr.toLowerCase().includes("imageconfig") || firstErr.toLowerCase().includes("aspectratio")) {
      res = await doRequest(false);
    } else {
      throw new Error(`Nano Banana API error (${res.status}): ${firstErr.slice(0, 320)}`);
    }
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Nano Banana API error (${res.status}): ${errText.slice(0, 320)}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          text?: string;
          inlineData?: { mimeType?: string; data?: string };
          inline_data?: { mime_type?: string; data?: string };
        }>;
      };
    }>;
  };

  const outParts = json.candidates?.[0]?.content?.parts ?? [];
  let imageData: string | null = null;
  let mime = "image/png";
  let textNote = "";

  for (const part of outParts) {
    if (part.inlineData?.data) {
      imageData = part.inlineData.data;
      mime = part.inlineData.mimeType || "image/png";
    } else if (part.inline_data?.data) {
      imageData = part.inline_data.data;
      mime = part.inline_data.mime_type || "image/png";
    } else if (part.text) {
      textNote += part.text;
    }
  }

  if (!imageData) {
    throw new Error(`Nano Banana returned no image data. ${textNote.slice(0, 220)}`);
  }

  return { rawPngDataUrl: `data:${mime};base64,${imageData}`, textNote };
}

function readJsonBody(req: import("node:http").IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (c: Buffer) => {
      total += c.byteLength;
      if (total > 20 * 1024 * 1024) {
        rejectBody(new Error("Payload too large (>20MB)"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolveBody(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        rejectBody(err);
      }
    });
    req.on("error", rejectBody);
  });
}

function listLibraryEntries() {
  if (!existsSync(SPRITES_OUT_ROOT)) return [];
  const results: Array<Record<string, unknown>> = [];
  for (const archetypeDir of readdirSync(SPRITES_OUT_ROOT)) {
    const fullArchetype = join(SPRITES_OUT_ROOT, archetypeDir);
    if (!statSync(fullArchetype).isDirectory()) continue;
    for (const slug of readdirSync(fullArchetype)) {
      const itemDir = join(fullArchetype, slug);
      const manifestPath = join(itemDir, "manifest.json");
      const pngPath = join(itemDir, `${slug}.png`);
      if (!existsSync(manifestPath) || !existsSync(pngPath)) continue;
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
      const pngB64 = readFileSync(pngPath).toString("base64");
      results.push({
        ...manifest,
        relDir: `content/sprites/${archetypeDir}/${slug}`,
        previewDataUrl: `data:image/png;base64,${pngB64}`,
      });
    }
  }
  results.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
  return results;
}

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const sendJson = (status: number, payload: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(payload));
  };

  const url = (req.url || "/").split("?")[0]!;

  try {
    if (req.method === "GET" && url === "/api/health") {
      const sb = supabaseStore ? await supabaseStore.getStatus() : null;
      sendJson(200, {
        ok: true,
        hasEnvGeminiKey: Boolean(process.env.GEMINI_API_KEY),
        supabase: sb,
      });
      return;
    }

    // Unified Admin Bootstrap: Supabase status + XP table + Monsters + Items + Sprites + Metadata
    if (req.method === "GET" && url === "/api/admin/bootstrap") {
      const supabaseStatus = supabaseStore
        ? await supabaseStore.getStatus()
        : {
            configured: false,
            connected: false,
            schemaReady: false,
            storageReady: false,
            projectId: "",
            url: "",
          };

      let xpTable = readLocalXpTable();
      let monsters = readLocalMonsters();
      let items = readLocalItems();
      let worldAssets = readLocalWorldAssets();
      let dataSource: "supabase" | "local" = "local";

      if (supabaseStore && supabaseStatus.schemaReady) {
        const [dbXp, dbMobs, dbItems, dbWorld] = await Promise.all([
          supabaseStore.fetchXpTable(),
          supabaseStore.fetchMonsters(),
          supabaseStore.fetchItems(),
          supabaseStore.fetchWorldAssets(),
        ]);
        if (dbXp) {
          xpTable = dbXp;
          dataSource = "supabase";
        }
        if (dbMobs && dbMobs.length > 0) {
          monsters = dbMobs;
          dataSource = "supabase";
        }
        if (dbItems !== null) {
          items = dbItems;
          dataSource = "supabase";
        }
        if (dbWorld && dbWorld.length > 0) {
          worldAssets = dbWorld;
          dataSource = "supabase";
        }
      }

      sendJson(200, {
        dataSource,
        supabaseStatus,
        migrationSql: readMigrationSql(),
        xpTable,
        monsters,
        items,
        worldAssets,
        dyes: cosmeticsFile.dyes,
        palette: paletteFile,
        archetypes: SPRITE_ARCHETYPES,
        sprites: listLibraryEntries(),
        hasEnvGeminiKey: Boolean(process.env.GEMINI_API_KEY),
        styleAnchorDataUrl: `data:image/png;base64,${STYLE_ANCHOR_B64}`,
      });
      return;
    }

    // One-click Seed / Sync local Varendal config + sprites into Supabase Postgres & Storage
    if (req.method === "POST" && url === "/api/admin/supabase/seed") {
      if (!supabaseStore) {
        sendJson(400, { error: "Supabase is not configured in .env" });
        return;
      }
      const status = await supabaseStore.getStatus();
      if (!status.schemaReady) {
        sendJson(400, {
          error:
            status.error ||
            "Phase 1 tables are not ready yet. Run the SQL migration in your Supabase SQL Editor first, then click Verify & Seed.",
        });
        return;
      }

      const xpTable = readLocalXpTable();
      const monsters = readLocalMonsters();
      const items = readLocalItems();
      const worldAssets = readLocalWorldAssets();

      const [r1, r2, r3, r4, r5, r6] = await Promise.all([
        supabaseStore.saveXpTable(xpTable),
        supabaseStore.upsertMonsters(monsters),
        supabaseStore.pruneMonstersNotIn(monsters.map((m) => m.id)),
        supabaseStore.upsertItems(items),
        supabaseStore.pruneItemsNotIn(items.map((i) => i.id)),
        worldAssets.length > 0
          ? supabaseStore.upsertWorldAssets(worldAssets)
          : Promise.resolve<{ ok: boolean; error?: string }>({ ok: true }),
      ]);

      if (!r1.ok || !r2.ok || !r3.ok || !r4.ok || !r5.ok || !r6.ok) {
        sendJson(500, {
          error:
            r1.error || r2.error || r3.error || r4.error || r5.error || r6.error || "Supabase seed failed",
        });
        return;
      }

      await notifyWorldServerReload();
      const freshStatus = await supabaseStore.getStatus();
      sendJson(200, { ok: true, supabaseStatus: freshStatus });
      return;
    }

    // Save Experience Table (1..120 CoA curve + settings)
    if (req.method === "PUT" && url === "/api/admin/xp-table") {
      const body = await readJsonBody(req);
      const parsed = XpTableFileSchema.parse(body);
      writeLocalXpTable(parsed);

      let syncedSupabase = false;
      if (supabaseStore) {
        const resDb = await supabaseStore.saveXpTable(parsed);
        syncedSupabase = resDb.ok;
      }
      const reloadedWorld = await notifyWorldServerReload();
      sendJson(200, { ok: true, xpTable: parsed, syncedSupabase, reloadedWorld });
      return;
    }

    // Create or Update a Monster
    if ((req.method === "POST" || req.method === "PUT") && url.startsWith("/api/admin/monsters")) {
      const body = await readJsonBody(req);
      const monster = MonsterDefSchema.parse(body);
      const existing = readLocalMonsters();
      const idx = existing.findIndex((m) => m.id === monster.id);
      const next =
        idx >= 0
          ? existing.map((m, i) => (i === idx ? monster : m))
          : [...existing, monster];
      writeLocalMonsters(next);

      let syncedSupabase = false;
      if (supabaseStore) {
        const resDb = await supabaseStore.upsertMonsters([monster]);
        syncedSupabase = resDb.ok;
      }
      const reloadedWorld = await notifyWorldServerReload();
      sendJson(200, { ok: true, monster, monsters: next, syncedSupabase, reloadedWorld });
      return;
    }

    if (req.method === "DELETE" && url.startsWith("/api/admin/monsters/")) {
      const id = decodeURIComponent(url.slice("/api/admin/monsters/".length));
      const existing = readLocalMonsters();
      const next = existing.filter((m) => m.id !== id);
      writeLocalMonsters(next);

      let syncedSupabase = false;
      if (supabaseStore) {
        const resDb = await supabaseStore.deleteMonster(id);
        syncedSupabase = resDb.ok;
      }
      const reloadedWorld = await notifyWorldServerReload();
      sendJson(200, { ok: true, monsters: next, syncedSupabase, reloadedWorld });
      return;
    }

    // Create or Update an Item
    if ((req.method === "POST" || req.method === "PUT") && url.startsWith("/api/admin/items")) {
      const body = await readJsonBody(req);
      const item = ItemDefSchema.parse(body);
      const existing = readLocalItems();
      const idx = existing.findIndex((i) => i.id === item.id);
      const next =
        idx >= 0 ? existing.map((i, k) => (k === idx ? item : i)) : [...existing, item];
      writeLocalItems(next);

      let syncedSupabase = false;
      if (supabaseStore) {
        const resDb = await supabaseStore.upsertItems([item]);
        syncedSupabase = resDb.ok;
      }
      const reloadedWorld = await notifyWorldServerReload();
      sendJson(200, { ok: true, item, items: next, syncedSupabase, reloadedWorld });
      return;
    }

    if (req.method === "DELETE" && url.startsWith("/api/admin/items/")) {
      const id = decodeURIComponent(url.slice("/api/admin/items/".length));
      const existing = readLocalItems();
      const next = existing.filter((i) => i.id !== id);
      writeLocalItems(next);

      let syncedSupabase = false;
      if (supabaseStore) {
        const resDb = await supabaseStore.deleteItem(id);
        syncedSupabase = resDb.ok;
      }
      const reloadedWorld = await notifyWorldServerReload();
      sendJson(200, { ok: true, items: next, syncedSupabase, reloadedWorld });
      return;
    }

    // Create or Update a World Tile or Structure (syncs local JSON + LDtk IntGrid + Supabase + World Server)
    if ((req.method === "POST" || req.method === "PUT") && url.startsWith("/api/admin/world-assets")) {
      const body = await readJsonBody(req);
      const asset = WorldAssetDefSchema.parse(body);
      const existing = readLocalWorldAssets();
      const idx = existing.findIndex((a) => a.id === asset.id);
      const next =
        idx >= 0 ? existing.map((a, k) => (k === idx ? asset : a)) : [...existing, asset];
      writeLocalWorldAssets(next);

      const syncedLdtk = syncGroundTileToLdtk(asset);
      let ldtkAutoLayer = null;
      if (asset.kind === "ground_tile") {
        ldtkAutoLayer = rebuildLdtkAutoLayer({ contentRoot: CONTENT_ROOT, worldAssets: next });
      }
      let syncedSupabase = false;
      if (supabaseStore) {
        const resDb = await supabaseStore.upsertWorldAssets([asset]);
        syncedSupabase = resDb.ok;
      }
      const reloadedWorld = await notifyWorldServerReload();
      sendJson(200, {
        ok: true,
        worldAsset: asset,
        worldAssets: next,
        syncedLdtk,
        ldtkAutoLayer,
        syncedSupabase,
        reloadedWorld,
      });
      return;
    }

    // Rebuilds `content/world/varendal_terrain_autotiles.png` and LDtk Auto-Layer border rules
    if (req.method === "POST" && url === "/api/admin/ldtk/rebuild-autotiles") {
      const worldAssets = readLocalWorldAssets();
      const result = rebuildLdtkAutoLayer({ contentRoot: CONTENT_ROOT, worldAssets });
      const reloadedWorld = await notifyWorldServerReload();
      sendJson(200, { ok: true, ...result, reloadedWorld });
      return;
    }

    if (req.method === "DELETE" && url.startsWith("/api/admin/world-assets/")) {
      const id = decodeURIComponent(url.slice("/api/admin/world-assets/".length));
      const existing = readLocalWorldAssets();
      const next = existing.filter((a) => a.id !== id);
      writeLocalWorldAssets(next);

      let syncedSupabase = false;
      if (supabaseStore) {
        const resDb = await supabaseStore.deleteWorldAsset(id);
        syncedSupabase = resDb.ok;
      }
      const reloadedWorld = await notifyWorldServerReload();
      sendJson(200, { ok: true, worldAssets: next, syncedSupabase, reloadedWorld });
      return;
    }

    // Legacy /meta & /library endpoints kept cleanly for compatibility
    if (req.method === "GET" && url === "/api/meta") {
      sendJson(200, {
        palette: paletteFile,
        dyes: cosmeticsFile.dyes,
        archetypes: SPRITE_ARCHETYPES,
        hasEnvGeminiKey: Boolean(process.env.GEMINI_API_KEY),
        styleAnchorDataUrl: `data:image/png;base64,${STYLE_ANCHOR_B64}`,
      });
      return;
    }

    if (req.method === "GET" && url === "/api/library") {
      sendJson(200, { items: listLibraryEntries() });
      return;
    }

    if (req.method === "POST" && url === "/api/generate-demo") {
      const body = await readJsonBody(req);
      const archetypeId = (body.archetypeId as SpriteArchetypeId) ?? "item_icon";
      const sheetCols = Number(body.sheetCols ?? 1);
      const sheetRows = Number(body.sheetRows ?? 1);
      const directionalMode = (body.directionalMode as DirectionalMode) ?? "none";
      const motionStyle = (body.motionStyle as MotionStyle) ?? "walk";
      const chromaHex = String(body.chromaHex ?? "#00ff00");
      const prompt = String(body.prompt ?? "");
      const width = Number(body.width ?? 32);
      const height = Number(body.height ?? 32);
      const useStyleAnchor = body.useStyleAnchor !== false;

      const engineeredPrompt = compileNanoBananaPrompt({
        archetypeId,
        userPrompt: prompt,
        width,
        height,
        sheetCols,
        sheetRows,
        directionalMode,
        motionStyle,
        chromaHex,
        useStyleAnchor,
      });
      const rawPng = synthesizeDemoArtwork(
        archetypeId,
        sheetCols,
        sheetRows,
        directionalMode,
        chromaHex,
        prompt
      );
      sendJson(200, {
        rawPngDataUrl: pngToDataUrl(rawPng),
        engineeredPrompt,
        modelUsed: "demo-synthesizer",
      });
      return;
    }

    if (req.method === "POST" && url === "/api/generate-nano-banana") {
      const body = await readJsonBody(req);
      const apiKey = String(body.apiKey || process.env.GEMINI_API_KEY || "").trim();
      if (!apiKey) {
        sendJson(400, {
          error:
            "Add your Gemini API key in Settings to generate with Nano Banana, or paste/upload a sprite image.",
        });
        return;
      }
      const archetypeId = (body.archetypeId as SpriteArchetypeId) ?? "item_icon";
      const width = Number(body.width ?? 32);
      const height = Number(body.height ?? 32);
      const sheetCols = Number(body.sheetCols ?? 1);
      const sheetRows = Number(body.sheetRows ?? 1);
      const directionalMode = (body.directionalMode as DirectionalMode) ?? "none";
      const motionStyle = (body.motionStyle as MotionStyle) ?? "walk";
      const chromaHex = String(body.chromaHex ?? "#00ff00");
      const useStyleAnchor = body.useStyleAnchor !== false;
      const model = String(body.model || "gemini-nano-banana-3");
      const prompt = String(body.prompt || "");

      const engineeredPrompt = body.overrideFullPrompt
        ? String(body.overrideFullPrompt)
        : compileNanoBananaPrompt({
            archetypeId,
            userPrompt: prompt,
            width,
            height,
            sheetCols,
            sheetRows,
            directionalMode,
            motionStyle,
            chromaHex,
            useStyleAnchor,
          });

      const aspectRatio = resolveGeminiAspectRatio(sheetCols * width, sheetRows * height);
      const out = await callNanoBananaApi({
        apiKey,
        model,
        prompt: engineeredPrompt,
        useStyleAnchor,
        aspectRatio,
      });

      sendJson(200, {
        rawPngDataUrl: out.rawPngDataUrl,
        engineeredPrompt,
        modelUsed: model,
        aspectRatio,
        textNote: out.textNote,
      });
      return;
    }

    if (req.method === "POST" && url === "/api/forge") {
      const body = await readJsonBody(req);
      const rawDataUrl = String(body.rawPngDataUrl || "");
      if (!rawDataUrl) {
        sendJson(400, { error: "rawPngDataUrl is required" });
        return;
      }

      const inputPng = dataUrlToPng(rawDataUrl);
      const targetWidth = Number(body.targetWidth ?? 32);
      const targetHeight = Number(body.targetHeight ?? 32);
      const forgeOpts: ForgeOptions = {
        targetWidth,
        targetHeight,
        paletteHexes: paletteFile.colors,
        outlineHex: paletteFile.outline,
        enableOutline: body.enableOutline !== false,
        fullBleedTile: Boolean(body.fullBleedTile),
        chromaHex: (body.chromaHex as string) ?? "auto",
        chromaTolerance: Number(body.chromaTolerance ?? 0.16),
        footBaselinePadding: Number(body.footBaselinePadding ?? 2),
        verticalAlign: body.verticalAlign === "center" ? "center" : "bottom",
        sheetCols: Number(body.sheetCols ?? 1),
        sheetRows: Number(body.sheetRows ?? 1),
        directionalMode: (body.directionalMode as DirectionalMode) ?? "none",
        uniformScale: body.uniformScale !== false,
        generateDyeMask: Boolean(body.generateDyeMask),
        extractEmissive: Boolean(body.extractEmissive),
        emissiveThreshold: Number(body.emissiveThreshold ?? 0.72),
        sliceTileSize: body.sliceTileSize ? Number(body.sliceTileSize) : undefined,
        overheadSplitRow:
          body.overheadSplitRow !== undefined ? Number(body.overheadSplitRow) : undefined,
      };

      const forged = forgePixelSprite(inputPng, forgeOpts);
      const slug = String(body.slug || "forged_sprite")
        .replace(/[^a-z0-9_-]/gi, "_")
        .toLowerCase();
      const atlasJson = buildGridAtlasJson({
        slug,
        imageFileName: `${slug}.png`,
        frameWidth: targetWidth,
        frameHeight: targetHeight,
        sheetCols: forged.sheetCols,
        sheetRows: forged.sheetRows,
        directions: forged.directions,
      });

      sendJson(200, {
        forgedPngDataUrl: pngToDataUrl(forged.png),
        framesDataUrls: forged.frames.map(pngToDataUrl),
        sheetCols: forged.sheetCols,
        sheetRows: forged.sheetRows,
        directions: forged.directions ?? null,
        dyeMaskPngDataUrl: forged.dyeMaskPng ? pngToDataUrl(forged.dyeMaskPng) : null,
        emissivePngDataUrl: forged.emissivePng ? pngToDataUrl(forged.emissivePng) : null,
        structureBaseDataUrl: forged.structureBasePng
          ? pngToDataUrl(forged.structureBasePng)
          : null,
        structureOverheadDataUrl: forged.structureOverheadPng
          ? pngToDataUrl(forged.structureOverheadPng)
          : null,
        slicedTiles: forged.slicedTiles
          ? forged.slicedTiles.map((t) => ({
              col: t.col,
              row: t.row,
              isEmpty: t.isEmpty,
              dataUrl: pngToDataUrl(t.png),
            }))
          : null,
        atlasJson,
        stats: forged.stats,
      });
      return;
    }

    if (req.method === "POST" && url === "/api/save") {
      const body = await readJsonBody(req);
      const archetypeId = String(body.archetypeId || "item_icon").replace(/[^a-z0-9_-]/gi, "_");
      const slug =
        String(body.slug || "sprite_" + Date.now())
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, "_")
          .replace(/^_|_$/g, "") || "sprite";

      const targetDir = join(SPRITES_OUT_ROOT, archetypeId, slug);
      mkdirSync(targetDir, { recursive: true });

      const mainPng = dataUrlToPng(String(body.forgedPngDataUrl));
      const mainBuf = PNG.sync.write(mainPng);
      writeFileSync(join(targetDir, `${slug}.png`), mainBuf);
      const savedFiles = [`${slug}.png`];

      // Upload primary sprite to Supabase Storage `varendal-sprites` bucket!
      let storageUrl: string | null = null;
      if (supabaseStore) {
        storageUrl = await supabaseStore.uploadSpriteAsset(
          `${archetypeId}/${slug}/${slug}.png`,
          mainBuf,
          "image/png"
        );
      }

      if (body.dyeMaskPngDataUrl) {
        const dyeBuf = PNG.sync.write(dataUrlToPng(String(body.dyeMaskPngDataUrl)));
        writeFileSync(join(targetDir, `${slug}_dye_mask.png`), dyeBuf);
        savedFiles.push(`${slug}_dye_mask.png`);
      }
      if (body.emissivePngDataUrl) {
        const emBuf = PNG.sync.write(dataUrlToPng(String(body.emissivePngDataUrl)));
        writeFileSync(join(targetDir, `${slug}_emissive.png`), emBuf);
        savedFiles.push(`${slug}_emissive.png`);
      }
      if (body.structureBaseDataUrl && body.structureOverheadDataUrl) {
        writeFileSync(
          join(targetDir, `${slug}_base.png`),
          PNG.sync.write(dataUrlToPng(String(body.structureBaseDataUrl)))
        );
        writeFileSync(
          join(targetDir, `${slug}_overhead.png`),
          PNG.sync.write(dataUrlToPng(String(body.structureOverheadDataUrl)))
        );
        savedFiles.push(`${slug}_base.png`, `${slug}_overhead.png`);
      }

      if (body.atlasJson) {
        const atlasText = JSON.stringify(body.atlasJson, null, 2) + "\n";
        writeFileSync(join(targetDir, "atlas.json"), atlasText, "utf8");
        savedFiles.push("atlas.json");
        if (supabaseStore) {
          await supabaseStore.uploadSpriteAsset(
            `${archetypeId}/${slug}/atlas.json`,
            Buffer.from(atlasText, "utf8"),
            "application/json"
          );
        }
      }

      const manifest = {
        slug,
        archetypeId,
        prompt: String(body.prompt || ""),
        engineeredPrompt: String(body.engineeredPrompt || ""),
        width: mainPng.width,
        height: mainPng.height,
        frameWidth: Number(body.targetWidth ?? mainPng.width),
        frameHeight: Number(body.targetHeight ?? mainPng.height),
        sheetCols: Number(body.sheetCols ?? 1),
        sheetRows: Number(body.sheetRows ?? 1),
        directions: Array.isArray(body.directions) ? body.directions : null,
        storageUrl,
        tileGrid: body.tileGrid ?? null,
        collisionGrid: body.collisionGrid ?? null,
        overheadSplitRow: body.overheadSplitRow ?? null,
        files: savedFiles,
        createdAt: new Date().toISOString(),
      };
      const manifestText = JSON.stringify(manifest, null, 2) + "\n";
      writeFileSync(join(targetDir, "manifest.json"), manifestText, "utf8");
      savedFiles.push("manifest.json");
      if (supabaseStore) {
        await supabaseStore.uploadSpriteAsset(
          `${archetypeId}/${slug}/manifest.json`,
          Buffer.from(manifestText, "utf8"),
          "application/json"
        );
      }

      sendJson(200, {
        ok: true,
        relDir: `content/sprites/${archetypeId}/${slug}`,
        storageUrl,
        files: savedFiles,
        manifest,
      });
      return;
    }

    sendJson(404, { error: "Not found" });
  } catch (err) {
    console.error("[varendal-admin-api] error:", err);
    sendJson(500, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, () => {
  console.log(`[Varendal Admin API] running on http://localhost:${PORT}`);
  console.log(
    `[Varendal Admin API] Supabase: ${
      supabaseEnv ? `${supabaseEnv.projectId} (${supabaseEnv.url})` : "not configured"
    }`
  );
});
