import React, { useEffect, useRef, useState } from "react";
import { getCoaUiKit } from "../game/coaPixelUi.js";

interface VirtualJoystickProps {
  locked: boolean;
  onToggleLock: () => void;
  keyboardVec: { x: number; y: number };
  onVectorChange: (vec: { x: number; y: number }) => void;
  layoutTransform?: { dx: number; dy: number; scale: number };
}

const MAX_RADIUS = 36;

/**
 * Authentic CoA Pixelated Lockable Virtual Joystick (Bottom-Left, matching Screenshot 3):
 * - Crisp dithered pixel ring + chunky outlined pixel stone thumb nub (no smooth CSS circle/blur)
 * - Lock/Dynamic mode controlled cleanly in Settings -> Layout -> Lock joystick
 */
export const VirtualJoystick: React.FC<VirtualJoystickProps> = ({
  locked,
  keyboardVec,
  onVectorChange,
  layoutTransform,
}) => {
  const ui = getCoaUiKit();
  const [active, setActive] = useState(false);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const pointerIdRef = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const fixedBaseRef = useRef<HTMLDivElement | null>(null);

  const emitVec = (dx: number, dy: number) => {
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, MAX_RADIUS);
    const angle = Math.atan2(dy, dx);
    const kx = dist > 2 ? Math.cos(angle) * clamped : 0;
    const ky = dist > 2 ? Math.sin(angle) * clamped : 0;
    setKnob({ x: kx, y: ky });
    onVectorChange({
      x: Math.abs(kx) < 3 ? 0 : kx / MAX_RADIUS,
      y: Math.abs(ky) < 3 ? 0 : ky / MAX_RADIUS,
    });
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (pointerIdRef.current !== e.pointerId) return;
      emitVec(e.clientX - originRef.current.x, e.clientY - originRef.current.y);
    };
    const onUp = (e: PointerEvent) => {
      if (pointerIdRef.current !== e.pointerId) return;
      pointerIdRef.current = null;
      setActive(false);
      setAnchor(null);
      setKnob({ x: 0, y: 0 });
      onVectorChange({ x: 0, y: 0 });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [onVectorChange]);

  const handleZonePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== null) return;
    if ((e.target as HTMLElement).closest("button")) return;

    pointerIdRef.current = e.pointerId;
    setActive(true);

    if (locked && fixedBaseRef.current) {
      const rect = fixedBaseRef.current.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      originRef.current = { x: cx, y: cy };
      setAnchor(null);
      emitVec(e.clientX - cx, e.clientY - cy);
    } else {
      originRef.current = { x: e.clientX, y: e.clientY };
      setAnchor({ x: e.clientX, y: e.clientY });
      setKnob({ x: 0, y: 0 });
      onVectorChange({ x: 0, y: 0 });
    }
  };

  const displayKnobX = Math.round(active ? knob.x : keyboardVec.x * MAX_RADIUS * 0.85);
  const displayKnobY = Math.round(active ? knob.y : keyboardVec.y * MAX_RADIUS * 0.85);

  return (
    <>
      <div
        onPointerDown={handleZonePointerDown}
        className="fixed left-0 top-14 bottom-24 w-[44vw] max-w-[420px] z-10 touch-none"
        aria-label="Virtual Movement Joystick Area"
      />

      <div
        ref={fixedBaseRef}
        onPointerDown={handleZonePointerDown}
        style={
          !locked && active && anchor
            ? {
                left: `${Math.round(anchor.x - 54)}px`,
                top: `${Math.round(anchor.y - 54)}px`,
                bottom: "auto",
                transform: layoutTransform ? `scale(${layoutTransform.scale})` : undefined,
                transformOrigin: "center center",
              }
            : {
                left: "calc(18px + env(safe-area-inset-left, 0px))",
                bottom: "calc(14px + env(safe-area-inset-bottom, 0px))",
                transform: layoutTransform
                  ? `translate(${layoutTransform.dx}px, ${layoutTransform.dy}px) scale(${layoutTransform.scale})`
                  : undefined,
                transformOrigin: "bottom left",
              }
        }
        className={`fixed z-20 w-[108px] h-[108px] flex items-center justify-center touch-none transition-opacity duration-100 ${
          active || Math.hypot(keyboardVec.x, keyboardVec.y) > 0.1 ? "opacity-95" : "opacity-75"
        }`}
      >
        <img
          src={ui.icons.joystick_ring}
          alt=""
          className="w-[108px] h-[108px] pixel-img pointer-events-none"
          draggable={false}
        />
        <img
          src={ui.icons.joystick_knob}
          alt=""
          style={{
            transform: `translate(${displayKnobX}px, ${displayKnobY}px)`,
          }}
          className="absolute w-[42px] h-[42px] pixel-img pointer-events-none"
          draggable={false}
        />
      </div>
    </>
  );
};
