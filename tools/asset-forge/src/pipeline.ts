import { PNG } from "pngjs";
import {
  buildOklabPalette,
  hexToRgb,
  nearestPaletteColor,
  oklabDistSq,
  rgbToOklab,
  type PaletteEntry,
  type RgbColor,
} from "./oklab.js";

export type SpriteArchetypeId =
  | "item_icon"
  | "paperdoll_equipment"
  | "mob_character"
  | "ground_tile"
  | "large_structure"
  | "spell_vfx";

export type DirectionalMode = "none" | "4dir_mirror" | "4dir_full";
export type DirectionName = "down" | "up" | "left" | "right";
export const CANONICAL_DIRECTIONS: DirectionName[] = ["down", "up", "left", "right"];

export interface ForgeOptions {
  targetWidth: number;
  targetHeight: number;
  /** Legacy square shorthand (used if targetWidth/targetHeight omitted) */
  targetSize?: number;
  paletteHexes: string[];
  outlineHex: string;
  enableOutline: boolean;
  /** Full-bleed edge-to-edge mode for seamless 16x16 ground tiles (no cropping/padding) */
  fullBleedTile?: boolean;
  chromaHex: string | "auto" | "none";
  chromaTolerance: number; // Oklab distance threshold (0.06..0.30)
  footBaselinePadding: number; // px from bottom edge (e.g. 4 => y=28 on 32x32)
  /**
   * Vertical frame alignment:
   * - "bottom" (default): pins bottom pixel to footBaselinePadding (ground/walking mobs, props)
   * - "center": centers each frame vertically so flying/flapping mobs sweep wings cleanly above & below torso
   */
  verticalAlign?: "bottom" | "center";
  /** Split multi-panel AI sheets (e.g. 2 cols x 3 rows for 4-dir walk, 4 cols x 3 rows for 4-dir fly) */
  sheetCols?: number;
  sheetRows?: number;
  /**
   * 4-directional RPG mob/creature assembly:
   * - "none": standard cols x rows grid
   * - "4dir_mirror": input has 3 directions (Down, Up, Right) -> auto-mirrors Right into Left row -> canonical 4 rows [down, up, left, right]
   * - "4dir_full": input already has all 4 rows [down, up, left, right] (for asymmetric mobs or reloading saved sheets)
   */
  directionalMode?: DirectionalMode;
  /** Keep identical scale factor across all frames/directions so turning never shrinks/grows the sprite (default true for multi-frame) */
  uniformScale?: boolean;
  /** Convert dominant chromatic color family into Varendal GPU Dye Mask sentinels (#400040..#f800f8) */
  generateDyeMask?: boolean;
  /** Extract high-luminance / glowing pixels into Pass 3 Emissive overlay PNG */
  extractEmissive?: boolean;
  emissiveThreshold?: number; // 0..1 brightness/saturation score (default 0.72)
  /** Slice large structures into 16x16 LDtk tiles & optional base/overhead split */
  sliceTileSize?: number; // 16 for LDtk
  overheadSplitRow?: number; // tile row from top above which pixels belong to overhead canopy/roof
}

export interface ForgeStats {
  inputDimensions: string;
  outputDimensions: string;
  frameCount: number;
  sheetCols: number;
  sheetRows: number;
  directions?: DirectionName[];
  detectedGrid?: string;
  bgPixelsRemoved: number;
  specklesRemoved: number;
  outlinePixelsAdded: number;
  uniqueColorsOut: number;
  tileGrid?: { cols: number; rows: number; tileSize: number };
}

export interface SlicedTile {
  col: number;
  row: number;
  isEmpty: boolean;
  png: PNG;
}

export interface ForgeResult {
  /** Primary forged sprite (stitched 2D grid of sheetCols x sheetRows frames) */
  png: PNG;
  /** Individual frames in row-major order (length = sheetCols * sheetRows) */
  frames: PNG[];
  /** Output grid columns (frames per direction/row) */
  sheetCols: number;
  /** Output grid rows (4 for directional mobs: down, up, left, right) */
  sheetRows: number;
  /** Canonical direction row labels if directionalMode != "none" */
  directions?: DirectionName[];
  /** Optional GPU dye-mask version using Varendal magenta sentinel ramp */
  dyeMaskPng?: PNG;
  /** Optional Pass 3 emissive glow layer (only glowing pixels on transparent bg) */
  emissivePng?: PNG;
  /** Optional 16x16 sliced tiles for large LDtk structures */
  slicedTiles?: SlicedTile[];
  /** Optional Y-sort split layers for walk-behind structures */
  structureBasePng?: PNG;
  structureOverheadPng?: PNG;
  stats: ForgeStats;
}

const DYE_SENTINELS: Array<[number, number, number]> = [
  [64, 0, 64], // #400040 shadow
  [128, 0, 128], // #800080 mid
  [192, 0, 192], // #c000c0 highlight
  [248, 0, 248], // #f800f8 accent
];

function getIdx(x: number, y: number, w: number): number {
  return (y * w + x) * 4;
}

function clonePng(src: PNG): PNG {
  const copy = new PNG({ width: src.width, height: src.height });
  src.data.copy(copy.data);
  return copy;
}

export function flipPngHorizontal(src: PNG): PNG {
  const out = new PNG({ width: src.width, height: src.height });
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const si = getIdx(x, y, src.width);
      const di = getIdx(src.width - 1 - x, y, src.width);
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  }
  return out;
}

interface ContentBounds {
  minX: number;
  minY: number;
  cropW: number;
  cropH: number;
  empty: boolean;
}

function measureContentBounds(png: PNG): ContentBounds {
  const { width: w, height: h, data } = png;
  let bx0 = w;
  let by0 = h;
  let bx1 = -1;
  let by1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[getIdx(x, y, w) + 3]! > 128) {
        if (x < bx0) bx0 = x;
        if (x > bx1) bx1 = x;
        if (y < by0) by0 = y;
        if (y > by1) by1 = y;
      }
    }
  }
  if (bx1 < bx0 || by1 < by0) {
    return { minX: 0, minY: 0, cropW: 0, cropH: 0, empty: true };
  }
  return { minX: bx0, minY: by0, cropW: bx1 - bx0 + 1, cropH: by1 - by0 + 1, empty: false };
}

