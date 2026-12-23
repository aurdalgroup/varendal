import type { TerrainEdgeStyle } from "@varendal/content-schema";
import { TILE_SIZE, TileType } from "./constants.js";

/** Pure platform-agnostic RGBA pixel buffer (works identically in Browser Canvas & Node PNG) */
export interface TileRgba {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface TerrainBlendRule {
  tileId: number;
  blendPriority: number;
  edgeStyle: TerrainEdgeStyle;
}

/**
 * Canonical OpenTibia / CoA Terrain Z-Priority Stack:
 *   Water (0, recessed basin with scalloped pebble bank + white foam)
 *   < Autumn Dirt / Cave Floor (20)
 *   < Cave Archway (28)
 *   < Village Cobblestone / Gravel Road (26 — feathered gravel path with grass softly creeping onto edges!)
 *   < Glade Grass (30 — lush bright meadow grass feathering organically into dirt & gravel roads!)
 *   < Cave Rune Paving (32 — carved stone walkway)
 *   < Snow Ridge (45 — soft pillowy winter snowdrifts)
 *   < Cliff Wall (60) / Cave Wall (65)
 */
export const DEFAULT_TERRAIN_BLEND_RULES: Record<number, TerrainBlendRule> = {
  [TileType.Water]: { tileId: TileType.Water, blendPriority: 0, edgeStyle: "shore" },
  [TileType.SwampWater]: { tileId: TileType.SwampWater, blendPriority: 0, edgeStyle: "shore" },
  [TileType.Sand]: { tileId: TileType.Sand, blendPriority: 16, edgeStyle: "soil" },
  [TileType.DirtAutumn]: { tileId: TileType.DirtAutumn, blendPriority: 20, edgeStyle: "soil" },
  [TileType.CaveFloor]: { tileId: TileType.CaveFloor, blendPriority: 20, edgeStyle: "rock" },
  [TileType.WastelandSoil]: { tileId: TileType.WastelandSoil, blendPriority: 22, edgeStyle: "soil" },
  [TileType.SwampGround]: { tileId: TileType.SwampGround, blendPriority: 23, edgeStyle: "turf" },
  [TileType.HighlandRock]: { tileId: TileType.HighlandRock, blendPriority: 24, edgeStyle: "soil" },
  [TileType.CobblePath]: { tileId: TileType.CobblePath, blendPriority: 26, edgeStyle: "curb" },
  [TileType.MountainMoss]: { tileId: TileType.MountainMoss, blendPriority: 28, edgeStyle: "turf" },
  [TileType.CaveArchway]: { tileId: TileType.CaveArchway, blendPriority: 28, edgeStyle: "curb" },
  [TileType.Grass]: { tileId: TileType.Grass, blendPriority: 30, edgeStyle: "turf" },
  [TileType.CaveRunePath]: { tileId: TileType.CaveRunePath, blendPriority: 32, edgeStyle: "curb" },
  [TileType.TownPlaza]: { tileId: TileType.TownPlaza, blendPriority: 34, edgeStyle: "curb" },
  [TileType.WoodFloor]: { tileId: TileType.WoodFloor, blendPriority: 36, edgeStyle: "curb" },
  [TileType.Snow]: { tileId: TileType.Snow, blendPriority: 45, edgeStyle: "drift" },
  [TileType.WoodWall]: { tileId: TileType.WoodWall, blendPriority: 55, edgeStyle: "none" },
  [TileType.StoneWall]: { tileId: TileType.StoneWall, blendPriority: 56, edgeStyle: "none" },
  [TileType.CliffWall]: { tileId: TileType.CliffWall, blendPriority: 60, edgeStyle: "rock" },
  [TileType.CaveWall]: { tileId: TileType.CaveWall, blendPriority: 65, edgeStyle: "rock" },
};

export type AutoBorderPieceId =
  | "N"
  | "S"
  | "W"
  | "E"
  | "innerNW"
  | "innerNE"
  | "innerSW"
  | "innerSE"
  | "outerNW"
  | "outerNE"
  | "outerSW"
  | "outerSE";

export const AUTO_BORDER_PIECE_ORDER: readonly AutoBorderPieceId[] = [
  "N",
  "S",
  "W",
  "E",
  "innerNW",
  "innerNE",
  "innerSW",
  "innerSE",
  "outerNW",
  "outerNE",
  "outerSW",
  "outerSE",
] as const;

/** Deterministic tile-variant hash shared between Client, Admin Preview, and LDtk exporter */
export function tileVariantHash(tx: number, ty: number, variantCount: number): number {
  if (variantCount <= 1) return 0;
  // 3x3 (9-tile) seamless 48x48 forged terrain sheets align continuously across the grid
  // so cobblestone courses, meadow dappling, and floorboards NEVER show 16x16 square seams!
  if (variantCount === 9) {
    const rx = ((tx % 3) + 3) % 3;
    const ry = ((ty % 3) + 3) % 3;
    return ry * 3 + rx;
  }
  return Math.abs((tx * 73856093) ^ (ty * 19349663)) % variantCount;
}

/** Deterministic world-pixel hash in [0, 99] for organic feathered blades & scattered gravel pebbles */
function worldPixelNoise(wx: number, wy: number, salt = 0): number {
  let h = (Math.imul(wx | 0, 374761393) + Math.imul(wy | 0, 668265263) + Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) % 100;
}

/** C0-continuous smoothstep world-space value noise in [0, 1] for seamless organic curves across tile edges */
function smoothWorldNoise(wx: number, wy: number, period: number, salt: number): number {
  const gx = Math.floor(wx / period);
  const gy = Math.floor(wy / period);
  const fx = (wx - gx * period) / period;
  const fy = (wy - gy * period) / period;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = worldPixelNoise(gx, gy, salt) / 100;
  const n10 = worldPixelNoise(gx + 1, gy, salt) / 100;
  const n01 = worldPixelNoise(gx, gy + 1, salt) / 100;
  const n11 = worldPixelNoise(gx + 1, gy + 1, salt) / 100;
  const top = n00 + (n10 - n00) * sx;
  const bot = n01 + (n11 - n01) * sx;
  return top + (bot - top) * sy;
}

function isWaterLikeTile(tileId: number): boolean {
  return tileId === TileType.Water || tileId === TileType.SwampWater;
}

/** True for flat natural/paved ground terrains that flow together via continuous organic bilinear curves */
function isOrganicGroundTile(tileId: number): boolean {
  return (
    tileId !== TileType.Void &&
    tileId !== TileType.Water &&
    tileId !== TileType.SwampWater &&
    tileId !== TileType.WoodFloor &&
    tileId !== TileType.WoodWall &&
    tileId !== TileType.StoneWall &&
    tileId !== TileType.CliffWall &&
    tileId !== TileType.CaveWall
  );
}

/**
 * Hand-crafted 16px cardinal overhang depth profiles per edge style.
 * CRITICAL SEAM INVARIANT: profile[0] === profile[15] across ALL variants of a style so
 * adjacent cardinal border tiles join seamlessly with zero staircase step at tile edges!
 */
const EDGE_PROFILES: Record<Exclude<TerrainEdgeStyle, "none" | "shore">, readonly (readonly number[])[]> = {
  // CoA lush fuzzy meadow grass overhang (sweeping 3..7px scalloped waves + 5px feathery blade/leaf scatter!)
  turf: [
    [4, 5, 6, 7, 6, 4, 3, 4, 6, 7, 6, 5, 4, 5, 5, 4],
    [4, 4, 5, 6, 5, 3, 4, 6, 7, 6, 4, 3, 5, 6, 5, 4],
    [4, 6, 7, 5, 4, 5, 6, 7, 5, 4, 3, 5, 6, 5, 4, 4],
  ],
  // Soft organic earthy soil/mud overhang (sweeping 3..6px curves!)
  soil: [
    [4, 5, 6, 5, 4, 3, 4, 6, 6, 5, 4, 3, 5, 6, 5, 4],
    [4, 4, 5, 6, 6, 5, 3, 4, 5, 6, 5, 4, 4, 5, 4, 4],
    [4, 5, 4, 3, 5, 6, 6, 4, 3, 5, 6, 5, 4, 5, 5, 4],
  ],
  // CoA smooth rounded cobblestone ribbon lobes (large curved 4..7px stone contours, zero square steps!)
  curb: [
    [4, 5, 6, 6, 5, 4, 5, 6, 7, 6, 5, 4, 5, 6, 5, 4],
    [4, 4, 5, 6, 7, 6, 4, 4, 5, 6, 6, 5, 4, 5, 5, 4],
    [4, 5, 5, 4, 5, 6, 7, 6, 5, 4, 5, 6, 6, 5, 4, 4],
  ],
  // Soft pillowy winter snowdrift lip (sweeping 4..7px rounded snow banks)
  drift: [
    [4, 5, 6, 7, 6, 5, 4, 5, 6, 7, 6, 5, 5, 4, 4, 4],
    [4, 4, 5, 6, 6, 7, 6, 5, 4, 5, 6, 7, 6, 5, 4, 4],
    [4, 5, 6, 5, 6, 7, 6, 5, 6, 7, 5, 4, 5, 5, 4, 4],
  ],
  // Rugged craggy cliff / cavern stone ledge (ends locked at 3px)
  rock: [
    [3, 4, 4, 3, 4, 5, 4, 3, 3, 4, 5, 4, 4, 3, 3, 3],
    [3, 3, 4, 5, 4, 3, 4, 4, 5, 4, 3, 3, 4, 4, 3, 3],
    [3, 4, 3, 4, 5, 4, 3, 4, 4, 3, 4, 5, 4, 3, 4, 3],
  ],
};

interface StyleMetrics {
  outerRadius: number;
  innerRadius: number;
  /** True for flat CoA ground transitions (turf, soil, gravel curb, snow drift) that feather organically instead of drawing hard dark walls */
  feathered: boolean;
  /** How many pixels outside the solid overhang detached pixel blades/pebbles scatter (0..6) */
  featherReach: number;
  /** Subtle organic tint on outer solid pixels (1.0 = none; <1 slightly deeper tone) */
  rimDarken: number;
  /** Contact shadow directly south of solid overhang (1.0 = flat ground, no dark seam!) */
  shadowDarkenBottom: number;
  shadowDarkenSide: number;
  rimBlendHex?: [number, number, number, number];
  shadowBlendHex?: [number, number, number, number];
}

const STYLE_METRICS: Record<Exclude<TerrainEdgeStyle, "none" | "shore">, StyleMetrics> = {
  // CoA Grass -> Dirt / Cobble: lush fuzzy feathered grass blades & leafy green clusters stepping 5px out!
  turf: {
    outerRadius: 5.6,
    innerRadius: 11.2,
    feathered: true,
    featherReach: 5,
    rimDarken: 0.94,
    shadowDarkenBottom: 0.97,
    shadowDarkenSide: 0.99,
  },
  // Smooth organic dirt / mud / wasteland / sand feathering
  soil: {
    outerRadius: 5.2,
    innerRadius: 10.6,
    feathered: true,
    featherReach: 4,
    rimDarken: 0.96,
    shadowDarkenBottom: 0.97,
    shadowDarkenSide: 0.99,
  },
  // CoA Cobblestone Ribbon: large sweeping curved stone lobes + scattered smooth rounded cobble stones!
  curb: {
    outerRadius: 5.8,
    innerRadius: 11.4,
    feathered: true,
    featherReach: 4,
    rimDarken: 0.92,
    shadowDarkenBottom: 0.93,
    shadowDarkenSide: 0.96,
  },
  // CoA Snow drift: broad pillowy snowbanks + crisp pale ice-blue frost edge + scattered snow flecks
  drift: {
    outerRadius: 5.6,
    innerRadius: 11.0,
    feathered: true,
    featherReach: 3,
    rimDarken: 0.98,
    shadowDarkenBottom: 0.94,
    shadowDarkenSide: 0.96,
    rimBlendHex: [194, 222, 244, 0.36],
    shadowBlendHex: [130, 162, 196, 0.14],
  },
  // 3D cliffs & cavern walls keep strong crisp rock rim + cast floor shadow!
  rock: {
    outerRadius: 3.8,
    innerRadius: 7.4,
    feathered: false,
    featherReach: 0,
    rimDarken: 0.62,
    shadowDarkenBottom: 0.7,
    shadowDarkenSide: 0.8,
  },
};

export interface NeighborMask8 {
  n: boolean;
  s: boolean;
  w: boolean;
  e: boolean;
  nw: boolean;
  ne: boolean;
  sw: boolean;
  se: boolean;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Computes a continuous pixel distance field `distOut[y*16 + x]` from the overlapping terrain edge:
 *   <= 0  : inside the solid scalloped overhang body
 *   1..N  : N pixels outside the overhang (drives feathered grass blades, pebbles, AND CoA water banks/foam!)
 */
function buildEdgeDistanceField(
  nb: NeighborMask8,
  style: Exclude<TerrainEdgeStyle, "none" | "shore">,
  tx: number,
  ty: number
): Float32Array {
  const dist = new Float32Array(TILE_SIZE * TILE_SIZE);
  dist.fill(99);

  const profiles = EDGE_PROFILES[style];
  const metrics = STYLE_METRICS[style];

  const profN = profiles[Math.abs((tx * 37) ^ (ty * 17)) % profiles.length]!;
  const profS = profiles[Math.abs((tx * 53) ^ ((ty + 1) * 19)) % profiles.length]!;
  const profW = profiles[Math.abs((tx * 29) ^ (ty * 43)) % profiles.length]!;
  const profE = profiles[Math.abs(((tx + 1) * 31) ^ (ty * 41)) % profiles.length]!;

  const rOut = metrics.outerRadius;
  const rIn = metrics.innerRadius;

  for (let y = 0; y < TILE_SIZE; y++) {
    const dN = y;
    const dS = TILE_SIZE - 1 - y;
    for (let x = 0; x < TILE_SIZE; x++) {
      const dW = x;
      const dE = TILE_SIZE - 1 - x;
      let d = 99;

      // 1. Cardinal edges
      if (nb.n) d = Math.min(d, dN - (profN[x]! - 1));
      if (nb.s) d = Math.min(d, dS - (profS[x]! - 1));
      if (nb.w) d = Math.min(d, dW - (profW[y]! - 1));
      if (nb.e) d = Math.min(d, dE - (profE[y]! - 1));

      // 2. Concave inner fillets (sweeping organic rounded curves!)
      const jitter =
        style === "drift"
          ? 0
          : (worldPixelNoise(tx * TILE_SIZE + x, ty * TILE_SIZE + y, 7) < 35 ? 0.65 : -0.2);

      if (nb.n && nb.w) d = Math.min(d, Math.hypot(dW + 0.5, dN + 0.5) - (rIn + jitter));
      if (nb.n && nb.e) d = Math.min(d, Math.hypot(dE + 0.5, dN + 0.5) - (rIn + jitter));
      if (nb.s && nb.w) d = Math.min(d, Math.hypot(dW + 0.5, dS + 0.5) - (rIn + jitter));
      if (nb.s && nb.e) d = Math.min(d, Math.hypot(dE + 0.5, dS + 0.5) - (rIn + jitter));

      // 3. Convex outer diagonal corners
      if (nb.nw && !nb.n && !nb.w) d = Math.min(d, Math.hypot(dW + 0.5, dN + 0.5) - rOut);
      if (nb.ne && !nb.n && !nb.e) d = Math.min(d, Math.hypot(dE + 0.5, dN + 0.5) - rOut);
      if (nb.sw && !nb.s && !nb.w) d = Math.min(d, Math.hypot(dW + 0.5, dS + 0.5) - rOut);
      if (nb.se && !nb.s && !nb.e) d = Math.min(d, Math.hypot(dE + 0.5, dS + 0.5) - rOut);

      dist[y * TILE_SIZE + x] = d;
    }
  }

  return dist;
}

/**
 * Composites CoA-authentic feathered terrain overhangs OR luminous scalloped pond shorelines!
 */
function applyFeatheredComposite(
  out: Uint8ClampedArray,
  hiTile: TileRgba,
  dist: Float32Array,
  style: Exclude<TerrainEdgeStyle, "none" | "shore">,
  isOverWater: boolean,
  overlayOnly: boolean,
  tx: number,
  ty: number,
  isToxicSwamp = false
): void {
  const metrics = STYLE_METRICS[style];

  // =========================================================================
  // CASE 1: CoA Luminous Turquoise Pond Shoreline OR Toxic Emerald Swamp Bank!
  // =========================================================================
  if (isOverWater) {
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const d = dist[y * TILE_SIZE + x]!;
        if (d > 5.2) continue;

        const wx = tx * TILE_SIZE + x;
        const wy = ty * TILE_SIZE + y;
        const n = worldPixelNoise(wx, wy, 19);
        const idx = (y * TILE_SIZE + x) * 4;

        // 1. Innermost land edge (d <= -1.2): land grass/dirt/snow feathers softly into the bank
        if (d <= -1.2) {
          const sx = x % hiTile.width;
          const sy = y % hiTile.height;
          const sIdx = (sy * hiTile.width + sx) * 4;
          out[idx] = hiTile.data[sIdx]!;
          out[idx + 1] = hiTile.data[sIdx + 1]!;
          out[idx + 2] = hiTile.data[sIdx + 2]!;
          out[idx + 3] = 255;
          continue;
        }

        // 2. Stepped rounded pebble/earthen bank rim (d in (-1.2 .. 1.6])
        if (d <= 1.6) {
          const stoneStep = ((wx >> 1) + (wy >> 1)) % 3;
          const isOuterRim = d > 0.7;
          if (isToxicSwamp) {
            // Damp mossy bog-peat shoreline bank (#4d5c33 -> #3c4527 -> #2c331e)
            let br = isOuterRim ? 52 : stoneStep === 0 ? 78 : 66;
            let bg = isOuterRim ? 62 : stoneStep === 0 ? 94 : 80;
            let bb = isOuterRim ? 36 : stoneStep === 0 ? 52 : 44;
            if (d <= 0.1 && n < 44) {
              const sIdx = ((y % hiTile.height) * hiTile.width + (x % hiTile.width)) * 4;
              br = hiTile.data[sIdx]!;
              bg = hiTile.data[sIdx + 1]!;
              bb = hiTile.data[sIdx + 2]!;
            }
            out[idx] = br;
            out[idx + 1] = bg;
            out[idx + 2] = bb;
            out[idx + 3] = 255;
          } else if (style === "drift") {
            // Icy snow shoreline rim
            out[idx] = isOuterRim ? 156 : 206;
            out[idx + 1] = isOuterRim ? 186 : 228;
            out[idx + 2] = isOuterRim ? 212 : 244;
            out[idx + 3] = 255;
          } else {
            // Warm CoA scalloped dirt/pebble shoreline bank (#9a7055 -> #7b553f -> #5e3f2f)
            let br = isOuterRim ? 112 : stoneStep === 0 ? 156 : 140;
            let bg = isOuterRim ? 79 : stoneStep === 0 ? 114 : 100;
            let bb = isOuterRim ? 60 : stoneStep === 0 ? 86 : 75;
            // Tiny green turf flecks occasionally cresting the upper edge
            if (style === "turf" && d <= -0.1 && n < 38) {
              const sIdx = ((y % hiTile.height) * hiTile.width + (x % hiTile.width)) * 4;
              br = hiTile.data[sIdx]!;
              bg = hiTile.data[sIdx + 1]!;
              bb = hiTile.data[sIdx + 2]!;
            }
            out[idx] = br;
            out[idx + 1] = bg;
            out[idx + 2] = bb;
            out[idx + 3] = 255;
          }
          continue;
        }

        // 3. Crisp luminous water foam (ocean white-cyan OR poisonous glowing chartreuse algae scum!)
        if (d <= 2.95) {
          const isBrightFoam = d <= 2.35 || n < 56;
          if (isBrightFoam) {
            if (isToxicSwamp) {
              const fr = d <= 2.25 ? 142 : 88;
              const fg = d <= 2.25 ? 236 : 186;
              const fb = d <= 2.25 ? 76 : 62;
              if (overlayOnly) {
                out[idx] = fr;
                out[idx + 1] = fg;
                out[idx + 2] = fb;
                out[idx + 3] = d <= 2.25 ? 212 : 136;
              } else {
                const mix = d <= 2.25 ? 0.78 : 0.48;
                out[idx] = clampByte(out[idx]! * (1 - mix) + fr * mix);
                out[idx + 1] = clampByte(out[idx + 1]! * (1 - mix) + fg * mix);
                out[idx + 2] = clampByte(out[idx + 2]! * (1 - mix) + fb * mix);
              }
            } else if (overlayOnly) {
              out[idx] = d <= 2.25 ? 230 : 186;
              out[idx + 1] = d <= 2.25 ? 248 : 234;
              out[idx + 2] = 253;
              out[idx + 3] = d <= 2.25 ? 228 : 152;
            } else {
              const mix = d <= 2.25 ? 0.85 : 0.52;
              out[idx] = clampByte(out[idx]! * (1 - mix) + 232 * mix);
              out[idx + 1] = clampByte(out[idx + 1]! * (1 - mix) + 248 * mix);
              out[idx + 2] = clampByte(out[idx + 2]! * (1 - mix) + 254 * mix);
            }
          }
          continue;
        }

        // 4. Soft shallow water shimmer band (d in (2.95 .. 4.6])
        if (d <= 4.5 && n < 64) {
          const sr = isToxicSwamp ? 96 : 152;
          const sg = isToxicSwamp ? 204 : 226;
          const sb = isToxicSwamp ? 68 : 244;
          if (overlayOnly) {
            out[idx] = sr;
            out[idx + 1] = sg;
            out[idx + 2] = sb;
            out[idx + 3] = isToxicSwamp ? 72 : 68;
          } else {
            out[idx] = clampByte(out[idx]! * 0.78 + sr * 0.22);
            out[idx + 1] = clampByte(out[idx + 1]! * 0.78 + sg * 0.22);
            out[idx + 2] = clampByte(out[idx + 2]! * 0.78 + sb * 0.22);
          }
        }
      }
    }
    return;
  }

