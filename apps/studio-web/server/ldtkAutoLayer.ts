import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PNG } from "pngjs";
import type { WorldAssetDef } from "@varendal/content-schema";
import {
  AUTO_BORDER_PIECE_ORDER,
  DEFAULT_TERRAIN_BLEND_RULES,
  renderAutoBorderPiece,
  TILE_SIZE,
  type AutoBorderPieceId,
  type TileRgba,
} from "@varendal/shared";

const TILESET_UID = 50;
const TILESET_FILENAME = "varendal_terrain_autotiles.png";
const FILL_VARIANTS = 9; // cols 0..8
const TOTAL_COLS = FILL_VARIANTS + AUTO_BORDER_PIECE_ORDER.length; // 9 + 12 = 21 cols

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, "$1$1") : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Generates 9 clean 16x16 pixel-textured variants for terrain kit tiles that don't yet have
 * a forged 48x48 PNG (Snow, Water, Cave Wall, Cliff Wall, Cave Rune Path, Cave Archway).
 */
function buildProceduralFallbackVariants(asset: WorldAssetDef): TileRgba[] {
  const [br, bg, bb] = parseHexRgb(asset.swatchHex);
  const out: TileRgba[] = [];

  for (let v = 0; v < FILL_VARIANTS; v++) {
    const data = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const idx = (y * TILE_SIZE + x) * 4;
        const hash = Math.abs(((x + v * 7) * 73856093) ^ ((y + v * 13) * 19349663)) % 100;
        let r = br;
        let g = bg;
        let b = bb;

        if (asset.edgeStyle === "shore") {
          // Crisp pond water with pale horizontal pixel ripples
          const ripple = (y === 4 || y === 11) && ((x + v * 3) % 7 < 3);
          const deep = (y === 8 || y === 14) && ((x + v * 5) % 6 < 2);
          if (ripple) {
            r += 58;
            g += 74;
            b += 64;
          } else if (deep) {
            r -= 16;
            g -= 18;
            b -= 12;
          }
        } else if (asset.edgeStyle === "drift") {
          // Winter snow with subtle cool ice-blue drifts & sparkle specks
          if (hash < 12) {
            r -= 20;
            g -= 12;
            b -= 2;
          } else if (hash > 94) {
            r = 255;
            g = 255;
            b = 255;
          }
        } else if (asset.edgeStyle === "rock") {
          // Rugged cliff / cave stone face with beveled joints
          const mortar = y % 5 === 0 || (x + Math.floor(y / 5) * 3) % 7 === 0;
          if (mortar) {
            r *= 0.78;
            g *= 0.78;
            b *= 0.82;
          } else if (hash < 18) {
            r *= 1.1;
            g *= 1.1;
            b *= 1.12;
          }
        } else if (asset.edgeStyle === "curb") {
          // Carved flagstone / runic walkway
          const mortar = y % 8 === 0 || (x + Math.floor(y / 8) * 4) % 8 === 0;
          const rune = asset.id.includes("rune") && x >= 6 && x <= 9 && y >= 6 && y <= 9 && (x === 7 || y === 7);
          if (rune) {
            r = 76;
            g = 195;
            b = 255;
          } else if (mortar) {
            r *= 0.72;
            g *= 0.72;
            b *= 0.75;
          } else if (hash < 20) {
            r += 10;
            g += 10;
            b += 10;
          }
        } else {
          // Natural turf / soil dither
          if (hash < 16) {
            r *= 0.88;
            g *= 0.88;
            b *= 0.88;
          } else if (hash > 86) {
            r *= 1.12;
            g *= 1.12;
            b *= 1.1;
          }
        }

        data[idx] = clampByte(r);
        data[idx + 1] = clampByte(g);
        data[idx + 2] = clampByte(b);
        data[idx + 3] = 255;
      }
    }
    out.push({ width: TILE_SIZE, height: TILE_SIZE, data });
  }

  return out;
}

