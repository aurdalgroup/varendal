# Varendal — Long-Term Game Design & Feature Expansion Plan

> **Core Philosophy (Lucas & Founding Vision):**
> *"If you copy the working core fundamentals from Curse of Aros, you have a rock-solid foundation. Layering these high-leverage retention, economic stability, and cosmetic monetization systems on top of a proven loop is pure gold."*

This document captures Varendal's **8 flagship differentiators** designed by Lucas to elevate retention, stabilize the player-driven economy (via durable gold/item sinks), and expand ethical non-P2W monetization beyond the Curse of Aros foundation.

---

## 1. Sailing — 3-Tier Ocean Depth Content Gating

In *Curse of Aros*, Sailing sat as a permanent `"COMING SOON"` icon in the Skills grid. In **Varendal**, Sailing is a first-class exploration, skilling, and **natural world progression / content-gating system** built around a **3-tier sea depth hierarchy**:

| Tier | Ocean Depth Zone | Unlock / Gating Requirement | Content & Rewards |
| :--- | :--- | :--- | :--- |
| **Tier 1** | **Shallow Coastal Waters** | Starter skiff / early Sailing quest + low Sailing level | Starter archipelago islands, coastal fishing shoals, shipwreck salvaging, beginner sea critters. |
| **Tier 2** | **Open Sea / Reefs** | Upgraded hull & sails (crafted via Woodcutting + Smithing + Sailing level) | Mid-game resource islands (rare ores/herbs), sea-serpent mini-bosses, hidden smugglers' coves, reef dungeons. |
| **Tier 3** | **Abyssal Deep / Maelstrom** | Reinforced endgame vessel + high Sailing / quest unlock | Endgame archipelago raids, leviathan World Bosses, mythic crafting materials, ultra-rare cosmetic drops. |

- **Retention & Progression:** Gives players clear long-term goals tying together Woodcutting, Smithing, Crafting, Quests, and Combat.
- **Ethical Monetization:** Ship skins, custom sails, figureheads, lantern colors, and glowing water wake trails (purely cosmetic, GPU-dyeable!).
- **Engine Hooks:** Seamlessly authored as LDtk water depth IntGrid tiers (`ShallowSea`, `OpenSea`, `AbyssalSea`) with vessel paperdoll mounts and server-side depth-tier collision gating.

---

## 2. Companions — 4 Distinct Archetypes (Auto-Pickup / Combat / Support / Vanity)

Evolves classic CoA pets into a structured **Companion System** with four clear roles, leveling, and collection mastery:

1. **Auto-Pickup Companions:** Automatically vacuum nearby eligible ground loot drops (with non-P2W earnable progression + optional QoL Membership synergy).
2. **Combat Companions:** Deal supplemental elemental or physical damage alongside the player during mob packs and bosses.
3. **Support Companions:** Provide utility auras or periodic effects (gentle HP/Mana regen ticks, gathering speed bonus, defence wards, cave light/lantern aura).
4. **Vanity Companions:** Pure prestige, rare boss drops, achievement unlocks, and seasonal collectibles tracked in the Collection Dex.

- **Retention & Monetization:** Massive collectibility loop (Collection Dex milestones) + high-margin ethical cosmetics (companion skins, particle trails, hats, dye variants).

---

## 3. Spells — Tibia-Inspired Crisp Visual Spell Effects

Combat magic draws visual inspiration from **Tibia's** iconic, unmistakably readable tile-grid spell effects rather than muddy soft-blur particles:

- **Signature Visual Style:** Crisp, multi-frame pixel-art elemental bursts snapped cleanly to tile footprints and directional cones/waves — fire waves (`exevo flam hur` feel), crackling energy beams, erupting ice spikes, poison/venom clouds, and golden healing rings.
- **Pass 3 Emissive Integration:** Spell sprites render in our PixiJS v8 **Pass 3 Emissive Overlay** (`add` blend mode *above* the cave darkness lightmap), so casting a fire wave or lightning beam inside a pitch-black dungeon lights up the cavern floor dramatically and reads instantaneously on mobile screens!
- **Monetization Potential:** Purely visual spell-style overrides (e.g., *Glacial*, *Voidfire*, *Celestial* spell VFX themes) with zero extra stats.

---

## 4. Guild System

Social glue that dramatically boosts 30-day and 90-day MMORPG retention:

- Guild creation, custom guild tags, ranks & permissions (Leader, Officer, Member).
- Cross-world **Guild Chat** powered by Upstash Redis Pub/Sub so guildmates stay connected across NA/EU/AS worlds.
- Shared **Guild Bank / Vault** (with atomic PostgreSQL audit logs & rank withdrawal limits) and **Guild Objectives / Seasonal Leaderboards**.
- **Cosmetics:** Dyeable Guild Capes, Emblems, and Banners.

---

## 5. Friend System

Frictionless social play across multi-region worlds:

