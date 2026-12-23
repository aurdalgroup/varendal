import React, { useEffect, useRef, useState } from "react";
import type { DyePalette, MonsterWalkStyle } from "@varendal/content-schema";
import type { DirectionName, SpriteArchetypeId } from "@varendal/asset-forge";

interface LiveWorldPreviewProps {
  archetypeId: SpriteArchetypeId;
  forgedDataUrl: string;
  framesDataUrls: string[];
  sheetCols: number;
  sheetRows: number;
  directions: DirectionName[] | null;
  dyeMaskDataUrl: string | null;
  emissiveDataUrl: string | null;
  structureBaseDataUrl: string | null;
  structureOverheadDataUrl: string | null;
  dyes: DyePalette[];
  activeDyeId: string;
  onSelectDye: (id: string) => void;
  frameWidth: number;
  frameHeight: number;
}

function loadImg(src: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Draws a crisp pixelated rounded oval shadow with fading edge pixels matching in-game Varendal shadows */
function drawPixelShadowZoomed(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  pixW: number,
  pixH: number,
  zoom: number,
  alphaMult = 1
): void {
  const rx = pixW / 2;
  const ry = pixH / 2;
  const x0 = Math.round(cx - rx * zoom);
  const y0 = Math.round(cy - ry * zoom);
  for (let y = 0; y < pixH; y++) {
    for (let x = 0; x < pixW; x++) {
      const d = Math.hypot((x + 0.5 - rx) / rx, (y + 0.5 - ry) / ry);
      if (d > 1.02) continue;
      let a = 0.11;
      if (d <= 0.58) a = 0.42;
      else if (d <= 0.82) a = 0.25;
      ctx.fillStyle = `rgba(11, 14, 24, ${(a * alphaMult).toFixed(3)})`;
      ctx.fillRect(x0 + x * zoom, y0 + y * zoom, zoom, zoom);
    }
  }
}

/** Applies the exact same 4-tone magenta sentinel GPU Dye swap on a preview canvas */
function applyDyeToCanvas(img: HTMLImageElement, ramp: [string, string, string, string]): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  const im = ctx.getImageData(0, 0, c.width, c.height);
  const d = im.data;
  const mapped = ramp.map(hexToRgb);

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! < 128) continue;
    const r = d[i]! / 255;
    const g = d[i + 1]! / 255;
    const b = d[i + 2]! / 255;
    if (g < 0.06 && Math.abs(r - b) < 0.06 && r > 0.15) {
      const tier = r < 0.38 ? 0 : r < 0.63 ? 1 : r < 0.86 ? 2 : 3;
      const [nr, ng, nb] = mapped[tier]!;
      d[i] = nr;
      d[i + 1] = ng;
      d[i + 2] = nb;
    }
  }
  ctx.putImageData(im, 0, 0);
  return c;
}

function computeMobPatrolState(
  t: number,
  cx: number,
  cy: number,
  is4Dir: boolean,
  dirPreview: "auto" | DirectionName,
  showHeroScaleRef: boolean,
  directions: DirectionName[] | null
): { activeDir: DirectionName; rowIdx: number; mx: number; my: number } {
  let activeDir: DirectionName = "down";
  let rowIdx = 0;
  let mx = showHeroScaleRef ? cx + 38 : cx;
  let my = cy + 8;

  if (is4Dir && directions) {
    const dirOrder: DirectionName[] = ["down", "right", "up", "left"];
    if (dirPreview === "auto") {
      const seg = (t * 0.72) % 4;
      const segIdx = Math.floor(seg);
      const frac = seg - segIdx;
      const span = 26;
      activeDir = dirOrder[segIdx]!;
      if (activeDir === "down") {
        mx += -span / 2;
        my += -span / 2 + frac * span;
      } else if (activeDir === "right") {
        mx += -span / 2 + frac * span;
        my += span / 2;
      } else if (activeDir === "up") {
        mx += span / 2;
        my += span / 2 - frac * span;
      } else {
        mx += span / 2 - frac * span;
        my += -span / 2;
      }
    } else {
      activeDir = dirPreview;
    }
    rowIdx = Math.max(0, directions.indexOf(activeDir));
  }

  return { activeDir, rowIdx, mx, my };
}

