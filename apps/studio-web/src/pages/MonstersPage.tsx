import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  DyePalette,
  ItemDef,
  MonsterAggroBehavior,
  MonsterDeathSplat,
  MonsterDef,
  MonsterWalkStyle,
} from "@varendal/content-schema";
import type { DirectionName } from "@varendal/asset-forge";
import { slugify, type SpriteLibraryEntry } from "../types.js";
import { SpriteGeneratorModal } from "../components/SpriteGeneratorModal.js";

interface MonstersPageProps {
  monsters: MonsterDef[];
  items: ItemDef[];
  sprites: SpriteLibraryEntry[];
  paletteColors: string[];
  dyes: DyePalette[];
  apiBase: string;
  apiKey: string;
  model: string;
  onChangeModel: (nextModel: string) => void;
  onSaveMonster: (m: MonsterDef) => Promise<void>;
  onDeleteMonster: (id: string) => Promise<void>;
  onSpriteSaved: () => Promise<void>;
}

const BEHAVIOR_LABELS: Record<MonsterAggroBehavior, string> = {
  neutral: "Neutral (provoke)",
  aggressive: "Aggressive (radius)",
  timid: "Timid (flee on hit)",
  dummy: "Training Dummy",
};

const WALK_STYLE_LABELS: Record<MonsterWalkStyle, string> = {
  tip_tap: "Tip-Tap (Critter)",
  hop: "Slime Hop",
  step: "Standard Step",
  hover: "Hover / Fly",
  heavy: "Heavy Stride",
  none: "Stationary",
};

const DEATH_SPLAT_LABELS: Record<MonsterDeathSplat, string> = {
  blood: "Blood (Red)",
  slime: "Slime (Green)",
  ichor: "Ichor (Violet)",
  rubble: "Stone Rubble",
  none: "None",
};

