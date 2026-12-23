# Varendal World Design & Pixel-Art Style Guide

This living reference captures every visual, architectural, cartographic, and technical principle established while crafting Varendal so every future biome, dungeon, island, and town expansion maintains a unified, high-craft *Curse of Aros*-inspired MMORPG look and feel.

---

## 1. Visual Scale, Grid & Sprite Proportions

| Asset Category | Pixel Size | Ground Anchor | Outline | Shadow Style |
| --- | --- | --- | --- | --- |
| Ground Terrain Tiles | `48×48` (`3×3` seamless sheet of `16×16` tiles) | Grid-aligned via `tileVariantHash` (`tx % 3, ty % 3`) | None (full-bleed) | `none` |
| Player Paperdoll | `32×32` modular layers | `(0.5, 0.85)` | `#141118` 1px | Pixelated oval |
| Monsters (4-dir sheets) | `24×24`–`32×32` per cell (`2×4` or `4×4` flying) | `(0.5, 0.85)` | `#141118` 1px | Pixelated oval (lower offset for flyers) |
| Flat Ground Decals (stones, footprints, leaves, dune grass, ferns, rubble) | `12×12`–`16×16` | `(0.5, 0.5)` on `propsBelowLayer` | **Outlineless** (`enableOutline: false`) | `none` |
| Flat Interior Rugs (`woven_rug`, `rug_blue_nordic`) | `44×28` | `(0.5, 0.5)` on `propsBelowLayer` (NO random rotation/flip!) | `#141118` 1px | `none` |
| Compact Standing Props (boulders, stumps, reeds, cairns, flowers) | `16×16`–`28×24` | `(0.5, 0.92)` `+5px` on `entityLayer` | `#141118` 1px | `subtle` or `compact` |
| House Interior Furnishings (benches, tool racks, tables, hearths, shelves, kegs, wardrobes, armor stands) | `28×26`–`40×38` | `(0.5, 0.92)` `+5px` on `entityLayer` | `#141118` 1px | `compact` |
| Trees & Bushes (3-tier scale!) | Sapling `22×34`, Mid `32×46`, Grand `42×58` | `(0.5, 0.92)` `+5px` on `entityLayer` | `#141118` 1px | `canopy` (`palm` star-frond for palms) |
| Multi-Tile Landmarks & Town Furnishings | `40×36`–`64×48` | `(0.5, 0.92)` `+5px` on `entityLayer` | `#141118` 1px | `flush` (wells/fountains), `building` (wagons/stalls), `compact` (anvils/tables) |
| Water Props (`sea_rock`, `harbor_rowboat`) | `28×20`–`40×24` | `(0.5, 0.92)` `+5px` on `entityLayer` | Built-in rock/hull outline only (`enableOutline: false` so white surf foam NEVER gets a black ring!) | `none` |

### Key Sprite Forging Rules
- **Solid Pure Magenta Chroma (`#FF00FF`)** for all props/mobs — never ask for gradients, checkerboards, ground tiles, or cast shadows in raw generated art.
- **2×2 Batch Sheet Forging:** For cohesive prop families (e.g., medieval house furniture or biome landmarks), generate 4 distinct assets arranged cleanly in a 2×2 grid on solid `#FF00FF`, visually inspect the raw sheet, slice quadrants cleanly, and quantize/scale each sprite to its target pixel footprint. This keeps lighting, wood tones, and line weight tightly unified.
- **Zero Baked Cast Shadows:** All ground shadows are synthesized dynamically at runtime by our 3D zenith shadow projector (`buildAutoGroundShadow` in `apps/client/src/game/pixelArtFactory.ts`) so lighting direction, pixelation, and World Map shadow rendering stay 100% consistent.
- **Horizontal Foreshortening & Alignment Rule:** Never apply 90° dihedral rotation (`rotSteps`) to horizontally foreshortened ground sprites (`subtle_stones`, `dune_grass`, `lush_fern`, `dirt_sprouts`, `stone_rubble`) — horizontal mirror (`flipX`) only, or flat pebbles turn into awkward vertical pills. Never rotate or flip rectangular interior rugs (`woven_rug`, `rug_blue_nordic`) so carpets stay aligned with room walls.
- **Full-Bleed 3×3 Ground Tiles (`48×48`):** Ground terrain PNGs must fill 100% edge-to-edge with zero outlines and low-frequency tonal variation so `tileVariantHash()` tiles them across `3×3` tile blocks without visible 16×16 grid repeats.
- **Zero-Invisible-Obstacle Invariant:** Every `prop.kind` emitted in `content/world/varendal.ldtk` MUST exist in `content/world/world-assets.json` with a live `spriteUrl` synced to Supabase Storage (`varendal-sprites`) and `game_world_assets` (enforced by unit test in `apps/world-server/src/simulation.test.ts`).

