import type { DirectionalMode, SpriteArchetypeId } from "@varendal/asset-forge";

export interface SizeOption {
  label: string;
  width: number;
  height: number;
  note: string;
}

export type MotionStyle = "walk" | "hover" | "static";

export interface SheetLayoutOption {
  id: string;
  label: string;
  cols: number;
  inputRows: number;
  outputRows: number;
  directionalMode: DirectionalMode;
  motionStyle?: MotionStyle;
  verticalAlign?: "bottom" | "center";
  note?: string;
}

export interface SpriteArchetypeSpec {
  id: SpriteArchetypeId;
  name: string;
  icon: string;
  shortDesc: string;
  howUsedInGame: string;
  sizeOptions: SizeOption[];
  defaultSizeIdx: number;
  defaultLayoutId: string;
  sheetLayouts: SheetLayoutOption[];
  defaultOutline: boolean;
  fullBleedTile: boolean;
  defaultFootPadding: number;
  supportsDyeMask: boolean;
  supportsEmissive: boolean;
  supportsStructureSlicer: boolean;
  examplePrompts: string[];
}

export const SPRITE_ARCHETYPES: SpriteArchetypeSpec[] = [
  {
    id: "item_icon",
    name: "Flat Item / Icon / Loot",
    icon: "🎒",
    shortDesc: "Backpack icons, armor icons, potions, ores & floating world drops",
    howUsedInGame:
      "Shown flat at 32×32 in Inventory, 8-slot Hotbar, Grand Exchange, and bobbing at 0.65× scale when dropped on the ground.",
    sizeOptions: [
      { label: "32×32 (Canonical Icon)", width: 32, height: 32, note: "Standard CoA inventory & loot icon" },
      { label: "24×24 (Compact Vial/Ore)", width: 24, height: 24, note: "Compact hotbar potion or ore chunk" },
    ],
    defaultSizeIdx: 0,
    defaultLayoutId: "single",
    sheetLayouts: [
      { id: "single", label: "Single Icon (1×1)", cols: 1, inputRows: 1, outputRows: 1, directionalMode: "none" },
    ],
    defaultOutline: true,
    fullBleedTile: false,
    defaultFootPadding: 2,
    supportsDyeMask: true,
    supportsEmissive: true,
    supportsStructureSlicer: false,
    examplePrompts: [
      "Glowing ruby healing potion vial with cork stopper and glass shine",
      "Glacial frost knight chestplate armor icon, flat front view",
      "Ancient dragonbone greatsword diagonal icon with cyan glowing runes",
      "Cluster of raw glowing shadow crystal ore chunks",
    ],
  },
  {
    id: "paperdoll_equipment",
    name: "Paperdoll Armor / Weapon",
    icon: "🛡",
    shortDesc: "Equippable helms, armor, capes, wings & weapons with live GPU dyes",
    howUsedInGame:
      "Socket-anchored onto the 32×32 hero at foot-center (16, 28). 3-panel turnaround (Front | Side | Back) auto-splits into zero-drift directional frames + optional GPU dye mask!",
    sizeOptions: [
      { label: "32×32 (Helm / Chest / Cape)", width: 32, height: 32, note: "Fits Varendal 32×32 chibi paperdoll" },
      { label: "22×22 (Main-Hand Weapon)", width: 22, height: 22, note: "Diagonal sword/axe/staff anchored at hilt" },
    ],
    defaultSizeIdx: 0,
    defaultLayoutId: "paperdoll_3dir",
    sheetLayouts: [
      {
        id: "paperdoll_3dir",
        label: "3-Dir Turnaround (Front | Side | Back)",
        cols: 3,
        inputRows: 1,
        outputRows: 1,
        directionalMode: "none",
      },
      {
        id: "single",
        label: "Single Piece (Weapon / Shield)",
        cols: 1,
        inputRows: 1,
        outputRows: 1,
        directionalMode: "none",
      },
    ],
    defaultOutline: true,
    fullBleedTile: false,
    defaultFootPadding: 4,
    supportsDyeMask: true,
    supportsEmissive: true,
    supportsStructureSlicer: false,
    examplePrompts: [
      "Viking horned frost knight helmet in vibrant cobalt blue steel",
      "Royal tattered adventurer cape with gold trim clasp",
      "Blazing molten inferno greatsword with glowing orange blade",
      "Compact drakeling wings with glowing ember tips",
    ],
  },
  {
    id: "mob_character",
    name: "Mob / Companion / Boss",
    icon: "👾",
    shortDesc: "4-direction critters, overworld/cave monsters, companions & World Bosses",
    howUsedInGame:
      "True 4-direction Y-sorted entities (Row 0: Down, Row 1: Up, Row 2: Left, Row 3: Right). Default 3×2 Auto-Mirror draws Front, Back & Right walk frames and mirrors Right → Left for 100% consistent 4-direction sheets!",
    sizeOptions: [
      { label: "16×16 (CoA Critter / Chicken / Slime)", width: 16, height: 16, note: "Authentic tiny CoA ~12×14px critter" },
      { label: "20×20 (Compact Critter / Rat / Spider)", width: 20, height: 20, note: "Slightly chunkier small mob" },
      { label: "24×24 (Small Mob / Beetle / Wolf)", width: 24, height: 24, note: "Mid-small creature (smaller than hero)" },
      { label: "32×32 (Standard Mob / Goblin / Companion)", width: 32, height: 32, note: "Hero-sized 1×1 classic CoA mob" },
      { label: "48×48 (Elite / Mini-Boss)", width: 48, height: 48, note: "2×2 tile footprint" },
      { label: "64×64 (World Boss)", width: 64, height: 64, note: "3×3 raid boss" },
    ],
    defaultSizeIdx: 0,
    defaultLayoutId: "4dir_walk_mirror",
    sheetLayouts: [
      {
        id: "4dir_walk_mirror",
        label: "4-Dir Walk Sheet (3×2 Auto-Mirror → 4×2)",
        cols: 2,
        inputRows: 3,
        outputRows: 4,
        directionalMode: "4dir_mirror",
        motionStyle: "walk",
        verticalAlign: "bottom",
        note: "Best AI consistency: Nano Banana draws Front, Back & Right (2 walk frames each); Forge auto-mirrors Right → Left.",
      },
      {
        id: "4dir_fly_mirror",
        label: "4-Dir Flying / Flap Sheet (4×3 Auto-Mirror → 4×4)",
        cols: 4,
        inputRows: 3,
        outputRows: 4,
        directionalMode: "4dir_mirror",
        motionStyle: "hover",
        verticalAlign: "center",
        note: "For bats, butterflies, flying books & birds: 4 dramatic wing-beat frames (Up → Wide → Deep Down → Mid) in Front, Back & Side views, vertically centered with no ground shadow.",
      },
      {
        id: "4dir_walk_full",
        label: "4-Dir Full Asymmetric (4×2 = 8 panels)",
        cols: 2,
        inputRows: 4,
        outputRows: 4,
        directionalMode: "4dir_full",
        note: "Use for asymmetric weapon/shield mobs or reloading a saved 4-row sheet.",
      },
      {
        id: "4dir_static_mirror",
        label: "4-Dir Turnaround (3×1 Auto-Mirror → 4×1)",
        cols: 3,
        inputRows: 1,
        outputRows: 4,
        directionalMode: "4dir_mirror",
        note: "Quick 1-frame-per-direction concept sheet (Front | Back | Right).",
      },
      {
        id: "2f_strip",
        label: "2-Frame Single-Dir Strip (Legacy 2×1)",
        cols: 2,
        inputRows: 1,
        outputRows: 1,
        directionalMode: "none",
      },
      {
        id: "single_static",
        label: "Single Static Sprite (1×1 — Dummy / Stationary)",
        cols: 1,
        inputRows: 1,
        outputRows: 1,
        directionalMode: "none",
        note: "Best for stationary Training Dummies, totems, or non-walking targets.",
      },
    ],
    defaultOutline: true,
    fullBleedTile: false,
    defaultFootPadding: 1,
    supportsDyeMask: false,
    supportsEmissive: true,
    supportsStructureSlicer: false,
    examplePrompts: [
      "Tiny cute chunky cream-white CoA farm chicken with red comb, orange T-beak, warm tan shaded belly, stubby orange feet",
      "Plump forest goblin warrior holding a wooden club, chibi 3/4 top-down RPG monster",
      "Glowing crystal cavern spider with bright cyan eyes and obsidian legs",
      "Cute floating ember wisp companion with smiling glowing yellow eyes",
    ],
  },
  {
    id: "ground_tile",
    name: "Map Ground Tile",
    icon: "🌿",
    shortDesc: "Seamless 16×16 terrain tiles & 3×3 variation sheets for LDtk",
    howUsedInGame:
      "Full-bleed edge-to-edge tiles (no outer outline) painted in LDtk Terrain IntGrid. Previewed live in a 5×5 tiled floor grid so you catch repeating seams immediately.",
    sizeOptions: [
      { label: "16×16 (Single Ground Tile)", width: 16, height: 16, note: "1×1 LDtk terrain tile" },
      { label: "48×48 (3×3 Tile Sheet = 9 tiles)", width: 48, height: 48, note: "Auto-slices into 9 seamless 16×16 tiles" },
    ],
    defaultSizeIdx: 0,
    defaultLayoutId: "tile_seamless",
    sheetLayouts: [
      { id: "tile_seamless", label: "Full-Bleed Seamless Texture", cols: 1, inputRows: 1, outputRows: 1, directionalMode: "none" },
    ],
    defaultOutline: false,
    fullBleedTile: true,
    defaultFootPadding: 0,
    supportsDyeMask: false,
    supportsEmissive: false,
    supportsStructureSlicer: true,
    examplePrompts: [
      "Top-down earthy mossy cobblestone village road tiles, warm RPG fantasy palette",
      "Top-down dark indigo cracked cavern stone floor with tiny cyan crystal flecks",
      "Top-down golden desert sand with subtle wind ripples and small pebbles",
      "Top-down shallow turquoise tropical ocean water with crisp pixel ripples",
    ],
  },
  {
    id: "large_structure",
    name: "Large Structure / Building",
    icon: "🏛",
    shortDesc: "Houses, blacksmiths, trees, bridges & arches sliced to 16×16 LDtk tiles",
    howUsedInGame:
      "Generates ONE cohesive structure so perspective & lighting match across the entire piece, then slices it into 16×16 LDtk tiles + splits Base (colliding) vs Overhead Roof/Canopy (walk-behind)!",
    sizeOptions: [
      { label: "16×16 (1×1 tile — Ground Detail / Flower / Pebble)", width: 16, height: 16, note: "Walk-over ground clutter, mushroom, or flower patch" },
      { label: "16×32 (1×2 tiles — Rose / Sunflower / Crystal)", width: 16, height: 32, note: "Slim vertical flora, torch, or crystal cluster" },
      { label: "32×32 (2×2 tiles — Chest / Sign / Boulder)", width: 32, height: 32, note: "Standard town prop or boulder" },
      { label: "32×48 (2×3 tiles — Tree / Well / Arch)", width: 32, height: 48, note: "Tall Y-sorted prop or pine tree" },
      { label: "48×48 (3×3 tiles — Market Stall / Shrine)", width: 48, height: 48, note: "Town hub booth or altar" },
      { label: "64×64 (4×4 tiles — Blacksmith / Cottage)", width: 64, height: 64, note: "Full town building with walk-behind roof" },
      { label: "64×80 (4×5 tiles — Watchtower / Gatehouse)", width: 64, height: 80, note: "Tall fortified landmark" },
      { label: "80×64 (5×4 tiles — Inn / Guild Hall)", width: 80, height: 64, note: "Wide town centerpiece" },
    ],
    defaultSizeIdx: 4,
    defaultLayoutId: "structure_slice",
    sheetLayouts: [
      { id: "structure_slice", label: "Unified Structure -> Auto-Slice 16×16", cols: 1, inputRows: 1, outputRows: 1, directionalMode: "none" },
    ],
    defaultOutline: true,
    fullBleedTile: false,
    defaultFootPadding: 0,
    supportsDyeMask: false,
    supportsEmissive: true,
    supportsStructureSlicer: true,
    examplePrompts: [
      "Cozy medieval fantasy blacksmith workshop cottage with stone chimney, anvil out front, glowing warm forge fire, blue shingled roof",
      "Ancient carved stone dungeon cave entrance archway flanked by glowing cyan runes and mossy vines",
      "Wooden harbor dock pier with coiled rope, barrels, and glowing brass lantern",
      "Town square stone wishing well with wooden shingle roof and hanging bucket",
    ],
  },
  {
    id: "spell_vfx",
    name: "Tibia-Style Spell VFX",
    icon: "✨",
    shortDesc: "Crisp 4-frame tile elemental spell bursts for dark caves & combat",
    howUsedInGame:
      "4-frame horizontal burst strip rendered in Pass 3 Emissive Overlay ('add' blend mode above cave darkness) — inspired by Tibia's unmistakable tile-snapped spell visuals.",
    sizeOptions: [
      { label: "32×32 (Single-Tile Burst)", width: 32, height: 32, note: "Fireball, ice spike, poison puff, heal sparkle" },
      { label: "48×48 (Large AoE Nova)", width: 48, height: 48, note: "3×3 tile lightning ring or inferno nova" },
    ],
    defaultSizeIdx: 0,
    defaultLayoutId: "spell_4f",
    sheetLayouts: [
      { id: "spell_4f", label: "4-Frame Spell Animation Strip", cols: 4, inputRows: 1, outputRows: 1, directionalMode: "none" },
      { id: "single", label: "Single Burst Frame", cols: 1, inputRows: 1, outputRows: 1, directionalMode: "none" },
    ],
    defaultOutline: false,
    fullBleedTile: false,
    defaultFootPadding: 0,
    supportsDyeMask: false,
    supportsEmissive: true,
    supportsStructureSlicer: false,
    examplePrompts: [
      "Pixel art blazing orange fire explosion spell burst expanding across 4 animation frames",
      "Pixel art jagged cyan frost ice crystal eruption spell across 4 frames",
      "Pixel art crackling violet arcane lightning bolt impact across 4 frames",
    ],
  },
];