/** Compact, calm 4-direction animated sprite canvas embedded inside the Monster record */
const MonsterSpritePreview: React.FC<{
  spriteUrl: string | null;
  frameSize: number;
  sheetCols: number;
  sheetRows: number;
  walkStyle: MonsterWalkStyle;
}> = ({ spriteUrl, frameSize, sheetCols, sheetRows, walkStyle }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dir, setDir] = useState<"auto" | DirectionName>("auto");
  const [showHeroRef, setShowHeroRef] = useState(true);

  useEffect(() => {
    if (!spriteUrl || !canvasRef.current) return;
    let alive = true;
    let raf = 0;

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!alive || !canvasRef.current) return;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d")!;
      const W = 280;
      const H = 152;
      canvas.width = W;
      canvas.height = H;
      const t0 = performance.now();

      const cols = Math.max(1, sheetCols);
      const rows = Math.max(1, sheetRows);
      const fw = img.width / cols;
      const fh = img.height / rows;
      const zoom = showHeroRef ? 3 : frameSize <= 20 ? 4 : 3;
      const dirOrder: DirectionName[] = ["down", "right", "up", "left"];

      const draw = (now: number) => {
        if (!alive) return;
        const t = Math.max(0, (now - t0) / 1000);
        ctx.imageSmoothingEnabled = false;

        // Soft neutral terrain strip
        ctx.fillStyle = "#EAE7DF";
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#DFDBD0";
        ctx.fillRect(0, H - 30, W, 30);

        const baseY = H - 24;

        // Optional 1:1 32px Hero silhouette for true CoA scale reference
        if (showHeroRef) {
          const hx = 78;
          ctx.fillStyle = "rgba(11,14,24,0.22)";
          ctx.fillRect(hx - 18, baseY - 2, 36, 9);
          ctx.fillStyle = "#18181B";
          ctx.fillRect(hx - 21, baseY - 66, 42, 66);
          ctx.fillStyle = "#38bdf8";
          ctx.fillRect(hx - 18, baseY - 39, 36, 24);
          ctx.fillStyle = "#1d6fd6";
          ctx.fillRect(hx - 18, baseY - 63, 36, 21);
          ctx.fillStyle = "#f2c19c";
          ctx.fillRect(hx - 12, baseY - 48, 24, 9);
          ctx.fillStyle = "#593822";
          ctx.fillRect(hx - 15, baseY - 15, 12, 12);
          ctx.fillRect(hx + 3, baseY - 15, 12, 12);
          ctx.fillStyle = "#71717A";
          ctx.font = "10px ui-monospace, monospace";
          ctx.textAlign = "center";
          ctx.fillText("Hero (32px)", hx, 16);
          ctx.textAlign = "left";
        }

        const activeDir: DirectionName =
          rows >= 4
            ? dir === "auto"
              ? dirOrder[Math.floor(t * 0.75) % 4]!
              : dir
            : "down";
        const rowMap: Record<DirectionName, number> = { down: 0, up: 1, left: 2, right: 3 };
        const rowIdx = rows >= 4 ? rowMap[activeDir] : 0;

        const stepHz =
          walkStyle === "tip_tap"
            ? 10.2
            : walkStyle === "hop"
            ? 4.8
            : walkStyle === "hover"
            ? cols >= 4
              ? 8.4
              : 5.8
            : walkStyle === "heavy"
            ? 3.8
            : walkStyle === "none"
            ? 0
            : 6.4;
        const phase = stepHz > 0 ? t * stepHz : 0;
        const stepWave = Math.abs(Math.sin(phase * Math.PI));
        const colIdx = stepHz > 0 ? Math.floor(phase) % cols : 0;

        let hopPx = 0;
        let rot = 0;
        if (walkStyle === "tip_tap") {
          hopPx = -Math.pow(stepWave, 0.72) * 1.4 * zoom;
          rot = (colIdx % 2 === 0 ? 1 : -1) * stepWave * 0.04;
        } else if (walkStyle === "hop") {
          hopPx = -stepWave * 3.0 * zoom;
        } else if (walkStyle === "hover") {
          // Authentic CoA aerial elevation (~11px above ground shadow) + lift synced to flap cycle!
          const cycleRad = (phase / Math.max(2, cols)) * Math.PI * 2;
          hopPx = (-10.5 - Math.sin(cycleRad) * 1.3) * zoom;
        } else if (walkStyle === "step") {
          hopPx = -stepWave * 1.4 * zoom;
        } else if (walkStyle === "heavy") {
          hopPx = -stepWave * 1.1 * zoom;
        }

        const mx = showHeroRef ? 192 : W / 2;
        const dw = fw * zoom;
        const dh = fh * zoom;

        // Crisp pixelated shadow anchored cleanly on ground below the sprite!
        const sW = frameSize <= 20 ? 12 : 18;
        const sH = frameSize <= 20 ? 5 : 7;
        const shadowAlphaScale = walkStyle === "hover" ? 0.82 : 1;
        for (let py = 0; py < sH; py++) {
          for (let px = 0; px < sW; px++) {
            const d = Math.hypot((px + 0.5 - sW / 2) / (sW / 2), (py + 0.5 - sH / 2) / (sH / 2));
            if (d > 1.02) continue;
            const a = (d <= 0.58 ? 0.36 : d <= 0.82 ? 0.2 : 0.09) * shadowAlphaScale;
            ctx.fillStyle = `rgba(11,14,24,${a})`;
            ctx.fillRect(
              Math.round(mx - (sW / 2) * zoom + px * zoom),
              Math.round(baseY - 4 + py * zoom * 0.65),
              zoom,
              zoom
            );
          }
        }

        ctx.save();
        ctx.translate(Math.round(mx), Math.round(baseY - dh / 2 + 4 + hopPx));
        if (rot !== 0) ctx.rotate(rot);
        ctx.drawImage(img, colIdx * fw, rowIdx * fh, fw, fh, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();

        if (rows >= 4) {
          ctx.fillStyle = "#71717A";
          ctx.font = "10px ui-monospace, monospace";
          ctx.textAlign = "center";
          ctx.fillText(activeDir.toUpperCase(), mx, 16);
          ctx.textAlign = "left";
        }

        raf = requestAnimationFrame(draw);
      };
      raf = requestAnimationFrame(draw);
    };
    img.src = spriteUrl;

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [spriteUrl, frameSize, sheetCols, sheetRows, walkStyle, dir, showHeroRef]);

  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-lg border border-[#E6E3DC] overflow-hidden bg-[#EAE7DF] flex items-center justify-center h-[152px]">
        {spriteUrl ? (
          <canvas ref={canvasRef} className="pixel-canvas w-[280px] h-[152px]" />
        ) : (
          <span className="text-xs text-[#8A8A93]">Procedural default sprite</span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1">
          {(["auto", "down", "up", "left", "right"] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDir(d)}
              className={`px-1.5 py-0.5 rounded cursor-pointer capitalize ${
                dir === d
                  ? "bg-[#18181B] text-white"
                  : "text-[#71717A] hover:bg-[#F3F1EC] hover:text-[#18181B]"
              }`}
            >
              {d}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-[#52525B] cursor-pointer">
          <input
            type="checkbox"
            checked={showHeroRef}
            onChange={(e) => setShowHeroRef(e.target.checked)}
            className="accent-[#18181B]"
          />
          Hero scale
        </label>
      </div>
    </div>
  );
};

export const MonstersPage: React.FC<MonstersPageProps> = ({
  monsters,
  items,
  sprites,
  paletteColors,
  dyes,
  apiBase,
  apiKey,
  model,
  onChangeModel,
  onSaveMonster,
  onDeleteMonster,
  onSpriteSaved,
}) => {
  const [selectedId, setSelectedId] = useState<string>(monsters[0]?.id ?? "");
  const [draft, setDraft] = useState<MonsterDef | null>(monsters[0] ?? null);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [spriteModalOpen, setSpriteModalOpen] = useState(false);

  const spriteBySlug = useMemo(() => {
    const map = new Map<string, SpriteLibraryEntry>();
    for (const s of sprites) {
      if (s.archetypeId === "mob_character") map.set(s.slug, s);
    }
    return map;
  }, [sprites]);

  const findSpriteForMob = (m: MonsterDef): SpriteLibraryEntry | undefined => {
    return (
      spriteBySlug.get(m.spriteKey) ??
      (m.spriteKey === "glade_chicken" ? spriteBySlug.get("nano_banana_chicken") : undefined)
    );
  };

  useEffect(() => {
    if (!selectedId && monsters[0]) {
      setSelectedId(monsters[0].id);
      setDraft(monsters[0]);
    }
  }, [monsters, selectedId]);

  const handleSelect = (m: MonsterDef) => {
    setSelectedId(m.id);
    setDraft(structuredClone(m));
    setDirty(false);
  };

  const handleNewMonster = () => {
    const num = monsters.length + 1;
    const id = `new_creature_${num}`;
    const fresh: MonsterDef = {
      id,
      name: `New Creature ${num}`,
      level: 1,
      maxHp: 100,
      damage: 8,
      attackStat: 2,
      defenceStat: 2,
      hpStat: 1,
      strengthStat: 1,
      multicombat: false,
      magicOnly: false,
      speedTilesPerSec: 2.8,
      aggroBehavior: "neutral",
      aggroRangeTiles: 0,
      leashRangeTiles: 10,
      wanderRadiusTiles: 2.5,
      wanderSpeedMult: 0.55,
      wanderPauseMs: [1200, 2800],
      walkStyle: "step",
      deathSplat: "blood",
      fleeHpPercent: 0,
      fleeSpeedMult: 1.15,
      attackRangeTiles: 1.25,
      attackCooldownMs: 1300,
      respawnSec: 10,
      xpReward: 20,
      goldMin: 4,
      goldMax: 12,
      spriteKey: id,
      spriteSize: 16,
      isDummy: false,
      dropTable: [],
    };
    setSelectedId(id);
    setDraft(fresh);
    setDirty(true);
  };

  const patch = <K extends keyof MonsterDef>(key: K, value: MonsterDef[K]) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await onSaveMonster(draft);
      setDirty(false);
    } finally {
      setSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return monsters;
    return monsters.filter(
      (m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
    );
  }, [monsters, search]);

  const activeSprite = draft ? findSpriteForMob(draft) : undefined;
  const activeSpriteUrl = activeSprite?.previewDataUrl ?? draft?.spriteUrl ?? null;

  return (
    <div className="max-w-6xl mx-auto flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#18181B]">Monsters</h1>
          <p className="text-sm text-[#71717A] mt-1">
            Configure stats, AI behavior, loot drops, and 4-direction sprites. Changes hot-reload into the live server.
          </p>
        </div>
        <button
          type="button"
          onClick={handleNewMonster}
          className="px-3.5 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-medium cursor-pointer"
        >
          + New Monster
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 bg-white border border-[#E6E3DC] rounded-xl overflow-hidden">
          <div className="p-3 border-b border-[#ECEAE4]">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter monsters..."
              className="w-full px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] text-xs text-[#18181B] focus:outline-none focus:border-[#9A6B2F]"
            />
          </div>
          <div className="divide-y divide-[#F1EFEA] max-h-[640px] overflow-y-auto">
            {filtered.map((m) => {
              const sp = findSpriteForMob(m);
              const selected = m.id === selectedId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelect(m)}
                  className={`w-full px-3.5 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                    selected ? "bg-[#F5F2EB]" : "hover:bg-[#FAF9F6]"
                  }`}
                >
                  <div className="w-10 h-10 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] flex items-center justify-center flex-shrink-0 overflow-hidden">
                    {sp ? (
                      <img
                        src={sp.previewDataUrl}
                        alt={m.name}
                        className="pixel-img w-8 h-8 object-cover object-top"
                      />
                    ) : (
                      <span className="text-[10px] font-mono text-[#8A8A93]">
                        {m.spriteSize}px
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#18181B] truncate">
                        {m.name}
                      </span>
                      <span className="text-[11px] font-mono text-[#71717A] num">
                        Lv {m.level}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#71717A] mt-0.5 flex items-center gap-2">
                      <span>{m.maxHp} HP</span>
                      <span>·</span>
                      <span className="capitalize">{m.aggroBehavior}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Detail Editor */}
        {draft && (
          <div className="lg:col-span-8 bg-white border border-[#E6E3DC] rounded-xl overflow-hidden">
            {/* Record Header */}
            <div className="px-5 py-4 border-b border-[#ECEAE4] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-[#18181B]">{draft.name}</h2>
                  {draft.multicombat && (
                    <span className="px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[10px] font-semibold uppercase tracking-wide">
                      Multicombat
                    </span>
                  )}
                  {draft.magicOnly && (
                    <span className="px-1.5 py-0.5 rounded bg-[#EDE9FE] text-[#6D28D9] text-[10px] font-semibold uppercase tracking-wide">
                      Magic Only
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-mono text-[#8A8A93] mt-0.5">{draft.id}</div>
              </div>
              <div className="flex items-center gap-2">
                {monsters.some((m) => m.id === draft.id) && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteMonster(draft.id);
                      const remaining = monsters.filter((m) => m.id !== draft.id);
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
                  disabled={!dirty || saving}
                  onClick={handleSave}
                  className="px-4 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] disabled:opacity-35 text-white text-xs font-medium cursor-pointer"
                >
                  {saving ? "Saving..." : dirty ? "Save Monster" : "Saved"}
                </button>
              </div>
            </div>

            <div className="p-5 flex flex-col gap-6">
              {/* Integrated Sprite Setting */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center pb-5 border-b border-[#F1EFEA]">
                <div className="md:col-span-6">
                  <MonsterSpritePreview
                    spriteUrl={activeSpriteUrl}
                    frameSize={draft.spriteSize}
                    sheetCols={activeSprite?.sheetCols ?? 2}
                    sheetRows={activeSprite?.sheetRows ?? 4}
                    walkStyle={draft.walkStyle}
                  />
                </div>
                <div className="md:col-span-6 flex flex-col gap-2.5">
                  <div className="text-xs font-semibold text-[#18181B]">Sprite</div>
                  <p className="text-xs text-[#71717A] leading-relaxed">
                    4-direction sheet ({draft.spriteSize}×{draft.spriteSize} per frame).{" "}
                    {activeSprite
                      ? `Using saved asset "${activeSprite.slug}" (${activeSprite.width}×${activeSprite.height}).`
                      : "Currently using procedural placeholder."}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setSpriteModalOpen(true)}
                      className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] text-xs font-medium text-[#18181B] cursor-pointer"
                    >
                      {activeSprite ? "Regenerate / Replace Sprite" : "Generate or Upload Sprite"}
                    </button>
                    <select
                      value={draft.spriteSize}
                      onChange={(e) =>
                        patch("spriteSize", Number(e.target.value) as MonsterDef["spriteSize"])
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs text-[#3F3F46]"
                    >
                      <option value={16}>16×16 (Critter)</option>
                      <option value={20}>20×20 (Small)</option>
                      <option value={24}>24×24 (Mid-Small)</option>
                      <option value={32}>32×32 (Standard)</option>
                      <option value={48}>48×48 (Elite)</option>
                      <option value={64}>64×64 (Boss)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Identity & Combat Stats */}
              <div className="flex flex-col gap-3">
                <div className="text-xs font-semibold text-[#18181B]">Identity &amp; Combat</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Name</span>
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        patch("name", val);
                        if (!monsters.some((m) => m.id === draft.id)) {
                          const s = slugify(val);
                          patch("id", s);
                          patch("spriteKey", s);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs text-[#18181B]"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Level</span>
                    <input
                      type="number"
                      min={1}
                      value={draft.level}
                      onChange={(e) => patch("level", Math.max(1, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Max HP</span>
                    <input
                      type="number"
                      min={1}
                      value={draft.maxHp}
                      onChange={(e) => patch("maxHp", Math.max(1, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Damage</span>
                    <input
                      type="number"
                      min={0}
                      value={draft.damage}
                      onChange={(e) => patch("damage", Math.max(0, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">XP Reward</span>
                    <input
                      type="number"
                      min={0}
                      value={draft.xpReward}
                      onChange={(e) => patch("xpReward", Math.max(0, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Respawn (sec)</span>
                    <input
                      type="number"
                      min={1}
                      value={draft.respawnSec}
                      onChange={(e) => patch("respawnSec", Math.max(1, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Gold Min</span>
                    <input
                      type="number"
                      min={0}
                      value={draft.goldMin}
                      onChange={(e) => patch("goldMin", Math.max(0, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Gold Max</span>
                    <input
                      type="number"
                      min={0}
                      value={draft.goldMax}
                      onChange={(e) => patch("goldMax", Math.max(0, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Attack Delay (ms)</span>
                    <input
                      type="number"
                      min={250}
                      step={50}
                      value={draft.attackCooldownMs}
                      onChange={(e) =>
                        patch("attackCooldownMs", Math.max(250, Number(e.target.value)))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                </div>

                {/* Authentic CoA Combat Stats (Attack, Defence, HP, Strength) + Flags */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Attack Stat</span>
                    <input
                      type="number"
                      min={0}
                      value={draft.attackStat ?? 1}
                      onChange={(e) => patch("attackStat", Math.max(0, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Defence Stat</span>
                    <input
                      type="number"
                      min={0}
                      value={draft.defenceStat ?? 1}
                      onChange={(e) => patch("defenceStat", Math.max(0, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">HP Stat</span>
                    <input
                      type="number"
                      min={1}
                      value={draft.hpStat ?? 1}
                      onChange={(e) => patch("hpStat", Math.max(1, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Strength Stat</span>
                    <input
                      type="number"
                      min={0}
                      value={draft.strengthStat ?? 1}
                      onChange={(e) => patch("strengthStat", Math.max(0, Number(e.target.value)))}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-5 pt-1">
                  <label className="flex items-center gap-2 text-xs text-[#3F3F46] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.multicombat)}
                      onChange={(e) => patch("multicombat", e.target.checked)}
                      className="accent-[#18181B]"
                    />
                    Multicombat
                  </label>
                  <label className="flex items-center gap-2 text-xs text-[#3F3F46] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.magicOnly)}
                      onChange={(e) => patch("magicOnly", e.target.checked)}
                      className="accent-[#18181B]"
                    />
                    Magic Only
                  </label>
                </div>
              </div>

              {/* Behavior & Movement */}
              <div className="flex flex-col gap-3 pt-4 border-t border-[#F1EFEA]">
                <div className="text-xs font-semibold text-[#18181B]">Behavior &amp; Movement</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Aggro Profile</span>
                    <select
                      value={draft.aggroBehavior}
                      onChange={(e) =>
                        patch("aggroBehavior", e.target.value as MonsterAggroBehavior)
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs"
                    >
                      {(Object.keys(BEHAVIOR_LABELS) as MonsterAggroBehavior[]).map((k) => (
                        <option key={k} value={k}>
                          {BEHAVIOR_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Walk Style</span>
                    <select
                      value={draft.walkStyle}
                      onChange={(e) => patch("walkStyle", e.target.value as MonsterWalkStyle)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs"
                    >
                      {(Object.keys(WALK_STYLE_LABELS) as MonsterWalkStyle[]).map((k) => (
                        <option key={k} value={k}>
                          {WALK_STYLE_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Death Splat</span>
                    <select
                      value={draft.deathSplat ?? "blood"}
                      onChange={(e) => patch("deathSplat", e.target.value as MonsterDeathSplat)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs"
                    >
                      {(Object.keys(DEATH_SPLAT_LABELS) as MonsterDeathSplat[]).map((k) => (
                        <option key={k} value={k}>
                          {DEATH_SPLAT_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Speed (tiles/s)</span>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.1}
                      value={draft.speedTilesPerSec}
                      onChange={(e) =>
                        patch("speedTilesPerSec", Math.max(0, Number(e.target.value)))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Wander Radius (tiles)</span>
                    <input
                      type="number"
                      min={0}
                      step={0.2}
                      value={draft.wanderRadiusTiles}
                      onChange={(e) =>
                        patch("wanderRadiusTiles", Math.max(0, Number(e.target.value)))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Aggro Range (tiles)</span>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={draft.aggroRangeTiles}
                      onChange={(e) =>
                        patch("aggroRangeTiles", Math.max(0, Number(e.target.value)))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[#71717A]">Flee Below HP (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={Math.round(draft.fleeHpPercent * 100)}
                      onChange={(e) =>
                        patch(
                          "fleeHpPercent",
                          Math.max(0, Math.min(1, Number(e.target.value) / 100))
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                    />
                  </label>
                </div>
              </div>

              {/* Drop Table */}
              <div className="flex flex-col gap-2.5 pt-4 border-t border-[#F1EFEA]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#18181B]">Drop Table</span>
                  <button
                    type="button"
                    disabled={items.length === 0}
                    onClick={() => {
                      if (!items[0]) return;
                      patch("dropTable", [
                        ...draft.dropTable,
                        { itemId: items[0].id, chance: 0.25, minQty: 1, maxQty: 1 },
                      ]);
                    }}
                    className="text-xs font-medium text-[#9A6B2F] hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer"
                  >
                    + Add drop
                  </button>
                </div>

                {draft.dropTable.length === 0 ? (
                  <p className="text-xs text-[#8A8A93]">
                    {items.length === 0
                      ? "No item drops configured yet (add items in the Items tab first)."
                      : "No item drops configured."}
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {draft.dropTable.map((drop, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 items-center bg-[#FAF9F6] border border-[#ECEAE4] rounded-lg px-2.5 py-2"
                      >
                        <select
                          value={drop.itemId}
                          onChange={(e) => {
                            const next = draft.dropTable.map((d, i) =>
                              i === idx ? { ...d, itemId: e.target.value } : d
                            );
                            patch("dropTable", next);
                          }}
                          className="col-span-5 px-2 py-1 rounded border border-[#DCD9D0] bg-white text-xs"
                        >
                          {items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name}
                            </option>
                          ))}
                        </select>
                        <label className="col-span-3 flex items-center gap-1 text-[11px] text-[#71717A]">
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={Math.round(drop.chance * 100)}
                            onChange={(e) => {
                              const next = draft.dropTable.map((d, i) =>
                                i === idx
                                  ? { ...d, chance: Math.max(0.01, Math.min(1, Number(e.target.value) / 100)) }
                                  : d
                              );
                              patch("dropTable", next);
                            }}
                            className="w-14 px-1.5 py-1 rounded border border-[#DCD9D0] bg-white text-xs text-[#18181B] num"
                          />
                          %
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={drop.minQty}
                          onChange={(e) => {
                            const next = draft.dropTable.map((d, i) =>
                              i === idx ? { ...d, minQty: Math.max(1, Number(e.target.value)) } : d
                            );
                            patch("dropTable", next);
                          }}
                          className="col-span-1 px-1.5 py-1 rounded border border-[#DCD9D0] bg-white text-xs text-center num"
                          title="Min qty"
                        />
                        <input
                          type="number"
                          min={1}
                          value={drop.maxQty}
                          onChange={(e) => {
                            const next = draft.dropTable.map((d, i) =>
                              i === idx ? { ...d, maxQty: Math.max(1, Number(e.target.value)) } : d
                            );
                            patch("dropTable", next);
                          }}
                          className="col-span-1 px-1.5 py-1 rounded border border-[#DCD9D0] bg-white text-xs text-center num"
                          title="Max qty"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            patch(
                              "dropTable",
                              draft.dropTable.filter((_, i) => i !== idx)
                            )
                          }
                          className="col-span-2 text-right text-[11px] text-[#8A8A93] hover:text-red-600 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {draft && (
        <SpriteGeneratorModal
          open={spriteModalOpen}
          onClose={() => setSpriteModalOpen(false)}
          apiBase={apiBase}
          archetypeId="mob_character"
          entityName={draft.name}
          initialSlug={draft.spriteKey || draft.id}
          initialPrompt={
            draft.isDummy || draft.aggroBehavior === "dummy"
              ? `${draft.name}, wooden straw training dummy post with crossbeam arms and yellow straw hat, chunky 3/4 top-down 2D pixel RPG prop matching Curse of Aros`
              : draft.walkStyle === "hover"
              ? `${draft.name}, flying RPG creature with wide dramatic flapping wings (airborne pose, NO walking legs, NO ground shadow), chunky 3/4 top-down 2D pixel RPG style matching Curse of Aros`
              : `${draft.name}, chunky 3/4 top-down 2D pixel RPG creature matching Curse of Aros proportions`
          }
          initialSize={draft.spriteSize}
          initialLayoutId={
            draft.isDummy || draft.walkStyle === "none"
              ? "single_static"
              : draft.walkStyle === "hover"
              ? "4dir_fly_mirror"
              : "4dir_walk_mirror"
          }
          motionStyle={
            draft.isDummy || draft.walkStyle === "none"
              ? "static"
              : draft.walkStyle === "hover"
              ? "hover"
              : "walk"
          }
          paletteColors={paletteColors}
          dyes={dyes}
          apiKey={apiKey}
          model={model}
          onChangeModel={onChangeModel}
          onApplied={async (res) => {
            const updated: MonsterDef = {
              ...draft,
              spriteKey: res.slug,
              spriteSize: res.frameWidth as MonsterDef["spriteSize"],
              spriteUrl: res.spriteUrl ?? draft.spriteUrl,
            };
            setDraft(updated);
            await onSpriteSaved();
            await onSaveMonster(updated);
            setDirty(false);
          }}
        />
      )}
    </div>
  );
};
