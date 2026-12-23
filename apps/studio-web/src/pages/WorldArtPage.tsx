import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  DyePalette,
  PropShadowStyle,
  TerrainEdgeStyle,
  WorldAssetDef,
  WorldAssetKind,
} from "@varendal/content-schema";
import {
  DEFAULT_TERRAIN_BLEND_RULES,
  renderAutoBorderedTile,
  TILE_SIZE,
  TileType,
  type TerrainBlendRule,
  type TileRgba,
} from "@varendal/shared";
import { SpriteGeneratorModal } from "../components/SpriteGeneratorModal.js";
import { slugify, type SpriteLibraryEntry } from "../types.js";

interface WorldArtPageProps {
  worldAssets: WorldAssetDef[];
  sprites: SpriteLibraryEntry[];
  paletteColors: string[];
  dyes: DyePalette[];
  apiBase: string;
  apiKey: string;
  model: string;
  onChangeModel: (nextModel: string) => void;
  onSaveWorldAsset: (asset: WorldAssetDef) => Promise<void>;
  onDeleteWorldAsset: (id: string) => Promise<void>;
  onSpriteSaved: () => Promise<void>;
}

const BIOME_OPTIONS = [
  { id: "overworld", label: "Overworld (Varendal Glade)" },
  { id: "cave", label: "Cave (Shadowglow Cavern)" },
  { id: "snow", label: "Snow (Northern Ridge)" },
  { id: "desert", label: "Desert" },
  { id: "ocean", label: "Ocean / Harbor" },
] as const;

const EDGE_STYLE_OPTIONS: Array<{ id: TerrainEdgeStyle; label: string; note: string }> = [
  { id: "turf", label: "Organic Turf", note: "Feathered grass blades melting into lower ground" },
  { id: "soil", label: "Packed Soil", note: "Soft earthy overhang onto water/lower stone" },
  { id: "curb", label: "Gravel / Stone Path", note: "Organic cobblestone lobes & scattered pebbles" },
  { id: "drift", label: "Snow Drift", note: "Rounded winter lip + cool ice-blue rim" },
  { id: "shore", label: "Water Basin", note: "Recessed pond with scalloped pebble bank & foam" },
  { id: "rock", label: "Craggy Rock", note: "Rugged cliff / cavern stone ledge" },
  { id: "none", label: "Hard Edge", note: "No automatic overhang border" },
];

const SHADOW_STYLE_OPTIONS: Array<{ id: PropShadowStyle; label: string }> = [
  { id: "auto", label: "Auto (Infer 3D volume)" },
  { id: "canopy", label: "3D Tree Canopy (Circular pine / oak disc)" },
  { id: "compact", label: "3D Dome / Box (Boulders, chests, lanterns)" },
  { id: "flat", label: "3D Flat Plank (Signposts, fences, posters)" },
  { id: "building", label: "3D Building Prism (Multi-tile rectangle)" },
  { id: "subtle", label: "Subtle Contact (Pebbles, mushrooms)" },
  { id: "none", label: "None (Flat grass / daisies)" },
];

const GROUND_TILE_SIZES = [
  { label: "16×16 (Single LDtk tile)", width: 16, height: 16 },
  { label: "48×48 (3×3 seamless sheet · 9 variants)", width: 48, height: 48 },
] as const;

const STRUCTURE_SIZES = [
  { label: "16×16 (1×1 tile · Ground Detail / Clutter)", width: 16, height: 16 },
  { label: "16×32 (1×2 tiles · Rose / Sunflower / Crystal)", width: 16, height: 32 },
  { label: "32×32 (2×2 tiles · Chest / Sign / Boulder)", width: 32, height: 32 },
  { label: "32×48 (2×3 tiles · Tree / Well / Arch)", width: 32, height: 48 },
  { label: "48×48 (3×3 tiles · Stall / Shrine)", width: 48, height: 48 },
  { label: "64×64 (4×4 tiles · Cottage / Shop)", width: 64, height: 64 },
  { label: "64×80 (4×5 tiles · Watchtower)", width: 64, height: 80 },
  { label: "80×64 (5×4 tiles · Guild Hall)", width: 80, height: 64 },
] as const;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, "$1$1") : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function makeProceduralTileRgba(swatchHex: string, edgeStyle: TerrainEdgeStyle): TileRgba {
  const [br, bg, bb] = hexToRgb(swatchHex);
  const data = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const idx = (y * TILE_SIZE + x) * 4;
      const hash = Math.abs((x * 73856093) ^ (y * 19349663)) % 100;
      let r = br;
      let g = bg;
      let b = bb;
      if (edgeStyle === "shore") {
        if ((y === 4 || y === 11) && x % 6 < 3) {
          r += 54;
          g += 70;
          b += 62;
        }
      } else if (edgeStyle === "drift") {
        if (hash < 14) {
          r -= 18;
          g -= 11;
          b -= 2;
        }
      } else if (edgeStyle === "rock" || edgeStyle === "curb") {
        const mortar = y % 6 === 0 || (x + Math.floor(y / 6) * 3) % 7 === 0;
        if (mortar) {
          r *= 0.78;
          g *= 0.78;
          b *= 0.82;
        } else if (hash < 18) {
          r *= 1.09;
          g *= 1.09;
          b *= 1.1;
        }
      } else {
        if (hash < 15) {
          r *= 0.9;
          g *= 0.9;
          b *= 0.9;
        } else if (hash > 86) {
          r *= 1.1;
          g *= 1.1;
          b *= 1.08;
        }
      }
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  return { width: TILE_SIZE, height: TILE_SIZE, data };
}

function sliceImageToTileRgba(img: HTMLImageElement): TileRgba[] {
  const cols = Math.max(1, Math.floor(img.width / TILE_SIZE));
  const rows = Math.max(1, Math.floor(img.height / TILE_SIZE));
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  const out: TileRgba[] = [];
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const idata = ctx.getImageData(col * TILE_SIZE, r * TILE_SIZE, TILE_SIZE, TILE_SIZE);
      out.push({ width: TILE_SIZE, height: TILE_SIZE, data: idata.data });
    }
  }
  return out;
}

/**
 * Interactive stage preview:
 * - Ground Tiles: live 7x7 OpenTibia Biome Transition vignette (using the EXACT same
 *   `renderAutoBorderedTile()` engine as the PixiJS game!) OR classic 5x5 seamless tile grid.
 * - Structures: 1:1 game-scale preview beside Hero (32px) with LDtk grid & walk-behind split line.
 */
