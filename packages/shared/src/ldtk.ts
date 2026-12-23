import type { LdtkEntityInstance, LdtkFieldInstance, LdtkProject } from "@varendal/content-schema";
import { isWalkableTileType, TILE_SIZE, TileType } from "./constants.js";

export interface WorldZone {
  id: string;
  name: string;
  biome: string;
  ambientColor: string;
  floor: number;
  tileX: number;
  tileY: number;
  widthTiles: number;
  heightTiles: number;
}

export interface WorldLight {
  id: string;
  floor: number;
  x: number; // tile coordinates (float center)
  y: number;
  color: string;
  radiusTiles: number;
  intensity: number;
  flickerSpeed: number;
  kind: "torch" | "brazier" | "crystal" | "lantern";
}

export interface WorldMonsterSpawn {
  id: string;
  floor: number;
  monsterId: string;
  x: number;
  y: number;
}

export interface WorldResourceSpawn {
  id: string;
  floor: number;
  nodeDefId: string;
  x: number;
  y: number;
}

export interface WorldProp {
  id: string;
  floor: number;
  kind: string;
  x: number;
  y: number;
  label?: string;
  blocksMovement?: boolean;
  /** Optional multi-tile solid footprint centered horizontally around x, extending upward from y */
  footprintW?: number;
  footprintH?: number;
}

export type WorldPortalKind = "stairs_down" | "stairs_up" | "ladder_down" | "ladder_up";

export interface WorldPortal {
  id: string;
  kind: WorldPortalKind;
  floor: number;
  x: number;
  y: number;
  targetFloor: number;
  targetX: number;
  targetY: number;
  label: string;
}

export interface SolidBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface WorldFloorData {
  floor: number;
  minTileX: number;
  minTileY: number;
  widthTiles: number;
  heightTiles: number;
  tiles: Uint8Array;
  zones: WorldZone[];
  lights: WorldLight[];
  monsterSpawns: WorldMonsterSpawn[];
  resourceSpawns: WorldResourceSpawn[];
  props: WorldProp[];
  portals: WorldPortal[];
  solidBoxes: SolidBox[];
  solidBoxGrid: Map<string, SolidBox[]>;
}

export interface CompiledWorld {
  /** Surface floor (floor = 0) bounds & tile grid for direct backward compatibility */
  minTileX: number;
  minTileY: number;
  widthTiles: number;
  heightTiles: number;
  tiles: Uint8Array;
  /** All floors keyed by integer depth: 0 = surface, -1 = underground, +1 = elevated summit */
  floors: Map<number, WorldFloorData>;
  zones: WorldZone[];
  lights: WorldLight[];
  monsterSpawns: WorldMonsterSpawn[];
  resourceSpawns: WorldResourceSpawn[];
  props: WorldProp[];
  portals: WorldPortal[];
  solidBoxes: SolidBox[];
  playerSpawns: Array<{ x: number; y: number; floor: number }>;
  getFloor(floor: number): WorldFloorData | undefined;
  getTile(tx: number, ty: number, floor?: number): number;
  isTileWalkable(tx: number, ty: number, floor?: number): boolean;
  isPosWalkable(wx: number, wy: number, radius?: number, floor?: number): boolean;
  getZoneAt(tx: number, ty: number, floor?: number): WorldZone;
  getPortalAt(wx: number, wy: number, floor?: number, radius?: number): WorldPortal | undefined;
}

interface PropColliderSpec {
  halfW: number;
  minDy: number;
  maxDy: number;
}

/**
 * Exact sub-tile grounded collision footprints relative to each prop's tile-center (prop.x, prop.y).
 * Matches our 3/4 top-down sprite anchor (0.5, 0.92 at +5px) so small boulders & fences NEVER
 * create phantom north/east invisible walls while multi-tile landmarks stay tightly grounded!
 */
