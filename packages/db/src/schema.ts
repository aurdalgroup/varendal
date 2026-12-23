import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  doublePrecision,
  timestamp,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// =============================================================================
// 1. Game Configuration Tables (Managed via Varendal Admin Panel)
// =============================================================================

export const gameSettings = pgTable("game_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gameXpLevels = pgTable("game_xp_levels", {
  level: integer("level").primaryKey(),
  totalXp: bigint("total_xp", { mode: "number" }).notNull(),
  xpToNext: bigint("xp_to_next", { mode: "number" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gameMonsters = pgTable("game_monsters", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  level: integer("level").notNull().default(1),
  maxHp: integer("max_hp").notNull().default(100),
  damage: integer("damage").notNull().default(0),
  speedTilesPerSec: doublePrecision("speed_tiles_per_sec").notNull().default(2.5),
  aggroBehavior: text("aggro_behavior").notNull().default("neutral"),
  aggroRangeTiles: doublePrecision("aggro_range_tiles").notNull().default(0),
  leashRangeTiles: doublePrecision("leash_range_tiles").notNull().default(10),
  wanderRadiusTiles: doublePrecision("wander_radius_tiles").notNull().default(2.5),
  wanderSpeedMult: doublePrecision("wander_speed_mult").notNull().default(0.45),
  wanderPauseMinMs: integer("wander_pause_min_ms").notNull().default(1600),
  wanderPauseMaxMs: integer("wander_pause_max_ms").notNull().default(3800),
  walkStyle: text("walk_style").notNull().default("step"),
  fleeHpPercent: doublePrecision("flee_hp_percent").notNull().default(0),
  fleeSpeedMult: doublePrecision("flee_speed_mult").notNull().default(1.1),
  attackRangeTiles: doublePrecision("attack_range_tiles").notNull().default(1.2),
  attackCooldownMs: integer("attack_cooldown_ms").notNull().default(1300),
  respawnSec: integer("respawn_sec").notNull().default(10),
  xpReward: integer("xp_reward").notNull().default(10),
  goldMin: integer("gold_min").notNull().default(0),
  goldMax: integer("gold_max").notNull().default(0),
  spriteKey: text("sprite_key").notNull(),
  spriteSize: integer("sprite_size").notNull().default(16),
  spriteUrl: text("sprite_url"),
  spriteMeta: jsonb("sprite_meta"),
  isDummy: boolean("is_dummy").notNull().default(false),
  emissiveHex: text("emissive_hex"),
  dropTable: jsonb("drop_table").notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gameItems = pgTable("game_items", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  topCategory: text("top_category").notNull().default("materials"),
  category: text("category").notNull().default("loot"),
  iconKey: text("icon_key").notNull(),
  spriteUrl: text("sprite_url"),
  spriteMeta: jsonb("sprite_meta"),
  stackable: boolean("stackable").notNull().default(true),
  maxStack: integer("max_stack").notNull().default(9999),
  equipSlot: text("equip_slot"),
  requiredLevel: integer("required_level").notNull().default(1),
  healAmount: integer("heal_amount"),
  buffType: text("buff_type"),
  buffDurationSec: integer("buff_duration_sec"),
  attackPower: integer("attack_power"),
  defensePower: integer("defense_power"),
  attackRangeTiles: doublePrecision("attack_range_tiles"),
  attackCooldownMs: integer("attack_cooldown_ms"),
  miningPower: integer("mining_power"),
  goldValue: integer("gold_value").notNull().default(1),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gameWorldAssets = pgTable("game_world_assets", {
  slug: text("slug").primaryKey(),
  archetypeId: text("archetype_id").notNull(),
  name: text("name").notNull(),
  prompt: text("prompt").notNull().default(""),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  frameWidth: integer("frame_width").notNull(),
  frameHeight: integer("frame_height").notNull(),
  sheetCols: integer("sheet_cols").notNull().default(1),
  sheetRows: integer("sheet_rows").notNull().default(1),
  directions: jsonb("directions"),
  spriteUrl: text("sprite_url"),
  manifest: jsonb("manifest").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const gameWorlds = pgTable("game_worlds", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  region: text("region").notNull().default("EU"),
  httpUrl: text("http_url").notNull(),
  wsUrl: text("ws_url").notNull(),
  playersOnline: integer("players_online").notNull().default(0),
  maxPlayers: integer("max_players").notNull().default(500),
  status: text("status").notNull().default("online"),
  contentVersion: bigint("content_version", { mode: "number" }).notNull().default(1),
  appVersion: text("app_version").notNull().default("0.1.0"),
  sortOrder: integer("sort_order").notNull().default(1),
  lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// =============================================================================
// 2. Phase 1 Authoritative Player, Character & Economy Tables
// =============================================================================

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  authUserId: uuid("auth_user_id").unique(),
  authProvider: text("auth_provider").notNull().default("guest"),
  email: text("email"),
  shardsBalance: integer("shards_balance").notNull().default(0),
  isAdmin: boolean("is_admin").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const characters = pgTable("characters", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  name: text("name").notNull().unique(),
  activeWorldId: text("active_world_id"),
  /** Monotonic fencing token preventing double-login item duping during world hops */
  leaseVersion: bigint("lease_version", { mode: "number" }).notNull().default(0),
  floor: integer("floor").notNull().default(0),
  tileX: doublePrecision("tile_x").notNull().default(17.5),
  tileY: doublePrecision("tile_y").notNull().default(13.5),
  hp: integer("hp").notNull().default(420),
  maxHp: integer("max_hp").notNull().default(420),
  gold: bigint("gold", { mode: "number" }).notNull().default(120),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const characterSkills = pgTable(
  "character_skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    characterId: uuid("character_id")
      .notNull()
      .references(() => characters.id, { onDelete: "cascade" }),
    skillId: text("skill_id").notNull(),
    xp: bigint("xp", { mode: "number" }).notNull().default(0),
  },
  (table) => [uniqueIndex("char_skill_uniq").on(table.characterId, table.skillId)]
);

export const characterItems = pgTable("character_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  characterId: uuid("character_id")
    .notNull()
    .references(() => characters.id, { onDelete: "cascade" }),
  container: text("container").notNull(), // 'inv' | 'bank' | 'equip' | 'hotbar'
  slotIndex: integer("slot_index").notNull(),
  itemId: text("item_id").notNull(),
  qty: integer("qty").notNull().default(1),
  modifiers: jsonb("modifiers"),
});

export const characterWardrobe = pgTable("character_wardrobe", {
  characterId: uuid("character_id")
    .primaryKey()
    .references(() => characters.id, { onDelete: "cascade" }),
  loadout: jsonb("loadout").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const iapTransactions = pgTable("iap_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountId: uuid("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  providerTxId: text("provider_tx_id").notNull().unique(),
  productId: text("product_id").notNull(),
  shardsGranted: integer("shards_granted").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const marketOrders = pgTable("market_orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  characterId: uuid("character_id")
    .notNull()
    .references(() => characters.id, { onDelete: "cascade" }),
  side: text("side").notNull(), // 'buy' | 'sell'
  itemId: text("item_id").notNull(),
  priceEach: bigint("price_each", { mode: "number" }).notNull(),
  qtyTotal: integer("qty_total").notNull(),
  qtyFilled: integer("qty_filled").notNull().default(0),
  escrowGold: bigint("escrow_gold", { mode: "number" }).notNull().default(0),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