  // =========================================================================
  // CASE 2: CoA Feathered Organic Ground-to-Ground Transitions & 3D Rock Ledges
  // =========================================================================
  const solidMask = new Uint8Array(TILE_SIZE * TILE_SIZE);

  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const d = dist[y * TILE_SIZE + x]!;
      const wx = tx * TILE_SIZE + x;
      const wy = ty * TILE_SIZE + y;

      let covered = d <= 0;
      let isDetachedSpeck = false;

      // CoA Feathered Pixel-Blade / Leafy Tuft / Rounded Cobble-Stone Scatter outside the solid lobe!
      if (!covered && metrics.feathered && d > 0 && d <= metrics.featherReach) {
        const salt = style === "turf" ? 31 : style === "curb" ? 59 : 73;
        const n = worldPixelNoise(wx, wy, salt);
        // Generous fuzzy organic scatter (more lush blades & rounded cobbles extending up to 5px!)
        const threshold =
          d <= 1.15 ? 74 : d <= 2.15 ? 48 : d <= 3.15 ? 26 : d <= 4.15 ? 12 : 5;

        // Form organic 2–3px leafy tufts (turf) & rounded smooth stone pebbles (curb) instead of single noisy dots!
        const nLeft = worldPixelNoise(wx - 1, wy, salt);
        const nUp = worldPixelNoise(wx, wy - 1, salt);
        const clusterBoost =
          n < threshold ||
          (d <= 3.1 && nLeft < threshold * 0.68 && n < threshold + 24) ||
          (style === "turf" && d <= 2.6 && nUp < threshold * 0.55 && n < threshold + 20);
        if (clusterBoost) {
          covered = true;
          isDetachedSpeck = true;
        }
      }

