import React from "react";
import { BRAND_CONFIG } from "../game/brandConfig.js";

interface RotateLandscapeOverlayProps {
  onTryLockLandscape: () => void;
}

/**
 * Enforces landscape-only play on phones & tablets (including iOS Home Screen PWAs where
 * Apple ignores `manifest.webmanifest` orientation and blocks `screen.orientation.lock`).
 */
export const RotateLandscapeOverlay: React.FC<RotateLandscapeOverlayProps> = ({
  onTryLockLandscape,
}) => {
  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#0b0e18]/97 px-6 text-center select-none touch-none">
      <div className="coa-panel max-w-[310px] w-full px-6 py-6 flex flex-col items-center gap-4">
        <div className="text-[32px] leading-none text-[#ffe44d] pixel-text tracking-wide">
          {BRAND_CONFIG.gameTitle}
        </div>

        {/* Crisp pixel-art phone rotating to landscape */}
        <div className="relative w-[84px] h-[84px] flex items-center justify-center">
          <div className="w-[42px] h-[66px] border-[4px] border-[#f5d061] bg-[#1a2236] relative animate-[spin_2.4s_ease-in-out_infinite] [animation-direction:alternate] origin-center">
            <div className="absolute top-[4px] left-1/2 -translate-x-1/2 w-[12px] h-[3px] bg-[#f5d061]/70" />
            <div className="absolute bottom-[4px] left-1/2 -translate-x-1/2 w-[8px] h-[3px] bg-[#f5d061]/70" />
          </div>
        </div>

        <div className="text-[22px] leading-tight text-[#fff8e7] pixel-text">
          Rotate Device to Landscape
        </div>

        <div className="text-[16px] leading-snug text-[#c8bba4] pixel-text">
          {BRAND_CONFIG.gameTitle} is designed for horizontal gameplay. Turn your phone sideways to continue.
        </div>

        <button
          type="button"
          onClick={onTryLockLandscape}
          className="coa-btn-green px-4 py-1.5 text-[18px] pixel-text cursor-pointer active:scale-95"
        >
          Lock Landscape
        </button>
      </div>
    </div>
  );
};