function cropRect(src: PNG, x0: number, y0: number, w: number, h: number): PNG {
  const out = new PNG({ width: w, height: h });
  out.data.fill(0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      const sy = y0 + y;
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
      const si = getIdx(sx, sy, src.width);
      const di = getIdx(x, y, w);
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  }
  return out;
}

/**
 * Step 1: Flood-fill border chroma/background removal + anti-aliased fringe halo cleanup
 */
function removeBackground(
  png: PNG,
  chromaHex: string | "auto" | "none",
  tolerance: number
): number {
  if (chromaHex === "none") return 0;
  const { width: w, height: h, data } = png;

  // Detect native RGBA transparency (e.g. Nano Banana 3 alpha PNGs or transparent uploads!)
  // so we never strip sprite colors or apply green-screen despill on already-transparent art.
  let borderTotal = 0;
  let borderTransparent = 0;
  for (let x = 0; x < w; x++) {
    borderTotal += 2;
    if (data[getIdx(x, 0, w) + 3]! < 24) borderTransparent++;
    if (data[getIdx(x, h - 1, w) + 3]! < 24) borderTransparent++;
  }
  for (let y = 1; y < h - 1; y++) {
    borderTotal += 2;
    if (data[getIdx(0, y, w) + 3]! < 24) borderTransparent++;
    if (data[getIdx(w - 1, y, w) + 3]! < 24) borderTransparent++;
  }
  if (borderTotal > 0 && borderTransparent / borderTotal >= 0.65) {
    let cleaned = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3]!;
      if (a < 140) {
        if (a > 0) cleaned++;
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
      } else {
        data[i + 3] = 255;
      }
    }
    return cleaned;
  }

  let bgRgb: RgbColor;
  if (chromaHex === "auto") {
    // Sample multiple border points for robust background detection on AI outputs
    const probes: Array<[number, number]> = [
      [0, 0],
      [w - 1, 0],
      [0, h - 1],
      [w - 1, h - 1],
      [Math.floor(w / 2), 0],
      [0, Math.floor(h / 2)],
      [w - 1, Math.floor(h / 2)],
    ];
    let r = 0,
      g = 0,
      b = 0,
      count = 0;
    for (const [cx, cy] of probes) {
      const i = getIdx(cx!, cy!, w);
      if ((data[i + 3] ?? 0) > 20) {
        r += data[i]!;
        g += data[i + 1]!;
        b += data[i + 2]!;
        count++;
      }
    }
    if (count === 0) return 0; // Already transparent
    bgRgb = { r: r / count, g: g / count, b: b / count };
  } else {
    bgRgb = hexToRgb(chromaHex);
  }

  const bgLab = rgbToOklab(bgRgb.r, bgRgb.g, bgRgb.b);
  const isGreenScreen = bgRgb.g > Math.max(bgRgb.r, bgRgb.b) + 45;
  const isMagentaScreen = bgRgb.r > bgRgb.g + 45 && bgRgb.b > bgRgb.g + 45;
  const tolSq = tolerance * tolerance;
  const visited = new Uint8Array(w * h);
  const queue: number[] = [];

  const tryPush = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    const idx = p * 4;
    const a = data[idx + 3]!;
    if (a < 24) {
      visited[p] = 1;
      queue.push(p);
      return;
    }
    const lab = rgbToOklab(data[idx]!, data[idx + 1]!, data[idx + 2]!);
    if (oklabDistSq(lab, bgLab) <= tolSq) {
      visited[p] = 1;
      queue.push(p);
    }
  };

  for (let x = 0; x < w; x++) {
    tryPush(x, 0);
    tryPush(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }

  let removed = 0;
  let head = 0;
  while (head < queue.length) {
    const p = queue[head++]!;
    const x = p % w;
    const y = Math.floor(p / w);
    const idx = p * 4;
    if (data[idx + 3]! > 0) {
      data[idx] = 0;
      data[idx + 1] = 0;
      data[idx + 2] = 0;
      data[idx + 3] = 0;
      removed++;
    }
    tryPush(x + 1, y);
    tryPush(x - 1, y);
    tryPush(x, y + 1);
    tryPush(x, y - 1);
  }

  // Also strip enclosed interior chroma-key pockets (e.g. lime-green / magenta gaps trapped
  // between raised bat wings and head/ears that outer border flood-fill cannot reach!).
  const isPureChromaKey = isGreenScreen || isMagentaScreen;
  if (isPureChromaKey) {
    const holeTolSq = (tolerance * 0.82) * (tolerance * 0.82);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = getIdx(x, y, w);
        if (data[idx + 3]! < 128) continue;
        const r = data[idx]!;
        const g = data[idx + 1]!;
        const b = data[idx + 2]!;
        const strongChroma = isGreenScreen
          ? g > Math.max(r, b) + 60 && g > 140
          : r > g + 60 && b > g + 60;
        if (!strongChroma) continue;
        const lab = rgbToOklab(r, g, b);
        if (oklabDistSq(lab, bgLab) <= holeTolSq) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
          removed++;
        }
      }
    }
  }

  // Strip soft anti-aliased alpha fringe halos & chroma bleed on border pixels + Hollywood despill!
  const fringeTolSq = (tolerance * 1.45) * (tolerance * 1.45);
  const snapshot = new Uint8Array(data);
  const isBg = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return true;
    return snapshot[getIdx(x, y, w) + 3]! < 128;
  };
  const nearBg = (x: number, y: number, radius: number) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (isBg(x + dx, y + dy)) return true;
      }
    }
    return false;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = getIdx(x, y, w);
      const a = snapshot[idx + 3]!;
      if (a < 140) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }
      if (nearBg(x, y, 2)) {
        const r = snapshot[idx]!;
        const g = snapshot[idx + 1]!;
        const b = snapshot[idx + 2]!;
        const lab = rgbToOklab(r, g, b);
        if (oklabDistSq(lab, bgLab) <= fringeTolSq) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
          removed++;
          continue;
        }
        // Classic chroma-key despill: removes JPEG green/magenta bleed on dark outlines!
        if (isGreenScreen && g > Math.max(r, b) + 6) {
          data[idx + 1] = Math.max(r, b);
        } else if (isMagentaScreen && r > g + 10 && b > g + 10) {
          const avg = Math.min(r, b, g + 8);
          data[idx] = avg;
          data[idx + 2] = avg;
        }
      }
      data[idx + 3] = 255;
    }
  }

  return removed;
}