function getPropCollider(prop: WorldProp): PropColliderSpec {
  const fw = Math.max(1, Math.round(prop.footprintW ?? 1));
  const fh = Math.max(1, Math.round(prop.footprintH ?? 1));
  switch (prop.kind) {
    case "slate_boulder":
    case "boulder":
    case "snow_boulder":
    case "rock_cairn":
      return { halfW: 0.38, minDy: 0.04, maxDy: 0.34 };
    case "wood_fence_h":
      // Symmetrically centered 2-tile fence rail (eliminates phantom north & east overhang!)
      return { halfW: 0.82, minDy: 0.08, maxDy: 0.34 };
    case "tree_stump":
    case "campfire":
    case "rose_bush":
    case "signpost":
    case "mountain_shrub":
    case "flower_planter":
    case "scarecrow":
    case "town_banner_post":
    case "frost_banner_post":
    case "desert_cactus":
      return { halfW: 0.34, minDy: 0.02, maxDy: 0.34 };
    case "log_pile":
    case "hay_bale":
    case "town_bench":
    case "giant_swamp_mushroom":
    case "herb_garden_box":
    case "cottage_table_mugs":
    case "sack_grain_pile":
    case "armor_stand":
      return { halfW: 0.56, minDy: 0.02, maxDy: 0.35 };
    case "flower_garden_bed":
    case "cozy_bed":
    case "fur_rack":
    case "wasteland_bones":
    case "tool_rack":
    case "alchemist_shelf":
    case "wooden_wardrobe":
    case "ale_keg_stand":
      return { halfW: 0.84, minDy: -0.06, maxDy: 0.35 };
    case "wooden_cart":
    case "bookshelf_desk":
    case "bakery_oven":
    case "woodworking_bench":
    case "dining_table_feast":
    case "hearth_fireplace":
      return { halfW: 0.94, minDy: -0.18, maxDy: 0.36 };
    case "poison_bog_vent":
    case "frozen_well":
      return { halfW: 0.78, minDy: -0.34, maxDy: 0.36 };
    case "swamp_totem":
    case "ice_crystal_spire":
      return { halfW: 0.44, minDy: -0.06, maxDy: 0.36 };
    case "windmill_tower":
      return { halfW: 1.24, minDy: -0.78, maxDy: 0.38 };
    case "wooden_pew":
      return { halfW: 0.92, minDy: 0.0, maxDy: 0.34 };
    case "weapon_rack":
      return { halfW: 0.72, minDy: -0.05, maxDy: 0.34 };
    case "ruined_pillar":
    case "crag_spire":
    case "ancient_monolith":
    case "desert_obelisk":
      return { halfW: 0.48, minDy: -0.04, maxDy: 0.36 };
    case "obsidian_shrine":
      return { halfW: 0.72, minDy: -0.18, maxDy: 0.36 };
    case "watchtower_turret":
      return { halfW: 0.88, minDy: -0.58, maxDy: 0.38 };
    case "harbor_crane":
      return { halfW: 0.68, minDy: -0.22, maxDy: 0.36 };
    case "church_altar":
      return { halfW: 1.12, minDy: -0.34, maxDy: 0.36 };
    case "tavern_bar":
      return { halfW: 1.45, minDy: -0.32, maxDy: 0.36 };
    case "abandoned_shed":
      return { halfW: 1.32, minDy: -0.78, maxDy: 0.36 };
    case "frozen_shipwreck":
      return { halfW: 1.52, minDy: -0.62, maxDy: 0.36 };
    case "ship_bow":
    case "ship_mid_mast":
    case "ship_stern_cabin":
      return { halfW: 1.4, minDy: -0.75, maxDy: 0.38 };
    case "bank_chest":
    case "notice_board":
    case "winter_notice_board":
      return { halfW: 0.74, minDy: -0.04, maxDy: 0.36 };
    case "crates_barrels":
      return fw >= 2
        ? { halfW: 0.68, minDy: -0.04, maxDy: 0.36 }
        : { halfW: 0.42, minDy: -0.02, maxDy: 0.35 };
    case "well_shrine":
      return { halfW: 1.28, minDy: -0.82, maxDy: 0.38 };
    case "stone_fountain":
      return { halfW: 1.15, minDy: -0.68, maxDy: 0.36 };
    case "merchant_wagon":
      return { halfW: 1.72, minDy: -0.78, maxDy: 0.36 };
    case "market_stall":
      return { halfW: 1.32, minDy: -0.68, maxDy: 0.36 };
    case "forge_anvil":
    case "craft_workbench":
    case "arcane_table":
      return { halfW: 1.18, minDy: -0.18, maxDy: 0.36 };
    case "sea_rock":
    case "harbor_rowboat":
      return { halfW: 0.75, minDy: -0.25, maxDy: 0.35 };
    case "pine_tree":
    case "tall_pine":
    case "oak_tree":
    case "oak_sapling":
    case "apple_tree":
    case "lemon_tree":
    case "birch_tree":
    case "autumn_tree":
    case "willow_tree":
    case "palm_tree":
    case "snow_pine":
    case "snow_pine_grand":
    case "snow_pine_sapling":
    case "dead_tree":
    case "dead_sapling":
    case "alpine_pine":
    case "swamp_willow":
    case "swamp_cypress":
    case "flowering_bush":
    case "berry_bush":
    case "frostberry_bush":
      return { halfW: 0.36, minDy: -0.02, maxDy: 0.36 };
    default:
      return {
        halfW: Math.max(0.38, fw * 0.46),
        minDy: -(fh - 1) - 0.1,
        maxDy: 0.36,
      };
  }
}