const WorldAssetStagePreview: React.FC<{
  asset: WorldAssetDef;
  allGroundTiles: WorldAssetDef[];
  spriteMap: Map<string, string>;
  tileViewMode: "transitions" | "grid5x5";
  showGrid: boolean;
  showSplitLine: boolean;
}> = ({ asset, allGroundTiles, spriteMap, tileViewMode, showGrid, showSplitLine }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadedImgs, setLoadedImgs] = useState<Map<string, HTMLImageElement>>(new Map());

  // Load images for the active asset + key ground tiles used in the Biome Transition Preview
  const urlsKey = useMemo(() => {
    const entries: Array<[string, string]> = [];
    const activeUrl = spriteMap.get(asset.id);
    if (activeUrl) entries.push([asset.id, activeUrl]);
    if (asset.kind === "ground_tile") {
      for (const gt of allGroundTiles) {
        const u = spriteMap.get(gt.id);
        if (u && gt.id !== asset.id) entries.push([gt.id, u]);
      }
    }
    return entries.map(([k, v]) => `${k}=${v}`).join("|");
  }, [asset.id, asset.kind, allGroundTiles, spriteMap]);

  useEffect(() => {
    let alive = true;
    const toLoad: Array<[string, string]> = [];
    const activeUrl = spriteMap.get(asset.id);
    if (activeUrl) toLoad.push([asset.id, activeUrl]);
    if (asset.kind === "ground_tile") {
      for (const gt of allGroundTiles) {
        const u = spriteMap.get(gt.id);
        if (u && gt.id !== asset.id) toLoad.push([gt.id, u]);
      }
    }

    Promise.all(
      toLoad.map(
        ([id, src]) =>
          new Promise<[string, HTMLImageElement] | null>((resolve) => {
            const el = new Image();
            el.crossOrigin = "anonymous";
            el.onload = () => resolve([id, el]);
            el.onerror = () => resolve(null);
            el.src = src;
          })
      )
    ).then((results) => {
      if (!alive) return;
      const next = new Map<string, HTMLImageElement>();
      for (const pair of results) {
        if (pair) next.set(pair[0], pair[1]);
      }
      setLoadedImgs(next);
    });

    return () => {
      alive = false;
    };
  }, [urlsKey, asset.id, asset.kind, allGroundTiles, spriteMap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    if (asset.kind === "ground_tile") {
      ctx.fillStyle = "#ECEAE4";
      ctx.fillRect(0, 0, w, h);

      // Build TileRgba variants + TerrainBlendRules for all ground tiles (including live draft edits!)
      const tileVariants = new Map<number, TileRgba[]>();
      const rules = new Map<number, TerrainBlendRule>(
        Object.values(DEFAULT_TERRAIN_BLEND_RULES).map((r) => [r.tileId, r])
      );

      for (const gt of allGroundTiles) {
        const effective = gt.id === asset.id ? asset : gt;
        const tid = effective.ldtkIntGridId;
        if (!tid) continue;
        rules.set(tid, {
          tileId: tid,
          blendPriority:
            effective.blendPriority ?? DEFAULT_TERRAIN_BLEND_RULES[tid]?.blendPriority ?? 20,
          edgeStyle: effective.edgeStyle ?? DEFAULT_TERRAIN_BLEND_RULES[tid]?.edgeStyle ?? "turf",
        });
        const imgEl = loadedImgs.get(effective.id);
        if (imgEl && imgEl.width >= 16 && imgEl.height >= 16) {
          tileVariants.set(tid, sliceImageToTileRgba(imgEl));
        } else {
          tileVariants.set(tid, [
            makeProceduralTileRgba(effective.swatchHex, effective.edgeStyle ?? "turf"),
          ]);
        }
      }
      // Also ensure unsaved newly-created draft tile is in maps
      if (asset.ldtkIntGridId && !tileVariants.has(asset.ldtkIntGridId)) {
        const tid = asset.ldtkIntGridId;
        rules.set(tid, {
          tileId: tid,
          blendPriority: asset.blendPriority ?? 20,
          edgeStyle: asset.edgeStyle ?? "turf",
        });
        const imgEl = loadedImgs.get(asset.id);
        tileVariants.set(
          tid,
          imgEl && imgEl.width >= 16
            ? sliceImageToTileRgba(imgEl)
            : [makeProceduralTileRgba(asset.swatchHex, asset.edgeStyle ?? "turf")]
        );
      }

      if (tileViewMode === "transitions") {
        // 7x7 mini-biome map rendered through the exact OpenTibia auto-bordering engine!
        const gridN = 7;
        const zoom = 2; // 16 * 2 = 32px per tile -> 224x224 crisp centered vignette
        const tilePx = TILE_SIZE * zoom;
        const startX = Math.floor((w - gridN * tilePx) / 2);
        const startY = Math.floor((h - gridN * tilePx) / 2);

        const selfId = asset.ldtkIntGridId ?? TileType.Grass;
        const isCave = asset.biome === "cave";

        // Build a rich 7x7 map where the selected terrain meets natural biome neighbors
        // across straight edges, concave bends, convex corners, and water shoreline!
        const g = TileType.Grass;
        const d = TileType.DirtAutumn;
        const c = TileType.CobblePath;
        const s = TileType.Snow;
        const wt = TileType.Water;
        const cf = TileType.CaveFloor;
        const cr = TileType.CaveRunePath;
        const cw = TileType.CaveWall;

        let map7: number[][];
        if (isCave) {
          const base = selfId === cf ? cf : cf;
          const accent = selfId === cf ? cr : selfId;
          const wall = selfId === cw ? cw : cw;
          map7 = [
            [wall, wall, wall, base, base, wall, wall],
            [wall, base, base, base, base, base, wall],
            [wall, base, accent, accent, accent, base, base],
            [base, base, accent, accent, base, base, base],
            [base, base, base, accent, accent, base, wall],
            [wall, base, base, base, base, base, wall],
            [wall, wall, base, base, wall, wall, wall],
          ];
        } else if (selfId === wt) {
          map7 = [
            [g, g, g, d, d, s, s],
            [g, g, d, d, d, s, s],
            [g, d, wt, wt, wt, d, g],
            [g, d, wt, wt, wt, g, g],
            [g, g, wt, wt, wt, g, g],
            [g, g, g, wt, g, g, c],
            [g, g, g, g, g, c, c],
          ];
        } else if (selfId === c) {
          map7 = [
            [g, g, g, c, c, d, s],
            [g, d, d, c, c, d, s],
            [g, d, c, c, c, c, s],
            [d, c, c, c, c, c, d],
            [d, d, c, c, c, d, d],
            [wt, wt, d, c, c, g, g],
            [wt, wt, g, g, g, g, g],
          ];
        } else if (selfId === s) {
          map7 = [
            [s, s, s, s, d, g, g],
            [s, s, s, d, d, g, g],
            [s, s, d, d, c, c, g],
            [s, d, d, c, c, g, g],
            [d, d, g, g, g, wt, wt],
            [g, g, g, g, g, wt, wt],
            [g, g, g, g, g, g, g],
          ];
        } else {
          // Default overworld clearing showcasing Grass <-> Dirt <-> Cobble <-> Snow <-> Water
          const center = selfId;
          const surrounding = selfId === d ? g : d;
          map7 = [
            [surrounding, surrounding, center, center, center, s, s],
            [surrounding, center, center, center, center, s, s],
            [center, center, center, c, c, surrounding, surrounding],
            [center, center, c, c, c, surrounding, surrounding],
            [surrounding, center, center, surrounding, surrounding, wt, wt],
            [surrounding, surrounding, surrounding, surrounding, wt, wt, wt],
            [surrounding, surrounding, center, center, surrounding, wt, wt],
          ];
        }

        const getTile = (x: number, y: number) => {
          const cx = Math.max(0, Math.min(gridN - 1, x));
          const cy = Math.max(0, Math.min(gridN - 1, y));
          return map7[cy]![cx]!;
        };

        const tmp = document.createElement("canvas");
        tmp.width = gridN * TILE_SIZE;
        tmp.height = gridN * TILE_SIZE;
        const tctx = tmp.getContext("2d")!;
        const imgData = tctx.createImageData(tmp.width, tmp.height);

        for (let gy = 0; gy < gridN; gy++) {
          for (let gx = 0; gx < gridN; gx++) {
            const tile = renderAutoBorderedTile({
              tx: gx,
              ty: gy,
              getTile,
              tileVariants,
              rules,
            });
            const ox = gx * TILE_SIZE;
            const oy = gy * TILE_SIZE;
            for (let py = 0; py < TILE_SIZE; py++) {
              const dstRow = ((oy + py) * tmp.width + ox) * 4;
              const srcRow = py * TILE_SIZE * 4;
              imgData.data.set(tile.data.subarray(srcRow, srcRow + TILE_SIZE * 4), dstRow);
            }
          }
        }
        tctx.putImageData(imgData, 0, 0);
        ctx.drawImage(tmp, startX, startY, gridN * tilePx, gridN * tilePx);

        if (showGrid) {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
          ctx.lineWidth = 1;
          for (let i = 0; i <= gridN; i++) {
            const x = startX + i * tilePx + 0.5;
            const y = startY + i * tilePx + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, startY);
            ctx.lineTo(x, startY + gridN * tilePx);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(startX, y);
            ctx.lineTo(startX + gridN * tilePx, y);
            ctx.stroke();
          }
        }

        ctx.strokeStyle = "#CFCBC0";
        ctx.lineWidth = 1;
        ctx.strokeRect(
          startX + 0.5,
          startY + 0.5,
          gridN * tilePx - 1,
          gridN * tilePx - 1
        );
        return;
      }

      // 5x5 seamless 16px tile repeat preview
      const tilesAcross = 5;
      const zoom = 3;
      const tilePx = 16 * zoom;
      const startX = Math.floor((w - tilesAcross * tilePx) / 2);
      const startY = Math.floor((h - tilesAcross * tilePx) / 2);

      const img = loadedImgs.get(asset.id);
      if (img && img.width >= 16 && img.height >= 16) {
        const srcCols = Math.max(1, Math.floor(img.width / 16));
        const srcRows = Math.max(1, Math.floor(img.height / 16));
        const totalVariants = srcCols * srcRows;

        for (let gy = 0; gy < tilesAcross; gy++) {
          for (let gx = 0; gx < tilesAcross; gx++) {
            const hash = Math.abs((gx * 73856093) ^ (gy * 19349663)) % totalVariants;
            const sc = hash % srcCols;
            const sr = Math.floor(hash / srcCols);
            ctx.drawImage(
              img,
              sc * 16,
              sr * 16,
              16,
              16,
              startX + gx * tilePx,
              startY + gy * tilePx,
              tilePx,
              tilePx
            );
          }
        }
      } else {
        const proc = makeProceduralTileRgba(asset.swatchHex, asset.edgeStyle ?? "turf");
        const tmp = document.createElement("canvas");
        tmp.width = 16;
        tmp.height = 16;
        tmp.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(proc.data), 16, 16), 0, 0);
        for (let gy = 0; gy < tilesAcross; gy++) {
          for (let gx = 0; gx < tilesAcross; gx++) {
            ctx.drawImage(tmp, startX + gx * tilePx, startY + gy * tilePx, tilePx, tilePx);
          }
        }
      }

      if (showGrid) {
        ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
        ctx.lineWidth = 1;
        for (let i = 0; i <= tilesAcross; i++) {
          const x = startX + i * tilePx + 0.5;
          const y = startY + i * tilePx + 0.5;
          ctx.beginPath();
          ctx.moveTo(x, startY);
          ctx.lineTo(x, startY + tilesAcross * tilePx);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(startX, y);
          ctx.lineTo(startX + tilesAcross * tilePx, y);
          ctx.stroke();
        }
      }

      ctx.strokeStyle = "#CFCBC0";
      ctx.lineWidth = 1;
      ctx.strokeRect(
        startX + 0.5,
        startY + 0.5,
        tilesAcross * tilePx - 1,
        tilesAcross * tilePx - 1
      );
      return;
    }

    // Structure preview: 3x pixel zoom beside 32px Hero scale reference
    ctx.fillStyle = "#EFECE5";
    ctx.fillRect(0, 0, w, h);

    const floorY = h - 34;
    ctx.fillStyle = "#E2DFD5";
    ctx.fillRect(0, floorY, w, h - floorY);

    const maxDrawH = floorY - 30;
    const maxDrawW = w - 120;
    const baseZoom = Math.min(
      3,
      Math.floor(Math.min(maxDrawW / asset.width, maxDrawH / asset.height))
    );
    const zoom = Math.max(2, baseZoom);

    // Hero (32px) silhouette reference on the left
    const heroH = 24 * zoom;
    const heroW = 14 * zoom;
    const heroX = 28;
    const heroTop = floorY - heroH;
    ctx.fillStyle = "rgba(24,24,27,0.16)";
    ctx.fillRect(heroX + 2, floorY - 2, heroW - 4, 4);
    ctx.fillStyle = "#18181B";
    ctx.fillRect(heroX, heroTop, heroW, heroH);
    ctx.fillStyle = "#2563EB";
    ctx.fillRect(heroX + zoom, heroTop + zoom, heroW - zoom * 2, Math.round(heroH * 0.28));
    ctx.fillStyle = "#F4C29F";
    ctx.fillRect(
      heroX + zoom * 2,
      heroTop + Math.round(heroH * 0.34),
      heroW - zoom * 4,
      Math.round(heroH * 0.14)
    );
    ctx.fillStyle = "#38BDF8";
    ctx.fillRect(
      heroX + zoom,
      heroTop + Math.round(heroH * 0.48),
      heroW - zoom * 2,
      Math.round(heroH * 0.32)
    );
    ctx.fillStyle = "#5C3D28";
    ctx.fillRect(
      heroX + zoom * 2,
      heroTop + Math.round(heroH * 0.8),
      zoom * 3,
      heroH - Math.round(heroH * 0.8) - zoom
    );
    ctx.fillRect(
      heroX + heroW - zoom * 5,
      heroTop + Math.round(heroH * 0.8),
      zoom * 3,
      heroH - Math.round(heroH * 0.8) - zoom
    );

    ctx.fillStyle = "#71717A";
    ctx.font = "10px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText("Hero (32px)", heroX + heroW / 2, floorY + 18);

    // Structure / Decor centered on the right with live projected pixelated ground shadow!
    const drawW = asset.width * zoom;
    const drawH = asset.height * zoom;
    const structX = Math.floor(heroX + heroW + (w - (heroX + heroW) - drawW) / 2);
    const structY = floorY - drawH;

    // Project matching pixelated ground shadow underneath the asset on the terrain floor
    const shStyle = asset.shadowStyle ?? "auto";
    if (shStyle !== "none") {
      const shW =
        shStyle === "building"
          ? drawW + 4 * zoom
          : shStyle === "subtle"
          ? Math.round(drawW * 0.72)
          : Math.round(drawW * 0.92);
      const shH =
        shStyle === "building"
          ? 8 * zoom
          : shStyle === "canopy" || (shStyle === "auto" && asset.height >= 40)
          ? Math.round(drawW * 0.36)
          : shStyle === "subtle"
          ? 3 * zoom
          : Math.max(4 * zoom, Math.round(drawW * 0.28));
      const rx = shW / 2;
      const ry = shH / 2;
      const cx = structX + drawW / 2;
      const cy = floorY - zoom;
      for (let py = -Math.ceil(ry); py <= Math.ceil(ry); py += zoom) {
        for (let px = -Math.ceil(rx); px <= Math.ceil(rx); px += zoom) {
          const d = Math.hypot(px / rx, py / ry);
          if (d > 1.0) continue;
          const alpha = d <= 0.56 ? 0.34 : d <= 0.8 ? 0.22 : 0.1;
          ctx.fillStyle = `rgba(14, 18, 24, ${alpha})`;
          ctx.fillRect(Math.floor(cx + px), Math.floor(cy + py), zoom, zoom);
        }
      }
    }

    const structImg = loadedImgs.get(asset.id);
    if (structImg) {
      ctx.drawImage(structImg, structX, structY, drawW, drawH);
    } else {
      ctx.fillStyle = asset.swatchHex;
      ctx.globalAlpha = 0.25;
      ctx.fillRect(structX, structY, drawW, drawH);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = asset.swatchHex;
      ctx.lineWidth = 2;
      ctx.strokeRect(structX + 1, structY + 1, drawW - 2, drawH - 2);
      ctx.fillStyle = "#52525B";
      ctx.font = "11px ui-monospace, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.fillText(
        `${asset.width}×${asset.height}`,
        structX + drawW / 2,
        structY + drawH / 2 + 4
      );
    }

    if (showGrid) {
      const cols = Math.max(1, Math.round(asset.width / 16));
      const rows = Math.max(1, Math.round(asset.height / 16));
      const step = 16 * zoom;
      ctx.strokeStyle = "rgba(24, 24, 27, 0.24)";
      ctx.lineWidth = 1;
      for (let c = 0; c <= cols; c++) {
        const x = structX + c * step + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, structY);
        ctx.lineTo(x, structY + drawH);
        ctx.stroke();
      }
      for (let r = 0; r <= rows; r++) {
        const y = structY + r * step + 0.5;
        ctx.beginPath();
        ctx.moveTo(structX, y);
        ctx.lineTo(structX + drawW, y);
        ctx.stroke();
      }
    }

    if (showSplitLine && asset.overheadSplitRow && asset.overheadSplitRow > 0) {
      const splitY = structY + asset.overheadSplitRow * 16 * zoom + 0.5;
      if (splitY > structY && splitY < structY + drawH) {
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = "#B45309";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(structX - 10, splitY);
        ctx.lineTo(structX + drawW + 10, splitY);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = "#9A6B2F";
        ctx.font = "10px ui-monospace, Menlo, monospace";
        ctx.textAlign = "left";
        ctx.fillText("Walk-behind roof ↑", structX + 2, structY - 6);
      }
    }

    const tileCols = Math.max(1, Math.round(asset.width / 16));
    const tileRows = Math.max(1, Math.round(asset.height / 16));
    ctx.fillStyle = "#71717A";
    ctx.font = "10px ui-monospace, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.fillText(
      `${tileCols}×${tileRows} LDtk tiles (${asset.width}×${asset.height}px)`,
      structX + drawW / 2,
      floorY + 18
    );
  }, [asset, allGroundTiles, loadedImgs, tileViewMode, showGrid, showSplitLine]);

  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={264}
      className="rounded-xl border border-[#E6E3DC] bg-[#EFECE5] w-full max-w-[360px]"
    />
  );
};

