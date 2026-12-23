# Varendal — Project Seed Context (2D Mobile Pixel-Art MMORPG)
*Repository path: `/Users/pontus/github/varendal` — Drop this file at the repository root as `PROJECT_CONTEXT.md` to seed new coding conversations with the complete architectural vision, locked tech stack, reference UI/mechanics breakdown, infrastructure plan, and engineering guardrails.*

---

## 1. Vision & Team Context

* **Project Name:** **Varendal**
* **Goal:** Build a fun, addictive, non-pay-to-win **2D top-down pixel-art mobile MMORPG** (spiritual successor to **Curse of Aros** / pocket OSRS) distributed on **iOS App Store, Google Play, and instant Web browser** (plus optional Desktop/Steam later).
* **Founding Team:**
  * **Engineering + AI-Assisted Dev:** Core client/server engine, infrastructure, tooling, and pipelines.
  * **Lucas (Co-Founder / Game Design & Balance):** Previously contributed feedback and mechanic balancing to *Curse of Aros*. Owns game mechanics, skill curves, monster/boss balance, world maps, economy tuning, and cosmetics ideas.
* **Key Lessons Learned from Curse of Aros (Mistakes We Explicitly Avoid):**
  1. *No custom game engine / no multi-year Rust+WASM rewrite:* Use battle-tested frameworks and prioritize gameplay & content velocity.
  2. *No App Store bottleneck for content/balance/cosmetics:* Maps, item definitions, drop tables, cosmetics, and UI fixes must deploy over-the-air (OTA) via CDN without waiting on Apple/Google review.
  3. *No server rollbacks or item duping:* All economy, trade, rare-drop, and IAP mutations commit atomically to PostgreSQL with fencing-lease world hopping.
  4. *No designer bottleneck:* Lucas must be able to edit maps, cave lighting, spawns, items, quests, and cosmetics visually via **LDtk** + typed schemas/admin UI without writing engine code.
  5. *No Discord-only trading friction:* Ship a built-in **Global Grand Exchange (Auction House)** from early on (eliminating the World 1/3 `"buy 10k mess 5m @well"` trade chat spam visible in the reference screenshots).

---

## 2. Core Gameplay, Controls, HUD & Monetization Pillars

* **Screen Orientation:** **Landscape-first** mobile UI (like *Curse of Aros*), respecting iOS/Android safe areas/notches and scaling cleanly to tablets and desktop widescreen.
* **Controls & Feel (Faithful to Curse of Aros — NO Tap-to-Walk / NO Tap-to-Attack / NO Tap-to-Gather):**
  * **Movement — Lockable Virtual Joystick (Bottom-Left):**
    * **Unlocked (Dynamic/Floating) mode:** Touching and holding on the left side of the screen dynamically anchors the joystick under the finger and smoothly steers the character directly across the tile grid (debouncing/re-anchoring on tap-and-hold; no client A* pathfinding on taps).
    * **Locked (Fixed) mode:** Pins the joystick to a fixed bottom-left position. (Desktop/web maps cleanly to `WASD` / Arrow keys.)
    * **Monster Pathfinding:** While player movement is direct directional joystick steering against tile collision, **aggroed monsters DO use server-side A* pathfinding** to chase players around trees, rocks, and dungeon walls.
  * **Combat — Dedicated Attack Button (Bottom-Right, Lower Button):**
    * Dynamically displays the equipped weapon icon. **Tap or hold** to swing continuously at weapon attack speed (no tapping monsters directly).
    * **Implicit Melee AoE:** Swinging a melee weapon hits all monsters within immediate melee range simultaneously (creating the signature risk-vs-reward pack-pulling + potion-chugging combat loop).
    * **Magic Combat:** Uses Mana + elemental spells with individual cooldowns and secondary effects (DoTs, freeze/shiver) woven around movement.
  * **Gathering, Looting & World Interaction — Context-Sensitive Interact Button (Bottom-Right, Upper Button):**
    * Only appears when standing next to an interactive target (hides cleanly when nothing is in range to keep screen uncluttered). Default Hand icon dynamically morphs for Rock/Pickaxe, Tree/Axe, Fishing spot, Loot drop, NPC, Bank, Furnace/Anvil, or Cave entrance.
    * **Gathering:** Walk next to a resource node with the right tool equipped and tap **Interact once** → character automatically continues harvesting until you move away, the node depletes, or your inventory fills. **No stamina/energy gate** on grinding.
    * **Looting:** Walk near drops and tap **Interact** (30-second private killer-lock before loot becomes public; optional Membership **Loot Magnet** vacuums nearby drops automatically).
