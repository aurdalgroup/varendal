import React, { useMemo, useState } from "react";
import type { XpTableFile } from "@varendal/content-schema";
import { buildDefaultCoaXpTable } from "@varendal/shared";

interface ExperiencePageProps {
  xpTable: XpTableFile;
  onSave: (next: XpTableFile) => Promise<void>;
  saving: boolean;
}

function formatNum(n: number): string {
  return n.toLocaleString("en-US");
}

export const ExperiencePage: React.FC<ExperiencePageProps> = ({ xpTable, onSave, saving }) => {
  const [draft, setDraft] = useState<XpTableFile>(xpTable);
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState("");
  const [showTuner, setShowTuner] = useState(false);
  const [scaleMult, setScaleMult] = useState(1.0);
  const [doublingEvery, setDoublingEvery] = useState(5);

  // Sync if refreshed externally and not currently editing
  React.useEffect(() => {
    if (!dirty) setDraft(xpTable);
  }, [xpTable, dirty]);

  const updateMeta = <K extends keyof XpTableFile>(key: K, value: XpTableFile[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const updateLevelTotalXp = (level: number, totalXp: number) => {
    const cleanVal = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
    setDraft((prev) => {
      const nextLevels = prev.levels.map((entry) =>
        entry.level === level ? { ...entry, totalXp: cleanVal } : { ...entry }
      );
      for (let i = 0; i < nextLevels.length; i++) {
        nextLevels[i]!.xpToNext =
          i + 1 < nextLevels.length
            ? Math.max(0, nextLevels[i + 1]!.totalXp - nextLevels[i]!.totalXp)
            : 0;
      }
      return { ...prev, levels: nextLevels };
    });
    setDirty(true);
  };

  const applyFormula = (mult: number, interval: number) => {
    const generated = buildDefaultCoaXpTable(draft.maxCombatLevel, mult, interval);
    setDraft((prev) => ({
      ...prev,
      levels: generated.levels,
    }));
    setDirty(true);
  };

  const handleResetCoa = () => {
    const fresh = buildDefaultCoaXpTable(120, 1.0, 5);
    setScaleMult(1.0);
    setDoublingEvery(5);
    setDraft(fresh);
    setDirty(true);
  };

  const handleSave = async () => {
    await onSave(draft);
    setDirty(false);
  };

  const filteredLevels = useMemo(() => {
    const q = search.trim();
    if (!q) return draft.levels;
    return draft.levels.filter((e) => String(e.level).includes(q));
  }, [draft.levels, search]);

  // Clean SVG log-scale progression sparkline
  const svgPoints = useMemo(() => {
    const maxLog = Math.log10(Math.max(10, draft.levels[draft.levels.length - 1]?.totalXp ?? 10));
    return draft.levels
      .map((e, idx) => {
        const x = (idx / Math.max(1, draft.levels.length - 1)) * 560;
        const y = 74 - (Math.log10(Math.max(1, e.totalXp)) / Math.max(1, maxLog)) * 66;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [draft.levels]);

  return (
    <div className="max-w-5xl mx-auto flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#18181B]">Experience</h1>
          <p className="text-sm text-[#71717A] mt-1">
            Shared progression table for combat skills, gathering &amp; artisan skills, and pets.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTuner((v) => !v)}
            className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] text-xs font-medium text-[#3F3F46] cursor-pointer"
          >
            {showTuner ? "Hide curve tuner" : "Tune curve"}
          </button>
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={handleSave}
            className="px-4 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] disabled:opacity-35 text-white text-xs font-medium cursor-pointer"
          >
            {saving ? "Saving..." : dirty ? "Save changes" : "Saved"}
          </button>
        </div>
      </div>

      {/* Progression Caps (CoA Rules from Wiki) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <label className="bg-white border border-[#E6E3DC] rounded-xl p-3.5 flex flex-col gap-1">
          <span className="text-[11px] font-medium text-[#71717A]">Max Combat Skill</span>
          <input
            type="number"
            min={1}
            max={200}
            value={draft.maxCombatLevel}
            onChange={(e) => updateMeta("maxCombatLevel", Math.max(1, Number(e.target.value)))}
            className="text-lg font-semibold text-[#18181B] bg-transparent focus:outline-none num"
          />
          <span className="text-[11px] text-[#8A8A93]">
            3 skills = {draft.maxCombatLevel * 3} max total
          </span>
        </label>

        <label className="bg-white border border-[#E6E3DC] rounded-xl p-3.5 flex flex-col gap-1">
          <span className="text-[11px] font-medium text-[#71717A]">Max Non-Combat Skill</span>
          <input
            type="number"
            min={1}
            max={200}
            value={draft.maxSkillLevel}
            onChange={(e) => updateMeta("maxSkillLevel", Math.max(1, Number(e.target.value)))}
            className="text-lg font-semibold text-[#18181B] bg-transparent focus:outline-none num"
          />
          <span className="text-[11px] text-[#8A8A93]">Gathering &amp; artisan skills</span>
        </label>

        <label className="bg-white border border-[#E6E3DC] rounded-xl p-3.5 flex flex-col gap-1">
          <span className="text-[11px] font-medium text-[#71717A]">Max Pet Level</span>
          <input
            type="number"
            min={1}
            max={200}
            value={draft.maxPetLevel}
            onChange={(e) => updateMeta("maxPetLevel", Math.max(1, Number(e.target.value)))}
            className="text-lg font-semibold text-[#18181B] bg-transparent focus:outline-none num"
          />
          <span className="text-[11px] text-[#8A8A93]">Companions &amp; pets cap</span>
        </label>

        <label className="bg-white border border-[#E6E3DC] rounded-xl p-3.5 flex flex-col gap-1">
          <span className="text-[11px] font-medium text-[#71717A]">Pet XP Ratio</span>
          <div className="flex items-baseline gap-1">
            <input
              type="number"
              min={0.05}
              max={1}
              step={0.05}
              value={draft.petXpRatio}
              onChange={(e) =>
                updateMeta("petXpRatio", Math.max(0.05, Math.min(1, Number(e.target.value))))
              }
              className="text-lg font-semibold text-[#18181B] bg-transparent focus:outline-none w-20 num"
            />
            <span className="text-xs text-[#71717A]">
              ({Math.round(draft.petXpRatio * 100)}%)
            </span>
          </div>
          <span className="text-[11px] text-[#8A8A93]">CoA default: 1/5th of kill XP</span>
        </label>
      </div>

      {/* Collapsible Formula Tuner */}
      {showTuner && (
        <div className="bg-white border border-[#E6E3DC] rounded-xl p-4 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[#52525B]">
                XP Scale Multiplier ({scaleMult.toFixed(2)}×)
              </span>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.05}
                value={scaleMult}
                onChange={(e) => setScaleMult(Number(e.target.value))}
                className="w-40 accent-[#9A6B2F]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[#52525B]">
                XP Doubles Every ({doublingEvery} levels)
              </span>
              <input
                type="range"
                min={4}
                max={8}
                step={0.5}
                value={doublingEvery}
                onChange={(e) => setDoublingEvery(Number(e.target.value))}
                className="w-40 accent-[#9A6B2F]"
              />
            </label>
            <button
              type="button"
              onClick={() => applyFormula(scaleMult, doublingEvery)}
              className="px-3 py-1.5 rounded-lg bg-[#9A6B2F] hover:bg-[#825924] text-white text-xs font-medium cursor-pointer"
            >
              Recalculate Table
            </button>
          </div>
          <button
            type="button"
            onClick={handleResetCoa}
            className="text-xs text-[#71717A] hover:text-[#18181B] underline cursor-pointer"
          >
            Reset to CoA Wiki default
          </button>
        </div>
      )}

      {/* Curve Preview + Search */}
      <div className="bg-white border border-[#E6E3DC] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#ECEAE4] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[#18181B]">
              Total Experience Curve (Levels 1–{draft.levels.length})
            </div>
            <div className="text-[11px] text-[#71717A] mt-0.5 num">
              Level 10: {formatNum(draft.levels[9]?.totalXp ?? 0)} · Level 50:{" "}
              {formatNum(draft.levels[49]?.totalXp ?? 0)} · Level 100:{" "}
              {formatNum(draft.levels[99]?.totalXp ?? 0)}
            </div>
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Jump to level..."
            className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] text-xs text-[#18181B] w-40 focus:outline-none focus:border-[#9A6B2F]"
          />
        </div>

        {/* Minimal Log Sparkline */}
        <div className="px-5 pt-3 pb-1 border-b border-[#F1EFEA] bg-[#FCFBF9]">
          <svg viewBox="0 0 560 80" className="w-full h-16 overflow-visible">
            <polyline
              fill="none"
              stroke="#9A6B2F"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={svgPoints}
            />
          </svg>
        </div>

        {/* Clean Editable Table */}
        <div className="max-h-[520px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#FAF9F6] border-b border-[#E6E3DC] text-[11px] font-medium text-[#71717A] uppercase tracking-wider">
              <tr>
                <th className="py-2.5 px-5 w-24">Level</th>
                <th className="py-2.5 px-5">Total Experience</th>
                <th className="py-2.5 px-5 text-right">Exp to Next Level</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EFEA] text-xs">
              {filteredLevels.map((row) => (
                <tr key={row.level} className="hover:bg-[#FAF9F6]">
                  <td className="py-2 px-5 font-semibold text-[#18181B] num">{row.level}</td>
                  <td className="py-1.5 px-5">
                    <input
                      type="number"
                      min={0}
                      disabled={row.level === 1}
                      value={row.totalXp}
                      onChange={(e) => updateLevelTotalXp(row.level, Number(e.target.value))}
                      className="w-44 px-2 py-1 rounded border border-transparent hover:border-[#DCD9D0] focus:border-[#9A6B2F] focus:bg-white bg-transparent text-[#18181B] font-mono num focus:outline-none disabled:opacity-60"
                    />
                  </td>
                  <td className="py-2 px-5 text-right font-mono text-[#52525B] num">
                    {row.xpToNext > 0 ? `+${formatNum(row.xpToNext)}` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