---

## 2. Terrain Auto-Bordering, Coastlines & Water Rules

### C0-Continuous 2×2 Bilinear Organic Terrain Blending (`packages/shared/src/autoBorder.ts`)
- All flat ground terrains (`Grass`, `DirtAutumn`, `Sand`, `WastelandSoil`, `CobblePath`, `TownPlaza`, `Snow`, `HighlandRock`, `MountainMoss`) blend seamlessly via 3-octave world-space wave contours (`24px`, `11px`, `5px`) — NEVER sharp tile squares.
- **Plush Grass Edges:** `Grass` renders a 3-tone scalloped lip + detached 2–3px sunlit/emerald leaf tufts spilling over neighboring dirt, sand, mountain moss, and cobble edges.
- **Organic Tonal Dappling:** Broad terrain fields (`Grass`, `DirtAutumn`, `WastelandSoil`, `Sand`, `HighlandRock`, `MountainMoss`) receive gentle macro/micro world-space brightness modulation (±6–9%) so wide clearings feel organic rather than flat wallpaper.

### The Golden Shoreline Rule (Critical Gotcha!)
- **NEVER mix multiple high-contrast terrains directly on water** (e.g., white `Snow` touching yellow `Sand` or dark `Dirt` right along a shoreline tile).
- Always enforce a **2.5–3.5 tile single-terrain coastal buffer** around every ocean shore, inland lake, and alpine pond (`applyCleanCoastRim`):
  - **Western & Eastern Sand Beaches:** Pure `Sand` rim.
  - **Winter Coastlines & Alpine Ponds:** Pure `Snow` rim.
  - **Green Woodland Lakes, Mountain Tarns & Wasteland Coasts:** Pure `DirtAutumn` or `HighlandRock` rim.
- Keep **inland lakes and ponds at least 5+ tiles inside** the outer ocean coastline so they never sit on paper-thin sandbars about to breach into the sea.

### Ocean-Bounded Island Architecture & Expandability
- **No artificial boxy cliff walls along outer map edges.** Surround landmasses with **7–12 tiles of open `TileType.Water`** on outer borders and let the client's animated `TilingSprite` ocean backdrop extend infinitely to the horizon.
- **Coastal Sailing Piers (`WoodFloor` over `Water`):** Outdoor `WoodFloor` (not adjacent to `WoodWall`) automatically renders oak planks, iron nails, corner bollards, shore ramps (West, East, and North land connections!), and submerged pilings + ripples in adjoining water tiles. Place coastal piers facing open ocean on each biome coast as clean expansion gateways for Sailing & future archipelagos.
- **Avoid hard coordinate cutoffs (`x < 25`, `y < 64`):** Every biome boundary (`snowlineWorldX`, `coastSandWorldX`, `westSandCutoffY`, mountain/wasteland frontiers) must use continuous smoothstep noise + sine waves shared across neighboring LDtk levels so level borders NEVER produce straight lines or seams.

---

## 3. Architecture, Roads & Micro-Zone Composition