export const WorldArtPage: React.FC<WorldArtPageProps> = ({
  worldAssets,
  sprites,
  paletteColors,
  dyes,
  apiBase,
  apiKey,
  model,
  onChangeModel,
  onSaveWorldAsset,
  onDeleteWorldAsset,
  onSpriteSaved,
}) => {
  const [filterKind, setFilterKind] = useState<"all" | WorldAssetKind>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>(worldAssets[0]?.id ?? "");
  const [draft, setDraft] = useState<WorldAssetDef | null>(worldAssets[0] ?? null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Curated Terrain Kit lock: ground terrain tiles are protected by default so casual
  // edits cannot introduce hard seams or break LDtk Auto-Layer rules!
  const [terrainKitUnlocked, setTerrainKitUnlocked] = useState(false);
  const [rebuildingLdtk, setRebuildingLdtk] = useState(false);
  const [ldtkNote, setLdtkNote] = useState<string | null>(null);

  const [tileViewMode, setTileViewMode] = useState<"transitions" | "grid5x5">("transitions");
  const [showGrid, setShowGrid] = useState(false);
  const [showSplitLine, setShowSplitLine] = useState(true);
  const [spriteModalOpen, setSpriteModalOpen] = useState(false);

  const spriteBySlug = useMemo(() => {
    const map = new Map<string, SpriteLibraryEntry>();
    for (const s of sprites) {
      if (s.archetypeId === "ground_tile" || s.archetypeId === "large_structure") {
        map.set(`${s.archetypeId}:${s.slug}`, s);
        map.set(s.slug, s);
      }
    }
    return map;
  }, [sprites]);

  const spritePreviewMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const asset of worldAssets) {
      const arch = asset.kind === "ground_tile" ? "ground_tile" : "large_structure";
      const local = spriteBySlug.get(`${arch}:${asset.id}`) ?? spriteBySlug.get(asset.id);
      if (local) map.set(asset.id, local.previewDataUrl);
      else if (asset.spriteUrl) map.set(asset.id, asset.spriteUrl);
    }
    return map;
  }, [worldAssets, spriteBySlug]);

  const groundTiles = useMemo(
    () => worldAssets.filter((a) => a.kind === "ground_tile"),
    [worldAssets]
  );

  useEffect(() => {
    if (!selectedId && worldAssets[0]) {
      setSelectedId(worldAssets[0].id);
      setDraft(structuredClone(worldAssets[0]));
    }
  }, [worldAssets, selectedId]);

  const counts = useMemo(() => {
    let tiles = 0;
    let structures = 0;
    let decors = 0;
    for (const a of worldAssets) {
      if (a.kind === "ground_tile") tiles++;
      else if (a.kind === "decor") decors++;
      else structures++;
    }
    return { all: worldAssets.length, ground_tile: tiles, structure: structures, decor: decors };
  }, [worldAssets]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return worldAssets.filter((a) => {
      if (filterKind !== "all" && a.kind !== filterKind) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q) ||
        a.biome.toLowerCase().includes(q)
      );
    });
  }, [worldAssets, filterKind, search]);

  const handleSelect = (asset: WorldAssetDef) => {
    setSelectedId(asset.id);
    setDraft(structuredClone(asset));
    setDirty(false);
  };

  const handleNewAsset = (kind: WorldAssetKind) => {
    if (kind === "ground_tile") {
      if (!terrainKitUnlocked) setTerrainKitUnlocked(true);
      const usedIds = worldAssets
        .map((a) => a.ldtkIntGridId ?? 0)
        .filter((n) => n > 0);
      const nextIntGrid = Math.max(12, ...usedIds) + 1;
      const id = `tile_custom_${nextIntGrid}`;
      const fresh: WorldAssetDef = {
        id,
        name: `New Ground Tile ${nextIntGrid}`,
        kind: "ground_tile",
        ldtkIntGridId: nextIntGrid,
        biome: "overworld",
        walkable: true,
        swatchHex: "#7b8a5a",
        width: 48,
        height: 48,
        blendPriority: 25,
        edgeStyle: "turf",
        shadowStyle: "none",
        locked: true,
        prompt:
          "Seamless top-down 16-bit pixel art fantasy RPG ground terrain texture, tileable edge-to-edge",
      };
      setFilterKind("all");
      setSelectedId(id);
      setDraft(fresh);
      setDirty(true);
    } else if (kind === "decor") {
      const idx = counts.decor + 1;
      const id = `ground_decor_${idx}`;
      const fresh: WorldAssetDef = {
        id,
        name: `New Ground Detail ${idx}`,
        kind: "decor",
        ldtkPropKind: id,
        biome: "overworld",
        walkable: true,
        swatchHex: "#7cc248",
        width: 16,
        height: 16,
        blendPriority: 20,
        edgeStyle: "none",
        shadowStyle: "subtle",
        locked: false,
        prompt:
          "Small 16-bit top-down Curse of Aros walk-over meadow flower, pebble, or mushroom detail on solid lime-green background",
      };
      setFilterKind("decor");
      setSelectedId(id);
      setDraft(fresh);
      setDirty(true);
    } else {
      const idx = counts.structure + 1;
      const id = `structure_${idx}`;
      const fresh: WorldAssetDef = {
        id,
        name: `New Structure ${idx}`,
        kind: "structure",
        ldtkPropKind: id,
        biome: "overworld",
        walkable: false,
        swatchHex: "#7c6550",
        width: 64,
        height: 64,
        blendPriority: 20,
        edgeStyle: "none",
        shadowStyle: "auto",
        locked: false,
        overheadSplitRow: 2,
        prompt:
          "Chunky 16-bit 3/4 straight orthographic top-down medieval fantasy building, crisp #141118 outline, isolated on lime-green background",
      };
      setFilterKind("structure");
      setSelectedId(id);
      setDraft(fresh);
      setDirty(true);
    }
  };

  const handleRebuildLdtkAutotiles = async () => {
    setRebuildingLdtk(true);
    setLdtkNote(null);
    try {
      const res = await fetch(`${apiBase}/api/admin/ldtk/rebuild-autotiles`, {
        method: "POST",
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "LDtk rebuild failed");
      setLdtkNote(
        `Synced varendal_terrain_autotiles.png (${out.tilesetWidth}×${out.tilesetHeight}) & ${out.ruleCount} LDtk auto-border rules.`
      );
    } catch (err) {
      setLdtkNote(err instanceof Error ? err.message : String(err));
    } finally {
      setRebuildingLdtk(false);
    }
  };

  const isGroundLocked = Boolean(draft?.kind === "ground_tile" && !terrainKitUnlocked);

  const patch = <K extends keyof WorldAssetDef>(key: K, value: WorldAssetDef[K]) => {
    if (isGroundLocked) return;
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!draft || isGroundLocked) return;
    setSaving(true);
    try {
      await onSaveWorldAsset(draft);
      setDirty(false);
    } finally {
      setSaving(false);
    }
  };

  const activeSpritePreview = draft ? spritePreviewMap.get(draft.id) ?? null : null;

  return (
    <div className="max-w-6xl mx-auto flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#18181B]">
            Tiles &amp; Structures
          </h1>
          <p className="text-sm text-[#71717A] mt-1">
            Curated auto-bordering Terrain Kit synced to LDtk Auto-Layers, plus freely editable world structures.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={rebuildingLdtk}
            onClick={handleRebuildLdtkAutotiles}
            className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] disabled:opacity-50 text-xs font-medium text-[#3F3F46] cursor-pointer"
          >
            {rebuildingLdtk ? "Syncing LDtk..." : "Sync LDtk Auto-Tiles"}
          </button>
          {terrainKitUnlocked && (
            <button
              type="button"
              onClick={() => handleNewAsset("ground_tile")}
              className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] text-xs font-medium text-[#18181B] cursor-pointer"
            >
              + New Tile
            </button>
          )}
          <button
            type="button"
            onClick={() => handleNewAsset("decor")}
            className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] text-xs font-medium text-[#18181B] cursor-pointer"
          >
            + Ground Detail
          </button>
          <button
            type="button"
            onClick={() => handleNewAsset("structure")}
            className="px-3.5 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-medium cursor-pointer"
          >
            + New Structure
          </button>
        </div>
      </div>

      {/* Category Filter Bar + Quiet Terrain Kit Protection Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E3DC] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: "All", count: counts.all },
              { id: "ground_tile", label: "Terrain Kit", count: counts.ground_tile },
              { id: "structure", label: "Trees & Structures", count: counts.structure },
              { id: "decor", label: "Ground Details", count: counts.decor },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterKind(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                filterKind === tab.id
                  ? "bg-[#18181B] text-white"
                  : "bg-white border border-[#E6E3DC] text-[#52525B] hover:text-[#18181B]"
              }`}
            >
              {tab.label}
              <span className="opacity-65 ml-1.5 num">{tab.count}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setTerrainKitUnlocked((v) => !v)}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
            terrainKitUnlocked
              ? "bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100"
              : "bg-white border-[#E6E3DC] text-[#52525B] hover:text-[#18181B]"
          }`}
        >
          {terrainKitUnlocked ? "Terrain Kit Unlocked · Click to Lock" : "Terrain Kit Protected · Unlock to Edit"}
        </button>
      </div>

      {ldtkNote && (
        <div className="px-4 py-2.5 rounded-xl bg-white border border-[#E6E3DC] text-xs text-[#3F3F46] flex items-center justify-between">
          <span>{ldtkNote}</span>
          <button
            type="button"
            onClick={() => setLdtkNote(null)}
            className="text-[#8A8A93] hover:text-[#18181B] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Master List */}
        <div className="lg:col-span-4 bg-white border border-[#E6E3DC] rounded-xl overflow-hidden">
          <div className="p-3 border-b border-[#ECEAE4]">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter tiles & structures..."
              className="w-full px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] text-xs text-[#18181B] focus:outline-none focus:border-[#9A6B2F]"
            />
          </div>
          <div className="divide-y divide-[#F1EFEA] max-h-[640px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#8A8A93]">
                No tiles or structures match your filter.
              </div>
            ) : (
              filtered.map((asset) => {
                const preview = spritePreviewMap.get(asset.id) ?? null;
                const selected = asset.id === selectedId;
                const prio =
                  asset.blendPriority ??
                  (asset.ldtkIntGridId
                    ? DEFAULT_TERRAIN_BLEND_RULES[asset.ldtkIntGridId]?.blendPriority ?? 20
                    : 20);
                const style =
                  asset.edgeStyle ??
                  (asset.ldtkIntGridId
                    ? DEFAULT_TERRAIN_BLEND_RULES[asset.ldtkIntGridId]?.edgeStyle ?? "turf"
                    : "none");

                return (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => handleSelect(asset)}
                    className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                      selected ? "bg-[#F5F2EB]" : "hover:bg-[#FAF9F6]"
                    }`}
                  >
                    <div
                      className="w-9 h-9 rounded-lg border border-[#E6E3DC] flex items-center justify-center flex-shrink-0 overflow-hidden"
                      style={{
                        backgroundColor:
                          preview && asset.kind === "structure" ? "#FAF9F6" : asset.swatchHex,
                      }}
                    >
                      {preview ? (
                        <img
                          src={preview}
                          alt={asset.name}
                          className={
                            asset.kind === "ground_tile"
                              ? "pixel-img w-full h-full object-cover"
                              : "pixel-img w-8 h-8 object-contain"
                          }
                        />
                      ) : (
                        <span className="text-[9px] font-mono font-semibold text-white/90 drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)]">
                          {asset.kind === "ground_tile"
                            ? `#${asset.ldtkIntGridId ?? "?"}`
                            : `${asset.width}`}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#18181B] truncate">
                          {asset.name}
                        </span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${
                            preview
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                              : "bg-[#F3F1EC] text-[#71717A]"
                          }`}
                        >
                          {preview ? "Forged" : "Default"}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#71717A] font-mono num truncate mt-0.5">
                        {asset.kind === "ground_tile"
                          ? `#${asset.ldtkIntGridId ?? "—"} · P${prio} · ${style}`
                          : `${asset.ldtkPropKind || asset.id} · ${asset.width}×${asset.height}`}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Detail Editor */}
        {draft && (
          <div className="lg:col-span-8 bg-white border border-[#E6E3DC] rounded-xl overflow-hidden">
            {/* Editor Header */}
            <div className="px-5 py-4 border-b border-[#ECEAE4] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-[#18181B]">{draft.name}</h2>
                  {isGroundLocked && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#F3F1EC] border border-[#E6E3DC] text-[#71717A] font-medium">
                      Protected
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-mono text-[#8A8A93] mt-0.5">
                  {draft.id} ·{" "}
                  {draft.kind === "ground_tile"
                    ? "Curated Terrain Kit"
                    : draft.kind === "decor"
                    ? "Walk-Over Ground Detail"
                    : "Tree / Structure / Node"}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!isGroundLocked && worldAssets.some((a) => a.id === draft.id) && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteWorldAsset(draft.id);
                      const remaining = worldAssets.filter((a) => a.id !== draft.id);
                      if (remaining[0]) handleSelect(remaining[0]);
                      else setDraft(null);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#E6E3DC] hover:border-red-300 hover:text-red-700 text-xs text-[#71717A] cursor-pointer"
                  >
                    Delete
                  </button>
                )}
                <button
                  type="button"
                  disabled={isGroundLocked || !dirty || saving}
                  onClick={handleSave}
                  className="px-4 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] disabled:opacity-35 text-white text-xs font-medium cursor-pointer"
                >
                  {saving
                    ? "Saving..."
                    : isGroundLocked
                    ? "Locked"
                    : dirty
                    ? draft.kind === "ground_tile"
                      ? "Save & Rebuild Borders"
                      : "Save Structure"
                    : "Saved"}
                </button>
              </div>
            </div>

            <div className="p-5 flex flex-col gap-6">
              {/* Visual Preview & Graphic Override Stage */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 pb-5 border-b border-[#F1EFEA] items-start">
                <div className="md:col-span-7 flex flex-col gap-2.5">
                  <WorldAssetStagePreview
                    asset={draft}
                    allGroundTiles={groundTiles}
                    spriteMap={spritePreviewMap}
                    tileViewMode={tileViewMode}
                    showGrid={showGrid}
                    showSplitLine={showSplitLine}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#52525B]">
                    {draft.kind === "ground_tile" ? (
                      <div className="inline-flex rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] p-0.5">
                        <button
                          type="button"
                          onClick={() => setTileViewMode("transitions")}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer ${
                            tileViewMode === "transitions"
                              ? "bg-white text-[#18181B] shadow-[0_1px_1px_rgba(0,0,0,0.06)]"
                              : "text-[#71717A]"
                          }`}
                        >
                          Biome Transitions
                        </button>
                        <button
                          type="button"
                          onClick={() => setTileViewMode("grid5x5")}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer ${
                            tileViewMode === "grid5x5"
                              ? "bg-white text-[#18181B] shadow-[0_1px_1px_rgba(0,0,0,0.06)]"
                              : "text-[#71717A]"
                          }`}
                        >
                          5×5 Repeat
                        </button>
                      </div>
                    ) : (
                      <label className="flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showSplitLine}
                          onChange={(e) => setShowSplitLine(e.target.checked)}
                          className="accent-[#9A6B2F]"
                        />
                        Walk-behind roof split
                      </label>
                    )}

                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showGrid}
                        onChange={(e) => setShowGrid(e.target.checked)}
                        className="accent-[#18181B]"
                      />
                      16px LDtk grid
                    </label>
                  </div>
                </div>

                <div className="md:col-span-5 flex flex-col gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#18181B]">
                      {draft.kind === "ground_tile" ? "Auto-Bordering Tile Kit" : "Graphic Asset"}
                    </div>
                    <p className="text-xs text-[#71717A] mt-1 leading-relaxed">
                      {draft.kind === "ground_tile"
                        ? "Preview shows live 8-neighbor auto-bordering: higher priority terrain organically overhangs lower terrain with rounded corners and shoreline banks."
                        : activeSpritePreview
                        ? "Forged structure sprite active. Shown at 1:1 game scale beside the 32px hero."
                        : "Currently using the procedural prop sprite. Generate or upload a forged PNG to replace it live."}
                    </p>
                  </div>

                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      disabled={isGroundLocked}
                      onClick={() => setSpriteModalOpen(true)}
                      className="w-full py-2 px-3 rounded-lg bg-[#18181B] hover:bg-[#27272A] disabled:opacity-35 text-white text-xs font-medium cursor-pointer"
                    >
                      {activeSpritePreview ? "Regenerate / Replace Graphic" : "Generate Graphic"}
                    </button>
                    {!isGroundLocked && draft.spriteUrl && (
                      <button
                        type="button"
                        onClick={() => patch("spriteUrl", undefined)}
                        className="w-full py-1.5 px-3 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] text-xs text-[#52525B] cursor-pointer"
                      >
                        Revert to Procedural Default
                      </button>
                    )}
                  </div>

                  <div className="rounded-lg bg-[#FAF9F6] border border-[#ECEAE4] px-3 py-2 text-[11px] text-[#71717A] leading-relaxed">
                    {draft.kind === "ground_tile" ? (
                      <>
                        Paint <span className="font-mono text-[#18181B]">IntGrid #{draft.ldtkIntGridId}</span>{" "}
                        in LDtk — Auto-Layer rules handle all 12 border &amp; corner pieces automatically so
                        hard-seam errors cannot happen.
                      </>
                    ) : (
                      <>
                        Place in LDtk as a <span className="font-mono text-[#18181B]">Prop</span>{" "}
                        entity with{" "}
                        <span className="font-mono text-[#18181B]">
                          kind=&quot;{draft.ldtkPropKind || draft.id}&quot;
                        </span>
                        .
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Core Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-[#52525B]">Display Name</span>
                  <input
                    type="text"
                    disabled={isGroundLocked}
                    value={draft.name}
                    onChange={(e) => patch("name", e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] disabled:bg-[#FAF9F6] disabled:text-[#71717A] text-xs text-[#18181B]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-[#52525B]">Biome</span>
                  <select
                    disabled={isGroundLocked}
                    value={draft.biome}
                    onChange={(e) => patch("biome", e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white disabled:bg-[#FAF9F6] disabled:text-[#71717A] text-xs text-[#18181B]"
                  >
                    {BIOME_OPTIONS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-[#52525B]">LDtk Swatch Color</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      disabled={isGroundLocked}
                      value={draft.swatchHex}
                      onChange={(e) => patch("swatchHex", e.target.value)}
                      className="w-8 h-8 flex-shrink-0 rounded border border-[#DCD9D0] bg-white p-0.5 cursor-pointer disabled:opacity-60"
                    />
                    <input
                      type="text"
                      disabled={isGroundLocked}
                      value={draft.swatchHex}
                      onChange={(e) => patch("swatchHex", e.target.value)}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] disabled:bg-[#FAF9F6] disabled:text-[#71717A] text-xs font-mono text-[#18181B]"
                    />
                  </div>
                </label>
              </div>

              {/* OpenTibia Auto-Bordering Stack Controls (Ground Tiles) OR Structure Dimensions */}
              {draft.kind === "ground_tile" ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[#52525B]">
                        Overlap Priority (0–100)
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={isGroundLocked}
                        value={draft.blendPriority ?? 20}
                        onChange={(e) =>
                          patch(
                            "blendPriority",
                            Math.max(0, Math.min(100, Number(e.target.value) || 0))
                          )
                        }
                        className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] disabled:bg-[#FAF9F6] disabled:text-[#71717A] text-xs font-mono num text-[#18181B]"
                      />
                    </label>

                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[#52525B]">Auto-Border Style</span>
                      <select
                        disabled={isGroundLocked}
                        value={draft.edgeStyle ?? "turf"}
                        onChange={(e) =>
                          patch("edgeStyle", e.target.value as TerrainEdgeStyle)
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white disabled:bg-[#FAF9F6] disabled:text-[#71717A] text-xs text-[#18181B]"
                      >
                        {EDGE_STYLE_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-[#52525B]">LDtk IntGrid ID</span>
                      <input
                        type="number"
                        min={1}
                        max={255}
                        disabled={isGroundLocked}
                        value={draft.ldtkIntGridId ?? 1}
                        onChange={(e) =>
                          patch("ldtkIntGridId", Math.max(1, Number(e.target.value) || 1))
                        }
                        className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] disabled:bg-[#FAF9F6] disabled:text-[#71717A] text-xs font-mono num text-[#18181B]"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end">
                    <label className="flex flex-col gap-1 sm:col-span-2">
                      <span className="text-xs font-medium text-[#52525B]">Tile Sheet Size</span>
                      <select
                        disabled={isGroundLocked}
                        value={`${draft.width}x${draft.height}`}
                        onChange={(e) => {
                          const [wStr, hStr] = e.target.value.split("x");
                          setDraft((prev) =>
                            prev
                              ? { ...prev, width: Number(wStr), height: Number(hStr) }
                              : prev
                          );
                          setDirty(true);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white disabled:bg-[#FAF9F6] disabled:text-[#71717A] text-xs text-[#18181B]"
                      >
                        {GROUND_TILE_SIZES.map((s) => (
                          <option key={s.label} value={`${s.width}x${s.height}`}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-[#3F3F46] pb-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isGroundLocked}
                        checked={draft.walkable}
                        onChange={(e) => patch("walkable", e.target.checked)}
                        className="accent-[#18181B]"
                      />
                      Walkable terrain
                    </label>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-[#52525B]">LDtk Prop Kind</span>
                    <input
                      type="text"
                      value={draft.ldtkPropKind ?? draft.id}
                      onChange={(e) => patch("ldtkPropKind", slugify(e.target.value))}
                      className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] text-xs font-mono text-[#18181B]"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-[#52525B]">Sprite Size</span>
                    <select
                      value={`${draft.width}x${draft.height}`}
                      onChange={(e) => {
                        const [wStr, hStr] = e.target.value.split("x");
                        setDraft((prev) =>
                          prev ? { ...prev, width: Number(wStr), height: Number(hStr) } : prev
                        );
                        setDirty(true);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs text-[#18181B]"
                    >
                      {STRUCTURE_SIZES.map((s) => (
                        <option key={s.label} value={`${s.width}x${s.height}`}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-[#52525B]">Ground Shadow</span>
                    <select
                      value={draft.shadowStyle ?? "auto"}
                      onChange={(e) =>
                        patch("shadowStyle", e.target.value as PropShadowStyle)
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs text-[#18181B]"
                    >
                      {SHADOW_STYLE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-[#52525B]">
                      Roof Split Rows
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={6}
                      value={draft.overheadSplitRow ?? 0}
                      onChange={(e) => {
                        const v = Math.max(0, Number(e.target.value) || 0);
                        patch("overheadSplitRow", v === 0 ? undefined : v);
                      }}
                      className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] text-xs font-mono num text-[#18181B]"
                    />
                  </label>
                </div>
              )}

              {/* Generation Prompt */}
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[#52525B]">
                  Art Direction Prompt (used when generating or refreshing graphic)
                </span>
                <textarea
                  rows={2}
                  disabled={isGroundLocked}
                  value={draft.prompt}
                  onChange={(e) => patch("prompt", e.target.value)}
                  placeholder="Describe the material, color mood, and CoA 3/4 pixel style..."
                  className="px-3 py-2 rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] disabled:text-[#71717A] text-xs text-[#18181B] focus:outline-none focus:border-[#9A6B2F] resize-none"
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Embedded Sprite Generator Modal */}
      {draft && (
        <SpriteGeneratorModal
          open={spriteModalOpen}
          onClose={() => setSpriteModalOpen(false)}
          apiBase={apiBase}
          archetypeId={draft.kind === "ground_tile" ? "ground_tile" : "large_structure"}
          entityName={draft.name}
          initialSlug={draft.id}
          initialPrompt={draft.prompt || draft.name}
          initialSize={draft.width}
          initialHeight={draft.height}
          overheadSplitRow={draft.overheadSplitRow}
          paletteColors={paletteColors}
          dyes={dyes}
          apiKey={apiKey}
          model={model}
          onChangeModel={onChangeModel}
          onApplied={async (res) => {
            const arch = draft.kind === "ground_tile" ? "ground_tile" : "large_structure";
            const nextUrl = res.spriteUrl || `/sprites/${arch}/${res.slug}/${res.slug}.png`;
            const updated: WorldAssetDef = {
              ...draft,
              width: res.frameWidth,
              height: res.frameHeight,
              spriteUrl: nextUrl,
            };
            setDraft(updated);
            setDirty(false);
            await onSaveWorldAsset(updated);
            await onSpriteSaved();
          }}
        />
      )}
    </div>
  );
};
