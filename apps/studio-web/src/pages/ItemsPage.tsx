import React, { useEffect, useMemo, useState } from "react";
import type { DyePalette, ItemDef, ItemTopCategory } from "@varendal/content-schema";
import { ITEM_TOP_CATEGORIES, slugify, type SpriteLibraryEntry } from "../types.js";
import { SpriteGeneratorModal } from "../components/SpriteGeneratorModal.js";

interface ItemsPageProps {
  items: ItemDef[];
  sprites: SpriteLibraryEntry[];
  paletteColors: string[];
  dyes: DyePalette[];
  apiBase: string;
  apiKey: string;
  model: string;
  onChangeModel: (nextModel: string) => void;
  onSaveItem: (item: ItemDef) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onSpriteSaved: () => Promise<void>;
}

const DEFAULT_SUBCATEGORY_FOR_TOP: Record<ItemTopCategory, ItemDef["category"]> = {
  starting: "weapon",
  consumables: "consumable",
  equipment: "weapon",
  event_seasonal: "event",
  materials: "loot",
};

export const ItemsPage: React.FC<ItemsPageProps> = ({
  items,
  sprites,
  paletteColors,
  dyes,
  apiBase,
  apiKey,
  model,
  onChangeModel,
  onSaveItem,
  onDeleteItem,
  onSpriteSaved,
}) => {
  const [activeCategory, setActiveCategory] = useState<"all" | ItemTopCategory>("all");
  const [selectedId, setSelectedId] = useState<string>(items[0]?.id ?? "");
  const [draft, setDraft] = useState<ItemDef | null>(items[0] ?? null);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [spriteModalOpen, setSpriteModalOpen] = useState(false);

  const spriteBySlug = useMemo(() => {
    const map = new Map<string, SpriteLibraryEntry>();
    for (const s of sprites) {
      if (s.archetypeId === "item_icon" || s.archetypeId === "paperdoll_equipment") {
        map.set(s.slug, s);
      }
    }
    return map;
  }, [sprites]);

  useEffect(() => {
    if (!selectedId && items[0]) {
      setSelectedId(items[0].id);
      setDraft(items[0]);
    }
  }, [items, selectedId]);

  const countsByCategory = useMemo(() => {
    const counts: Record<string, number> = { all: items.length };
    for (const cat of ITEM_TOP_CATEGORIES) counts[cat.id] = 0;
    for (const it of items) {
      counts[it.topCategory] = (counts[it.topCategory] ?? 0) + 1;
    }
    return counts;
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (activeCategory !== "all" && it.topCategory !== activeCategory) return false;
      if (!q) return true;
      return it.name.toLowerCase().includes(q) || it.id.toLowerCase().includes(q);
    });
  }, [items, activeCategory, search]);

  const handleSelect = (item: ItemDef) => {
    setSelectedId(item.id);
    setDraft(structuredClone(item));
    setDirty(false);
  };

  const handleNewItem = () => {
    const top: ItemTopCategory = activeCategory === "all" ? "consumables" : activeCategory;
    const sub = DEFAULT_SUBCATEGORY_FOR_TOP[top];
    const num = items.length + 1;
    const id = `new_item_${num}`;
    const fresh: ItemDef = {
      id,
      name: `New Item ${num}`,
      topCategory: top,
      category: sub,
      iconKey: id,
      stackable: top !== "equipment" && top !== "starting",
      maxStack: top !== "equipment" && top !== "starting" ? 9999 : 1,
      requiredLevel: 1,
      goldValue: 25,
      description: "",
      ...(top === "consumables" ? { healAmount: 100 } : {}),
      ...(top === "equipment" ? { equipSlot: "weapon", attackPower: 15 } : {}),
    };
    setSelectedId(id);
    setDraft(fresh);
    setDirty(true);
  };

  const patch = <K extends keyof ItemDef>(key: K, value: ItemDef[K]) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
  };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await onSaveItem(draft);
      setDirty(false);
    } finally {
      setSaving(false);
    }
  };

  const activeSprite = draft ? spriteBySlug.get(draft.iconKey) ?? spriteBySlug.get(draft.id) : undefined;
  const activeSpriteUrl = activeSprite?.previewDataUrl ?? draft?.spriteUrl ?? null;

  return (
    <div className="max-w-6xl mx-auto flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#18181B]">Items</h1>
          <p className="text-sm text-[#71717A] mt-1">
            Organized by Curse of Aros item categories: starting gear, consumables, equipment, seasonal items, and materials.
          </p>
        </div>
        <button
          type="button"
          onClick={handleNewItem}
          className="px-3.5 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-medium cursor-pointer"
        >
          + New Item
        </button>
      </div>

      {/* CoA Top-Level Category Bar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E6E3DC] pb-3">
        <button
          type="button"
          onClick={() => setActiveCategory("all")}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
            activeCategory === "all"
              ? "bg-[#18181B] text-white"
              : "bg-white border border-[#E6E3DC] text-[#52525B] hover:text-[#18181B]"
          }`}
        >
          All <span className="opacity-65 ml-1 num">{countsByCategory.all}</span>
        </button>
        {ITEM_TOP_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setActiveCategory(cat.id)}
            title={cat.subtitle}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              activeCategory === cat.id
                ? "bg-[#18181B] text-white"
                : "bg-white border border-[#E6E3DC] text-[#52525B] hover:text-[#18181B]"
            }`}
          >
            {cat.label}
            <span className="opacity-65 ml-1.5 num">{countsByCategory[cat.id] ?? 0}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 bg-white border border-[#E6E3DC] rounded-xl overflow-hidden">
          <div className="p-3 border-b border-[#ECEAE4]">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter items..."
              className="w-full px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-[#FAF9F6] text-xs text-[#18181B] focus:outline-none focus:border-[#9A6B2F]"
            />
          </div>
          <div className="divide-y divide-[#F1EFEA] max-h-[600px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#8A8A93]">
                No items in this category yet.
              </div>
            ) : (
              filtered.map((it) => {
                const sp = spriteBySlug.get(it.iconKey) ?? spriteBySlug.get(it.id);
                const selected = it.id === selectedId;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => handleSelect(it)}
                    className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                      selected ? "bg-[#F5F2EB]" : "hover:bg-[#FAF9F6]"
                    }`}
                  >
                    <div className="w-9 h-9 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] flex items-center justify-center flex-shrink-0">
                      {sp ? (
                        <img
                          src={sp.previewDataUrl}
                          alt={it.name}
                          className="pixel-img w-7 h-7 object-contain"
                        />
                      ) : (
                        <span className="text-[10px] font-mono text-[#8A8A93] uppercase">
                          {it.category.slice(0, 3)}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#18181B] truncate">
                          {it.name}
                        </span>
                        <span className="text-[11px] font-mono text-[#9A6B2F] num">
                          {it.goldValue}g
                        </span>
                      </div>
                      <div className="text-[11px] text-[#71717A] capitalize">{it.category}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Detail Editor */}
        {!draft ? (
          <div className="lg:col-span-8 bg-white border border-[#E6E3DC] rounded-xl p-10 flex flex-col items-center justify-center text-center gap-3">
            <div className="text-sm font-semibold text-[#18181B]">No items configured yet</div>
            <p className="text-xs text-[#71717A] max-w-sm leading-relaxed">
              The item catalog is currently cleared so you can add Curse of Aros starting gear,
              consumables, equipment, and mob drops gradually as you iterate.
            </p>
            <button
              type="button"
              onClick={handleNewItem}
              className="mt-1 px-4 py-2 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-medium cursor-pointer"
            >
              + Create First Item
            </button>
          </div>
        ) : (
          <div className="lg:col-span-8 bg-white border border-[#E6E3DC] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#ECEAE4] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#18181B]">{draft.name}</h2>
                <div className="text-[11px] font-mono text-[#8A8A93] mt-0.5">{draft.id}</div>
              </div>
              <div className="flex items-center gap-2">
                {items.some((i) => i.id === draft.id) && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteItem(draft.id);
                      const remaining = items.filter((i) => i.id !== draft.id);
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
                  {saving ? "Saving..." : dirty ? "Save Item" : "Saved"}
                </button>
              </div>
            </div>

            <div className="p-5 flex flex-col gap-6">
              {/* Embedded Item Sprite Card */}
              <div className="flex flex-wrap items-center gap-4 pb-5 border-b border-[#F1EFEA]">
                <div className="w-20 h-20 rounded-xl checker-bg border border-[#E6E3DC] flex items-center justify-center flex-shrink-0">
                  {activeSpriteUrl ? (
                    <img
                      src={activeSpriteUrl}
                      alt={draft.name}
                      className="pixel-img w-14 h-14 object-contain"
                    />
                  ) : (
                    <span className="text-[11px] font-mono text-[#8A8A93]">32×32</span>
                  )}
                </div>
                <div className="flex-1 min-w-[200px] flex flex-col gap-1.5">
                  <div className="text-xs font-semibold text-[#18181B]">Item Icon / Sprite</div>
                  <p className="text-xs text-[#71717A]">
                    Displayed flat in Inventory, 8-slot Hotbar, Grand Exchange, and bobbing on ground drops.
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setSpriteModalOpen(true)}
                      className="px-3 py-1.5 rounded-lg border border-[#DCD9D0] bg-white hover:bg-[#F3F1EC] text-xs font-medium text-[#18181B] cursor-pointer"
                    >
                      {activeSpriteUrl ? "Regenerate / Replace Icon" : "Generate or Upload Icon"}
                    </button>
                  </div>
                </div>
              </div>

              {/* General Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-[#71717A]">Name</span>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      patch("name", val);
                      if (!items.some((i) => i.id === draft.id)) {
                        const s = slugify(val);
                        patch("id", s);
                        patch("iconKey", s);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs text-[#18181B]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-[#71717A]">Top Category</span>
                  <select
                    value={draft.topCategory}
                    onChange={(e) => patch("topCategory", e.target.value as ItemTopCategory)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs"
                  >
                    {ITEM_TOP_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-[#71717A]">Sub-Type</span>
                  <select
                    value={draft.category}
                    onChange={(e) => patch("category", e.target.value as ItemDef["category"])}
                    className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs"
                  >
                    <option value="consumable">Consumable / Potion</option>
                    <option value="scroll">Scroll</option>
                    <option value="weapon">Weapon</option>
                    <option value="armor">Armor</option>
                    <option value="tool">Tool (Pickaxe / Axe)</option>
                    <option value="ore">Ore / Resource</option>
                    <option value="loot">Monster Drop / Reagent</option>
                    <option value="event">Event / Seasonal</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-[#71717A]">Gold Value</span>
                  <input
                    type="number"
                    min={0}
                    value={draft.goldValue}
                    onChange={(e) => patch("goldValue", Math.max(0, Number(e.target.value)))}
                    className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                  />
                </label>

                <div className="flex items-center gap-4 pt-1">
                  <label className="flex items-center gap-2 text-xs text-[#3F3F46] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.stackable}
                      onChange={(e) => {
                        patch("stackable", e.target.checked);
                        patch("maxStack", e.target.checked ? 9999 : 1);
                      }}
                      className="accent-[#18181B]"
                    />
                    Stackable
                  </label>
                  {draft.stackable && (
                    <label className="flex items-center gap-1.5 text-xs text-[#71717A]">
                      <span>Max</span>
                      <input
                        type="number"
                        min={1}
                        value={draft.maxStack}
                        onChange={(e) => patch("maxStack", Math.max(1, Number(e.target.value)))}
                        className="w-20 px-2 py-1 rounded border border-[#DCD9D0] text-[#18181B] num"
                      />
                    </label>
                  )}
                </div>

                <label className="sm:col-span-2 flex flex-col gap-1">
                  <span className="text-[11px] text-[#71717A]">Description</span>
                  <textarea
                    rows={2}
                    value={draft.description}
                    onChange={(e) => patch("description", e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs text-[#18181B] resize-none"
                  />
                </label>
              </div>

              {/* Contextual Effects / Equipment Stats */}
              {(draft.topCategory === "consumables" || draft.category === "consumable") && (
                <div className="flex flex-col gap-3 pt-4 border-t border-[#F1EFEA]">
                  <div className="text-xs font-semibold text-[#18181B]">Consumable Effect</div>
                  <div className="grid grid-cols-3 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#71717A]">Heal HP</span>
                      <input
                        type="number"
                        min={0}
                        value={draft.healAmount ?? ""}
                        placeholder="—"
                        onChange={(e) =>
                          patch("healAmount", e.target.value ? Number(e.target.value) : undefined)
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#71717A]">Buff Type</span>
                      <select
                        value={draft.buffType ?? ""}
                        onChange={(e) =>
                          patch(
                            "buffType",
                            (e.target.value || undefined) as ItemDef["buffType"]
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs"
                      >
                        <option value="">None</option>
                        <option value="speed">Speed (+35%)</option>
                        <option value="strength">Strength (+28%)</option>
                        <option value="defense">Defense</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#71717A]">Buff Duration (s)</span>
                      <input
                        type="number"
                        min={1}
                        value={draft.buffDurationSec ?? ""}
                        placeholder="30"
                        onChange={(e) =>
                          patch(
                            "buffDurationSec",
                            e.target.value ? Number(e.target.value) : undefined
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                      />
                    </label>
                  </div>
                </div>
              )}

              {(draft.topCategory === "equipment" ||
                draft.topCategory === "starting" ||
                draft.category === "weapon" ||
                draft.category === "armor" ||
                draft.category === "tool") && (
                <div className="flex flex-col gap-3 pt-4 border-t border-[#F1EFEA]">
                  <div className="text-xs font-semibold text-[#18181B]">Equipment Stats</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#71717A]">Slot</span>
                      <select
                        value={draft.equipSlot ?? "weapon"}
                        onChange={(e) => patch("equipSlot", e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] bg-white text-xs"
                      >
                        <option value="weapon">Weapon</option>
                        <option value="shield">Shield</option>
                        <option value="helm">Helmet</option>
                        <option value="chest">Chest</option>
                        <option value="cape">Cape</option>
                        <option value="tool">Tool</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#71717A]">Req. Level</span>
                      <input
                        type="number"
                        min={1}
                        value={draft.requiredLevel ?? 1}
                        onChange={(e) =>
                          patch("requiredLevel", Math.max(1, Number(e.target.value)))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#71717A]">Attack Power</span>
                      <input
                        type="number"
                        min={0}
                        value={draft.attackPower ?? ""}
                        placeholder="—"
                        onChange={(e) =>
                          patch(
                            "attackPower",
                            e.target.value ? Number(e.target.value) : undefined
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-[#71717A]">Mining Power</span>
                      <input
                        type="number"
                        min={0}
                        value={draft.miningPower ?? ""}
                        placeholder="—"
                        onChange={(e) =>
                          patch(
                            "miningPower",
                            e.target.value ? Number(e.target.value) : undefined
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#DCD9D0] text-xs num"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {draft && (
        <SpriteGeneratorModal
          open={spriteModalOpen}
          onClose={() => setSpriteModalOpen(false)}
          apiBase={apiBase}
          archetypeId="item_icon"
          entityName={draft.name}
          initialSlug={draft.iconKey || draft.id}
          initialPrompt={`${draft.name}, flat 2D RPG item icon in Curse of Aros 16-bit pixel art style`}
          initialSize={32}
          paletteColors={paletteColors}
          dyes={dyes}
          apiKey={apiKey}
          model={model}
          onChangeModel={onChangeModel}
          onApplied={async (res) => {
            const updated: ItemDef = {
              ...draft,
              iconKey: res.slug,
              spriteUrl: res.spriteUrl ?? draft.spriteUrl,
            };
            setDraft(updated);
            await onSpriteSaved();
            await onSaveItem(updated);
            setDirty(false);
          }}
        />
      )}
    </div>
  );
};