/**
 * Step 2: Medoid Super-Pixel Downscale (picks the most representative non-blended pixel inside each
 * cell rather than blurring or randomly aliasing!) + Unified Multi-Panel Scale + Foot-Baseline Alignment.
 * Includes high-contrast detail preservation so tiny 16x16 critters never lose their 1px black eyes!
 */
function downscaleSmart(
  src: PNG,
  targetW: number,
  targetH: number,
  outlineReserve: number,
  footBaselinePadding: number,
  fullBleedTile: boolean,
  sharedBounds?: { maxCropW: number; maxCropH: number },
  precomputedBounds?: ContentBounds,
  verticalAlign: "bottom" | "center" = "bottom"
): PNG {
  const { width: w, height: h, data } = src;
  const out = new PNG({ width: targetW, height: targetH });
  out.data.fill(0);

  let minX = 0,
    minY = 0,
    cropW = w,
    cropH = h,
    dstW = targetW,
    dstH = targetH,
    offsetX = 0,
    offsetY = 0;

  if (!fullBleedTile) {
    const b = precomputedBounds ?? measureContentBounds(src);
    if (b.empty) return out;
    minX = b.minX;
    minY = b.minY;
    cropW = b.cropW;
    cropH = b.cropH;

    const isTiny = Math.min(targetW, targetH) <= 20;
    const availW = Math.max(4, targetW - outlineReserve * 2 - (isTiny ? 0 : 2));
    const availH =
      verticalAlign === "center"
        ? Math.max(4, targetH - outlineReserve * 2 - (isTiny ? 0 : 2))
        : Math.max(4, targetH - footBaselinePadding - outlineReserve - (isTiny ? 0 : 1));
    const refW = sharedBounds ? Math.max(cropW, sharedBounds.maxCropW) : cropW;
    const refH = sharedBounds ? Math.max(cropH, sharedBounds.maxCropH) : cropH;
    const scale = Math.min(availW / refW, availH / refH);
    dstW = Math.max(1, Math.min(targetW, Math.round(cropW * scale)));
    dstH = Math.max(1, Math.min(targetH, Math.round(cropH * scale)));
    offsetX = Math.floor((targetW - dstW) / 2);
    offsetY =
      verticalAlign === "center"
        ? Math.max(0, Math.floor((targetH - dstH) / 2))
        : Math.max(0, targetH - footBaselinePadding - dstH);
  }

  // Sample 3x3 sub-points per output pixel and pick the Oklab medoid foreground pixel (crisp, no mud!)
  // Tighter interior offsets on tiny <=20px sprites prevent grazing adjacent 1px eyes/outlines
  const preserveTinyDetails = !fullBleedTile && Math.min(targetW, targetH) <= 20;
  const subOffsets = preserveTinyDetails ? [0.3, 0.5, 0.7] : [0.22, 0.5, 0.78];

  for (let dy = 0; dy < dstH; dy++) {
    for (let dx = 0; dx < dstW; dx++) {
      const fgSamples: Array<{ r: number; g: number; b: number; L: number; a: number; ob: number }> = [];
      for (const oy of subOffsets) {
        const sy = minY + Math.min(cropH - 1, Math.floor(((dy + oy) / dstH) * cropH));
        for (const ox of subOffsets) {
          const sx = minX + Math.min(cropW - 1, Math.floor(((dx + ox) / dstW) * cropW));
          const si = getIdx(sx, sy, w);
          if (fullBleedTile || data[si + 3]! > 128) {
            const r = data[si]!;
            const g = data[si + 1]!;
            const b = data[si + 2]!;
            const lab = rgbToOklab(r, g, b);
            fgSamples.push({ r, g, b, L: lab.L, a: lab.a, ob: lab.b });
          }
        }
      }

      // Require >= 4/9 foreground coverage (prevents puffy outlines while preserving thin sword blades)
      if (!fullBleedTile && fgSamples.length < 4) continue;
      if (fgSamples.length === 0) continue;

      let bestSample = fgSamples[0]!;

      // Tiny-sprite eye/detail preservation: inside bright interior cells (like a 16x16 white chicken),
      // don't let 6 bright feather samples outvote 3 crisp dark eye pixels!
      let pickedSpecial = false;
      if (preserveTinyDetails && fgSamples.length >= 7) {
        let sumL = 0;
        let darkCount = 0;
        let darkest = fgSamples[0]!;
        for (const s of fgSamples) {
          sumL += s.L;
          if (s.L < 0.28) {
            darkCount++;
            if (s.L < darkest.L) darkest = s;
          }
        }
        const avgL = sumL / fgSamples.length;
        const isInterior = dx > 1 && dx < dstW - 2 && dy > 1 && dy < dstH - 2;
        if (isInterior && avgL > 0.56 && darkCount >= 3 && darkCount <= 4) {
          bestSample = darkest;
          pickedSpecial = true;
        }
      }

      if (!pickedSpecial) {
        // Pick medoid sample (minimum sum of Oklab distances to other foreground samples in cell)
        let bestScore = Infinity;
        for (let i = 0; i < fgSamples.length; i++) {
          const s1 = fgSamples[i]!;
          let sum = 0;
          for (let j = 0; j < fgSamples.length; j++) {
            if (i === j) continue;
            const s2 = fgSamples[j]!;
            const dL = s1.L - s2.L;
            const da = s1.a - s2.a;
            const db = s1.ob - s2.ob;
            sum += dL * dL + da * da + db * db;
          }
          if (sum < bestScore) {
            bestScore = sum;
            bestSample = s1;
          }
        }
      }

      const di = getIdx(offsetX + dx, offsetY + dy, targetW);
      out.data[di] = bestSample.r;
      out.data[di + 1] = bestSample.g;
      out.data[di + 2] = bestSample.b;
      out.data[di + 3] = 255;
    }
  }

  return out;
}

/** Step 3: Oklab Perceptual Palette Quantization */
function quantizeOklab(png: PNG, palette: PaletteEntry[]): number {
  const used = new Set<string>();
  const { data } = png;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) {
      data[i + 3] = 0;
      continue;
    }
    const match = nearestPaletteColor(data[i]!, data[i + 1]!, data[i + 2]!, palette);
    data[i] = match.rgb.r;
    data[i + 1] = match.rgb.g;
    data[i + 2] = match.rgb.b;
    data[i + 3] = 255;
    used.add(match.hex);
  }
  return used.size;
}

