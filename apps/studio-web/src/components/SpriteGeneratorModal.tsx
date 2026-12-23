import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DyePalette } from "@varendal/content-schema";
import type { SpriteArchetypeId } from "@varendal/asset-forge";
import { getArchetypeSpec, getLayoutSpec, type MotionStyle } from "../archetypes.js";
import { NANO_BANANA_MODELS, normalizeToPngDataUrl, type ForgedOutput } from "../types.js";
import { PixelTouchupCanvas } from "./PixelTouchupCanvas.js";

interface SpriteGeneratorModalProps {
  open: boolean;
  onClose: () => void;
  apiBase: string;
  archetypeId: SpriteArchetypeId;
  entityName: string;
  initialSlug: string;
  initialPrompt: string;
  initialSize: number;
  initialHeight?: number;
  initialLayoutId?: string;
  overheadSplitRow?: number;
  motionStyle?: MotionStyle;
  paletteColors: string[];
  dyes: DyePalette[];
  apiKey: string;
  model: string;
  onChangeModel?: (nextModel: string) => void;
  onApplied: (result: {
    slug: string;
    spriteUrl: string | null;
    previewDataUrl: string;
    frameWidth: number;
    frameHeight: number;
    sheetCols: number;
    sheetRows: number;
  }) => void;
}

