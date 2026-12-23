import { Texture } from "pixi.js";
import { Direction, TileType } from "@varendal/shared";

const OUTLINE = "#141118";

type DrawFn = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

export function makeCanvas(w: number, h: number, draw: DrawFn): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  draw(ctx, w, h);
  return c;
}

export function canvasToNearestTexture(canvas: HTMLCanvasElement): Texture {
  const tex = Texture.from(canvas);
  tex.source.scaleMode = "nearest";
  return tex;
}

export function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  w = 1,
  h = 1
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.floor(x), Math.floor(y), Math.floor(w), Math.floor(h));
}

/** Auto-applies a crisp 1px dark pixel outline around all opaque pixels on a canvas */
export function applyPixelOutline(canvas: HTMLCanvasElement, outlineHex = OUTLINE): void {
  const ctx = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const src = new Uint8ClampedArray(img.data);
  const out = img.data;

  const num = parseInt(outlineHex.replace("#", ""), 16);
  const or = (num >> 16) & 255;
  const og = (num >> 8) & 255;
  const ob = num & 255;

  const isOpaque = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return (src[(y * w + x) * 4 + 3] ?? 0) > 128;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (isOpaque(x, y)) continue;
      if (
        isOpaque(x - 1, y) ||
        isOpaque(x + 1, y) ||
        isOpaque(x, y - 1) ||
        isOpaque(x, y + 1)
      ) {
        const idx = (y * w + x) * 4;
        out[idx] = or;
        out[idx + 1] = og;
        out[idx + 2] = ob;
        out[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function drawPixelOvalShadow(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  w: number,
  h: number,
  intensity = 1
): void {
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, h / 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (x + 0.5 - rx) / rx;
      const ny = (y + 0.5 - ry) / ry;
      const d = Math.hypot(nx, ny);
      if (d > 1.02) continue;
      // Soft pixelated checkerboard feathering on the outermost 1px rim (CoA ground shadow style!)
      if (d > 0.9 && ((x + y) & 1) === 1) continue;
      let alpha = 0.11;
      if (d <= 0.56) {
        alpha = 0.36;
      } else if (d <= 0.8) {
        alpha = 0.23;
      }
      ctx.fillStyle = `rgba(12, 16, 22, ${(alpha * intensity).toFixed(3)})`;
      ctx.fillRect(originX + x, originY + y, 1, 1);
    }
  }
}

export function makePixelShadowTexture(w: number, h: number, intensity = 1): Texture {
  const cw = Math.max(4, Math.round(w));
  const ch = Math.max(3, Math.round(h));
  const c = makeCanvas(cw, ch, (ctx) => {
    drawPixelOvalShadow(ctx, 0, 0, cw, ch, intensity);
  });
  return canvasToNearestTexture(c);
}

export interface AutoGroundShadow {
  texture: Texture;
  canvas: HTMLCanvasElement;
  offsetX: number;
  offsetY: number;
}

export type GroundShadowStyle =
  | "auto"
  | "canopy"
  | "palm"
  | "flush"
  | "compact"
  | "building"
  | "flat"
  | "subtle"
  | "none";

/**
 * Renders a boolean pixel grid into a crisp pixelated CoA ground shadow texture
 * (2-tone interior + rim shading + optional outer checkerboard feathering).
 */
function rasterizeShadowGrid(
  grid: Uint8Array,
  sw: number,
  sh: number,
  intensity: number,
  outerFringe: boolean
): { texture: Texture; canvas: HTMLCanvasElement } {
  const c = makeCanvas(sw, sh, (ctx) => {
    const isSolid = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < sw && y < sh && grid[y * sw + x] === 1;

    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        if (isSolid(x, y)) {
          const interior =
            isSolid(x - 1, y) && isSolid(x + 1, y) && isSolid(x, y - 1) && isSolid(x, y + 1);
          const alpha = (interior ? 0.35 : 0.22) * intensity;
          ctx.fillStyle = `rgba(12, 16, 22, ${alpha.toFixed(3)})`;
          ctx.fillRect(x, y, 1, 1);
        } else if (outerFringe && ((x + y) & 1) === 0) {
          const adj =
            (isSolid(x - 1, y) ? 1 : 0) +
            (isSolid(x + 1, y) ? 1 : 0) +
            (isSolid(x, y - 1) ? 1 : 0) +
            (isSolid(x, y + 1) ? 1 : 0);
          if (adj >= 1) {
            const alpha = 0.11 * intensity;
            ctx.fillStyle = `rgba(12, 16, 22, ${alpha.toFixed(3)})`;
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    }
  });
  return { texture: canvasToNearestTexture(c), canvas: c };
}

/**
 * Reconstructs each sprite's true 3D top-down (90° zenith) ground footprint from its 2D
 * 3/4-view elevation pixels, foreshortened cleanly into our 3/4 RPG camera plane:
 * - Conical pines -> 360° circular jagged-branch conifer disc centered on the trunk
 * - Round oak/apple trees -> 360° organic scalloped leafy disc centered on the trunk
 * - Flat vertical signs/fences/posters -> thin horizontal plank strip across the post base
 * - Rectangular buildings/chests -> crisp rounded rectangular prism footprint
 * - Asymmetric hanging lanterns -> pole contact dot + arm bar + circular lamp disc beneath lamp
 * - Round boulders/ore veins -> faceted circular dome footprint hugging the base
 * - Multi-item small details (mushrooms/pebbles) -> individual tiny circular discs per piece
 *
 * Baked once per sprite texture on load — zero runtime cost and works on every forged sprite!
 */
export function buildAutoGroundShadow(
  tex: Texture,
  shadowStyle: GroundShadowStyle = "auto",
  anchorY = 0.92
): AutoGroundShadow | null {
  if (shadowStyle === "none") return null;

  const w = Math.max(1, Math.round(tex.width));
  const h = Math.max(1, Math.round(tex.height));
  let minX = 0;
  let maxX = w - 1;
  let minY = 0;
  let maxY = h - 1;
  let crownW = w;
  let visualH = h;
  let opaqueCount = 0;
  let alphaMask: Uint8Array | null = null;
  let rowMinX = new Int16Array(h);
  let rowMaxX = new Int16Array(h);
  let colMinY = new Int16Array(w);
  let colMaxY = new Int16Array(w);
  let colCount = new Int16Array(w);

  try {
    const res = tex.source?.resource as
      | HTMLCanvasElement
      | HTMLImageElement
      | ImageBitmap
      | undefined;
    if (res && typeof document !== "undefined") {
      const probe = document.createElement("canvas");
      probe.width = w;
      probe.height = h;
      const pctx = probe.getContext("2d");
      if (pctx) {
        pctx.imageSmoothingEnabled = false;
        pctx.drawImage(res as CanvasImageSource, 0, 0, w, h);
        const img = pctx.getImageData(0, 0, w, h).data;
        const mask = new Uint8Array(w * h);
        rowMinX.fill(w);
        rowMaxX.fill(-1);
        colMinY.fill(h);
        colMaxY.fill(-1);

        let fMinX = w;
        let fMaxX = -1;
        let fMinY = h;
        let fMaxY = -1;
        let maxRowSpan = 0;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (img[(y * w + x) * 4 + 3]! > 96) {
              mask[y * w + x] = 1;
              opaqueCount++;
              if (x < rowMinX[y]!) rowMinX[y] = x;
              if (x > rowMaxX[y]!) rowMaxX[y] = x;
              if (y < colMinY[x]!) colMinY[x] = y;
              if (y > colMaxY[x]!) colMaxY[x] = y;
              colCount[x] = colCount[x]! + 1;
              if (x < fMinX) fMinX = x;
              if (x > fMaxX) fMaxX = x;
              if (y < fMinY) fMinY = y;
              if (y > fMaxY) fMaxY = y;
            }
          }
          if (rowMaxX[y]! >= rowMinX[y]!) {
            const span = rowMaxX[y]! - rowMinX[y]! + 1;
            if (span > maxRowSpan) maxRowSpan = span;
          }
        }

        if (maxRowSpan > 0 && fMaxX >= fMinX) {
          alphaMask = mask;
          minX = fMinX;
          maxX = fMaxX;
          minY = fMinY;
          maxY = fMaxY;
          crownW = fMaxX - fMinX + 1;
          visualH = Math.max(1, fMaxY - fMinY + 1);
        }
      }
    }
  } catch {
    // Fallback below if canvas readback unavailable
  }

  let resolved: Exclude<GroundShadowStyle, "auto" | "none"> =
    shadowStyle === "auto" ? "compact" : shadowStyle;

  // Inspect 3D structural metrics from the 2D elevation silhouette
  let baseMinX = minX;
  let baseMaxX = maxX;
  let baseSpan = crownW;
  let topQuarterMaxSpan = 0;
  let fillRatio = 0.6;

  if (alphaMask) {
    // Measure real ground-contact footprint along bottom 16% of sprite height
    const baseBandTop = Math.max(minY, maxY - Math.max(2, Math.floor(visualH * 0.16)));
    let bMin = w;
    let bMax = -1;
    for (let y = baseBandTop; y <= maxY; y++) {
      if (rowMaxX[y]! >= rowMinX[y]!) {
        if (rowMinX[y]! < bMin) bMin = rowMinX[y]!;
        if (rowMaxX[y]! > bMax) bMax = rowMaxX[y]!;
      }
    }
    if (bMax >= bMin) {
      baseMinX = bMin;
      baseMaxX = bMax;
      baseSpan = bMax - bMin + 1;
    }

    const topQuarterEnd = minY + Math.max(1, Math.floor(visualH * 0.28));
    for (let y = minY; y <= topQuarterEnd; y++) {
      if (rowMaxX[y]! >= rowMinX[y]!) {
        const sp = rowMaxX[y]! - rowMinX[y]! + 1;
        if (sp > topQuarterMaxSpan) topQuarterMaxSpan = sp;
      }
    }
    fillRatio = opaqueCount / Math.max(1, crownW * visualH);

    if (shadowStyle === "auto") {
      if (crownW >= 46) resolved = "building";
      else if (visualH >= 30 && crownW >= 18) resolved = "canopy";
      else if (visualH >= 15 || crownW >= 14) resolved = "compact";
      else resolved = "subtle";
    }
  }

  // Exact world-Y of the sprite's ground contact line relative to its Pixi anchor
  const baseWorldY = maxY + 1 - anchorY * h;
  const centerX = (minX + maxX + 1) * 0.5;
  const baseCenterX = (baseMinX + baseMaxX + 1) * 0.5;

  // Deterministic per-sprite hash from pixel count + bounds (keeps organic scallops repeatable!)
  const seed = ((opaqueCount * 2654435761) ^ (crownW * 374761393) ^ (visualH * 668265263)) >>> 0;
  const phase = (seed % 628) / 100;

  // Helper to allocate a padded grid centered on (cx, cy) in sprite-local pixels
  const buildFromShape = (
    sw: number,
    sh: number,
    cx: number,
    cy: number,
    intensity: number,
    outerFringe: boolean,
    fillPixel: (x: number, y: number, sw: number, sh: number) => boolean
  ): AutoGroundShadow => {
    const pad = outerFringe ? 1 : 0;
    const gw = sw + pad * 2;
    const gh = sh + pad * 2;
    const grid = new Uint8Array(gw * gh);
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        if (fillPixel(x, y, sw, sh)) {
          grid[(y + pad) * gw + (x + pad)] = 1;
        }
      }
    }
    const { texture, canvas } = rasterizeShadowGrid(grid, gw, gh, intensity, outerFringe);
    return {
      texture,
      canvas,
      offsetX: cx - gw * 0.5 - w * 0.5,
      offsetY: cy - gh * 0.5 - anchorY * h,
    };
  };

  // ---------------------------------------------------------------------------
  // 1. 3D TREE CANOPY (Pine Cone -> jagged circular disc; Oak/Apple -> scalloped circular disc)
  // ---------------------------------------------------------------------------
  if (resolved === "canopy") {
    const isConiferCone = alphaMask ? topQuarterMaxSpan < crownW * 0.54 : false;
    const rx = Math.max(9, crownW * 0.52);
    // 3/4 RPG camera pitch foreshortens a true 3D ground circle into a ~0.46 aspect ellipse!
    const ry = Math.max(5.5, Math.min(10.5, rx * 0.46));
    const sw = Math.ceil(rx * 2 + 2);
    const sh = Math.ceil(ry * 2 + 2);
    return buildFromShape(sw, sh, baseCenterX, maxY - 1.5, 1.0, true, (x, y) => {
      const nx = (x + 0.5 - sw * 0.5) / rx;
      const ny = (y + 0.5 - sh * 0.5) / ry;
      const dist = Math.hypot(nx, ny);
      const angle = Math.atan2(ny, nx);
      const edgeR = isConiferCone
        ? // 3D conifer cone viewed from straight overhead: star-notched circular bough tips!
          0.95 + 0.08 * Math.cos(angle * 7 + phase) - 0.05 * Math.abs(Math.sin(angle * 4))
        : // 3D leafy oak/apple sphere viewed from straight overhead: bumpy organic foliage lobes!
          0.96 + 0.06 * Math.sin(angle * 5 + phase) + 0.04 * Math.cos(angle * 3 - phase);
      return dist <= edgeR;
    });
  }

  // ---------------------------------------------------------------------------
  // 1b. 3D TROPICAL PALM STAR CANOPY (7 radiating pointed palm frond shadow rays!)
  // ---------------------------------------------------------------------------
  if (resolved === "palm") {
    const rx = Math.max(15, crownW * 0.56);
    const ry = Math.max(8.5, Math.min(12.5, rx * 0.48));
    const sw = Math.ceil(rx * 2 + 2);
    const sh = Math.ceil(ry * 2 + 2);
    // Slightly shift toward overhanging palm crown center while staying anchored near curved trunk base
    const palmCx = baseCenterX * 0.45 + centerX * 0.55;
    const frondRays: ReadonlyArray<readonly [number, number]> = [
      [-2.82, 0.96],
      [-2.12, 1.02],
      [-1.32, 0.94],
      [-0.48, 1.04],
      [0.18, 0.98],
      [0.88, 1.0],
      [2.32, 0.95],
    ];
    return buildFromShape(sw, sh, palmCx, maxY - 2.2, 0.96, true, (x, y) => {
      const nx = (x + 0.5 - sw * 0.5) / rx;
      const ny = (y + 0.5 - sh * 0.5) / ry;
      const dist = Math.hypot(nx, ny);
      if (dist <= 0.28) return true;
      if (dist > 1.05) return false;
      const ang = Math.atan2(ny, nx);
      for (const [rayAng, rayLen] of frondRays) {
        if (dist > rayLen) continue;
        let diff = Math.abs(ang - rayAng);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        // Tapering pointed palm frond silhouette: broad near hub, sharp pointed frond tips!
        const halfWidth = 0.29 * Math.pow(Math.max(0, 1 - (dist - 0.15) / (rayLen - 0.1)), 0.72);
        if (diff <= halfWidth) return true;
      }
      return false;
    });
  }

  // ---------------------------------------------------------------------------
  // 2. 3D BUILDING / WAGON PRISM (Shifted NORTH under the wagon undercarriage & wheels!)
  // ---------------------------------------------------------------------------
  if (resolved === "building") {
    // Measure substantial lower-body span (ignoring thin hitch shafts sticking off wagon sides!)
    let bodyMinX = minX;
    let bodyMaxX = maxX;
    if (alphaMask) {
      let bMin = w;
      let bMax = -1;
      for (let x = minX; x <= maxX; x++) {
        if (colCount[x]! >= visualH * 0.34 && colMaxY[x]! >= maxY - visualH * 0.35) {
          if (x < bMin) bMin = x;
          if (x > bMax) bMax = x;
        }
      }
      if (bMax > bMin + 8) {
        bodyMinX = bMin;
        bodyMaxX = bMax;
      }
    }
    const bodyW = bodyMaxX - bodyMinX + 1;
    const bodyCx = (bodyMinX + bodyMaxX + 1) * 0.5;
    const sw = Math.max(22, bodyW + 4);
    const sh = Math.max(10, Math.min(15, Math.round(bodyW * 0.23)));
    // Shift north (maxY - sh * 0.38) so shadow tucks tightly UNDER wheels & wagon body instead of hovering south!
    return buildFromShape(sw, sh, bodyCx, maxY - sh * 0.38, 1.0, true, (x, y) => {
      const edgeX = Math.min(x, sw - 1 - x);
      const edgeY = Math.min(y, sh - 1 - y);
      return edgeX + edgeY >= 2;
    });
  }

  // ---------------------------------------------------------------------------
  // 2b. FLUSH GROUNDED MASONRY BASE (e.g. Octagonal Stone Wishing Well cemented into plaza!)
  // Tight 1-2px ambient-occlusion contact ring tracing the EXACT bottom octagonal outline —
  // ZERO rectangular box, ZERO floating shadow gap underneath!
  // ---------------------------------------------------------------------------
  if (resolved === "flush" && alphaMask) {
    const sw = Math.max(6, crownW + 4);
    const padTop = 2;
    const padBot = 3;
    let minBotY = maxY;
    for (let x = minX; x <= maxX; x++) {
      if (colCount[x]! > 0 && colMaxY[x]! < minBotY) {
        minBotY = colMaxY[x]!;
      }
    }
    minBotY = Math.max(maxY - Math.round(visualH * 0.42), minBotY);
    const sh = Math.max(5, maxY - minBotY + padTop + padBot);
    const originX = minX - 2;
    const originY = minBotY - padTop;
    const grid = new Uint8Array(sw * sh);

    for (let x = minX; x <= maxX; x++) {
      if (colCount[x]! <= 0) continue;
      const gx = x - originX;
      const by = colMaxY[x]! - originY;
      // Only trace the lower grounded half of the octagon (skip elevated arch roof if narrower)
      if (by < 1) continue;
      // Tight 2px contact strip hugging the exact stone perimeter (peeks ONLY 1px below the dark base outline!)
      const yStart = Math.max(0, by - 1);
      const yEnd = Math.min(sh - 1, by + 1);
      for (let gy = yStart; gy <= yEnd; gy++) {
        grid[gy * sw + gx] = 1;
      }
      // Subtle 1px side contact ao at left/right sloped base faces
      if (gx > 0 && by <= sh - 2) grid[by * sw + (gx - 1)] = 1;
      if (gx < sw - 1 && by <= sh - 2) grid[by * sw + (gx + 1)] = 1;
    }

    const { texture, canvas } = rasterizeShadowGrid(grid, sw, sh, 0.85, false);
    return {
      texture,
      canvas,
      offsetX: originX - w * 0.5,
      offsetY: originY - anchorY * h,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. 3D FLAT PLANAR VERTICAL OBJECT (Signpost, fence, poster -> thin horizontal bar!)
  // ---------------------------------------------------------------------------
  const autoFlatSign =
    resolved === "compact" &&
    alphaMask !== null &&
    crownW >= 18 &&
    baseSpan <= crownW * 0.38 &&
    fillRatio < 0.56;

  if (resolved === "flat" || autoFlatSign) {
    const sw = Math.max(8, crownW);
    const sh = 5;
    const postLeftLocal = baseMinX - minX;
    const postRightLocal = baseMaxX - minX;
    return buildFromShape(sw, sh, centerX, maxY - 0.2, 0.92, false, (x, y) => {
      const isPostCol = x >= postLeftLocal - 1 && x <= postRightLocal + 1;
      const isTip = x === 0 || x === sw - 1;
      // Thin 3px horizontal plank shadow centered dead-on the post base, +1px thickness at post foot!
      if (isPostCol) return y >= 1 && y <= 4;
      if (isTip) return y === 2;
      return y >= 1 && y <= 3;
    });
  }

  // ---------------------------------------------------------------------------
  // 4. 3D MULTI-ISLAND SUBTLE CONTACT (Twin mushrooms / pebbles -> individual tiny circles!)
  // ---------------------------------------------------------------------------
  if (resolved === "subtle" && alphaMask) {
    // Detect distinct horizontal opaque islands so pairs of mushrooms/pebbles cast individual discs!
    const islands: Array<{ x0: number; x1: number; maxColY: number }> = [];
    let curStart = -1;
    let curMaxY = maxY;
    for (let x = 0; x <= w; x++) {
      const has = x < w && colCount[x]! > 0;
      if (has) {
        if (curStart < 0) {
          curStart = x;
          curMaxY = colMaxY[x]!;
        } else if (colMaxY[x]! > curMaxY) {
          curMaxY = colMaxY[x]!;
        }
      } else if (curStart >= 0) {
        islands.push({ x0: curStart, x1: x - 1, maxColY: curMaxY });
        curStart = -1;
      }
    }
    const sw = Math.max(6, crownW + 2);
    const sh = 6;
    const originX = minX - 1;
    const originY = maxY - 3;
    const grid = new Uint8Array(sw * sh);
    for (const isl of islands) {
      const iw = isl.x1 - isl.x0 + 1;
      const icx = (isl.x0 + isl.x1 + 1) * 0.5 - originX;
      const icy = isl.maxColY - originY;
      const irx = Math.max(2, iw * 0.5);
      const iry = Math.max(1.4, Math.min(2.6, irx * 0.48));
      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          const d = Math.hypot((x + 0.5 - icx) / irx, (y + 0.5 - icy) / iry);
          if (d <= 1.0) grid[y * sw + x] = 1;
        }
      }
    }
    const { texture, canvas } = rasterizeShadowGrid(grid, sw, sh, 0.72, false);
    return {
      texture,
      canvas,
      offsetX: originX - w * 0.5,
      offsetY: originY - anchorY * h,
    };
  }

  // ---------------------------------------------------------------------------
  // 5. 3D COMPACT VOLUMES: Rectangular Box (Bank Chest), Asymmetric Overhang (Lantern),
  //    Slender Radial (Sunflower/Rose), or Grounded Dome (Boulder/Ore Vein/Brazier/Stump)
  // ---------------------------------------------------------------------------
  if (alphaMask) {
    // 5a. Boxy 3D solid (e.g. Town Bank Chest: high fill density + wide flat bottom!)
    if (fillRatio >= 0.68 && baseSpan >= crownW * 0.78 && crownW >= 18) {
      const sw = crownW + 2;
      const sh = Math.max(6, Math.min(11, Math.round(crownW * 0.3)));
      return buildFromShape(sw, sh, centerX, maxY - 1.2, 0.94, true, (x, y) => {
        const edgeX = Math.min(x, sw - 1 - x);
        const edgeY = Math.min(y, sh - 1 - y);
        return edgeX + edgeY >= 2;
      });
    }

    // 5b. Asymmetric Hanging/Overhanging Prop (e.g. Glade Lantern Post: pole on one side, lamp on other!)
    const baseOffsetFromCenter = Math.abs(baseCenterX - centerX);
    if (baseSpan <= crownW * 0.55 && baseOffsetFromCenter >= 1.8) {
      // Per-column 3D zenith depth: grounded pole foot + thin arm bar + rounded circular lamp shadow!
      const sw = Math.max(6, crownW + 2);
      const sh = 7;
      const originX = minX - 1;
      const originY = maxY - 3;
      const grid = new Uint8Array(sw * sh);
      const midRow = 3.2;

      for (let x = minX; x <= maxX; x++) {
        const cnt = colCount[x]!;
        if (cnt <= 0) continue;
        const touchesGround = colMaxY[x]! >= maxY - 2;
        // Thick hanging body or grounded post gets fuller circular depth; thin horizontal crossbar stays 1px!
        const halfDepth = touchesGround
          ? 1.8
          : cnt >= 5
          ? 2.2
          : cnt >= 3
          ? 1.3
          : 0.7;
        const gx = x - originX;
        for (let gy = 0; gy < sh; gy++) {
          if (Math.abs(gy + 0.5 - midRow) <= halfDepth) {
            grid[gy * sw + gx] = 1;
          }
        }
      }
      const { texture, canvas } = rasterizeShadowGrid(grid, sw, sh, 0.88, false);
      return {
        texture,
        canvas,
        offsetX: originX - w * 0.5,
        offsetY: originY - anchorY * h,
      };
    }
  }

  // 5c. Grounded Multi-Shape & Flush Masonry Bases (Wishing Well, Barrels, Forge, Workbenches, Tables, Boulders, Campfires)
  // Trace each column's ACTUAL ground contact bottom edge `colMaxY[x]` so octagonal stone wells,
  // staggered barrels, and workstations sit 100% FLUSH on the ground with ZERO floating shadow gap!
  if (alphaMask) {
    const sw = Math.max(6, crownW + 2);
    const padTop = 3;
    const padBot = 2;
    const minBotY = (() => {
      let m = maxY;
      for (let x = minX; x <= maxX; x++) {
        if (colCount[x]! > 0 && colMaxY[x]! < m) m = colMaxY[x]!;
      }
      return Math.max(maxY - 15, m);
    })();
    const sh = Math.max(5, maxY - minBotY + padTop + padBot);
    const originX = minX - 1;
    const originY = minBotY - padTop;
    const grid = new Uint8Array(sw * sh);

    for (let x = minX; x <= maxX; x++) {
      if (colCount[x]! <= 0) continue;
      const gx = x - originX;
      const by = colMaxY[x]! - originY;
      // Tight flush contact band tucked 2px behind bottom outline and at most +1px below the sprite base!
      const yStart = Math.max(0, by - 2);
      const yEnd = Math.min(sh - 1, by + 1);
      for (let gy = yStart; gy <= yEnd; gy++) {
        grid[gy * sw + gx] = 1;
      }
    }
    // Gentle 1px horizontal end-cap rounding at left/right silhouette contact corners
    for (let gy = 0; gy < sh; gy++) {
      for (let gx = 1; gx < sw - 1; gx++) {
        if (grid[gy * sw + gx] === 0) {
          const L = grid[gy * sw + (gx - 1)] === 1;
          const R = grid[gy * sw + (gx + 1)] === 1;
          if (L && R) grid[gy * sw + gx] = 1;
        }
      }
    }
    const { texture, canvas } = rasterizeShadowGrid(grid, sw, sh, 0.88, true);
    return {
      texture,
      canvas,
      offsetX: originX - w * 0.5,
      offsetY: originY - anchorY * h,
    };
  }

  const rx = Math.max(4.5, crownW * 0.49);
  const ry = Math.max(2.5, Math.min(5.0, rx * 0.34));
  const sw = Math.ceil(rx * 2 + 2);
  const sh = Math.ceil(ry * 2 + 2);
  return buildFromShape(sw, sh, centerX, maxY - 2.0, 0.88, rx >= 8, (x, y) => {
    const nx = (x + 0.5 - sw * 0.5) / rx;
    const ny = (y + 0.5 - sh * 0.5) / ry;
    return Math.hypot(nx, ny) <= 0.98;
  });
}