/** Step 4: Remove isolated 1px orphan noise speckles */
function removeOrphanSpeckles(png: PNG): number {
  const { width: w, height: h, data } = png;
  const copy = new Uint8Array(data);
  let removed = 0;

  const opaque = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return copy[getIdx(x, y, w) + 3]! > 128;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!opaque(x, y)) continue;
      const neighbors =
        (opaque(x - 1, y) ? 1 : 0) +
        (opaque(x + 1, y) ? 1 : 0) +
        (opaque(x, y - 1) ? 1 : 0) +
        (opaque(x, y + 1) ? 1 : 0);
      if (neighbors === 0) {
        const idx = getIdx(x, y, w);
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        removed++;
      }
    }
  }
  return removed;
}

/**
 * Step 5: Smart Crisp 1px Dark Outline Pass
 * - Normalizes any existing dark border pixel cleanly to exact outlineHex (#141118)
 * - Adds a 1px outline ONLY outside bright exposed edge pixels (never creates muddy 2px double-outlines
 *   when Nano Banana already drew a crisp dark outline!)
 */
function addOutline(png: PNG, outlineHex: string): number {
  const { width: w, height: h, data } = png;
  const src = new Uint8Array(data);
  const rgb = hexToRgb(outlineHex);
  let added = 0;

  const opaque = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return src[getIdx(x, y, w) + 3]! > 128;
  };

  const isDarkOutline = (x: number, y: number) => {
    if (!opaque(x, y)) return false;
    const i = getIdx(x, y, w);
    const lum = 0.299 * src[i]! + 0.587 * src[i + 1]! + 0.114 * src[i + 2]!;
    return lum < 56;
  };

  // Pass A: Normalize existing dark silhouette border pixels to canonical #141118
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!opaque(x, y)) continue;
      const touchesTransparent =
        !opaque(x - 1, y) || !opaque(x + 1, y) || !opaque(x, y - 1) || !opaque(x, y + 1);
      if (touchesTransparent && isDarkOutline(x, y)) {
        const idx = getIdx(x, y, w);
        data[idx] = rgb.r;
        data[idx + 1] = rgb.g;
        data[idx + 2] = rgb.b;
        data[idx + 3] = 255;
      }
    }
  }

  // Pass B: Add 1px outline outside bright un-outlined edges only (no double-thick outlines!)
  const hasBrightNeighbor = (x: number, y: number) => {
    const dirs: Array<[number, number]> = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ];
    for (const [nx, ny] of dirs) {
      if (opaque(nx, ny) && !isDarkOutline(nx, ny)) return true;
    }
    return false;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (opaque(x, y)) continue;
      if (hasBrightNeighbor(x, y)) {
        const idx = getIdx(x, y, w);
        data[idx] = rgb.r;
        data[idx + 1] = rgb.g;
        data[idx + 2] = rgb.b;
        data[idx + 3] = 255;
        added++;
      }
    }
  }
  return added;
}

/**
 * Auto-converts the sprite's dominant chromatic hue family into Varendal's 4-tone GPU Dye Mask
 * sentinel colors (#400040, #800080, #c000c0, #f800f8), preserving outlines, skin & neutral grays!
 */
export function buildGpuDyeMask(src: PNG, outlineHex = "#141118"): PNG {
  const out = clonePng(src);
  const outlineRgb = hexToRgb(outlineHex);
  const hueBins = new Array<number>(12).fill(0);

  const rgbToHsv = (r: number, g: number, b: number) => {
    const rn = r / 255,
      gn = g / 255,
      bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    const s = max === 0 ? 0 : d / max;
    let h = 0;
    if (d !== 0) {
      if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
      else if (max === gn) h = ((bn - rn) / d + 2) * 60;
      else h = ((rn - gn) / d + 4) * 60;
    }
    return { h, s, v: max };
  };

  // Find dominant chromatic hue bin (ignoring outline & near-neutrals)
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3]! < 128) continue;
    const r = out.data[i]!,
      g = out.data[i + 1]!,
      b = out.data[i + 2]!;
    if (r === outlineRgb.r && g === outlineRgb.g && b === outlineRgb.b) continue;
    const { h, s, v } = rgbToHsv(r, g, b);
    if (s > 0.24 && v > 0.16) {
      hueBins[Math.floor(h / 30) % 12]!++;
    }
  }

  let dominantBin = 0;
  for (let b = 1; b < 12; b++) {
    if (hueBins[b]! > hueBins[dominantBin]!) dominantBin = b;
  }
  const targetHue = dominantBin * 30 + 15;

  // Map pixels within +/- 48 deg of dominant hue into 4 luminance-ranked magenta sentinels
  const candidates: Array<{ idx: number; lum: number }> = [];
  for (let i = 0; i < out.data.length; i += 4) {
    if (out.data[i + 3]! < 128) continue;
    const r = out.data[i]!,
      g = out.data[i + 1]!,
      b = out.data[i + 2]!;
    if (r === outlineRgb.r && g === outlineRgb.g && b === outlineRgb.b) continue;
    const { h, s, v } = rgbToHsv(r, g, b);
    if (s < 0.2) continue;
    const diff = Math.min(Math.abs(h - targetHue), 360 - Math.abs(h - targetHue));
    if (diff <= 50) {
      candidates.push({ idx: i, lum: 0.299 * r + 0.587 * g + 0.114 * b + v * 25 });
    }
  }

  if (candidates.length > 0) {
    const minL = Math.min(...candidates.map((c) => c.lum));
    const maxL = Math.max(...candidates.map((c) => c.lum));
    const span = Math.max(1, maxL - minL);
    for (const c of candidates) {
      const norm = (c.lum - minL) / span;
      const tier = norm < 0.25 ? 0 : norm < 0.55 ? 1 : norm < 0.82 ? 2 : 3;
      const [mr, mg, mb] = DYE_SENTINELS[tier]!;
      out.data[c.idx] = mr;
      out.data[c.idx + 1] = mg;
      out.data[c.idx + 2] = mb;
    }
  }

  return out;
}

/**
 * Extracts vivid bright accent pixels (glowing blades, runes, eyes, fire) into a Pass 3 Emissive PNG
 */