/**
 * Interactive In-World Varendal Preview Canvas:
 * - Sunny Varendal Glade vs Dark Shadowglow Cavern (with flickering torch + Pass 3 Emissive glow!)
 * - Context-aware showcase: Backpack + Floating Drop (items), Hero Paperdoll + 10 GPU Dyes (armor),
 *   4-Direction Patrol + 1:1 Hero Size Reference (mobs), 5x5 Seamless Floor (tiles), Walk-Behind Demo (structures)!
 */
export const LiveWorldPreview: React.FC<LiveWorldPreviewProps> = ({
  archetypeId,
  forgedDataUrl,
  framesDataUrls,
  sheetCols,
  sheetRows,
  directions,
  dyeMaskDataUrl,
  emissiveDataUrl,
  structureBaseDataUrl,
  structureOverheadDataUrl,
  dyes,
  activeDyeId,
  onSelectDye,
  frameWidth,
  frameHeight,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [darkCave, setDarkCave] = useState(
    archetypeId === "spell_vfx" || archetypeId === "paperdoll_equipment"
  );
  const [showDyeApplied, setShowDyeApplied] = useState(Boolean(dyeMaskDataUrl));
  const [dirPreview, setDirPreview] = useState<"auto" | DirectionName>("auto");
  const [showHeroScaleRef, setShowHeroScaleRef] = useState(archetypeId === "mob_character");
  const [walkStyle, setWalkStyle] = useState<MonsterWalkStyle>(
    frameWidth <= 20 ? "tip_tap" : "step"
  );

  const is4Dir = Boolean(directions && directions.length === 4 && sheetRows === 4);

  useEffect(() => {
    setShowDyeApplied(Boolean(dyeMaskDataUrl));
  }, [dyeMaskDataUrl]);

  useEffect(() => {
    if (archetypeId === "mob_character") {
      setShowHeroScaleRef(true);
      setWalkStyle(frameWidth <= 20 ? "tip_tap" : "step");
    }
  }, [archetypeId, frameWidth]);

  useEffect(() => {
    let raf = 0;
    let alive = true;

    const activeDye = dyes.find((d) => d.id === activeDyeId) ?? dyes[0];

    Promise.all([
      loadImg(forgedDataUrl),
      Promise.all(framesDataUrls.map(loadImg)),
      loadImg(dyeMaskDataUrl),
      loadImg(emissiveDataUrl),
      loadImg(structureBaseDataUrl),
      loadImg(structureOverheadDataUrl),
    ]).then(([mainImg, frameImgs, dyeImg, emImg, baseImg, overheadImg]) => {
      if (!alive || !canvasRef.current || !mainImg) return;

      const dyedSheet =
        showDyeApplied && dyeImg && activeDye
          ? applyDyeToCanvas(dyeImg, activeDye.ramp)
          : null;

      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d")!;
      const W = 420;
      const H = 260;
      canvas.width = W;
      canvas.height = H;

      const start = performance.now();

      const draw = (now: number) => {
        if (!alive) return;
        const t = (now - start) / 1000;
        ctx.imageSmoothingEnabled = false;

        // 1. Background terrain (Varendal Glade cobble/grass OR Shadowglow Cavern slate)
        if (archetypeId === "ground_tile") {
          const tileZoom = frameWidth <= 16 ? 3 : 2;
          const drawW = frameWidth * tileZoom;
          const drawH = frameHeight * tileZoom;
          for (let y = 0; y < H; y += drawH) {
            for (let x = 0; x < W; x += drawW) {
              ctx.drawImage(mainImg, x, y, drawW, drawH);
            }
          }
        } else {
          const ts = 48;
          for (let ty = 0; ty < Math.ceil(H / ts); ty++) {
            for (let tx = 0; tx < Math.ceil(W / ts); tx++) {
              const isRoad = tx >= 3 && tx <= 5;
              if (darkCave) {
                ctx.fillStyle = isRoad ? "#3d445c" : (tx + ty) % 2 === 0 ? "#282c3d" : "#242838";
              } else {
                ctx.fillStyle = isRoad ? "#9c9c94" : (tx + ty) % 2 === 0 ? "#5a8740" : "#517b39";
              }
              ctx.fillRect(tx * ts, ty * ts, ts, ts);
              ctx.fillStyle = darkCave ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.06)";
              ctx.fillRect(tx * ts + 8, ty * ts + 10, 6, 3);
              ctx.fillRect(tx * ts + 28, ty * ts + 32, 9, 3);
            }
          }
        }

        const cx = W / 2;
        const cy = H / 2 + 12;

        // 2. Context-specific rendering
        if (archetypeId === "item_icon") {
          const slotX = cx - 108;
          const slotY = cy - 42;
          ctx.fillStyle = "#3a3125";
          ctx.fillRect(slotX, slotY, 76, 76);
          ctx.strokeStyle = "#17130f";
          ctx.lineWidth = 4;
          ctx.strokeRect(slotX, slotY, 76, 76);
          ctx.strokeStyle = "#9c8c67";
          ctx.lineWidth = 2;
          ctx.strokeRect(slotX + 3, slotY + 3, 70, 70);

          const src = dyedSheet ?? mainImg;
          ctx.drawImage(src, slotX + 8, slotY + 8, 60, 60);
          ctx.fillStyle = "#ffe44d";
          ctx.font = "bold 14px monospace";
          ctx.fillText("48", slotX + 7, slotY + 19);

          const bob = Math.sin(t * 4.5) * 4;
          drawPixelShadowZoomed(ctx, cx + 68, cy + 22, 12, 6, 3, 1);
          ctx.drawImage(src, cx + 44, cy - 26 + bob, 48, 48);
        } else if (archetypeId === "paperdoll_equipment") {
          const zoom = 4;
          const frameCount = Math.max(1, framesDataUrls.length);
          const dirIdx = Math.floor(t / 1.4) % frameCount;
          const walkBob = Math.floor(t * 6) % 2 === 1 ? -zoom : 0;

          const hx = cx - 16 * zoom;
          const hy = cy - 16 * zoom + walkBob;
          ctx.fillStyle = "rgba(0,0,0,0.34)";
          ctx.fillRect(cx - 22, cy + 44, 44, 12);
          ctx.fillStyle = "#593822";
          ctx.fillRect(cx - 18, cy + 32, 14, 14);
          ctx.fillRect(cx + 4, cy + 32, 14, 14);
          ctx.fillStyle = "#3b4254";
          ctx.fillRect(cx - 18, cy + 4 + walkBob, 36, 28);
          ctx.fillStyle = "#f2c19c";
          ctx.fillRect(cx - 18, cy - 28 + walkBob, 36, 30);

          if (dyedSheet) {
            const fw = dyedSheet.width / frameCount;
            ctx.drawImage(
              dyedSheet,
              dirIdx * fw,
              0,
              fw,
              dyedSheet.height,
              hx,
              hy,
              frameWidth * zoom,
              frameHeight * zoom
            );
          } else {
            const fImg = frameImgs[dirIdx] ?? mainImg;
            ctx.drawImage(fImg, hx, hy, frameWidth * zoom, frameHeight * zoom);
          }
        } else if (archetypeId === "mob_character" || archetypeId === "spell_vfx") {
          const zoom =
            archetypeId === "mob_character" && showHeroScaleRef
              ? 3
              : frameWidth >= 64
              ? 2.5
              : frameWidth >= 48
              ? 3
              : frameWidth <= 20
              ? 5
              : 4;
          const validFrames = frameImgs.filter(Boolean) as HTMLImageElement[];
          const fps = archetypeId === "spell_vfx" ? 7 : 4.5;

          // Optional 1:1 CoA Hero silhouette (exact 22px tall chibi knight inside 32x32) standing beside mob!
          if (archetypeId === "mob_character" && showHeroScaleRef) {
            const hx = cx - 64;
            const hy = cy + 6;
            drawPixelShadowZoomed(ctx, hx, hy + 11 * zoom, 14, 6, zoom, 1);
            ctx.fillStyle = "#141118";
            ctx.fillRect(hx - 7 * zoom, hy - 11 * zoom, 14 * zoom, 22 * zoom);
            ctx.fillStyle = "#38bdf8";
            ctx.fillRect(hx - 6 * zoom, hy - 2 * zoom, 12 * zoom, 8 * zoom);
            ctx.fillStyle = "#1d6fd6";
            ctx.fillRect(hx - 6 * zoom, hy - 10 * zoom, 12 * zoom, 7 * zoom);
            ctx.fillStyle = "#f2c19c";
            ctx.fillRect(hx - 4 * zoom, hy - 5 * zoom, 8 * zoom, 3 * zoom);
            ctx.fillStyle = "#593822";
            ctx.fillRect(hx - 5 * zoom, hy + 6 * zoom, 4 * zoom, 4 * zoom);
            ctx.fillRect(hx + 1 * zoom, hy + 6 * zoom, 4 * zoom, 4 * zoom);
            ctx.fillStyle = "#ffe44d";
            ctx.font = "bold 11px monospace";
            ctx.textAlign = "center";
            ctx.fillText("Hero (32px)", hx, hy - 14 * zoom);
            ctx.textAlign = "left";
          }

          const patrol = computeMobPatrolState(
            t,
            cx,
            cy,
            is4Dir && archetypeId === "mob_character",
            dirPreview,
            archetypeId === "mob_character" && showHeroScaleRef,
            directions
          );

          const colsInRow = Math.max(1, sheetCols);
          const stepHz =
            archetypeId === "spell_vfx"
              ? 7
              : walkStyle === "tip_tap"
              ? 10.2
              : walkStyle === "hop"
              ? 4.8
              : walkStyle === "hover"
              ? 7.2
              : walkStyle === "heavy"
              ? 3.8
              : 6.4;
          const phase = t * stepHz;
          const stepWave = Math.abs(Math.sin(phase * Math.PI));
          const colIdx = Math.floor(phase) % colsInRow;
          const flatIdx = patrol.rowIdx * colsInRow + colIdx;
          const fImg = validFrames[flatIdx] ?? validFrames[0] ?? mainImg;
          const dw = frameWidth * zoom;
          const dh = frameHeight * zoom;

          let hopPx = 0;
          let rot = 0;
          let syScale = 1;
          let sxScale = 1;
          if (archetypeId === "mob_character") {
            if (walkStyle === "tip_tap") {
              hopPx = -Math.pow(stepWave, 0.72) * 1.4 * zoom;
              rot = (colIdx === 0 ? 1 : -1) * stepWave * 0.04;
            } else if (walkStyle === "hop") {
              hopPx = -stepWave * 3.3 * zoom;
              syScale = 0.91 + stepWave * 0.17;
              sxScale = 1 / syScale;
            } else if (walkStyle === "hover") {
              hopPx = (-3.0 + Math.sin(t * 5.2) * 2.0) * zoom;
            } else if (walkStyle === "heavy") {
              hopPx = -stepWave * 1.1 * zoom;
            } else if (walkStyle === "step") {
              hopPx = -stepWave * 1.4 * zoom;
            }
          }

          if (archetypeId === "mob_character") {
            const hopNorm = Math.min(1, Math.abs(hopPx) / (3.5 * zoom));
            const sPixW = frameWidth <= 20 ? 12 : frameWidth >= 48 ? 28 : 20;
            const sPixH = frameWidth <= 20 ? 6 : frameWidth >= 48 ? 12 : 8;
            drawPixelShadowZoomed(
              ctx,
              patrol.mx,
              patrol.my + dh * 0.4,
              sPixW,
              sPixH,
              Math.round(zoom),
              1 - hopNorm * 0.24
            );
          }

          ctx.save();
          ctx.translate(Math.round(patrol.mx), Math.round(patrol.my + hopPx));
          if (rot !== 0) ctx.rotate(rot);
          ctx.scale(sxScale, syScale);
          ctx.drawImage(fImg, Math.round(-dw / 2), Math.round(-dh / 2), dw, dh);
          ctx.restore();

          if (is4Dir && archetypeId === "mob_character") {
            ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
            ctx.fillRect(10, 10, 186, 22);
            ctx.fillStyle = "#fde68a";
            ctx.font = "bold 11px monospace";
            ctx.fillText(`Facing: ${patrol.activeDir.toUpperCase()} · ${walkStyle}`, 18, 25);
          }
        } else if (archetypeId === "large_structure") {
          const zoom = frameWidth >= 80 ? 2.4 : 2.8;
          const dw = frameWidth * zoom;
          const dh = frameHeight * zoom;
          const sx = cx - dw / 2;
          const sy = cy - dh / 2;

          ctx.drawImage(baseImg ?? mainImg, sx, sy, dw, dh);

          const heroX = cx + Math.sin(t * 1.4) * (dw * 0.42);
          const heroY = sy + dh * 0.36;
          ctx.fillStyle = "#141118";
          ctx.fillRect(heroX - 10, heroY - 18, 20, 26);
          ctx.fillStyle = "#38bdf8";
          ctx.fillRect(heroX - 8, heroY - 16, 16, 22);
          ctx.fillStyle = "#ffe44d";
          ctx.fillRect(heroX - 5, heroY - 22, 10, 4);

          if (overheadImg) {
            ctx.drawImage(overheadImg, sx, sy, dw, dh);
          }
        }

        // 3. Pass 2 Dark Cave Lighting + Flickering Torch + Pass 3 Emissive Overlay!
        if (darkCave) {
          ctx.save();
          ctx.globalCompositeOperation = "multiply";
          const flicker = 1 + Math.sin(t * 7.2) * 0.06;
          const grad = ctx.createRadialGradient(
            cx - 42,
            cy - 10,
            10,
            cx,
            cy,
            195 * flicker
          );
          grad.addColorStop(0, "rgba(255, 205, 140, 0.95)");
          grad.addColorStop(0.55, "rgba(65, 72, 118, 0.92)");
          grad.addColorStop(1, "rgba(14, 21, 48, 0.98)");
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, W, H);
          ctx.restore();

          if (emImg) {
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            ctx.globalAlpha = 0.85 + Math.sin(t * 5) * 0.15;
            if (archetypeId === "item_icon") {
              const bob = Math.sin(t * 4.5) * 4;
              ctx.drawImage(emImg, cx + 44, cy - 26 + bob, 48, 48);
            } else if (archetypeId === "large_structure") {
              const zoom = frameWidth >= 80 ? 2.4 : 2.8;
              const dw = frameWidth * zoom;
              const dh = frameHeight * zoom;
              ctx.drawImage(emImg, cx - dw / 2, cy - dh / 2, dw, dh);
            } else if (archetypeId === "mob_character" && is4Dir) {
              const zoom = showHeroScaleRef
                ? 3
                : frameWidth >= 64
                ? 2.5
                : frameWidth >= 48
                ? 3
                : frameWidth <= 20
                ? 5
                : 4;
              const patrol = computeMobPatrolState(
                t,
                cx,
                cy,
                true,
                dirPreview,
                showHeroScaleRef,
                directions
              );
              const colsInRow = Math.max(1, sheetCols);
              const colIdx = Math.floor(t * 4.5) % colsInRow;
              const fw = emImg.width / colsInRow;
              const fh = emImg.height / Math.max(1, sheetRows);
              const dw = frameWidth * zoom;
              const dh = frameHeight * zoom;
              ctx.drawImage(
                emImg,
                colIdx * fw,
                patrol.rowIdx * fh,
                fw,
                fh,
                Math.round(patrol.mx - dw / 2),
                Math.round(patrol.my - dh / 2),
                dw,
                dh
              );
            } else {
              const zoom = frameWidth >= 64 ? 2.5 : frameWidth >= 48 ? 3 : 4;
              const cols = Math.max(1, framesDataUrls.length);
              const fIdx =
                archetypeId === "paperdoll_equipment"
                  ? Math.floor(t / 1.4) % cols
                  : Math.floor(t * (archetypeId === "spell_vfx" ? 7 : 4.2)) % cols;
              const fw = emImg.width / cols;
              const dw = frameWidth * zoom;
              const dh = frameHeight * zoom;
              ctx.drawImage(
                emImg,
                fIdx * fw,
                0,
                fw,
                emImg.height,
                cx - dw / 2,
                cy - dh / 2,
                dw,
                dh
              );
            }
            ctx.restore();
          }
        }

        raf = requestAnimationFrame(draw);
      };

      raf = requestAnimationFrame(draw);
    });

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [
    archetypeId,
    forgedDataUrl,
    framesDataUrls,
    dyeMaskDataUrl,
    emissiveDataUrl,
    structureBaseDataUrl,
    structureOverheadDataUrl,
    dyes,
    activeDyeId,
    showDyeApplied,
    darkCave,
    frameWidth,
    frameHeight,
    sheetCols,
    sheetRows,
    directions,
    is4Dir,
    dirPreview,
    showHeroScaleRef,
    walkStyle,
  ]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDarkCave(false)}
            className={`px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer ${
              !darkCave
                ? "bg-amber-500/20 border-amber-400 text-amber-200"
                : "bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200"
            }`}
          >
            ☀️ Varendal Glade (Day)
          </button>
          <button
            type="button"
            onClick={() => setDarkCave(true)}
            className={`px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer ${
              darkCave
                ? "bg-indigo-500/25 border-cyan-400 text-cyan-200"
                : "bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200"
            }`}
          >
            🌑 Shadowglow Cavern (Emissive)
          </button>
        </div>

        <div className="flex items-center gap-3">
          {dyeMaskDataUrl && (
            <label className="flex items-center gap-1.5 text-xs text-fuchsia-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showDyeApplied}
                onChange={(e) => setShowDyeApplied(e.target.checked)}
                className="accent-fuchsia-500"
              />
              Preview GPU Dye Mask
            </label>
          )}
          {archetypeId === "mob_character" && (
            <label className="flex items-center gap-1.5 text-xs text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={showHeroScaleRef}
                onChange={(e) => setShowHeroScaleRef(e.target.checked)}
                className="accent-amber-400"
              />
              👤 Hero Size Ref (3×)
            </label>
          )}
        </div>
      </div>

      {is4Dir && archetypeId === "mob_character" && (
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-lg px-2 py-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
            4-Dir Preview:
          </span>
          {(
            [
              { id: "auto", label: "🔄 Auto-Walk (4-Dir)" },
              { id: "down", label: "↓ Down" },
              { id: "up", label: "↑ Up" },
              { id: "left", label: "← Left" },
              { id: "right", label: "→ Right" },
            ] as const
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setDirPreview(btn.id)}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                dirPreview === btn.id
                  ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                  : "bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200"
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      )}

      {archetypeId === "mob_character" && (
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-lg px-2 py-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">
            Walk Feel:
          </span>
          {(
            [
              { id: "tip_tap", label: "🐤 Tip-Tap" },
              { id: "hop", label: "🟢 Slime Hop" },
              { id: "step", label: "🐾 Step" },
              { id: "hover", label: "🦇 Hover" },
              { id: "heavy", label: "🪨 Heavy" },
            ] as const
          ).map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setWalkStyle(w.id)}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                walkStyle === w.id
                  ? "bg-amber-500/20 border-amber-400 text-amber-200"
                  : "bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200"
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>
      )}

      <div className="rounded-lg overflow-hidden border border-slate-700 bg-[#0b0e18] flex justify-center">
        <canvas ref={canvasRef} className="pixel-canvas w-full max-w-[460px] h-auto" />
      </div>

      {/* Live 10 GPU Dye Swatches whenever dye mask is active! */}
      {dyeMaskDataUrl && showDyeApplied && (
        <div className="bg-slate-900/90 border border-slate-700/80 rounded-lg p-2.5">
          <div className="text-[11px] font-semibold text-slate-300 mb-2">
            🎨 Test Live GPU Armor Dyes ({dyes.find((d) => d.id === activeDyeId)?.name})
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {dyes.map((dye) => (
              <button
                key={dye.id}
                type="button"
                onClick={() => onSelectDye(dye.id)}
                className={`p-1 rounded border text-left cursor-pointer ${
                  activeDyeId === dye.id
                    ? "border-amber-400 bg-slate-800"
                    : "border-slate-700 bg-slate-950/70 hover:bg-slate-800/70"
                }`}
              >
                <div className="flex h-3 rounded-sm overflow-hidden mb-1">
                  {dye.ramp.map((c, idx) => (
                    <span key={idx} style={{ backgroundColor: c }} className="flex-1" />
                  ))}
                </div>
                <div className="text-[10px] text-slate-300 truncate">{dye.name.split(" ")[0]}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