/** Smooth radial soft-light texture used inside Pass 2 Half-Res Lightmap */
export function createRadialLightTexture(size = 128): Texture {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
  grad.addColorStop(0.28, "rgba(255, 255, 255, 0.84)");
  grad.addColorStop(0.62, "rgba(255, 255, 255, 0.34)");
  grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return Texture.from(c);
}

export interface DirectionalMobSprites {
  /** Indexed by Direction: 0=Down (Front), 1=Up (Back), 2=Left, 3=Right (supports 1, 2, 4+ frames!) */
  byDir: Record<Direction, Texture[]>;
  /** True when all 4 directions have dedicated textures (do not flip sprite.scale.x) */
  hasDirectionalRows: boolean;
}

export interface WorldAtlas {
  tileCanvases: Map<number, HTMLCanvasElement[]>;
  tiles: Map<number, Texture[]>;
  props: Map<string, Texture>;
  propsEmissive: Map<string, Texture>;
  nodesFull: Map<string, Texture>;
  nodesDepleted: Map<string, Texture>;
  nodesEmissive: Map<string, Texture>;
  monsters: Map<string, DirectionalMobSprites>;
  monstersEmissive: Map<string, Texture>;
  loots: Map<string, Texture>;
  lights: Map<string, Texture[]>;
  lightsEmissive: Map<string, Texture>;
  caveArchOverhead: Texture;
  slashArc: Texture;
  radialLight: Texture;
  shadows: { small: Texture; medium: Texture; large: Texture; loot: Texture };
  splats: Map<string, Texture[]>;
  uiIconUrls: Record<string, string>;
  destroy(): void;
}