export function extractEmissiveLayer(src: PNG, threshold = 0.72): PNG {
  const out = new PNG({ width: src.width, height: src.height });
  out.data.fill(0);

  for (let i = 0; i < src.data.length; i += 4) {
    if (src.data[i + 3]! < 128) continue;
    const r = src.data[i]! / 255;
    const g = src.data[i + 1]! / 255;
    const b = src.data[i + 2]! / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    const glowScore = max * 0.62 + sat * 0.38;
    if (glowScore >= threshold && max >= 0.58) {
      out.data[i] = src.data[i]!;
      out.data[i + 1] = src.data[i + 1]!;
      out.data[i + 2] = src.data[i + 2]!;
      out.data[i + 3] = 255;
    }
  }
  return out;
}

/** Slices a large forged structure into 16x16 LDtk tiles & optional Base / Overhead Y-sort PNGs */
export function sliceLargeStructure(
  src: PNG,
  tileSize = 16,
  overheadSplitRow?: number
): {
  tiles: SlicedTile[];
  cols: number;
  rows: number;
  basePng?: PNG;
  overheadPng?: PNG;
} {
  const cols = Math.max(1, Math.ceil(src.width / tileSize));
  const rows = Math.max(1, Math.ceil(src.height / tileSize));
  const tiles: SlicedTile[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const tilePng = cropRect(src, col * tileSize, row * tileSize, tileSize, tileSize);
      let isEmpty = true;
      for (let i = 3; i < tilePng.data.length; i += 4) {
        if (tilePng.data[i]! > 128) {
          isEmpty = false;
          break;
        }
      }
      tiles.push({ col, row, isEmpty, png: tilePng });
    }
  }

  let basePng: PNG | undefined;
  let overheadPng: PNG | undefined;
  if (overheadSplitRow !== undefined && overheadSplitRow > 0 && overheadSplitRow < rows) {
    const splitY = overheadSplitRow * tileSize;
    basePng = new PNG({ width: src.width, height: src.height });
    overheadPng = new PNG({ width: src.width, height: src.height });
    basePng.data.fill(0);
    overheadPng.data.fill(0);
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        const idx = getIdx(x, y, src.width);
        const dst = y < splitY ? overheadPng.data : basePng.data;
        dst[idx] = src.data[idx]!;
        dst[idx + 1] = src.data[idx + 1]!;
        dst[idx + 2] = src.data[idx + 2]!;
        dst[idx + 3] = src.data[idx + 3]!;
      }
    }
  }

  return { tiles, cols, rows, basePng, overheadPng };
}

function stitchFramesGrid(frames: PNG[], cols: number, rows: number): PNG {
  if (frames.length === 1) return clonePng(frames[0]!);
  const fw = frames[0]!.width;
  const fh = frames[0]!.height;
  const sheet = new PNG({ width: fw * cols, height: fh * rows });
  sheet.data.fill(0);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const f = frames[r * cols + c];
      if (!f) continue;
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          const si = getIdx(x, y, fw);
          const di = getIdx(c * fw + x, r * fh + y, sheet.width);
          sheet.data[di] = f.data[si]!;
          sheet.data[di + 1] = f.data[si + 1]!;
          sheet.data[di + 2] = f.data[si + 2]!;
          sheet.data[di + 3] = f.data[si + 3]!;
        }
      }
    }
  }
  return sheet;
}

interface SpanBand {
  start: number;
  end: number;
  pixels: number;
}

function findNonZeroBands(counts: number[], minSpan = 2, minPixels = 8): SpanBand[] {
  const bands: SpanBand[] = [];
  let inBand = false;
  let start = 0;
  let pixels = 0;
  for (let i = 0; i < counts.length; i++) {
    const c = counts[i] ?? 0;
    if (c > 0) {
      if (!inBand) {
        inBand = true;
        start = i;
        pixels = 0;
      }
      pixels += c;
    } else if (inBand) {
      const end = i - 1;
      if (end - start + 1 >= minSpan && pixels >= minPixels) {
        bands.push({ start, end, pixels });
      }
      inBand = false;
    }
  }
  if (inBand) {
    const end = counts.length - 1;
    if (end - start + 1 >= minSpan && pixels >= minPixels) {
      bands.push({ start, end, pixels });
    }
  }
  return bands;
}

/** Merge bands with smallest gap until targetCount remain (keeps detached crowns/hats with their row) */
function mergeClosestBands(bands: SpanBand[], targetCount: number): SpanBand[] {
  const out = bands.map((b) => ({ ...b }));
  while (out.length > targetCount && out.length > 1) {
    let bestIdx = 0;
    let bestGap = Infinity;
    for (let i = 0; i < out.length - 1; i++) {
      const gap = out[i + 1]!.start - out[i]!.end;
      if (gap < bestGap) {
        bestGap = gap;
        bestIdx = i;
      }
    }
    out[bestIdx] = {
      start: out[bestIdx]!.start,
      end: out[bestIdx + 1]!.end,
      pixels: out[bestIdx]!.pixels + out[bestIdx + 1]!.pixels,
    };
    out.splice(bestIdx + 1, 1);
  }
  return out;
}

/**
 * Safety net for individual multi-frame cells: if a cell accidentally captured TWO distinct
 * full-sized sprites separated by a wide empty central gap (e.g. an AI 4-col sheet cut in half),
 * isolate ONLY the single primary sprite so a frame never contains doubled/split halves!
 */
function isolateSingleSpriteInCell(cell: PNG): PNG {
  const { width: w, height: h, data } = cell;
  const xCounts = new Array<number>(w).fill(0);
  const colMinY = new Array<number>(w).fill(h);
  const colMaxY = new Array<number>(w).fill(-1);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[getIdx(x, y, w) + 3]! > 128) {
        xCounts[x]!++;
        if (y < colMinY[x]!) colMinY[x] = y;
        if (y > colMaxY[x]!) colMaxY[x] = y;
      }
    }
  }

  const rawBands = findNonZeroBands(xCounts, 2, Math.max(6, Math.floor(h * 0.35)));
  if (rawBands.length < 2) return cell;

  const bandHeights = rawBands.map((b) => {
    let y0 = h;
    let y1 = -1;
    for (let x = b.start; x <= b.end; x++) {
      if (colMinY[x]! < y0) y0 = colMinY[x]!;
      if (colMaxY[x]! > y1) y1 = colMaxY[x]!;
    }
    return Math.max(0, y1 - y0 + 1);
  });
  const maxW = Math.max(...rawBands.map((b) => b.end - b.start + 1));
  const maxH = Math.max(...bandHeights);

  // Merge tiny accessory gaps (< 14% of sprite width) so thin arms/weapons stay attached
  const merged: Array<SpanBand & { height: number }> = [];
  for (let i = 0; i < rawBands.length; i++) {
    const cur = { ...rawBands[i]!, height: bandHeights[i]! };
    const prev = merged[merged.length - 1];
    if (prev && cur.start - prev.end - 1 <= Math.max(2, Math.floor(maxW * 0.14))) {
      prev.end = cur.end;
      prev.pixels += cur.pixels;
      prev.height = Math.max(prev.height, cur.height);
    } else {
      merged.push(cur);
    }
  }

  if (merged.length < 2) return cell;

  // Check if we truly have 2+ separate full-sized sprites separated by a clear empty gap
  const majorSprites = merged.filter(
    (b) => b.end - b.start + 1 >= maxW * 0.42 && b.height >= maxH * 0.62
  );
  if (majorSprites.length < 2) return cell;

  // Pick the leftmost major sprite cleanly (consistent across frames!)
  const keep = majorSprites[0]!;
  const pad = Math.max(1, Math.floor((keep.end - keep.start + 1) * 0.12));
  const x0 = Math.max(0, keep.start - pad);
  const x1 = Math.min(w - 1, keep.end + pad);
  return cropRect(cell, x0, 0, x1 - x0 + 1, h);
}