      if (covered) {
        solidMask[y * TILE_SIZE + x] = isDetachedSpeck ? 2 : 1;
      }
    }
  }

  const isCovered = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= TILE_SIZE || y >= TILE_SIZE) return true;
    return solidMask[y * TILE_SIZE + x]! > 0;
  };

  // Pass 1: Subtle ambient shading ONLY where needed (strong for 3D rock walls; nearly invisible/soft for flat ground!)
  if (metrics.shadowDarkenBottom < 0.99 || metrics.shadowBlendHex) {
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        if (solidMask[y * TILE_SIZE + x]! > 0) continue;
        // Only cast contact shadow off solid core (value 1), NEVER off tiny detached grass blades (value 2)!
        const fromNorth = y > 0 && solidMask[(y - 1) * TILE_SIZE + x] === 1;
        const fromSide =
          !metrics.feathered &&
          ((x > 0 && solidMask[y * TILE_SIZE + (x - 1)] === 1) ||
            (x < TILE_SIZE - 1 && solidMask[y * TILE_SIZE + (x + 1)] === 1) ||
            (y < TILE_SIZE - 1 && solidMask[(y + 1) * TILE_SIZE + x] === 1));

        if (!fromNorth && !fromSide) continue;
        const idx = (y * TILE_SIZE + x) * 4;

        if (overlayOnly) {
          if (metrics.shadowBlendHex) {
            const [sr, sg, sb, sm] = metrics.shadowBlendHex;
            out[idx] = sr;
            out[idx + 1] = sg;
            out[idx + 2] = sb;
            out[idx + 3] = clampByte(sm * 255);
          } else if (!metrics.feathered) {
            out[idx] = 16;
            out[idx + 1] = 14;
            out[idx + 2] = 22;
            out[idx + 3] = fromNorth ? 68 : 42;
          }
        } else {
          if (metrics.shadowBlendHex) {
            const [sr, sg, sb, sm] = metrics.shadowBlendHex;
            const mix = fromNorth ? sm : sm * 0.65;
            out[idx] = clampByte(out[idx]! * (1 - mix) + sr * mix);
            out[idx + 1] = clampByte(out[idx + 1]! * (1 - mix) + sg * mix);
            out[idx + 2] = clampByte(out[idx + 2]! * (1 - mix) + sb * mix);
          } else {
            const factor = fromNorth ? metrics.shadowDarkenBottom : metrics.shadowDarkenSide;
            out[idx] = clampByte(out[idx]! * factor);
            out[idx + 1] = clampByte(out[idx + 1]! * factor);
            out[idx + 2] = clampByte(out[idx + 2]! * factor);
          }
        }
      }
    }
  }

  // Pass 2: Stamp higher terrain's actual forged pixels (solid overhang + feathered blades/pebbles)
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const mVal = solidMask[y * TILE_SIZE + x]!;
      if (mVal === 0) continue;

      const idx = (y * TILE_SIZE + x) * 4;
      const sx = x % hiTile.width;
      const sy = y % hiTile.height;
      const sIdx = (sy * hiTile.width + sx) * 4;
      let r = hiTile.data[sIdx]!;
      let g = hiTile.data[sIdx + 1]!;
      let b = hiTile.data[sIdx + 2]!;

      const exposedBottom = !isCovered(x, y + 1);
      const exposedAny =
        exposedBottom || !isCovered(x, y - 1) || !isCovered(x - 1, y) || !isCovered(x + 1, y);

      if (mVal === 2) {
        // Detached feathered grass blade / leafy tuft / rounded cobblestone pebble!
        if (style === "turf") {
          const leafRoll = worldPixelNoise(tx * TILE_SIZE + x, ty * TILE_SIZE + y, 107);
          if (leafRoll < 26) {
            // Sunlit lime grass blade tip (#a6db66-ish)
            r = Math.min(255, r * 1.1);
            g = Math.min(255, g * 1.09);
            b = b * 0.96;
          } else if (leafRoll > 76) {
            // Lush deep-emerald leaf tuft pixel (#5a9132-ish) — matches CoA Image #7!
            r *= 0.72;
            g *= 0.84;
            b *= 0.72;
          } else {
            r *= metrics.rimDarken;
            g *= metrics.rimDarken;
            b *= metrics.rimDarken;
          }
        } else if (metrics.rimBlendHex) {
          const [rr, rg, rb, rm] = metrics.rimBlendHex;
          r = r * (1 - rm * 0.6) + rr * (rm * 0.6);
          g = g * (1 - rm * 0.6) + rg * (rm * 0.6);
          b = b * (1 - rm * 0.6) + rb * (rm * 0.6);
        } else {
          r *= metrics.rimDarken;
          g *= metrics.rimDarken;
          b *= metrics.rimDarken;
        }
      } else if (exposedAny) {
        if (metrics.rimBlendHex) {
          const [rr, rg, rb, rm] = metrics.rimBlendHex;
          r = r * (1 - rm) + rr * rm;
          g = g * (1 - rm) + rg * rm;
          b = b * (1 - rm) + rb * rm;
        } else if (metrics.rimDarken < 0.99) {
          const rimFactor =
            !metrics.feathered && exposedBottom ? metrics.rimDarken * 0.92 : metrics.rimDarken;
          r *= rimFactor;
          g *= rimFactor;
          b *= rimFactor;
        }
      }

      out[idx] = clampByte(r);
      out[idx + 1] = clampByte(g);
      out[idx + 2] = clampByte(b);
      out[idx + 3] = 255;
    }
  }
}

export interface AutoBorderRenderParams {
  tx: number;
  ty: number;
  getTile: (tx: number, ty: number) => number;
  tileVariants: Map<number, TileRgba[]>;
  rules: Map<number, TerrainBlendRule>;
  /**
   * When true, skips drawing the base tile and outputs ONLY transparent overhang borders /
   * shoreline banks (ideal for compositing pond banks above animated water sprites!).
   */
  overlayOnly?: boolean;
}

/**
 * Renders an authentic Curse-of-Aros multi-piece open-top architectural wall tile (`WoodWall` or `StoneWall`):
 * - Horizontal North & South walls: crisp `#141118` outlined top parapet/beam cap + tall vertical oak planks
 *   or staggered ashlar stone brick masonry + clean capped doorway end-posts!
 * - Vertical West & East side walls: thin crisp 5px architectural side wall rail with continuous `#141118`
 *   outlines and the room's interior floor + subtle drop shadow visible cleanly alongside (ZERO fat tiled stripes!).
 * - NW, NE, SW, SE L-corners: cleanly mitered continuous top cap & side rails!
 */