* **Authentic HUD & UI Architecture (Documented in `docs/reference/` Screenshots):**
  * **Title / Login Screen (`01_login_screen_world_picker.png`, `02_apple_signin_sheet.png`):** Live animated pixel world canvas behind title logo, **Sign in with Apple** & **Sign in with Google** buttons, **World Selector pill** showing region, live player count, ping (e.g., `World 3 (EU) — 192 players - 52ms`), and load bar, plus Wiki/Discord/Reddit/Music corner buttons.
  * **Main HUD (`03_overworld_wilderness_hud.png`, `04_town_hub_combat_dummies_pets.png`):**
    * *Bottom-Left:* Lockable floating/fixed virtual joystick + lock toggle.
    * *Bottom-Right:* Context-sensitive **Interact** (upper, auto-hides when out of range) + **Attack** (lower, equipped weapon icon).
    * *Bottom-Center Panel:* Top row shows **Health bar**, **Combat Level**, and 4 quick-menu icons (**Settings**, **World Map / Region Switcher**, **Chat**, **Backpack/Character Modal**); bottom row shows **8 Quick-Use Consumable / Potion hotbar slots** with live stack counts.
    * *Top-Left:* Semi-transparent scrolling **Chat overlay** + center-screen status toasts (e.g., `"Your speed boost has worn off."`).
    * *Top-Right / Right Edge:* Active **buff/boost countdown timers** + dismissible **Daily Wishes / Magic Lamp** badge.
  * **Settings Modal (`05_settings_audio_game.png`, `06_settings_layout_account.png`):** Music/Sound volume %, Hide player/pet names, **Lock joystick** toggle, Chat bubble size, Split action bar toggle, Attack button toggle, Show timers toggle, **Request Account Deletion** (mandatory for Apple App Store Guideline 5.1.1(v)!), EULA, Logout, plus HUD layout edit mode.
  * **Tabbed Character Modal (`08`–`12`):**
    * *Left 5 Tabs:* **Inventory** (30-slot `6×5` grid + Paperdoll Equipment slots: Cape, Helm, Amulet, Spellbook/Ammo, Shield, Chest, Weapon, Legs, Gloves, Boots, Ring, **3 Relic slots**, **3 Pet slots**, live Combat Stat breakdown), **Collection Dex** (silhouette bestiary/pet tracker like `6/93`), **Combat Stats** (Melee + Magic + Ranged levels summing to overall Combat Level; per-level **Fortification Stat Points** for HP/Defence + gold-sink Reset button!), **Skills** (scrollable grid with level + % bar), and **Daily Wishes** (3-lamp reward picker).
    * *Right 2 Quick Tabs:* **Cosmetic Wardrobe** & **Shard Shop**; bottom bar displays **Gold**, **Shards**, and magenta **Buy** CTA.
  * **Chat Modal (`07_chat_panel_tabs.png`):** 5 channel tabs (Whispers/Blocked, Local, Guild, World, System/Commands) + `Show in chat preview` toggle.
  * **World Map Modal (`13_world_map_markers.png`):** Zoomable (`+`/`-`) pixel world map across distinct biomes (Desert, Forest/Plains, Rocky Mountains, Snow), fog-of-war/cave areas, player head pin, and toggleable markers (`Show markers`) for Banks, Waypoints, Gathering spots, and `!` Tasks.