function makeTileVariantCanvas(tileType: number, variant: number): HTMLCanvasElement {
  const seed = (variant + 1) * 97 + tileType * 31;
  const rand = (n: number) => ((Math.sin(seed + n * 12.9898) * 43758.5453) % 1 + 1) % 1;

  return makeCanvas(16, 16, (ctx) => {
    switch (tileType) {
      case TileType.Grass: {
        // Sunny CoA meadow lime-green fallback
        px(ctx, 0, 0, "#92c956", 16, 16);
        for (let i = 0; i < 14; i++) {
          const x = Math.floor(rand(i) * 15);
          const y = Math.floor(rand(i + 40) * 15);
          px(ctx, x, y, i % 3 === 0 ? "#a2d663" : "#83bd4a", i % 4 === 0 ? 2 : 1, 1);
        }
        break;
      }
      case TileType.HighlandRock: {
        px(ctx, 0, 0, "#757c87", 16, 16);
        for (let i = 0; i < 14; i++) {
          const x = Math.floor(rand(i) * 15);
          const y = Math.floor(rand(i + 20) * 15);
          px(ctx, x, y, i % 3 === 0 ? "#8a929e" : "#616873", i % 4 === 0 ? 2 : 1, 1);
        }
        break;
      }
      case TileType.MountainMoss: {
        px(ctx, 0, 0, "#6f8953", 16, 16);
        for (let i = 0; i < 14; i++) {
          const x = Math.floor(rand(i) * 15);
          const y = Math.floor(rand(i + 25) * 15);
          px(ctx, x, y, i % 4 === 0 ? "#808892" : i % 2 === 0 ? "#7e9960" : "#5e7545", 1, 1);
        }
        break;
      }
      case TileType.DirtAutumn: {
        // Smooth warm CoA clay-terracotta dirt fallback
        px(ctx, 0, 0, "#8c634d", 16, 16);
        for (let i = 0; i < 14; i++) {
          const x = Math.floor(rand(i) * 15);
          const y = Math.floor(rand(i + 30) * 15);
          px(ctx, x, y, i % 3 === 0 ? "#996e57" : "#7e5743", i % 4 === 0 ? 2 : 1, 1);
        }
        break;
      }
      case TileType.CobblePath: {
        // Soft weathered CoA stone-gravel road fallback
        px(ctx, 0, 0, "#8a8d86", 16, 16);
        const stones = [
          [1, 1, 5, 4],
          [7, 2, 5, 4],
          [13, 1, 3, 4],
          [2, 6, 4, 4],
          [7, 7, 5, 4],
          [12, 6, 4, 4],
          [1, 11, 5, 4],
          [7, 12, 4, 3],
          [12, 11, 4, 4],
        ];
        for (const [sx, sy, sw, sh] of stones) {
          px(ctx, sx!, sy!, "#989b94", sw!, sh!);
          px(ctx, sx!, sy!, "#a7aaa3", sw! - 1, 1);
        }
        break;
      }
      case TileType.Snow: {
        px(ctx, 0, 0, "#e9f2fa", 16, 16);
        for (let i = 0; i < 14; i++) {
          const x = Math.floor(rand(i) * 15);
          const y = Math.floor(rand(i + 20) * 15);
          px(ctx, x, y, i % 2 === 0 ? "#cde0f0" : "#ffffff", 2, 1);
        }
        break;
      }
      case TileType.CaveFloor: {
        px(ctx, 0, 0, "#2f3344", 16, 16);
        for (let i = 0; i < 16; i++) {
          const x = Math.floor(rand(i) * 15);
          const y = Math.floor(rand(i + 15) * 15);
          px(ctx, x, y, i % 3 === 0 ? "#3c4257" : "#242736", i % 2 === 0 ? 2 : 1, 1);
        }
        if (variant % 2 === 0) {
          px(ctx, 3, 11, "#1f2230", 5, 1);
          px(ctx, 7, 12, "#1f2230", 2, 1);
        }
        break;
      }
      case TileType.CaveRunePath: {
        px(ctx, 0, 0, "#3b4259", 16, 16);
        px(ctx, 1, 1, "#4a5370", 14, 14);
        px(ctx, 0, 7, "#282c3d", 16, 1);
        px(ctx, 7, 0, "#282c3d", 1, 16);
        // Faint inlaid cyan stone runes
        if (variant % 2 === 0) {
          px(ctx, 3, 3, "#58a6c8", 2, 1);
          px(ctx, 11, 11, "#58a6c8", 2, 1);
        }
        break;
      }
      case TileType.CaveArchway: {
        px(ctx, 0, 0, "#464857", 16, 16);
        px(ctx, 1, 1, "#5c5f72", 14, 6);
        px(ctx, 1, 9, "#535669", 14, 6);
        px(ctx, 0, 8, "#292b36", 16, 1);
        break;
      }
      case TileType.SwampGround: {
        px(ctx, 0, 0, "#465734", 16, 16);
        for (let i = 0; i < 16; i++) {
          const x = Math.floor(rand(i) * 15);
          const y = Math.floor(rand(i + 22) * 15);
          px(ctx, x, y, i % 3 === 0 ? "#586e3e" : i % 2 === 0 ? "#3c4a2b" : "#4f4432", 2, 1);
        }
        break;
      }
      case TileType.SwampWater: {
        px(ctx, 0, 0, "#235230", 16, 16);
        px(ctx, 2, (variant * 4) % 14, "#316e3c", 6, 1);
        px(ctx, 8, (variant * 3 + 6) % 14, "#4aa343", 4, 1);
        const bx = 3 + ((variant * 5) % 9);
        const by = 4 + ((variant * 3) % 8);
        px(ctx, bx, by, "#8cf249", 2, 2);
        px(ctx, bx, by, "#d8ff99", 1, 1);
        break;
      }
      case TileType.Water: {
        // Luminous CoA sky-turquoise pond water with crisp animated pixel ripples!
        px(ctx, 0, 0, "#6bc0db", 16, 16);
        // Soft water shimmer bands
        px(ctx, 1, (variant * 4) % 14, "#79cbe3", 6, 1);
        px(ctx, 9, (variant * 4 + 7) % 14, "#79cbe3", 5, 1);
        px(ctx, 4, (variant * 3 + 11) % 15, "#5eb3cf", 7, 1);
        // Delicate CoA circular/curved pale-white water ripple glint
        if (variant % 2 === 0) {
          const rx = 4 + (variant % 3) * 2;
          const ry = 5 + ((variant * 3) % 5);
          px(ctx, rx + 1, ry, "#d8f5fc", 3, 1);
          px(ctx, rx, ry + 1, "#b4e7f5", 1, 1);
          px(ctx, rx + 4, ry + 1, "#b4e7f5", 1, 1);
          px(ctx, rx + 1, ry + 2, "#a3dff2", 3, 1);
        } else {
          px(ctx, 2 + (variant % 5), 6, "#d4f3fc", 3, 1);
          px(ctx, 9 - (variant % 3), 12, "#b4e7f5", 4, 1);
        }
        break;
      }
      case TileType.CliffWall: {
        // 3/4 top-down rocky cliff face with earthy moss crest
        px(ctx, 0, 0, "#4f4641", 16, 16);
        px(ctx, 0, 0, "#4b7537", 16, 4);
        px(ctx, 0, 4, "#355427", 16, 1);
        px(ctx, 1, 6, "#695d55", 6, 8);
        px(ctx, 8, 5, "#60554d", 7, 9);
        px(ctx, 2, 7, "#7d7067", 4, 2);
        px(ctx, 9, 6, "#7a6d63", 5, 2);
        px(ctx, 0, 14, "#2d2724", 16, 2);
        break;
      }
      case TileType.CaveWall: {
        // Deep cavern rock wall with crisp top rim & dark vertical face
        px(ctx, 0, 0, "#151824", 16, 16);
        px(ctx, 0, 0, "#292f45", 16, 5);
        px(ctx, 1, 1, "#39415e", 14, 2);
        px(ctx, 1, 6, "#212638", 6, 8);
        px(ctx, 8, 6, "#1c2030", 7, 8);
        px(ctx, 0, 14, "#0d0f18", 16, 2);
        break;
      }
      default: {
        px(ctx, 0, 0, "#0d101c", 16, 16);
      }
    }
  });
}