/**
 * Projection-based sprite-island auto-slicer for multi-frame AI sheets:
 * Detects actual foreground row & column islands after background removal so:
 * - Uneven AI margins/spacing never clip heads, feet, or neighbors
 * - Extra AI columns (e.g. Nano Banana drawing 4 frames/row when 2 were requested) sample 1
 *   complete sprite per cell instead of cramming two sprites into one frame!
 */
function extractSmartPanels(
  cleanedSheet: PNG,
  cols: number,
  rows: number
): { panels: PNG[]; detectedGrid?: string } {
  const { width: w, height: h, data } = cleanedSheet;
  const cellW = Math.floor(w / cols);
  const cellH = Math.floor(h / rows);

  // 1. Detect row Y-bands across full sheet
  const yCounts = new Array<number>(h).fill(0);
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      if (data[getIdx(x, y, w) + 3]! > 128) rowSum++;
    }
    yCounts[y] = rowSum;
  }

  let yBands = findNonZeroBands(
    yCounts,
    Math.max(2, Math.floor(h * 0.02)),
    Math.max(12, Math.floor(w * h * 0.00012))
  );
  if (yBands.length > rows) {
    yBands = mergeClosestBands(yBands, rows);
  }
  const detectedRowsCount = yBands.length;

  const rowRanges: Array<{ y0: number; y1: number }> =
    yBands.length === rows
      ? yBands.map((b) => ({
          y0: Math.max(0, b.start - 1),
          y1: Math.min(h - 1, b.end + 1),
        }))
      : Array.from({ length: rows }, (_, r) => ({
          y0: r * cellH,
          y1: r === rows - 1 ? h - 1 : (r + 1) * cellH - 1,
        }));

  // 2. Within each row, detect standalone horizontal sprite islands
  const panels: PNG[] = [];
  const detectedColCounts: number[] = [];

  for (let r = 0; r < rows; r++) {
    const { y0, y1 } = rowRanges[r]!;
    const rowH = Math.max(1, y1 - y0 + 1);
    const xCounts = new Array<number>(w).fill(0);
    const colMinY = new Array<number>(w).fill(y1 + 1);
    const colMaxY = new Array<number>(w).fill(y0 - 1);

    for (let y = y0; y <= y1; y++) {
      for (let x = 0; x < w; x++) {
        if (data[getIdx(x, y, w) + 3]! > 128) {
          xCounts[x]!++;
          if (y < colMinY[x]!) colMinY[x] = y;
          if (y > colMaxY[x]!) colMaxY[x] = y;
        }
      }
    }

    const rawXBands = findNonZeroBands(xCounts, 2, Math.max(8, Math.floor(rowH * 0.35)));
    const richBands = rawXBands.map((b) => {
      let by0 = y1 + 1;
      let by1 = y0 - 1;
      for (let x = b.start; x <= b.end; x++) {
        if (colMinY[x]! < by0) by0 = colMinY[x]!;
        if (colMaxY[x]! > by1) by1 = colMaxY[x]!;
      }
      return { ...b, width: b.end - b.start + 1, height: Math.max(0, by1 - by0 + 1) };
    });

    // Merge tiny detached accessories (e.g. a floating sword tip or pixel) into their parent sprite
    const maxW = richBands.length > 0 ? Math.max(...richBands.map((b) => b.width)) : 1;
    const maxH = richBands.length > 0 ? Math.max(...richBands.map((b) => b.height)) : 1;
    const spriteBands: typeof richBands = [];
    for (const band of richBands) {
      const prev = spriteBands[spriteBands.length - 1];
      const gap = prev ? band.start - prev.end - 1 : Infinity;
      const isTinyFragment = band.width < maxW * 0.32 || band.height < maxH * 0.45;
      const prevIsTiny = prev ? prev.width < maxW * 0.32 || prev.height < maxH * 0.45 : false;
      const veryClose = gap <= Math.max(2, Math.floor(maxW * 0.12));

      if (prev && (veryClose || ((isTinyFragment || prevIsTiny) && gap <= Math.max(4, Math.floor(maxW * 0.38))))) {
        prev.end = band.end;
        prev.pixels += band.pixels;
        prev.width = prev.end - prev.start + 1;
        prev.height = Math.max(prev.height, band.height);
      } else {
        spriteBands.push({ ...band });
      }
    }

    // Filter out residual stray dust if we still have >= cols real sprites
    const majorBands =
      spriteBands.length >= cols
        ? spriteBands.filter((b) => b.width >= maxW * 0.34 && b.height >= maxH * 0.48)
        : spriteBands;
    const finalBands = majorBands.length >= cols ? majorBands : spriteBands;
    detectedColCounts.push(finalBands.length);

    if (finalBands.length === cols) {
      // Exact clean 1-sprite-per-column match!
      for (let c = 0; c < cols; c++) {
        const b = finalBands[c]!;
        const x0 = Math.max(0, b.start - 1);
        const x1 = Math.min(w - 1, b.end + 1);
        panels.push(cropRect(cleanedSheet, x0, y0, x1 - x0 + 1, rowH));
      }
    } else if (finalBands.length > cols) {
      // AI generated extra walk columns (e.g. 4 frames/row when 2 requested) -> pick 1 whole sprite per col!
      for (let c = 0; c < cols; c++) {
        const pickIdx =
          cols === 2 && finalBands.length >= 4
            ? c // [0, 1] = idle + first stride frame from a 4-frame RPG walk cycle
            : Math.min(finalBands.length - 1, Math.floor((c * finalBands.length) / cols));
        const b = finalBands[pickIdx]!;
        const x0 = Math.max(0, b.start - 1);
        const x1 = Math.min(w - 1, b.end + 1);
        panels.push(cropRect(cleanedSheet, x0, y0, x1 - x0 + 1, rowH));
      }
    } else {
      // Fallback: uniform slice across row + single-sprite split safety net
      for (let c = 0; c < cols; c++) {
        const sx0 = c * cellW;
        const sw = c === cols - 1 ? w - sx0 : cellW;
        const rawCell = cropRect(cleanedSheet, sx0, y0, sw, rowH);
        panels.push(isolateSingleSpriteInCell(rawCell));
      }
    }
  }

  const maxDetectedCols = detectedColCounts.length > 0 ? Math.max(...detectedColCounts) : cols;
  const detectedGrid =
    maxDetectedCols !== cols || detectedRowsCount !== rows
      ? `${maxDetectedCols}x${detectedRowsCount} detected -> ${cols}x${rows} isolated`
      : undefined;

  return { panels, detectedGrid };
}