* **Core Progression & Differentiating Pillars (CoA Foundation + Lucas's High-Retention Expansions — see [`docs/LONG_TERM_DESIGN_PLAN.md`](docs/LONG_TERM_DESIGN_PLAN.md)):**
  * **Combat Disciplines & Mob AI:** Melee, Magic, and Ranged (each up to Level 120); overall **Combat Level = sum of combat disciplines** (e.g., Melee 70 + Magic 60 + Ranged 1 = Level 131). Leveling grants assignable **Fortification Stat Points** (HP, Defence) with an optional gold-sink Reset. Authentic CoA mob AI supports idle local spawn wandering, `neutral` (provoke-on-attack), `aggressive` (proximity radius), `timid` (immediate flee on hit), and orthogonal low-HP fleeing (`fleeHpPercent`).
  * **Tibia-Inspired Visual Spells:** Crisp, tile-readable pixel-art elemental spell VFX (fire waves, energy beams, ice storms, poison clouds, heal rings) rendered via Pass 3 Emissive Overlay so magic pops dramatically inside dark caves.
  * **Equipment RNG Modifiers + Reforging (Terraria-Style):** Gear drops/crafts roll weighted stat prefixes/modifiers + an NPC **Reforging Forge** (gold & material sink only — strictly non-P2W) driving loot excitement and long-term economic stability.
  * **Non-Combat Skills (up to 120) & 3-Tier Sailing:** Mining, Smithing, Woodcutting, Crafting (Relics), Fishing, Cooking, Spellbinding/Tailoring, Fletching, Alchemy, plus **Sailing** with a **3-tier ocean depth system** (Shallow Coastal → Open Sea → Abyssal Deep) for natural island/boss content gating and ship cosmetics.
  * **Companions (4 Archetypes):** Auto-Pickup, Combat, Support, and Vanity companions (leveling via combat XP, collectible in a Dex, with rich cosmetic skins/dyes).
  * **Structured Quest System:** Declarative `prerequisites → criteria → rewards + permanent unlocks` (gating sailing tiers, dungeons, reforging, and cosmetics).
  * **Social & Stock-Market Global Economy:** **Guild System** (ranks, cross-world Guild Chat, Guild Bank/emblems), **Friend System** (cross-world online presence, whispers, one-tap Join Friend world-hop), and a **Global Order-Book Auction House (Grand Exchange)** with stock-market-style real-time bid/ask limit order matching, partial fills, price history, and a small gold settlement tax sink.
  * **World Bosses, Dummies & Death Penalty:** Town training dummies for DPS testing, World Bosses with rare drop tables, Relics (3 passive slots), Skilling Chests/Keys, and Death Penalty (monster deaths lose 5% carried gold and 5% XP in current level; PvP deaths lose no XP).
* **Monetization (Curse of Aros Philosophy — Ethical F2P, Cosmetics-Heavy):**
  * **Zero forced ads. Zero Pay-to-Win combat stats.**
  * **Premium Currency (Shards):** Used for rich cosmetics (modular paperdoll armor/weapon/tool skins, GPU color dyes, walking trails, combat VFX, pet skins, emotes, nameplates, seasonal cosmetic tracks).
  * **Optional Monthly Membership:** Light Quality-of-Life perks (Loot Magnet auto-pickup, extra bank/inventory slots, extra daily wishes, optional member worlds) — strictly non-P2W.

---

## 3. Locked Tech Stack & Monorepo Blueprint

**Single-Language Full-Stack TypeScript Monorepo (`pnpm` + `Turborepo`)** — chosen for maximum AI coding accuracy, zero client/server protocol drift, rich React RPG UIs, instant OTA updates, and native iOS/Android + Web reach.

| Layer | Locked Technology | Purpose |
| :--- | :--- | :--- |
| **World Renderer** | **PixiJS v8** (WebGL2 / WebGPU) | Crisp nearest-neighbor 2D pixel art, batched texture atlases, smooth cave/torch lighting, emissive VFX, GPU dye shaders. |
| **Mobile & Game HUD** | **React + Tailwind CSS** (overlaid on canvas) | Inventory, bank, Grand Exchange, cosmetic wardrobe + live try-on, chat, skill tabs, shops, quests. |
| **Mobile Packaging** | **Capacitor** + **Fastlane** CI | Native iOS (`WKWebView`) & Android store builds, native plugins (RevenueCat IAP, Apple/Google Sign-In, Haptics, Push), plus instant Web play & OTA asset/UI updates. |
| **Authoritative World Server** | **Bun / Node.js (TypeScript)** + `uWebSockets.js` / `ws` | Fixed **`10 Hz` (100 ms)** authoritative grid simulation, spatial chunk AoI, ~1,000+ CCU per World instance. |
| **Global Control API** | **TypeScript (`Hono` / `Fastify`)** | World directory, handoff tokens, Grand Exchange order matching, Guilds, Friends, RevenueCat IAP webhooks, Admin content reload triggers. |
| **Shared Packages** | `packages/shared`, `packages/protocol`, `packages/content-schema`, `packages/db` | 100% shared combat formulas, XP curves, tile collision, server-side mob A* pathfinding, binary packet codecs, Zod content schemas, Drizzle ORM schema. |
| **Map Editor** | **LDtk** (Level Designer Toolkit) | Unified multi-zone world view, IntGrid autotiling & auto-collision, strictly typed entities (`MonsterSpawn`, `ResourceNode`, `Portal`, `NPC`, `LightSource`). |
| **Dynamic Content Logic** | **Zod YAML/JSON** (90%) + **Sandboxed TS Hooks** (10%) | Declarative items/mobs/drops/cosmetics/quests + typed TypeScript event scripts for custom boss phases & seasonal events (modern replacement for Lua). |
| **Database & Auth** | **Supabase** (PostgreSQL + Auth + Supavisor Pooler) | ACID accounts, characters, inventory/bank, Grand Exchange, cosmetics, idempotent IAP ledger. **First-class MCP support.** |
| **Cross-Server Event Bus** | **Upstash Redis** (TLS TCP `ioredis` Pub/Sub) | Global chat, whispers, guild chat, world heartbeats, `CONTENT_RELOAD` broadcasts, live IAP credit pings. **Official remote MCP (`https://mcp.upstash.com/mcp`).** *(Standard Redis protocol — 1 env var to swap to Redis Cloud or self-hosted Redis/Valkey + `mcp-redis` if ever needed.)* |
| **Regional Compute** | **Hetzner Cloud** (`fsn1`/`nbg1` EU, `ash` US-East, `sin` Asia-SG) | Multi-region persistent World Server VMs + Control API VM from Day 1 (no platform migration later; ~\$25–\$35/mo launch cost). |
| **Mesh & Deploys** | **Terraform (`hcloud`)** + **Tailscale** + **Caddy** + **GitHub Actions (GHCR)** | Private encrypted WireGuard mesh spanning Hetzner's separate continental zones + automated graceful-drain deploys across all regions. |
| **Assets & CDN** | **Cloudflare R2 + CDN** | Compiled LDtk chunks, spritesheet atlases, audio, and OTA bundles with **\$0 egress fees**. |
| **Payments (IAP)** | **RevenueCat** (Capacitor SDK + Webhooks) + optional Web Shop | Unified StoreKit 2 + Google Play Billing receipt validation; enroll in Apple/Google **15% Small Business Program**; optional Web Shop (Paddle / Xsolla / RevenueCat Web Billing) for PC/web & US external checkout. |

### Target Repository Layout
```text
varendal/
├── PROJECT_CONTEXT.md          # This seed context document
├── docs/
│   └── reference/              # 13 annotated Curse of Aros UI, HUD & visual style screenshots
├── apps/
│   ├── client/                 # PixiJS v8 renderer + React/Tailwind HUD + Capacitor iOS/Android shells
│   ├── world-server/           # 10 Hz authoritative regional game server (Bun/Node + WebSockets)
│   ├── control-api/            # Global REST API (Grand Exchange, Directory, Guilds, IAP webhooks)
│   └── studio-web/             # Internal web tool for Lucas (balance tables, cosmetic previewer, live reload)
├── packages/
│   ├── shared/                 # Combat math, XP curves, tile collision, mob A* pathfinding, crafting rules
│   ├── protocol/               # Binary packet encoder/decoder (shared client <-> server)
│   ├── content-schema/         # Zod schemas for items, cosmetics, mobs, loot tables, quests, LDtk maps
│   └── db/                     # Drizzle ORM schema & Supabase PostgreSQL migrations
├── content/                    # Versioned, designer-owned game content (Git-tracked)
│   ├── world/                  # LDtk project (.ldtk + split per-zone .ldtkl JSON files)
│   ├── items/                  # YAML/JSON definitions (gear, food, ores, logs, relics)
│   ├── cosmetics/              # Cosmetic items, socket anchor definitions, GPU dye palettes
│   ├── monsters/               # Stats, AI behavior profiles, drop tables
│   ├── quests/                 # Declarative quest & dialogue trees
│   └── scripts/                # Typed TS hooks for custom boss mechanics & seasonal events
├── tools/
│   ├── content-compiler/       # Validates all cross-refs, bakes map chunks & atlases, uploads to R2
│   └── asset-forge/            # Nano Banana -> bg removal -> grid snap -> palette quantize -> atlas packer
└── infra/
    ├── terraform/              # Hetzner Cloud VMs (eu, us, sg), firewalls, cloud-init (Docker, Caddy, Tailscale)
    ├── deploy/                 # Multi-region graceful drain + GHCR container rollout scripts
    └── fastlane/               # Automated TestFlight & Google Play release lanes
```

### Reference Screenshots Included in `docs/reference/`
* `01_login_screen_world_picker.png` — Login screen, Apple/Google sign-in, World selector (players + ping).
* `02_apple_signin_sheet.png` — Native iOS Sign in with Apple modal overlay.
* `03_overworld_wilderness_hud.png` — Overworld biome transition (autumn → snow), floating joystick, Interact + Attack buttons, bottom HP/Level/8-potion bar.
* `04_town_hub_combat_dummies_pets.png` — Town hub, training dummies with damage numbers, elaborate cosmetics & floating pets, Interact auto-hiding when out of range.
* `05_settings_audio_game.png` — Settings (Audio, Hide names) + center status toast.
* `06_settings_layout_account.png` — Settings (Lock joystick, Split action bar, Attack button toggle, Request Account Deletion).
* `07_chat_panel_tabs.png` — Full Chat modal with 5 channel tabs & preview toggle.
* `08_inventory_equipment_stats.png` — 30-slot Inventory, Paperdoll + 3 Relic + 3 Pet slots, Combat Stats, Wardrobe/Shop quick tabs, Gold/Shards/Buy footer.
* `09_pet_collection_dex.png` — Silhouette Collection Dex (`6/93`) for pets/discoveries.
* `10_combat_stats_allocation.png` — Combat disciplines (Melee/Magic/Ranged) + assignable Fortification Points (HP/Defence) & gold Reset.
* `11_skills_panel.png` — Non-combat Skills grid with levels & XP progress bars.
* `12_daily_wishes_lamps.png` — Daily Wishes 3-lamp reward picker & tiered XP crystals/stars.
* `13_world_map_markers.png` — Zoomable multi-biome pixel World Map with toggleable POI markers.

---

## 4. Visual, Atmospheric Lighting & Asset Pipeline Spec

### Canonical Pixel Grid & Visual Style (3/4 Top-Down Curse of Aros Aesthetic)
* **Projection & Outline Style:** Classic **3/4 top-down pixel art** (front-facing silhouettes, Y-sorted overlapping pine/fruit trees, crisp **1px dark outlines** on characters, monsters, props, and UI icons, smooth ground-tile biome transitions).
* **World Tiles:** `16 × 16` logical pixels (rendered crisp at `3×`–`4×` zoom in Landscape mobile viewports).
* **Player / Paperdoll Cell:** `32 × 32` logical pixels (compact chibi body ~`14 × 22` px anchored at `(16, 28)` foot-center, giving room for horned helmets, flowing capes, wings, shields, and oversized glowing swords without clipping).
* **Standard Monsters:** `16 × 16` (small critters like worms/slimes) to `32 × 32` px (`1×1` collision tile).
* **World Bosses:** `48 × 48` or `64 × 64` px (`2×2` or `3×3` tile footprint + AoE ground telegraphs).
* **Inventory / Hotbar / Shop Icons:** `32 × 32` px (with crisp 1px dark outline and stack-count badges).

### Smooth 2D Cave Lighting & Torch Pipeline (PixiJS v8)
To deliver atmospheric dark caves, flickering wall torches, player lanterns, day/night transitions, and glowing cosmetics at **<0.5 ms/frame** on mobile WebView:
1. **Pass 1 (World):** Render tile layers (`Ground`, `Props_Below`) + Y-sorted entities/paperdolls + `Props_Overhead` with nearest-neighbor crisp pixel sampling.
2. **Pass 2 (Half-Res Lightmap `RenderTexture`):**
   * Clear to zone's ambient darkness color (e.g., `#ffffff` outdoors, `#0d1226` deep cave — smoothly lerped over `0.6s` on zone transitions).
   * Render radial gradient light sprites using **`add` blend mode** for every LDtk-placed `LightSource` (wall torches, campfires, glowing crystals) and dynamic player lanterns, modulated with gentle sine-wave radius & alpha flicker.
   * Composite the lightmap over the World container using **`multiply` blend mode**.
3. **Pass 3 (Emissive Overlay):** Render glowing cosmetic weapon blades, enchanted eyes, spell projectiles, and rare loot beams using **`add` blend mode** *above* the darkness mask so they shine vividly in dark caves.
4. **Designer Control:** Lucas places `LightSource` entities directly in **LDtk** (`color`, `radiusTiles`, `intensity`, `flickerSpeed`) and sets per-zone `ambientColor` — zero code needed.

### Paperdoll Cosmetics & Nano Banana Pipeline (`tools/asset-forge`)
* **Never ship raw AI outputs directly** (avoids "mixels", anti-aliased halos, muddy colors, and frame drift).
* **Hybrid Socket-Anchored Paperdoll System:**
  * Author **one Master Base Character Spritesheet** (`32×32`, 4 directions × Idle/Walk/Attack/Mine/Chop/Fish; `Left` mirrored from `Right`) with per-frame pixel socket anchors (`head`, `torso`, `cape`, `mainHand`, `offHand`).
  * New cosmetic helmets, weapons, tools, and cloaks only need **3 directional static sprites** generated via Nano Banana (conditioned on style anchor sheets) — attached dynamically to per-frame socket coordinates for zero-drift animation!
  * Author dyeable cosmetics with indexed mask colors tinted via a lightweight **PixiJS GPU palette-swap shader** (1 armor set → 20+ unlockable dye palettes).
* **`tools/asset-forge` Automated Steps:** Prompt + Style Anchor → Nano Banana → Chroma/Alpha BG Removal → Super-Pixel Grid Snap & Nearest-Neighbor Downscale → Oklab Quantization to locked 48–64 color Master Palette → Orphan Speckle Removal + Crisp 1px Outline → Foot-Baseline Alignment → Atlas Packing (`PNG`/`WebP` + JSON) → Local Previewer Approval.

---

## 5. Multi-Region Hetzner + Supabase + Upstash Infrastructure Architecture

```mermaid
flowchart TB
    Clients["Clients (iOS Capacitor / Android Capacitor / Web)"]
    R2["Cloudflare R2 + CDN (Maps, Atlases, OTA Bundles)"]
    Control["Control API on Hetzner EU (Auth, Grand Exchange, Directory, IAP Webhooks)"]
    Supa[("Supabase PostgreSQL + Auth + Supavisor Pooler")]
    Redis[("Upstash Redis (TLS TCP Pub/Sub + Official MCP)")]

    subgraph Mesh["Hetzner Cloud Fleet Connected via Tailscale WireGuard Mesh"]
        EU["EU Worlds: fsn1 / nbg1 (eu-1, eu-2)"]
        US["US Worlds: ash Virginia (na-1, na-2)"]
        AS["Asia Worlds: sin Singapore (as-1)"]
    end

    Clients -->|Assets & OTA| R2
    Clients -->|HTTPS / Grand Exchange / Shop| Control
    Clients <-->|WSS 10Hz via Caddy TLS| EU
    Clients <-->|WSS 10Hz via Caddy TLS| US
    Clients <-->|WSS 10Hz via Caddy TLS| AS

    Control --> Supa
    Control <--> Redis
    EU <--> Redis
    US <--> Redis
    AS <--> Redis
    EU -->|Checkpoints & Atomic Trades| Supa
    US -->|Checkpoints & Atomic Trades| Supa
    AS -->|Checkpoints & Atomic Trades| Supa
```

### Why Hetzner + Tailscale Works Effortlessly Across Continents
* Hetzner Private Networks do not span continents (`eu-central` vs `us-east` vs `ap-southeast`). Installing **Tailscale** via `cloud-init` links every regional Hetzner VM into one zero-config encrypted WireGuard mesh (`world-eu-1`, `world-na-1`, `world-as-1`, `control-api`).
* Public firewalls expose **only HTTPS/WSS (`443`)** via **Caddy** (automatic Let's Encrypt TLS). All SSH, metrics, and internal control API calls traverse Tailscale only.

### Three-Tier Update Strategy
1. **Tier 1 — Content / Maps / Cosmetics / Balance (0s Downtime, No App Store Review):**
   Push to `content/` → GitHub Actions runs `content-compiler` → uploads versioned bundle + `manifest.json` to Cloudflare R2 → Control API publishes `CONTENT_RELOAD` via Upstash Redis → all Hetzner Worlds hot-reload cleanly; clients fetch small deltas on next connect.
2. **Tier 2 — World Server Code Deploys (~15s Graceful Restart, Single Command):**
   Push to `main` → GitHub Actions builds Docker image → pushes to GHCR → deploy script loops over Tailscale fleet: triggers `POST /internal/drain` (60s in-game warning → blocks new logins → flushes all online characters atomically to Supabase) → pulls image & swaps container → verifies `/health` → players auto-reconnect to their saved tile.
3. **Tier 3 — Native Store Binaries (Rare — only for native Capacitor SDK updates):**
   Automated via GitHub Actions + Fastlane to TestFlight & Play Internal Testing.

### Core Supabase PostgreSQL Schema & Economy Safety
* **Core Tables:** `accounts`, `characters` (includes `active_world_id` & monotonic `lease_version` fencing token), `character_skills`, `character_items` (`inv`/`bank`/`equip`), `character_pets`, `cosmetic_entitlements`, `character_wardrobe`, `iap_transactions` (`provider_tx_id UNIQUE`), `economy_audit_log`.
* **Global Grand Exchange Tables:**
  * `market_orders` (`id`, `character_id`, `side`, `item_id`, `price_each`, `qty_total`, `qty_filled`, `escrow_gold`, `status`, `created_at`)
  * `market_inbox` (`id`, `character_id`, `item_id`, `qty`, `gold_amount`, `source_order_id`, `claimed_at`)
  * `market_price_history` (`item_id`, `bucket_hour`, `avg_price`, `volume`)
* **Fencing-Lease World-Hopping Protocol:** Switching `eu-1` → `na-1` pauses player input on `eu-1` → saves snapshot `WHERE lease_version = N` and clears `active_world_id` → returns a signed 30s handoff token → `na-1` atomically claims `lease_version = N + 1` and loads fresh state. Makes double-login item duplication mathematically impossible.
* **Tiered Persistence:** Routine XP/tile checkpoints flush asynchronously every 30–60s; trades, rare boss drops, Grand Exchange escrow locks, bank moves, and IAP credits commit **immediately inside ACID transactions**.

---

## 6. Strict Engineering Invariants (Guardrails for AI Coding Sessions)

Every agent working in this repository **must** follow these rules:
1. **Server-Authoritative Always:** Never trust client damage, loot, inventory, currency, movement collision, or IAP receipts. All validation executes server-side.
2. **Never Put 10 Hz Game Ticks in Redis or Postgres:** Movement, AI, combat, and spatial AoI run **100% in-memory** on regional World Servers. Upstash Redis is strictly for low-frequency cross-world pub/sub (chat, guilds, reload signals, IAP pings, heartbeats).
3. **Atomic Economy & Idempotent IAPs:** Every item transfer, trade, Grand Exchange fill, and RevenueCat webhook credit executes in a single PostgreSQL transaction with row locks (`SELECT ... FOR UPDATE`) and unique idempotency keys.
4. **Strict Separation of Engine vs. Content:** Never hardcode zone coordinates, mob stats, drop rates, shop items, or torch positions in engine code. Everything loads from `content/` schemas validated by `@game/content-schema`.
5. **Mobile WebView Discipline (`WKWebView` / Android WebView):** Cap PixiJS `resolution` at `Math.min(devicePixelRatio, 2)`, use `antialias: false` + `scaleMode: 'nearest'`, pack sprites into Texture Atlases, explicitly `.destroy()` unloaded scenes, and object-pool floating damage text/particles.
6. **MCP-First Operations:** Use **Supabase MCP** for DB schema/migration inspection & SQL verification and **Upstash MCP** (`https://mcp.upstash.com/mcp`) for inspecting cross-world pub/sub & Redis state.

---

## 7. Phased Roadmap & Phase 0 Kickoff Instructions

### Roadmap
* **Phase 0 (Week 1) — Local Runnable Monorepo Prototype:** Scaffolding, shared protocol, LDtk map loader, PixiJS v8 Landscape-first `16×16` overworld + **dark cave with smooth flickering torches & emissive glow**, `32×32` paperdoll sprite + live cosmetic/dye swap, **authentic CoA mobile HUD** (lockable floating/fixed virtual joystick, stacked Interact + Attack thumb buttons, bottom HP/Level/8-slot potion bar, chat overlay), `10 Hz` Bun/Node WebSocket multiplayer server (direct joystick/WASD movement, hold-to-attack melee AoE, server-side monster A* chase pathfinding, walk-up + Interact auto-mining, floating damage numbers), and starter `tools/asset-forge` CLI.
* **Phase 1 (Weeks 2–4) — Phone-Playable Vertical Slice:** Capacitor iOS/Android shells, Supabase Auth + Postgres persistence (characters, skills, inventory, bank), HUD layout editor, 1 town + 1 combat dungeon + 2 gathering skills, deployable to both founders' phones via TestFlight / Play Internal.
* **Phase 2 (Weeks 5–8) — Multi-Region Hetzner + Global Economy:** Terraform Hetzner 3-region fleet (`fsn1`, `ash`, `sin`) + Tailscale + GHCR graceful-drain deploys, Upstash Redis cross-world chat/events, fencing-lease world-hopping, ACID player trading + **Global Grand Exchange**, Pets, first Boss Arena.
* **Phase 3 (Weeks 9–12) — Cosmetics Store & Live-Ops:** RevenueCat IAP integration + webhooks, Cosmetic Wardrobe + Try-On UI, GPU dye system, Cloudflare R2 `content-compiler` + zero-downtime `CONTENT_RELOAD`, closed alpha (50–100 testers).
* **Phase 4 (Month 4+) — Soft Launch & Weekly Content Cadence:** Lucas drives map expansions, balance updates, and cosmetic drops via LDtk + `studio-web`; optional Web Shop launch.

### First Prompt for the New Workspace Conversation
When opening `/Users/pontus/github/varendal` as your active workspace, start with:
> *"Read `PROJECT_CONTEXT.md` and inspect the screenshots in `docs/reference/`. Let's begin **Phase 0** for **Varendal**: scaffold the `pnpm` + `Turborepo` monorepo and build a runnable local prototype with (1) a PixiJS v8 Landscape-first client featuring a `16×16` 3/4 top-down overworld transitioning into a dark cave with smooth flickering LDtk-driven torches and emissive weapon glow, (2) a `32×32` modular paperdoll player with live cosmetic + GPU dye switching, (3) authentic CoA-style mobile controls & HUD matching `docs/reference/` — lockable dynamic/fixed virtual joystick (`WASD` on desktop), stacked Attack (hold-to-swing AoE) and context-sensitive Interact (auto-hides when out of range; gather/loot) buttons, bottom HP/Level + 8-slot consumable bar, and chat overlay, (4) a `10 Hz` authoritative TypeScript WebSocket world server supporting multiplayer directional movement, melee AoE combat with server-side A* monster chasing, and Interact-triggered ore mining across multiple tabs, and (5) the starter `tools/asset-forge` script for converting Nano Banana images into crisp palette-locked pixel sprites."*
