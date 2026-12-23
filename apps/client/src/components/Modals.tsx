import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CosmeticSlot } from "@varendal/content-schema";
import {
  levelFromXp,
  levelProgressPercent,
  type CosmeticLoadout,
} from "@varendal/shared";
import type { SelfPlayerState } from "@varendal/protocol";
import { getCoaUiKit, type CoaUiIconKey } from "../game/coaPixelUi.js";
import type { ClientGameContent } from "../game/contentClient.js";
import type { OpenModalKind } from "./BottomHudBar.js";

export type CharacterTabKind =
  | "inventory"
  | "pets"
  | "skills"
  | "craft"
  | "boosts"
  | "wardrobe"
  | "shop";

interface CharacterModalProps {
  activeTab: CharacterTabKind;
  onChangeTab: (tab: CharacterTabKind) => void;
  selfState: SelfPlayerState;
  loadout: CosmeticLoadout;
  onChangeLoadout: (next: CosmeticLoadout) => void;
  content: ClientGameContent;
  uiIconUrls: Record<string, string>;
  onClose: () => void;
}

const SLOT_LABELS: Array<{ slot: CosmeticSlot; field: keyof CosmeticLoadout; label: string }> = [
  { slot: "weapon", field: "weaponId", label: "Weapon (Emissive Glow)" },
  { slot: "helm", field: "helmId", label: "Helmet" },
  { slot: "chest", field: "chestId", label: "Armor" },
  { slot: "cape", field: "capeId", label: "Cape / Wings" },
  { slot: "shield", field: "shieldId", label: "Off-Hand Shield" },
];

const LEFT_TABS: Array<{
  id: CharacterTabKind;
  label: string;
  icon: CoaUiIconKey;
  purple?: boolean;
  badgeDot?: boolean;
}> = [
  { id: "inventory", label: "Inventory", icon: "tab_bag" },
  { id: "pets", label: "Pets & Companions", icon: "tab_pets" },
  { id: "skills", label: "Skills", icon: "tab_skills" },
  { id: "craft", label: "Crafting & Quests", icon: "tab_craft" },
  { id: "boosts", label: "Boosts & Rewards", icon: "tab_lamp", purple: true, badgeDot: true },
];

const RIGHT_TABS: Array<{
  id: CharacterTabKind;
  label: string;
  icon: CoaUiIconKey;
}> = [
  { id: "wardrobe", label: "Cosmetics & GPU Dyes", icon: "tab_wardrobe" },
  { id: "shop", label: "Shard Shop", icon: "tab_shop" },
];

const TAB_TITLES: Record<CharacterTabKind, string> = {
  inventory: "Inventory",
  pets: "Pets",
  skills: "Skills",
  craft: "Crafting",
  boosts: "Boosts",
  wardrobe: "Cosmetics",
  shop: "Shop",
};

/**
 * Authentic Curse-of-Aros Unified 3× Pixel Character / Backpack Modal:
 * - Every frame border, corner clasp, slot pocket, stat icon, tab icon, and gold-rimmed Buy button
 *   is locked to the exact same 3× pixel grid as the game world sprites (zero fractional scaling!).
 */
