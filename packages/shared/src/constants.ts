export const TILE_SIZE = 16;
export const PAPERDOLL_SIZE = 32;
export const TICK_RATE_HZ = 10;
export const TICK_MS = 1000 / TICK_RATE_HZ;

export const PLAYER_BASE_SPEED = 4.6; // tiles per second
export const PLAYER_SPEED_BUFF_MULT = 1.35;
export const PLAYER_COLLISION_RADIUS = 0.34; // tiles
export const MELEE_RANGE_TILES = 2.05;
export const MELEE_COOLDOWN_MS = 500;
export const INTERACT_RANGE_TILES = 2.1;
export const LOOT_PRIVATE_LOCK_MS = 30_000;
export const LOOT_DESPAWN_MS = 120_000;

export const Direction = {
  Down: 0,
  Up: 1,
  Left: 2,
  Right: 3,
} as const;
export type Direction = (typeof Direction)[keyof typeof Direction];

export const PlayerAction = {
  Idle: 0,
  Walk: 1,
  Attack: 2,
  Mine: 3,
} as const;
export type PlayerAction = (typeof PlayerAction)[keyof typeof PlayerAction];

export const MonsterState = {
  Idle: 0,
  Chase: 1,
  Attack: 2,
  Return: 3,
  Dead: 4,
  Flee: 5,
} as const;
export type MonsterState = (typeof MonsterState)[keyof typeof MonsterState];

export const InteractKind = {
  None: 0,
  Mine: 1,
  Loot: 2,
  Portal: 3,
} as const;
export type InteractKind = (typeof InteractKind)[keyof typeof InteractKind];

export const ChatChannel = {
  Whisper: 0,
  Local: 1,
  Guild: 2,
  World: 3,
  System: 4,
} as const;
export type ChatChannel = (typeof ChatChannel)[keyof typeof ChatChannel];

/** Canonical LDtk IntGrid tile IDs shared by map compiler, world server, and renderer */
export const TileType = {
  Void: 0,
  Grass: 1,
  DirtAutumn: 2,
  CobblePath: 3,
  Snow: 4,
  CaveFloor: 5,
  CaveRunePath: 6,
  Water: 7,
  CliffWall: 8,
  CaveWall: 9,
  TreeBlocker: 10,
  RockBlocker: 11,
  CaveArchway: 12,
  WastelandSoil: 13,
  Sand: 14,
  TownPlaza: 15,
  WoodFloor: 16,
  WoodWall: 17,
  StoneWall: 18,
  HighlandRock: 19,
  MountainMoss: 20,
  SwampGround: 21,
  SwampWater: 22,
} as const;
export type TileType = (typeof TileType)[keyof typeof TileType];

export function isWalkableTileType(tile: number): boolean {
  return (
    tile === TileType.Grass ||
    tile === TileType.DirtAutumn ||
    tile === TileType.CobblePath ||
    tile === TileType.Snow ||
    tile === TileType.CaveFloor ||
    tile === TileType.CaveRunePath ||
    tile === TileType.CaveArchway ||
    tile === TileType.WastelandSoil ||
    tile === TileType.Sand ||
    tile === TileType.TownPlaza ||
    tile === TileType.WoodFloor ||
    tile === TileType.HighlandRock ||
    tile === TileType.MountainMoss ||
    tile === TileType.SwampGround
  );
}

export interface CosmeticLoadout {
  helmId: string;
  chestId: string;
  capeId: string;
  weaponId: string;
  shieldId: string;
  dyeId: string;
}

export const DEFAULT_LOADOUT: CosmeticLoadout = {
  helmId: "helm_horned_frost",
  chestId: "chest_knight_plate",
  capeId: "cape_royal_cloak",
  weaponId: "weapon_glacial_blade",
  shieldId: "shield_crimson_kite",
  dyeId: "dye_frost_azure",
};

export function vectorToDirection(dx: number, dy: number, fallback: Direction): Direction {
  if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return fallback;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx < 0 ? Direction.Left : Direction.Right;
  }
  return dy < 0 ? Direction.Up : Direction.Down;
}