function renderArchitecturalWallTile(
  out: Uint8ClampedArray,
  wallId: number,
  tx: number,
  ty: number,
  getTile: (tx: number, ty: number) => number,
  tileVariants: Map<number, TileRgba[]>
): void {
  const isWood = wallId === TileType.WoodWall;
  const isWall = (id: number) => id === wallId;
  const isFloor = (id: number) => id === TileType.WoodFloor || id === TileType.TownPlaza;

  const hasN = isWall(getTile(tx, ty - 1));
  const hasS = isWall(getTile(tx, ty + 1));
  const hasW = isWall(getTile(tx - 1, ty));
  const hasE = isWall(getTile(tx + 1, ty));
  const nId = getTile(tx, ty - 1);
  const sId = getTile(tx, ty + 1);
  const wId = getTile(tx - 1, ty);
  const eId = getTile(tx + 1, ty);

  // Pick background tile (interior room floor or exterior ground) to fill transparent side-wall space cleanly!
  const bgFloorId =
    (isFloor(eId) ? eId : isFloor(wId) ? wId : isFloor(sId) ? sId : isFloor(nId) ? nId : 0) ||
    (isWood ? TileType.WoodFloor : TileType.TownPlaza);
  const bgList = tileVariants.get(bgFloorId);
  const bgTile = bgList && bgList.length > 0 ? bgList[tileVariantHash(tx, ty, bgList.length)]! : null;
  if (bgTile) {
    out.set(bgTile.data);
  }

  // Palette tuned strictly to CoA open-wall Wooden Workshop (Image #5) & Stone Sanctum (Image #6)
  const OL: [number, number, number] = [20, 17, 24]; // #141118 crisp CoA architectural outline
  const capHi: [number, number, number] = isWood ? [188, 134, 86] : [180, 185, 196];
  const capMid: [number, number, number] = isWood ? [156, 104, 64] : [154, 159, 170];
  const capLo: [number, number, number] = isWood ? [124, 78, 46] : [126, 131, 142];
  const faceHi: [number, number, number] = isWood ? [146, 94, 58] : [142, 146, 156];
  const faceMid: [number, number, number] = isWood ? [126, 78, 46] : [122, 126, 136];
  const faceLo: [number, number, number] = isWood ? [104, 62, 36] : [102, 106, 116];
  const seam: [number, number, number] = isWood ? [68, 38, 22] : [64, 68, 78];

  const put = (x: number, y: number, rgb: [number, number, number]) => {
    if (x < 0 || y < 0 || x >= TILE_SIZE || y >= TILE_SIZE) return;
    const i = (y * TILE_SIZE + x) * 4;
    out[i] = rgb[0];
    out[i + 1] = rgb[1];
    out[i + 2] = rgb[2];
    out[i + 3] = 255;
  };
  const darkenBg = (x: number, y: number, f: number) => {
    if (x < 0 || y < 0 || x >= TILE_SIZE || y >= TILE_SIZE) return;
    const i = (y * TILE_SIZE + x) * 4;
    out[i] = clampByte(out[i]! * f);
    out[i + 1] = clampByte(out[i + 1]! * f);
    out[i + 2] = clampByte(out[i + 2]! * f);
  };

  // Paint vertical wall face (wood boards OR staggered stone ashlar bricks) inside [x0..x1, y0..y1]
  const paintWallFace = (x0: number, x1: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const wx = tx * TILE_SIZE + x;
        const wy = ty * TILE_SIZE + y;
        const n = worldPixelNoise(wx, wy, 41);
        if (isWood) {
          // Authentic CoA vertical wooden boards (4px wide planks + crisp dark vertical seams + baseboard)
          const boardIdx = Math.floor(wx / 4);
          const localX = ((wx % 4) + 4) % 4;
          const boardTone = worldPixelNoise(boardIdx, ty, 19);
          if (localX === 0) {
            put(x, y, seam);
          } else if (y === y0) {
            put(x, y, faceLo); // subtle shadow directly under top cap
          } else if (y === y1 - 1 && (localX === 2 || n < 30)) {
            put(x, y, faceLo);
          } else {
            const base = boardTone < 33 ? faceHi : boardTone < 72 ? faceMid : faceLo;
            if (n < 12) put(x, y, faceLo);
            else if (localX === 1 && n > 62) put(x, y, faceHi);
            else put(x, y, base);
          }
        } else {
          // Authentic CoA coursed ashlar stone masonry (3 crisp staggered brick courses + mortar joints!)
          const relY = y - y0;
          const rowCourse = Math.floor(relY / 4);
          const inRowY = relY % 4;
          const stagger = (rowCourse & 1) * 4;
          const bx = wx + stagger;
          const brickCol = Math.floor(bx / 8);
          const inBrickX = ((bx % 8) + 8) % 8;
          const brickTone = worldPixelNoise(brickCol, ty * 4 + rowCourse, 53);

          if (inRowY === 3 || inBrickX === 0) {
            put(x, y, seam); // crisp stone mortar joint
          } else if (inRowY === 0) {
            put(x, y, brickTone < 45 ? capMid : faceHi); // beveled top highlight on each stone block!
          } else {
            const base = brickTone < 35 ? faceHi : brickTone < 75 ? faceMid : faceLo;
            put(x, y, n < 14 ? faceLo : base);
          }
        }
      }
    }
  };

  // Paint thin vertical side rail (5px thick spine at xStart..xStart+4, from y0..y1)
  const paintSideRail = (xStart: number, y0: number, y1: number, castShadowSide: "right" | "left" | "none") => {
    for (let y = y0; y <= y1; y++) {
      const wy = ty * TILE_SIZE + y;
      const joint = isWood ? wy % 6 === 0 : wy % 5 === 0;
      put(xStart, y, OL);
      put(xStart + 1, y, joint ? capLo : capHi);
      put(xStart + 2, y, joint ? seam : capMid);
      put(xStart + 3, y, capLo);
      put(xStart + 4, y, OL);
      // Soft interior cast shadow right beside the side wall!
      if (castShadowSide === "right") {
        darkenBg(xStart + 5, y, 0.76);
        darkenBg(xStart + 6, y, 0.88);
      } else if (castShadowSide === "left") {
        darkenBg(xStart - 1, y, 0.78);
        darkenBg(xStart - 2, y, 0.9);
      }
    }
  };

  // Determine orientation role cleanly from cardinal wall & interior floor neighbors!
  const isVerticalOnly = (hasN || hasS) && !hasW && !hasE;
  const isWestEdge = isFloor(eId) && !isFloor(wId);
  const isEastEdge = isFloor(wId) && !isFloor(eId);

  if (isVerticalOnly) {
    // Pure West or East vertical side wall rail (thin 5px wall + visible interior floor!)
    const railX = isEastEdge ? TILE_SIZE - 5 : 0;
    const shadowDir: "right" | "left" = isEastEdge ? "left" : "right";
    // If doorway terminates vertically (e.g. east doorway opening in workshop!), cap top/bottom cleanly!
    paintSideRail(railX, 0, TILE_SIZE - 1, shadowDir);
    if (!hasN) {
      for (let x = railX; x < railX + 5; x++) put(x, 0, OL);
    }
    if (!hasS) {
      for (let x = railX; x < railX + 5; x++) put(x, TILE_SIZE - 1, OL);
    }
    return;
  }

  // Horizontal wall (North back wall, South front wall, or NW/NE/SW/SE corner!)
  const isNWCorner = !hasN && hasS && hasE && !hasW;
  const isNECorner = !hasN && hasS && hasW && !hasE;
  const isSWCorner = hasN && !hasS && hasE && !hasW;
  const isSECorner = hasN && !hasS && hasW && !hasE;

  // 1. Horizontal Top Cap Beam / Parapet (rows 0..3) + lower cap outline (row 4)
  for (let x = 0; x < TILE_SIZE; x++) {
    const wx = tx * TILE_SIZE + x;
    const joint = isWood ? wx % 8 === 0 : wx % 6 === 0;
    put(x, 0, OL);
    put(x, 1, joint ? capMid : capHi);
    put(x, 2, joint ? capLo : capMid);
    put(x, 3, capLo);
    put(x, 4, OL);
  }

  // 2. Vertical Front-Facing Wall Masonry / Timber Plank Face (rows 5..14) + bottom outline (row 15)
  const faceX0 = isNWCorner ? 5 : 0;
  const faceX1 = isNECorner ? TILE_SIZE - 6 : TILE_SIZE - 1;
  paintWallFace(faceX0, faceX1, 5, 14);
  for (let x = faceX0; x <= faceX1; x++) put(x, 15, OL);

  // 3. Miter NW / NE / SW / SE corner side rails seamlessly into the horizontal cap!
  if (isNWCorner) {
    paintSideRail(0, 0, 15, "none");
    // Open internal miter between cap & vertical rail so the L-corner flows continuously!
    put(4, 1, capHi);
    put(4, 2, capMid);
    put(4, 3, capLo);
    put(1, 4, capHi);
    put(2, 4, capMid);
    put(3, 4, capLo);
  } else if (isNECorner) {
    paintSideRail(TILE_SIZE - 5, 0, 15, "none");
    put(TILE_SIZE - 5, 1, capHi);
    put(TILE_SIZE - 5, 2, capMid);
    put(TILE_SIZE - 5, 3, capLo);
    put(TILE_SIZE - 4, 4, capHi);
    put(TILE_SIZE - 3, 4, capMid);
    put(TILE_SIZE - 2, 4, capLo);
  } else if (isSWCorner) {
    // Miter incoming West rail from top (row 0) seamlessly into South wall cap!
    put(0, 0, OL);
    put(1, 0, capHi);
    put(2, 0, capMid);
    put(3, 0, capLo);
    put(4, 0, OL);
    for (let y = 0; y < 16; y++) put(0, y, OL);
  } else if (isSECorner) {
    // Miter incoming East rail from top (row 0) seamlessly into South wall cap!
    put(TILE_SIZE - 5, 0, OL);
    put(TILE_SIZE - 4, 0, capHi);
    put(TILE_SIZE - 3, 0, capMid);
    put(TILE_SIZE - 2, 0, capLo);
    put(TILE_SIZE - 1, 0, OL);
    for (let y = 0; y < 16; y++) put(TILE_SIZE - 1, y, OL);
  }

  // 4. Clean Architectural Doorway Jamb End-Caps (whenever horizontal wall ends at an open doorway!)
  if (!hasW && !isNWCorner && !isSWCorner) {
    for (let y = 0; y < TILE_SIZE; y++) {
      put(0, y, OL);
      if (y >= 5 && y <= 14) put(1, y, capLo);
    }
  }
  if (!hasE && !isNECorner && !isSECorner) {
    for (let y = 0; y < TILE_SIZE; y++) {
      put(TILE_SIZE - 1, y, OL);
      if (y >= 5 && y <= 14) put(TILE_SIZE - 2, y, capLo);
    }
  }
}