/** Loads 9 16x16 variants from a forged ground_tile PNG on disk if present, else procedural fallback */
function loadTileVariants(spritesRoot: string, asset: WorldAssetDef): TileRgba[] {
  const pngPath = join(spritesRoot, "ground_tile", asset.id, `${asset.id}.png`);
  if (!existsSync(pngPath)) {
    return buildProceduralFallbackVariants(asset);
  }
  try {
    const png = PNG.sync.read(readFileSync(pngPath));
    const cols = Math.max(1, Math.floor(png.width / TILE_SIZE));
    const rows = Math.max(1, Math.floor(png.height / TILE_SIZE));
    const extracted: TileRgba[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const data = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
        for (let py = 0; py < TILE_SIZE; py++) {
          for (let px = 0; px < TILE_SIZE; px++) {
            const si = ((r * TILE_SIZE + py) * png.width + (c * TILE_SIZE + px)) * 4;
            const di = (py * TILE_SIZE + px) * 4;
            data[di] = png.data[si]!;
            data[di + 1] = png.data[si + 1]!;
            data[di + 2] = png.data[si + 2]!;
            data[di + 3] = png.data[si + 3]!;
          }
        }
        extracted.push({ width: TILE_SIZE, height: TILE_SIZE, data });
      }
    }
    if (extracted.length === 0) return buildProceduralFallbackVariants(asset);
    const filled: TileRgba[] = [];
    for (let i = 0; i < FILL_VARIANTS; i++) {
      filled.push(extracted[i % extracted.length]!);
    }
    return filled;
  } catch {
    return buildProceduralFallbackVariants(asset);
  }
}

function blitTile(sheet: PNG, col: number, row: number, tile: TileRgba): void {
  const ox = col * TILE_SIZE;
  const oy = row * TILE_SIZE;
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const si = (y * tile.width + x) * 4;
      const di = ((oy + y) * sheet.width + (ox + x)) * 4;
      sheet.data[di] = tile.data[si]!;
      sheet.data[di + 1] = tile.data[si + 1]!;
      sheet.data[di + 2] = tile.data[si + 2]!;
      sheet.data[di + 3] = tile.data[si + 3]!;
    }
  }
}

function buildLdtkRule(params: {
  uid: number;
  pattern: number[];
  tileIds: number[];
  breakOnMatch: boolean;
}) {
  return {
    uid: params.uid,
    active: true,
    size: 3,
    tileRectsIds: params.tileIds.map((id) => [id]),
    alpha: 1,
    chance: 1,
    breakOnMatch: params.breakOnMatch,
    pattern: params.pattern,
    flipX: false,
    flipY: false,
    xModulo: 1,
    yModulo: 1,
    xOffset: 0,
    yOffset: 0,
    tileXOffset: 0,
    tileYOffset: 0,
    tileRandomXMin: 0,
    tileRandomXMax: 0,
    tileRandomYMin: 0,
    tileRandomYMax: 0,
    checker: "None",
    tileMode: "Single",
    pivotX: 0,
    pivotY: 0,
    outOfBoundsValue: null,
    invalidated: false,
    perlinActive: false,
    perlinSeed: 0,
    perlinScale: 0.2,
    perlinOctaves: 2,
  };
}

function borderPatternForPiece(v: number, piece: AutoBorderPieceId): number[] {
  const n = -v;
  switch (piece) {
    // 4 cardinal overhangs
    case "N":
      return [0, v, 0, 0, n, 0, 0, 0, 0];
    case "S":
      return [0, 0, 0, 0, n, 0, 0, v, 0];
    case "W":
      return [0, 0, 0, v, n, 0, 0, 0, 0];
    case "E":
      return [0, 0, 0, 0, n, v, 0, 0, 0];
    // 4 inner concave corner fillets (both adjacent cardinals are V)
    case "innerNW":
      return [0, v, 0, v, n, 0, 0, 0, 0];
    case "innerNE":
      return [0, v, 0, 0, n, v, 0, 0, 0];
    case "innerSW":
      return [0, 0, 0, v, n, 0, 0, v, 0];
    case "innerSE":
      return [0, 0, 0, 0, n, v, 0, v, 0];
    // 4 outer convex diagonal tufts (diagonal is V, both adjacent cardinals are NOT V)
    case "outerNW":
      return [v, n, 0, n, n, 0, 0, 0, 0];
    case "outerNE":
      return [0, n, v, 0, n, n, 0, 0, 0];
    case "outerSW":
      return [0, 0, 0, n, n, 0, v, n, 0];
    case "outerSE":
      return [0, 0, 0, 0, n, n, 0, n, v];
  }
}