export const CharacterModal: React.FC<CharacterModalProps> = ({
  activeTab,
  onChangeTab,
  selfState,
  loadout,
  onChangeLoadout,
  content,
  uiIconUrls,
  onClose,
}) => {
  const ui = getCoaUiKit();
  const meleeLvl = levelFromXp(selfState.meleeXp);
  const meleePct = levelProgressPercent(selfState.meleeXp);
  const miningLvl = levelFromXp(selfState.miningXp);
  const miningPct = levelProgressPercent(selfState.miningXp);
  const woodcutLvl = levelFromXp(selfState.woodcuttingXp);
  const woodcutPct = levelProgressPercent(selfState.woodcuttingXp);
  const weaponDef = content.cosmeticsById.get(loadout.weaponId);
  const weaponIconKey = `weapon_${weaponDef?.styleKey ?? "glacial"}`;
  const weaponIconUrl = uiIconUrls[weaponIconKey];
  const atkPower = weaponDef?.attackPowerBonus ?? 18;

  // 48×48 (16×16 @ 3×) carved tan equipment pocket holding exact 36×36 (12×12 @ 3×) silhouette/item
  const renderEquipSlot = (label: string, silKey: CoaUiIconKey, equippedImg?: string) => (
    <div
      title={label}
      className="coa-slot-light w-[48px] h-[48px] flex items-center justify-center relative flex-shrink-0"
    >
      {equippedImg ? (
        <img
          src={equippedImg}
          alt={label}
          className="w-[36px] h-[36px] -m-[3px] pixel-img pointer-events-none"
          draggable={false}
        />
      ) : (
        <img
          src={ui.icons[silKey]}
          alt={label}
          className="w-[36px] h-[36px] -m-[3px] pixel-img opacity-85 pointer-events-none"
          draggable={false}
        />
      )}
    </div>
  );

  return (
    <div
      className={`fixed inset-0 z-40 flex items-center p-2 pointer-events-auto ${
        activeTab === "wardrobe"
          ? "justify-end bg-black/15 pr-4"
          : "justify-center bg-black/50"
      }`}
    >
      <div className="relative flex items-start">
        {/* Left 5 Chunky 3× CoA Side Tabs (60×54 holding exact 42×42 icons!) */}
        <div className="flex flex-col gap-[6px] -mr-[12px] mt-5 z-10">
          {LEFT_TABS.map((t) => {
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                title={t.label}
                aria-label={t.label}
                data-active={isActive ? "true" : "false"}
                className="coa-tab-left w-[60px] h-[54px] flex items-center justify-center relative cursor-pointer hover:brightness-110"
              >
                {t.purple && (
                  <span className="absolute -inset-[3px] bg-[#6b21a8]/80 pointer-events-none" />
                )}
                <img
                  src={ui.icons[t.icon]}
                  alt={t.label}
                  className="w-[42px] h-[42px] -m-[6px] pixel-img relative z-10 pointer-events-none"
                  draggable={false}
                />
                {t.badgeDot && (
                  <span className="absolute -top-2 -left-2 w-[12px] h-[12px] bg-[#ef4444] border-[3px] border-[#0d0a08] z-20 pointer-events-none" />
                )}
              </button>
            );
          })}
        </div>

        {/* Main CoA 3× Pixel Modal Panel */}
        <div
          className={`coa-panel flex flex-col gap-[6px] max-h-[92vh] ${
            activeTab === "wardrobe"
              ? "w-[min(480px,80vw)]"
              : "w-[min(804px,86vw)]"
          }`}
        >
          {/* Recessed Bronze Header Trough */}
          <div className="coa-trough flex items-center justify-between gap-2 px-1 py-0.5">
            <div className="coa-header-pill px-3 py-0 text-[24px] leading-none min-w-[185px]">
              {TAB_TITLES[activeTab]}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Panel"
              className="w-[36px] h-[36px] flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95 flex-shrink-0"
            >
              <img
                src={ui.icons.sprite_close_x}
                alt="Close"
                className="w-[36px] h-[36px] pixel-img pointer-events-none"
                draggable={false}
              />
            </button>
          </div>

          {/* Inner Parchment Surface */}
          <div className="coa-panel-inner flex-1 min-h-0 overflow-y-auto coa-scroll p-2">
            {/* TAB 1: INVENTORY + EQUIPMENT PAPERDOLL + STAT CARDS */}
            {activeTab === "inventory" && (
              <div className="flex flex-wrap lg:flex-nowrap items-start justify-between gap-2.5">
                {/* 6×5 (30-slot) Carved Tan Inventory Grid (5×54 + 4×3 = 282px tall — flush with equip + stats!) */}
                <div className="grid grid-cols-6 gap-[3px] flex-shrink-0">
                  {selfState.inventory.slice(0, 30).map((slot, idx) => {
                    const item = slot ? content.itemsById.get(slot.itemId) : undefined;
                    const iconUrl = item ? uiIconUrls[item.iconKey] : undefined;
                    return (
                      <div
                        key={idx}
                        title={
                          item
                            ? `${item.name} ×${slot?.qty} — ${item.description}`
                            : "Empty Inventory Slot"
                        }
                        className="coa-slot-light w-[54px] h-[54px] relative flex items-center justify-center"
                      >
                        {slot && iconUrl && (
                          <>
                            <img
                              src={iconUrl}
                              alt={item?.name ?? slot.itemId}
                              className="w-[36px] h-[36px] pixel-img pointer-events-none"
                              draggable={false}
                            />
                            <span className="absolute -top-1.5 -left-1 text-[16px] text-[#ffe44d] pixel-text leading-none">
                              {slot.qty}
                            </span>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Middle: Linked CoA Equipment Paperdoll + 3 Cyan Pet-Gear Slots (282px tall!) */}
                <div className="flex flex-col items-center gap-[12px] flex-shrink-0">
                  <div className="relative grid grid-cols-4 gap-[9px]">
                    {/* Chunky 3px connecting bronze grid bars behind equipment slots */}
                    <div className="pointer-events-none absolute left-[24px] right-[81px] top-[23px] h-[3px] bg-[#6e5d3e]" />
                    <div className="pointer-events-none absolute left-[24px] right-[81px] top-[80px] h-[3px] bg-[#6e5d3e]" />
                    <div className="pointer-events-none absolute left-[80px] top-[24px] bottom-[24px] w-[3px] bg-[#6e5d3e]" />
                    <div className="pointer-events-none absolute right-[23px] top-[80px] bottom-[24px] w-[3px] bg-[#6e5d3e]" />

                    {renderEquipSlot("Cape", "eq_cape")}
                    {renderEquipSlot("Helmet", "eq_helm")}
                    {renderEquipSlot("Amulet", "eq_amulet")}
                    {renderEquipSlot("Spellbook / Grimoire", "eq_book")}

                    {renderEquipSlot("Shield", "eq_shield")}
                    {renderEquipSlot("Armor", "eq_chest")}
                    {renderEquipSlot(weaponDef?.name ?? "Weapon", "eq_weapon", weaponIconUrl)}
                    {renderEquipSlot("Relic Slot 1", "eq_relic")}

                    <div />
                    {renderEquipSlot("Legs", "eq_legs")}
                    {renderEquipSlot("Gloves", "eq_gloves")}
                    {renderEquipSlot("Relic Slot 2", "eq_relic")}

                    <div />
                    {renderEquipSlot("Boots", "eq_boots")}
                    {renderEquipSlot("Ring", "eq_ring")}
                    {renderEquipSlot("Relic Slot 3", "eq_relic")}
                  </div>

                  {/* Bottom Cyan Pet Equipment Row (3 connected 48×48 cyan pockets) */}
                  <div className="relative flex items-center gap-[9px] self-start">
                    <div className="pointer-events-none absolute left-4 right-4 top-1/2 -translate-y-1/2 h-[3px] bg-[#0284c7]" />
                    {[
                      { label: "Pet Collar (Coming soon)", icon: "eq_pet_collar" as CoaUiIconKey },
                      { label: "Pet Companion (Coming soon)", icon: "eq_pet_mask" as CoaUiIconKey },
                      { label: "Pet Relic (Coming soon)", icon: "eq_pet_charm" as CoaUiIconKey },
                    ].map((ps) => (
                      <div
                        key={ps.label}
                        title={ps.label}
                        className="coa-slot-cyan w-[48px] h-[48px] relative z-10 flex items-center justify-center"
                      >
                        <img
                          src={ui.icons[ps.icon]}
                          alt={ps.label}
                          className="w-[36px] h-[36px] -m-[3px] pixel-img pointer-events-none"
                          draggable={false}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Far Right: 4 Stacked CoA Stat Cards (4 × 66px + 3 × 6px = 282px — DEAD FLUSH, ZERO SCROLL!) */}
                <div className="flex flex-col gap-[6px] w-[124px] flex-shrink-0">
                  {[
                    [
                      { icon: "stat_def" as CoaUiIconKey, val: `+${selfState.defStat}`, title: "Defence" },
                      { icon: "stat_hp" as CoaUiIconKey, val: `+${selfState.hpStat}`, title: "HP Bonus" },
                    ],
                    [
                      { icon: "stat_atk" as CoaUiIconKey, val: `+${atkPower}`, title: "Accuracy / Attack" },
                      { icon: "stat_str" as CoaUiIconKey, val: `+${meleeLvl}`, title: "Strength" },
                    ],
                    [
                      { icon: "stat_mag" as CoaUiIconKey, val: "+0", title: "Magic Accuracy" },
                      { icon: "stat_spell" as CoaUiIconKey, val: "+0", title: "Magic Power" },
                    ],
                    [
                      { icon: "stat_luck" as CoaUiIconKey, val: "0", title: "Luck / Drop Rate" },
                      { icon: "stat_range" as CoaUiIconKey, val: "0", title: "Ranged Power" },
                    ],
                  ].map((group, gi) => (
                    <div key={gi} className="coa-stat-card p-0 flex flex-col gap-[2px]">
                      {group.map((row) => (
                        <div
                          key={row.title}
                          title={row.title}
                          className="flex items-center gap-[3px] leading-none"
                        >
                          <img
                            src={ui.icons[row.icon]}
                            alt={row.title}
                            className="w-[27px] h-[27px] pixel-img flex-shrink-0"
                            draggable={false}
                          />
                          <div className="coa-stat-pill flex-1 text-center text-[18px] text-[#fff8e7] leading-[0.82] py-0">
                            {row.val}
                          </div>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 2: SKILLS */}
            {activeTab === "skills" && (
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="coa-well p-2.5 text-[18px] text-[#f2e5c6] sm:w-[220px] flex flex-col gap-2">
                  <div className="text-[22px] text-[#ffe14d] pixel-text leading-none">Your Skills</div>
                  <div className="text-[18px] text-[#dfd19d] leading-none">
                    Total XP:{" "}
                    {(
                      selfState.meleeXp +
                      selfState.miningXp +
                      selfState.woodcuttingXp
                    ).toLocaleString()}
                  </div>
                  <p className="text-[16px] leading-tight text-[#cfc09d]">
                    Train Melee in combat, Mine ore veins, and Chop trees to level up your
                    adventurer. Additional CoA skills (Smithing, Fishing, Alchemy, Magic) will unlock
                    as items are added.
                  </p>
                </div>

                <div className="flex-1 grid grid-cols-2 gap-1.5">
                  {[
                    { name: "Melee", level: meleeLvl, pct: meleePct, xp: selfState.meleeXp },
                    { name: "Mining", level: miningLvl, pct: miningPct, xp: selfState.miningXp },
                    {
                      name: "Woodcutting",
                      level: woodcutLvl,
                      pct: woodcutPct,
                      xp: selfState.woodcuttingXp,
                    },
                    { name: "Magic", level: 1, pct: 0, xp: 0 },
                    { name: "Smithing", level: 1, pct: 0, xp: 0 },
                    { name: "Fishing", level: 1, pct: 0, xp: 0 },
                    { name: "Alchemy", level: 1, pct: 0, xp: 0 },
                    { name: "Sailing", level: 1, pct: 0, xp: 0 },
                  ].map((sk) => (
                    <div key={sk.name} className="coa-well p-1.5 flex flex-col gap-1 text-[#fff4d6]">
                      <div className="flex items-center justify-between leading-none">
                        <span className="text-[19px] pixel-text">{sk.name}</span>
                        <span className="text-[21px] text-[#ffe14d] pixel-text">{sk.level}</span>
                      </div>
                      <div className="coa-hp-track h-[18px] overflow-hidden relative">
                        <div
                          style={{ width: `${sk.pct}%` }}
                          className="h-full bg-[#e6b317] shadow-[inset_0_3px_0_#ffe470,inset_0_-3px_0_#9e7109]"
                        />
                        <span className="absolute inset-0 text-[15px] text-center leading-[14px] text-white pixel-text">
                          {sk.pct.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* RIGHT TAB 1: COSMETIC WARDROBE & LIVE GPU DYE STUDIO */}
            {activeTab === "wardrobe" && (
              <div className="flex flex-col gap-2">
                <div className="coa-well p-2 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[18px] text-[#f5e7c4] leading-none">
                    <span className="pixel-text">Armor Dye Palette</span>
                    <span className="text-[#7dd3fc]">
                      {content.dyesById.get(loadout.dyeId)?.name}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {content.dyes.map((dye) => {
                      const selected = loadout.dyeId === dye.id;
                      return (
                        <button
                          key={dye.id}
                          type="button"
                          onClick={() => onChangeLoadout({ ...loadout, dyeId: dye.id })}
                          title={dye.name}
                          className={`p-1 border-[3px] flex flex-col items-center gap-0.5 cursor-pointer ${
                            selected
                              ? "border-[#ffe14d] bg-[#6e5d45]"
                              : "border-[#0d0a08] bg-[#362d22] hover:bg-[#4d4031]"
                          }`}
                        >
                          <div className="flex w-full h-3.5 border-2 border-[#0d0a08]">
                            {dye.ramp.map((hex, i) => (
                              <span
                                key={i}
                                style={{ backgroundColor: hex }}
                                className="flex-1 h-full"
                              />
                            ))}
                          </div>
                          <span className="text-[15px] leading-none text-[#f3e6c8] truncate w-full text-center">
                            {dye.name.split(" ")[0]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  {SLOT_LABELS.map(({ slot, field, label }) => {
                    const options = content.cosmetics.filter((c) => c.slot === slot);
                    return (
                      <div key={slot} className="coa-well p-2 flex flex-col gap-1">
                        <div className="text-[17px] leading-none text-[#e6d6ae]">{label}</div>
                        <div className="flex flex-wrap gap-1">
                          {options.map((opt) => {
                            const active = loadout[field] === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => onChangeLoadout({ ...loadout, [field]: opt.id })}
                                className={`px-2 py-0.5 text-[16px] leading-none border-[3px] cursor-pointer flex items-center gap-1 ${
                                  active
                                    ? "bg-[#3ca842] border-[#ffe14d] text-white pixel-text"
                                    : "bg-[#63543f] hover:bg-[#78664e] border-[#0d0a08] text-[#f5ebd2]"
                                }`}
                              >
                                {opt.emissiveHex && (
                                  <span
                                    style={{ backgroundColor: opt.emissiveHex }}
                                    className="w-2.5 h-2.5 inline-block border-2 border-[#0d0a08]"
                                  />
                                )}
                                {opt.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* PLACEHOLDER TABS (Pets, Crafting/Quests, Boosts, Shard Shop) */}
            {(activeTab === "pets" ||
              activeTab === "craft" ||
              activeTab === "boosts" ||
              activeTab === "shop") && (
              <div className="coa-well p-6 flex flex-col items-center justify-center text-center gap-2.5 min-h-[250px]">
                <img
                  src={
                    ui.icons[
                      activeTab === "pets"
                        ? "tab_pets"
                        : activeTab === "craft"
                        ? "tab_craft"
                        : activeTab === "boosts"
                        ? "tab_lamp"
                        : "tab_shop"
                    ]
                  }
                  alt=""
                  className="w-[42px] h-[42px] pixel-img"
                  draggable={false}
                />
                <div className="text-[24px] text-[#ffe14d] pixel-text leading-none">
                  {activeTab === "pets"
                    ? "Companions & Pets"
                    : activeTab === "craft"
                    ? "Crafting & Quests"
                    : activeTab === "boosts"
                    ? "Boosts & Daily Rewards"
                    : "Varendal Shard Shop"}
                </div>
                <p className="text-[18px] text-[#d6c9a8] max-w-sm leading-tight">
                  {activeTab === "pets"
                    ? "Companion slots (auto-pickup, combat, support & vanity pets) will connect here once pets are added."
                    : activeTab === "craft"
                    ? "Smithing recipes, reforging, and quest tracking will appear here as we add items & NPCs."
                    : activeTab === "boosts"
                    ? "Active XP scrolls, drop-rate boosts, and daily reward lamps will be managed here."
                    : "Cosmetic bundles, dye packs, and account upgrades will be available here."}
                </p>
              </div>
            )}
          </div>

          {/* Recessed Bronze Footer Trough: Gold + Shards + Gold-Rimmed Magenta Buy Button! */}
          <div className="coa-trough flex items-center gap-2 px-1 py-0.5">
            <div className="flex items-center gap-1.5 flex-1">
              <img
                src={ui.icons.cur_gold}
                alt="Gold"
                className="w-[36px] h-[36px] pixel-img flex-shrink-0"
                draggable={false}
              />
              <div className="coa-well px-2.5 py-0 flex items-center flex-1">
                <span className="text-[22px] text-[#ffe14d] leading-none ml-auto">
                  {selfState.gold.toLocaleString()}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 w-[160px]">
              <img
                src={ui.icons.cur_shards}
                alt="Shards"
                className="w-[36px] h-[36px] pixel-img flex-shrink-0"
                draggable={false}
              />
              <div className="coa-well px-2.5 py-0 flex items-center flex-1">
                <span className="text-[22px] text-[#f0abfc] leading-none ml-auto">
                  {selfState.shards}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onChangeTab("shop")}
              className="coa-btn-pink px-6 py-0 text-[24px] leading-none cursor-pointer hover:brightness-110 active:scale-95"
            >
              Buy
            </button>
          </div>
        </div>

        {/* Right 2 Chunky 3× CoA Side Tabs (Cosmetics/Wardrobe & Shard Shop) */}
        <div className="flex flex-col gap-[6px] -ml-[12px] self-end mb-5 z-10">
          {RIGHT_TABS.map((t) => {
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                title={t.label}
                aria-label={t.label}
                data-active={isActive ? "true" : "false"}
                className="coa-tab-right w-[60px] h-[54px] flex items-center justify-center cursor-pointer hover:brightness-110"
              >
                <img
                  src={ui.icons[t.icon]}
                  alt={t.label}
                  className="w-[42px] h-[42px] -m-[6px] pixel-img pointer-events-none"
                  draggable={false}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface SettingsModalProps {
  lockJoystick: boolean;
  hideNames: boolean;
  showChatPreview: boolean;
  showTimers: boolean;
  showAttackButton: boolean;
  authEmail?: string | null;
  onToggleLockJoystick: () => void;
  onToggleHideNames: () => void;
  onToggleChatPreview: () => void;
  onToggleShowTimers: () => void;
  onToggleAttackButton: () => void;
  onEditHudLayout: () => void;
  onLogout: () => void;
  onRespawn: () => void;
  onPlaceholderNotice: (msg: string) => void;
  onClose: () => void;
}

const VOLUME_STEPS = ["100%", "80%", "50%", "20%", "0%"];
const BUBBLE_SIZES = ["Small", "Medium", "Large"];

/** Authentic CoA Vertical Scrollable Unified 3× Pixel Settings Modal (matching Screenshots 5 & 6!) */
export const SettingsModal: React.FC<SettingsModalProps> = ({
  lockJoystick,
  hideNames,
  showChatPreview,
  showTimers,
  showAttackButton,
  onToggleLockJoystick,
  onToggleHideNames,
  onToggleChatPreview,
  onToggleShowTimers,
  onToggleAttackButton,
  onEditHudLayout,
  onLogout,
  onRespawn,
  onPlaceholderNotice,
  onClose,
}) => {
  const ui = getCoaUiKit();
  const [musicIdx, setMusicIdx] = useState(0);
  const [soundIdx, setSoundIdx] = useState(1);
  const [hidePets, setHidePets] = useState(false);
  const [bubbleIdx, setBubbleIdx] = useState(1);
  const [splitBar, setSplitBar] = useState(false);

  const renderRow = (label: string, value: string, onClick: () => void) => (
    <div key={label} className="flex items-center gap-[9px]">
      <div className="coa-setting-label flex-1 px-2 py-0 text-[18px] text-center leading-none">
        {label}
      </div>
      <button
        type="button"
        onClick={onClick}
        className="coa-setting-value w-[90px] py-0 text-[18px] text-center leading-none cursor-pointer hover:brightness-115 active:scale-95 flex-shrink-0"
      >
        {value}
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-3 pointer-events-auto">
      <div className="coa-panel w-[min(390px,90vw)] max-h-[88vh] flex flex-col gap-[6px]">
        {/* Recessed Bronze Header Trough */}
        <div className="coa-trough flex items-center justify-between gap-2 px-1 py-0.5">
          <div className="coa-header-pill px-3 py-0 text-[24px] leading-none flex-1 max-w-[230px]">
            Settings
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="w-[36px] h-[36px] flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95 flex-shrink-0"
          >
            <img
              src={ui.icons.sprite_close_x}
              alt="Close"
              className="w-[36px] h-[36px] pixel-img pointer-events-none"
              draggable={false}
            />
          </button>
        </div>

        {/* Scrollable Parchment Settings Body */}
        <div className="coa-panel-inner coa-scroll flex-1 min-h-0 overflow-y-auto px-2 py-2 flex flex-col gap-3">
          {/* Audio */}
          <div className="flex flex-col gap-[6px]">
            <div className="text-[22px] text-white pixel-text leading-none">Audio</div>
            {renderRow("Music volume", VOLUME_STEPS[musicIdx]!, () =>
              setMusicIdx((i) => (i + 1) % VOLUME_STEPS.length)
            )}
            {renderRow("Sound volume", VOLUME_STEPS[soundIdx]!, () =>
              setSoundIdx((i) => (i + 1) % VOLUME_STEPS.length)
            )}
          </div>

          {/* Game */}
          <div className="flex flex-col gap-[6px]">
            <div className="text-[22px] text-white pixel-text leading-none">Game</div>
            {renderRow("Hide player names", hideNames ? "Yes" : "No", onToggleHideNames)}
            {renderRow("Hide pet names", hidePets ? "Yes" : "No", () => setHidePets((v) => !v))}
            {renderRow("Chat preview", showChatPreview ? "Yes" : "No", onToggleChatPreview)}
          </div>

          {/* Layout */}
          <div className="flex flex-col gap-[6px]">
            <div className="text-[22px] text-white pixel-text leading-none">Layout</div>
            {renderRow("Lock joystick", lockJoystick ? "Yes" : "No", onToggleLockJoystick)}
            {renderRow("Chat bubble size", BUBBLE_SIZES[bubbleIdx]!, () =>
              setBubbleIdx((i) => (i + 1) % BUBBLE_SIZES.length)
            )}
            {renderRow("Split action bar", splitBar ? "Yes" : "No", () => setSplitBar((v) => !v))}
            {renderRow("Attack button", showAttackButton ? "Yes" : "No", onToggleAttackButton)}
            {renderRow("Show timers", showTimers ? "Yes" : "No", onToggleShowTimers)}
            {renderRow("Edit HUD layout", "Open", () => {
              onClose();
              onEditHudLayout();
            })}
          </div>

          {/* Account */}
          <div className="flex flex-col gap-2 pb-1">
            <div className="text-[22px] text-white pixel-text leading-none">Account</div>
            <button
              type="button"
              onClick={() => {
                onRespawn();
                onClose();
              }}
              className="text-[19px] text-[#ffe44d] pixel-text hover:underline cursor-pointer text-center leading-none"
            >
              Return to Glade Spawn
            </button>
            <button
              type="button"
              onClick={() => onPlaceholderNotice("Account deletion portal coming soon.")}
              className="text-[19px] text-[#ffe44d] pixel-text hover:underline cursor-pointer text-center leading-none"
            >
              Request Account Deletion
            </button>
            <button
              type="button"
              onClick={() => onPlaceholderNotice("Varendal Terms of Service (EULA) coming soon.")}
              className="text-[19px] text-white pixel-text hover:underline cursor-pointer text-center leading-none"
            >
              Terms of Service (EULA)
            </button>
          </div>
        </div>

        {/* Pinned Recessed Bronze Footer Trough with Orange-Rimmed Red Logout Button! */}
        <div className="coa-trough flex justify-center py-0.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="coa-btn-red px-10 py-0 text-[23px] leading-none cursor-pointer hover:brightness-110 active:scale-95"
          >
            Logout
          </button>
        </div>
      </div>
    </div>
  );
};

interface BankModalProps {
  selfState: SelfPlayerState;
  content: ClientGameContent;
  uiIconUrls: Record<string, string>;
  onTransfer: (direction: "deposit" | "withdraw", slotIndex: number, qty: number) => void;
  onClose: () => void;
}

/** Persistent Town Bank Chest Vault in matching Unified 3× Pixel Style */
export const BankModal: React.FC<BankModalProps> = ({
  selfState,
  content,
  uiIconUrls,
  onTransfer,
  onClose,
}) => {
  const ui = getCoaUiKit();
  const [transferMode, setTransferMode] = useState<"all" | "one">("all");
  const usedBank = selfState.bank.filter(Boolean).length;
  const usedInv = selfState.inventory.filter(Boolean).length;

  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-3 pointer-events-auto">
      <div className="coa-panel w-[min(740px,92vw)] max-h-[88vh] flex flex-col gap-[6px]">
        <div className="coa-trough flex items-center justify-between gap-2 px-1 py-0.5">
          <div className="coa-header-pill px-3 py-0 text-[24px] leading-none">Town Bank</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTransferMode((m) => (m === "all" ? "one" : "all"))}
              className="coa-header-pill px-3 py-0 text-[18px] leading-none cursor-pointer hover:brightness-110"
            >
              Move: {transferMode === "all" ? "All" : "×1"}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Bank"
              className="w-[36px] h-[36px] flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95 flex-shrink-0"
            >
              <img
                src={ui.icons.sprite_close_x}
                alt="Close"
                className="w-[36px] h-[36px] pixel-img pointer-events-none"
                draggable={false}
              />
            </button>
          </div>
        </div>

        <div className="coa-panel-inner p-2 grid grid-cols-1 sm:grid-cols-2 gap-3 overflow-y-auto coa-scroll">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[18px] text-[#3b2f1f] leading-none">
              <span>Vault ({usedBank}/30)</span>
              <span className="text-[16px] text-[#5c4c31]">Click to withdraw</span>
            </div>
            <div className="coa-well p-1 grid grid-cols-6 gap-[3px]">
              {selfState.bank.slice(0, 30).map((slot, idx) => {
                const item = slot ? content.itemsById.get(slot.itemId) : undefined;
                const iconUrl = item ? uiIconUrls[item.iconKey] : undefined;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!slot}
                    onClick={() => {
                      if (!slot) return;
                      onTransfer("withdraw", idx, transferMode === "all" ? slot.qty : 1);
                    }}
                    title={item ? `Withdraw ${item.name} (×${slot?.qty})` : "Empty Vault Slot"}
                    className={`coa-slot-light w-[45px] h-[45px] relative flex items-center justify-center ${
                      slot ? "cursor-pointer hover:brightness-110" : "opacity-85"
                    }`}
                  >
                    {slot && iconUrl && (
                      <>
                        <img
                          src={iconUrl}
                          alt={item?.name ?? slot.itemId}
                          className="w-[33px] h-[33px] -m-[3px] pixel-img pointer-events-none"
                          draggable={false}
                        />
                        <span className="absolute -top-1 -left-1 text-[15px] text-[#ffe44d] pixel-text leading-none">
                          {slot.qty}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[18px] text-[#3b2f1f] leading-none">
              <span>Inventory ({usedInv}/30)</span>
              <span className="text-[16px] text-[#5c4c31]">Click to deposit</span>
            </div>
            <div className="coa-well p-1 grid grid-cols-6 gap-[3px]">
              {selfState.inventory.slice(0, 30).map((slot, idx) => {
                const item = slot ? content.itemsById.get(slot.itemId) : undefined;
                const iconUrl = item ? uiIconUrls[item.iconKey] : undefined;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!slot}
                    onClick={() => {
                      if (!slot) return;
                      onTransfer("deposit", idx, transferMode === "all" ? slot.qty : 1);
                    }}
                    title={item ? `Deposit ${item.name} (×${slot?.qty})` : "Empty Slot"}
                    className={`coa-slot-light w-[45px] h-[45px] relative flex items-center justify-center ${
                      slot ? "cursor-pointer hover:brightness-110" : "opacity-85"
                    }`}
                  >
                    {slot && iconUrl && (
                      <>
                        <img
                          src={iconUrl}
                          alt={item?.name ?? slot.itemId}
                          className="w-[33px] h-[33px] -m-[3px] pixel-img pointer-events-none"
                          draggable={false}
                        />
                        <span className="absolute -top-1 -left-1 text-[15px] text-[#ffe44d] pixel-text leading-none">
                          {slot.qty}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface WorldMapModalProps {
  content: ClientGameContent;
  playerTileX: number;
  playerTileY: number;
  playerFloor: number;
  renderWorldMap?: (canvas: HTMLCanvasElement, pixelsPerTile: number, floor: number) => void;
  isTileExplored?: (tx: number, ty: number, floor: number) => boolean;
  onClose: () => void;
}

/** Authentic CoA Draggable Real-Sprite World Map with Multi-Floor support, Fog of War & Orbiting Chevrons */
export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  content,
  playerTileX,
  playerTileY,
  playerFloor,
  renderWorldMap,
  isTileExplored,
  onClose,
}) => {
  const ui = getCoaUiKit();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);
  const hasCenteredRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [showMarkers, setShowMarkers] = useState(true);
  // Zoom levels span full 4-biome overview (2-3px/tile) up to crisp town sprite detail (16px/tile)
  const ZOOM_LEVELS = [2, 3, 4, 6, 8, 12, 16];
  const [zoom, setZoom] = useState(6);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (renderWorldMap) {
      renderWorldMap(canvas, zoom, playerFloor);
      return;
    }
    // Lightweight fallback if engine canvas isn't ready yet
    const fl = content.world.getFloor(playerFloor) ?? content.world.getFloor(0)!;
    canvas.width = fl.widthTiles * zoom;
    canvas.height = fl.heightTiles * zoom;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#101421";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, [content, zoom, playerFloor, renderWorldMap]);

  // Center on the player on initial open & when changing zoom or floor (preserving manual drag panning otherwise!)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const fl = content.world.getFloor(playerFloor) ?? content.world.getFloor(0)!;
    const px = (playerTileX - fl.minTileX) * zoom;
    const py = (playerTileY - fl.minTileY) * zoom;
    el.scrollLeft = Math.max(0, px - el.clientWidth / 2);
    el.scrollTop = Math.max(0, py - el.clientHeight / 2);
    hasCenteredRef.current = true;
  }, [content, zoom, playerFloor]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: el.scrollLeft,
      startScrollTop: el.scrollTop,
    };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragStateRef.current;
    const el = scrollRef.current;
    if (!d?.active || !el) return;
    el.scrollLeft = d.startScrollLeft - (e.clientX - d.startX);
    el.scrollTop = d.startScrollTop - (e.clientY - d.startY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragStateRef.current;
    if (d?.active) {
      if (e.currentTarget.hasPointerCapture(d.pointerId)) {
        e.currentTarget.releasePointerCapture(d.pointerId);
      }
      dragStateRef.current = null;
      setDragging(false);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) < 4) return;
    e.preventDefault();
    setZoom((z) => {
      const idx = ZOOM_LEVELS.indexOf(z);
      const cur = idx < 0 ? 3 : idx;
      return ZOOM_LEVELS[
        e.deltaY < 0 ? Math.min(ZOOM_LEVELS.length - 1, cur + 1) : Math.max(0, cur - 1)
      ]!;
    });
  };

  const { world } = content;
  const fl = world.getFloor(playerFloor) ?? world.getFloor(0)!;
  const tileRevealed = (tx: number, ty: number) =>
    isTileExplored ? isTileExplored(tx, ty, fl.floor) : true;
  const { bankProps, workshopProps, arcaneProps } = useMemo(() => {
    const bank: typeof fl.props = [];
    const workshop: typeof fl.props = [];
    const arcane: typeof fl.props = [];
    for (const p of fl.props) {
      if (p.kind === "bank_chest") bank.push(p);
      else if (p.kind === "forge_anvil") workshop.push(p);
      else if (p.kind === "arcane_table") arcane.push(p);
    }
    return { bankProps: bank, workshopProps: workshop, arcaneProps: arcane };
  }, [fl]);
  const floorPortals = fl.portals;
  const playerLeft = (playerTileX - fl.minTileX) * zoom;
  const playerTop = (playerTileY - fl.minTileY) * zoom;
  const floorTitle =
    fl.floor === 0
      ? "World Map"
      : fl.floor < 0
      ? "Underground Depths"
      : "Ironpeak Highlands";

  return (
    <div className="fixed inset-0 z-40 bg-black/55 flex items-center justify-center p-3 pointer-events-auto">
      <div className="coa-panel w-[min(700px,90vw)] h-[min(450px,86vh)] flex flex-col gap-[6px]">
        {/* Recessed Bronze Header Trough */}
        <div className="coa-trough flex items-center justify-between gap-2 px-1 py-0.5">
          <div className="coa-header-pill px-3 py-0 text-[24px] leading-none min-w-[175px]">
            {floorTitle}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMarkers((s) => !s)}
              className="coa-header-pill px-2.5 py-0 text-[18px] leading-none flex items-center gap-2 cursor-pointer hover:brightness-110"
            >
              <img
                src={showMarkers ? ui.icons.led_on : ui.icons.led_off}
                alt=""
                className="w-[24px] h-[24px] pixel-img"
                draggable={false}
              />
              <span className={showMarkers ? "text-[#ffe44d]" : "text-[#d9cca8]"}>
                Show markers
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close World Map"
              className="w-[36px] h-[36px] flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95 flex-shrink-0"
            >
              <img
                src={ui.icons.sprite_close_x}
                alt="Close"
                className="w-[36px] h-[36px] pixel-img pointer-events-none"
                draggable={false}
              />
            </button>
          </div>
        </div>

        {/* Draggable Map Viewport with Real Miniature Sprites, Fog of War & Stone + / - Controls */}
        <div className="coa-well relative flex-1 min-h-0 overflow-hidden">
          <div
            ref={scrollRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            className={`w-full h-full overflow-auto coa-scroll bg-[#080b13] flex select-none touch-none ${
              dragging ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            <div className="relative inline-block flex-shrink-0 m-auto">
              <canvas ref={canvasRef} className="pixel-img block pointer-events-none" />

              {showMarkers && (
                <>
                  {bankProps.map(
                    (bp, i) =>
                      tileRevealed(bp.x, bp.y) && (
                        <img
                          key={`bank-${i}`}
                          src={ui.icons.pin_bank}
                          alt="Town Bank"
                          title="Town Bank"
                          style={{
                            left: `${(bp.x - fl.minTileX) * zoom}px`,
                            top: `${(bp.y - fl.minTileY) * zoom}px`,
                          }}
                          className="absolute -translate-x-1/2 -translate-y-full w-[42px] h-[42px] pixel-img pointer-events-none"
                          draggable={false}
                        />
                      )
                  )}
                  {workshopProps.map(
                    (wp, i) =>
                      tileRevealed(wp.x, wp.y) && (
                        <img
                          key={`wk-${i}`}
                          src={ui.icons.pin_workshop}
                          alt="Timber Crafting Workshop"
                          title="Timber Crafting Workshop"
                          style={{
                            left: `${(wp.x - fl.minTileX) * zoom}px`,
                            top: `${(wp.y - fl.minTileY) * zoom}px`,
                          }}
                          className="absolute -translate-x-1/2 -translate-y-full w-[42px] h-[42px] pixel-img pointer-events-none"
                          draggable={false}
                        />
                      )
                  )}
                  {arcaneProps.map(
                    (ap, i) =>
                      tileRevealed(ap.x, ap.y) && (
                        <img
                          key={`arc-${i}`}
                          src={ui.icons.pin_arcane}
                          alt="Stone Arcane Sanctum"
                          title="Stone Arcane Sanctum"
                          style={{
                            left: `${(ap.x - fl.minTileX) * zoom}px`,
                            top: `${(ap.y - fl.minTileY) * zoom}px`,
                          }}
                          className="absolute -translate-x-1/2 -translate-y-full w-[42px] h-[42px] pixel-img pointer-events-none"
                          draggable={false}
                        />
                      )
                  )}
                  {floorPortals.map(
                    (pt) =>
                      tileRevealed(pt.x, pt.y) && (
                        <img
                          key={`portal-${pt.id}`}
                          src={ui.icons.pin_portal}
                          alt={pt.label}
                          title={`${pt.targetFloor < fl.floor ? "Descend" : "Climb"}: ${pt.label}`}
                          style={{
                            left: `${(pt.x - fl.minTileX) * zoom}px`,
                            top: `${(pt.y - fl.minTileY) * zoom}px`,
                          }}
                          className="absolute -translate-x-1/2 -translate-y-full w-[42px] h-[42px] pixel-img pointer-events-none"
                          draggable={false}
                        />
                      )
                  )}
                </>
              )}

              {/* Hero Head Pin + 4 Sleek Calmly Circling Golden-Yellow Chevrons (Authentic CoA!) */}
              <div
                style={{
                  left: `${playerLeft}px`,
                  top: `${playerTop}px`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-[44px] h-[44px] z-10 pointer-events-none"
              >
                <div className="coa-orbit-arrows absolute left-1/2 top-1/2 w-[44px] h-[44px]">
                  <img
                    src={ui.icons.pin_arrow_gold}
                    alt=""
                    className="absolute left-1/2 top-0 -translate-x-1/2 w-[10px] h-[9px] max-w-none pixel-img"
                    draggable={false}
                  />
                  <img
                    src={ui.icons.pin_arrow_gold}
                    alt=""
                    className="absolute right-0 top-1/2 -translate-y-1/2 rotate-90 w-[10px] h-[9px] max-w-none pixel-img"
                    draggable={false}
                  />
                  <img
                    src={ui.icons.pin_arrow_gold}
                    alt=""
                    className="absolute left-1/2 bottom-0 -translate-x-1/2 rotate-180 w-[10px] h-[9px] max-w-none pixel-img"
                    draggable={false}
                  />
                  <img
                    src={ui.icons.pin_arrow_gold}
                    alt=""
                    className="absolute left-0 top-1/2 -translate-y-1/2 -rotate-90 w-[10px] h-[9px] max-w-none pixel-img"
                    draggable={false}
                  />
                </div>
                <img
                  src={ui.icons.pin_hero_head}
                  alt="You"
                  title="Your Location"
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[24px] h-[24px] max-w-none pixel-img"
                  draggable={false}
                />
              </div>
            </div>
          </div>

          <div className="absolute top-2 right-2 z-20 flex flex-col gap-[6px]">
            <button
              type="button"
              onClick={() =>
                setZoom((z) => {
                  const idx = ZOOM_LEVELS.indexOf(z);
                  return ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, (idx < 0 ? 1 : idx) + 1)]!;
                })
              }
              aria-label="Zoom In"
              className="w-[36px] h-[36px] flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95"
            >
              <img
                src={ui.icons.sprite_plus}
                alt="+"
                className="w-[36px] h-[36px] pixel-img pointer-events-none"
                draggable={false}
              />
            </button>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => {
                  const idx = ZOOM_LEVELS.indexOf(z);
                  return ZOOM_LEVELS[Math.max(0, (idx < 0 ? 1 : idx) - 1)]!;
                })
              }
              aria-label="Zoom Out"
              className="w-[36px] h-[36px] flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95"
            >
              <img
                src={ui.icons.sprite_minus}
                alt="-"
                className="w-[36px] h-[36px] pixel-img pointer-events-none"
                draggable={false}
              />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export type { OpenModalKind };