/**
 * Renders ONE 16x16 tile at (tx, ty) with full CoA / OpenTibia 8-neighbor feathered auto-bordering,
 * reciprocal convex corner rounding (eliminating blocky 90° terrain corners!), and multi-piece open walls!
 */
export function renderAutoBorderedTile(params: AutoBorderRenderParams): TileRgba {
  const { tx, ty, getTile, tileVariants, rules, overlayOnly = false } = params;
  const out = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);

  const selfId = getTile(tx, ty);
  if (selfId === TileType.Void) {
    return { width: TILE_SIZE, height: TILE_SIZE, data: out };
  }

  // Dedicated 16-case CoA Multi-Piece Open-Wall Renderer for WoodWall & StoneWall!
  if (selfId === TileType.WoodWall || selfId === TileType.StoneWall) {
    if (!overlayOnly) {
      renderArchitecturalWallTile(out, selfId, tx, ty, getTile, tileVariants);
    }
    return { width: TILE_SIZE, height: TILE_SIZE, data: out };
  }

  const selfRule = rules.get(selfId) ?? DEFAULT_TERRAIN_BLEND_RULES[selfId] ?? {
    tileId: selfId,
    blendPriority: 20,
    edgeStyle: "turf" as TerrainEdgeStyle,
  };

  if (!overlayOnly) {
    const baseList = tileVariants.get(selfId);
    if (baseList && baseList.length > 0) {
      const baseTile = baseList[tileVariantHash(tx, ty, baseList.length)]!;
      out.set(baseTile.data);
    }
  }

  const nId = getTile(tx, ty - 1);
  const sId = getTile(tx, ty + 1);
  const wId = getTile(tx - 1, ty);
  const eId = getTile(tx + 1, ty);
  const nwId = getTile(tx - 1, ty - 1);
  const neId = getTile(tx + 1, ty - 1);
  const swId = getTile(tx - 1, ty + 1);
  const seId = getTile(tx + 1, ty + 1);
  const neighborIds = [nId, sId, wId, eId, nwId, neId, swId, seId];

  const getRule = (id: number): TerrainBlendRule | null => {
    if (id === TileType.Void) return null;
    return (
      rules.get(id) ??
      DEFAULT_TERRAIN_BLEND_RULES[id] ?? {
        tileId: id,
        blendPriority: 20,
        edgeStyle: "turf" as TerrainEdgeStyle,
      }
    );
  };

  // =========================================================================
  // CONTINUOUS 2×2 WORLD-SPACE BILINEAR ORGANIC TERRAIN BLENDER (Authentic CoA!)
  // Evaluates a single C0-continuous terrain weight field + smooth organic wave noise
  // across tile edges, eliminating ALL 90° tile staircases, straight gridlines, AND
  // detached corner triangles while weaving fuzzy 2-3px leafy tufts & cobble stones!
  // =========================================================================
  const isOverWater = selfRule.edgeStyle === "shore" || isWaterLikeTile(selfId);
  const isToxicSwamp = selfId === TileType.SwampWater;
  const useContinuousBlend = !overlayOnly && isOrganicGroundTile(selfId);

  if (useContinuousBlend) {
    // Check quickly if any neighbor in the 3x3 stencil is a different organic ground terrain
    let hasDifferentOrganic = false;
    for (const nid of neighborIds) {
      if (nid !== selfId && isOrganicGroundTile(nid)) {
        hasDifferentOrganic = true;
        break;
      }
    }

    if (hasDifferentOrganic) {
      // Cache tile variant buffer per organic terrain ID present in this 3x3 stencil
      const sampleCache = new Map<number, TileRgba>();
      const getSample = (tid: number): TileRgba | null => {
        let cached = sampleCache.get(tid);
        if (cached) return cached;
        const list = tileVariants.get(tid);
        if (!list || list.length === 0) return null;
        cached = list[tileVariantHash(tx, ty, list.length)]!;
        sampleCache.set(tid, cached);
        return cached;
      };

      // Cache 3x3 neighbor grid lookups
      const grid3x3 = [
        [nwId, nId, neId],
        [wId, selfId, eId],
        [swId, sId, seId],
      ];
      const getGrid = (gx: number, gy: number): number => {
        const dx = gx - tx + 1;
        const dy = gy - ty + 1;
        if (dx >= 0 && dx <= 2 && dy >= 0 && dy <= 2) {
          return grid3x3[dy]![dx]!;
        }
        return getTile(gx, gy);
      };

      const ids = new Int32Array(4);
      const weights = new Float32Array(4);

      for (let y = 0; y < TILE_SIZE; y++) {
        const wy = ty * TILE_SIZE + y;
        const v = ty + (y + 0.5) / TILE_SIZE;
        const cy = Math.floor(v - 0.5);
        const fy = v - 0.5 - cy;
        const wy0 = 1 - fy;
        const wy1 = fy;

        for (let x = 0; x < TILE_SIZE; x++) {
          const wx = tx * TILE_SIZE + x;
          const u = tx + (x + 0.5) / TILE_SIZE;
          const cx = Math.floor(u - 0.5);
          const fx = u - 0.5 - cx;
          const wx0 = 1 - fx;
          const wx1 = fx;

          const c00 = getGrid(cx, cy);
          const c10 = getGrid(cx + 1, cy);
          const c01 = getGrid(cx, cy + 1);
          const c11 = getGrid(cx + 1, cy + 1);

          let uniqueCount = 0;
          let totalW = 0;
          const addCorner = (tid: number, wVal: number) => {
            if (!isOrganicGroundTile(tid)) return;
            totalW += wVal;
            for (let k = 0; k < uniqueCount; k++) {
              if (ids[k] === tid) {
                weights[k] = weights[k]! + wVal;
                return;
              }
            }
            ids[uniqueCount] = tid;
            weights[uniqueCount] = wVal;
            uniqueCount++;
          };

          addCorner(c00, wx0 * wy0);
          addCorner(c10, wx1 * wy0);
          addCorner(c01, wx0 * wy1);
          addCorner(c11, wx1 * wy1);

          if (uniqueCount <= 1 || totalW <= 0) continue;

          let firstId = selfId;
          let firstScore = -999;
          let secondId = selfId;
          let secondScore = -999;

          for (let k = 0; k < uniqueCount; k++) {
            const tid = ids[k]!;
            const normW = weights[k]! / totalW;
            const r = getRule(tid);
            const prio = r ? r.blendPriority : 20;
            // Subtle deterministic priority bias keeps diagonal trails connected & organic
            const prioBias = Math.max(-0.02, Math.min(0.08, (prio - 20) * 0.0028));
            // 3-octave continuous world-space organic curve wave (24px macro swell + 11px mid + 5px micro!)
            // Eliminates straight ruler-like tile lines along roads & biome borders!
            const wave =
              (smoothWorldNoise(wx, wy, 24, tid * 13 + 3) - 0.5) * 0.18 +
              (smoothWorldNoise(wx, wy, 11, tid * 19 + 7) - 0.5) * 0.22 +
              (smoothWorldNoise(wx, wy, 5, tid * 31 + 13) - 0.5) * 0.1;
            const score = normW + prioBias + wave;
            if (score > firstScore) {
              secondId = firstId;
              secondScore = firstScore;
              firstId = tid;
              firstScore = score;
            } else if (score > secondScore) {
              secondId = tid;
              secondScore = score;
            }
          }

          const margin = firstScore - secondScore;
          const firstRule = getRule(firstId);
          const secondRule = getRule(secondId);
          const involvesGrass =
            firstId === TileType.Grass ||
            secondId === TileType.Grass ||
            firstId === TileType.MountainMoss ||
            secondId === TileType.MountainMoss ||
            firstId === TileType.SwampGround ||
            secondId === TileType.SwampGround;
          const styleHint =
            firstRule && secondRule && secondRule.blendPriority > firstRule.blendPriority
              ? secondRule.edgeStyle
              : firstRule?.edgeStyle ?? "turf";
          const featherWidth =
            styleHint === "turf"
              ? 0.3
              : styleHint === "curb"
              ? 0.21
              : styleHint === "drift"
              ? 0.22
              : 0.2;

          let chosenId = firstId;
          let otherId = secondId;
          let isFeatheredPixel = false;
          let isDetachedTuft = false;
          if (margin < featherWidth) {
            if (involvesGrass) {
              // Authentic CoA upright scalloped grass blades & 2-4px leafy turf tufts along every grass edge!
              const bladeCol = worldPixelNoise(wx, Math.floor(wy / 3), 173) / 100;
              const bladeTip = worldPixelNoise(wx, wy, 191) / 100;
              const tuftBlob = smoothWorldNoise(wx, wy, 3.5, 163);
              const organicField = bladeCol * 0.44 + tuftBlob * 0.38 + bladeTip * 0.18;
              const pSwap = 0.56 * Math.pow(1 - margin / featherWidth, 0.85);
              if (organicField < pSwap) {
                chosenId = secondId;
                otherId = firstId;
                isFeatheredPixel = true;
                isDetachedTuft = true;
              } else if (margin < featherWidth * 0.78) {
                isFeatheredPixel = true;
              }
            } else {
              const pSwap = 0.5 * (1 - margin / featherWidth);
              // Clustered 2-3px pixel noise weaves frost slush, golden sand & rounded cobble stones
              const nC = worldPixelNoise(wx, wy, 47) / 100;
              const nL = worldPixelNoise(wx - 1, wy, 47) / 100;
              const nU = worldPixelNoise(wx, wy - 1, 47) / 100;
              const clusterN = nC * 0.52 + nL * 0.28 + nU * 0.2;
              if (clusterN < pSwap) {
                chosenId = secondId;
                otherId = firstId;
                isFeatheredPixel = true;
                isDetachedTuft = true;
              } else if (margin < featherWidth * 0.72) {
                isFeatheredPixel = true;
              }
            }
          }

          const srcTile = getSample(chosenId);
          if (!srcTile) continue;
          const sIdx = ((y % srcTile.height) * srcTile.width + (x % srcTile.width)) * 4;
          let r = srcTile.data[sIdx]!;
          let g = srcTile.data[sIdx + 1]!;
          let b = srcTile.data[sIdx + 2]!;

          // Multi-step Curse of Aros Tonal Seam Halos & Plush Organic Edge Finishing!
          // 1) Snow <-> Dirt/Soil/Grass: soft 3-step frost-dust & pale taupe-slush halo on BOTH sides!
          if (chosenId === TileType.Snow && otherId !== TileType.Snow && margin < 0.16) {
            const t = 1 - margin / 0.16;
            const mix = 0.18 + t * 0.24;
            r = r * (1 - mix) + 196 * mix;
            g = g * (1 - mix) + 216 * mix;
            b = b * (1 - mix) + 238 * mix;
          } else if (
            otherId === TileType.Snow &&
            (chosenId === TileType.DirtAutumn ||
              chosenId === TileType.WastelandSoil ||
              chosenId === TileType.HighlandRock ||
              chosenId === TileType.MountainMoss ||
              chosenId === TileType.CobblePath) &&
            margin < 0.28
          ) {
            const t = 1 - margin / 0.28;
            const frostSpeck = worldPixelNoise(wx, wy, 131);
            if (t > 0.55 && frostSpeck < 48) {
              const mix = 0.42 + t * 0.28;
              r = r * (1 - mix) + 216 * mix;
              g = g * (1 - mix) + 224 * mix;
              b = b * (1 - mix) + 236 * mix;
            } else {
              const mix = t * 0.34;
              r = r * (1 - mix) + 186 * mix;
              g = g * (1 - mix) + 166 * mix;
              b = b * (1 - mix) + 158 * mix;
            }
          } else if (
            (chosenId === TileType.Grass || chosenId === TileType.MountainMoss) &&
            otherId !== chosenId &&
            margin < 0.32
          ) {
            // Plush 3-tone CoA grassy carpet edge: sunlit blade tips + emerald body + deep forest-green rim!
            const leafRoll = worldPixelNoise(wx, wy, 107);
            const tEdge = 1 - Math.min(1, margin / 0.32);
            if (isDetachedTuft) {
              // Detached 2-3px grass sprigs spilling onto Dirt/Sand/Cobble pop with rich botanical contrast!
              if (leafRoll < 34) {
                // Sunlit bright lime blade tip (#ace65e)
                r = Math.min(255, r * 1.12);
                g = Math.min(255, g * 1.1);
                b = b * 0.9;
              } else if (leafRoll > 58) {
                // Rich deep woodland-emerald leaf base (#457d2c)
                r = r * 0.54;
                g = g * 0.72;
                b = b * 0.54;
              } else {
                r *= 0.8;
                g *= 0.9;
                b *= 0.78;
              }
            } else if (margin < 0.11) {
              // Tight outer plush turf lip directly overhanging dirt/sand/cobble
              if (leafRoll > 48) {
                r *= 0.72;
                g *= 0.84;
                b *= 0.72;
              } else {
                r *= 0.88;
                g *= 0.95;
                b *= 0.86;
              }
            } else if (margin < 0.24) {
              // Sunlit highlight band just inside the plush turf lip (gives 3D pillowy CoA meadow edge!)
              if (leafRoll < 38) {
                r = Math.min(255, r * (1 + tEdge * 0.1));
                g = Math.min(255, g * (1 + tEdge * 0.08));
                b = b * 0.96;
              } else if (leafRoll > 80) {
                r *= 0.82;
                g *= 0.9;
                b *= 0.8;
              }
            }
          } else if (
            (otherId === TileType.Grass || otherId === TileType.MountainMoss) &&
            (chosenId === TileType.DirtAutumn ||
              chosenId === TileType.Sand ||
              chosenId === TileType.WastelandSoil ||
              chosenId === TileType.HighlandRock ||
              chosenId === TileType.CobblePath) &&
            margin < 0.26
          ) {
            // Subtle shaded earth tuck directly beneath the overhanging grass lip + scattered tiny green moss flecks!
            const t = 1 - margin / 0.26;
            const speck = worldPixelNoise(wx, wy, 157);
            if (t > 0.65 && speck < 18) {
              // Tiny dark-emerald turf shadow / mossy sprig right at soil contact
              r = r * 0.45 + 72 * 0.55;
              g = g * 0.45 + 122 * 0.55;
              b = b * 0.45 + 48 * 0.55;
            } else if (t > 0.52) {
              // Soft 1-2px grounded overhang shadow under the plush grass lip
              const shade = 1 - (t - 0.52) * 0.24;
              r *= shade;
              g *= shade;
              b *= shade;
            } else if (chosenId === TileType.DirtAutumn) {
              // Warm sun-baked dusty verge further into the dirt
              const mix = t * 0.22;
              r = r * (1 - mix) + 174 * mix;
              g = g * (1 - mix) + 138 * mix;
              b = b * (1 - mix) + 114 * mix;
            }
          } else if (
            otherId === TileType.Sand &&
            (chosenId === TileType.DirtAutumn || chosenId === TileType.WastelandSoil) &&
            margin < 0.24
          ) {
            // Warm golden windblown sand-dust feathering softly into adjoining dirt!
            const t = 1 - margin / 0.24;
            const mix = t * 0.32;
            r = r * (1 - mix) + 216 * mix;
            g = g * (1 - mix) + 182 * mix;
            b = b * (1 - mix) + 124 * mix;
          } else if (isFeatheredPixel) {
            if (
              chosenId === TileType.DirtAutumn &&
              otherId === TileType.CobblePath &&
              margin < 0.2
            ) {
              const t = 1 - margin / 0.2;
              const mix = t * 0.22;
              r = r * (1 - mix) + 174 * mix;
              g = g * (1 - mix) + 138 * mix;
              b = b * (1 - mix) + 114 * mix;
            } else if (
              (chosenId === TileType.CobblePath || chosenId === TileType.TownPlaza) &&
              otherId !== TileType.CobblePath &&
              otherId !== TileType.TownPlaza &&
              margin < 0.12
            ) {
              r *= 0.93;
              g *= 0.93;
              b *= 0.93;
            }
          }

          const idx = (y * TILE_SIZE + x) * 4;
          out[idx] = clampByte(r);
          out[idx + 1] = clampByte(g);
          out[idx + 2] = clampByte(b);
          out[idx + 3] = 255;
        }
      }
    }

    // Subtle organic macro tonal dappling inside broad ground fields + windswept dunes on Sand!
    if (
      selfId === TileType.DirtAutumn ||
      selfId === TileType.WastelandSoil ||
      selfId === TileType.Grass ||
      selfId === TileType.Sand ||
      selfId === TileType.HighlandRock ||
      selfId === TileType.MountainMoss ||
      selfId === TileType.SwampGround
    ) {
      for (let y = 0; y < TILE_SIZE; y++) {
        const wy = ty * TILE_SIZE + y;
        for (let x = 0; x < TILE_SIZE; x++) {
          const wx = tx * TILE_SIZE + x;
          let mult: number;
          if (selfId === TileType.Sand) {
            // Soft windswept horizontal coastal sand-dune crests & golden troughs
            const dune = smoothWorldNoise(wx, wy * 2.4, 24, 263) - 0.5;
            const ripple = smoothWorldNoise(wx, wy * 1.8, 10, 277) - 0.5;
            mult = 1 + dune * 0.095 + ripple * 0.045;
          } else {
            const patch = smoothWorldNoise(wx, wy, 26, 211) - 0.5;
            const micro = smoothWorldNoise(wx, wy, 9, 239) - 0.5;
            mult = 1 + patch * 0.09 + micro * 0.045;
          }
          const idx = (y * TILE_SIZE + x) * 4;
          out[idx] = clampByte(out[idx]! * mult);
          out[idx + 1] = clampByte(out[idx + 1]! * mult);
          out[idx + 2] = clampByte(out[idx + 2]! * mult);
        }
      }
    }
  }

  // =========================================================================
  // ARCHITECTURAL OUTDOOR WOODEN PIER / DOCK RENDERER (Over Water & Shore Ramp!)
  // =========================================================================
  if (!overlayOnly && selfId === TileType.WoodFloor) {
    // Distinguish Indoor Workshop WoodFloor (near WoodWall) from Outdoor Lake/Coast Pier Docks!
    let nearWoodWall = false;
    for (let dy = -2; dy <= 2 && !nearWoodWall; dy++) {
      for (let dx = -2; dx <= 2 && !nearWoodWall; dx++) {
        if (getTile(tx + dx, ty + dy) === TileType.WoodWall) nearWoodWall = true;
      }
    }

    if (!nearWoodWall) {
      // Crisp handcrafted weathered oak pier planks (horizontal boards, subtle woodgrain, iron nails, zero blotches!)
      const OL: readonly [number, number, number] = [20, 17, 24];
      const plankPalette: ReadonlyArray<readonly [number, number, number]> = [
        [176, 128, 84],
        [164, 117, 75],
        [184, 136, 90],
        [156, 110, 70],
      ];
      const groove: readonly [number, number, number] = [94, 62, 38];
      const beamHi: readonly [number, number, number] = [196, 148, 100];
      const beamMid: readonly [number, number, number] = [132, 90, 56];
      const beamDark: readonly [number, number, number] = [84, 54, 34];

      const setPx = (px: number, py: number, rgb: readonly [number, number, number]) => {
        if (px < 0 || py < 0 || px >= TILE_SIZE || py >= TILE_SIZE) return;
        const i = (py * TILE_SIZE + px) * 4;
        out[i] = rgb[0];
        out[i + 1] = rgb[1];
        out[i + 2] = rgb[2];
        out[i + 3] = 255;
      };

      // Draw 4 crisp horizontal oak planks (4px each: 3px wood + 1px dark plank seam)
      for (let y = 0; y < TILE_SIZE; y++) {
        const plankIdx = Math.floor(y / 4);
        const inPlank = y % 4;
        const baseRgb = plankPalette[(plankIdx + Math.abs(tx * 3 + ty * 5)) % plankPalette.length]!;
        const seamX = ((plankIdx * 7 + tx * 5 + ty * 3) % 11) + 2;
        for (let x = 0; x < TILE_SIZE; x++) {
          if (inPlank === 3) {
            setPx(x, y, groove);
          } else {
            const grain = worldPixelNoise(tx * TILE_SIZE + x, ty * TILE_SIZE + y, 317);
            const shade = inPlank === 0 ? 1.04 : inPlank === 2 ? 0.94 : 1.0;
            const gMod = grain < 16 ? 0.92 : grain > 86 ? 1.05 : 1.0;
            setPx(x, y, [
              clampByte(baseRgb[0] * shade * gMod),
              clampByte(baseRgb[1] * shade * gMod),
              clampByte(baseRgb[2] * shade * gMod),
            ]);
          }
          // Staggered vertical plank butt-joint + tiny crisp dark iron nail dots
          if (x === seamX && inPlank < 3) {
            setPx(x, y, groove);
          } else if ((x === seamX - 1 || x === seamX + 1) && inPlank === 1) {
            setPx(x, y, [62, 41, 27]);
          }
        }
      }

      const nWood = nId === TileType.WoodFloor;
      const sWood = sId === TileType.WoodFloor;
      const wWood = wId === TileType.WoodFloor;
      const eWood = eId === TileType.WoodFloor;

      const drawBollard = (bx: number, by: number) => {
        for (let dy = 0; dy < 4; dy++) {
          for (let dx = 0; dx < 4; dx++) {
            const edge = dx === 0 || dx === 3 || dy === 0 || dy === 3;
            setPx(bx + dx, by + dy, edge ? OL : dy === 1 ? beamHi : beamMid);
          }
        }
      };

      // North edge over water/air: crisp 1px dark outline + 2px beveled oak stringer rail
      // (If North edge meets land on a N-S pier, blend a smooth shore ramp instead!)
      if (!nWood && (isWaterLikeTile(nId) || nId === TileType.Void)) {
        for (let x = 0; x < TILE_SIZE; x++) {
          setPx(x, 0, OL);
          setPx(x, 1, beamHi);
          setPx(x, 2, beamMid);
          setPx(x, 3, groove);
        }
      }

      // South edge over water: sturdy 3px 3D wooden deck fascia apron hovering above the water!
      if (!sWood) {
        for (let x = 0; x < TILE_SIZE; x++) {
          setPx(x, TILE_SIZE - 4, groove);
          setPx(x, TILE_SIZE - 3, beamMid);
          setPx(x, TILE_SIZE - 2, beamDark);
          setPx(x, TILE_SIZE - 1, OL);
        }
      }

      // Water-facing West/East pier sides & endcaps: vertical timber beam + corner mooring bollards!
      if (!wWood && isWaterLikeTile(wId)) {
        for (let y = 0; y < TILE_SIZE; y++) {
          setPx(0, y, OL);
          if (y >= 1 && y <= TILE_SIZE - 2) setPx(1, y, beamMid);
          if (y >= 2 && y <= TILE_SIZE - 3) setPx(2, y, beamDark);
        }
        if (!nWood && isWaterLikeTile(nId)) drawBollard(0, 0);
        if (!sWood) drawBollard(0, TILE_SIZE - 4);
      }
      if (!eWood && isWaterLikeTile(eId)) {
        for (let y = 0; y < TILE_SIZE; y++) {
          setPx(TILE_SIZE - 1, y, OL);
          if (y >= 1 && y <= TILE_SIZE - 2) setPx(TILE_SIZE - 2, y, beamMid);
          if (y >= 2 && y <= TILE_SIZE - 3) setPx(TILE_SIZE - 3, y, beamDark);
        }
        if (!nWood && isWaterLikeTile(nId)) drawBollard(TILE_SIZE - 4, 0);
        if (!sWood) drawBollard(TILE_SIZE - 4, TILE_SIZE - 4);
      }

      // Land-side shore ramp transition (smooth staggered plank ends + earthy gravel/sand/dirt feathering + corner posts!)
      const blendLandRamp = (landId: number, side: "W" | "E" | "N") => {
        const landList = tileVariants.get(landId);
        const landTile = landList && landList.length > 0 ? landList[tileVariantHash(tx, ty, landList.length)]! : null;
        if (side === "N") {
          for (let x = 0; x < TILE_SIZE; x++) {
            const colGrp = Math.floor(x / 4);
            const stagger = worldPixelNoise(tx * 4 + colGrp, ty, 409) % 3;
            for (let d = 0; d < 4; d++) {
              const py = d;
              const n = worldPixelNoise(tx * TILE_SIZE + x, ty * TILE_SIZE + py, 421);
              const idx = (py * TILE_SIZE + x) * 4;
              if (d < stagger || (d === stagger && n < 55)) {
                if (landTile) {
                  const sIdx = ((py % landTile.height) * landTile.width + (x % landTile.width)) * 4;
                  out[idx] = landTile.data[sIdx]!;
                  out[idx + 1] = landTile.data[sIdx + 1]!;
                  out[idx + 2] = landTile.data[sIdx + 2]!;
                }
              } else if (d === stagger) {
                out[idx] = clampByte(out[idx]! * 0.65);
                out[idx + 1] = clampByte(out[idx + 1]! * 0.65);
                out[idx + 2] = clampByte(out[idx + 2]! * 0.65);
              } else if (d <= stagger + 2 && landTile && n < 45) {
                const sIdx = ((py % landTile.height) * landTile.width + (x % landTile.width)) * 4;
                out[idx] = clampByte(out[idx]! * 0.6 + landTile.data[sIdx]! * 0.4);
                out[idx + 1] = clampByte(out[idx + 1]! * 0.6 + landTile.data[sIdx + 1]! * 0.4);
                out[idx + 2] = clampByte(out[idx + 2]! * 0.6 + landTile.data[sIdx + 2]! * 0.4);
              }
            }
          }
          if (!wWood) drawBollard(0, 1);
          if (!eWood) drawBollard(TILE_SIZE - 4, 1);
          return;
        }
        for (let y = 0; y < TILE_SIZE; y++) {
          const plankIdx = Math.floor(y / 4);
          const stagger = (worldPixelNoise(tx, ty * 4 + plankIdx, 401) % 3); // 0..2px natural plank stagger
          for (let d = 0; d < 4; d++) {
            const px = side === "W" ? d : TILE_SIZE - 1 - d;
            const n = worldPixelNoise(tx * TILE_SIZE + px, ty * TILE_SIZE + y, 419);
            const idx = (y * TILE_SIZE + px) * 4;
            if (d < stagger || (d === stagger && n < 55)) {
              if (landTile) {
                const sIdx = ((y % landTile.height) * landTile.width + (px % landTile.width)) * 4;
                out[idx] = landTile.data[sIdx]!;
                out[idx + 1] = landTile.data[sIdx + 1]!;
                out[idx + 2] = landTile.data[sIdx + 2]!;
              }
            } else if (d === stagger) {
              // Crisp weathered bevel on plank end meeting shore earth
              out[idx] = clampByte(out[idx]! * 0.65);
              out[idx + 1] = clampByte(out[idx + 1]! * 0.65);
              out[idx + 2] = clampByte(out[idx + 2]! * 0.65);
            } else if (d <= stagger + 2 && landTile && n < 45) {
              // Subtle dust/sand/grass drift onto shoreward plank tips
              const sIdx = ((y % landTile.height) * landTile.width + (px % landTile.width)) * 4;
              out[idx] = clampByte(out[idx]! * 0.6 + landTile.data[sIdx]! * 0.4);
              out[idx + 1] = clampByte(out[idx + 1]! * 0.6 + landTile.data[sIdx + 1]! * 0.4);
              out[idx + 2] = clampByte(out[idx + 2]! * 0.6 + landTile.data[sIdx + 2]! * 0.4);
            }
          }
        }
        // Sturdy twin wooden entrance posts anchoring the dock into the bank!
        const postX = side === "W" ? 1 : TILE_SIZE - 5;
        if (!nWood) drawBollard(postX, 0);
        if (!sWood) drawBollard(postX, TILE_SIZE - 4);
      };

      if (!wWood && !isWaterLikeTile(wId) && wId !== TileType.Void) {
        blendLandRamp(wId, "W");
      }
      if (!eWood && !isWaterLikeTile(eId) && eId !== TileType.Void) {
        blendLandRamp(eId, "E");
      }
      if (!nWood && !isWaterLikeTile(nId) && nId !== TileType.Void) {
        blendLandRamp(nId, "N");
      }
    } else if (sId !== TileType.WoodFloor && sId !== TileType.WoodWall) {
      // Crisp 1px wooden step lip along the south edge of indoor Timber Workshop doorways
      for (let x = 0; x < TILE_SIZE; x++) {
        const idx = ((TILE_SIZE - 1) * TILE_SIZE + x) * 4;
        out[idx] = 62;
        out[idx + 1] = 40;
        out[idx + 2] = 26;
        out[idx + 3] = 255;
      }
    }
  }

  // =========================================================================
  // UNIFIED SINGLE-PASS WATER SHORELINE RENDERER (Zero multi-terrain shore glitches!)
  // Computes ONE continuous land-vs-water distance field across ALL land neighbors
  // (excluding WoodFloor piers!) so mixed shorelines NEVER produce competing foam rings,
  // blue cracks, or triangular snow/sand wedges!
  // =========================================================================
  if (isOverWater) {
    const isShoreLand = (nid: number): boolean =>
      nid !== TileType.Void && !isWaterLikeTile(nid) && nid !== TileType.WoodFloor;

    const nbLand: NeighborMask8 = {
      n: isShoreLand(nId),
      s: isShoreLand(sId),
      w: isShoreLand(wId),
      e: isShoreLand(eId),
      nw: isShoreLand(nwId),
      ne: isShoreLand(neId),
      sw: isShoreLand(swId),
      se: isShoreLand(seId),
    };

    const hasAnyLand =
      nbLand.n || nbLand.s || nbLand.w || nbLand.e || nbLand.nw || nbLand.ne || nbLand.sw || nbLand.se;

    if (hasAnyLand) {
      // Choose ONE cohesive bank terrain for this water tile (preferring cardinal neighbors over diagonals
      // so a stray diagonal Snow/Grass tile NEVER cuts a wedge into a Sand/Dirt shore!)
      const counts = new Map<number, number>();
      const addVote = (nid: number, weight: number) => {
        if (!isShoreLand(nid)) return;
        counts.set(nid, (counts.get(nid) ?? 0) + weight);
      };
      addVote(nId, 4);
      addVote(sId, 4);
      addVote(wId, 4);
      addVote(eId, 4);
      addVote(nwId, 1);
      addVote(neId, 1);
      addVote(swId, 1);
      addVote(seId, 1);

      let primaryLandId: number = TileType.DirtAutumn;
      let bestVote = -1;
      for (const [lid, vote] of counts.entries()) {
        if (vote > bestVote) {
          bestVote = vote;
          primaryLandId = lid;
        }
      }

      const primaryRule = getRule(primaryLandId);
      const rawStyle = primaryRule?.edgeStyle ?? "soil";
      const shoreStyle: Exclude<TerrainEdgeStyle, "none" | "shore"> =
        rawStyle === "none" || rawStyle === "shore" ? "soil" : rawStyle;
      const hiList = tileVariants.get(primaryLandId);
      if (hiList && hiList.length > 0) {
        const hiTile = hiList[tileVariantHash(tx, ty, hiList.length)]!;
        const dist = buildEdgeDistanceField(nbLand, shoreStyle, tx, ty);
        applyFeatheredComposite(out, hiTile, dist, shoreStyle, true, overlayOnly, tx, ty, isToxicSwamp);
      }
    }
  } else {
    // On Land tiles: ONLY 3D rocky cliffs (CliffWall / CaveWall, edgeStyle === "rock") overlay on top!
    const higherSet = new Map<number, TerrainBlendRule>();
    for (const nid of neighborIds) {
      if (nid === selfId || nid === TileType.Void) continue;
      const nr = getRule(nid);
      if (!nr) continue;
      if (
        !overlayOnly &&
        nr.blendPriority > selfRule.blendPriority &&
        nr.edgeStyle === "rock" &&
        !isOrganicGroundTile(nid)
      ) {
        higherSet.set(nid, nr);
      }
    }

    const sortedHigher = Array.from(higherSet.values()).sort(
      (a, b) => a.blendPriority - b.blendPriority || a.tileId - b.tileId
    );

    for (const hiRule of sortedHigher) {
      const hiList = tileVariants.get(hiRule.tileId);
      if (!hiList || hiList.length === 0) continue;
      const hiTile = hiList[tileVariantHash(tx, ty, hiList.length)]!;

      const matchesHi = (nid: number): boolean => {
        if (nid === hiRule.tileId) return true;
        const nr = getRule(nid);
        return Boolean(nr && nr.blendPriority > hiRule.blendPriority && nr.edgeStyle !== "none");
      };

      const nb: NeighborMask8 = {
        n: matchesHi(nId),
        s: matchesHi(sId),
        w: matchesHi(wId),
        e: matchesHi(eId),
        nw: matchesHi(nwId),
        ne: matchesHi(neId),
        sw: matchesHi(swId),
        se: matchesHi(seId),
      };

      const dist = buildEdgeDistanceField(
        nb,
        hiRule.edgeStyle as Exclude<TerrainEdgeStyle, "none" | "shore">,
        tx,
        ty
      );
      applyFeatheredComposite(
        out,
        hiTile,
        dist,
        hiRule.edgeStyle as Exclude<TerrainEdgeStyle, "none" | "shore">,
        false,
        overlayOnly,
        tx,
        ty
      );
    }
  }

  // =========================================================================
  // SUBMERGED WOODEN DOCK PILINGS, WATER SHADOWS & RIPPLES (On Water Tiles Beside Docks!)
  // =========================================================================
  if (isOverWater) {
    const blendWaterOverlay = (px: number, py: number, r: number, g: number, b: number, a: number) => {
      if (px < 0 || py < 0 || px >= TILE_SIZE || py >= TILE_SIZE) return;
      const idx = (py * TILE_SIZE + px) * 4;
      if (overlayOnly) {
        // Composite cleanly over existing shore overlay pixels
        const prevA = out[idx + 3]! / 255;
        const newA = a / 255;
        const outA = newA + prevA * (1 - newA);
        if (outA <= 0) return;
        out[idx] = clampByte((r * newA + out[idx]! * prevA * (1 - newA)) / outA);
        out[idx + 1] = clampByte((g * newA + out[idx + 1]! * prevA * (1 - newA)) / outA);
        out[idx + 2] = clampByte((b * newA + out[idx + 2]! * prevA * (1 - newA)) / outA);
        out[idx + 3] = clampByte(outA * 255);
      } else {
        const mix = a / 255;
        out[idx] = clampByte(out[idx]! * (1 - mix) + r * mix);
        out[idx + 1] = clampByte(out[idx + 1]! * (1 - mix) + g * mix);
        out[idx + 2] = clampByte(out[idx + 2]! * (1 - mix) + b * mix);
      }
    };

    // Directly SOUTH of a wooden dock: soft cast water shadow + sturdy oak pilings + pale water ripples!
    if (nId === TileType.WoodFloor) {
      for (let y = 0; y < 5; y++) {
        const shadowA = y === 0 ? 115 : y === 1 ? 86 : y === 2 ? 62 : y === 3 ? 38 : 18;
        for (let x = 0; x < TILE_SIZE; x++) {
          blendWaterOverlay(x, y, 14, 34, 54, shadowA);
        }
      }

      // Draw sturdy vertical pilings under dock edges & evenly spaced spans!
      const pilingXs: number[] = [];
      if (nwId !== TileType.WoodFloor) pilingXs.push(1);
      if (neId !== TileType.WoodFloor) pilingXs.push(TILE_SIZE - 4);
      if (pilingXs.length === 0 && (tx & 1) === 0) pilingXs.push(6);
      else if (pilingXs.length === 0) pilingXs.push(10);

      for (const px0 of pilingXs) {
        for (let py = 0; py <= 7; py++) {
          for (let dx = -1; dx <= 3; dx++) {
            const x = px0 + dx;
            const isOutline = dx === -1 || dx === 3 || py === 7;
            if (isOutline) {
              if (py === 7 && (dx === -1 || dx === 3)) continue; // rounded submerged post foot
              blendWaterOverlay(x, py, 20, 17, 24, py >= 6 ? 195 : 245);
            } else {
              // Wet aged timber post darkening toward waterline
              const wet = py >= 5 ? 0.68 : py >= 3 ? 0.84 : 1.0;
              const colMod = dx === 0 ? 1.08 : dx === 2 ? 0.8 : 0.96;
              blendWaterOverlay(
                x,
                py,
                clampByte(108 * wet * colMod),
                clampByte(72 * wet * colMod),
                clampByte(46 * wet * colMod),
                255
              );
            }
          }
        }
        // Delicate pale turquoise or toxic green water-lapping ripple ring around each submerged piling base!
        const ripR = isToxicSwamp ? 142 : 214;
        const ripG = isToxicSwamp ? 236 : 246;
        const ripB = isToxicSwamp ? 84 : 255;
        blendWaterOverlay(px0 - 2, 7, ripR, ripG, ripB, 165);
        blendWaterOverlay(px0 + 4, 7, ripR, ripG, ripB, 165);
        for (let dx = -1; dx <= 3; dx++) {
          blendWaterOverlay(px0 + dx, 8, ripR, ripG, ripB, dx === 1 ? 180 : 120);
        }
      }
    }

    // Subtle soft dock-edge reflection shadows on Water east/west/north of the wooden pier (ZERO mud bank!)
    if (wId === TileType.WoodFloor) {
      for (let y = 0; y < TILE_SIZE; y++) {
        blendWaterOverlay(0, y, 14, 34, 54, 72);
        blendWaterOverlay(1, y, 14, 34, 54, 34);
      }
    }
    if (eId === TileType.WoodFloor) {
      for (let y = 0; y < TILE_SIZE; y++) {
        blendWaterOverlay(TILE_SIZE - 1, y, 14, 34, 54, 64);
        blendWaterOverlay(TILE_SIZE - 2, y, 14, 34, 54, 28);
      }
    }
    if (sId === TileType.WoodFloor) {
      for (let x = 0; x < TILE_SIZE; x++) {
        blendWaterOverlay(x, TILE_SIZE - 1, 14, 34, 54, 48);
      }
    }
  }

  // Soft CoA Ground/Interior Drop Shadow cast immediately SOUTH of architectural WoodWall / StoneWall!
  if (!overlayOnly && (nId === TileType.WoodWall || nId === TileType.StoneWall)) {
    const shadowStrength = [0.74, 0.84, 0.93];
    for (let y = 0; y < shadowStrength.length; y++) {
      const f = shadowStrength[y]!;
      for (let x = 0; x < TILE_SIZE; x++) {
        const idx = (y * TILE_SIZE + x) * 4;
        out[idx] = clampByte(out[idx]! * f);
        out[idx + 1] = clampByte(out[idx + 1]! * f);
        out[idx + 2] = clampByte(out[idx + 2]! * f);
      }
    }
  }

  return { width: TILE_SIZE, height: TILE_SIZE, data: out };
}