### Open-Wall Enterable Buildings & Rich Medieval Interiors
- Never represent playable town buildings as tiny closed dollhouses. Build compounds with **multi-piece architectural `WoodWall` / `StoneWall` perimeters** and generous **2–3 tile walkable open doorways** (`WoodFloor` / `TownPlaza`) so players walk straight inside to use anvils, workbenches, bank chests, and arcane tables.
- Reserve **tight per-building footprints**, NOT giant blank rectangles around town. Frame plazas and building yards directly with `log_pile`, `hay_bale`, `crates_barrels`, `flower_planter`, `town_bench`, lanterns, and garden flora.
- **Cozy Role-Specific Interiors:** Every enterable cottage, tavern, shop, barracks, chapel, warehouse, and outpost should tell a story inside:
  - Anchor the open walking center with a flat walk-over floor carpet (`woven_rug` for temperate towns, `rug_blue_nordic` for northern frontier buildings).
  - Place front-facing `hearth_fireplace` props **exclusively along north interior walls** so the 3/4 burning fire arch faces the camera naturally (wired to `"fire"` animation + warm hearth glow + rising chimney smoke).
  - Furnish workshops/sheds with `woodworking_bench`, `tool_rack`, `forge_anvil`, `craft_workbench`, `log_pile`; taverns/homes with `tavern_bar`, `dining_table_feast`, `cottage_table_mugs` (animated candle flicker), `cozy_bed`, `wooden_wardrobe`, `ale_keg_stand`, `sack_grain_pile`; armories/banks with `armor_stand`, `weapon_rack`, `bank_chest`; sanctums/herbalists with `alchemist_shelf` (animated potion shimmer), `arcane_table`, `bookshelf_desk`.
- **Interior Wall-Clearance Coordinate Gotcha:** Because `parseEntity` adds `+0.5` to `px / TILE`, a room bounded by wall tiles `[x0, x1] × [y0, y1]` has valid interior placement coords strictly within `[x0 + 1.0, x1 - 1.0] × [y0 + 1.0, y1 - 1.0]`. Moreover, tall standing furniture (`34–38 px` height with `anchorY = 0.92`, such as `armor_stand`, `tool_rack`, `wooden_wardrobe`, `hearth_fireplace`) projects ~2.1 tiles upward — place them at `y >= y0 + 1.8` (up to `y0 + 2.2` for tall armor stands) so helmets and top shelves stay cleanly inside the north wall rather than poking out over its roof edge! Keep 2–3 tile entryways unobstructed and verify every room interior via BFS flood-fill from player spawn.

### Road Design Principles
- **No ruler-straight corridors:** Always author roads as multi-point S-curving polylines meandering organically `±3–6` tiles around groves, hills, and landmarks.
- **Snug MMORPG Width:** Main village roads should be **~2.3–2.8 tiles wide** (`dist < 1.22 + wobble`), tapering gracefully from `CobblePath` in town → `DirtAutumn` in outer woods → `Sand` / `HighlandRock` in coastal/mountain biomes.
- **Never place fences or props across road centerlines:** Always tuck fences along yard/orchard perimeters clearly offset from road curves.

### Foliage Spacing, Zero-Overlap Occupancy & Strict Prop Invariants
- **The `+0.5` Entity-Offset Overlap Gotcha (Critical!):** `parseEntity` (`packages/shared/src/ldtk.ts`) shifts entity centers by `+0.5` tiles (`px / 16 + 0.5`). Marking occupancy solely at `(Math.floor(x), Math.floor(y))` misses the rendered center tile `(Math.floor(x + 0.5), Math.floor(y + 0.5))`, causing scattered flowers, ferns, and wheat to double-place inside standing props at `.5` offsets!
  - `LevelCanvas.addProp`, `addLight`, `addResource`, and `addPortal` MUST mark `solidOccupied` / `decorOccupied` on **both** raw and `+0.5`-shifted footprint tiles, add a **1-tile `decorOccupied` clearance skirt** around blocking props, and enforce exact `hasNearbyProp(x, y, 0.96)` distance checks for non-rug decals.
  - `scatterBiomeFoliageAndDetails()` MUST check `!lc.isDecorOccupied(x, y)` AND `!lc.hasNearbyProp(x, y, 1.35)` before spawning any tree, boulder, or companion sapling so wild trees/boulders NEVER spawn on top of `wheat_patch`es, garden beds, or shrines.