export function getArchetypeSpec(id: SpriteArchetypeId): SpriteArchetypeSpec {
  return SPRITE_ARCHETYPES.find((a) => a.id === id) ?? SPRITE_ARCHETYPES[0]!;
}

export function getLayoutSpec(spec: SpriteArchetypeSpec, layoutId: string): SheetLayoutOption {
  return spec.sheetLayouts.find((l) => l.id === layoutId) ?? spec.sheetLayouts[0]!;
}

/**
 * Compiles a casual designer prompt into an ultra-specific, pixel-forge-optimized Nano Banana prompt!
 */
export function compileNanoBananaPrompt(params: {
  archetypeId: SpriteArchetypeId;
  userPrompt: string;
  width: number;
  height: number;
  sheetCols: number;
  sheetRows?: number;
  directionalMode?: DirectionalMode;
  motionStyle?: MotionStyle;
  chromaHex: string;
  useStyleAnchor: boolean;
}): string {
  const {
    archetypeId,
    userPrompt,
    width,
    height,
    sheetCols,
    sheetRows = 1,
    directionalMode = "none",
    motionStyle = "walk",
    chromaHex,
    useStyleAnchor,
  } = params;
  const cleanUser = userPrompt.trim() || "medieval fantasy iron sword";
  const chromaDesc =
    chromaHex === "#ff00ff"
      ? "solid uniform bright magenta (#FF00FF) studio background"
      : "solid uniform bright lime-green (#00FF00) studio background";

  const isTiny16 = Math.max(width, height) <= 20;
  const chunkyDensityNote = isTiny16
    ? `ULTRA-CHUNKY LOW-RESOLUTION ${width}x${height} PIXEL ART (authentic Curse of Aros / Game Boy Advance tiny critter scale — roughly 11x13 to 14x14 big chunky square pixels per sprite, thick crisp 1-pixel black outline, simple bold 1-pixel eyes and 2-pixel beak/feet, minimal clean flat shading, NO tiny detailed feathers or high-res pixel clutter!).`
    : "Crisp 16-bit retro pixel art game sprite in classic 3/4 top-down 2D MMORPG style (like Curse of Aros / SNES Zelda / Tibia). Bold chunky readable silhouette, flat clean color clusters, high-contrast shading, crisp dark #141118 outlines.";

  const styleCore = [
    chunkyDensityNote,
    "NO blurry gradients, NO anti-aliasing, NO drop shadows on the background, NO grid lines, NO labels, NO text, NO borders, NO watermarks.",
    useStyleAnchor
      ? "Match the exact chunky pixel density, 3/4 top-down projection, outline weight, and warm fantasy color harmony of the attached Varendal style anchor."
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  switch (archetypeId) {
    case "item_icon":
      return `${styleCore}
ASSET TYPE: Flat 2D RPG inventory/loot icon centered neatly inside a square canvas (target final size ${width}x${height} pixels).
SUBJECT: ${cleanUser}.
COMPOSITION: Show the single item cleanly front-facing or diagonal (for swords/tools), isolated on a ${chromaDesc} with generous empty margin around edges.`;

    case "paperdoll_equipment":
      if (sheetCols === 3) {
        return `${styleCore}
ASSET TYPE: Modular 2D RPG paperdoll cosmetic turnaround spritesheet divided into 3 EQUAL horizontal columns side-by-side (Left column = Front view facing down, Middle column = Right Side profile view, Right column = Back view facing up). Target per-frame size ${width}x${height} pixels for a compact chibi pixel hero.
SUBJECT: ${cleanUser} ONLY (floating isolated equipment piece, NO mannequin/body underneath unless clothing).
COMPOSITION: Keep all 3 views identically scaled and horizontally aligned on the exact same vertical baseline, separated cleanly on a ${chromaDesc}. Use one vibrant primary color family for main armor/cloth areas so it can be palette-dyed.`;
      }
      return `${styleCore}
ASSET TYPE: Single 2D RPG modular weapon or shield sprite (target final size ${width}x${height} pixels).
SUBJECT: ${cleanUser}.
COMPOSITION: Crisp diagonal or upright orientation ready to attach to a chibi hero's hand socket, isolated cleanly on a ${chromaDesc}.`;

    case "mob_character":
      if (motionStyle === "hover" && directionalMode === "4dir_mirror" && sheetRows === 3 && sheetCols === 4) {
        return `${styleCore}
ASSET TYPE: 2D top-down RPG 4-direction FLYING / FLAPPING creature spritesheet arranged in an EXACT 4-COLUMN × 3-ROW uniform invisible grid (12 sprites total — 4 dramatic continuous wing-flap / hover frames per direction, classic Curse of Aros aerial mob style):
- ROW 1 (Top row, 4 frames): FRONT VIEW facing straight DOWN toward the camera (body & eyes facing forward).
- ROW 2 (Middle row, 4 frames): BACK VIEW facing straight UP away from the camera (back of body/head, no eyes visible).
- ROW 3 (Bottom row, 4 frames): RIGHT SIDE PROFILE facing RIGHT (clear side silhouette flying right).
EXACT 4-COLUMN ANIMATION CYCLE across EVERY row (left to right):
- Column 1 (Peak Upstroke): Wings / pages / aerial appendages raised HIGH UP in a sharp V above the head/body!
- Column 2 (Wide Power Stroke): Wings / pages stretched WIDE OUT horizontally at full wingspan!
- Column 3 (Deep Downstroke): Wings / pages swept FAR DOWN well below the body/belly in a deep downward arc!
- Column 4 (Mid Recovery): Wings / pages arched gently at mid-level recovering back upward!
SUBJECT: ${cleanUser}.
COMPOSITION: Target cell size ${width}x${height} pixels. Strictly 4 columns × 3 rows ONLY. Keep the central body/head at the SAME steady scale and position across all 12 frames while ONLY the wings/pages sweep dramatically up and down! Airborne floating pose — NO walking legs, NO ground shadow (shadow is rendered separately by the game engine), wide empty ${chromaDesc} gutters between every sprite.`;
      }
      if (directionalMode === "4dir_mirror" && sheetRows === 3) {
        if (motionStyle === "hover") {
          return `${styleCore}
ASSET TYPE: 2D top-down RPG 4-direction FLYING / FLAPPING creature spritesheet arranged in an EXACT 2-COLUMN × 3-ROW uniform invisible grid (STRICTLY ONLY 2 sprites side-by-side per row, 6 sprites total — NEVER 3 or 4 columns!):
- ROW 1 (Top row, 2 sprites): FRONT VIEW facing straight DOWN — Left cell = Wings/pages raised HIGH UP in a V above head, Right cell = Wings/pages swept DEEP DOWN below body!
- ROW 2 (Middle row, 2 sprites): BACK VIEW facing straight UP — Left cell = Wings/pages raised HIGH UP, Right cell = Wings/pages swept DEEP DOWN!
- ROW 3 (Bottom row, 2 sprites): RIGHT SIDE PROFILE facing RIGHT — Left cell = Wings/pages raised HIGH UP above back, Right cell = Wings/pages swept DEEP DOWN below belly!
SUBJECT: ${cleanUser}.
COMPOSITION: Target cell size ${width}x${height} pixels. Dramatic unmistakable wing silhouette change between Left and Right columns! Airborne floating pose — NO walking feet, NO ground shadow, wide empty ${chromaDesc} gutters between sprites.`;
        }
        return `${styleCore}
ASSET TYPE: 2D top-down RPG 4-direction creature spritesheet arranged in an EXACT 2-COLUMN × 3-ROW uniform invisible grid (STRICTLY ONLY 2 sprites side-by-side per row, 6 sprites total — NEVER draw 3 or 4 columns per row!):
- ROW 1 (Top row, 2 sprites): FRONT VIEW facing straight DOWN toward the camera (symmetrical front face, eyes & beak/mouth facing forward). Left cell = Idle/Step A, Right cell = Walk/Step B (slight foot shift / bob).
- ROW 2 (Middle row, 2 sprites): BACK VIEW facing straight UP away from the camera (back of head, tail/back silhouette, no eyes visible). Left cell = Idle/Step A, Right cell = Walk/Step B.
- ROW 3 (Bottom row, 2 sprites): RIGHT SIDE PROFILE facing RIGHT (clear side silhouette facing right). Left cell = Idle/Step A, Right cell = Walk/Step B (feet mid-stride).
SUBJECT: ${cleanUser}.
COMPOSITION: Target cell size ${width}x${height} pixels. Strictly 2 columns × 3 rows ONLY. All 6 sprites MUST be centered inside their own invisible cell with identical scale, identical foot baseline, and wide empty ${chromaDesc} gutters between every sprite so nothing touches or doubles.`;
      }
      if (directionalMode === "4dir_full" && sheetRows === 4) {
        return `${styleCore}
ASSET TYPE: 2D top-down RPG 4-direction creature spritesheet arranged in an EXACT 2-COLUMN × 4-ROW uniform invisible grid (STRICTLY ONLY 2 sprites side-by-side per row, 8 sprites total — NEVER draw 3 or 4 columns per row!):
- ROW 1 (2 sprites): FRONT VIEW facing straight DOWN — Left cell = Step A, Right cell = Step B.
- ROW 2 (2 sprites): BACK VIEW facing straight UP — Left cell = Step A, Right cell = Step B.
- ROW 3 (2 sprites): LEFT SIDE PROFILE facing LEFT — Left cell = Step A, Right cell = Step B.
- ROW 4 (2 sprites): RIGHT SIDE PROFILE facing RIGHT — Left cell = Step A, Right cell = Step B.
SUBJECT: ${cleanUser}.
COMPOSITION: Target cell size ${width}x${height} pixels. Strictly 2 columns × 4 rows ONLY. All 8 sprites MUST share identical scale, consistent colors/equipment, identical foot baseline, and wide empty ${chromaDesc} spacing between every cell.`;
      }
      if (directionalMode === "4dir_mirror" && sheetCols === 3 && sheetRows === 1) {
        return `${styleCore}
ASSET TYPE: 2D top-down RPG creature 3-direction turnaround arranged in 3 EQUAL horizontal columns side-by-side (target per-frame size ${width}x${height} pixels):
- Left column = FRONT VIEW facing straight DOWN toward camera.
- Middle column = BACK VIEW facing straight UP away from camera.
- Right column = RIGHT SIDE PROFILE facing RIGHT.
SUBJECT: ${cleanUser}.
COMPOSITION: Identical scale and foot baseline across all 3 views, cleanly isolated on a ${chromaDesc}.`;
      }
      if (sheetCols === 2) {
        return `${styleCore}
ASSET TYPE: 2D top-down RPG creature animation strip divided into 2 EQUAL side-by-side panels (Left panel = Idle/Step Frame 1, Right panel = Walk/Bounce Frame 2). Target per-frame size ${width}x${height} pixels.
SUBJECT: ${cleanUser}.
COMPOSITION: Front-facing 3/4 top-down silhouette, identical scale and foot baseline in both panels, cleanly separated on a ${chromaDesc}.`;
      }
      return `${styleCore}
ASSET TYPE: Single 3/4 top-down RPG monster/companion sprite (target final size ${width}x${height} pixels).
SUBJECT: ${cleanUser}.
COMPOSITION: Front-facing 3/4 perspective, readable chibi-fantasy silhouette centered on a ${chromaDesc}.`;

    case "ground_tile":
      return `${styleCore}
ASSET TYPE: Seamless tileable top-down RPG ground terrain texture filling 100% of the canvas edge-to-edge (NO border, NO frame, NO background cutout, NO single isolated rock). Target pixel grid ${width}x${height} pixels.
SUBJECT: ${cleanUser}.
COMPOSITION: Flat overhead 3/4 ground texture that tiles cleanly horizontally and vertically with subtle organic pixel variation and zero harsh edge seams.`;

    case "large_structure": {
      const cols = Math.max(1, Math.round(width / 16));
      const rows = Math.max(1, Math.round(height / 16));
      return `${styleCore}
ASSET TYPE: Cohesive large 3/4 top-down RPG building / environment structure designed to snap onto a ${cols}x${rows} tile grid (${width}x${height} pixels total at 16px per tile).
SUBJECT: ${cleanUser}.
COMPOSITION: Straight orthographic front-facing 3/4 top-down view (NOT isometric diamond — horizontal walls parallel to the bottom edge so it aligns cleanly with square 16x16 map tiles!). Bottom foundation aligned flat along the base, visible roof/canopy on top, isolated on a ${chromaDesc}.`;
    }

    case "spell_vfx":
      if (sheetCols === 4) {
        return `${styleCore}
ASSET TYPE: Tibia-inspired crisp pixel-art elemental spell effect animation strip divided into 4 EQUAL horizontal frames side-by-side (Frame 1 = spark ignition, Frame 2 = expanding burst, Frame 3 = peak bright impact, Frame 4 = dissipating embers). Target per-frame size ${width}x${height} pixels.
SUBJECT: ${cleanUser}.
COMPOSITION: Bright luminous colors with white-hot core, crisp pixel edges (no smoky soft blur), isolated cleanly on a ${chromaDesc}.`;
      }
      return `${styleCore}
ASSET TYPE: Crisp Tibia-style tile elemental spell burst sprite (${width}x${height} pixels).
SUBJECT: ${cleanUser}.
COMPOSITION: Vivid glowing pixel burst centered on a ${chromaDesc}.`;
  }
}