export function forgePixelSprite(inputPng: PNG, options: ForgeOptions): ForgeResult {
  const inputDimensions = `${inputPng.width}x${inputPng.height}`;
  const targetW = options.targetWidth ?? options.targetSize ?? 32;
  const targetH = options.targetHeight ?? options.targetSize ?? 32;
  const cols = Math.max(1, options.sheetCols ?? 1);
  const rows = Math.max(1, options.sheetRows ?? 1);
  const fullBleed = Boolean(options.fullBleedTile);
  const directionalMode: DirectionalMode = options.directionalMode ?? "none";
  const useUniformScale = options.uniformScale ?? cols * rows > 1;
  const palette = buildOklabPalette(options.paletteHexes);

  // Stage A: Strip chroma/background and slice panels smartly so every frame contains ONE clean sprite!
  const rawPanels: PNG[] = [];
  const panelBounds: ContentBounds[] = [];
  let totalBgRemoved = 0;
  let detectedGrid: string | undefined;

  if (cols === 1 && rows === 1) {
    const panel = clonePng(inputPng);
    if (!fullBleed) {
      totalBgRemoved += removeBackground(panel, options.chromaHex, options.chromaTolerance);
    }
    rawPanels.push(panel);
    panelBounds.push(
      fullBleed
        ? { minX: 0, minY: 0, cropW: panel.width, cropH: panel.height, empty: false }
        : measureContentBounds(panel)
    );
  } else if (fullBleed) {
    const cellW = Math.floor(inputPng.width / cols);
    const cellH = Math.floor(inputPng.height / rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const panel = cropRect(inputPng, c * cellW, r * cellH, cellW, cellH);
        rawPanels.push(panel);
        panelBounds.push({ minX: 0, minY: 0, cropW: panel.width, cropH: panel.height, empty: false });
      }
    }
  } else {
    // Multi-frame sprite sheet: remove background on the full sheet first, then auto-detect
    // exact sprite islands so misaligned spacing or 4-col AI sheets NEVER split/double a sprite!
    const cleanedSheet = clonePng(inputPng);
    totalBgRemoved += removeBackground(cleanedSheet, options.chromaHex, options.chromaTolerance);
    const extracted = extractSmartPanels(cleanedSheet, cols, rows);
    detectedGrid = extracted.detectedGrid;
    for (const panel of extracted.panels) {
      rawPanels.push(panel);
      panelBounds.push(measureContentBounds(panel));
    }
  }

  let sharedBounds: { maxCropW: number; maxCropH: number } | undefined;
  if (useUniformScale && !fullBleed && rawPanels.length > 1) {
    let maxCropW = 1;
    let maxCropH = 1;
    for (const b of panelBounds) {
      if (!b.empty) {
        if (b.cropW > maxCropW) maxCropW = b.cropW;
        if (b.cropH > maxCropH) maxCropH = b.cropH;
      }
    }
    sharedBounds = { maxCropW, maxCropH };
  }

  // Stage B: Downscale, clean speckles, Oklab quantize & smart 1px outline each panel
  const rawForgedFrames: PNG[] = [];
  let totalSpeckles = 0;
  let totalOutline = 0;
  let maxUniqueColors = 0;

  for (let i = 0; i < rawPanels.length; i++) {
    const panel = rawPanels[i]!;
    const resized = downscaleSmart(
      panel,
      targetW,
      targetH,
      options.enableOutline && !fullBleed ? 1 : 0,
      fullBleed ? 0 : options.footBaselinePadding,
      fullBleed,
      sharedBounds,
      panelBounds[i],
      options.verticalAlign ?? "bottom"
    );
    if (!fullBleed) {
      totalSpeckles += removeOrphanSpeckles(resized);
    }
    let uniqueColors = quantizeOklab(resized, palette);
    if (options.enableOutline && !fullBleed) {
      const added = addOutline(resized, options.outlineHex);
      totalOutline += added;
      if (added > 0) uniqueColors++;
    }
    if (uniqueColors > maxUniqueColors) maxUniqueColors = uniqueColors;
    rawForgedFrames.push(resized);
  }

  // Stage C: Canonical 4-Direction Assembly ([down, up, left, right]) when directionalMode is active
  let frames: PNG[] = rawForgedFrames;
  let outCols = cols;
  let outRows = rows;
  let directions: DirectionName[] | undefined;

  if (directionalMode === "4dir_mirror") {
    if (rows === 3) {
      // Input rows: 0=Down (Front), 1=Up (Back), 2=Right (Side Right)
      // Output rows: 0=Down, 1=Up, 2=Left (mirrored Right), 3=Right
      const rowDown = rawForgedFrames.slice(0, cols);
      const rowUp = rawForgedFrames.slice(cols, cols * 2);
      const rowRight = rawForgedFrames.slice(cols * 2, cols * 3);
      const rowLeft = rowRight.map((f) => flipPngHorizontal(f));
      frames = [...rowDown, ...rowUp, ...rowLeft, ...rowRight];
      outCols = cols;
      outRows = 4;
      directions = [...CANONICAL_DIRECTIONS];
    } else if (rows === 1 && cols === 3) {
      // Single-frame 3-dir horizontal strip [Front, Back, Right] -> 1 col x 4 rows [down, up, left, right]
      const fDown = rawForgedFrames[0]!;
      const fUp = rawForgedFrames[1]!;
      const fRight = rawForgedFrames[2]!;
      const fLeft = flipPngHorizontal(fRight);
      frames = [fDown, fUp, fLeft, fRight];
      outCols = 1;
      outRows = 4;
      directions = [...CANONICAL_DIRECTIONS];
    }
  } else if (directionalMode === "4dir_full" && rows === 4) {
    outCols = cols;
    outRows = 4;
    directions = [...CANONICAL_DIRECTIONS];
  }

  const stitched = stitchFramesGrid(frames, outCols, outRows);
  const dyeMaskPng = options.generateDyeMask
    ? buildGpuDyeMask(stitched, options.outlineHex)
    : undefined;
  const emissivePng = options.extractEmissive
    ? extractEmissiveLayer(stitched, options.emissiveThreshold ?? 0.72)
    : undefined;

  let slicedTiles: SlicedTile[] | undefined;
  let structureBasePng: PNG | undefined;
  let structureOverheadPng: PNG | undefined;
  let tileGrid: ForgeStats["tileGrid"];

  if (options.sliceTileSize && options.sliceTileSize > 0) {
    const sliced = sliceLargeStructure(stitched, options.sliceTileSize, options.overheadSplitRow);
    slicedTiles = sliced.tiles;
    structureBasePng = sliced.basePng;
    structureOverheadPng = sliced.overheadPng;
    tileGrid = { cols: sliced.cols, rows: sliced.rows, tileSize: options.sliceTileSize };
  }

  return {
    png: stitched,
    frames,
    sheetCols: outCols,
    sheetRows: outRows,
    directions,
    dyeMaskPng,
    emissivePng,
    slicedTiles,
    structureBasePng,
    structureOverheadPng,
    stats: {
      inputDimensions,
      outputDimensions: `${stitched.width}x${stitched.height}`,
      frameCount: frames.length,
      sheetCols: outCols,
      sheetRows: outRows,
      directions,
      ...(detectedGrid ? { detectedGrid } : {}),
      bgPixelsRemoved: totalBgRemoved,
      specklesRemoved: totalSpeckles,
      outlinePixelsAdded: totalOutline,
      uniqueColorsOut: maxUniqueColors,
      tileGrid,
    },
  };
}