- **Water-Only Boats & Pure-Water Clearance (Critical Gotcha!):**
  - Never hardcode `harbor_rowboat` coordinates near noise-warped shorelines — organic coves shift and strand rowboats on `Sand` or `Snow`! Always place rowboats via `LevelCanvas.placeWaterBoat()` requiring a full **`5×3` pure `TileType.Water` pad** (2-tile horizontal clearance so wide `32px` hulls never kiss beach/snow tiles), and guard floating bob animations in `VarendalEngine.ts` (`bobbingProps`) with a runtime `world.getTile(...) === TileType.Water` check.
- **3-Tier Tree Scale & Twin Clustering:** Mix grand, medium, and sapling trees (e.g., `snow_pine_grand` + `snow_pine` + `snow_pine_sapling`, or `tall_pine` / `oak_tree` + `oak_sapling` + `berry_bush`). Tuck a young sapling or shrub diagonally beside ~28–34% of tall trees for authentic clustered woods while keeping `hasNearbySolid(x, y, 1)` clear so players never get trapped.
- **Boosted Seam Flora:** Increase walk-over border detail (`lush_fern`, `leaf_sprigs`, `dirt_sprouts`, `stone_rubble`) along terrain-change tiles (`nearOtherTerrain`) so transitions look lush and hand-painted.
- **Strict Prop-Terrain & Production-Tone Invariants:**
  - `mud_hollow` belongs **exclusively** inside scorched `WastelandSoil` — explicitly verify a 3×3 `WastelandSoil` pad beneath every placement (never in meadows, roads, or town!).
  - `water_reeds` hug earthy lake/pond banks; `driftwood_log` & `dune_grass` belong on golden sand; `snow_footprints` (3 rotated variants) & `frost_mushroom` belong on snow; `stone_rubble` & `rock_cairn` belong on mountain rock/moss.
  - `rose_bush` is ALWAYS solid (`blocksMovement: true`).
  - **Zero Placeholder / Debug Phrasing:** Never ship `"Future"`, `"Second City"`, `"TODO"`, `"WIP"`, or `"(Floor ±1)"` on signposts, portals, zone names, or map modal titles (`Underground Depths` / `Ironpeak Highlands`, not `F-1`/`F+1`). Enforced by regex test in `apps/world-server/src/simulation.test.ts`.

---

## 4. Sub-Tile Collision & 3D Zenith Shadows

### Tight Grounded Sub-Tile Collision (`packages/shared/src/ldtk.ts`)
- Because Y-sorted props anchor at `(0.5, 0.92)` offset `+5px`, blocking an entire integer tile `[tx, tx+1] × [ty, ty+1]` leaves ~8–11px of phantom invisible collision on the **north side** of low stones/fences, and integer `footprintW: 2` shifts collision **0.5 tiles too far east**.
- Always register compact and multi-tile blocking props in `getPropCollider()` (`packages/shared/src/ldtk.ts`) using **symmetrically centered sub-tile AABBs** relative to `(prop.x, prop.y)`:
  - Small boulders & cairns: `halfW: 0.38, minDy: 0.04, maxDy: 0.34`
  - Horizontal fences (`wood_fence_h`): `halfW: 0.82, minDy: 0.08, maxDy: 0.34`
  - Trees & shrubs: `halfW: 0.36, minDy: -0.02, maxDy: 0.36` (lets players walk naturally behind tree crowns)
  - Multi-tile landmarks (`well_shrine`, `stone_fountain`, `merchant_wagon`, `market_stall`): exact centered grounded rim so players walk flush to all 4 edges without clipping.

### 3D Zenith Shadow Rules (`apps/client/src/game/pixelArtFactory.ts`)
- `canopy`: rounded top-down crown projection centered smoothly beneath trunks.
- `palm`: 7-frond star-shaped shadow matching splayed palm fronds.
- `flush`: tight 1–2px perimeter ambient occlusion for flat-grounded octagonal stonework (`well_shrine`, `stone_fountain`) — prevents any hovering illusion.
- `compact`: bottom-contact contour trace for barrels, crates, logs, hay, benches, cairns, pillars, and workstations.
- `building`: shifted slightly north underneath wide wagon/stall undercarriages.
- `none`: flat walk-over decals and floating water props (`sea_rock`, `harbor_rowboat`).