/**
 * Renders one standalone 16x16 transparent OpenTibia / LDtk Auto-Layer border overlay piece
 * from a terrain's sample texture + edge style. Used to bake `varendal_terrain_autotiles.png`!
 */
export function renderAutoBorderPiece(
  hiTile: TileRgba,
  edgeStyle: TerrainEdgeStyle,
  piece: AutoBorderPieceId
): TileRgba {
  const out = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
  if (edgeStyle === "none" || edgeStyle === "shore") {
    return { width: TILE_SIZE, height: TILE_SIZE, data: out };
  }

  const nb: NeighborMask8 = {
    n: piece === "N" || piece === "innerNW" || piece === "innerNE",
    s: piece === "S" || piece === "innerSW" || piece === "innerSE",
    w: piece === "W" || piece === "innerNW" || piece === "innerSW",
    e: piece === "E" || piece === "innerNE" || piece === "innerSE",
    nw: piece === "outerNW",
    ne: piece === "outerNE",
    sw: piece === "outerSW",
    se: piece === "outerSE",
  };

  const dist = buildEdgeDistanceField(nb, edgeStyle, 0, 0);
  applyFeatheredComposite(out, hiTile, dist, edgeStyle, false, true, 0, 0);
  return { width: TILE_SIZE, height: TILE_SIZE, data: out };
}