/** Builds a PixiJS v8 Spritesheet JSON directly referencing a stitched cols x rows grid PNG */
export function buildGridAtlasJson(params: {
  slug: string;
  imageFileName: string;
  frameWidth: number;
  frameHeight: number;
  sheetCols: number;
  sheetRows: number;
  directions?: DirectionName[];
  anchorY?: number;
}): Record<string, unknown> {
  const { slug, imageFileName, frameWidth, frameHeight, sheetCols, sheetRows, directions } = params;
  const anchorY = params.anchorY ?? 0.85;
  const frames: Record<string, unknown> = {};
  const animations: Record<string, string[]> = {};

  for (let r = 0; r < sheetRows; r++) {
    const dir = directions?.[r];
    const animKeys: string[] = [];
    for (let c = 0; c < sheetCols; c++) {
      const name = dir
        ? `${slug}_${dir}_${c}`
        : sheetCols * sheetRows > 1
        ? `${slug}_f${r * sheetCols + c}`
        : slug;
      animKeys.push(name);
      frames[name] = {
        frame: { x: c * frameWidth, y: r * frameHeight, w: frameWidth, h: frameHeight },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: frameWidth, h: frameHeight },
        sourceSize: { w: frameWidth, h: frameHeight },
        anchor: { x: 0.5, y: anchorY },
      };
    }
    if (dir) {
      animations[dir] = animKeys;
    }
  }

  return {
    frames,
    ...(Object.keys(animations).length > 0 ? { animations } : {}),
    meta: {
      app: "varendal-asset-forge",
      version: "0.3.0",
      image: imageFileName,
      format: "RGBA8888",
      size: { w: frameWidth * sheetCols, h: frameHeight * sheetRows },
      scale: "1",
      sheetCols,
      sheetRows,
      ...(directions ? { directions } : {}),
    },
  };
}

/** Step 7: Pack forged sprites into a PixiJS v8 Texture Atlas PNG + JSON */
export function packSpritesheetAtlas(
  sprites: Array<{ name: string; png: PNG }>,
  imageFileName = "atlas.png"
): { atlasPng: PNG; atlasJson: Record<string, unknown> } {
  const padding = 2;
  const cols = Math.ceil(Math.sqrt(Math.max(1, sprites.length)));
  const cellW = Math.max(16, ...sprites.map((s) => s.png.width)) + padding * 2;
  const cellH = Math.max(16, ...sprites.map((s) => s.png.height)) + padding * 2;
  const rows = Math.ceil(sprites.length / cols);

  const atlasPng = new PNG({ width: cols * cellW, height: rows * cellH });
  atlasPng.data.fill(0);

  const frames: Record<string, unknown> = {};

  sprites.forEach((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * cellW + padding;
    const oy = row * cellH + padding;

    for (let y = 0; y < item.png.height; y++) {
      for (let x = 0; x < item.png.width; x++) {
        const sIdx = getIdx(x, y, item.png.width);
        const dIdx = getIdx(ox + x, oy + y, atlasPng.width);
        atlasPng.data[dIdx] = item.png.data[sIdx]!;
        atlasPng.data[dIdx + 1] = item.png.data[sIdx + 1]!;
        atlasPng.data[dIdx + 2] = item.png.data[sIdx + 2]!;
        atlasPng.data[dIdx + 3] = item.png.data[sIdx + 3]!;
      }
    }

    frames[item.name] = {
      frame: { x: ox, y: oy, w: item.png.width, h: item.png.height },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: item.png.width, h: item.png.height },
      sourceSize: { w: item.png.width, h: item.png.height },
      anchor: { x: 0.5, y: 28 / 32 },
    };
  });

  const atlasJson = {
    frames,
    meta: {
      app: "varendal-asset-forge",
      version: "0.2.0",
      image: imageFileName,
      format: "RGBA8888",
      size: { w: atlasPng.width, h: atlasPng.height },
      scale: "1",
    },
  };

  return { atlasPng, atlasJson };
}
