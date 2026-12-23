# Varendal — Phase 1 Persistent MMORPG Vertical Slice

A 2D top-down pixel-art mobile-first MMORPG built with a single-language TypeScript `pnpm` + Turborepo monorepo, PixiJS v8, an authoritative 10 Hz WebSocket world server, Supabase Postgres/Auth/Storage persistence, and a designer-friendly Game Config Admin Panel.

## Architecture

- **`apps/client`** — PixiJS v8 Landscape-first WebGL2/WebGPU renderer + React/Tailwind authentic CoA HUD:
  - **Pass 1 (World):** 16×16 nearest-neighbor overworld (`Varendal Glade` + Snow Ridge) opening northward into `Shadowglow Cavern`, Y-sorted 3/4 top-down trees/props/mobs/ore/woodcutting nodes, pixelated fading-edge shadows, and 32×32 modular socket-anchored paperdolls.
  - **Pass 2 (Half-Res Lightmap):** Smooth ambient zone transition (`#ffffff` outdoors → `#0e1530` cave) with flickering LDtk-placed wall torches, braziers, glowing cave crystals, and personal weapon lantern composited with `multiply` blend mode.
  - **Pass 3 (Emissive Overlay):** Glowing weapon blades, crowns, wings, bat eyes, golem rune cores, shadow crystals, torch flames, and melee AoE slash arcs rendered with `add` blend mode above the darkness mask.
  - **GPU Dye Shader:** Custom PixiJS v8 `PaletteDyeFilter` (WebGL2 GLSL + WebGPU WGSL) swapping 4-tone indexed cosmetic masks across 10 dye palettes in real time.
  - **Phase 1 Auth, Bank & Customizable HUD:** Supabase Email/Password Auth + Quick Play login, persistent 30-slot Town Bank Chest vault UI, and drag-and-scale CoA HUD Layout Editor (saved locally).
- **`apps/world-server`** — 10 Hz (`100 ms`) authoritative TypeScript WebSocket world server loading balance data from Supabase Postgres (falling back to local `content/`):
  - Sub-tick directional movement integration with zero stop-rebound and smooth tile/prop collision sliding
  - Hold-to-attack implicit Melee AoE + CoA monster behaviors (neutral provoke-only, aggressive radius, timid flee-on-hit, low-HP flee, idle wander, bounded server-side A* chasing)
  - Walk-up + single-tap **Interact** for auto-mining (Copper/Iron/Shadow Crystal), auto-woodcutting (Oak & Frost Pine trees), killer-locked ground loot pickups, and proximity-validated Town Bank vault transfers
  - Server-side Supabase Auth JWT verification (`/auth/v1/user`), instant save on bank transfers / wardrobe edits / disconnect, plus 15s off-tick autosave
- **`apps/studio-web`** — Warm-editorial **Varendal Game Config Admin Panel** (`http://localhost:5174`, API `:3002`) for live editing of the CoA XP Curve (Levels 1–120), Monsters (with integrated 4-direction Pixel Sprite Forge + Supabase Storage uploads), Items (5 CoA top categories), and World Tiles/Structures.
- **`packages/content-schema`**, **`packages/shared`**, **`packages/protocol`**, **`packages/db`** — Shared Zod schemas, LDtk compiler, A* pathfinder, CoA XP curve & combat formulas, compact binary `DataView` WebSocket codec, Drizzle schema, and Supabase REST/Storage/Auth store.
- **`content/`** — Designer-owned LDtk world (`content/world/varendal.ldtk`), XP curve, items, cosmetics/dyes, monsters, resource nodes, and forged sprites.
- **`tools/asset-forge`** — CLI pipeline converting raw Nano Banana / PNG concept sprites into crisp 4-direction palette-locked pixel sprites (`4dir_mirror` / `4dir_full`) + PixiJS v8 atlases.

## Quick Start

```bash
cp .env.example .env   # Add your Supabase project URL + publishable & secret keys
pnpm install
pnpm dev
```

- **Game Client:** `http://localhost:5173`
- **World Server:** `http://localhost:3001` (`ws://localhost:3001/ws`, `/health`, `/content`)
- **Admin Panel:** `http://localhost:5174` (Admin API on `http://localhost:3002`)

Apply the Phase 1 database schema once in your Supabase SQL Editor using `supabase/migrations/20261221214000_varendal_phase1_init.sql`, then click **Verify & Seed** in the Admin Panel.

## Controls

- **Move:** Bottom-left lockable dynamic/fixed Virtual Joystick (mobile/touch) or `WASD` / Arrow keys (desktop)
- **Attack (Melee AoE):** Tap or hold Bottom-right Sword button or `Space` / `J`
- **Interact (Mine / Chop / Bank / Loot):** Context-sensitive button auto-appears above Attack when in range, or press `E` / `F`
- **Consumables:** Tap 8-slot bottom hotbar or press `1`–`8`
- **HUD Layout Editor:** Open `⚙ Settings` → **Customize HUD Layout** to drag and scale any HUD widget
- **Wardrobe & Live GPU Dyes:** Click `✨` or press `C`
- **Chat / Inventory / Map:** HUD buttons or `Enter`, `I`, `M`

## Mobile Shell (Capacitor iOS & Android)

`apps/client/capacitor.config.ts` wraps the production Vite build for landscape iOS TestFlight and Android Play Internal builds:

```bash
# Build production client bundle and sync native Capacitor projects
pnpm --filter @varendal/client build
cd apps/client
npx @capacitor/cli add ios      # first time only (requires Xcode)
npx @capacitor/cli add android  # first time only (requires Android Studio)
pnpm --filter @varendal/client mobile:sync
```

## Asset Forge CLI

```bash
# Run built-in mock Nano Banana demo
pnpm forge --demo

# Process a 4-direction mob spritesheet
pnpm forge --in ./raw-sheet.png --out ./forged --size 16 --mode 4dir_mirror --chroma auto
```