---

## 5. Multi-Layer Vertical Floors & Modular Multi-Piece Structures

### Tibia-Style Vertical Map Layers (`floor` / LDtk `worldDepth`)
- Every LDtk level declares an integer `floor` field (matching `worldDepth`):
  - `floor = 0`: Surface overworld continent (infinite shimmering ocean backdrop).
  - `floor = -1` (and deeper `-2, ...`): Underground cellars, crypts, and mountain mines (`ambientColor: "#11172c"` dark lightmap with flickering torches/braziers/crystals; ocean backdrop hidden).
  - `floor = +1` (and higher `+2, ...`): Elevated mountain summits, towers, and upper wall ramparts (bright alpine ambient light, framed by `CliffWall` precipices).
- **Physical Solid Mountain Massif Rule (Critical Gotcha!):** NEVER float an elevated `+1` mountain plateau over walkable Floor `0` ground! Every walkable interior tile of an elevated mountain summit (`floor = +1`) MUST correspond 1:1 to a **solid, impassable `CliffWall` mountain rock massif** on `floor = 0` directly below it, with ascending stone stairs (`stairs_stone_up`) carved into the cliff foot so players physically climb the mountain instead of walking underneath an invisible floor.
- **Organic Asymmetric Towns & Visual Clearance Rules:**
  - **No boxy symmetrical city walls or whole-block `reserveRect()` blanking!** Let capitals and frontier towns grow organically with curving cobbled lanes, staggered building footprints, and dense walk-over wildflowers/gardens/trees carpeting every grassy yard between cottages.
  - Always track large sprite footprints (`visualBlocked`) separately from tile collision so lanterns/braziers NEVER spawn underneath gate towers, windmills, or overhangs (enforced by unit test in `apps/world-server/src/simulation.test.ts`).
- **Animated Biome Atmosphere & Poisonous Swamp Ponds:**
  - `SwampGround` (`21`) & `SwampWater` (`22`) render mossy peat shorelines with glowing chartreuse algae scum, live 6-frame bubbling toxic pond animation, bobbing lotus lily pads, animated boiling bog vents, fluttering banners, and viewport-culled biome ambient particles (butterflies, toxic swamp spores, arctic snowflakes, ash embers, hearth smoke).
- **Portal Placement Rule (`Portal` entity + visual stairs/ladder prop):**
  - Place a non-blocking walkable visual prop (`stairs_stone_down`, `stairs_stone_up`, `mine_ladder_down`) at `(x, y)` paired with a `Portal` entity (`targetFloor`, `targetX`, `targetY`, `label`).
  - **Offset Landing Coordinates (`1.2–1.5` tiles away from return stairs):** Always land players cleanly adjacent to the destination staircase on open walkable floor so walking off stairs feels natural and NEVER bounces back!
  - Players transition automatically on step-in (with an `850ms` cooldown) OR by pressing Interact (`E`/`F`/button) when adjacent.
  - All combat, aggro, A* chasing, mining, banking, loot pickup, and World Map fog-of-war (`${floor}:${cx},${cy}`) are strictly floor-isolated.

### Modular Multi-Piece Structures & City Gate Archways
- **Large Ships & Multi-Part Structures:** To compose grand structures larger than `64px` (such as docked 9-tile sailing caravels) with zero seam mismatch, forge the full master sprite (e.g. `144×80 px`) and slice it pixel-perfectly into aligned tile-multiple modules (`ship_bow`, `ship_mid_mast`, `ship_stern_cabin` at `48×80 px` each, placed 3 tiles apart on the same `y` row). Apply `#141118` hull outlines strictly to solid wood/sail pixels while leaving pale waterline foam un-outlined.
- **Overhead Walk-Through Gateways (`stone_gate_arch`):** Render fortified city gate archways on `propsOverheadLayer` with `blocksMovement: false`, relying on the flanking `StoneWall` tiles for crisp pillar collision so heroes walk smoothly underneath the portcullis arch.

