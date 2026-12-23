import { z } from "zod";

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const ItemTopCategorySchema = z.enum([
  "starting",
  "consumables",
  "equipment",
  "event_seasonal",
  "materials",
]);

export const ItemCategorySchema = z.enum([
  "consumable",
  "ore",
  "weapon",
  "armor",
  "tool",
  "loot",
  "scroll",
  "event",
]);

export const ItemDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Authentic CoA top-level item category */
  topCategory: ItemTopCategorySchema.default("materials"),
  category: ItemCategorySchema,
  iconKey: z.string().min(1),
  spriteUrl: z.string().optional(),
  stackable: z.boolean().default(true),
  maxStack: z.number().int().positive().default(9999),
  equipSlot: z.string().optional(),
  requiredLevel: z.number().int().positive().default(1),
  healAmount: z.number().int().positive().optional(),
  buffType: z.enum(["speed", "strength", "defense"]).optional(),
  buffDurationSec: z.number().positive().optional(),
  attackPower: z.number().int().nonnegative().optional(),
  defensePower: z.number().int().nonnegative().optional(),
  attackRangeTiles: z.number().positive().optional(),
  attackCooldownMs: z.number().int().positive().optional(),
  miningPower: z.number().int().positive().optional(),
  goldValue: z.number().int().nonnegative().default(1),
  description: z.string().default(""),
});

export const XpLevelEntrySchema = z.object({
  level: z.number().int().min(1).max(200),
  totalXp: z.number().int().nonnegative(),
  xpToNext: z.number().int().nonnegative(),
});

export const XpTableFileSchema = z.object({
  version: z.number().int().positive(),
  maxCombatLevel: z.number().int().min(1).max(200).default(120),
  maxSkillLevel: z.number().int().min(1).max(200).default(120),
  maxPetLevel: z.number().int().min(1).max(200).default(110),
  petXpRatio: z.number().positive().max(1).default(0.2),
  levels: z.array(XpLevelEntrySchema).min(1),
});

export const ItemsFileSchema = z.object({
  version: z.number().int().positive(),
  items: z.array(ItemDefSchema),
});

export const DyePaletteSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  swatchHex: HexColorSchema,
  /** 4-tone indexed ramp: [shadow, mid, highlight, accent] */
  ramp: z.tuple([HexColorSchema, HexColorSchema, HexColorSchema, HexColorSchema]),
});

export const CosmeticSlotSchema = z.enum([
  "helm",
  "chest",
  "cape",
  "weapon",
  "shield",
]);

export const CosmeticDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slot: CosmeticSlotSchema,
  styleKey: z.string().min(1),
  dyeable: z.boolean().default(true),
  emissiveHex: HexColorSchema.optional(),
  glowIntensity: z.number().min(0).max(2).optional(),
  attackPowerBonus: z.number().int().nonnegative().optional(),
  description: z.string(),
});

export const CosmeticsFileSchema = z.object({
  version: z.number().int().positive(),
  dyes: z.array(DyePaletteSchema).min(1),
  cosmetics: z.array(CosmeticDefSchema).min(1),
});

export const DropEntrySchema = z.object({
  itemId: z.string().min(1),
  chance: z.number().min(0).max(1),
  minQty: z.number().int().positive().default(1),
  maxQty: z.number().int().positive().default(1),
});

export const MonsterAggroBehaviorSchema = z.enum([
  "neutral",
  "aggressive",
  "timid",
  "dummy",
]);

export const MonsterWalkStyleSchema = z.enum([
  "tip_tap",
  "hop",
  "step",
  "hover",
  "heavy",
  "none",
]);

export const MonsterDeathSplatSchema = z.enum([
  "blood",
  "slime",
  "ichor",
  "rubble",
  "none",
]);

export const MonsterDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  level: z.number().int().positive(),
  maxHp: z.number().int().positive(),
  damage: z.number().int().nonnegative(),
  /** Authentic CoA Combat Stats (Attack, Defence, HP, Strength) */
  attackStat: z.number().int().nonnegative().default(1),
  defenceStat: z.number().int().nonnegative().default(1),
  hpStat: z.number().int().positive().default(1),
  strengthStat: z.number().int().nonnegative().default(1),
  multicombat: z.boolean().default(false),
  magicOnly: z.boolean().default(false),
  speedTilesPerSec: z.number().nonnegative(),
  /**
   * CoA-authentic monster aggro profiles:
   * - neutral: idles/wanders near spawn; only aggros & chases once attacked
   * - aggressive: proactively chases players entering aggroRangeTiles
   * - timid: idles/wanders near spawn; immediately flees when attacked
   * - dummy: stationary training dummy
   */
  aggroBehavior: MonsterAggroBehaviorSchema.default("neutral"),
  aggroRangeTiles: z.number().nonnegative(),
  leashRangeTiles: z.number().positive(),
  wanderRadiusTiles: z.number().nonnegative().default(2.5),
  wanderSpeedMult: z.number().positive().default(0.45),
  /** Min/max idle pause between stroll bursts in ms (shorter = snappier dart-and-pause critters) */
  wanderPauseMs: z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]).default([1600, 3800]),
  /** Locomotion feel rendered at 60 FPS while sprites remain cleanly foot-baseline aligned */
  walkStyle: MonsterWalkStyleSchema.default("step"),
  /** Pixelated ground splatter left on death (fades out after ~5s; varies by creature type) */
  deathSplat: MonsterDeathSplatSchema.default("blood"),
  /** If > 0 (0..1), mob flees away from attacker once HP drops to or below this fraction */
  fleeHpPercent: z.number().min(0).max(1).default(0),
  fleeSpeedMult: z.number().positive().default(1.1),
  attackRangeTiles: z.number().positive(),
  attackCooldownMs: z.number().int().positive(),
  respawnSec: z.number().positive(),
  xpReward: z.number().int().nonnegative(),
  goldMin: z.number().int().nonnegative().default(0),
  goldMax: z.number().int().nonnegative().default(0),
  spriteKey: z.string().min(1),
  spriteSize: z.union([z.literal(16), z.literal(20), z.literal(24), z.literal(32), z.literal(48), z.literal(64)]).default(32),
  spriteUrl: z.string().optional(),
  isDummy: z.boolean().default(false),
  emissiveHex: HexColorSchema.optional(),
  dropTable: z.array(DropEntrySchema).default([]),
});

