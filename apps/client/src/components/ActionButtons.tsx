import React from "react";
import type { InteractPrompt } from "../game/VarendalEngine.js";

interface ActionButtonsProps {
  weaponIconUrl: string;
  weaponName: string;
  attackHeld: boolean;
  onAttackChange: (held: boolean) => void;
  interactPrompt: InteractPrompt | null;
  interactIconUrl: string;
  isMining: boolean;
  onInteract: () => void;
  showAttackButton?: boolean;
  layoutTransform?: { dx: number; dy: number; scale: number };
}

/**
 * Authentic CoA Bottom-Right Unified 3× Action Buttons (matching 2× CoA HUD zoom):
 * - 72×72 (24×24 @ 3×) ivory-rimmed chunky pixel squares with exact 48×48 (16×16 @ 3×) icons inside.
 * - Context-sensitive Interact button auto-hides completely when out of range.
 */
export const ActionButtons: React.FC<ActionButtonsProps> = ({
  weaponIconUrl,
  weaponName,
  attackHeld,
  onAttackChange,
  interactPrompt,
  interactIconUrl,
  isMining,
  onInteract,
  showAttackButton = true,
  layoutTransform,
}) => {
  const dx = layoutTransform?.dx ?? 0;
  const dy = layoutTransform?.dy ?? 0;
  const scale = layoutTransform?.scale ?? 1;

  return (
    <div
      style={{
        right: "calc(18px + env(safe-area-inset-right, 0px))",
        bottom: "calc(14px + env(safe-area-inset-bottom, 0px))",
        transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
        transformOrigin: "bottom right",
      }}
      className="fixed z-20 flex flex-col items-end gap-2 pointer-events-none"
    >
      {/* Upper Button: Context-Sensitive Interact (AUTO-HIDES when out of range!) */}
      {interactPrompt && (
        <div className="flex flex-col items-end gap-1 pointer-events-auto">
          <span className="px-2 py-0.5 text-[17px] bg-[#14110d]/75 text-[#ffe44d] pixel-text whitespace-nowrap leading-none">
            {isMining
              ? interactPrompt.kind === "chop"
                ? "Chopping..."
                : "Mining..."
              : interactPrompt.label}
          </span>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onInteract();
            }}
            data-active={isMining ? "true" : "false"}
            className="coa-action-btn w-[72px] h-[72px] flex items-center justify-center cursor-pointer relative"
            aria-label={interactPrompt.label}
          >
            {interactIconUrl && (
              <img
                src={interactIconUrl}
                alt={interactPrompt.label}
                className="w-[48px] h-[48px] pixel-img pointer-events-none"
                draggable={false}
              />
            )}
          </button>
        </div>
      )}

      {/* Lower Button: Dedicated Hold-to-Attack Pixel Button (72×72 = 24×24 @ 3×) */}
      {showAttackButton && (
        <div className="flex flex-col items-end pointer-events-auto">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
              onAttackChange(true);
            }}
            onPointerUp={(e) => {
              e.preventDefault();
              onAttackChange(false);
            }}
            onPointerCancel={() => onAttackChange(false)}
            onLostPointerCapture={() => onAttackChange(false)}
            data-active={attackHeld ? "true" : "false"}
            title={`Hold to swing ${weaponName} [Space]`}
            className="coa-action-btn w-[72px] h-[72px] flex items-center justify-center cursor-pointer relative"
            aria-label="Attack (Hold for Melee AoE)"
          >
            {weaponIconUrl && (
              <img
                src={weaponIconUrl}
                alt={weaponName}
                className="w-[48px] h-[48px] pixel-img pointer-events-none"
                draggable={false}
              />
            )}
          </button>
        </div>
      )}
    </div>
  );
};