function makePineTree(snowy: boolean): Texture {
  const c = makeCanvas(32, 44, (ctx) => {
    // Trunk (ground shadow is projected automatically onto shadowLayer!)
    px(ctx, 13, 30, "#664026", 6, 10);
    px(ctx, 14, 30, "#855635", 2, 9);
    // 4 layered evergreen tiers (CoA 3/4 pine silhouette)
    const dark = snowy ? "#234a39" : "#234f26";
    const mid = snowy ? "#31694b" : "#357536";
    const hi = snowy ? "#e6f3fc" : "#519c48";
    const hi2 = snowy ? "#ffffff" : "#6bb85c";

    const tiers = [
      { y: 23, w: 22, h: 9 },
      { y: 16, w: 18, h: 9 },
      { y: 10, w: 14, h: 8 },
      { y: 4, w: 8, h: 7 },
    ];
    for (const t of tiers) {
      const x0 = 16 - Math.floor(t.w / 2);
      px(ctx, x0, t.y + 3, dark, t.w, t.h - 2);
      px(ctx, x0 + 2, t.y + 1, mid, t.w - 4, t.h - 3);
      px(ctx, x0 + 4, t.y, hi, Math.max(2, t.w - 8), 3);
      if (snowy) {
        px(ctx, x0 + 2, t.y + 1, hi2, t.w - 4, 2);
      } else {
        px(ctx, x0 + 4, t.y + 1, hi2, Math.max(2, t.w - 10), 1);
      }
    }
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeAppleTree(): Texture {
  const c = makeCanvas(32, 42, (ctx) => {
    // Trunk & roots (ground shadow projected automatically onto shadowLayer!)
    px(ctx, 13, 25, "#694126", 6, 13);
    px(ctx, 14, 25, "#8c5b37", 2, 12);
    px(ctx, 11, 35, "#694126", 10, 3);
    // Organic rounded scalloped canopy clusters (CoA apple tree silhouette!)
    px(ctx, 4, 13, "#214d24", 24, 11);
    px(ctx, 6, 9, "#245427", 20, 17);
    px(ctx, 9, 5, "#2b662d", 14, 20);
    // Mid foliage puffs
    px(ctx, 6, 12, "#357836", 8, 10);
    px(ctx, 18, 12, "#357836", 8, 10);
    px(ctx, 9, 7, "#3e8a3d", 14, 14);
    // Sunlit crown highlights
    px(ctx, 10, 7, "#56ad4c", 11, 7);
    px(ctx, 7, 12, "#56ad4c", 5, 4);
    px(ctx, 19, 11, "#56ad4c", 5, 4);
    px(ctx, 12, 8, "#76cc66", 6, 3);
    // Bright red pixel apples!
    const apples: Array<[number, number]> = [
      [8, 14],
      [14, 10],
      [21, 14],
      [11, 19],
      [18, 20],
      [16, 15],
    ];
    for (const [ax, ay] of apples) {
      px(ctx, ax, ay, "#d92626", 2, 2);
      px(ctx, ax, ay, "#ff8080", 1, 1);
    }
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeSignpost(): Texture {
  const c = makeCanvas(20, 26, (ctx) => {
    px(ctx, 9, 13, "#6e472b", 3, 11);
    px(ctx, 10, 13, "#8f603c", 1, 10);
    px(ctx, 3, 6, "#8f603c", 14, 8);
    px(ctx, 4, 7, "#b88456", 12, 6);
    px(ctx, 5, 9, "#593720", 10, 1);
    px(ctx, 5, 11, "#593720", 7, 1);
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeBoulder(): Texture {
  const c = makeCanvas(22, 18, (ctx) => {
    px(ctx, 3, 6, "#575a66", 16, 10);
    px(ctx, 5, 4, "#797d8c", 12, 10);
    px(ctx, 6, 5, "#9ea3b5", 7, 4);
    px(ctx, 5, 13, "#3f424d", 12, 3);
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeBankChest(): Texture {
  const c = makeCanvas(24, 22, (ctx) => {
    // Rich oak vault body (ground shadow projected onto shadowLayer!)
    px(ctx, 4, 9, "#6e4422", 16, 10);
    px(ctx, 5, 10, "#8f5a2d", 14, 8);
    // Curved chest lid
    px(ctx, 4, 5, "#875329", 16, 5);
    px(ctx, 5, 4, "#a86b38", 14, 4);
    px(ctx, 6, 4, "#c98549", 12, 2);
    // Forged dark iron straps & trim
    px(ctx, 4, 9, "#363b47", 16, 2);
    px(ctx, 6, 5, "#484f60", 2, 14);
    px(ctx, 16, 5, "#484f60", 2, 14);
    px(ctx, 6, 5, "#747e94", 1, 13);
    px(ctx, 16, 5, "#747e94", 1, 13);
    // Golden lock clasp!
    px(ctx, 10, 8, "#d99b1e", 4, 5);
    px(ctx, 11, 9, "#ffe169", 2, 2);
    px(ctx, 11, 11, "#2b2016", 2, 1);
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeOakHarvestTree(depleted: boolean): Texture {
  if (depleted) {
    const c = makeCanvas(24, 22, (ctx) => {
      px(ctx, 7, 11, "#5c3921", 10, 7);
      px(ctx, 8, 11, "#7d4f2f", 7, 6);
      px(ctx, 6, 16, "#5c3921", 12, 3);
      // Freshly chopped pale rings on stump top
      px(ctx, 7, 9, "#d9b47c", 10, 3);
      px(ctx, 9, 10, "#b88f56", 6, 1);
    });
    applyPixelOutline(c);
    return canvasToNearestTexture(c);
  }
  const c = makeCanvas(32, 42, (ctx) => {
    // Sturdy oak trunk & roots (crown ground shadow projected onto shadowLayer!)
    px(ctx, 12, 24, "#5e3a21", 8, 14);
    px(ctx, 13, 24, "#825332", 3, 13);
    px(ctx, 10, 35, "#5e3a21", 12, 3);
    // Lush emerald oak canopy
    px(ctx, 4, 13, "#1f4d26", 24, 12);
    px(ctx, 6, 8, "#26612d", 20, 17);
    px(ctx, 9, 4, "#2f7836", 14, 20);
    px(ctx, 6, 11, "#3d9442", 9, 10);
    px(ctx, 17, 11, "#3d9442", 9, 10);
    px(ctx, 9, 6, "#4db350", 14, 12);
    px(ctx, 11, 6, "#74d46c", 9, 5);
    px(ctx, 7, 12, "#74d46c", 4, 3);
    // Subtle sunlit leaf speckles
    px(ctx, 14, 14, "#8ce67e", 2, 2);
    px(ctx, 20, 13, "#74d46c", 2, 2);
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeFrostPineHarvestTree(depleted: boolean): Texture {
  if (depleted) {
    const c = makeCanvas(24, 22, (ctx) => {
      px(ctx, 8, 11, "#4d3527", 8, 7);
      px(ctx, 9, 11, "#6b4b38", 5, 6);
      px(ctx, 7, 16, "#4d3527", 10, 3);
      // Fresh cut stump with snow rim
      px(ctx, 8, 9, "#d9c29e", 8, 3);
      px(ctx, 7, 10, "#e6f3fc", 3, 2);
      px(ctx, 14, 10, "#ffffff", 2, 2);
    });
    applyPixelOutline(c);
    return canvasToNearestTexture(c);
  }
  return makePineTree(true);
}

function makeOreNode(oreColor: string, oreHi: string, depleted: boolean): Texture {
  const c = makeCanvas(24, 24, (ctx) => {
    if (depleted) {
      px(ctx, 5, 14, "#4a4d57", 14, 7);
      px(ctx, 7, 13, "#666a78", 10, 4);
      px(ctx, 8, 18, "#353740", 8, 2);
      return;
    }
    px(ctx, 4, 8, "#474a57", 16, 13);
    px(ctx, 6, 5, "#64697a", 12, 13);
    px(ctx, 8, 6, "#83899e", 8, 5);
    // Gleaming ore chunks
    const veins: Array<[number, number, number, number]> = [
      [7, 9, 4, 3],
      [13, 8, 4, 4],
      [9, 14, 5, 3],
      [15, 14, 3, 3],
    ];
    for (const [vx, vy, vw, vh] of veins) {
      px(ctx, vx, vy, oreColor, vw, vh);
      px(ctx, vx, vy, oreHi, Math.max(1, vw - 2), 1);
    }
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeOreCrystalEmissive(hex: string): Texture {
  const c = makeCanvas(24, 24, (ctx) => {
    px(ctx, 7, 8, hex, 4, 4);
    px(ctx, 13, 7, hex, 4, 5);
    px(ctx, 9, 14, hex, 5, 3);
    px(ctx, 15, 13, hex, 3, 3);
    px(ctx, 8, 9, "#ffffff", 1, 1);
    px(ctx, 14, 8, "#ffffff", 1, 1);
  });
  return canvasToNearestTexture(c);
}

function makeLightProp(kind: string, frame: number): Texture {
  const c = makeCanvas(16, 24, (ctx) => {
    if (kind === "crystal") {
      px(ctx, 6, 6, "#1f6f99", 4, 15);
      px(ctx, 3, 12, "#288ec2", 3, 9);
      px(ctx, 10, 11, "#288ec2", 3, 10);
      px(ctx, 7, 5, "#5ce1ff", 2, 12);
      px(ctx, 7, 6 + (frame % 2), "#d6faff", 1, 5);
      return;
    }
    if (kind === "lantern") {
      px(ctx, 7, 8, "#6e472b", 2, 14);
      px(ctx, 5, 5, "#424652", 6, 6);
      px(ctx, 6, 6, frame === 0 ? "#ffd166" : "#ffdf8c", 4, 4);
      return;
    }
    if (kind === "brazier") {
      px(ctx, 4, 15, "#555866", 8, 7);
      px(ctx, 3, 13, "#737787", 10, 3);
      // Animated fire
      px(ctx, 5, 8 + frame, "#ff5514", 6, 6 - frame);
      px(ctx, 6, 6 + (1 - frame), "#ff9f1c", 4, 6);
      px(ctx, 7, 9, "#fff099", 2, 3);
      return;
    }
    // Wall torch sconce
    px(ctx, 7, 12, "#593b25", 2, 10);
    px(ctx, 6, 11, "#5e6370", 4, 3);
    px(ctx, 6, 5 + frame, "#ff5514", 4, 6 - frame);
    px(ctx, 7, 4 + (1 - frame), "#ffb703", 2, 6);
    px(ctx, 7, 7, "#fff3b0", 2, 2);
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeLightEmissive(kind: string): Texture {
  const c = makeCanvas(16, 24, (ctx) => {
    if (kind === "crystal") {
      px(ctx, 6, 5, "#38d9ff", 4, 14);
      px(ctx, 7, 6, "#ffffff", 2, 8);
    } else if (kind === "lantern") {
      px(ctx, 6, 6, "#ffd166", 4, 4);
    } else {
      px(ctx, 5, 5, "#ff7b24", 6, 7);
      px(ctx, 6, 6, "#ffe066", 4, 5);
    }
  });
  return canvasToNearestTexture(c);
}

function flipCanvasHorizontal(src: HTMLCanvasElement): HTMLCanvasElement {
  return makeCanvas(src.width, src.height, (ctx) => {
    ctx.translate(src.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(src, 0, 0);
  });
}

function makeMonsterFrames(key: string): { sprites: DirectionalMobSprites; emissive?: Texture } {
  const buildCanvas = (dir: Direction, frame: number): HTMLCanvasElement => {
    if (key === "training_dummy") {
      const c = makeCanvas(32, 32, (ctx) => {
        px(ctx, 14, 18, "#7a4e2d", 4, 12);
        px(ctx, 8, 12, "#9c673b", 16, 4); // crossbeam arms
        px(ctx, 11, 10, "#d4b36a", 10, 11); // straw torso
        px(ctx, 12, 12, "#ebd08d", 7, 6);
        px(ctx, 12, 4, "#e0c279", 8, 7); // head
        // Yellow CoA straw hat!
        px(ctx, 9, 4, "#f0c432", 14, 2);
        px(ctx, 11, 2, "#ffd95c", 10, 3);
        px(ctx, 14, 7, "#1f1814", 1, 1);
        px(ctx, 17, 7, "#1f1814", 1, 1);
      });
      applyPixelOutline(c);
      return c;
    }

    if (key === "glade_chicken") {
      // Compact 16x16 authentic CoA chicken in all 4 directions!
      const step = frame === 1 ? 1 : 0;
      const c = makeCanvas(16, 16, (ctx) => {
        if (dir === Direction.Down || dir === Direction.Up) {
          // Feet
          px(ctx, 5, 13 - (step ? 1 : 0), "#e86a17", 2, 2);
          px(ctx, 9, 13 - (step ? 0 : 1), "#e86a17", 2, 2);
          // Tucked side wings + plump cream/tan body
          px(ctx, 3, 7, "#ffffff", 1, 3);
          px(ctx, 12, 7, "#ffffff", 1, 3);
          px(ctx, 3, 10, "#b89b82", 1, 2);
          px(ctx, 12, 10, "#b89b82", 1, 2);
          px(ctx, 4, 5, "#d8c3a8", 8, 8);
          px(ctx, 5, 6, "#efe5d3", 6, 6);
          px(ctx, 6, 9, "#f8f6f0", 4, 3);
          // Red comb on crown
          px(ctx, 6, 2, "#e85d22", 2, 2);
          px(ctx, 7, 3, "#d91e26", 3, 2);
          if (dir === Direction.Down) {
            // Front: two black eyes + orange T-beak
            px(ctx, 5, 7, "#241914", 1, 1);
            px(ctx, 10, 7, "#241914", 1, 1);
            px(ctx, 6, 8, "#f58a1f", 4, 1);
            px(ctx, 7, 9, "#f58a1f", 2, 1);
          } else {
            // Back: plump tail feather tuft
            px(ctx, 6, 9, "#ffffff", 4, 3);
            px(ctx, 7, 8, "#d8c3a8", 2, 1);
          }
        } else {
          // Right side profile (Left will be cleanly mirrored)
          px(ctx, 6 + step, 13, "#e86a17", 2, 2);
          px(ctx, 9 - step, 13, "#e86a17", 2, 2);
          px(ctx, 3, 7, "#d8c3a8", 9, 6);
          px(ctx, 4, 7, "#efe5d3", 7, 4);
          px(ctx, 2, 7, "#ffffff", 2, 3); // tail
          px(ctx, 5, 9, "#b89b82", 4, 2); // wing shade
          px(ctx, 8, 4, "#efe5d3", 4, 4); // head
          px(ctx, 8, 2, "#d91e26", 3, 2); // comb
          px(ctx, 10, 5, "#241914", 1, 1); // eye
          px(ctx, 12, 6, "#f58a1f", 2, 2); // beak
        }
      });
      applyPixelOutline(c);
      return dir === Direction.Left ? flipCanvasHorizontal(c) : c;
    }

    if (key === "moss_slime") {
      const dy = frame === 1 ? 1 : 0;
      const c = makeCanvas(16, 16, (ctx) => {
        px(ctx, 3, 6 + dy, "#248f48", 10, 8 - dy);
        px(ctx, 4, 4 + dy, "#43c765", 8, 8 - dy);
        px(ctx, 5, 5 + dy, "#8bf09e", 3, 2);
        if (dir === Direction.Down) {
          px(ctx, 5, 9 + dy, "#141118", 2, 2);
          px(ctx, 9, 9 + dy, "#141118", 2, 2);
        } else if (dir === Direction.Right) {
          px(ctx, 8, 9 + dy, "#141118", 2, 2);
          px(ctx, 11, 9 + dy, "#141118", 1, 2);
        } else if (dir === Direction.Left) {
          px(ctx, 6, 9 + dy, "#141118", 2, 2);
          px(ctx, 4, 9 + dy, "#141118", 1, 2);
        }
      });
      applyPixelOutline(c);
      return c;
    }

    if (key === "forest_beetle") {
      const legShift = frame === 1 ? 1 : 0;
      const c = makeCanvas(28, 24, (ctx) => {
        px(ctx, 5, 16 + legShift, "#3d2518", 3, 3);
        px(ctx, 11, 17 - legShift, "#3d2518", 3, 3);
        px(ctx, 19, 16 + legShift, "#3d2518", 3, 3);
        px(ctx, 6, 8, "#7d351e", 16, 10);
        px(ctx, 8, 6, "#b8552a", 12, 9);
        px(ctx, 10, 7, "#e08446", 7, 4);
        if (dir === Direction.Down) {
          px(ctx, 3, 12, "#e8d29c", 4, 2);
          px(ctx, 21, 12, "#e8d29c", 4, 2);
          px(ctx, 9, 12, "#ffe066", 2, 2);
          px(ctx, 17, 12, "#ffe066", 2, 2);
        } else if (dir === Direction.Up) {
          px(ctx, 13, 7, "#5e2513", 2, 10); // shell seam on back
        } else {
          px(ctx, 21, 12, "#e8d29c", 4, 2); // forward mandible
          px(ctx, 18, 11, "#ffe066", 2, 2); // side eye
        }
      });
      applyPixelOutline(c);
      return dir === Direction.Left ? flipCanvasHorizontal(c) : c;
    }

    if (key === "cave_bat") {
      // 4-frame authentic CoA bat wing-beat cycle: 0=High V Upstroke, 1=Wide Spread, 2=Deep Downstroke, 3=Mid Arch
      const c = makeCanvas(32, 32, (ctx) => {
        if (dir === Direction.Down || dir === Direction.Up) {
          // Compact central dark bat body + ears
          px(ctx, 13, 13, "#2b2a36", 6, 7);
          px(ctx, 14, 14, "#424152", 4, 5);
          px(ctx, 13, 10, "#2b2a36", 2, 3);
          px(ctx, 17, 10, "#2b2a36", 2, 3);
          if (frame === 0) {
            // High V upstroke!
            px(ctx, 7, 5, "#3a394a", 5, 8);
            px(ctx, 10, 9, "#4d4c61", 4, 6);
            px(ctx, 20, 5, "#3a394a", 5, 8);
            px(ctx, 18, 9, "#4d4c61", 4, 6);
          } else if (frame === 1) {
            // Wide horizontal power spread!
            px(ctx, 3, 12, "#3a394a", 10, 5);
            px(ctx, 5, 13, "#54536b", 7, 3);
            px(ctx, 19, 12, "#3a394a", 10, 5);
            px(ctx, 20, 13, "#54536b", 7, 3);
          } else if (frame === 2) {
            // Deep downstroke swooping below body!
            px(ctx, 6, 15, "#3a394a", 6, 10);
            px(ctx, 9, 14, "#4d4c61", 4, 7);
            px(ctx, 20, 15, "#3a394a", 6, 10);
            px(ctx, 19, 14, "#4d4c61", 4, 7);
          } else {
            // Mid curved recovery arch!
            px(ctx, 5, 14, "#3a394a", 8, 6);
            px(ctx, 7, 15, "#4d4c61", 6, 3);
            px(ctx, 19, 14, "#3a394a", 8, 6);
            px(ctx, 19, 15, "#4d4c61", 6, 3);
          }
          if (dir === Direction.Down) {
            px(ctx, 14, 15, "#ff4d6d", 1, 1);
            px(ctx, 17, 15, "#ff4d6d", 1, 1);
          }
        } else {
          // Side profile facing Right (Left gets mirrored)
          px(ctx, 13, 14, "#2b2a36", 8, 6);
          px(ctx, 15, 15, "#424152", 5, 4);
          px(ctx, 18, 11, "#2b2a36", 2, 3); // ear
          px(ctx, 19, 15, "#ff4d6d", 1, 1); // red eye
          if (frame === 0) {
            // Wing high up above back!
            px(ctx, 11, 5, "#3a394a", 6, 10);
            px(ctx, 13, 7, "#54536b", 3, 7);
          } else if (frame === 1) {
            // Wing angled back-up
            px(ctx, 8, 10, "#3a394a", 8, 6);
            px(ctx, 10, 11, "#54536b", 5, 4);
          } else if (frame === 2) {
            // Wing swept deep below belly!
            px(ctx, 11, 18, "#3a394a", 6, 10);
            px(ctx, 12, 19, "#54536b", 4, 7);
          } else {
            // Mid wing fold
            px(ctx, 10, 14, "#3a394a", 7, 7);
            px(ctx, 12, 15, "#54536b", 4, 4);
          }
        }
      });
      applyPixelOutline(c);
      return dir === Direction.Left ? flipCanvasHorizontal(c) : c;
    }

    // Cavern Golem
    const bob = frame === 1 ? -1 : 0;
    const c = makeCanvas(32, 34, (ctx) => {
      px(ctx, 9, 25, "#363b4f", 5, 7);
      px(ctx, 18, 25, "#363b4f", 5, 7);
      px(ctx, 5, 9 + bob, "#454c66", 22, 16);
      px(ctx, 7, 11 + bob, "#5e6787", 18, 12);
      px(ctx, 3, 13 + bob, "#3b4157", 5, 13);
      px(ctx, 24, 13 + bob, "#3b4157", 5, 13);
      px(ctx, 11, 4 + bob, "#525b78", 10, 7);
      if (dir === Direction.Down) {
        px(ctx, 13, 15 + bob, "#38d9ff", 6, 5);
        px(ctx, 15, 16 + bob, "#c8f8ff", 2, 3);
        px(ctx, 13, 7 + bob, "#38d9ff", 2, 2);
        px(ctx, 17, 7 + bob, "#38d9ff", 2, 2);
      } else if (dir === Direction.Up) {
        px(ctx, 14, 14 + bob, "#32374a", 4, 6);
      } else {
        px(ctx, 17, 15 + bob, "#38d9ff", 5, 5);
        px(ctx, 17, 7 + bob, "#38d9ff", 2, 2);
      }
    });
    applyPixelOutline(c);
    return dir === Direction.Left ? flipCanvasHorizontal(c) : c;
  };

  let emissive: Texture | undefined;
  if (key === "cave_bat") {
    emissive = canvasToNearestTexture(
      makeCanvas(28, 24, (ctx) => {
        px(ctx, 11, 11, "#ff4d6d", 2, 2);
        px(ctx, 15, 11, "#ff4d6d", 2, 2);
      })
    );
  } else if (key === "cavern_golem") {
    emissive = canvasToNearestTexture(
      makeCanvas(32, 34, (ctx) => {
        px(ctx, 13, 15, "#38d9ff", 6, 5);
        px(ctx, 13, 7, "#38d9ff", 2, 2);
        px(ctx, 17, 7, "#38d9ff", 2, 2);
      })
    );
  }

  const frameCount = key === "cave_bat" ? 4 : 2;
  const makeDirFrames = (d: Direction): Texture[] =>
    Array.from({ length: frameCount }, (_, f) => canvasToNearestTexture(buildCanvas(d, f)));

  const byDir: Record<Direction, Texture[]> = {
    [Direction.Down]: makeDirFrames(Direction.Down),
    [Direction.Up]: makeDirFrames(Direction.Up),
    [Direction.Left]: makeDirFrames(Direction.Left),
    [Direction.Right]: makeDirFrames(Direction.Right),
  };

  return { sprites: { byDir, hasDirectionalRows: true }, emissive };
}

function makePotionIcon(fill: string, highlight: string): HTMLCanvasElement {
  const c = makeCanvas(24, 24, (ctx) => {
    // Cork & glass neck
    px(ctx, 10, 3, "#a87343", 4, 3);
    px(ctx, 9, 6, "#d7e6f2", 6, 3);
    // Flask body
    px(ctx, 6, 9, "#c4d8e8", 12, 11);
    px(ctx, 7, 10, "#ffffff", 10, 9);
    // Liquid inside
    px(ctx, 7, 12, fill, 10, 7);
    px(ctx, 8, 12, highlight, 4, 2);
    px(ctx, 8, 10, "#e6f5ff", 2, 3);
  });
  applyPixelOutline(c);
  return c;
}

function makeOreIcon(fill: string, hi: string): HTMLCanvasElement {
  const c = makeCanvas(24, 24, (ctx) => {
    px(ctx, 5, 8, "#525766", 14, 11);
    px(ctx, 7, 6, "#70778c", 10, 11);
    px(ctx, 7, 9, fill, 5, 4);
    px(ctx, 12, 12, fill, 5, 4);
    px(ctx, 8, 9, hi, 2, 2);
    px(ctx, 13, 12, hi, 2, 1);
  });
  applyPixelOutline(c);
  return c;
}

function makeLootIcon(kind: string): HTMLCanvasElement {
  if (kind === "loot_gel") {
    const c = makeCanvas(24, 24, (ctx) => {
      px(ctx, 6, 9, "#24a857", 12, 9);
      px(ctx, 8, 7, "#5ce68a", 8, 8);
      px(ctx, 9, 8, "#c9ffd9", 3, 2);
    });
    applyPixelOutline(c);
    return c;
  }
  if (kind === "loot_wing") {
    const c = makeCanvas(24, 24, (ctx) => {
      px(ctx, 4, 8, "#4b2c6e", 16, 8);
      px(ctx, 6, 6, "#7247a6", 12, 7);
      px(ctx, 9, 9, "#a172d4", 6, 3);
    });
    applyPixelOutline(c);
    return c;
  }
  const c = makeCanvas(24, 24, (ctx) => {
    px(ctx, 6, 6, "#2c344a", 12, 12);
    px(ctx, 8, 8, "#38d9ff", 8, 8);
    px(ctx, 10, 10, "#e0fbff", 4, 4);
  });
  applyPixelOutline(c);
  return c;
}

function makeWeaponUiIcon(blade: string, hi: string): HTMLCanvasElement {
  const c = makeCanvas(32, 32, (ctx) => {
    // Diagonal iconic CoA sword icon (like bottom-right Attack button in screenshot 03!)
    for (let i = 0; i < 15; i++) {
      px(ctx, 10 + i, 19 - i, blade, 4, 4);
      px(ctx, 11 + i, 19 - i, hi, 2, 2);
    }
    // Crossguard
    px(ctx, 7, 17, "#d9c27c", 9, 3);
    px(ctx, 10, 20, "#d9c27c", 3, 6);
    // Grip & pommel
    px(ctx, 6, 22, "#6e4226", 4, 4);
    px(ctx, 4, 24, "#f0c94d", 3, 3);
  });
  applyPixelOutline(c);
  return c;
}

function makePickaxeUiIcon(): HTMLCanvasElement {
  const c = makeCanvas(32, 32, (ctx) => {
    // Wooden handle
    for (let i = 0; i < 14; i++) {
      px(ctx, 6 + i, 24 - i, "#8f5b34", 3, 3);
    }
    // Steel curved pick head
    px(ctx, 12, 6, "#9eb0c4", 12, 4);
    px(ctx, 21, 9, "#9eb0c4", 4, 10);
    px(ctx, 14, 7, "#dce8f5", 7, 2);
    px(ctx, 22, 11, "#dce8f5", 2, 5);
  });
  applyPixelOutline(c);
  return c;
}

function makeHandUiIcon(): HTMLCanvasElement {
  const c = makeCanvas(32, 32, (ctx) => {
    // Gauntleted hand pointer matching screenshot 03's Interact button!
    px(ctx, 10, 12, "#8f98a8", 12, 11);
    px(ctx, 12, 14, "#bcc5d6", 8, 7);
    px(ctx, 7, 7, "#bcc5d6", 5, 7); // pointing finger
    px(ctx, 18, 9, "#a5aec0", 4, 5);
    px(ctx, 16, 22, "#6b7382", 8, 4);
  });
  applyPixelOutline(c);
  return c;
}

/**
 * Generates 6 distinct hand-crafted crisp pixel-art ground splatter shapes per mob type
 * (varying size, asymmetry, and satellite droplets — zero blur/anti-aliasing).
 */
function makeDeathSplatVariants(kind: "blood" | "slime" | "ichor" | "rubble"): Texture[] {
  const palettes: Record<typeof kind, { dark: string; mid: string; hi: string }> = {
    blood: { dark: "#6e1118", mid: "#b81d24", hi: "#e63946" },
    slime: { dark: "#1c6b35", mid: "#36b557", hi: "#8bf09e" },
    ichor: { dark: "#2d1647", mid: "#5d2b8c", hi: "#a855f7" },
    rubble: { dark: "#2a2e3d", mid: "#5b6178", hi: "#38d9ff" },
  };
  const pal = palettes[kind];

  const shapes: Array<(ctx: CanvasRenderingContext2D) => void> = [
    // 0: Classic irregular CoA central puddle + satellite drops
    (ctx) => {
      px(ctx, 6, 5, pal.dark, 7, 4);
      px(ctx, 5, 6, pal.dark, 9, 2);
      px(ctx, 7, 4, pal.dark, 5, 6);
      px(ctx, 6, 5, pal.mid, 6, 3);
      px(ctx, 8, 6, pal.hi, 2, 1);
      // Satellite droplets
      px(ctx, 2, 4, pal.mid, 2, 1);
      px(ctx, 15, 7, pal.dark, 2, 2);
      px(ctx, 15, 7, pal.mid, 1, 1);
      px(ctx, 4, 10, pal.mid, 1, 1);
      px(ctx, 12, 11, pal.dark, 2, 1);
    },
    // 1: Compact tight pixel splat (small)
    (ctx) => {
      px(ctx, 7, 5, pal.dark, 5, 4);
      px(ctx, 8, 4, pal.dark, 3, 6);
      px(ctx, 7, 6, pal.mid, 4, 2);
      px(ctx, 9, 5, pal.hi, 1, 1);
      px(ctx, 4, 7, pal.dark, 2, 1);
      px(ctx, 13, 5, pal.mid, 1, 1);
      px(ctx, 11, 10, pal.mid, 1, 1);
    },
    // 2: Wide asymmetric directional splash with trailing specks
    (ctx) => {
      px(ctx, 4, 6, pal.dark, 10, 3);
      px(ctx, 6, 5, pal.dark, 6, 5);
      px(ctx, 5, 6, pal.mid, 8, 2);
      px(ctx, 7, 6, pal.hi, 2, 1);
      px(ctx, 1, 7, pal.mid, 2, 1);
      px(ctx, 15, 5, pal.mid, 2, 1);
      px(ctx, 16, 8, pal.dark, 1, 1);
      px(ctx, 3, 10, pal.dark, 2, 1);
    },
    // 3: Jagged star-burst splat with far micro-specks
    (ctx) => {
      px(ctx, 7, 5, pal.dark, 5, 5);
      px(ctx, 5, 7, pal.dark, 9, 2);
      px(ctx, 8, 4, pal.mid, 3, 6);
      px(ctx, 6, 7, pal.mid, 6, 1);
      px(ctx, 9, 6, pal.hi, 1, 1);
      px(ctx, 3, 3, pal.dark, 1, 1);
      px(ctx, 14, 3, pal.mid, 2, 1);
      px(ctx, 13, 11, pal.dark, 2, 1);
      px(ctx, 4, 11, pal.mid, 1, 1);
    },
    // 4: Twin clustered droplets
    (ctx) => {
      px(ctx, 4, 5, pal.dark, 5, 4);
      px(ctx, 5, 6, pal.mid, 3, 2);
      px(ctx, 6, 6, pal.hi, 1, 1);
      px(ctx, 11, 7, pal.dark, 4, 4);
      px(ctx, 12, 8, pal.mid, 2, 2);
      px(ctx, 9, 6, pal.mid, 1, 1);
      px(ctx, 2, 9, pal.dark, 1, 1);
      px(ctx, 16, 5, pal.mid, 1, 1);
    },
    // 5: Heavy broad puddle with scattered perimeter drops
    (ctx) => {
      px(ctx, 5, 4, pal.dark, 9, 6);
      px(ctx, 4, 6, pal.dark, 11, 3);
      px(ctx, 6, 5, pal.mid, 7, 4);
      px(ctx, 7, 6, pal.hi, 2, 1);
      px(ctx, 11, 7, pal.hi, 1, 1);
      px(ctx, 2, 5, pal.dark, 1, 2);
      px(ctx, 16, 6, pal.mid, 1, 2);
      px(ctx, 6, 11, pal.mid, 2, 1);
      px(ctx, 12, 2, pal.dark, 2, 1);
    },
  ];

  return shapes.map((draw) => canvasToNearestTexture(makeCanvas(18, 14, draw)));
}

function makeLogIcon(bark: string, core: string, hi: string): HTMLCanvasElement {
  const c = makeCanvas(24, 24, (ctx) => {
    // Stacked firewood logs
    px(ctx, 4, 12, bark, 16, 7);
    px(ctx, 5, 13, core, 11, 5);
    px(ctx, 15, 13, hi, 4, 5);
    px(ctx, 16, 14, core, 2, 3);
    px(ctx, 7, 6, bark, 13, 7);
    px(ctx, 8, 7, core, 9, 5);
    px(ctx, 16, 7, hi, 3, 5);
  });
  applyPixelOutline(c);
  return c;
}

function makeAxeUiIcon(): HTMLCanvasElement {
  const c = makeCanvas(32, 32, (ctx) => {
    for (let i = 0; i < 15; i++) {
      px(ctx, 6 + i, 24 - i, "#8f5b34", 3, 3);
    }
    // Forged woodcutting hatchet blade
    px(ctx, 16, 5, "#8fa1b5", 8, 10);
    px(ctx, 21, 7, "#d9e6f5", 5, 9);
    px(ctx, 24, 8, "#ffffff", 2, 6);
  });
  applyPixelOutline(c);
  return c;
}

function makeChestUiIcon(): HTMLCanvasElement {
  const c = makeCanvas(32, 32, (ctx) => {
    px(ctx, 5, 13, "#6e4422", 22, 13);
    px(ctx, 7, 14, "#965e30", 18, 10);
    px(ctx, 5, 7, "#875329", 22, 7);
    px(ctx, 7, 6, "#b8743d", 18, 5);
    px(ctx, 5, 13, "#363b47", 22, 3);
    px(ctx, 8, 7, "#525a6e", 3, 18);
    px(ctx, 21, 7, "#525a6e", 3, 18);
    px(ctx, 13, 11, "#d99b1e", 6, 7);
    px(ctx, 14, 12, "#ffe169", 4, 3);
  });
  applyPixelOutline(c);
  return c;
}

export function buildWorldAtlas(): WorldAtlas {
  const tileCanvases = new Map<number, HTMLCanvasElement[]>();
  const tiles = new Map<number, Texture[]>();
  const tileIds = [
    TileType.Grass,
    TileType.DirtAutumn,
    TileType.CobblePath,
    TileType.Snow,
    TileType.CaveFloor,
    TileType.CaveRunePath,
    TileType.CaveArchway,
    TileType.Water,
    TileType.CliffWall,
    TileType.CaveWall,
    TileType.HighlandRock,
    TileType.MountainMoss,
    TileType.SwampGround,
    TileType.SwampWater,
  ];
  for (const id of tileIds) {
    const canvases = [0, 1, 2, 3].map((v) => makeTileVariantCanvas(id, v));
    tileCanvases.set(id, canvases);
    tiles.set(id, canvases.map((c) => canvasToNearestTexture(c)));
  }

  const props = new Map<string, Texture>([
    ["pine_tree", makePineTree(false)],
    ["snow_pine", makePineTree(true)],
    ["apple_tree", makeAppleTree()],
    ["signpost", makeSignpost()],
    ["boulder", makeBoulder()],
    ["bank_chest", makeBankChest()],
    [
      "mushroom",
      canvasToNearestTexture(
        (() => {
          // CoA spotted red-and-white woodland mushroom pair (walk-over)
          const c = makeCanvas(16, 14, (ctx) => {
            // Larger mushroom
            px(ctx, 4, 8, "#ebe2c8", 3, 4);
            px(ctx, 2, 4, "#c92a2a", 7, 4);
            px(ctx, 3, 3, "#e03b3b", 5, 2);
            px(ctx, 3, 4, "#ffffff", 2, 2);
            px(ctx, 7, 5, "#ffffff", 1, 1);
            // Smaller buddy mushroom
            px(ctx, 11, 9, "#ebe2c8", 2, 3);
            px(ctx, 9, 6, "#c92a2a", 5, 3);
            px(ctx, 10, 6, "#ffffff", 1, 1);
          });
          applyPixelOutline(c);
          return c;
        })()
      ),
    ],
    [
      "tan_mushroom",
      canvasToNearestTexture(
        (() => {
          // CoA warm brown woodland mushroom cluster (walk-over)
          const c = makeCanvas(16, 14, (ctx) => {
            px(ctx, 4, 8, "#e6d8bd", 2, 4);
            px(ctx, 2, 5, "#b87a46", 6, 3);
            px(ctx, 3, 5, "#d69c65", 3, 1);
            px(ctx, 10, 9, "#e6d8bd", 2, 3);
            px(ctx, 9, 7, "#9c6234", 4, 2);
            px(ctx, 7, 10, "#e6d8bd", 2, 2);
            px(ctx, 6, 8, "#c98b55", 4, 2);
          });
          applyPixelOutline(c);
          return c;
        })()
      ),
    ],
    [
      "wildflower",
      canvasToNearestTexture(
        (() => {
          // CoA delicate scattered white daisy cluster with golden centers (walk-over!)
          const c = makeCanvas(16, 14, (ctx) => {
            const drawDaisy = (cx: number, cy: number) => {
              px(ctx, cx, cy - 1, "#ffffff", 1, 1);
              px(ctx, cx, cy + 1, "#ffffff", 1, 1);
              px(ctx, cx - 1, cy, "#ffffff", 1, 1);
              px(ctx, cx + 1, cy, "#ffffff", 1, 1);
              px(ctx, cx, cy, "#ffd84d", 1, 1);
            };
            drawDaisy(4, 4);
            drawDaisy(11, 3);
            drawDaisy(8, 9);
            drawDaisy(3, 10);
            drawDaisy(13, 10);
          });
          return c;
        })()
      ),
    ],
    [
      "grass_tuft",
      canvasToNearestTexture(
        (() => {
          // CoA small walk-over grass straw blades (adds organic life to dirt & grass edges!)
          const c = makeCanvas(14, 10, (ctx) => {
            px(ctx, 4, 6, "#5a9636", 1, 3);
            px(ctx, 3, 4, "#7cc248", 1, 2);
            px(ctx, 6, 5, "#4c822d", 1, 4);
            px(ctx, 7, 3, "#89cf52", 1, 3);
            px(ctx, 9, 6, "#5a9636", 1, 3);
            px(ctx, 10, 4, "#7cc248", 1, 2);
          });
          return c;
        })()
      ),
    ],
    [
      "pebble_cluster",
      canvasToNearestTexture(
        (() => {
          // CoA walk-over small rounded grey stone pebbles on dirt/grass
          const c = makeCanvas(16, 12, (ctx) => {
            // Main little stone
            px(ctx, 4, 5, "#666b73", 6, 4);
            px(ctx, 5, 4, "#8e949e", 4, 3);
            px(ctx, 5, 4, "#b2b8c2", 2, 1);
            // Tiny companion pebble
            px(ctx, 11, 7, "#666b73", 3, 3);
            px(ctx, 11, 7, "#9ba1ab", 2, 1);
          });
          applyPixelOutline(c, "#2a2830");
          return c;
        })()
      ),
    ],
    [
      "rose_bush",
      canvasToNearestTexture(
        (() => {
          // CoA tall crimson rose stalk with lush dark leaves (matches media_1, media_2, media_4!)
          const c = makeCanvas(18, 28, (ctx) => {
            // Thorny green stem & leaf clusters
            px(ctx, 8, 9, "#245929", 2, 16);
            px(ctx, 5, 11, "#2d6e30", 8, 10);
            px(ctx, 4, 15, "#1f4d24", 10, 7);
            px(ctx, 6, 7, "#3e8f3b", 6, 12);
            px(ctx, 5, 13, "#52ad47", 3, 3);
            px(ctx, 10, 17, "#52ad47", 3, 3);
            // 3 vibrant crimson roses with bright petal glints
            const roses: Array<[number, number]> = [
              [7, 5],
              [10, 12],
              [5, 16],
            ];
            for (const [rx, ry] of roses) {
              px(ctx, rx, ry, "#b81d28", 4, 4);
              px(ctx, rx + 1, ry, "#e6323e", 2, 3);
              px(ctx, rx + 1, ry + 1, "#ff7882", 1, 1);
            }
          });
          applyPixelOutline(c);
          return c;
        })()
      ),
    ],
    [
      "sunflower",
      canvasToNearestTexture(
        (() => {
          // CoA bright golden meadow sunflower (matches media_1!)
          const c = makeCanvas(18, 30, (ctx) => {
            // Tall leafy stalk
            px(ctx, 8, 12, "#2f6e2d", 2, 15);
            px(ctx, 5, 17, "#47993d", 4, 3);
            px(ctx, 10, 20, "#388233", 4, 3);
            // Bright yellow sunflower petals ring
            px(ctx, 4, 4, "#e69d17", 10, 10);
            px(ctx, 5, 3, "#ffc824", 8, 12);
            px(ctx, 3, 5, "#ffc824", 12, 8);
            px(ctx, 5, 4, "#ffe766", 6, 4);
            // Dark brown seeded center
            px(ctx, 6, 6, "#4d2c19", 6, 6);
            px(ctx, 7, 7, "#704225", 3, 3);
          });
          applyPixelOutline(c);
          return c;
        })()
      ),
    ],
    [
      "glow_mushroom",
      canvasToNearestTexture(
        (() => {
          const c = makeCanvas(14, 14, (ctx) => {
            px(ctx, 5, 8, "#7aa1c9", 4, 4);
            px(ctx, 3, 4, "#38d9ff", 8, 5);
            px(ctx, 5, 5, "#d4f8ff", 3, 2);
          });
          applyPixelOutline(c);
          return c;
        })()
      ),
    ],
    [
      "cave_crystal_prop",
      canvasToNearestTexture(
        (() => {
          const c = makeCanvas(16, 18, (ctx) => {
            px(ctx, 6, 4, "#8b5cf6", 4, 12);
            px(ctx, 3, 9, "#a855f7", 3, 7);
            px(ctx, 10, 8, "#38d9ff", 3, 8);
            px(ctx, 7, 5, "#f3e8ff", 1, 5);
          });
          applyPixelOutline(c);
          return c;
        })()
      ),
    ],
  ]);

  const propsEmissive = new Map<string, Texture>([
    [
      "glow_mushroom",
      canvasToNearestTexture(
        makeCanvas(14, 14, (ctx) => {
          px(ctx, 3, 4, "#38d9ff", 8, 5);
        })
      ),
    ],
    [
      "cave_crystal_prop",
      canvasToNearestTexture(
        makeCanvas(16, 18, (ctx) => {
          px(ctx, 6, 4, "#c084fc", 4, 10);
          px(ctx, 10, 8, "#38d9ff", 3, 7);
        })
      ),
    ],
  ]);

  const nodesFull = new Map<string, Texture>([
    ["ore_copper", makeOreNode("#d97736", "#ffbe7d", false)],
    ["ore_iron", makeOreNode("#9aa5b5", "#e2edf7", false)],
    ["ore_crystal", makeOreNode("#22b8e8", "#baf6ff", false)],
    ["tree_oak", makeOakHarvestTree(false)],
    ["tree_pine", makeFrostPineHarvestTree(false)],
  ]);
  const nodesDepleted = new Map<string, Texture>([
    ["ore_copper", makeOreNode("#d97736", "#ffbe7d", true)],
    ["ore_iron", makeOreNode("#9aa5b5", "#e2edf7", true)],
    ["ore_crystal", makeOreNode("#22b8e8", "#baf6ff", true)],
    ["tree_oak", makeOakHarvestTree(true)],
    ["tree_pine", makeFrostPineHarvestTree(true)],
  ]);
  const nodesEmissive = new Map<string, Texture>([
    ["ore_crystal", makeOreCrystalEmissive("#38d9ff")],
  ]);

  const monsters = new Map<string, DirectionalMobSprites>();
  const monstersEmissive = new Map<string, Texture>();
  for (const mk of [
    "training_dummy",
    "glade_chicken",
    "moss_slime",
    "forest_beetle",
    "cave_bat",
    "cavern_golem",
  ]) {
    const built = makeMonsterFrames(mk);
    monsters.set(mk, built.sprites);
    if (built.emissive) monstersEmissive.set(mk, built.emissive);
  }

  const lights = new Map<string, [Texture, Texture]>();
  const lightsEmissive = new Map<string, Texture>();
  for (const lk of ["torch", "brazier", "lantern", "crystal"]) {
    lights.set(lk, [makeLightProp(lk, 0), makeLightProp(lk, 1)]);
    lightsEmissive.set(lk, makeLightEmissive(lk));
  }

  // Overhead stone archway lintel (4 tiles = 64px wide × 28px high)
  const archCanvas = makeCanvas(68, 26, (ctx) => {
    px(ctx, 2, 2, "#393e52", 64, 14);
    px(ctx, 4, 3, "#505773", 60, 10);
    // Stone blocks across lintel
    for (let x = 6; x < 60; x += 12) {
      px(ctx, x, 4, "#677091", 10, 7);
      px(ctx, x, 4, "#828cb3", 10, 2);
    }
    // Dark inner arch underside shadow
    px(ctx, 8, 14, "#151824", 52, 6);
    // Carved glowing runic keystone in center!
    px(ctx, 31, 5, "#38d9ff", 6, 6);
    px(ctx, 33, 6, "#d6faff", 2, 4);
  });
  applyPixelOutline(archCanvas);
  const caveArchOverhead = canvasToNearestTexture(archCanvas);

  // Crisp pixel melee AoE slash ring/arc
  const slashCanvas = makeCanvas(64, 64, (ctx) => {
    ctx.strokeStyle = "#e0f7ff";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(32, 32, 24, -Math.PI * 0.75, Math.PI * 0.75);
    ctx.stroke();
    ctx.strokeStyle = "#38d9ff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(32, 32, 27, -Math.PI * 0.85, Math.PI * 0.85);
    ctx.stroke();
  });
  const slashArc = canvasToNearestTexture(slashCanvas);

  // Build item/loot canvases & export crisp pixel data URLs for React HUD!
  const uiCanvases: Record<string, HTMLCanvasElement> = {
    potion_red: makePotionIcon("#d62828", "#ff8fa3"),
    potion_crimson: makePotionIcon("#9d0208", "#ff4d6d"),
    potion_orange: makePotionIcon("#e85d04", "#ffb703"),
    potion_cyan: makePotionIcon("#00b4d8", "#90e0ef"),
    potion_gold: makePotionIcon("#f4a261", "#ffe66d"),
    potion_blue: makePotionIcon("#274c77", "#6096ba"),
    potion_amber: makePotionIcon("#bc6c25", "#dda15e"),
    potion_green: makePotionIcon("#2b9348", "#80ed99"),
    ore_copper: makeOreIcon("#d97736", "#ffbe7d"),
    ore_iron: makeOreIcon("#9aa5b5", "#e2edf7"),
    ore_crystal: makeOreIcon("#22b8e8", "#baf6ff"),
    log_oak: makeLogIcon("#59371f", "#8f5c34", "#d9b47c"),
    log_pine: makeLogIcon("#453126", "#7a5844", "#dcebf7"),
    loot_gel: makeLootIcon("loot_gel"),
    loot_wing: makeLootIcon("loot_wing"),
    loot_core: makeLootIcon("loot_core"),
    weapon_glacial: makeWeaponUiIcon("#2892ff", "#9ce8ff"),
    weapon_inferno: makeWeaponUiIcon("#e84d15", "#ffcb66"),
    weapon_void: makeWeaponUiIcon("#9b2cf5", "#f0abfc"),
    weapon_emerald: makeWeaponUiIcon("#16a34a", "#86efac"),
    weapon_steel: makeWeaponUiIcon("#94a3b8", "#f1f5f9"),
    interact_pickaxe: makePickaxeUiIcon(),
    interact_axe: makeAxeUiIcon(),
    interact_chest: makeChestUiIcon(),
    interact_hand: makeHandUiIcon(),
  };

  const loots = new Map<string, Texture>();
  const uiIconUrls: Record<string, string> = {};
  for (const [k, c] of Object.entries(uiCanvases)) {
    loots.set(k, canvasToNearestTexture(c));
    uiIconUrls[k] = c.toDataURL();
  }

  const radialLight = createRadialLightTexture(128);
  const shadows = {
    small: makePixelShadowTexture(12, 6),
    medium: makePixelShadowTexture(20, 8),
    large: makePixelShadowTexture(30, 12),
    loot: makePixelShadowTexture(10, 4),
  };
  const splats = new Map<string, Texture[]>([
    ["blood", makeDeathSplatVariants("blood")],
    ["slime", makeDeathSplatVariants("slime")],
    ["ichor", makeDeathSplatVariants("ichor")],
    ["rubble", makeDeathSplatVariants("rubble")],
  ]);

  return {
    tileCanvases,
    tiles,
    props,
    propsEmissive,
    nodesFull,
    nodesDepleted,
    nodesEmissive,
    monsters,
    monstersEmissive,
    loots,
    lights,
    lightsEmissive,
    caveArchOverhead,
    slashArc,
    radialLight,
    shadows,
    splats,
    uiIconUrls,
    destroy() {
      for (const arr of tiles.values()) arr.forEach((t) => t.destroy(true));
      for (const t of props.values()) t.destroy(true);
      for (const t of propsEmissive.values()) t.destroy(true);
      for (const t of nodesFull.values()) t.destroy(true);
      for (const t of nodesDepleted.values()) t.destroy(true);
      for (const t of nodesEmissive.values()) t.destroy(true);
      for (const mob of monsters.values()) {
        for (const pair of Object.values(mob.byDir)) {
          pair.forEach((t) => t.destroy(true));
        }
      }
      for (const t of monstersEmissive.values()) t.destroy(true);
      for (const t of loots.values()) t.destroy(true);
      for (const arr of lights.values()) arr.forEach((t) => t.destroy(true));
      for (const t of lightsEmissive.values()) t.destroy(true);
      for (const arr of splats.values()) arr.forEach((t) => t.destroy(true));
      caveArchOverhead.destroy(true);
      slashArc.destroy(true);
      radialLight.destroy(true);
      shadows.small.destroy(true);
      shadows.medium.destroy(true);
      shadows.large.destroy(true);
      shadows.loot.destroy(true);
    },
  };
}