export const MonstersFileSchema = z.object({
  version: z.number().int().positive(),
  monsters: z.array(MonsterDefSchema).min(1),
});

export const ResourceNodeDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  skill: z.enum(["mining", "woodcutting"]),
  yieldItemId: z.string().min(1),
  xpReward: z.number().int().positive(),
  harvestTicks: z.number().int().positive(),
  maxCharges: z.number().int().positive(),
  respawnSec: z.number().positive(),
  spriteKey: z.string().min(1),
  emissiveHex: HexColorSchema.optional(),
});

export const ResourceNodesFileSchema = z.object({
  version: z.number().int().positive(),
  nodes: z.array(ResourceNodeDefSchema).min(1),
});

export const WorldAssetKindSchema = z.enum(["ground_tile", "structure", "decor"]);

export const TerrainEdgeStyleSchema = z.enum([
  "none",
  "turf",
  "soil",
  "curb",
  "drift",
  "shore",
  "rock",
]);

export const PropShadowStyleSchema = z.enum([
  "auto",
  "canopy",
  "palm",
  "flush",
  "compact",
  "building",
  "flat",
  "subtle",
  "none",
]);

export const WorldAssetDefSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: WorldAssetKindSchema,
  /** Canonical LDtk Terrain IntGrid ID (1..N) when kind === "ground_tile" */
  ldtkIntGridId: z.number().int().positive().optional(),
  /** Canonical LDtk Prop entity `kind` or ResourceNode `spriteKey` when kind !== "ground_tile" */
  ldtkPropKind: z.string().optional(),
  biome: z.string().default("overworld"),
  walkable: z.boolean().default(true),
  swatchHex: HexColorSchema.default("#56833c"),
  width: z.number().int().positive().default(16),
  height: z.number().int().positive().default(16),
  /** OpenTibia-style Z-overlap priority (higher overlaps lower ground tiles automatically) */
  blendPriority: z.number().int().min(0).max(100).default(20),
  /** Pixel-art auto-border edge profile used by client renderer & LDtk Auto-Layer exporter */
  edgeStyle: TerrainEdgeStyleSchema.default("turf"),
  /** Automatic top-down ground shadow projection profile for trees, props & buildings */
  shadowStyle: PropShadowStyleSchema.default("auto"),
  /** Curated Terrain Kit lock flag to prevent accidental edits to foundational world tiles */
  locked: z.boolean().default(false),
  /** Optional 16px tile row split for walk-behind roofs/canopies on multi-tile buildings */
  overheadSplitRow: z.number().int().nonnegative().optional(),
  prompt: z.string().default(""),
  spriteUrl: z.string().optional(),
});

export const WorldAssetsFileSchema = z.object({
  version: z.number().int().positive(),
  assets: z.array(WorldAssetDefSchema),
});

export type ItemTopCategory = z.infer<typeof ItemTopCategorySchema>;
export type ItemDef = z.infer<typeof ItemDefSchema>;
export type ItemsFile = z.infer<typeof ItemsFileSchema>;
export type XpLevelEntry = z.infer<typeof XpLevelEntrySchema>;
export type XpTableFile = z.infer<typeof XpTableFileSchema>;
export type DyePalette = z.infer<typeof DyePaletteSchema>;
export type CosmeticSlot = z.infer<typeof CosmeticSlotSchema>;
export type CosmeticDef = z.infer<typeof CosmeticDefSchema>;
export type CosmeticsFile = z.infer<typeof CosmeticsFileSchema>;
export type DropEntry = z.infer<typeof DropEntrySchema>;
export type MonsterAggroBehavior = z.infer<typeof MonsterAggroBehaviorSchema>;
export type MonsterWalkStyle = z.infer<typeof MonsterWalkStyleSchema>;
export type MonsterDeathSplat = z.infer<typeof MonsterDeathSplatSchema>;
export type MonsterDef = z.infer<typeof MonsterDefSchema>;
export type MonstersFile = z.infer<typeof MonstersFileSchema>;
export type ResourceNodeDef = z.infer<typeof ResourceNodeDefSchema>;
export type ResourceNodesFile = z.infer<typeof ResourceNodesFileSchema>;
export type WorldAssetKind = z.infer<typeof WorldAssetKindSchema>;
export type TerrainEdgeStyle = z.infer<typeof TerrainEdgeStyleSchema>;
export type PropShadowStyle = z.infer<typeof PropShadowStyleSchema>;
export type WorldAssetDef = z.infer<typeof WorldAssetDefSchema>;
export type WorldAssetsFile = z.infer<typeof WorldAssetsFileSchema>;
