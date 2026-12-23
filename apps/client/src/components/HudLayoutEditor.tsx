import React, { useEffect, useRef, useState } from "react";

export type HudWidgetId = "chat" | "joystick" | "bottomBar" | "actions";

export interface HudWidgetTransform {
  dx: number;
  dy: number;
  scale: number;
}

export type HudLayoutConfig = Record<HudWidgetId, HudWidgetTransform>;

export const DEFAULT_HUD_LAYOUT: HudLayoutConfig = {
  chat: { dx: 0, dy: 0, scale: 1 },
  joystick: { dx: 0, dy: 0, scale: 1 },
  bottomBar: { dx: 0, dy: 0, scale: 1 },
  actions: { dx: 0, dy: 0, scale: 1 },
};

const STORAGE_KEY = "varendal_hud_layout_v1";

const WIDGET_META: Record<
  HudWidgetId,
  {
    label: string;
    boxClass: string;
    origin: string;
    centeredX?: boolean;
  }
> = {
  chat: {
    label: "Chat Feed",
    boxClass: "top-1 left-2 w-[260px] h-[96px]",
    origin: "top left",
  },
  joystick: {
    label: "Virtual Joystick",
    boxClass: "left-6 bottom-6 w-[104px] h-[104px] rounded-full",
    origin: "bottom left",
  },
  bottomBar: {
    label: "Bottom HUD Bar",
    boxClass: "bottom-2.5 left-1/2 w-[390px] max-w-[66vw] h-[96px]",
    origin: "bottom center",
    centeredX: true,
  },
  actions: {
    label: "Attack & Interact",
    boxClass: "right-5 bottom-5 w-[92px] h-[168px]",
    origin: "bottom right",
  },
};

function sanitizeTransform(raw: unknown): HudWidgetTransform {
  const obj = (raw ?? {}) as Partial<HudWidgetTransform>;
  const dx = Number.isFinite(obj.dx) ? Math.max(-420, Math.min(420, Number(obj.dx))) : 0;
  const dy = Number.isFinite(obj.dy) ? Math.max(-320, Math.min(320, Number(obj.dy))) : 0;
  const scale = Number.isFinite(obj.scale)
    ? Math.max(0.75, Math.min(1.35, Number(obj.scale)))
    : 1;
  return { dx, dy, scale };
}

export function loadHudLayout(): HudLayoutConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_HUD_LAYOUT);
    const parsed = JSON.parse(raw) as Partial<HudLayoutConfig>;
    return {
      chat: sanitizeTransform(parsed.chat),
      joystick: sanitizeTransform(parsed.joystick),
      bottomBar: sanitizeTransform(parsed.bottomBar),
      actions: sanitizeTransform(parsed.actions),
    };
  } catch {
    return structuredClone(DEFAULT_HUD_LAYOUT);
  }
}

export function saveHudLayout(layout: HudLayoutConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // ignore storage limits
  }
}

interface HudLayoutEditorProps {
  layout: HudLayoutConfig;
  onChange: (next: HudLayoutConfig) => void;
  onReset: () => void;
  onDone: () => void;
}

/**
 * Authentic Curse-of-Aros HUD Layout Editor:
 * Lets mobile and desktop players drag and scale each HUD widget (Joystick, Bottom Bar,
 * Action Buttons, Chat Feed) live over the game world and persist locally.
 */
