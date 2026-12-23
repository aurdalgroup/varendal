/**
 * Authentic Curse-of-Aros Unified 3× Pixel-Art UI Kit:
 * - EVERY 9-slice frame and EVERY UI icon uses the EXACT SAME integer pixel scale (PX = 3)
 *   as our PixiJS world sprites (1 UI art pixel = 1 world art pixel = 3×3 screen pixels).
 * - Every CSS border-width matches border-image-slice 1:1 (ZERO fractional shrinking or blur!).
 * - Layered CoA button rims (gold-rimmed magenta Buy, orange-rimmed red Logout, lime-rimmed green OK,
 *   12×12 stone [X]/+/- sprites, translucent glass hotbar slots, silver-clasped modal corners).
 */

export const UI_PX = 3;

export type CoaUiIconKey =
  | "hud_settings"
  | "hud_map"
  | "hud_chat"
  | "hud_bag"
  | "tab_bag"
  | "tab_pets"
  | "tab_skills"
  | "tab_craft"
  | "tab_lamp"
  | "tab_wardrobe"
  | "tab_shop"
  | "chat_ignore"
  | "chat_whisper"
  | "chat_guild"
  | "chat_world"
  | "chat_system"
  | "cur_gold"
  | "cur_shards"
  | "stat_def"
  | "stat_hp"
  | "stat_atk"
  | "stat_str"
  | "stat_mag"
  | "stat_spell"
  | "stat_luck"
  | "stat_range"
  | "eq_cape"
  | "eq_helm"
  | "eq_amulet"
  | "eq_book"
  | "eq_shield"
  | "eq_chest"
  | "eq_weapon"
  | "eq_relic"
  | "eq_legs"
  | "eq_gloves"
  | "eq_boots"
  | "eq_ring"
  | "eq_pet_collar"
  | "eq_pet_mask"
  | "eq_pet_charm"
  | "sprite_close_x"
  | "sprite_plus"
  | "sprite_minus"
  | "led_on"
  | "led_off"
  | "pin_bank"
  | "pin_portal"
  | "pin_workshop"
  | "pin_arcane"
  | "pin_hero"
  | "pin_hero_head"
  | "pin_arrow_gold"
  | "joystick_ring"
  | "joystick_knob";

export interface CoaUiKit {
  frames: {
    modal: string;
    modalInner: string;
    headerTrough: string;
    hudBar: string;
    slotDark: string;
    slotLight: string;
    slotCyan: string;
    headerPill: string;
    well: string;
    statCard: string;
    statPill: string;
    settingLabel: string;
    settingValue: string;
    btnGreen: string;
    btnRed: string;
    btnPink: string;
    btnStone: string;
    attackBtn: string;
    attackBtnActive: string;
    tabLeftActive: string;
    tabLeftIdle: string;
    tabRightActive: string;
    tabRightIdle: string;
  };
  icons: Record<CoaUiIconKey, string>;
}

const BLK = "#0d0a08";

type PlotFn = (x: number, y: number, color: string, rw?: number, rh?: number) => void;

function createPixelCanvas(w: number, h: number, scale: number, draw: (p: PlotFn) => void): string {
  const c = document.createElement("canvas");
  c.width = w * scale;
  c.height = h * scale;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const p: PlotFn = (x, y, color, rw = 1, rh = 1) => {
    const px = Math.floor(x) * scale;
    const py = Math.floor(y) * scale;
    const pw = Math.floor(rw) * scale;
    const ph = Math.floor(rh) * scale;
    if (color === "CLEAR" || color === "transparent") {
      ctx.clearRect(px, py, pw, ph);
      return;
    }
    ctx.fillStyle = color;
    ctx.fillRect(px, py, pw, ph);
  };
  draw(p);
  return c.toDataURL("image/png");
}

/** Draws a 100% pixel-grid chamfered box on logical w×h grid (chamfer 1 or 2 art pixels) */
function drawChamferBox(
  p: PlotFn,
  w: number,
  h: number,
  opts: {
    border?: string;
    fill: string;
    topHi?: string;
    leftHi?: string;
    botLo?: string;
    rightLo?: string;
    chamfer?: number;
  }
) {
  const b = opts.border ?? BLK;
  const ch = opts.chamfer ?? 1;

  p(1, 1, opts.fill, w - 2, h - 2);

  if (opts.topHi) p(1, 1, opts.topHi, w - 2, 1);
  if (opts.leftHi) p(1, 1, opts.leftHi, 1, h - 2);
  if (opts.botLo) p(1, h - 2, opts.botLo, w - 2, 1);
  if (opts.rightLo) p(w - 2, 1, opts.rightLo, 1, h - 2);

  p(ch, 0, b, w - ch * 2, 1);
  p(ch, h - 1, b, w - ch * 2, 1);
  p(0, ch, b, 1, h - ch * 2);
  p(w - 1, ch, b, 1, h - ch * 2);

  if (ch === 1) {
    p(0, 0, "CLEAR", 1, 1);
    p(w - 1, 0, "CLEAR", 1, 1);
    p(0, h - 1, "CLEAR", 1, 1);
    p(w - 1, h - 1, "CLEAR", 1, 1);
    p(1, 1, b, 1, 1);
    p(w - 2, 1, b, 1, 1);
    p(1, h - 2, b, 1, 1);
    p(w - 2, h - 2, b, 1, 1);
  } else if (ch >= 2) {
    const corner = (cx: number, cy: number, sx: number, sy: number) => {
      p(cx, cy, "CLEAR", 1, 1);
      p(cx + sx, cy, "CLEAR", 1, 1);
      p(cx, cy + sy, "CLEAR", 1, 1);
      p(cx + sx, cy + sy, b, 1, 1);
      p(cx + sx * 2, cy + sy, b, 1, 1);
      p(cx + sx, cy + sy * 2, b, 1, 1);
    };
    corner(0, 0, 1, 1);
    corner(w - 1, 0, -1, 1);
    corner(0, h - 1, 1, -1);
    corner(w - 1, h - 1, -1, -1);
  }
}