export interface LdtkAutoLayerBuildResult {
  tilesetPath: string;
  tilesetWidth: number;
  tilesetHeight: number;
  terrainCount: number;
  ruleGroupCount: number;
  ruleCount: number;
}

/**
 * Bakes `content/world/varendal_terrain_autotiles.png` (9 fill variants + 12 OpenTibia transparent
 * auto-border pieces per Terrain Kit tile) and installs priority-ordered LDtk Auto-Layer rules
 * directly into `content/world/varendal.ldtk` so mappers only paint IntGrid brushes and CANNOT
 * accidentally create hard-seam terrain bugs.
 */
export function rebuildLdtkAutoLayer(params: {
  contentRoot: string;
  worldAssets: WorldAssetDef[];
}): LdtkAutoLayerBuildResult {
  const { contentRoot, worldAssets } = params;
  const worldDir = resolve(contentRoot, "world");
  const spritesRoot = resolve(contentRoot, "sprites");
  const ldtkPath = resolve(worldDir, "varendal.ldtk");
  const tilesetPath = resolve(worldDir, TILESET_FILENAME);

  const groundTiles = worldAssets
    .filter((a) => a.kind === "ground_tile" && typeof a.ldtkIntGridId === "number")
    .sort((a, b) => (a.ldtkIntGridId ?? 0) - (b.ldtkIntGridId ?? 0));

  const sheetW = TOTAL_COLS * TILE_SIZE;
  const sheetH = Math.max(1, groundTiles.length) * TILE_SIZE;
  const sheet = new PNG({ width: sheetW, height: sheetH });
  sheet.data.fill(0);

  const rowByIntGridId = new Map<number, number>();

  groundTiles.forEach((asset, rowIdx) => {
    const intGridId = asset.ldtkIntGridId!;
    rowByIntGridId.set(intGridId, rowIdx);

    const variants = loadTileVariants(spritesRoot, asset);
    for (let c = 0; c < FILL_VARIANTS; c++) {
      blitTile(sheet, c, rowIdx, variants[c]!);
    }

    const edgeStyle =
      asset.edgeStyle ?? DEFAULT_TERRAIN_BLEND_RULES[intGridId]?.edgeStyle ?? "turf";
    AUTO_BORDER_PIECE_ORDER.forEach((piece, pIdx) => {
      const overlay = renderAutoBorderPiece(variants[0]!, edgeStyle, piece);
      blitTile(sheet, FILL_VARIANTS + pIdx, rowIdx, overlay);
    });
  });

  writeFileSync(tilesetPath, PNG.sync.write(sheet));

  // Wire tileset + priority-ordered autoRuleGroups into varendal.ldtk!
  let ruleGroupCount = 0;
  let ruleCount = 0;

  if (existsSync(ldtkPath)) {
    const ldtk = JSON.parse(readFileSync(ldtkPath, "utf8")) as Record<string, any>;
    const defs = ldtk.defs ?? {};
    const tilesets: Array<Record<string, unknown>> = Array.isArray(defs.tilesets)
      ? defs.tilesets
      : [];

    const tilesetDef = {
      __cWid: TOTAL_COLS,
      __cHei: Math.max(1, groundTiles.length),
      identifier: "VarendalTerrainAutoTiles",
      uid: TILESET_UID,
      relPath: TILESET_FILENAME,
      embedAtlas: null,
      pxWid: sheetW,
      pxHei: sheetH,
      tileGridSize: TILE_SIZE,
      spacing: 0,
      padding: 0,
      tags: ["terrain", "autoborder"],
      tagsSourceEnumUid: null,
      enumTags: [],
      customData: [],
      savedSelections: [],
      cachedPixelData: null,
    };

    const existingIdx = tilesets.findIndex(
      (t) => t.uid === TILESET_UID || t.identifier === "VarendalTerrainAutoTiles"
    );
    if (existingIdx >= 0) tilesets[existingIdx] = tilesetDef;
    else tilesets.push(tilesetDef);
    defs.tilesets = tilesets;

    const terrainLayer = (defs.layers ?? []).find(
      (l: Record<string, unknown>) => l.identifier === "Terrain"
    );
    if (terrainLayer) {
      terrainLayer.tilesetDefUid = TILESET_UID;

      // Sort descending by blendPriority so highest-priority terrains render ON TOP in LDtk!
      const sortedDesc = [...groundTiles].sort((a, b) => {
        const pa = a.blendPriority ?? DEFAULT_TERRAIN_BLEND_RULES[a.ldtkIntGridId!]?.blendPriority ?? 20;
        const pb = b.blendPriority ?? DEFAULT_TERRAIN_BLEND_RULES[b.ldtkIntGridId!]?.blendPriority ?? 20;
        return pb - pa || (a.ldtkIntGridId! - b.ldtkIntGridId!);
      });

      let nextRuleUid = 5000;
      const autoRuleGroups = sortedDesc.map((asset, gIdx) => {
        const v = asset.ldtkIntGridId!;
        const row = rowByIntGridId.get(v) ?? 0;
        const prio =
          asset.blendPriority ?? DEFAULT_TERRAIN_BLEND_RULES[v]?.blendPriority ?? 20;
        const style =
          asset.edgeStyle ?? DEFAULT_TERRAIN_BLEND_RULES[v]?.edgeStyle ?? "turf";

        const fillIds: number[] = [];
        for (let c = 0; c < FILL_VARIANTS; c++) {
          fillIds.push(row * TOTAL_COLS + c);
        }

        const rules: Array<Record<string, unknown>> = [
          // Base fill for cells of THIS terrain -> breakOnMatch stops lower terrains from drawing over it!
          buildLdtkRule({
            uid: nextRuleUid++,
            pattern: [0, 0, 0, 0, v, 0, 0, 0, 0],
            tileIds: fillIds,
            breakOnMatch: true,
          }),
        ];

        // 12-Piece OpenTibia Auto-Border overlays onto any lower-priority neighbor cell!
        if (style !== "none" && style !== "shore") {
          AUTO_BORDER_PIECE_ORDER.forEach((piece, pIdx) => {
            rules.push(
              buildLdtkRule({
                uid: nextRuleUid++,
                pattern: borderPatternForPiece(v, piece),
                tileIds: [row * TOTAL_COLS + FILL_VARIANTS + pIdx],
                breakOnMatch: false,
              })
            );
          });
        }

        ruleCount += rules.length;
        return {
          uid: 4000 + gIdx,
          name: `${asset.name} (P${prio} · ${style})`,
          color: asset.swatchHex,
          icon: null,
          active: true,
          collapsed: false,
          isOptional: false,
          usesWizard: false,
          requiredBiomeValues: [],
          biomeRequirementMode: 0,
          rules,
        };
      });

      terrainLayer.autoRuleGroups = autoRuleGroups;
      ruleGroupCount = autoRuleGroups.length;
    }

    // Bind tileset reference onto every level's Terrain layer instance
    if (Array.isArray(ldtk.levels)) {
      for (const lvl of ldtk.levels) {
        for (const li of lvl.layerInstances ?? []) {
          if (li.__identifier === "Terrain") {
            li.__tilesetDefUid = TILESET_UID;
            li.__tilesetRelPath = TILESET_FILENAME;
          }
        }
      }
    }

    if (typeof ldtk.nextUid === "number" && ldtk.nextUid < 6000) {
      ldtk.nextUid = 6000;
    }

    writeFileSync(ldtkPath, JSON.stringify(ldtk, null, 2) + "\n", "utf8");
  }

  return {
    tilesetPath,
    tilesetWidth: sheetW,
    tilesetHeight: sheetH,
    terrainCount: groundTiles.length,
    ruleGroupCount,
    ruleCount,
  };
}