- Friend requests, friend list with live online status, current zone, and current World (`EU-1`, `NA-1`, `AS-1`).
- One-tap **World Hop to Friend** (powered by our atomic fencing-lease world-hopping protocol).
- Direct **Whispers** (routed cross-world via Upstash Redis) + **Blocked/Ignore list** (wired straight into the Chat modal's Whispers/Blocked tab).

---

## 6. Stock-Market Order-Book Trading System (Global Grand Exchange)

Replaces chat-spam trading (`"buy 10k mess 5m @well"`) with a **real-time financial order book** modeled after modern stock exchanges:

- **Bid / Ask Limit Orders:** Players place Buy Orders (gold locked atomically in escrow) or Sell Orders (items locked atomically in escrow) at any unit price.
- **Price-Time Priority Matching:** Instant execution against crossing orders, automatic partial fills, price improvement to the resting order, and an asynchronous **Market Inbox** to claim filled gold/items from any world.
- **Market Depth & Price Charts:** Live bid/ask ladder, recent trade tape, and hourly OHLC/volume history (`market_price_history`) so traders and crafters have transparent price discovery.
- **Economic Stability:** A small percentage settlement tax (e.g. 2–4% gold fee on completed sales) acts as a continuous, scaling **anti-inflation gold sink** across the entire global economy.
- **Direct Player-to-Player Trade:** Optional locked-window direct trade in town (double-confirm, single PostgreSQL ACID transaction) for guildmates/friends.

---

## 7. Quest System (`Prerequisites → Criteria → Rewards + Unlocks`)

Moves beyond mindless grinding by giving players clear short-, medium-, and long-term narrative & mechanical goals:

- **Declarative Content Schema (`content/quests/`):** Designer-authored via Zod-validated JSON/YAML with zero engine code changes.
- **4-Stage Structure:**
  1. **Prerequisites:** Required skill levels, combat level, completed prior quests, or discovered regions.
  2. **Criteria:** Multi-step objectives (slay `N` monsters, mine/gather `N` items, craft/reforge an item, talk to NPCs, reach a cave/island coordinate).
  3. **Rewards:** XP bursts, gold, gear, consumables, titles, or vanity companions.
  4. **Permanent Unlocks:** Access to Sailing depth tiers (Tier 1/2/3), sealed cave dungeons, the Reforging Forge NPC, new spell scrolls, or region waypoints.

---

## 8. Terraria-Style Equipment RNG Modifiers + Reforging

One of the highest-impact systems for **both loot excitement AND long-term economic stability**:

- **Equipment Drop / Craft Modifiers:** Weapons, armor, and tools drop or craft with weighted RNG prefixes/modifiers (e.g., *Dull*, *Shoddy*, *Balanced*, *Sharp*, *Hasty*, *Fierce*, *Arcane*, *Ruthless*, *Mythic* / *Legendary*) affecting subtle stat rolls (damage %, swing speed %, crit %, defence %, mining power %).
- **The Reforging Forge (Master Economic Sink):**
  - Players visit a Blacksmith / Reforging NPC and pay **Gold (+ optional rare ores/essences)** to re-roll an item's modifier.
  - Reforge cost scales with item tier & current rarity, creating an **evergreen gold and material sink** that prevents endgame currency hyperinflation and gives every tier of gathered resources lasting market value on the Order-Book Exchange!
- **Schema Hook:** Stored cleanly as an optional `modifier_id` + `modifier_roll` JSON column on `character_items` (unique/non-stackable equipment rows) while keeping stackable ores/potions ultra-lightweight.
- **Strict Non-P2W Guardrail:** Reforging uses **in-game Gold & materials only** — never premium Shards.

---

## Phased Integration Into the Varendal Roadmap

| Phase | Core Milestones | Lucas Pillars Introduced |
| :--- | :--- | :--- |
| **Phase 0** *(Done)* | Local monorepo, PixiJS v8 3-pass cave renderer, CoA HUD & controls, 10 Hz WS server, LDtk map, CoA mob AI behaviors, `asset-forge` CLI. | Foundation matching CoA core feel. |
| **Phase 1** | Phone-playable vertical slice (Capacitor iOS/Android), Supabase Auth + Postgres persistence, 1 town + 1 dungeon + 2 gathering skills. | **Quest System v1** (starter quests + dungeon unlock), **Tibia-style Spells v1** (Pass 3 emissive spells), **Equipment RNG Modifiers + Reforging v1**. |
| **Phase 2** | Multi-region Hetzner + Tailscale fleet, Upstash Redis cross-world bus, fencing-lease world-hopping. | **Order-Book Grand Exchange**, **Friend System** (cross-world presence + Join Friend), **Guild System** (ranks + cross-world Guild Chat), **Companions v1** (4 roles). |
| **Phase 3** | RevenueCat IAP, Cosmetic Wardrobe & GPU Dye Studio, Cloudflare R2 OTA `CONTENT_RELOAD`, closed alpha. | **Companion Cosmetics & Spell VFX Themes**, **Guild Capes**, refined Reforging + Exchange analytics. |
| **Phase 4** | Soft launch & weekly designer-led content cadence (`LDtk` + `studio-web`). | **Sailing (3-Tier Ocean Depth System)** expansion with island zones, sea monsters, and cosmetic ships! |
