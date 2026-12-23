import React from "react";
import type { ItemDef } from "@varendal/content-schema";
import type { InventorySlotState } from "@varendal/protocol";
import { getCoaUiKit } from "../game/coaPixelUi.js";

export type OpenModalKind =
  | null
  | "inventory"
  | "pets"
  | "skills"
  | "craft"
  | "boosts"
  | "wardrobe"
  | "shop"
  | "bank"
  | "chat"
  | "settings"
  | "map";

interface BottomHudBarProps {
  hp: number;
  maxHp: number;
  level: number;
  hotbar: Array<InventorySlotState | null>;
  itemsById: Map<string, ItemDef>;
  uiIconUrls: Record<string, string>;
  activeModal: OpenModalKind;
  onOpenModal: (modal: OpenModalKind) => void;
  onUseSlot: (idx: number) => void;
  layoutTransform?: { dx: number; dy: number; scale: number };
}

const CHARACTER_MODALS = new Set<OpenModalKind>([
  "inventory",
  "pets",
  "skills",
  "craft",
  "boosts",
  "wardrobe",
  "shop",
]);

/**
 * Authentic Curse-of-Aros Bottom-Center Unified 3× Pixel HUD (matching 2× CoA HUD reference):
 * - EXACT flush width lock: 8 × 54px translucent hotbar slots + 7 × 3px gaps = 453px,
 *   and the top Health / Level / 4-Icon bar matches that exact 453px width pixel-for-pixel!
 * - Every 9-slice border (9px = 3 art px) and every icon (14×14 @ 3× = 42×42) shares
 *   the exact same 3× texel grid as the PixiJS game world sprites.
 */
export const BottomHudBar: React.FC<BottomHudBarProps> = ({
  hp,
  maxHp,
  level,
  hotbar,
  itemsById,
  uiIconUrls,
  activeModal,
  onOpenModal,
  onUseSlot,
  layoutTransform,
}) => {
  const ui = getCoaUiKit();
  const hpPct = Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));

  const toggle = (m: Exclude<OpenModalKind, null>) => {
    if (m === "inventory" && CHARACTER_MODALS.has(activeModal)) {
      onOpenModal(null);
      return;
    }
    onOpenModal(activeModal === m ? null : m);
  };

  const dx = layoutTransform?.dx ?? 0;
  const dy = layoutTransform?.dy ?? 0;
  const scale = layoutTransform?.scale ?? 1;
  const isBagOpen = CHARACTER_MODALS.has(activeModal);

  return (
    <div
      style={{
        bottom: "calc(8px + env(safe-area-inset-bottom, 0px))",
        transform: `translate(calc(-50% + ${dx}px), ${dy}px) scale(${scale})`,
        transformOrigin: "bottom center",
      }}
      className="fixed left-1/2 z-20 inline-flex flex-col items-stretch gap-[3px] w-[453px] pointer-events-auto"
    >
      {/* Top Status & 4 Pixel Icon Strip — EXACT 100% FLUSH WIDTH WITH THE 8 HOTBAR SLOTS BELOW */}
      <div className="coa-hud-bar w-full px-1.5 py-0.5 flex items-center justify-between gap-2.5">
        {/* Health Bar */}
        <div className="flex flex-col gap-[3px] flex-1 min-w-0">
          <div className="text-[19px] text-[#fff8e7] pixel-text leading-[0.9] text-center whitespace-nowrap">
            Health : {hp} / {maxHp}
          </div>
          <div className="coa-hp-track h-[18px] w-full overflow-hidden relative">
            <div
              style={{ width: `${hpPct}%` }}
              className="coa-hp-fill h-full transition-[width] duration-150"
            />
          </div>
        </div>

        {/* Combat Level */}
        <div className="flex flex-col items-center leading-[0.88] w-[46px] flex-shrink-0">
          <span className="text-[17px] text-[#f5ebd2] pixel-text">Level</span>
          <span className="text-[22px] text-[#ffe14d] pixel-text mt-[2px]">
            {level}
          </span>
        </div>

        {/* 4 Authentic Borderless 14×14 @ 3× = 42×42 Pixel HUD Icons */}
        <div className="flex items-center gap-[6px] flex-shrink-0">
          <button
            type="button"
            onClick={() => toggle("settings")}
            title="Settings"
            aria-label="Settings"
            className={`w-[42px] h-[42px] flex items-center justify-center cursor-pointer transition-transform active:scale-95 ${
              activeModal === "settings" ? "brightness-125 scale-105" : "hover:brightness-115"
            }`}
          >
            <img
              src={ui.icons.hud_settings}
              alt="Settings"
              className="w-[42px] h-[42px] pixel-img pointer-events-none"
              draggable={false}
            />
          </button>

          <button
            type="button"
            onClick={() => toggle("map")}
            title="World Map"
            aria-label="World Map"
            className={`w-[42px] h-[42px] flex items-center justify-center cursor-pointer transition-transform active:scale-95 ${
              activeModal === "map" ? "brightness-125 scale-105" : "hover:brightness-115"
            }`}
          >
            <img
              src={ui.icons.hud_map}
              alt="World Map"
              className="w-[42px] h-[42px] pixel-img pointer-events-none"
              draggable={false}
            />
          </button>

          <button
            type="button"
            onClick={() => toggle("chat")}
            title="Chat [Enter]"
            aria-label="Chat"
            className={`w-[42px] h-[42px] flex items-center justify-center cursor-pointer transition-transform active:scale-95 ${
              activeModal === "chat" ? "brightness-125 scale-105" : "hover:brightness-115"
            }`}
          >
            <img
              src={ui.icons.hud_chat}
              alt="Chat"
              className="w-[42px] h-[42px] pixel-img pointer-events-none"
              draggable={false}
            />
          </button>

          <button
            type="button"
            onClick={() => toggle("inventory")}
            title="Inventory, Skills & Cosmetics [I]"
            aria-label="Inventory"
            className={`w-[42px] h-[42px] flex items-center justify-center cursor-pointer transition-transform active:scale-95 ${
              isBagOpen ? "brightness-125 scale-105" : "hover:brightness-115"
            }`}
          >
            <img
              src={ui.icons.hud_bag}
              alt="Inventory"
              className="w-[42px] h-[42px] pixel-img pointer-events-none"
              draggable={false}
            />
          </button>
        </div>
      </div>

      {/* Bottom Row: 8 × 54px Translucent Hotbar Slots + 7 × 3px Gaps = EXACT 453px */}
      <div className="flex items-center gap-[3px] w-full">
        {Array.from({ length: 8 }).map((_, idx) => {
          const slot = hotbar[idx] ?? null;
          const item = slot ? itemsById.get(slot.itemId) : undefined;
          const iconUrl = item ? uiIconUrls[item.iconKey] : undefined;

          return (
            <button
              key={idx}
              type="button"
              onClick={() => onUseSlot(idx)}
              title={
                item
                  ? `[${idx + 1}] ${item.name} — ${item.description}`
                  : `Hotbar Slot ${idx + 1}`
              }
              className="coa-slot w-[54px] h-[54px] relative flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95 transition-transform flex-shrink-0"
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
            </button>
          );
        })}
      </div>
    </div>
  );
};