export const SpriteGeneratorModal: React.FC<SpriteGeneratorModalProps> = ({
  open,
  onClose,
  apiBase,
  archetypeId,
  entityName,
  initialSlug,
  initialPrompt,
  initialSize,
  initialHeight,
  initialLayoutId,
  overheadSplitRow,
  motionStyle,
  paletteColors,
  apiKey,
  model,
  onChangeModel,
  onApplied,
}) => {
  const spec = useMemo(() => getArchetypeSpec(archetypeId), [archetypeId]);
  const [sizeIdx, setSizeIdx] = useState(0);
  const [layoutId, setLayoutId] = useState(initialLayoutId || spec.defaultLayoutId);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [chromaHex, setChromaHex] = useState<string>(spec.fullBleedTile ? "none" : "#00ff00");
  const [chromaTolerance, setChromaTolerance] = useState(0.18);
  const [enableOutline, setEnableOutline] = useState(spec.defaultOutline);
  const [verticalAlign, setVerticalAlign] = useState<"bottom" | "center">(
    motionStyle === "hover" ? "center" : "bottom"
  );
  const [footBaselinePadding, setFootBaselinePadding] = useState(
    archetypeId === "mob_character" && initialSize <= 16 ? 2 : spec.defaultFootPadding
  );
  const [generateDyeMask, setGenerateDyeMask] = useState(archetypeId === "paperdoll_equipment");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showTouchup, setShowTouchup] = useState(false);

  const [rawDataUrl, setRawDataUrl] = useState<string | null>(null);
  const [forged, setForged] = useState<ForgedOutput | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const targetH = initialHeight ?? initialSize;
    let matchSize = spec.sizeOptions.findIndex(
      (s) => s.width === initialSize && s.height === targetH
    );
    if (matchSize < 0) {
      matchSize = spec.sizeOptions.findIndex((s) => s.width === initialSize);
    }
    setSizeIdx(matchSize >= 0 ? matchSize : spec.defaultSizeIdx);
    const nextLayout = initialLayoutId || spec.defaultLayoutId;
    setLayoutId(nextLayout);
    setPrompt(initialPrompt);
    setChromaHex(spec.fullBleedTile ? "none" : "#00ff00");
    setEnableOutline(spec.defaultOutline);
    setVerticalAlign(
      motionStyle === "hover" || nextLayout === "4dir_fly_mirror" ? "center" : "bottom"
    );
    setFootBaselinePadding(
      archetypeId === "mob_character" && initialSize <= 16 ? 2 : spec.defaultFootPadding
    );
    setRawDataUrl(null);
    setForged(null);
    setError(null);
    setShowTouchup(false);
  }, [open, spec, initialPrompt, initialSize, initialHeight, initialLayoutId, motionStyle, archetypeId]);

  const selectedSize = spec.sizeOptions[sizeIdx] ?? spec.sizeOptions[0]!;
  const selectedLayout = useMemo(() => getLayoutSpec(spec, layoutId), [spec, layoutId]);
  const effectiveMotionStyle: MotionStyle =
    selectedLayout.motionStyle ?? motionStyle ?? "walk";

  const runForge = useCallback(
    async (rawUrl: string) => {
      try {
        setError(null);
        const pngDataUrl = await normalizeToPngDataUrl(rawUrl);
        const res = await fetch(`${apiBase}/api/forge`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rawPngDataUrl: pngDataUrl,
            targetWidth: selectedSize.width,
            targetHeight: selectedSize.height,
            sheetCols: selectedLayout.cols,
            sheetRows: selectedLayout.inputRows,
            directionalMode: selectedLayout.directionalMode,
            enableOutline,
            fullBleedTile: spec.fullBleedTile,
            chromaHex: spec.fullBleedTile ? "none" : chromaHex,
            chromaTolerance,
            footBaselinePadding,
            verticalAlign,
            generateDyeMask: spec.supportsDyeMask && generateDyeMask,
            extractEmissive: false,
            sliceTileSize: archetypeId === "large_structure" ? 16 : undefined,
            overheadSplitRow: archetypeId === "large_structure" ? overheadSplitRow : undefined,
            slug: initialSlug,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to process sprite");
        setForged(data as ForgedOutput);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [
      apiBase,
      selectedSize.width,
      selectedSize.height,
      selectedLayout,
      enableOutline,
      spec.fullBleedTile,
      spec.supportsDyeMask,
      chromaHex,
      chromaTolerance,
      footBaselinePadding,
      verticalAlign,
      generateDyeMask,
      archetypeId,
      overheadSplitRow,
      initialSlug,
    ]
  );

  useEffect(() => {
    if (!open || !rawDataUrl) return;
    const id = window.setTimeout(() => void runForge(rawDataUrl), 120);
    return () => window.clearTimeout(id);
  }, [open, rawDataUrl, runForge]);

  // Allow Cmd+V paste directly into modal
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === "string") {
              setChromaHex("auto");
              setRawDataUrl(reader.result);
            }
          };
          reader.readAsDataURL(blob);
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [open]);

  if (!open) return null;

  const handleGenerate = async (demo: boolean) => {
    setBusy(demo ? "Synthesizing preview..." : "Generating with Nano Banana...");
    setError(null);
    try {
      const endpoint = demo ? "/api/generate-demo" : "/api/generate-nano-banana";
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey,
          model,
          archetypeId,
          prompt,
          width: selectedSize.width,
          height: selectedSize.height,
          sheetCols: selectedLayout.cols,
          sheetRows: selectedLayout.inputRows,
          directionalMode: selectedLayout.directionalMode,
          motionStyle: effectiveMotionStyle,
          chromaHex: chromaHex === "auto" || chromaHex === "none" ? "#00ff00" : chromaHex,
          useStyleAnchor: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Generation failed");
      // Auto-detect supports both lime-green chroma sheets AND Nano Banana 3 native RGBA transparency!
      setChromaHex(spec.fullBleedTile ? "none" : "auto");
      setRawDataUrl(data.rawPngDataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleApply = async () => {
    if (!forged) return;
    setBusy("Saving sprite to project & Supabase Storage...");
    setError(null);
    try {
      const res = await fetch(`${apiBase}/api/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          archetypeId,
          slug: initialSlug,
          prompt,
          targetWidth: selectedSize.width,
          targetHeight: selectedSize.height,
          sheetCols: forged.sheetCols,
          sheetRows: forged.sheetRows,
          directions: forged.directions,
          forgedPngDataUrl: forged.forgedPngDataUrl,
          dyeMaskPngDataUrl: forged.dyeMaskPngDataUrl,
          structureBaseDataUrl: forged.structureBaseDataUrl,
          structureOverheadDataUrl: forged.structureOverheadDataUrl,
          overheadSplitRow: archetypeId === "large_structure" ? overheadSplitRow : undefined,
          atlasJson: forged.atlasJson,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save sprite");
      onApplied({
        slug: initialSlug,
        spriteUrl: data.storageUrl ?? null,
        previewDataUrl: forged.forgedPngDataUrl,
        frameWidth: selectedSize.width,
        frameHeight: selectedSize.height,
        sheetCols: forged.sheetCols,
        sheetRows: forged.sheetRows,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white border border-[#E6E3DC] rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#ECEAE4] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#18181B]">
              Sprite — {entityName}
            </h3>
            <p className="text-xs text-[#71717A] mt-0.5">
              Generate with AI, or paste / upload a sprite sheet to snap onto Varendal's palette.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-[#71717A] hover:text-[#18181B] px-2 py-1 rounded-md hover:bg-[#F3F1EC] cursor-pointer"
          >
            Close
          </button>
        </div>

        <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Left: Prompt & Generation */}
          <div className="md:col-span-6 flex flex-col gap-3.5">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[#52525B]">Description</span>
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe silhouette, colors, and details..."
                className="px-3 py-2 rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] text-xs text-[#18181B] focus:outline-none focus:border-[#9A6B2F] resize-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[#52525B]">Pixel Size</span>
                <select
                  value={sizeIdx}
                  onChange={(e) => setSizeIdx(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs text-[#18181B]"
                >
                  {spec.sizeOptions.map((opt, idx) => (
                    <option key={opt.label} value={idx}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[#52525B]">Sheet Layout</span>
                <select
                  value={selectedLayout.id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setLayoutId(nextId);
                    const nextSpec = getLayoutSpec(spec, nextId);
                    if (nextSpec.verticalAlign) setVerticalAlign(nextSpec.verticalAlign);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs text-[#18181B]"
                >
                  {spec.sheetLayouts.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {onChangeModel && (
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[#52525B]">AI Model</span>
                <select
                  value={model}
                  onChange={(e) => onChangeModel(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs text-[#18181B]"
                >
                  {NANO_BANANA_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => handleGenerate(false)}
                className="flex-1 py-2 px-3 rounded-lg bg-[#18181B] hover:bg-[#27272A] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
              >
                {forged ? "Regenerate (AI)" : "Generate with AI"}
              </button>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => handleGenerate(true)}
                className="py-2 px-3 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] disabled:opacity-50 text-xs font-medium text-[#3F3F46] cursor-pointer"
              >
                Quick Mock
              </button>
            </div>

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full py-2 px-3 rounded-lg border border-dashed border-[#CFCBC0] hover:border-[#9A6B2F] text-xs text-[#71717A] hover:text-[#18181B] bg-[#FAF9F6] cursor-pointer"
            >
              Upload PNG / JPG, or press Cmd+V to paste
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === "string") {
                    setChromaHex("auto");
                    setRawDataUrl(reader.result);
                  }
                };
                reader.readAsDataURL(f);
              }}
            />

            {/* Optional Quiet Fine-Tuning */}
            <div className="border-t border-[#ECEAE4] pt-2.5">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="text-xs font-medium text-[#71717A] hover:text-[#18181B] cursor-pointer"
              >
                {showAdvanced ? "Hide processing options" : "Processing options"}
              </button>

              {showAdvanced && (
                <div className="mt-2.5 flex flex-col gap-2.5 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#71717A]">Background Removal</span>
                      <select
                        value={chromaHex}
                        onChange={(e) => setChromaHex(e.target.value)}
                        className="px-2 py-1 rounded border border-[#DCD9D0] bg-white text-xs"
                      >
                        <option value="#00ff00">Lime Green (#00FF00)</option>
                        <option value="auto">Auto-detect edges</option>
                        <option value="#ff00ff">Magenta (#FF00FF)</option>
                        <option value="none">Keep transparent</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#71717A]">
                        Tolerance ({chromaTolerance.toFixed(2)})
                      </span>
                      <input
                        type="range"
                        min={0.05}
                        max={0.28}
                        step={0.01}
                        value={chromaTolerance}
                        onChange={(e) => setChromaTolerance(Number(e.target.value))}
                        className="accent-[#9A6B2F] mt-1.5"
                      />
                    </label>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-[#3F3F46] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={enableOutline}
                        onChange={(e) => setEnableOutline(e.target.checked)}
                        className="accent-[#18181B]"
                      />
                      1px dark outline (#141118)
                    </label>
                    <label className="flex items-center gap-1.5 text-[#52525B]">
                      <span>Align</span>
                      <select
                        value={verticalAlign}
                        onChange={(e) => setVerticalAlign(e.target.value as "bottom" | "center")}
                        className="px-1.5 py-0.5 rounded border border-[#DCD9D0] bg-white text-xs"
                      >
                        <option value="bottom">Feet (Ground)</option>
                        <option value="center">Center (Flying)</option>
                      </select>
                    </label>
                    {verticalAlign === "bottom" && (
                      <label className="flex items-center gap-1.5 text-[#52525B]">
                        <span>Foot pad</span>
                        <input
                          type="number"
                          min={0}
                          max={6}
                          value={footBaselinePadding}
                          onChange={(e) => setFootBaselinePadding(Number(e.target.value))}
                          className="w-12 px-1.5 py-0.5 rounded border border-[#DCD9D0] text-center num"
                        />
                      </label>
                    )}
                  </div>
                  {spec.supportsDyeMask && (
                    <label className="flex items-center gap-2 text-[#3F3F46] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={generateDyeMask}
                        onChange={(e) => setGenerateDyeMask(e.target.checked)}
                        className="accent-[#18181B]"
                      />
                      Generate GPU dye mask
                    </label>
                  )}
                </div>
              )}
            </div>

            {error && (
              <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}
          </div>

          {/* Right: Clean Preview & Optional Pixel Touch-Up */}
          <div className="md:col-span-6 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#52525B]">
                Preview{" "}
                {forged && (
                  <span className="text-[#8A8A93] font-normal num">
                    · {forged.stats.outputDimensions} · {forged.stats.uniqueColorsOut} colors
                    {forged.stats.detectedGrid ? ` · ${forged.stats.detectedGrid}` : ""}
                  </span>
                )}
              </span>
              {forged && (
                <button
                  type="button"
                  onClick={() => setShowTouchup((v) => !v)}
                  className="text-xs text-[#9A6B2F] hover:underline cursor-pointer"
                >
                  {showTouchup ? "Back to preview" : "Pixel touch-up"}
                </button>
              )}
            </div>

            {busy && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                {busy}
              </div>
            )}

            {!forged ? (
              <div className="flex-1 min-h-[240px] checker-bg rounded-xl border border-[#E6E3DC] flex items-center justify-center p-6 text-center">
                <p className="text-xs text-[#71717A] max-w-[220px] leading-relaxed">
                  Generate a sprite, paste an image with Cmd+V, or upload a PNG to preview it here.
                </p>
              </div>
            ) : showTouchup ? (
              <div className="border border-[#E6E3DC] rounded-xl p-3 bg-[#141720] text-slate-200">
                <PixelTouchupCanvas
                  dataUrl={forged.forgedPngDataUrl}
                  paletteColors={paletteColors}
                  onCommitEdit={(next) =>
                    setForged((prev) => (prev ? { ...prev, forgedPngDataUrl: next } : prev))
                  }
                />
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="checker-bg rounded-xl border border-[#E6E3DC] p-5 flex items-center justify-center min-h-[200px]">
                  <img
                    src={forged.forgedPngDataUrl}
                    alt="Forged sprite preview"
                    className="pixel-img max-h-48 max-w-full object-contain"
                    style={{ minHeight: forged.sheetRows >= 4 ? "160px" : "96px" }}
                  />
                </div>
                {forged.directions && forged.directions.length === 4 && (
                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    {forged.directions.map((dir, rIdx) => {
                      const url = forged.framesDataUrls[rIdx * forged.sheetCols];
                      return (
                        <div
                          key={dir}
                          className="rounded-lg border border-[#ECEAE4] bg-[#FAF9F6] p-1.5 flex flex-col items-center gap-1"
                        >
                          {url && <img src={url} alt={dir} className="pixel-img w-10 h-10 object-contain" />}
                          <span className="text-[10px] uppercase tracking-wider text-[#71717A]">
                            {dir}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-[#ECEAE4] bg-[#FAF9F6] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] text-xs font-medium text-[#3F3F46] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!forged || Boolean(busy)}
            onClick={handleApply}
            className="px-4 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
          >
            Apply Sprite
          </button>
        </div>
      </div>
    </div>
  );
};