/** Auto-outlined 1:1 compact pixel-art sprite scaled cleanly at UI_PX (3×) when rendered */
function makeOutlinedIcon(w: number, h: number, draw: (p: PlotFn) => void, outlineColor = BLK): string {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const p: PlotFn = (x, y, color, rw = 1, rh = 1) => {
    const px = Math.floor(x);
    const py = Math.floor(y);
    const pw = Math.floor(rw);
    const ph = Math.floor(rh);
    if (color === "CLEAR" || color === "transparent") {
      ctx.clearRect(px, py, pw, ph);
      return;
    }
    ctx.fillStyle = color;
    ctx.fillRect(px, py, pw, ph);
  };
  draw(p);

  if (outlineColor) {
    const img = ctx.getImageData(0, 0, w, h);
    const src = new Uint8ClampedArray(img.data);
    const out = img.data;
    const hex = parseInt(outlineColor.replace("#", ""), 16);
    const or = (hex >> 16) & 255;
    const og = (hex >> 8) & 255;
    const ob = hex & 255;
    const isSolid = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < w && y < h && (src[(y * w + x) * 4 + 3] ?? 0) > 128;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (isSolid(x, y)) continue;
        if (
          isSolid(x - 1, y) ||
          isSolid(x + 1, y) ||
          isSolid(x, y - 1) ||
          isSolid(x, y + 1)
        ) {
          const i = (y * w + x) * 4;
          out[i] = or;
          out[i + 1] = og;
          out[i + 2] = ob;
          out[i + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  return c.toDataURL("image/png");
}

function buildCoaFrames(): CoaUiKit["frames"] {
  const S = UI_PX; // Every single frame pixel = 3×3 screen pixels (matches world zoom!)

  // 1. CoA Modal Frame (18×18 @ 3× = 54×54, slice = 15px = 5 art px, border-width = 15px!)
  // Matches zoomed CoA reference: black outline + warm tan/bronze bezel + silver-white corner clasps!
  const modal = createPixelCanvas(18, 18, S, (p) => {
    p(1, 1, "#948157", 16, 16);
    // Warm cream-tan top/left bevel & deep bronze bottom/right bevel
    p(1, 1, "#c9b989", 16, 1);
    p(1, 1, "#c9b989", 1, 16);
    p(1, 16, "#695939", 16, 1);
    p(16, 1, "#695939", 1, 16);
    // Outer pure black pixel frame (1px chamfered corners)
    p(1, 0, BLK, 16, 1);
    p(1, 17, BLK, 16, 1);
    p(0, 1, BLK, 1, 16);
    p(17, 1, BLK, 1, 16);
    p(0, 0, "CLEAR", 1, 1);
    p(17, 0, "CLEAR", 1, 1);
    p(0, 17, "CLEAR", 1, 1);
    p(17, 17, "CLEAR", 1, 1);

    // Signature CoA silver-white metallic corner clasps (exact 4×4 pixel triangle from 4× crop!)
    const clasp = (cx: number, cy: number, sx: number, sy: number) => {
      const px = (dx: number, dy: number, col: string) => p(cx + dx * sx, cy + dy * sy, col);
      px(0, 0, "#f5f2e8");
      px(1, 0, "#ffffff");
      px(0, 1, "#e6e1d3");
      px(2, 0, "#b5b0a2");
      px(0, 2, "#b5b0a2");
      px(1, 1, "#cfc9ba");
      px(2, 1, "#787266");
      px(1, 2, "#787266");
      px(3, 0, "#4a4337");
      px(0, 3, "#4a4337");
    };
    clasp(1, 1, 1, 1);
    clasp(16, 1, -1, 1);
    clasp(1, 16, 1, -1);
    clasp(16, 16, -1, -1);
  });

  // 2. Inner Parchment Cavity (14×14 @ 3× = 42×42, slice = 9px = 3 art px, border-width = 9px)
  const modalInner = createPixelCanvas(14, 14, S, (p) => {
    drawChamferBox(p, 14, 14, {
      border: "#4d3f28",
      fill: "#cbb87e",
      topHi: "#e0cf96",
      leftHi: "#d9c78d",
      botLo: "#b09d66",
      rightLo: "#b09d66",
      chamfer: 1,
    });
  });

  // 3. Recessed Header / Footer Bronze Trough (14×14 @ 3× = 42×42, slice = 9px, border-width = 9px)
  const headerTrough = createPixelCanvas(14, 14, S, (p) => {
    drawChamferBox(p, 14, 14, {
      border: "#4d3f28",
      fill: "#756343",
      topHi: "#5e4e33",
      leftHi: "#5e4e33",
      botLo: "#9c8860",
      rightLo: "#9c8860",
      chamfer: 1,
    });
  });

  // 4. Bottom HUD Bar (14×14 @ 3× = 42×42, slice = 9px = 3 art px, border-width = 9px!)
  // Matches CoA 2× HUD zoom pixel-for-pixel: black outline -> cream rim -> dark inner edge -> translucent taupe
  const hudBar = createPixelCanvas(14, 14, S, (p) => {
    p(1, 1, "#cfc3a8", 12, 12);
    p(2, 1, "#e3d9c1", 10, 1);
    p(1, 2, "#d9cfb5", 1, 10);
    p(2, 12, "#8f836a", 10, 1);
    p(12, 2, "#8f836a", 1, 10);
    p(2, 2, "#241e18", 10, 10);
    p(3, 3, "CLEAR", 8, 8);
    p(3, 3, "rgba(74, 62, 46, 0.78)", 8, 8);
    // Outer black chamfered pixel border
    p(1, 0, BLK, 12, 1);
    p(1, 13, BLK, 12, 1);
    p(0, 1, BLK, 1, 12);
    p(13, 1, BLK, 1, 12);
    p(1, 1, BLK, 1, 1);
    p(12, 1, BLK, 1, 1);
    p(1, 12, BLK, 1, 1);
    p(12, 12, BLK, 1, 1);
  });

  // 5. Translucent Dark Hotbar Slot (14×14 @ 3× = 42×42, slice = 9px = 3 art px, border-width = 9px!)
  // Identical 3-layer CoA frame as hudBar with 56% dark translucent glass interior
  const slotDark = createPixelCanvas(14, 14, S, (p) => {
    p(1, 1, "#cfc3a8", 12, 12);
    p(2, 1, "#e3d9c1", 10, 1);
    p(1, 2, "#d9cfb5", 1, 10);
    p(2, 12, "#8f836a", 10, 1);
    p(12, 2, "#8f836a", 1, 10);
    p(2, 2, "#241e18", 10, 10);
    p(3, 3, "CLEAR", 8, 8);
    p(3, 3, "rgba(36, 30, 24, 0.56)", 8, 8);
    p(1, 0, BLK, 12, 1);
    p(1, 13, BLK, 12, 1);
    p(0, 1, BLK, 1, 12);
    p(13, 1, BLK, 1, 12);
    p(1, 1, BLK, 1, 1);
    p(12, 1, BLK, 1, 1);
    p(1, 12, BLK, 1, 1);
    p(12, 12, BLK, 1, 1);
  });

  // 6. Carved Tan Inventory / Equipment Slot (12×12 @ 3× = 36×36, slice = 9px, border-width = 9px)
  const slotLight = createPixelCanvas(12, 12, S, (p) => {
    p(1, 1, "#a38e62", 10, 10);
    // Deep carved top/left shadow & bright cream bottom/right catch-light (matches 4× crop!)
    p(1, 1, "#736140", 10, 1);
    p(1, 1, "#736140", 1, 10);
    p(2, 2, "#8c7850", 8, 1);
    p(2, 2, "#8c7850", 1, 8);
    p(2, 10, "#e6d8a3", 9, 1);
    p(10, 2, "#e6d8a3", 1, 9);
    // Outer frame chamfer
    p(1, 0, "#5c4c30", 10, 1);
    p(1, 11, "#e6d8a3", 10, 1);
    p(0, 1, "#5c4c30", 1, 10);
    p(11, 1, "#e6d8a3", 1, 10);
    p(0, 0, "CLEAR", 1, 1);
    p(11, 0, "CLEAR", 1, 1);
    p(0, 11, "CLEAR", 1, 1);
    p(11, 11, "CLEAR", 1, 1);
  });

  // 7. Bright Cyan Pet-Gear Slot (12×12 @ 3× = 36×36, slice = 9px, border-width = 9px)
  const slotCyan = createPixelCanvas(12, 12, S, (p) => {
    drawChamferBox(p, 12, 12, {
      border: "#0c4a6e",
      fill: "#38bdf8",
      topHi: "#7dd3fc",
      leftHi: "#7dd3fc",
      botLo: "#0284c7",
      rightLo: "#0284c7",
      chamfer: 1,
    });
  });

  // 8. Recessed Dark Header Pill (14×10 @ 3× = 42×30, slice = 9px, border-width = 9px)
  const headerPill = createPixelCanvas(14, 10, S, (p) => {
    drawChamferBox(p, 14, 10, {
      border: "#302618",
      fill: "#4a3d2b",
      topHi: "#3b3021",
      leftHi: "#3b3021",
      botLo: "#66553d",
      rightLo: "#66553d",
      chamfer: 2,
    });
  });

  // 9. Dark Recessed Well (Chat / Input / Currency) (12×12 @ 3× = 36×36, slice = 9px, border-width = 9px)
  const well = createPixelCanvas(12, 12, S, (p) => {
    drawChamferBox(p, 12, 12, {
      border: "#261e14",
      fill: "#45392a",
      topHi: "#33291d",
      leftHi: "#33291d",
      botLo: "#5c4c38",
      rightLo: "#5c4c38",
      chamfer: 1,
    });
  });

  // 10. Stat Group Card (10×10 @ 3× = 30×30, slice = 6px = 2 art px, border-width = 6px)
  const statCard = createPixelCanvas(10, 10, S, (p) => {
    drawChamferBox(p, 10, 10, {
      border: "#6e5c3d",
      fill: "#a38e62",
      topHi: "#8f7b52",
      leftHi: "#8f7b52",
      botLo: "#dfd09b",
      rightLo: "#dfd09b",
      chamfer: 1,
    });
  });

  // 11. Stat Value Sub-Pill inside Stat Card (8×8 @ 3× = 24×24, slice = 6px, border-width = 6px)
  const statPill = createPixelCanvas(8, 8, S, (p) => {
    drawChamferBox(p, 8, 8, {
      border: "#786643",
      fill: "#85724c",
      topHi: "#786643",
      botLo: "#968259",
      chamfer: 1,
    });
  });

  // 12. Settings Label Pill & Value Pill (14×10 @ 3× = 42×30, slice = 9px, border-width = 9px)
  const settingLabel = createPixelCanvas(14, 10, S, (p) => {
    drawChamferBox(p, 14, 10, {
      border: "#5c4b32",
      fill: "#7d6a49",
      topHi: "#6b593c",
      botLo: "#96825d",
      chamfer: 2,
    });
  });

  const settingValue = createPixelCanvas(14, 10, S, (p) => {
    drawChamferBox(p, 14, 10, {
      border: "#261e14",
      fill: "#453928",
      topHi: "#362c1e",
      botLo: "#5c4d38",
      chamfer: 2,
    });
  });

  // 13. Layered CoA Action Buttons (16×12 @ 3× = 48×36, slice = 12px = 4 art px, border-width = 12px!)
  // Gold-rimmed glossy Magenta Buy button (exact match to 4× crop!)
  const btnPink = createPixelCanvas(16, 12, S, (p) => {
    // Layer 1: bright gold outer rim
    p(1, 1, "#ffe629", 14, 10);
    p(1, 10, "#e89c14", 14, 1);
    p(14, 2, "#e89c14", 1, 9);
    // Layer 2: deep magenta groove
    p(2, 2, "#9e0c6b", 12, 8);
    p(2, 9, "#690646", 12, 1);
    // Layer 3: neon pink inner highlight bevel
    p(3, 3, "#ff6be6", 10, 6);
    // Center ruby-magenta fill
    p(4, 4, "#cc0066", 8, 4);
    // Outer black chamfered pixel border
    p(1, 0, BLK, 14, 1);
    p(1, 11, BLK, 14, 1);
    p(0, 1, BLK, 1, 10);
    p(15, 1, BLK, 1, 10);
    p(1, 1, BLK, 1, 1);
    p(14, 1, BLK, 1, 1);
    p(1, 10, BLK, 1, 1);
    p(14, 10, BLK, 1, 1);
  });

  // Orange-rimmed crimson Red Logout button (exact match to 4× crop!)
  const btnRed = createPixelCanvas(16, 12, S, (p) => {
    p(1, 1, "#ff8c00", 14, 10);
    p(1, 10, "#b83600", 14, 1);
    p(14, 2, "#d95200", 1, 8);
    p(2, 2, "#d91e0b", 12, 8);
    p(2, 9, "#750c08", 12, 1);
    p(3, 3, "#d91e0b", 10, 6);
    p(1, 0, BLK, 14, 1);
    p(1, 11, BLK, 14, 1);
    p(0, 1, BLK, 1, 10);
    p(15, 1, BLK, 1, 10);
    p(1, 1, BLK, 1, 1);
    p(14, 1, BLK, 1, 1);
    p(1, 10, BLK, 1, 1);
    p(14, 10, BLK, 1, 1);
  });

  // Lime-rimmed emerald Green OK / Play button (exact match to Chat OK!)
  const btnGreen = createPixelCanvas(16, 12, S, (p) => {
    p(1, 1, "#a6ff4d", 14, 10);
    p(1, 10, "#2a7a14", 14, 1);
    p(14, 2, "#42a820", 1, 8);
    p(2, 2, "#3db825", 12, 8);
    p(2, 9, "#1c610e", 12, 1);
    p(3, 3, "#3db825", 10, 6);
    p(1, 0, BLK, 14, 1);
    p(1, 11, BLK, 14, 1);
    p(0, 1, BLK, 1, 10);
    p(15, 1, BLK, 1, 10);
    p(1, 1, BLK, 1, 1);
    p(14, 1, BLK, 1, 1);
    p(1, 10, BLK, 1, 1);
    p(14, 10, BLK, 1, 1);
  });

  // Stone Text Button (12×12 @ 3× = 36×36, slice = 9px, border-width = 9px)
  const btnStone = createPixelCanvas(12, 12, S, (p) => {
    drawChamferBox(p, 12, 12, {
      border: BLK,
      fill: "#b8b4ab",
      topHi: "#dedad0",
      leftHi: "#d4d0c5",
      botLo: "#7d7970",
      rightLo: "#7d7970",
      chamfer: 1,
    });
  });

  // 14. Bottom-Right Attack / Interact Square (24×24 @ 3× = 72×72, slice = 12px, border-width = 12px!)
  // Exact 4-layer pixel rim from 2× HUD zoom: black -> ivory -> dark inner frame -> dark charcoal
  const attackBtn = createPixelCanvas(24, 24, S, (p) => {
    p(1, 1, "#f0ece0", 22, 22);
    p(2, 22, "#b8b09c", 20, 1);
    p(22, 2, "#b8b09c", 1, 20);
    p(2, 2, "#241e18", 20, 20);
    p(3, 3, "#544a3b", 18, 18);
    p(4, 4, "CLEAR", 16, 16);
    p(4, 4, "rgba(38, 32, 26, 0.85)", 16, 16);
    p(1, 0, BLK, 22, 1);
    p(1, 23, BLK, 22, 1);
    p(0, 1, BLK, 1, 22);
    p(23, 1, BLK, 1, 22);
    p(1, 1, BLK, 1, 1);
    p(22, 1, BLK, 1, 1);
    p(1, 22, BLK, 1, 1);
    p(22, 22, BLK, 1, 1);
  });

  const attackBtnActive = createPixelCanvas(24, 24, S, (p) => {
    p(1, 1, "#ffe652", 22, 22);
    p(2, 22, "#c28c1f", 20, 1);
    p(22, 2, "#c28c1f", 1, 20);
    p(2, 2, "#241e18", 20, 20);
    p(3, 3, "#6b5431", 18, 18);
    p(4, 4, "#3b2f1f", 16, 16);
    p(1, 0, BLK, 22, 1);
    p(1, 23, BLK, 22, 1);
    p(0, 1, BLK, 1, 22);
    p(23, 1, BLK, 1, 22);
    p(1, 1, BLK, 1, 1);
    p(22, 1, BLK, 1, 1);
    p(1, 22, BLK, 1, 1);
    p(22, 22, BLK, 1, 1);
  });

  // 15. Chunky Side Tabs (16×16 @ 3× = 48×48, slice = 12px = 4 art px, border-width = 12px!)
  // Exact 3-layer CoA tab matching 4× crop (outer black -> tan rim -> recessed groove -> parchment/bronze center)
  const makeTab = (side: "left" | "right", active: boolean) =>
    createPixelCanvas(16, 16, S, (p) => {
      const rim = active ? "#d9c996" : "#a39063";
      const groove = active ? "#8a7852" : "#615133";
      const fill = active ? "#e0d1a0" : "#99855c";
      p(1, 1, rim, 14, 14);
      p(2, 2, groove, 12, 12);
      p(3, 3, fill, 10, 10);
      p(1, 0, BLK, 14, 1);
      p(1, 15, BLK, 14, 1);
      if (side === "left") {
        p(0, 1, BLK, 1, 14);
        p(1, 1, BLK, 1, 1);
        p(1, 14, BLK, 1, 1);
        if (active) {
          p(14, 1, rim, 2, 14);
          p(13, 3, fill, 3, 10);
        } else {
          p(15, 0, BLK, 1, 16);
        }
      } else {
        p(15, 1, BLK, 1, 14);
        p(14, 1, BLK, 1, 1);
        p(14, 14, BLK, 1, 1);
        if (active) {
          p(0, 1, rim, 2, 14);
          p(0, 3, fill, 3, 10);
        } else {
          p(0, 0, BLK, 1, 16);
        }
      }
    });

  return {
    modal,
    modalInner,
    headerTrough,
    hudBar,
    slotDark,
    slotLight,
    slotCyan,
    headerPill,
    well,
    statCard,
    statPill,
    settingLabel,
    settingValue,
    btnGreen,
    btnRed,
    btnPink,
    btnStone,
    attackBtn,
    attackBtnActive,
    tabLeftActive: makeTab("left", true),
    tabLeftIdle: makeTab("left", false),
    tabRightActive: makeTab("right", true),
    tabRightIdle: makeTab("right", false),
  };
}

function buildCoaIcons(): Record<CoaUiIconKey, string> {
  // =========================================================================
  // 14×14 CHUNKY HUD & TAB ICONS (rendered at EXACT 3× = 42×42 — 1:1 with world sprites!)
  // =========================================================================

  // Settings Gear (matches 2× CoA HUD zoom!)
  const hud_settings = makeOutlinedIcon(14, 14, (p) => {
    p(6, 1, "#9aa0ab", 2, 12);
    p(1, 6, "#9aa0ab", 12, 2);
    p(3, 3, "#8b919c", 8, 8);
    p(2, 2, "#b5bbc4", 2, 2);
    p(10, 2, "#b5bbc4", 2, 2);
    p(2, 10, "#6c727d", 2, 2);
    p(10, 10, "#6c727d", 2, 2);
    p(4, 4, "#c5cbd4", 6, 3);
    p(5, 5, "#2b2f38", 4, 4);
    p(6, 6, "CLEAR", 2, 2);
  });

  // World Map Globe (matches 2× CoA HUD zoom!)
  const hud_map = makeOutlinedIcon(14, 14, (p) => {
    p(4, 1, "#2589d6", 6, 12);
    p(1, 4, "#2589d6", 12, 6);
    p(2, 2, "#38bdf8", 10, 10);
    p(3, 10, "#1d63b8", 8, 2);
    p(9, 4, "#1d63b8", 3, 6);
    // Green continents
    p(3, 3, "#4ade80", 4, 3);
    p(2, 5, "#22c55e", 3, 2);
    p(8, 5, "#4ade80", 3, 4);
    p(6, 9, "#22c55e", 3, 2);
    p(4, 2, "#bae6fd", 2, 1);
  });

  // Chat Speech Bubble (matches 2× CoA HUD zoom!)
  const hud_chat = makeOutlinedIcon(14, 14, (p) => {
    p(2, 2, "#dfd1b4", 10, 7);
    p(1, 3, "#dfd1b4", 12, 5);
    p(2, 2, "#f5ecd7", 10, 2);
    p(2, 8, "#b8a686", 10, 1);
    // Tail bottom-right
    p(8, 9, "#dfd1b4", 2, 2);
    p(9, 11, "#b8a686", 1, 1);
    // 3 bold dots
    p(3, 5, "#3b3126", 2, 2);
    p(6, 5, "#3b3126", 2, 2);
    p(9, 5, "#3b3126", 2, 2);
  });

  // Backpack (matches 4× CoA zoom!)
  const hud_bag = makeOutlinedIcon(14, 14, (p) => {
    p(4, 1, "#8f7e56", 6, 2);
    p(3, 3, "#b8a472", 8, 9);
    p(2, 5, "#9c885a", 10, 7);
    p(11, 5, "#6b5a3b", 2, 6);
    // Top flap + yellow buckle
    p(3, 3, "#cfc08c", 8, 3);
    p(6, 4, "#ffd83d", 2, 2);
    // Front twin pockets + yellow studs
    p(3, 7, "#9c885a", 4, 4);
    p(7, 7, "#9c885a", 4, 4);
    p(4, 8, "#ffe45e", 1, 1);
    p(9, 8, "#ffe45e", 1, 1);
    p(2, 11, "#6b5a3b", 10, 1);
  });

  // Pets Tab (Cat/Wolf)
  const tab_pets = makeOutlinedIcon(14, 14, (p) => {
    p(2, 1, "#6b7280", 2, 4);
    p(10, 1, "#6b7280", 2, 4);
    p(3, 2, "#f472b6", 1, 2);
    p(10, 2, "#f472b6", 1, 2);
    p(2, 4, "#9ca3af", 10, 6);
    p(4, 8, "#d1d5db", 6, 4);
    p(4, 5, "#facc15", 2, 2);
    p(8, 5, "#facc15", 2, 2);
    p(6, 8, "#374151", 2, 1);
  });

  // Skills Tab (Person + Orange Up Arrow)
  const tab_skills = makeOutlinedIcon(14, 14, (p) => {
    // Blue person left
    p(2, 4, "#f5cba7", 3, 3);
    p(1, 7, "#38bdf8", 5, 5);
    // Chunky orange upward arrow right
    p(9, 1, "#fb923c", 2, 2);
    p(7, 3, "#fb923c", 6, 2);
    p(8, 5, "#f97316", 4, 7);
    p(9, 3, "#fde047", 2, 4);
  });

  // Crafting Tab (Crossed Hammer & Pickaxe)
  const tab_craft = makeOutlinedIcon(14, 14, (p) => {
    for (let i = 0; i < 9; i++) {
      p(2 + i, 10 - i, "#9c6838", 2, 2);
      p(10 - i, 10 - i, "#85562c", 2, 2);
    }
    p(2, 2, "#cbd5e1", 4, 3);
    p(8, 2, "#94a3b8", 4, 3);
    p(3, 2, "#f8fafc", 2, 1);
  });

  // Boosts Genie Lamp Tab
  const tab_lamp = makeOutlinedIcon(14, 14, (p) => {
    p(5, 3, "#facc15", 4, 2);
    p(3, 5, "#eab308", 8, 5);
    p(4, 5, "#fef08a", 5, 2);
    p(1, 6, "#facc15", 2, 2);
    p(11, 5, "#ca8a04", 2, 3);
    p(4, 10, "#ca8a04", 6, 2);
  });

  // Cosmetics / Hero Sparkles Right Tab
  const tab_wardrobe = makeOutlinedIcon(14, 14, (p) => {
    p(5, 2, "#f5cba7", 4, 3);
    p(4, 5, "#38bdf8", 6, 4);
    p(5, 9, "#1d4ed8", 2, 4);
    p(7, 9, "#1d4ed8", 2, 4);
    p(2, 6, "#ef4444", 2, 2);
    p(10, 6, "#ef4444", 2, 2);
    p(2, 2, "#fde047", 1, 1);
    p(11, 2, "#fde047", 1, 1);
    p(11, 10, "#fde047", 2, 2);
  });

  // Shard Shop Sack Right Tab
  const tab_shop = makeOutlinedIcon(14, 14, (p) => {
    p(4, 2, "#9333ea", 6, 2);
    p(2, 4, "#a855f7", 10, 8);
    p(3, 5, "#c084fc", 4, 4);
    p(4, 4, "#ec4899", 6, 1);
    p(8, 8, "#f472b6", 3, 3);
    p(9, 9, "#ffffff", 1, 1);
  });

  // 5 Chat Channel Icons (14×14 @ 3× = 42×42)
  const chat_ignore = makeOutlinedIcon(14, 14, (p) => {
    p(2, 5, "#f5cba7", 3, 3);
    p(1, 8, "#ec4899", 5, 4);
    p(6, 2, "#f8fafc", 7, 5);
    p(8, 3, "#ef4444", 3, 3);
    p(9, 4, "#ffffff", 1, 1);
  });

  const chat_whisper = makeOutlinedIcon(14, 14, (p) => {
    p(2, 6, "#f5cba7", 3, 3);
    p(1, 9, "#22c55e", 5, 3);
    p(9, 6, "#f5cba7", 3, 3);
    p(8, 9, "#f97316", 5, 3);
    p(4, 1, "#f8fafc", 6, 4);
    p(5, 2, "#374151", 1, 1);
    p(7, 2, "#374151", 1, 1);
    p(9, 2, "#374151", 1, 1);
  });

  const chat_guild = makeOutlinedIcon(14, 14, (p) => {
    p(3, 1, "#f5d061", 8, 2);
    p(4, 3, "#2563eb", 6, 7);
    p(5, 10, "#2563eb", 4, 2);
    p(6, 12, "#1d4ed8", 2, 1);
    p(6, 4, "#facc15", 2, 4);
  });

  const chat_world = makeOutlinedIcon(14, 14, (p) => {
    p(5, 2, "#e2e8f0", 4, 3);
    p(4, 5, "#cbd5e1", 6, 5);
    p(1, 5, "#cbd5e1", 3, 3);
    p(1, 8, "#94a3b8", 4, 4);
    p(10, 5, "#cbd5e1", 3, 3);
    p(9, 8, "#94a3b8", 4, 4);
  });

  const chat_system = makeOutlinedIcon(14, 14, (p) => {
    p(1, 2, "#334155", 12, 10);
    p(2, 3, "#1e293b", 10, 8);
    p(3, 5, "#f8fafc", 2, 1);
    p(4, 6, "#f8fafc", 2, 1);
    p(3, 7, "#f8fafc", 2, 1);
    p(7, 8, "#4ade80", 4, 1);
  });

  // =========================================================================
  // 9×9 CHUNKY STAT ICONS (rendered at EXACT 3× = 27×27 — zero fractional scale!)
  // =========================================================================
  const stat_def = makeOutlinedIcon(9, 9, (p) => {
    p(2, 1, "#3b5998", 5, 4);
    p(3, 5, "#2c4373", 3, 2);
    p(4, 7, "#1e2f54", 1, 1);
    p(4, 2, "#ef4444", 3, 2);
    p(2, 4, "#ef4444", 2, 1);
  });

  const stat_hp = makeOutlinedIcon(9, 9, (p) => {
    p(1, 2, "#ef4444", 3, 2);
    p(5, 2, "#ef4444", 3, 2);
    p(1, 3, "#dc2626", 7, 2);
    p(2, 5, "#b91c1c", 5, 1);
    p(3, 6, "#991b1b", 3, 1);
    p(4, 7, "#7f1d1d", 1, 1);
    p(2, 2, "#fca5a5", 1, 1);
  });

  const stat_atk = makeOutlinedIcon(9, 9, (p) => {
    for (let i = 0; i < 5; i++) p(3 + i, 5 - i, "#cbd5e1", 1, 2);
    p(2, 5, "#eab308", 2, 2);
    p(1, 6, "#92400e", 2, 2);
  });

  const stat_str = makeOutlinedIcon(9, 9, (p) => {
    p(2, 4, "#d99b66", 5, 3);
    p(5, 2, "#e5b07e", 2, 3);
    p(1, 3, "#c48450", 2, 3);
  });

  const stat_mag = makeOutlinedIcon(9, 9, (p) => {
    p(3, 1, "#3b82f6", 3, 2);
    p(2, 3, "#2563eb", 5, 3);
    p(1, 6, "#1d4ed8", 7, 2);
    p(2, 5, "#facc15", 5, 1);
  });

  const stat_spell = makeOutlinedIcon(9, 9, (p) => {
    for (let i = 0; i < 5; i++) p(1 + i, 7 - i, "#a855f7", 2, 1);
    p(5, 1, "#38bdf8", 3, 3);
    p(6, 2, "#ffffff", 1, 1);
  });

  const stat_luck = makeOutlinedIcon(9, 9, (p) => {
    p(3, 1, "#22c55e", 3, 7);
    p(1, 3, "#22c55e", 7, 3);
    p(2, 2, "#86efac", 5, 5);
    p(4, 2, "#15803d", 1, 5);
    p(2, 4, "#15803d", 5, 1);
  });

  const stat_range = makeOutlinedIcon(9, 9, (p) => {
    p(2, 2, "#92400e", 2, 5);
    p(3, 1, "#b45309", 3, 1);
    p(3, 7, "#b45309", 3, 1);
    p(5, 2, "#e2e8f0", 1, 5);
    p(2, 4, "#cbd5e1", 5, 1);
  });

  // =========================================================================
  // 12×12 CURRENCY, EQUIPMENT SILHOUETTES & STONE BUTTON SPRITES (EXACT 3× = 36×36!)
  // =========================================================================
  const cur_gold = makeOutlinedIcon(12, 12, (p) => {
    p(2, 5, "#facc15", 4, 4);
    p(3, 6, "#fef08a", 2, 2);
    p(6, 2, "#eab308", 4, 4);
    p(7, 3, "#fef08a", 2, 2);
    p(5, 6, "#f59e0b", 4, 4);
    p(6, 7, "#fef08a", 2, 1);
  });

  const cur_shards = makeOutlinedIcon(12, 12, (p) => {
    p(5, 1, "#f472b6", 3, 3);
    p(4, 3, "#ec4899", 5, 5);
    p(3, 6, "#db2777", 4, 4);
    p(6, 2, "#ffffff", 1, 3);
  });

  const SIL = "#5c4d35";
  const eq_cape = makeOutlinedIcon(12, 12, (p) => {
    p(3, 2, SIL, 6, 2);
    p(2, 4, SIL, 8, 6);
    p(5, 4, "#a38e62", 2, 4);
  }, "");
  const eq_helm = makeOutlinedIcon(12, 12, (p) => {
    p(3, 2, SIL, 6, 7);
    p(2, 4, SIL, 8, 4);
    p(4, 6, "#a38e62", 4, 2);
  }, "");
  const eq_amulet = makeOutlinedIcon(12, 12, (p) => {
    p(3, 2, SIL, 6, 1);
    p(3, 2, SIL, 1, 5);
    p(8, 2, SIL, 1, 5);
    p(4, 6, SIL, 4, 4);
  }, "");
  const eq_book = makeOutlinedIcon(12, 12, (p) => {
    p(2, 2, SIL, 8, 8);
    p(4, 4, "#a38e62", 4, 4);
  }, "");
  const eq_shield = makeOutlinedIcon(12, 12, (p) => {
    p(2, 2, SIL, 8, 5);
    p(3, 7, SIL, 6, 2);
    p(4, 9, SIL, 4, 1);
  }, "");
  const eq_chest = makeOutlinedIcon(12, 12, (p) => {
    p(2, 2, SIL, 8, 3);
    p(3, 5, SIL, 6, 5);
    p(5, 2, "#a38e62", 2, 2);
  }, "");
  const eq_weapon = makeOutlinedIcon(12, 12, (p) => {
    for (let i = 0; i < 6; i++) p(3 + i, 7 - i, SIL, 2, 2);
    p(2, 7, SIL, 3, 3);
  }, "");
  const eq_relic = makeOutlinedIcon(12, 12, (p) => {
    p(5, 2, SIL, 2, 8);
    p(2, 5, SIL, 8, 2);
    p(4, 4, SIL, 4, 4);
  }, "");
  const eq_legs = makeOutlinedIcon(12, 12, (p) => {
    p(3, 2, SIL, 6, 3);
    p(3, 5, SIL, 2, 5);
    p(7, 5, SIL, 2, 5);
  }, "");
  const eq_gloves = makeOutlinedIcon(12, 12, (p) => {
    p(3, 3, SIL, 6, 6);
    p(2, 5, SIL, 2, 3);
  }, "");
  const eq_boots = makeOutlinedIcon(12, 12, (p) => {
    p(4, 2, SIL, 4, 6);
    p(3, 7, SIL, 6, 3);
  }, "");
  const eq_ring = makeOutlinedIcon(12, 12, (p) => {
    p(3, 4, SIL, 6, 6);
    p(4, 5, "#a38e62", 4, 4);
    p(5, 2, SIL, 2, 2);
  }, "");

  const PET_SIL = "#0c4a6e";
  const eq_pet_collar = makeOutlinedIcon(12, 12, (p) => {
    p(2, 3, PET_SIL, 8, 5);
    p(4, 5, "#38bdf8", 4, 2);
    p(5, 8, "#e0f2fe", 2, 2);
  }, "");
  const eq_pet_mask = makeOutlinedIcon(12, 12, (p) => {
    p(2, 2, PET_SIL, 2, 4);
    p(8, 2, PET_SIL, 2, 4);
    p(2, 5, PET_SIL, 8, 5);
    p(4, 6, "#38bdf8", 1, 1);
    p(7, 6, "#38bdf8", 1, 1);
  }, "");
  const eq_pet_charm = makeOutlinedIcon(12, 12, (p) => {
    p(5, 2, PET_SIL, 2, 8);
    p(2, 5, PET_SIL, 8, 2);
    p(4, 4, PET_SIL, 4, 4);
  }, "");

  // Dedicated 12×12 Stone Button Sprites matching 4× CoA Close [X], + and - PIXEL-FOR-PIXEL!
  const makeStoneBtnSprite = (drawGlyph: (p: PlotFn) => void) =>
    createPixelCanvas(12, 12, UI_PX, (p) => {
      drawChamferBox(p, 12, 12, {
        border: BLK,
        fill: "#b8b4ab",
        topHi: "#dedad0",
        leftHi: "#d4d0c5",
        botLo: "#827e75",
        rightLo: "#827e75",
        chamfer: 1,
      });
      drawGlyph(p);
    });

  // Exact chunky 2-art-px dark grey X from 4× crop (`coa_corner_tr_4x.png`)!
  const sprite_close_x = makeStoneBtnSprite((p) => {
    // Soft corner bevel pixels
    p(3, 2, "#7d7970", 1, 1);
    p(8, 2, "#7d7970", 1, 1);
    p(2, 3, "#7d7970", 1, 1);
    p(9, 3, "#7d7970", 1, 1);
    p(2, 8, "#7d7970", 1, 1);
    p(9, 8, "#7d7970", 1, 1);
    p(3, 9, "#7d7970", 1, 1);
    p(8, 9, "#7d7970", 1, 1);
    // Bold 2px-thick dark grey X
    for (let i = 0; i < 6; i++) {
      p(3 + i, 3 + i, "#524f49", 1, 1);
      p(8 - i, 3 + i, "#524f49", 1, 1);
    }
    p(3, 4, "#5c5952", 1, 1);
    p(4, 3, "#5c5952", 1, 1);
    p(7, 3, "#5c5952", 1, 1);
    p(8, 4, "#5c5952", 1, 1);
    p(3, 7, "#5c5952", 1, 1);
    p(4, 8, "#5c5952", 1, 1);
    p(7, 8, "#5c5952", 1, 1);
    p(8, 7, "#5c5952", 1, 1);
    p(5, 5, "#47443f", 2, 2);
  });

  const sprite_plus = makeStoneBtnSprite((p) => {
    p(5, 3, "#47443f", 2, 7);
    p(3, 5, "#47443f", 7, 2);
    p(5, 2, "#ffffff", 2, 7);
    p(2, 5, "#ffffff", 7, 2);
  });

  const sprite_minus = makeStoneBtnSprite((p) => {
    p(3, 6, "#47443f", 7, 2);
    p(2, 5, "#ffffff", 7, 2);
  });

  // 8×8 Round Pixel LEDs (rendered at 3× = 24×24!)
  const led_on = makeOutlinedIcon(8, 8, (p) => {
    p(2, 1, "#22c55e", 4, 6);
    p(1, 2, "#22c55e", 6, 4);
    p(2, 2, "#4ade80", 3, 3);
    p(2, 2, "#dcfce7", 1, 1);
  });

  const led_off = makeOutlinedIcon(8, 8, (p) => {
    p(2, 1, "#6b7280", 4, 6);
    p(1, 2, "#6b7280", 6, 4);
    p(2, 2, "#9ca3af", 2, 2);
  });

  // 16×16 Map Speech-Bubble Markers (rendered at 3× = 48×48!)
  const pin_bank = makeOutlinedIcon(16, 16, (p) => {
    p(2, 1, "#e8dec0", 12, 10);
    p(6, 11, "#e8dec0", 4, 2);
    p(7, 13, "#e8dec0", 2, 1);
    p(4, 3, "#8c572b", 8, 6);
    p(5, 4, "#b8743d", 6, 4);
    p(4, 6, "#3f4654", 8, 1);
    p(7, 5, "#ffe14d", 2, 2);
  });

  const pin_portal = makeOutlinedIcon(16, 16, (p) => {
    p(2, 1, "#e8dec0", 12, 10);
    p(6, 11, "#e8dec0", 4, 2);
    p(7, 13, "#e8dec0", 2, 1);
    p(7, 3, "#dc2626", 2, 4);
    p(7, 8, "#dc2626", 2, 2);
  });

  const pin_workshop = makeOutlinedIcon(16, 16, (p) => {
    p(2, 1, "#e8dec0", 12, 10);
    p(6, 11, "#e8dec0", 4, 2);
    p(7, 13, "#e8dec0", 2, 1);
    // Chunky anvil icon inside map bubble
    p(4, 4, "#4b5563", 8, 2);
    p(5, 6, "#6b7280", 5, 2);
    p(4, 8, "#374151", 7, 1);
    p(5, 4, "#d1d5db", 4, 1);
  });

  const pin_arcane = makeOutlinedIcon(16, 16, (p) => {
    p(2, 1, "#e8dec0", 12, 10);
    p(6, 11, "#e8dec0", 4, 2);
    p(7, 13, "#e8dec0", 2, 1);
    // Glowing emerald cauldron / crystal icon inside map bubble
    p(5, 5, "#374151", 6, 4);
    p(6, 4, "#4ade80", 4, 2);
    p(7, 3, "#a855f7", 2, 1);
  });

  const pin_hero = makeOutlinedIcon(16, 16, (p) => {
    p(7, 1, "#facc15", 2, 2);
    p(7, 13, "#facc15", 2, 2);
    p(1, 7, "#facc15", 2, 2);
    p(13, 7, "#facc15", 2, 2);
    p(5, 4, "#38bdf8", 6, 3);
    p(5, 7, "#f5cba7", 6, 5);
    p(6, 8, "#1e293b", 1, 2);
    p(9, 8, "#1e293b", 1, 2);
  });

  // Clean CoA Hero Head icon (12×12 @ 3× = 36×36) surrounded separately by 4 orbiting yellow arrows!
  const pin_hero_head = makeOutlinedIcon(12, 12, (p) => {
    p(3, 2, "#38bdf8", 6, 2);
    p(2, 3, "#7dd3fc", 2, 2);
    p(8, 3, "#0284c7", 2, 2);
    p(3, 4, "#f5cba7", 6, 5);
    p(4, 4, "#fde0c2", 4, 2);
    p(4, 6, "#1e293b", 1, 2);
    p(7, 6, "#1e293b", 1, 2);
    p(5, 8, "#d49a6a", 2, 1);
  });

  // Sleek compact pixelated golden-yellow directional chevron (v) pointing INWARD toward hero head (7×6)
  const pin_arrow_gold = makeOutlinedIcon(7, 6, (p) => {
    // Open-notched V chevron arms (not a chunky solid triangle!)
    p(1, 1, "#fff6a8", 1, 1);
    p(5, 1, "#fff6a8", 1, 1);
    p(1, 2, "#ffe44d", 2, 1);
    p(4, 2, "#ffe44d", 2, 1);
    p(2, 3, "#facc15", 3, 1);
    p(3, 4, "#e09f12", 1, 1);
  });

  // Chunky 3× Pixelated Virtual Joystick (36×36 @ 3× = 108×108, knob 14×14 @ 3× = 42×42)
  const joystick_ring = createPixelCanvas(36, 36, UI_PX, (p) => {
    const cx = 17.5;
    const cy = 17.5;
    for (let y = 0; y < 36; y++) {
      for (let x = 0; x < 36; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > 17.2) continue;
        if (d >= 16.0) {
          p(x, y, "rgba(245, 238, 218, 0.56)");
        } else if (d >= 14.8) {
          p(x, y, "rgba(18, 15, 11, 0.42)");
        } else if (d >= 11.8) {
          if (((x + y) & 1) === 0) p(x, y, "rgba(235, 224, 196, 0.24)");
          else p(x, y, "rgba(86, 74, 56, 0.24)");
        } else {
          p(x, y, "rgba(168, 154, 124, 0.16)");
        }
      }
    }
  });

  const joystick_knob = createPixelCanvas(14, 14, UI_PX, (p) => {
    const cx = 6.5;
    const cy = 6.5;
    for (let y = 0; y < 14; y++) {
      for (let x = 0; x < 14; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > 6.6) continue;
        if (d >= 5.5) p(x, y, BLK);
        else if (d >= 4.5) p(x, y, y < cy ? "#968a78" : "#4a4339");
        else p(x, y, "#6e6456");
      }
    }
  });

  return {
    hud_settings,
    hud_map,
    hud_chat,
    hud_bag,
    tab_bag: hud_bag,
    tab_pets,
    tab_skills,
    tab_craft,
    tab_lamp,
    tab_wardrobe,
    tab_shop,
    chat_ignore,
    chat_whisper,
    chat_guild,
    chat_world,
    chat_system,
    cur_gold,
    cur_shards,
    stat_def,
    stat_hp,
    stat_atk,
    stat_str,
    stat_mag,
    stat_spell,
    stat_luck,
    stat_range,
    eq_cape,
    eq_helm,
    eq_amulet,
    eq_book,
    eq_shield,
    eq_chest,
    eq_weapon,
    eq_relic,
    eq_legs,
    eq_gloves,
    eq_boots,
    eq_ring,
    eq_pet_collar,
    eq_pet_mask,
    eq_pet_charm,
    sprite_close_x,
    sprite_plus,
    sprite_minus,
    led_on,
    led_off,
    pin_bank,
    pin_portal,
    pin_workshop,
    pin_arcane,
    pin_hero,
    pin_hero_head,
    pin_arrow_gold,
    joystick_ring,
    joystick_knob,
  };
}

let cachedKit: CoaUiKit | null = null;

/** Lazily generates and injects the unified 3× CoA 9-slice CSS variables into :root once. */
export function getCoaUiKit(): CoaUiKit {
  if (cachedKit) return cachedKit;

  const frames = buildCoaFrames();
  const icons = buildCoaIcons();
  cachedKit = { frames, icons };

  if (typeof document !== "undefined") {
    const root = document.documentElement.style;
    root.setProperty("--coa-frame-modal", `url("${frames.modal}")`);
    root.setProperty("--coa-frame-modal-inner", `url("${frames.modalInner}")`);
    root.setProperty("--coa-header-trough", `url("${frames.headerTrough}")`);
    root.setProperty("--coa-frame-hud", `url("${frames.hudBar}")`);
    root.setProperty("--coa-slot-dark", `url("${frames.slotDark}")`);
    root.setProperty("--coa-slot-light", `url("${frames.slotLight}")`);
    root.setProperty("--coa-slot-cyan", `url("${frames.slotCyan}")`);
    root.setProperty("--coa-header-pill", `url("${frames.headerPill}")`);
    root.setProperty("--coa-well", `url("${frames.well}")`);
    root.setProperty("--coa-stat-card", `url("${frames.statCard}")`);
    root.setProperty("--coa-stat-pill", `url("${frames.statPill}")`);
    root.setProperty("--coa-setting-label", `url("${frames.settingLabel}")`);
    root.setProperty("--coa-setting-value", `url("${frames.settingValue}")`);
    root.setProperty("--coa-btn-green", `url("${frames.btnGreen}")`);
    root.setProperty("--coa-btn-red", `url("${frames.btnRed}")`);
    root.setProperty("--coa-btn-pink", `url("${frames.btnPink}")`);
    root.setProperty("--coa-btn-stone", `url("${frames.btnStone}")`);
    root.setProperty("--coa-attack-btn", `url("${frames.attackBtn}")`);
    root.setProperty("--coa-attack-btn-active", `url("${frames.attackBtnActive}")`);
    root.setProperty("--coa-tab-left-active", `url("${frames.tabLeftActive}")`);
    root.setProperty("--coa-tab-left-idle", `url("${frames.tabLeftIdle}")`);
    root.setProperty("--coa-tab-right-active", `url("${frames.tabRightActive}")`);
    root.setProperty("--coa-tab-right-idle", `url("${frames.tabRightIdle}")`);
  }

  return cachedKit;
}
