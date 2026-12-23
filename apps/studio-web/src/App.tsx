import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { ItemDef, MonsterDef, WorldAssetDef, XpTableFile } from "@varendal/content-schema";
import { NANO_BANANA_MODELS, resolveAdminApiBase, type AdminBootstrapData } from "./types.js";
import { ExperiencePage } from "./pages/ExperiencePage.js";
import { MonstersPage } from "./pages/MonstersPage.js";
import { ItemsPage } from "./pages/ItemsPage.js";
import { WorldArtPage } from "./pages/WorldArtPage.js";
import { SupabaseSetupModal } from "./components/SupabaseSetupModal.js";

type AdminSection = "experience" | "monsters" | "items" | "world_art";

export const App: React.FC = () => {
  const apiBase = useMemo(() => resolveAdminApiBase(), []);

  const [section, setSection] = useState<AdminSection>("experience");
  const [data, setData] = useState<AdminBootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [savingXp, setSavingXp] = useState(false);

  const [showSupabaseModal, setShowSupabaseModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const [apiKey, setApiKey] = useState(() => localStorage.getItem("varendal_gemini_key") ?? "");
  const [model, setModel] = useState(
    () => localStorage.getItem("varendal_nb_model") ?? "gemini-nano-banana-3"
  );

  const handleChangeModel = useCallback((nextModel: string) => {
    setModel(nextModel);
    localStorage.setItem("varendal_nb_model", nextModel);
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  const fetchBootstrap = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/admin/bootstrap`);
      if (!res.ok) throw new Error(`Admin API returned HTTP ${res.status}`);
      const json = (await res.json()) as AdminBootstrapData;
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [apiBase]);

  useEffect(() => {
    void fetchBootstrap();
  }, [fetchBootstrap]);

  const handleSaveXp = async (next: XpTableFile) => {
    setSavingXp(true);
    try {
      const res = await fetch(`${apiBase}/api/admin/xp-table`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Failed to save XP table");
      setData((prev) => (prev ? { ...prev, xpTable: out.xpTable } : prev));
      notify(
        out.syncedSupabase
          ? "Saved Experience table to Supabase & live server"
          : "Saved Experience table & reloaded world server"
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingXp(false);
    }
  };

  const handleSaveMonster = async (monster: MonsterDef) => {
    const res = await fetch(`${apiBase}/api/admin/monsters`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(monster),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "Failed to save monster");
    setData((prev) => (prev ? { ...prev, monsters: out.monsters } : prev));
    notify(
      out.syncedSupabase
        ? `Saved ${monster.name} to Supabase & live server`
        : `Saved ${monster.name} & reloaded world server`
    );
  };

  const handleDeleteMonster = async (id: string) => {
    const res = await fetch(`${apiBase}/api/admin/monsters/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "Failed to delete monster");
    setData((prev) => (prev ? { ...prev, monsters: out.monsters } : prev));
    notify("Deleted monster");
  };

  const handleSaveItem = async (item: ItemDef) => {
    const res = await fetch(`${apiBase}/api/admin/items`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(item),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "Failed to save item");
    setData((prev) => (prev ? { ...prev, items: out.items } : prev));
    notify(
      out.syncedSupabase
        ? `Saved ${item.name} to Supabase & live server`
        : `Saved ${item.name} & reloaded world server`
    );
  };

  const handleDeleteItem = async (id: string) => {
    const res = await fetch(`${apiBase}/api/admin/items/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "Failed to delete item");
    setData((prev) => (prev ? { ...prev, items: out.items } : prev));
    notify("Deleted item");
  };

  const handleSaveWorldAsset = async (asset: WorldAssetDef) => {
    const res = await fetch(`${apiBase}/api/admin/world-assets`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(asset),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "Failed to save world asset");
    setData((prev) => (prev ? { ...prev, worldAssets: out.worldAssets } : prev));
    const notes: string[] = [];
    if (out.syncedLdtk) notes.push("LDtk");
    if (out.syncedSupabase) notes.push("Supabase");
    notify(
      notes.length > 0
        ? `Saved ${asset.name} (${notes.join(" + ")})`
        : `Saved ${asset.name} & reloaded world server`
    );
  };

  const handleDeleteWorldAsset = async (id: string) => {
    const res = await fetch(`${apiBase}/api/admin/world-assets/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "Failed to delete world asset");
    setData((prev) => (prev ? { ...prev, worldAssets: out.worldAssets } : prev));
    notify("Deleted world asset");
  };

  const sb = data?.supabaseStatus;

  return (
    <div className="min-h-screen flex bg-[#F8F7F4] text-[#18181B]">
      {/* Quiet Left Navigation Rail */}
      <aside className="w-56 flex-shrink-0 border-r border-[#E6E3DC] bg-[#F3F1EC] flex flex-col justify-between p-3.5 sticky top-0 h-screen">
        <div className="flex flex-col gap-6">
          {/* Brand */}
          <div className="px-2 pt-1 flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold tracking-tight text-[#18181B]">Varendal</div>
              <div className="text-[11px] text-[#71717A]">Game Config Admin</div>
            </div>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#E6E3DC] text-[#52525B]">
              P1
            </span>
          </div>

          {/* Primary Sections */}
          <nav className="flex flex-col gap-1">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#8A8A93]">
              Core Data
            </div>
            {(
              [
                { id: "experience", label: "Experience", count: data?.xpTable.levels.length },
                { id: "monsters", label: "Monsters", count: data?.monsters.length },
                { id: "items", label: "Items", count: data?.items.length },
              ] as const
            ).map((nav) => {
              const active = section === nav.id;
              return (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => setSection(nav.id)}
                  className={`px-2.5 py-2 rounded-lg text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                    active
                      ? "bg-white text-[#18181B] shadow-[0_1px_2px_rgba(0,0,0,0.05)] border border-[#E6E3DC]"
                      : "text-[#52525B] hover:text-[#18181B] hover:bg-[#EAE7DF]"
                  }`}
                >
                  <span>{nav.label}</span>
                  {nav.count !== undefined && (
                    <span className="text-[11px] font-mono text-[#8A8A93] num">{nav.count}</span>
                  )}
                </button>
              );
            })}

            <div className="px-2 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#8A8A93]">
              World
            </div>
            <button
              type="button"
              onClick={() => setSection("world_art")}
              className={`px-2.5 py-2 rounded-lg text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                section === "world_art"
                  ? "bg-white text-[#18181B] shadow-[0_1px_2px_rgba(0,0,0,0.05)] border border-[#E6E3DC]"
                  : "text-[#52525B] hover:text-[#18181B] hover:bg-[#EAE7DF]"
              }`}
            >
              <span>Tiles &amp; Structures</span>
              {data?.worldAssets !== undefined && (
                <span className="text-[11px] font-mono text-[#8A8A93] num">
                  {data.worldAssets.length}
                </span>
              )}
            </button>

            <div className="px-2 pt-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#8A8A93]">
              Upcoming
            </div>
            {["Pets", "Skills", "Quests"].map((future) => (
              <div
                key={future}
                className="px-2.5 py-1.5 text-xs text-[#A1A1AA] flex items-center justify-between select-none"
              >
                <span>{future}</span>
                <span className="text-[10px]">Soon</span>
              </div>
            ))}
          </nav>
        </div>

        {/* Bottom Status & Settings */}
        <div className="flex flex-col gap-1.5 pt-3 border-t border-[#E6E3DC]">
          <button
            type="button"
            onClick={() => setShowSupabaseModal(true)}
            className="w-full px-2.5 py-2 rounded-lg bg-white border border-[#E6E3DC] hover:border-[#CFCBC0] text-left flex items-center justify-between gap-2 cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  sb?.schemaReady
                    ? "bg-emerald-500"
                    : sb?.connected
                    ? "bg-amber-400"
                    : "bg-zinc-400"
                }`}
              />
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#18181B] truncate">Supabase</div>
                <div className="text-[10px] text-[#71717A] truncate">
                  {sb?.schemaReady
                    ? "Live Postgres"
                    : sb?.connected
                    ? "Run SQL setup"
                    : "Local mirror"}
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="w-full px-2.5 py-1.5 rounded-lg text-[11px] text-[#52525B] hover:text-[#18181B] hover:bg-[#EAE7DF] text-left cursor-pointer"
          >
            AI Sprite Key {apiKey || data?.hasEnvGeminiKey ? "· Ready" : "· Optional"}
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className="flex-1 min-w-0 px-6 py-7 lg:px-10 overflow-y-auto">
        {error && (
          <div className="max-w-5xl mx-auto mb-4 px-4 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-red-500 hover:text-red-800 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Quiet inline notice if Supabase is connected & waiting on one-time SQL migration */}
        {sb?.connected && !sb.schemaReady && (
          <div className="max-w-6xl mx-auto mb-5 px-4 py-2.5 rounded-xl bg-white border border-[#E6E3DC] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#52525B]">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              <span>
                Connected to Supabase (<code className="font-mono">{sb.projectId}</code>) &amp;{" "}
                <code className="font-mono">varendal-sprites</code> storage. Run the one-time SQL
                migration to activate Postgres tables.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowSupabaseModal(true)}
              className="px-2.5 py-1 rounded-md bg-[#18181B] text-white text-[11px] font-medium cursor-pointer"
            >
              Setup Tables
            </button>
          </div>
        )}

        {loading || !data ? (
          <div className="max-w-5xl mx-auto py-20 text-center text-xs text-[#71717A]">
            Loading Varendal configuration...
          </div>
        ) : (
          <>
            {section === "experience" && (
              <ExperiencePage
                xpTable={data.xpTable}
                onSave={handleSaveXp}
                saving={savingXp}
              />
            )}
            {section === "monsters" && (
              <MonstersPage
                monsters={data.monsters}
                items={data.items}
                sprites={data.sprites}
                paletteColors={data.palette.colors}
                dyes={data.dyes}
                apiBase={apiBase}
                apiKey={apiKey}
                model={model}
                onChangeModel={handleChangeModel}
                onSaveMonster={handleSaveMonster}
                onDeleteMonster={handleDeleteMonster}
                onSpriteSaved={fetchBootstrap}
              />
            )}
            {section === "items" && (
              <ItemsPage
                items={data.items}
                sprites={data.sprites}
                paletteColors={data.palette.colors}
                dyes={data.dyes}
                apiBase={apiBase}
                apiKey={apiKey}
                model={model}
                onChangeModel={handleChangeModel}
                onSaveItem={handleSaveItem}
                onDeleteItem={handleDeleteItem}
                onSpriteSaved={fetchBootstrap}
              />
            )}
            {section === "world_art" && (
              <WorldArtPage
                worldAssets={data.worldAssets}
                sprites={data.sprites}
                paletteColors={data.palette.colors}
                dyes={data.dyes}
                apiBase={apiBase}
                apiKey={apiKey}
                model={model}
                onChangeModel={handleChangeModel}
                onSaveWorldAsset={handleSaveWorldAsset}
                onDeleteWorldAsset={handleDeleteWorldAsset}
                onSpriteSaved={fetchBootstrap}
              />
            )}
          </>
        )}
      </main>

      {/* Quiet Bottom Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-3.5 py-2 rounded-lg bg-[#18181B] text-white text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}

      {/* Supabase Status & Migration Modal */}
      {data && (
        <SupabaseSetupModal
          open={showSupabaseModal}
          onClose={() => setShowSupabaseModal(false)}
          status={data.supabaseStatus}
          migrationSql={data.migrationSql}
          apiBase={apiBase}
          onRefreshed={fetchBootstrap}
        />
      )}

      {/* Minimal AI Sprite Settings Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E6E3DC] rounded-xl shadow-xl w-full max-w-md p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#18181B]">AI Sprite Generation</h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="text-xs text-[#71717A] hover:text-[#18181B] cursor-pointer"
              >
                Close
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[#52525B]">
                Gemini API Key (saved locally in browser)
              </span>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  localStorage.setItem("varendal_gemini_key", e.target.value);
                }}
                placeholder="AIzaSy..."
                className="px-3 py-2 rounded-lg border border-[#DCD9D0] text-xs font-mono"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[#52525B]">Model</span>
              <select
                value={model}
                onChange={(e) => handleChangeModel(e.target.value)}
                className="px-3 py-2 rounded-lg border border-[#DCD9D0] bg-white text-xs"
              >
                {NANO_BANANA_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="px-4 py-1.5 rounded-lg bg-[#18181B] text-white text-xs font-medium cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