function getField<T>(fields: LdtkFieldInstance[], id: string, fallback: T): T {
  const found = fields.find((f) => f.__identifier === id);
  if (!found || found.__value === undefined || found.__value === null) return fallback;
  return found.__value as T;
}

export function compileLdtkWorld(project: LdtkProject): CompiledWorld {
  const gridSize = project.defaultGridSize || TILE_SIZE;

  // Group LDtk levels by vertical floor depth (0 = surface, -1 = underground, +1 = elevated summit)
  const levelsByFloor = new Map<number, typeof project.levels>();
  for (const level of project.levels) {
    const floor = getField<number>(level.fieldInstances, "floor", level.worldDepth ?? 0);
    const list = levelsByFloor.get(floor) ?? [];
    list.push(level);
    levelsByFloor.set(floor, list);
  }

  const floors = new Map<number, WorldFloorData>();
  const allZones: WorldZone[] = [];
  const allLights: WorldLight[] = [];
  const allMonsterSpawns: WorldMonsterSpawn[] = [];
  const allResourceSpawns: WorldResourceSpawn[] = [];
  const allProps: WorldProp[] = [];
  const allPortals: WorldPortal[] = [];
  const allSolidBoxes: SolidBox[] = [];
  const playerSpawns: Array<{ x: number; y: number; floor: number }> = [];

  for (const [floor, floorLevels] of levelsByFloor.entries()) {
    let minTileX = Infinity;
    let minTileY = Infinity;
    let maxTileX = -Infinity;
    let maxTileY = -Infinity;
    const zones: WorldZone[] = [];

    for (const level of floorLevels) {
      const tx = Math.round(level.worldX / gridSize);
      const ty = Math.round(level.worldY / gridSize);
      const w = Math.round(level.pxWid / gridSize);
      const h = Math.round(level.pxHei / gridSize);

      minTileX = Math.min(minTileX, tx);
      minTileY = Math.min(minTileY, ty);
      maxTileX = Math.max(maxTileX, tx + w);
      maxTileY = Math.max(maxTileY, ty + h);

      const zone: WorldZone = {
        id: level.identifier,
        name: getField<string>(level.fieldInstances, "zoneName", level.identifier),
        biome: getField<string>(level.fieldInstances, "biome", floor < 0 ? "cave" : "overworld"),
        ambientColor: getField<string>(
          level.fieldInstances,
          "ambientColor",
          floor < 0 ? "#11172a" : "#ffffff"
        ),
        floor,
        tileX: tx,
        tileY: ty,
        widthTiles: w,
        heightTiles: h,
      };
      zones.push(zone);
      allZones.push(zone);
    }

    const widthTiles = Math.max(1, maxTileX - minTileX);
    const heightTiles = Math.max(1, maxTileY - minTileY);
    const tiles = new Uint8Array(widthTiles * heightTiles);

    const lights: WorldLight[] = [];
    const monsterSpawns: WorldMonsterSpawn[] = [];
    const resourceSpawns: WorldResourceSpawn[] = [];
    const props: WorldProp[] = [];
    const portals: WorldPortal[] = [];

    for (const level of floorLevels) {
      const baseTx = Math.round(level.worldX / gridSize);
      const baseTy = Math.round(level.worldY / gridSize);

      for (const layer of level.layerInstances) {
        if (layer.__type === "IntGrid" && layer.intGridCsv.length > 0) {
          for (let ly = 0; ly < layer.__cHei; ly++) {
            for (let lx = 0; lx < layer.__cWid; lx++) {
              const val = layer.intGridCsv[ly * layer.__cWid + lx] ?? 0;
              if (val === 0) continue;
              const gx = baseTx + lx - minTileX;
              const gy = baseTy + ly - minTileY;
              if (gx >= 0 && gx < widthTiles && gy >= 0 && gy < heightTiles) {
                tiles[gy * widthTiles + gx] = val;
              }
            }
          }
        } else if (layer.__type === "Entities") {
          for (const ent of layer.entityInstances) {
            parseEntity(ent, floor, baseTx, baseTy, gridSize, {
              lights,
              monsterSpawns,
              resourceSpawns,
              props,
              portals,
              playerSpawns,
            });
          }
        }
      }
    }

    // Build exact sub-tile grounded AABB collision boxes for this floor's blocking props & nodes
    const solidBoxes: SolidBox[] = [];
    const solidBoxGrid = new Map<string, SolidBox[]>();
    const registerSolidBox = (box: SolidBox) => {
      solidBoxes.push(box);
      const tx0 = Math.floor(box.minX);
      const tx1 = Math.floor(box.maxX);
      const ty0 = Math.floor(box.minY);
      const ty1 = Math.floor(box.maxY);
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const key = `${tx},${ty}`;
          let list = solidBoxGrid.get(key);
          if (!list) {
            list = [];
            solidBoxGrid.set(key, list);
          }
          list.push(box);
        }
      }
    };

    for (const prop of props) {
      if (!prop.blocksMovement) continue;
      const spec = getPropCollider(prop);
      registerSolidBox({
        minX: prop.x - spec.halfW,
        maxX: prop.x + spec.halfW,
        minY: prop.y + spec.minDy,
        maxY: prop.y + spec.maxDy,
      });
    }
    for (const node of resourceSpawns) {
      registerSolidBox({
        minX: node.x - 0.38,
        maxX: node.x + 0.38,
        minY: node.y - 0.02,
        maxY: node.y + 0.36,
      });
    }

    allLights.push(...lights);
    allMonsterSpawns.push(...monsterSpawns);
    allResourceSpawns.push(...resourceSpawns);
    allProps.push(...props);
    allPortals.push(...portals);
    if (floor === 0) {
      allSolidBoxes.push(...solidBoxes);
    }

    floors.set(floor, {
      floor,
      minTileX,
      minTileY,
      widthTiles,
      heightTiles,
      tiles,
      zones,
      lights,
      monsterSpawns,
      resourceSpawns,
      props,
      portals,
      solidBoxes,
      solidBoxGrid,
    });
  }

  const surfaceFloor = floors.get(0) ?? Array.from(floors.values())[0]!;
  const getFloor = (floor: number): WorldFloorData | undefined => floors.get(floor);

  const getTile = (tx: number, ty: number, floor = 0): number => {
    const fl = floors.get(floor);
    if (!fl) return TileType.Void;
    const gx = tx - fl.minTileX;
    const gy = ty - fl.minTileY;
    if (gx < 0 || gx >= fl.widthTiles || gy < 0 || gy >= fl.heightTiles) {
      return TileType.Void;
    }
    return fl.tiles[gy * fl.widthTiles + gx] ?? TileType.Void;
  };

  const isTileWalkable = (tx: number, ty: number, floor = 0): boolean => {
    const fl = floors.get(floor);
    if (!fl) return false;
    if (!isWalkableTileType(getTile(tx, ty, floor))) return false;
    const boxes = fl.solidBoxGrid.get(`${tx},${ty}`);
    if (boxes) {
      const cMinX = tx + 0.16;
      const cMaxX = tx + 0.84;
      const cMinY = ty + 0.16;
      const cMaxY = ty + 0.84;
      for (const b of boxes) {
        if (cMaxX > b.minX && cMinX < b.maxX && cMaxY > b.minY && cMinY < b.maxY) {
          return false;
        }
      }
    }
    return true;
  };

  const isPosWalkable = (wx: number, wy: number, radius = 0.32, floor = 0): boolean => {
    const fl = floors.get(floor);
    if (!fl) return false;
    const pMinX = wx - radius;
    const pMaxX = wx + radius;
    const pMinY = wy - radius;
    const pMaxY = wy + radius;

    const tx0 = Math.floor(pMinX);
    const tx1 = Math.floor(pMaxX);
    const ty0 = Math.floor(pMinY);
    const ty1 = Math.floor(pMaxY);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!isWalkableTileType(getTile(tx, ty, floor))) {
          return false;
        }
        const boxes = fl.solidBoxGrid.get(`${tx},${ty}`);
        if (boxes) {
          for (const b of boxes) {
            if (pMaxX > b.minX && pMinX < b.maxX && pMaxY > b.minY && pMinY < b.maxY) {
              return false;
            }
          }
        }
      }
    }
    return true;
  };

  const defaultZone: WorldZone = surfaceFloor.zones[0] ?? {
    id: "overworld",
    name: "Varendal Glade",
    biome: "overworld",
    ambientColor: "#ffffff",
    floor: 0,
    tileX: 0,
    tileY: 0,
    widthTiles: surfaceFloor.widthTiles,
    heightTiles: surfaceFloor.heightTiles,
  };

  const getZoneAt = (tx: number, ty: number, floor = 0): WorldZone => {
    const fl = floors.get(floor);
    const searchZones = fl ? fl.zones : allZones;
    for (const z of searchZones) {
      if (
        tx >= z.tileX &&
        tx < z.tileX + z.widthTiles &&
        ty >= z.tileY &&
        ty < z.tileY + z.heightTiles
      ) {
        return z;
      }
    }
    return searchZones[0] ?? defaultZone;
  };

  const getPortalAt = (
    wx: number,
    wy: number,
    floor = 0,
    radius = 0.6
  ): WorldPortal | undefined => {
    const fl = floors.get(floor);
    if (!fl || fl.portals.length === 0) return undefined;
    let best: WorldPortal | undefined;
    let bestDist = radius;
    for (const portal of fl.portals) {
      const d = Math.hypot(wx - portal.x, wy - portal.y);
      if (d <= bestDist) {
        bestDist = d;
        best = portal;
      }
    }
    return best;
  };

  if (playerSpawns.length === 0) {
    playerSpawns.push({
      x: surfaceFloor.minTileX + surfaceFloor.widthTiles / 2,
      y: surfaceFloor.minTileY + surfaceFloor.heightTiles / 2,
      floor: 0,
    });
  }

  return {
    minTileX: surfaceFloor.minTileX,
    minTileY: surfaceFloor.minTileY,
    widthTiles: surfaceFloor.widthTiles,
    heightTiles: surfaceFloor.heightTiles,
    tiles: surfaceFloor.tiles,
    floors,
    zones: allZones,
    lights: allLights,
    monsterSpawns: allMonsterSpawns,
    resourceSpawns: allResourceSpawns,
    props: allProps,
    portals: allPortals,
    solidBoxes: allSolidBoxes,
    playerSpawns,
    getFloor,
    getTile,
    isTileWalkable,
    isPosWalkable,
    getZoneAt,
    getPortalAt,
  };
}

