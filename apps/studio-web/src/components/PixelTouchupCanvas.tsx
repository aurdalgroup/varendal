import React, { useEffect, useRef, useState } from "react";

interface PixelTouchupCanvasProps {
  dataUrl: string;
  paletteColors: string[];
  onCommitEdit: (nextDataUrl: string) => void;
}

/**
 * Lightweight palette-locked pixel pen / eraser / eyedropper right inside Studio
 * so Lucas can clean stray AI pixels in 2 clicks without leaving the browser.
 */
export const PixelTouchupCanvas: React.FC<PixelTouchupCanvasProps> = ({
  dataUrl,
  paletteColors,
  onCommitEdit,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<"pen" | "eraser" | "picker">("pen");
  const [activeColor, setActiveColor] = useState(paletteColors[0] ?? "#141118");
  const [dims, setDims] = useState({ w: 32, h: 32 });
  const drawingRef = useRef(false);

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const c = canvasRef.current;
      if (!c) return;
      c.width = img.width;
      c.height = img.height;
      setDims({ w: img.width, h: img.height });
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0);
    };
    img.src = dataUrl;
  }, [dataUrl]);

  const paintAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * c.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * c.height);
    if (x < 0 || y < 0 || x >= c.width || y >= c.height) return;

    const ctx = c.getContext("2d")!;
    if (tool === "picker") {
      const px = ctx.getImageData(x, y, 1, 1).data;
      if ((px[3] ?? 0) > 128) {
        const hex = `#${[px[0], px[1], px[2]]
          .map((v) => (v ?? 0).toString(16).padStart(2, "0"))
          .join("")}`;
        setActiveColor(hex);
        setTool("pen");
      }
      return;
    }

    if (tool === "eraser") {
      ctx.clearRect(x, y, 1, 1);
    } else {
      ctx.fillStyle = activeColor;
      ctx.fillRect(x, y, 1, 1);
    }
  };

  const finishStroke = () => {
    if (!drawingRef.current || !canvasRef.current) return;
    drawingRef.current = false;
    onCommitEdit(canvasRef.current.toDataURL("image/png"));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {[
            { id: "pen" as const, label: "✏️ Pixel Pen" },
            { id: "eraser" as const, label: "🧹 Eraser" },
            { id: "picker" as const, label: "💧 Eyedropper" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTool(t.id)}
              className={`px-2.5 py-1 rounded text-xs font-semibold border cursor-pointer ${
                tool === t.id
                  ? "bg-sky-500/25 border-sky-400 text-sky-200"
                  : "bg-slate-800 border-slate-700 text-slate-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span>Active:</span>
          <span
            style={{ backgroundColor: activeColor }}
            className="w-4 h-4 rounded border border-white/40 inline-block"
          />
          <span className="font-mono text-slate-200">{activeColor}</span>
          <span>({dims.w}×{dims.h})</span>
        </div>
      </div>

      <div className="checker-bg rounded-lg border border-slate-700 p-4 flex items-center justify-center overflow-auto">
        <canvas
          ref={canvasRef}
          onPointerDown={(e) => {
            drawingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            paintAt(e);
          }}
          onPointerMove={(e) => {
            if (drawingRef.current) paintAt(e);
          }}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          style={{
            width: `${Math.min(384, dims.w * (dims.w > 64 ? 3 : dims.w > 32 ? 5 : 8))}px`,
            height: `${Math.min(384, dims.h * (dims.w > 64 ? 3 : dims.w > 32 ? 5 : 8))}px`,
          }}
          className="pixel-canvas border border-white/25 cursor-crosshair touch-none"
        />
      </div>

      {/* Varendal Locked 56-Color Master Palette Swatches */}
      <div className="bg-slate-900/80 border border-slate-700/80 rounded-lg p-2">
        <div className="text-[11px] font-semibold text-slate-400 mb-1.5">
          Varendal Master 56 Palette (click to pick color)
        </div>
        <div className="grid grid-cols-14 gap-1">
          {paletteColors.map((hex) => (
            <button
              key={hex}
              type="button"
              onClick={() => {
                setActiveColor(hex);
                setTool("pen");
              }}
              title={hex}
              style={{ backgroundColor: hex }}
              className={`w-5 h-5 rounded-sm border cursor-pointer ${
                activeColor.toLowerCase() === hex.toLowerCase()
                  ? "border-white scale-110 ring-1 ring-amber-400"
                  : "border-black/60"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