export const HudLayoutEditor: React.FC<HudLayoutEditorProps> = ({
  layout,
  onChange,
  onReset,
  onDone,
}) => {
  const [selected, setSelected] = useState<HudWidgetId>("actions");
  const dragRef = useRef<{
    id: HudWidgetId;
    pointerId: number;
    startX: number;
    startY: number;
    origDx: number;
    origDy: number;
  } | null>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const dx = Math.max(-420, Math.min(420, Math.round(drag.origDx + (e.clientX - drag.startX))));
      const dy = Math.max(-320, Math.min(320, Math.round(drag.origDy + (e.clientY - drag.startY))));
      const current = layoutRef.current;
      onChange({
        ...current,
        [drag.id]: { ...current[drag.id], dx, dy },
      });
    };
    const onUp = (e: PointerEvent) => {
      if (dragRef.current?.pointerId === e.pointerId) {
        dragRef.current = null;
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [onChange]);

  const activeT = layout[selected];

  return (
    <div className="fixed inset-0 z-40 bg-[#0b0e18]/42 pointer-events-auto">
      {/* Top Control Bar */}
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 coa-panel flex flex-wrap items-center justify-center gap-2 max-w-[94vw]">
        <div className="coa-header-pill px-2.5 py-0.5 text-[12px] font-bold">
          HUD Layout Editor
        </div>

        <div className="flex items-center gap-1">
          {(Object.keys(WIDGET_META) as HudWidgetId[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setSelected(id)}
              className={`px-2 py-0.5 text-[11px] font-bold pixel-text cursor-pointer ${
                selected === id
                  ? "coa-setting-value text-[#ffe44d]"
                  : "coa-setting-label text-[#fff6e0] hover:brightness-110"
              }`}
            >
              {WIDGET_META[id].label}
            </button>
          ))}
        </div>

        <label className="coa-well px-2 py-0.5 flex items-center gap-2 text-[11px] text-[#fff4d6]">
          <span className="font-bold">Scale</span>
          <input
            type="range"
            min={0.75}
            max={1.35}
            step={0.05}
            value={activeT.scale}
            onChange={(e) =>
              onChange({
                ...layout,
                [selected]: { ...activeT, scale: Number(e.target.value) },
              })
            }
            className="w-20 accent-[#ffe14d] cursor-pointer"
          />
          <span className="text-[#ffe14d] font-bold w-9 text-right">
            {Math.round(activeT.scale * 100)}%
          </span>
        </label>

        <button
          type="button"
          onClick={onReset}
          className="coa-btn-stone px-2.5 py-0.5 text-[11px] font-bold text-[#1f1913] cursor-pointer hover:brightness-110"
        >
          Reset Defaults
        </button>

        <button
          type="button"
          onClick={onDone}
          className="coa-btn-green px-3 py-0.5 text-[12px] font-bold pixel-text cursor-pointer hover:brightness-110"
        >
          Save & Done
        </button>
      </div>

      <div className="fixed top-[76px] left-1/2 -translate-x-1/2 z-40 pointer-events-none text-[11px] text-[#ffe44d] bg-[#14110d]/75 px-2.5 py-0.5 pixel-text">
        Drag any highlighted HUD region to reposition · Use Scale slider above
      </div>

      {/* Interactive Drag Handles Over Each Live HUD Region */}
      {(Object.keys(WIDGET_META) as HudWidgetId[]).map((id) => {
        const meta = WIDGET_META[id];
        const t = layout[id];
        const isSel = selected === id;
        const transform = meta.centeredX
          ? `translate(calc(-50% + ${t.dx}px), ${t.dy}px) scale(${t.scale})`
          : `translate(${t.dx}px, ${t.dy}px) scale(${t.scale})`;

        return (
          <div
            key={id}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSelected(id);
              dragRef.current = {
                id,
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                origDx: t.dx,
                origDy: t.dy,
              };
            }}
            style={{
              transform,
              transformOrigin: meta.origin,
            }}
            className={`fixed z-40 cursor-grab active:cursor-grabbing flex flex-col items-center justify-center touch-none select-none border-2 border-dashed rounded-md transition-colors ${
              meta.boxClass
            } ${
              isSel
                ? "border-[#ffe14d] bg-[#ffe14d]/18 shadow-[0_0_0_2px_rgba(20,17,13,0.85)]"
                : "border-[#f5ebd2]/75 bg-[#17130f]/25 hover:bg-[#ffe14d]/10"
            }`}
          >
            <span className="px-2 py-0.5 bg-[#17130f]/88 border border-[#ffe14d]/70 rounded text-[10px] font-bold text-[#ffe478] pixel-text pointer-events-none">
              ✥ {meta.label}
            </span>
          </div>
        );
      })}
    </div>
  );
};