function parseEntity(
  ent: LdtkEntityInstance,
  floor: number,
  baseTx: number,
  baseTy: number,
  gridSize: number,
  out: {
    lights: WorldLight[];
    monsterSpawns: WorldMonsterSpawn[];
    resourceSpawns: WorldResourceSpawn[];
    props: WorldProp[];
    portals: WorldPortal[];
    playerSpawns: Array<{ x: number; y: number; floor: number }>;
  }
): void {
  const x = baseTx + ent.px[0] / gridSize + 0.5;
  const y = baseTy + ent.px[1] / gridSize + 0.5;

  switch (ent.__identifier) {
    case "LightSource": {
      out.lights.push({
        id: ent.iid,
        floor,
        x,
        y,
        color: getField<string>(ent.fieldInstances, "color", "#ff9f43"),
        radiusTiles: getField<number>(ent.fieldInstances, "radiusTiles", 5.5),
        intensity: getField<number>(ent.fieldInstances, "intensity", 0.95),
        flickerSpeed: getField<number>(ent.fieldInstances, "flickerSpeed", 6.5),
        kind: getField<WorldLight["kind"]>(ent.fieldInstances, "kind", "torch"),
      });
      break;
    }
    case "MonsterSpawn": {
      out.monsterSpawns.push({
        id: ent.iid,
        floor,
        monsterId: getField<string>(ent.fieldInstances, "monsterId", "slime"),
        x,
        y,
      });
      break;
    }
    case "ResourceNode": {
      out.resourceSpawns.push({
        id: ent.iid,
        floor,
        nodeDefId: getField<string>(ent.fieldInstances, "nodeDefId", "copper_vein"),
        x,
        y,
      });
      break;
    }
    case "PlayerSpawn": {
      out.playerSpawns.push({ x, y, floor });
      break;
    }
    case "Prop": {
      out.props.push({
        id: ent.iid,
        floor,
        kind: getField<string>(ent.fieldInstances, "kind", "pine_tree"),
        x,
        y,
        label: getField<string | undefined>(ent.fieldInstances, "label", undefined),
        blocksMovement: getField<boolean>(ent.fieldInstances, "blocksMovement", false),
        footprintW: getField<number | undefined>(ent.fieldInstances, "footprintW", undefined),
        footprintH: getField<number | undefined>(ent.fieldInstances, "footprintH", undefined),
      });
      break;
    }
    case "Portal": {
      out.portals.push({
        id: ent.iid,
        kind: getField<WorldPortalKind>(ent.fieldInstances, "kind", "stairs_down"),
        floor,
        x,
        y,
        targetFloor: getField<number>(ent.fieldInstances, "targetFloor", floor - 1),
        targetX: getField<number>(ent.fieldInstances, "targetX", x),
        targetY: getField<number>(ent.fieldInstances, "targetY", y),
        label: getField<string>(ent.fieldInstances, "label", "Stairs"),
      });
      break;
    }
  }
}
