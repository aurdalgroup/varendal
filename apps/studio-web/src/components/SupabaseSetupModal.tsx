import React, { useState } from "react";
import type { SupabaseStatus } from "../types.js";

interface SupabaseSetupModalProps {
  open: boolean;
  onClose: () => void;
  status: SupabaseStatus;
  migrationSql: string;
  apiBase: string;
  onRefreshed: () => Promise<void>;
}

export const SupabaseSetupModal: React.FC<SupabaseSetupModalProps> = ({
  open,
  onClose,
  status,
  migrationSql,
  apiBase,
  onRefreshed,
}) => {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const sqlEditorUrl = status.projectId
    ? `https://supabase.com/dashboard/project/${status.projectId}/sql/new`
    : "https://supabase.com/dashboard";

  const handleCopySql = () => {
    navigator.clipboard?.writeText(migrationSql);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleSeed = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`${apiBase}/api/admin/supabase/seed`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sync failed");
      await onRefreshed();
      setMessage("Synced XP table, Monsters, and Items to Supabase Postgres.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white border border-[#E6E3DC] rounded-xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[#ECEAE4] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#18181B]">Supabase Persistence</h3>
            <p className="text-xs text-[#71717A] mt-0.5 font-mono">
              {status.projectId || "Not configured"}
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

        <div className="p-5 overflow-y-auto flex flex-col gap-4 text-xs">
          {/* Status Summary */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-[#ECEAE4] bg-[#FAF9F6] p-3">
              <div className="text-[11px] text-[#71717A]">API Connection</div>
              <div className="mt-1 font-semibold flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    status.connected ? "bg-emerald-500" : "bg-red-400"
                  }`}
                />
                {status.connected ? "Connected" : "Offline"}
              </div>
            </div>
            <div className="rounded-lg border border-[#ECEAE4] bg-[#FAF9F6] p-3">
              <div className="text-[11px] text-[#71717A]">Sprite Storage</div>
              <div className="mt-1 font-semibold flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    status.storageReady ? "bg-emerald-500" : "bg-amber-400"
                  }`}
                />
                {status.storageReady ? "varendal-sprites" : "Missing bucket"}
              </div>
            </div>
            <div className="rounded-lg border border-[#ECEAE4] bg-[#FAF9F6] p-3">
              <div className="text-[11px] text-[#71717A]">Phase 1 Tables</div>
              <div className="mt-1 font-semibold flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    status.schemaReady ? "bg-emerald-500" : "bg-amber-400"
                  }`}
                />
                {status.schemaReady ? "Active" : "Needs migration"}
              </div>
            </div>
          </div>

          {status.schemaReady && status.counts ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-emerald-900">
                  Supabase Postgres is live and backing Varendal
                </div>
                <div className="text-emerald-800/80 mt-0.5 num">
                  {status.counts.xpLevels} XP levels · {status.counts.monsters} monsters ·{" "}
                  {status.counts.items} items
                  {status.counts.worldAssets !== undefined
                    ? ` · ${status.counts.worldAssets} world assets`
                    : ""}{" "}
                  · {status.counts.characters} characters
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleSeed}
                className="px-3 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white font-medium cursor-pointer"
              >
                {busy ? "Syncing..." : "Push Local Data"}
              </button>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 flex flex-col gap-2.5">
              <div className="font-semibold text-amber-950">
                One-time step: Create Phase 1 tables in Supabase
              </div>
              <p className="text-amber-900/85 leading-relaxed">
                Your API connection and <code className="font-mono">varendal-sprites</code> Storage
                bucket are ready. Run the migration SQL once in your Supabase SQL Editor, then click{" "}
                <strong>Verify &amp; Seed</strong>. Until then, edits still save cleanly to local{" "}
                <code className="font-mono">content/</code> files.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="px-3 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white font-medium cursor-pointer"
                >
                  {copied ? "Copied SQL" : "Copy Migration SQL"}
                </button>
                <a
                  href={sqlEditorUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] text-[#18181B] font-medium"
                >
                  Open Supabase SQL Editor ↗
                </a>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSeed}
                  className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer"
                >
                  {busy ? "Checking..." : "Verify & Seed"}
                </button>
              </div>
            </div>
          )}

          {message && (
            <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800">
              {message}
            </div>
          )}
          {error && (
            <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700">
              {error}
            </div>
          )}

          <div>
            <div className="text-[11px] font-medium text-[#71717A] mb-1.5">
              supabase/migrations/20261221214000_varendal_phase1_init.sql
            </div>
            <pre className="p-3 rounded-lg bg-[#18181B] text-[#E4E4E7] font-mono text-[10px] leading-relaxed max-h-56 overflow-auto">
              {migrationSql}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