---

## 6. World Map Performance & Input UX

### 60 FPS Real-Sprite World Map Architecture (`VarendalEngine.ts`, `App.tsx`, `Modals.tsx`)
- **Stabilize All Modal Callbacks (`useCallback` / `useMemo`):** `App.tsx` updates HUD state every `80ms` (`12.5 Hz`). Passing inline arrow functions (`renderWorldMap={(...) => ...}`) into `<WorldMapModal>` recreates the prop reference 12.5× per second and triggers a full map canvas re-render on every HUD tick! Always stabilize `renderWorldMap` / `isTileExplored` with `useCallback` and memoize marker filtering (`bankProps`, `workshopProps`, `arcaneProps`) with `useMemo`.
- **Cache the Static Map Base Canvas (`worldMapBaseCache`):** Bake terrain + flat decals + Y-sorted real miniature sprites + cast shadows once per `${floor}:${pixelsPerTile}` key (evicting LRU entries past 6 zoom/floor caches; invalidated on asset hot-reload).
  - Fill surface ocean water with a **single GPU-tiled `ctx.createPattern(..., "repeat")` `fillRect`** instead of iterating tens of thousands of per-tile `drawImage` calls, drawing only rare `SwampWater` / non-surface water tiles individually.
  - Composite Fog-of-War using **multi-stop soft radial gradients** (`0 -> 1.0`, `0.42 -> 0.92`, `0.72 -> 0.38`, `1.0 -> 0`) on a lightweight `2×`-tile offscreen `fogCanvas` blitted with `imageSmoothingQuality = "high"` — NEVER run full-resolution CPU `ctx.filter = "blur(...)"` across a multi-megapixel map canvas!
- **Disable Movement While World Map Is Open:** Immediately zero `joyVecRef`, `keyVecRef`, `pressedKeysRef`, and attack refs and send `(0, 0, false)` when `activeModal === "map"`, gating WASD/Arrows, joystick, Space/J, and E/F while keeping `M` and `Escape` responsive to close the map.

---

## 7. Operational Checklist & Gotchas for World Expansions
1. **Batch AI Image Generation:** Launch at most **3 concurrent `image-generator` subagents** at once to avoid transient `503` capacity errors. Always visually inspect both raw images AND forged PNGs via `read_file`.
2. **Chunked GPU Ground Textures:** `VarendalEngine` automatically slices baked ground & shoreline canvases into `64×64`-tile (`1024×1024 px`) GPU chunks per floor and caches them per `floor`, so elongated continents (`> 256` tiles tall) and multi-floor dungeons never exceed `4096 px` WebGL2 texture limits.
3. **Organic Coastline Anchors:** Never clamp `islandLandMargin` with hard rectangular boxes near shorelines (they create boxy square coast corners!). Always use smooth elliptical SDFs (`ellipseSdf`) when guaranteeing land beneath towns or quays.
4. **Automated QA + 1:1 Close-Up Visual Inspection Before Shipping:** Run both full-continent satellite renders AND **1:1 (`16px/tile`) close-up crops** of towns, house interiors, harbors, and biome transitions — visually inspect via `read_file` to catch wall-poking tall furniture, shore-kissing boats, or empty quay stretches that coordinate checks miss. Keep automated invariants green in `apps/world-server/src/simulation.test.ts` (`0` boats on land, `0` non-aquatic props on water/walls, `0` overlapping props `d < 0.85`, `0` debug/WIP labels, `0` invisible obstacles, and 100% BFS interior reachability).
5. **Supabase Project Separation:** Never touch the global `supabase_mcp` server; sync sprites & `game_world_assets` strictly through `@varendal/db` using `.env`.
6. **Rebuild Order:** `@varendal/shared build` → `buildVarendalWorld.ts` → `pnpm -r build` → `pnpm -r typecheck` → `pnpm -r test` → Supabase upload → restart `world-server`.
