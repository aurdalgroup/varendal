import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { TileType } from "@varendal/shared";
import { rebuildLdtkAutoLayer } from "./ldtkAutoLayer.js";

/**
 * Varendal V6 — Sprawling Curved Ocean-Bounded Continent & Multi-Layer Vertical World Builder
 * Writes valid LDtk (`content/world/varendal.ldtk`) strictly honoring `docs/WORLD_DESIGN_STYLE_GUIDE.md`.
 *
 * Surface Continent Envelope (Floor 0): 252 × 360 tiles (over 2× larger, organic curved NE spine!)
 *  1. `Varendal_Crossing`  (floor  0 |   0, 206 | 150×92) : Organic, Asymmetric, Wall-Free Capital City (14 richly furnished enterable buildings, gardens, orchards, farms, Windmill, Town Creek) + Western Harbor with 2 Modular 3-Piece Galleons!
 *  2. `Murkwood_Swamp`    (floor  0 | 150, 206 | 102×92) : EAST Poisonous Emerald Swamp — animated bubbling toxic ponds, boardwalks, weeping willows, cypresses, floating lotus lily pads, giant glowing mushrooms, bog vents & Swamp Totem!
 *  3. `Westreach_Passage` (floor  0 |   0, 298 |  92×62) : SOUTH-WEST Frontier Timberlands & Roadhead Waystation
 *  4. `Ashen_Wasteland`   (floor  0 |  92, 298 |  92×62) : SOUTH Green Buffer -> Scorched Badlands, Giant Bleached Bones, Ruined Obsidian Temple & Ashen Cove Pier
 *  5. `Sunspire_Dunes`    (floor  0 | 184, 298 |  68×62) : SOUTH-EAST Golden Desert, Palms, Flowering Cacti, Oasis, Sandstone Obelisk & Sunspire Pier
 *  6. `Ironpeak_Crags`    (floor  0 |  32, 146 | 220×60) : NORTH-EAST Curving Mountain Range, Highland Tarn, Deep Mine Ladder & SOLID IMPASSABLE MOUNTAIN MASSIF with Cliff Stairs ascending onto Ironpeak Summit!
 *  7. `Frosthold_Pass`    (floor  0 |  68,  86 | 184×60) : CURVED NE Northern Frontier Gateway City ("Frosthold") — organic snow-dusted timber/stone outpost you walk THROUGH to enter the frozen wilds!
 *  8. `Frostveil_Wilds`   (floor  0 |  88,   0 | 164×86) : FAR NE Frozen Wilds — vast dangerous tundra, glowing glacial ice crystal spires, Frozen Shipwreck, Glacial Lake & Boreal Monolith!
 *
 * Multi-Layer Vertical Levels (Tibia-Style Layers in Curse-of-Aros Gameplay!):
 *  9. `Varendal_Underground` (floor -1 |  66, 224 | 48×26) : Monastery Crypt secretly linked via torchlit catacombs to the Golden Tankard Tavern Cellar
 * 10. `Ironpeak_Mine`       (floor -1 |  84, 160 | 40×32) : Deep 4-chamber highland mining cavern beneath Ironpeak Crags
 * 11. `Ironpeak_Summit`     (floor +1 | 144, 158 | 38×30) : Elevated Mountain Peak Plateau sitting 1:1 DIRECTLY ABOVE the impassable rock massif on Floor 0!
 */

const TILE = 16;

interface LevelSpec {
  id: string;
  uid: number;
  iid: string;
  zoneName: string;
  biome: string;
  ambientColor: string;
  floor: number;
  worldTx: number;
  worldTy: number;
  w: number;
  h: number;
  grid: number[];
  entities: Array<Record<string, unknown>>;
}

function hash2(x: number, y: number, seed = 0): number {
  let h =
    (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function smoothNoise(x: number, y: number, scale: number, seed = 0): number {
  const sx = x / scale;
  const sy = y / scale;
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix;
  const fy = sy - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function fbm(x: number, y: number, seed = 11): number {
  return (
    smoothNoise(x, y, 14, seed) * 0.56 +
    smoothNoise(x, y, 6.2, seed + 7) * 0.29 +
    smoothNoise(x, y, 2.8, seed + 19) * 0.15
  );
}

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToPolyline(px: number, py: number, pts: Array<[number, number]>): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const d = distToSegment(px, py, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

function ellipseSdf(
  x: number,
  y: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleRad = 0
): number {
  const dx0 = x - cx;
  const dy0 = y - cy;
  const ca = Math.cos(angleRad);
  const sa = Math.sin(angleRad);
  const dx = (dx0 * ca + dy0 * sa) / rx;
  const dy = (-dx0 * sa + dy0 * ca) / ry;
  const d = Math.hypot(dx, dy);
  return (1 - d) * Math.min(rx, ry);
}

function smax(a: number, b: number, k = 9.0): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

let entCounter = 1;
function makeEntity(
  identifier: string,
  defUid: number,
  lx: number,
  ly: number,
  fields: Array<{ id: string; type: string; value: unknown; defUid: number }>
) {
  const idx = entCounter++;
  return {
    __identifier: identifier,
    __grid: [Math.floor(lx), Math.floor(ly)],
    __pivot: [0, 0],
    __tags: [],
    __tile: null,
    __smartColor: "#ffe066",
    iid: `ent-${identifier.toLowerCase()}-${idx}`,
    width: TILE,
    height: TILE,
    defUid,
    px: [Math.round(lx * TILE), Math.round(ly * TILE)],
    fieldInstances: fields.map((f) => ({
      __identifier: f.id,
      __type: f.type,
      __value: f.value,
      __tile: null,
      defUid: f.defUid,
      realEditorValues: [],
    })),
  };
}

function makeProp(
  lx: number,
  ly: number,
  kind: string,
  blocksMovement: boolean,
  opts?: { label?: string; footprintW?: number; footprintH?: number }
) {
  const fields: Array<{ id: string; type: string; value: unknown; defUid: number }> = [
    { id: "kind", type: "String", value: kind, defUid: 1401 },
    { id: "blocksMovement", type: "Bool", value: blocksMovement, defUid: 1403 },
  ];
  if (opts?.label) {
    fields.push({ id: "label", type: "String", value: opts.label, defUid: 1402 });
  }
  if (opts?.footprintW && opts.footprintW > 1) {
    fields.push({ id: "footprintW", type: "Int", value: opts.footprintW, defUid: 1404 });
  }
  if (opts?.footprintH && opts.footprintH > 1) {
    fields.push({ id: "footprintH", type: "Int", value: opts.footprintH, defUid: 1405 });
  }
  return makeEntity("Prop", 14, lx, ly, fields);
}

function makeLight(
  lx: number,
  ly: number,
  kind: "torch" | "brazier" | "crystal" | "lantern",
  color: string,
  radiusTiles: number,
  intensity = 0.95,
  flickerSpeed = 6.2
) {
  return makeEntity("LightSource", 11, lx, ly, [
    { id: "color", type: "Color", value: color, defUid: 1101 },
    { id: "radiusTiles", type: "Float", value: radiusTiles, defUid: 1102 },
    { id: "intensity", type: "Float", value: intensity, defUid: 1103 },
    { id: "flickerSpeed", type: "Float", value: flickerSpeed, defUid: 1104 },
    { id: "kind", type: "String", value: kind, defUid: 1105 },
  ]);
}

function makeMonster(lx: number, ly: number, monsterId: string) {
  return makeEntity("MonsterSpawn", 12, lx, ly, [
    { id: "monsterId", type: "String", value: monsterId, defUid: 1201 },
  ]);
}

function makeResource(lx: number, ly: number, nodeDefId: string) {
  return makeEntity("ResourceNode", 13, lx, ly, [
    { id: "nodeDefId", type: "String", value: nodeDefId, defUid: 1301 },
  ]);
}

function makePlayerSpawn(lx: number, ly: number) {
  return makeEntity("PlayerSpawn", 10, lx, ly, []);
}

function makePortal(
  lx: number,
  ly: number,
  kind: "stairs_down" | "stairs_up" | "ladder_down" | "ladder_up",
  targetFloor: number,
  targetX: number,
  targetY: number,
  label: string
) {
  return makeEntity("Portal", 15, lx, ly, [
    { id: "kind", type: "String", value: kind, defUid: 1501 },
    { id: "targetFloor", type: "Int", value: targetFloor, defUid: 1502 },
    { id: "targetX", type: "Float", value: targetX, defUid: 1503 },
    { id: "targetY", type: "Float", value: targetY, defUid: 1504 },
    { id: "label", type: "String", value: label, defUid: 1505 },
  ]);
}

/**
 * Spatial tile canvas with strict separation between:
 *  - `reserved`: roads, plazas, building interiors, and exact solid prop footprints (no random wild trees)
 *  - `visualBlocked`: visual canopy/tower/structure silhouettes so lanterns NEVER clip underneath towers or structures!
 *  - `solidOccupied`: exact tile occupancy for solid props/nodes
 *  - `decorOccupied`: single-tile occupancy so two walk-over decals never stack on the same tile
 */
class LevelCanvas {
  grid: number[];
  reserved: Uint8Array;
  visualBlocked: Uint8Array;
  solidOccupied: Uint8Array;
  decorOccupied: Uint8Array;
  placedProps: Array<{ x: number; y: number; kind: string; blocks: boolean }> = [];
  entities: Array<Record<string, unknown>> = [];

  constructor(public w: number, public h: number, fillTile: number) {
    this.grid = new Array(w * h).fill(fillTile);
    this.reserved = new Uint8Array(w * h);
    this.visualBlocked = new Uint8Array(w * h);
    this.solidOccupied = new Uint8Array(w * h);
    this.decorOccupied = new Uint8Array(w * h);
  }

  hasNearbyProp(x: number, y: number, minDist = 0.92, skipRugs = false): boolean {
    const minDistSq = minDist * minDist;
    for (const p of this.placedProps) {
      if (skipRugs && (p.kind === "woven_rug" || p.kind === "rug_blue_nordic")) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      if (dx * dx + dy * dy < minDistSq) return true;
    }
    return false;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  get(x: number, y: number): number {
    if (!this.inBounds(x, y)) return TileType.Void;
    return this.grid[y * this.w + x] ?? TileType.Void;
  }

  set(x: number, y: number, tile: number): void {
    if (!this.inBounds(x, y)) return;
    this.grid[y * this.w + x] = tile;
  }

  reserveRect(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = Math.max(0, y0); y <= Math.min(this.h - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(this.w - 1, x1); x++) {
        this.reserved[y * this.w + x] = 1;
      }
    }
  }

  blockVisualRect(x0: number, y0: number, x1: number, y1: number): void {
    for (let y = Math.max(0, y0); y <= Math.min(this.h - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(this.w - 1, x1); x++) {
        this.visualBlocked[y * this.w + x] = 1;
      }
    }
  }

  isReserved(x: number, y: number, pad = 0): boolean {
    for (let dy = -pad; dy <= pad; dy++) {
      for (let dx = -pad; dx <= pad; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (!this.inBounds(nx, ny)) return true;
        if (this.reserved[ny * this.w + nx]) return true;
      }
    }
    return false;
  }

  isVisualBlocked(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return true;
    return this.visualBlocked[y * this.w + x] === 1;
  }

  hasNearbySolid(x: number, y: number, radius = 1): boolean {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (!this.inBounds(nx, ny)) continue;
        if (this.solidOccupied[ny * this.w + nx]) return true;
      }
    }
    return false;
  }

  isDecorOccupied(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return true;
    return this.decorOccupied[y * this.w + x] === 1 || this.solidOccupied[y * this.w + x] === 1;
  }

  addProp(
    x: number,
    y: number,
    kind: string,
    blocksMovement: boolean,
    opts?: {
      label?: string;
      footprintW?: number;
      footprintH?: number;
      reservePad?: number;
      visualPadX?: number;
      visualPadUp?: number;
      visualPadDown?: number;
    }
  ): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    // parseEntity adds +0.5 to px/TILE, so track BOTH raw (ix, iy) and centered (cx, cy)!
    const cx = Math.floor(x + 0.5);
    const cy = Math.floor(y + 0.5);
    if (!this.inBounds(ix, iy)) return false;

    const isRug = kind === "woven_rug" || kind === "rug_blue_nordic";
    if (!blocksMovement && !isRug) {
      if (
        this.decorOccupied[iy * this.w + ix] ||
        (this.inBounds(cx, cy) && this.decorOccupied[cy * this.w + cx]) ||
        this.hasNearbyProp(x, y, 0.96, true)
      ) {
        return false;
      }
    }

    this.entities.push(makeProp(x, y, kind, blocksMovement, opts));
    this.placedProps.push({ x, y, kind, blocks: blocksMovement });

    const fw = Math.max(1, opts?.footprintW ?? 1);
    const fh = Math.max(1, opts?.footprintH ?? 1);
    const halfX = Math.floor(fw / 2);
    const pad = opts?.reservePad ?? (blocksMovement ? 1 : 0);

    if (blocksMovement) {
      // Mark BOTH raw and +0.5 centered footprint tiles so scatter foliage NEVER spawns inside a standing prop!
      const minX = Math.min(ix, cx) - halfX;
      const maxX = Math.max(ix, cx) + halfX;
      const minY = Math.min(iy, cy) - (fh - 1);
      const maxY = Math.max(iy, cy);
      for (let ny = minY; ny <= maxY; ny++) {
        for (let nx = minX; nx <= maxX; nx++) {
          if (this.inBounds(nx, ny)) {
            this.solidOccupied[ny * this.w + nx] = 1;
            this.decorOccupied[ny * this.w + nx] = 1;
          }
        }
      }
      // 1-tile decor clearance skirt around standing props prevents ferns/flowers clipping into tree bases & furniture
      for (let ny = minY - 1; ny <= maxY + 1; ny++) {
        for (let nx = minX - 1; nx <= maxX + 1; nx++) {
          if (this.inBounds(nx, ny)) {
            this.decorOccupied[ny * this.w + nx] = 1;
          }
        }
      }
      this.reserveRect(minX - pad, minY - pad, maxX + pad, maxY + pad);
      const vx = opts?.visualPadX ?? Math.max(1, halfX + 1);
      const vUp = opts?.visualPadUp ?? Math.max(1, fh);
      const vDn = opts?.visualPadDown ?? 1;
      this.blockVisualRect(minX - vx, minY - vUp, maxX + vx, maxY + vDn);
    } else if (!isRug) {
      this.decorOccupied[iy * this.w + ix] = 1;
      if (this.inBounds(cx, cy)) this.decorOccupied[cy * this.w + cx] = 1;
      if (pad > 0) this.reserveRect(ix - pad, iy - pad, cx + pad, cy + pad);
      if (opts?.visualPadX !== undefined || opts?.visualPadUp !== undefined) {
        this.blockVisualRect(
          ix - (opts.visualPadX ?? 1),
          iy - (opts.visualPadUp ?? 1),
          cx + (opts.visualPadX ?? 1),
          cy + (opts.visualPadDown ?? 1)
        );
      }
    }
    return true;
  }

  /**
   * Places a rowboat strictly on deep open Water (tile + all 8 neighbors === Water,
   * and ideally 2 tiles clear of shore along horizontal edges so the 32px hull never kisses snow/sand!)
   */
  placeWaterBoat(preferredX: number, preferredY: number, maxSearchRadius = 14): boolean {
    const startX = Math.floor(preferredX);
    const startY = Math.floor(preferredY);
    const isPureWaterPad = (tx: number, ty: number): boolean => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (this.get(tx + dx, ty + dy) !== TileType.Water) return false;
        }
      }
      return !this.hasNearbyProp(tx - 0.5, ty - 0.5, 2.5);
    };

    for (let rad = 0; rad <= maxSearchRadius; rad++) {
      let best: { x: number; y: number; d2: number } | null = null;
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
          const cx = startX + dx;
          const cy = startY + dy;
          if (!this.inBounds(cx, cy)) continue;
          if (!isPureWaterPad(cx, cy)) continue;
          const d2 = (cx - preferredX) * (cx - preferredX) + (cy - preferredY) * (cy - preferredY);
          if (!best || d2 < best.d2) best = { x: cx, y: cy, d2 };
        }
      }
      if (best) {
        // Subtract 0.5 so parseEntity's +0.5 places the boat dead-center on tile (best.x, best.y)!
        return this.addProp(best.x - 0.5, best.y - 0.5, "harbor_rowboat", true, { reservePad: 0 });
      }
    }
    return false;
  }

  addLight(
    x: number,
    y: number,
    kind: "torch" | "brazier" | "crystal" | "lantern",
    color: string,
    radiusTiles: number,
    intensity = 0.92,
    flickerSpeed = 6.0,
    opts?: { force?: boolean }
  ): boolean {
    // Check BOTH raw tile (ix, iy) and parseEntity centered tile (cx, cy = Math.floor(x+0.5), Math.floor(y+0.5))
    const checkCoords: Array<[number, number]> = [
      [Math.floor(x), Math.floor(y)],
      [Math.floor(x + 0.5), Math.floor(y + 0.5)],
    ];
    for (const [tx, ty] of checkCoords) {
      if (!this.inBounds(tx, ty)) return false;
      if (!opts?.force && (this.visualBlocked[ty * this.w + tx] || this.solidOccupied[ty * this.w + tx])) {
        return false;
      }
      const t = this.get(tx, ty);
      if (
        t === TileType.Water ||
        t === TileType.SwampWater ||
        t === TileType.WoodWall ||
        t === TileType.StoneWall ||
        t === TileType.CliffWall ||
        t === TileType.CaveWall ||
        t === TileType.Void
      ) {
        return false;
      }
    }
    const ix = Math.floor(x + 0.5);
    const iy = Math.floor(y + 0.5);
    const rx = Math.floor(x);
    const ry = Math.floor(y);
    this.entities.push(makeLight(x, y, kind, color, radiusTiles, intensity, flickerSpeed));
    this.placedProps.push({ x, y, kind: `light_${kind}`, blocks: true });
    for (const [tx, ty] of [[ix, iy], [rx, ry]] as const) {
      if (this.inBounds(tx, ty)) {
        this.solidOccupied[ty * this.w + tx] = 1;
        this.decorOccupied[ty * this.w + tx] = 1;
      }
    }
    this.reserveRect(Math.min(ix, rx) - 1, Math.min(iy, ry) - 1, Math.max(ix, rx) + 1, Math.max(iy, ry) + 1);
    this.blockVisualRect(ix - 1, iy - 2, ix + 1, iy + 1);
    return true;
  }

  addResource(x: number, y: number, nodeDefId: string): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const cx = Math.floor(x + 0.5);
    const cy = Math.floor(y + 0.5);
    if (!this.inBounds(ix, iy)) return;
    this.entities.push(makeResource(x, y, nodeDefId));
    this.placedProps.push({ x, y, kind: `res_${nodeDefId}`, blocks: true });
    for (const [tx, ty] of [[ix, iy], [cx, cy]] as const) {
      if (this.inBounds(tx, ty)) {
        this.solidOccupied[ty * this.w + tx] = 1;
        this.decorOccupied[ty * this.w + tx] = 1;
      }
    }
    this.reserveRect(ix - 1, iy - 1, cx + 1, cy + 1);
    this.blockVisualRect(ix - 1, iy - 1, cx + 1, cy + 1);
  }

  addMonster(x: number, y: number, monsterId: string): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!this.inBounds(ix, iy)) return;
    this.entities.push(makeMonster(x, y, monsterId));
    this.reserveRect(ix - 1, iy - 1, ix + 1, iy + 1);
  }

  addPortal(
    x: number,
    y: number,
    portalKind: "stairs_down" | "stairs_up" | "ladder_down" | "ladder_up",
    propKind: "stairs_stone_down" | "stairs_stone_up" | "mine_ladder_down",
    targetFloor: number,
    targetX: number,
    targetY: number,
    label: string
  ): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const cx = Math.floor(x + 0.5);
    const cy = Math.floor(y + 0.5);
    if (!this.inBounds(ix, iy)) return;
    this.entities.push(makeProp(x, y, propKind, false));
    this.entities.push(makePortal(x, y, portalKind, targetFloor, targetX, targetY, label));
    this.placedProps.push({ x, y, kind: propKind, blocks: false });
    for (const [tx, ty] of [[ix, iy], [cx, cy]] as const) {
      if (this.inBounds(tx, ty)) {
        this.decorOccupied[ty * this.w + tx] = 1;
      }
    }
    this.reserveRect(ix - 2, iy - 2, cx + 2, cy + 2);
    this.blockVisualRect(ix - 1, iy - 1, cx + 1, cy + 1);
  }

  paintOpenWallRoom(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    wallTile: number,
    floorTile: number,
    doorPredicate: Array<(x: number, y: number) => boolean>
  ): void {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const isEdge = x === x0 || x === x1 || y === y0 || y === y1;
        const isDoor = isEdge && doorPredicate.some((fn) => fn(x, y));
        this.set(x, y, isEdge && !isDoor ? wallTile : floorTile);
      }
    }
    // Tightly reserve ONLY the room + 1-tile door apron so surrounding green lawns stay LUSH!
    this.reserveRect(x0 - 1, y0 - 1, x1 + 1, y1 + 1);
    this.blockVisualRect(x0, y0, x1, y1);
  }
}

// =============================================================================
// SHARED CONTINENT GEOMETRY (Floor 0: 252 × 360 curved organic NE fantasy continent!)
// =============================================================================

/**
 * Signed distance inside dry land (> 0 = dry land, <= 0 = open ocean).
 * Features a sweeping CURVED NORTH-EAST spine so the northern mountains, Frosthold City,
 * and Uncharted Frozen Wilds curve organically rightward, plus an eastern Murkwood Swamp
 * headland, a SW Westreach Passage headland for future City #2, South Wastelands, and SE Desert!
 */
function islandLandMargin(wx: number, wy: number): number {
  const warpX = (fbm(wx, wy, 203) - 0.5) * 14.0;
  const warpY = (fbm(wx, wy, 211) - 0.5) * 12.0;
  const px = wx + warpX;
  const py = wy + warpY;

  // 1. Broad Varendal Capital & Central Heartlands (West Harbor -> Town -> Lush Meadow Outskirts)
  const heartlands = ellipseSdf(px, py, 84, 250, 68, 52);
  // 2. Western Harbor Quay Peninsula (smooth organic bay anchor — never boxy!)
  const harborHead = ellipseSdf(px, py, 36, 254, 20, 26);
  // 3. Eastern Murkwood Poison Swamp Headland (wx=150..238, wy=212..294)
  const eastSwamp = ellipseSdf(px, py, 192, 252, 48, 42, -0.08);
  // 4. Curving North-East Ironpeak Mountain Spine (curves steadily RIGHT from wx=88 -> wx=152!)
  const mountainSpine = ellipseSdf(px, py, 128, 180, 68, 38, -0.32);
  const mountainMassifAnchor = ellipseSdf(px, py, 162, 174, 34, 28);
  // 5. Frosthold Northern Frontier Pass (distinctive coastal waist channeling travel THROUGH Frosthold City!)
  const frostholdPass = ellipseSdf(px, py, 164, 118, 44, 34, -0.18);
  // 6. Vast Uncharted Frostveil Frozen Wilds curving far NE (wy=12..94, wx=102..238!)
  const northWilds = ellipseSdf(px, py, 174, 52, 62, 40, -0.12);
  const northTip = ellipseSdf(px, py, 196, 26, 36, 18, 0.14);
  // 7. South-West Westreach Frontier Passage Headland (future Second City gateway!)
  const swPassage = ellipseSdf(px, py, 52, 322, 34, 24, 0.24);
  // 8. South-Central Elongated Ashen Wasteland
  const southWaste = ellipseSdf(px, py, 134, 322, 46, 28, -0.05);
  // 9. South-East Expandable Sunspire Dunes Desert Headland
  const seDesert = ellipseSdf(px, py, 208, 320, 32, 26, 0.16);

  let d = smax(heartlands, harborHead, 10);
  d = smax(d, eastSwamp, 12);
  d = smax(d, mountainSpine, 13);
  d = smax(d, mountainMassifAnchor, 10);
  d = smax(d, frostholdPass, 9);
  d = smax(d, northWilds, 11);
  d = smax(d, northTip, 8);
  d = smax(d, swPassage, 10);
  d = smax(d, southWaste, 11);
  d = smax(d, seDesert, 10);

  // Carve an inviting scenic Varendal Harbor Bay on the far west so the docked caravels sit in deep clear bay water!
  const harborBayCut = ellipseSdf(wx, wy, 10, 254, 14, 24);
  if (harborBayCut > 0) d -= harborBayCut * 1.15;

  // Fine natural coastline detail
  const coves = (fbm(wx, wy, 307) - 0.5) * 6.5;
  d += coves;

  // Guaranteed open ocean horizon margin (8–11 tiles) around the 252×360 continent envelope!
  const borderPad = Math.min(wx - 9, 243 - wx, wy - 9, 351 - wy);
  if (borderPad < 0) d = Math.min(d, borderPad);
  else if (borderPad < 7) d = Math.min(d, d * (borderPad / 7) - (7 - borderPad) * 0.45);

  return d;
}

function offshoreIsletTile(wx: number, wy: number): number | null {
  const islets: Array<{ cx: number; cy: number; rx: number; ry: number; tile: number }> = [
    { cx: 6, cy: 224, rx: 3.0, ry: 2.3, tile: TileType.Sand },
    { cx: 245, cy: 238, rx: 2.8, ry: 2.2, tile: TileType.SwampGround },
    { cx: 108, cy: 18, rx: 3.5, ry: 2.4, tile: TileType.Snow },
    { cx: 244, cy: 58, rx: 3.1, ry: 2.2, tile: TileType.Snow },
    { cx: 242, cy: 342, rx: 3.3, ry: 2.4, tile: TileType.Sand },
    { cx: 18, cy: 342, rx: 3.1, ry: 2.2, tile: TileType.Grass },
  ];
  for (const isl of islets) {
    const d = Math.hypot((wx - isl.cx) / isl.rx, (wy - isl.cy) / isl.ry);
    const n = (fbm(wx, wy, 521) - 0.5) * 0.25;
    if (d < 0.92 + n) return isl.tile;
  }
  return null;
}

// Smooth noise-warped biome frontier curves shared across ALL 8 surface LDtk levels (ZERO straight seams!)
function frostveilBorderY(wx: number): number {
  return 146 + Math.sin(wx * 0.055) * 4.5 + (fbm(wx, 146, 331) - 0.5) * 11.0;
}

function mountainSouthBorderY(wx: number): number {
  // Curves gently higher in the west and swoops slightly lower as it bends NE
  const tilt = (wx - 115) * -0.05;
  return 204 + tilt + Math.sin(wx * 0.065) * 4.5 + (fbm(wx, 204, 347) - 0.5) * 12.0;
}

function swampWestBorderX(wy: number): number {
  const northPull = wy < 226 ? (226 - wy) * 0.65 : 0;
  return 162 + northPull + Math.sin(wy * 0.068) * 6.0 + (fbm(162, wy, 367) - 0.5) * 13.0;
}

function desertNorthBorderY(wx: number): number {
  return 298 + Math.sin(wx * 0.075) * 4.5 + (fbm(wx, 298, 397) - 0.5) * 11.0;
}

function wastelandNorthBorderY(wx: number): number {
  return 308 + Math.sin(wx * 0.06) * 4.5 + (fbm(wx, 308, 353) - 0.5) * 10.0;
}

function desertWestBorderX(wy: number): number {
  return 184 + Math.sin(wy * 0.085) * 5.0 + (fbm(184, wy, 359) - 0.5) * 10.0;
}

function wastelandWestBorderX(wy: number): number {
  // Keeps SW Westreach Passage lush green forest while Ashen Wasteland starts cleanly to its east!
  return 94 + Math.sin(wy * 0.075) * 5.0 + (fbm(94, wy, 383) - 0.5) * 10.0;
}

/**
 * Exact footprint of the SOLID IMPASSABLE MOUNTAIN MASSIF on Floor 0 (`Ironpeak_Crags`),
 * aligned 1:1 with `Ironpeak_Summit` on Floor +1 so you CANNOT walk underneath the mountain!
 */
function isSolidMountainMassif(wx: number, wy: number): boolean {
  const n = (fbm(wx, wy, 719) - 0.5) * 3.2;
  const e = ellipseSdf(wx, wy, 162, 173, 17.5, 13.5);
  return e + n > 0;
}

/** Smoothly curved multi-point S-roads across the ENTIRE 252×360 continent (zero ruler-straight lines!) */
const WORLD_ROADS: Array<Array<[number, number]>> = [
  // 1. North Mountain Highway: Varendal North -> curves right through Ironpeak Crags -> Frosthold City -> Uncharted Frostveil Wilds!
  [
    [74, 240],
    [72, 224],
    [78, 210],
    [92, 198],
    [108, 188],
    [122, 176],
    [132, 162],
    [146, 148],
    [158, 136],
    [164, 122],
    [166, 108],
    [168, 94],
    [172, 78],
    [182, 62],
    [176, 44],
    [192, 28],
  ],
  // 2. Mountain Summit Spur: branches off North Highway to the southern foot of the solid Ironpeak Massif stairs!
  [
    [122, 176],
    [134, 186],
    [148, 190],
    [161, 188],
  ],
  // 3. Ironpeak Deep Mine Trail: branches off North Highway west to the mine shaft clearing
  [
    [108, 188],
    [103, 181],
    [102, 174],
  ],
  // 4. Frosthold Arctic Harbor Spur -> East Fjord Pier
  [
    [166, 114],
    [184, 116],
    [202, 115],
  ],
  // 5. East Road: Varendal Capital -> Windmill Meadows -> Murkwood Swamp Trail & Boardwalks -> East Pier
  [
    [78, 253],
    [96, 250],
    [114, 256],
    [134, 252],
    [152, 248],
    [170, 254],
    [188, 248],
    [206, 254],
    [224, 250],
    [234, 250],
  ],
  // 6. South-West Road: Varendal Capital -> Lush SW Pinewoods -> Westreach Crossing Waystation & Future 2nd City Causeway!
  [
    [68, 258],
    [56, 274],
    [48, 290],
    [52, 306],
    [46, 320],
    [34, 330],
    [24, 334],
  ],
  // 7. South Wasteland Highway: Varendal Capital -> Green Southern Foothills -> Ashen Wasteland Temple -> Ashen Cove Dock
  [
    [76, 260],
    [84, 278],
    [98, 294],
    [114, 308],
    [128, 320],
    [136, 334],
    [134, 344],
  ],
  // 8. South-East Desert Road: branches from Ashen Wasteland -> Sunspire Dunes -> Sandstone Obelisk -> SE Pier
  [
    [128, 320],
    [148, 322],
    [172, 318],
    [194, 322],
    [212, 318],
    [228, 320],
  ],
  // 9. Western Harbor Causeway: Wishing Well Plaza -> Bank/Workshop -> Western Quays
  [
    [72, 253],
    [58, 251],
    [42, 254],
    [29, 254],
  ],
];

function minWorldRoadDist(wx: number, wy: number): number {
  let best = Infinity;
  for (const pts of WORLD_ROADS) {
    const d = distToPolyline(wx, wy, pts);
    if (d < best) best = d;
  }
  return best;
}

/** Canonical base biome terrain at world tile (wx, wy) on Floor 0 (single-terrain clean coastline buffers!) */
function sampleContinentTerrain(wx: number, wy: number, margin: number): number {
  const n1 = fbm(wx, wy, 41);
  const n2 = fbm(wx, wy, 89);

  // 1. Far North & Frosthold Pass (curling NE): Pure luminous Snow + clean Snow coastlines!
  const snowY = frostveilBorderY(wx);
  if (wy < snowY) {
    if (margin < 3.4) return TileType.Snow;
    // Frosthold southern pine-moss transition fringe right along snowY
    if (wy > snowY - 5 && n1 < 0.36) return TileType.MountainMoss;
    if (n1 > 0.78 && n2 > 0.64 && wy > 34) return TileType.HighlandRock;
    return TileType.Snow;
  }

  // 2. Curving North-East Ironpeak Crags Mountain Biome
  const mtnSouthY = mountainSouthBorderY(wx);
  if (wy < mtnSouthY) {
    if (margin < 3.4) return TileType.HighlandRock;
    // Snow-dusted northern crest sloping into Frosthold Pass
    if (wy < snowY + 6 && n1 > 0.44) return TileType.Snow;
    if (n1 < 0.48) return TileType.MountainMoss;
    if (n1 < 0.78) return TileType.HighlandRock;
    return TileType.DirtAutumn;
  }

  // 3. South-East Expandable Desert (Sunspire Dunes — smooth noise-warped north border!)
  const desertX = desertWestBorderX(wy);
  const desertNorthY = desertNorthBorderY(wx);
  const wasteY = wastelandNorthBorderY(wx);
  if (wy >= desertNorthY && wx >= desertX) {
    if (margin < 3.6) return TileType.Sand;
    if (wy < desertNorthY + 5 && n1 < 0.52) return TileType.DirtAutumn;
    return TileType.Sand;
  }

  // 4. South-Central Scorched Ashen Wasteland (between SW green forest and SE desert!)
  const wasteWestX = wastelandWestBorderX(wy);
  if (wy >= wasteY && wx >= wasteWestX && wx < desertX) {
    if (margin < 3.6) return TileType.DirtAutumn;
    if (n1 > 0.25) return TileType.WastelandSoil;
    return TileType.DirtAutumn;
  }

  // 5. East Murkwood Poison Swamp (east of Varendal Heartlands, cleanly curving above Desert!)
  const swampX = swampWestBorderX(wy);
  if (wy >= mtnSouthY + 4 && wy < desertNorthY && wx >= swampX) {
    if (margin < 3.4) return TileType.SwampGround;
    if (wy > desertNorthY - 6 && wx >= desertX - 4 && n1 < 0.55) return TileType.DirtAutumn;
    // Transitional mossy fringe along the western edge of the swamp
    if (wx < swampX + 7 && n1 < 0.42) return TileType.Grass;
    if (n2 > 0.84) return TileType.DirtAutumn;
    return TileType.SwampGround;
  }

  // 6. Central Varendal Heartlands, Outskirts, Northern/Southern Green Buffers & SW Westreach Passage!
  // Clean Western Harbor golden sand beach coast
  if (wx < 44 && wy >= 224 && wy <= 286 && margin < 4.5) {
    return TileType.Sand;
  }
  if (margin < 3.5) {
    return wx < 56 ? TileType.Sand : TileType.DirtAutumn;
  }
  // Organic autumn dirt woodland clearings scattered naturally through the green meadows
  if (n1 < 0.23) return TileType.DirtAutumn;
  if (wy > wasteY - 8 && wx >= wasteWestX && n1 < 0.42) return TileType.DirtAutumn;
  return TileType.Grass;
}

/**
 * Enforces the Golden Shoreline Rule across an entire level:
 * Guarantees every non-pier land tile within 2.4 tiles of Water/SwampWater uses ONE clean bank terrain!
 */
function applyCleanCoastRim(lc: LevelCanvas, worldTx: number, worldTy: number): void {
  const W = lc.w;
  const H = lc.h;
  const waterDist = new Uint8Array(W * H).fill(9);
  const swampWaterDist = new Uint8Array(W * H).fill(9);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = lc.get(x, y);
      if (t === TileType.Water) waterDist[y * W + x] = 0;
      else if (t === TileType.SwampWater) swampWaterDist[y * W + x] = 0;
    }
  }
  for (let pass = 1; pass <= 3; pass++) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = ny * W + nx;
          if (waterDist[ni]! + 1 < waterDist[i]!) waterDist[i] = waterDist[ni]! + 1;
          if (swampWaterDist[ni]! + 1 < swampWaterDist[i]!) {
            swampWaterDist[i] = swampWaterDist[ni]! + 1;
          }
        }
      }
    }
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = lc.get(x, y);
      if (
        t === TileType.Water ||
        t === TileType.SwampWater ||
        t === TileType.WoodFloor ||
        t === TileType.WoodWall ||
        t === TileType.StoneWall ||
        t === TileType.TownPlaza ||
        t === TileType.CobblePath ||
        t === TileType.CliffWall
      ) {
        continue;
      }
      const wx = worldTx + x;
      const wy = worldTy + y;

      if (swampWaterDist[y * W + x]! <= 2) {
        lc.set(x, y, TileType.SwampGround);
        continue;
      }

      if (waterDist[y * W + x]! <= 2) {
        const snowY = frostveilBorderY(wx);
        const mtnY = mountainSouthBorderY(wx);
        const desertNorthY = desertNorthBorderY(wx);
        if (wy < snowY) {
          lc.set(x, y, TileType.Snow);
        } else if (wy < mtnY) {
          lc.set(x, y, TileType.HighlandRock);
        } else if (wy >= desertNorthY && wx >= desertWestBorderX(wy) - 2) {
          lc.set(x, y, TileType.Sand);
        } else if (wx >= swampWestBorderX(wy) && wy >= mtnY + 4 && wy < desertNorthY) {
          lc.set(x, y, TileType.SwampGround);
        } else if (wx < 46 && wy >= 220 && wy <= 288) {
          lc.set(x, y, TileType.Sand);
        } else {
          lc.set(x, y, TileType.DirtAutumn);
        }
      }
    }
  }
}

/**
 * Rich, lush, non-repetitive biome detailing across ALL walkable non-road terrain!
 * Uses dense walk-over botanical flora (`propsBelowLayer`, zero Y-sort cost!) + 3-tier clustered woods!
 */
function scatterBiomeFoliageAndDetails(
  lc: LevelCanvas,
  worldTx: number,
  worldTy: number,
  opts?: {
    skipTreesRect?: { x0: number; y0: number; x1: number; y1: number };
    allowSwampLilypads?: boolean;
  }
): void {
  const W = lc.w;
  const H = lc.h;

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const tile = lc.get(x, y);
      const wx = worldTx + x;
      const wy = worldTy + y;
      const r = hash2(wx, wy, 701);
      const r2 = hash2(wx, wy, 811);
      const r3 = hash2(wx, wy, 907);

      // 0) Floating Pink-Lotus Lily Pads right ON Murkwood SwampWater ponds!
      if (tile === TileType.SwampWater && opts?.allowSwampLilypads) {
        let adjLandOrDock = false;
        for (let dy = -1; dy <= 1 && !adjLandOrDock; dy++) {
          for (let dx = -1; dx <= 1 && !adjLandOrDock; dx++) {
            const nt = lc.get(x + dx, y + dy);
            if (nt !== TileType.SwampWater) adjLandOrDock = true;
          }
        }
        if (!adjLandOrDock && r < 0.068 && !lc.isDecorOccupied(x, y)) {
          lc.addProp(x + 0.5, y + 0.5, "swamp_lilypads", false);
        }
        continue;
      }

      if (
        tile === TileType.Water ||
        tile === TileType.SwampWater ||
        tile === TileType.Void ||
        tile === TileType.CliffWall ||
        tile === TileType.CaveWall ||
        tile === TileType.WoodWall ||
        tile === TileType.StoneWall ||
        tile === TileType.WoodFloor ||
        tile === TileType.TownPlaza ||
        tile === TileType.CobblePath
      ) {
        continue;
      }

      let nearWater = false;
      let nearSwampWater = false;
      let nearOtherTerrain = false;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nt = lc.get(x + dx, y + dy);
        if (nt === TileType.Water) nearWater = true;
        if (nt === TileType.SwampWater) nearSwampWater = true;
        if (nt !== tile && nt !== TileType.Water && nt !== TileType.SwampWater && nt !== TileType.Void) {
          nearOtherTerrain = true;
        }
      }

      const inNoWildTreeZone =
        opts?.skipTreesRect &&
        wx >= opts.skipTreesRect.x0 &&
        wx <= opts.skipTreesRect.x1 &&
        wy >= opts.skipTreesRect.y0 &&
        wy <= opts.skipTreesRect.y1;

      const groveNoise = fbm(wx, wy, 613);

      // 1) Multi-tier 3-scale Trees, Swamp Willows/Cypresses, Cacti, Ice Crystals & Boulders!
      if (
        !inNoWildTreeZone &&
        !lc.isReserved(x, y, 1) &&
        !lc.isDecorOccupied(x, y) &&
        !lc.hasNearbySolid(x, y, 1) &&
        !lc.hasNearbyProp(x, y, 1.35) &&
        !nearWater &&
        !nearSwampWater
      ) {
        if (tile === TileType.SwampGround) {
          if (groveNoise > 0.34 && r < 0.27) {
            const sk =
              r2 < 0.34
                ? "swamp_willow"
                : r2 < 0.64
                ? "swamp_cypress"
                : r2 < 0.78
                ? "giant_swamp_mushroom"
                : r2 < 0.89
                ? "dead_tree"
                : "dead_sapling";
            lc.addProp(x, y, sk, true, { reservePad: 0 });
            continue;
          } else if (r >= 0.27 && r < 0.305) {
            lc.addProp(x, y, r2 < 0.52 ? "giant_swamp_mushroom" : "tree_stump", true, { reservePad: 0 });
            continue;
          } else if (r >= 0.305 && r < 0.318) {
            lc.addProp(x, y, "slate_boulder", true, { reservePad: 0 });
            continue;
          }
        } else if (tile === TileType.Snow) {
          if (groveNoise > 0.35 && r < 0.26) {
            const snowKind =
              r2 < 0.32
                ? "snow_pine_grand"
                : r2 < 0.66
                ? "snow_pine"
                : r2 < 0.84
                ? "snow_pine_sapling"
                : "frostberry_bush";
            lc.addProp(x, y, snowKind, true, { reservePad: 0 });
            if (
              snowKind === "snow_pine_grand" &&
              r3 < 0.3 &&
              lc.get(x + 1, y + 1) === TileType.Snow &&
              !lc.isReserved(x + 1, y + 1, 0) &&
              !lc.isDecorOccupied(x + 1, y + 1) &&
              !lc.hasNearbyProp(x + 1, y + 1, 1.15)
            ) {
              lc.addProp(x + 1, y + 1, r3 < 0.16 ? "snow_pine_sapling" : "frostberry_bush", true, {
                reservePad: 0,
              });
            }
            continue;
          } else if (wy < 84 && r >= 0.26 && r < 0.282) {
            // Jagged glowing glacial ice crystal spires in the Uncharted Far North Wilds!
            lc.addProp(x, y, "ice_crystal_spire", true, { reservePad: 0 });
            continue;
          } else if (r >= 0.282 && r < 0.3) {
            lc.addProp(x, y, r2 < 0.7 ? "snow_boulder" : "slate_boulder", true, { reservePad: 0 });
            continue;
          }
        } else if (tile === TileType.HighlandRock) {
          if (groveNoise > 0.38 && r < 0.22) {
            const mtnKind =
              r2 < 0.35
                ? "crag_spire"
                : r2 < 0.65
                ? "alpine_pine"
                : r2 < 0.84
                ? "mountain_shrub"
                : "dead_sapling";
            lc.addProp(x, y, mtnKind, true, { reservePad: 0 });
            continue;
          } else if (r >= 0.22 && r < 0.245) {
            lc.addProp(x, y, r2 < 0.65 ? "slate_boulder" : "boulder", true, { reservePad: 0 });
            continue;
          } else if (r >= 0.245 && r < 0.258) {
            lc.addProp(x, y, "rock_cairn", true, { reservePad: 0 });
            continue;
          }
        } else if (tile === TileType.MountainMoss) {
          if (groveNoise > 0.34 && r < 0.29) {
            const mhKind =
              r2 < 0.36
                ? "alpine_pine"
                : r2 < 0.56
                ? "tall_pine"
                : r2 < 0.72
                ? "mountain_shrub"
                : r2 < 0.82
                ? "crag_spire"
                : r2 < 0.92
                ? "birch_tree"
                : "oak_sapling";
            lc.addProp(x, y, mhKind, true, { reservePad: 0 });
            continue;
          } else if (r > 0.972) {
            lc.addProp(x, y, "slate_boulder", true, { reservePad: 0 });
            continue;
          }
        } else if (tile === TileType.Sand) {
          const isDesert = wy >= 296 && wx >= 180;
          if (isDesert && r < 0.088) {
            lc.addProp(
              x,
              y,
              r2 < 0.48 ? "palm_tree" : r2 < 0.88 ? "desert_cactus" : "slate_boulder",
              true,
              { reservePad: 0 }
            );
            continue;
          } else if (!isDesert && r < 0.068) {
            lc.addProp(x, y, r2 < 0.82 ? "palm_tree" : "slate_boulder", true, { reservePad: 0 });
            continue;
          }
        } else if (tile === TileType.WastelandSoil) {
          if (groveNoise > 0.34 && r < 0.21) {
            lc.addProp(x, y, r2 < 0.58 ? "dead_tree" : "dead_sapling", true, { reservePad: 0 });
            continue;
          } else if (r >= 0.21 && r < 0.238) {
            lc.addProp(x, y, "tree_stump", true, { reservePad: 0 });
            continue;
          } else if (r >= 0.238 && r < 0.252) {
            lc.addProp(x, y, "wasteland_bones", true, { reservePad: 0 });
            continue;
          } else if (r >= 0.252 && r < 0.272) {
            lc.addProp(x, y, r2 < 0.65 ? "slate_boulder" : "boulder", true, { reservePad: 0 });
            continue;
          }
        } else if (groveNoise > 0.35 && r < 0.28) {
          const isNorthFoothill = wy < 216;
          let treeKind = "tall_pine";
          if (isNorthFoothill) {
            treeKind =
              r2 < 0.28
                ? "tall_pine"
                : r2 < 0.5
                ? "alpine_pine"
                : r2 < 0.68
                ? "birch_tree"
                : r2 < 0.84
                ? "oak_tree"
                : "oak_sapling";
          } else {
            treeKind =
              r2 < 0.17
                ? "tall_pine"
                : r2 < 0.32
                ? "oak_tree"
                : r2 < 0.44
                ? "oak_sapling"
                : r2 < 0.54
                ? "pine_tree"
                : r2 < 0.64
                ? "birch_tree"
                : r2 < 0.74
                ? "apple_tree"
                : r2 < 0.81
                ? "lemon_tree"
                : r2 < 0.89
                ? "autumn_tree"
                : r2 < 0.95
                ? "flowering_bush"
                : "berry_bush";
          }
          lc.addProp(x, y, treeKind, true, { reservePad: 0 });
          if (
            (treeKind === "tall_pine" || treeKind === "autumn_tree" || treeKind === "oak_tree") &&
            r3 < 0.24 &&
            x + 1 < W - 2 &&
            y + 1 < H - 2 &&
            (lc.get(x + 1, y + 1) === TileType.Grass || lc.get(x + 1, y + 1) === TileType.DirtAutumn) &&
            !lc.isReserved(x + 1, y + 1, 0) &&
            !lc.isDecorOccupied(x + 1, y + 1) &&
            !lc.hasNearbyProp(x + 1, y + 1, 1.15)
          ) {
            lc.addProp(x + 1, y + 1, r3 < 0.14 ? "oak_sapling" : "berry_bush", true, {
              reservePad: 0,
            });
          }
          continue;
        } else if (r > 0.98 && (tile === TileType.DirtAutumn || tile === TileType.Grass)) {
          lc.addProp(x, y, "slate_boulder", true, { reservePad: 0 });
          continue;
        }
      }

      // 2) Ultra-Rich Walk-Over Ground Detailing & Lush Seam Flora (ZERO bare green fields!)
      if (!lc.isReserved(x, y, 0) && !lc.isDecorOccupied(x, y)) {
        if (tile === TileType.SwampGround) {
          if (nearSwampWater && r < 0.34) {
            lc.addProp(x, y, r2 < 0.58 ? "swamp_cattails" : r2 < 0.82 ? "water_reeds" : "swamp_glow_shrooms", false);
          } else if (r < 0.085) lc.addProp(x, y, "swamp_glow_shrooms", false);
          else if (r < 0.16) lc.addProp(x, y, "lush_fern", false);
          else if (r < 0.22) lc.addProp(x, y, "swamp_cattails", false);
          else if (r < 0.28) lc.addProp(x, y, r2 < 0.5 ? "clover_fern" : "leaf_sprigs", false);
          else if (r < 0.33) lc.addProp(x, y, r2 < 0.5 ? "fallen_leaves" : "fallen_leaves_b", false);
          else if (r < 0.365) lc.addProp(x, y, "tan_mushroom", false);
          else if (r < 0.39) lc.addProp(x, y, r2 < 0.5 ? "subtle_stones" : "subtle_stones_b", false);
        } else if (tile === TileType.Grass) {
          if (nearWater && r < 0.24) {
            lc.addProp(x, y, r2 < 0.55 ? "water_reeds" : "swamp_cattails", false);
          } else if (nearOtherTerrain && r < 0.32) {
            lc.addProp(
              x,
              y,
              r2 < 0.38 ? "lush_fern" : r2 < 0.68 ? "meadow_wildflowers_lush" : r2 < 0.86 ? "leaf_sprigs" : "clover_fern",
              false
            );
          } else if (r < 0.068) lc.addProp(x, y, "meadow_wildflowers_lush", false);
          else if (r < 0.125) lc.addProp(x, y, "wildflower", false);
          else if (r < 0.185) lc.addProp(x, y, "lush_fern", false);
          else if (r < 0.24) lc.addProp(x, y, "grass_tuft", false);
          else if (r < 0.285) lc.addProp(x, y, r2 < 0.5 ? "clover_fern" : "leaf_sprigs", false);
          else if (r < 0.325) lc.addProp(x, y, r2 < 0.5 ? "fallen_leaves" : "fallen_leaves_b", false);
          else if (r < 0.338 && !lc.hasNearbySolid(x, y, 1) && !inNoWildTreeZone)
            lc.addProp(x, y, "rose_bush", true, { reservePad: 0 });
          else if (r < 0.352) lc.addProp(x, y, "sunflower", false);
          else if (r < 0.372) lc.addProp(x, y, r2 < 0.5 ? "subtle_stones" : "subtle_stones_b", false);
          else if (r < 0.384) lc.addProp(x, y, "mushroom", false);
        } else if (tile === TileType.DirtAutumn) {
          if (nearWater && r < 0.18) {
            lc.addProp(x, y, r2 < 0.55 ? "water_reeds" : r2 < 0.8 ? "swamp_cattails" : "subtle_stones", false);
          } else if (nearOtherTerrain && r < 0.2) {
            lc.addProp(x, y, r2 < 0.5 ? "dirt_sprouts" : "lush_fern", false);
          } else if (r < 0.07) lc.addProp(x, y, "dirt_sprouts", false);
          else if (r < 0.125) lc.addProp(x, y, r2 < 0.5 ? "fallen_leaves" : "fallen_leaves_b", false);
          else if (r < 0.168) lc.addProp(x, y, r2 < 0.5 ? "subtle_stones" : "subtle_stones_b", false);
          else if (r < 0.205) lc.addProp(x, y, r2 < 0.5 ? "leaf_sprigs" : "lush_fern", false);
          else if (r < 0.222) lc.addProp(x, y, "tan_mushroom", false);
          else if (r < 0.236) lc.addProp(x, y, "mushroom", false);
          else if (r < 0.252) lc.addProp(x, y, "grass_tuft", false);
        } else if (tile === TileType.HighlandRock) {
          if (r < 0.16) lc.addProp(x, y, "stone_rubble", false);
          else if (r < 0.22) lc.addProp(x, y, r2 < 0.5 ? "subtle_stones" : "subtle_stones_b", false);
          else if (nearOtherTerrain && r < 0.28) lc.addProp(x, y, "grass_tuft", false);
        } else if (tile === TileType.MountainMoss) {
          if (nearOtherTerrain && r < 0.22) {
            lc.addProp(x, y, r2 < 0.5 ? "stone_rubble" : "lush_fern", false);
          } else if (r < 0.085) lc.addProp(x, y, "stone_rubble", false);
          else if (r < 0.15) lc.addProp(x, y, r2 < 0.5 ? "lush_fern" : "clover_fern", false);
          else if (r < 0.205) lc.addProp(x, y, "grass_tuft", false);
          else if (r < 0.24) lc.addProp(x, y, r2 < 0.5 ? "subtle_stones" : "subtle_stones_b", false);
          else if (r < 0.258) lc.addProp(x, y, "tan_mushroom", false);
        } else if (tile === TileType.Sand) {
          if (r < 0.22) lc.addProp(x, y, "dune_grass", false);
          else if (r < 0.27) lc.addProp(x, y, r2 < 0.5 ? "subtle_stones" : "subtle_stones_b", false);
          else if (r < 0.29 && nearWater) lc.addProp(x, y, "driftwood_log", false);
        } else if (tile === TileType.Snow) {
          if (r < 0.032) lc.addProp(x, y, "frost_mushroom", false);
          else if (r < 0.068) lc.addProp(x, y, "winter_snowdrop", false);
          else if (r < 0.16) {
            const fpKind =
              r2 < 0.34 ? "snow_footprints" : r2 < 0.67 ? "snow_footprints_b" : "snow_footprints_c";
            lc.addProp(x, y, fpKind, false);
          } else if (r < 0.188) {
            lc.addProp(x, y, r2 < 0.5 ? "subtle_stones" : "stone_rubble", false);
          }
        } else if (tile === TileType.WastelandSoil) {
          if (r < 0.075) lc.addProp(x, y, r2 < 0.5 ? "subtle_stones" : "stone_rubble", false);
          else if (r < 0.115) lc.addProp(x, y, r2 < 0.5 ? "fallen_leaves" : "fallen_leaves_b", false);
          else if (r < 0.135) lc.addProp(x, y, "tan_mushroom", false);
        }
      } else if (
        (tile === TileType.DirtAutumn || tile === TileType.HighlandRock) &&
        !lc.isDecorOccupied(x, y)
      ) {
        if (tile === TileType.DirtAutumn) {
          if (r > 0.935) lc.addProp(x, y, "dirt_sprouts", false);
          else if (r > 0.905) lc.addProp(x, y, r2 < 0.5 ? "subtle_stones" : "subtle_stones_b", false);
        } else if (r > 0.925) {
          lc.addProp(x, y, "stone_rubble", false);
        }
      }
    }
  }
}

// =============================================================================
// 1. VARENDAL CROSSING (Floor 0 | 0, 206 | 150 × 92)
//    ORGANIC, ASYMMETRIC, WALL-FREE CAPITAL CITY + FARMS, WINDMILL, TOWN CREEK & WESTERN HARBOR!
// =============================================================================
function buildVarendalCrossing(): LevelSpec {
  const worldTx = 0;
  const worldTy = 206;
  const W = 150;
  const H = 92;
  const lc = new LevelCanvas(W, H, TileType.Grass);

  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  // Curving organic inner town lanes (ZERO straight gridlines or boxy perimeter walls!)
  const TOWN_LANES: Array<Array<[number, number]>> = [
    // Curved upper avenue: Workshop -> Monastery -> Tavern -> Scholar's Hill
    [
      [40, 240],
      [54, 242],
      [68, 241],
      [82, 244],
      [96, 246],
      [111, 244],
    ],
    // Curved lower avenue: Supply Shed -> Fountain Park -> Guardhouse -> Windmill Farm
    [
      [42, 261],
      [56, 262],
      [74, 266],
      [92, 262],
      [108, 263],
      [123, 267],
    ],
    // Curved Bakery & Market Loop connecting East Ave to South Park
    [
      [82, 253],
      [90, 260],
      [106, 256],
      [114, 256],
    ],
    // Curved North-West Cottage Lane -> North Gatekeeper Cottage
    [
      [56, 242],
      [53, 231],
      [58, 223],
      [71, 221],
    ],
    // Curved Harbor Promenade north & south spurs
    [
      [33, 238],
      [35, 253],
      [34, 268],
      [44, 272],
    ],
  ];

  // 1) Paint Continent Terrain + Town Creek + Organic Winding Streets & Plazas
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const wx = worldTx + x;
      const wy = worldTy + y;
      const n1 = fbm(wx, wy, 17);
      const n2 = fbm(wx, wy, 43);
      const margin = islandLandMargin(wx, wy);

      if (margin <= 0) {
        const islet = offshoreIsletTile(wx, wy);
        lc.set(x, y, islet ?? TileType.Water);
        if (islet === null) lc.reserveRect(x, y, x, y);
        continue;
      }

      let tile = sampleContinentTerrain(wx, wy, margin);

      // Keep Varendal Capital & cozy surrounding orchards lush green meadow grass
      const cityCoreSdf = ellipseSdf(wx, wy, 82, 252, 46, 32);
      if (cityCoreSdf + (n1 - 0.5) * 8 > 0 && tile !== TileType.Water && wx > 36) {
        tile = n2 < 0.14 ? TileType.DirtAutumn : TileType.Grass;
      }

      // Scenic Town Creek & Lily Pond meandering east of Tavern & North of Herbalist (wx≈115..134, wy≈224..242)
      const pondDist = Math.hypot((wx - 122) / 6.2, (wy - 234) / 4.4);
      if (pondDist < 0.92 + (n1 - 0.5) * 0.22) {
        tile = TileType.Water;
      } else if (pondDist < 1.32) {
        tile = TileType.DirtAutumn;
      }

      // Organic curving Highways & Cobblestone Town Lanes
      const dHighway = minWorldRoadDist(wx, wy);
      let dTownLane = Infinity;
      for (const lane of TOWN_LANES) {
        const d = distToPolyline(wx, wy, lane);
        if (d < dTownLane) dTownLane = d;
      }
      const wobble = (n2 - 0.5) * 0.48;
      if (tile !== TileType.Water) {
        if (dTownLane < 1.35 + wobble) {
          tile = TileType.CobblePath;
        } else if (dHighway < 1.38 + wobble) {
          const nearTown = wx >= 30 && wx <= 126 && wy >= 220 && wy <= 284;
          tile = nearTown ? TileType.CobblePath : TileType.DirtAutumn;
        }
      }

      // A) Organic Oval Wishing Well Town Square (heart of Varendal at wx=74, wy=253!)
      const sqDist = Math.hypot((wx - 74) / 8.2, (wy - 253) / 5.8);
      if (sqDist + (n1 - 0.5) * 0.14 < 1.0 && tile !== TileType.Water) {
        tile = TileType.TownPlaza;
      }

      // B) Eastern Market Courtyard (organic rounded cobble plaza around Bakery & Stalls, wx=86..103, wy=247..260)
      const mktDist = Math.hypot((wx - 94) / 8.6, (wy - 253) / 6.2);
      if (mktDist + (n2 - 0.5) * 0.16 < 1.0 && tile !== TileType.Water) {
        tile = TileType.CobblePath;
      }

      // C) South Fountain Garden Plaza (wx=74, wy=268)
      const fntDist = Math.hypot((wx - 74) / 5.4, (wy - 268) / 3.6);
      if (fntDist + (n1 - 0.5) * 0.14 < 1.0 && tile !== TileType.Water) {
        tile = TileType.TownPlaza;
      }

      // D) Curved Western Harbor Quayside Promenade (organic noise-feathered crescent along Varendal Bay!)
      const quaySdf = ellipseSdf(wx, wy, 31, 254, 6.4, 19.5) + (n1 - 0.5) * 2.8;
      if (quaySdf > 0 && margin > 1.8 && tile !== TileType.Water) {
        tile = quaySdf > 2.2 ? TileType.TownPlaza : TileType.CobblePath;
      }

      // E) Golden Wheat Farm Patch dirt beds around the Windmill (wx=117..136, wy=261..276)
      const farmDist = Math.hypot((wx - 127) / 9.2, (wy - 270) / 6.5);
      if (farmDist + (n2 - 0.5) * 0.15 < 1.0 && tile === TileType.Grass) {
        tile = TileType.DirtAutumn;
      }

      lc.set(x, y, tile);

      // Reserve ONLY roads, plazas, water & quays — NEVER blank out the green lawns of town!
      if (
        tile === TileType.Water ||
        tile === TileType.TownPlaza ||
        tile === TileType.CobblePath ||
        dHighway < 1.95 ||
        dTownLane < 1.85
      ) {
        lc.reserveRect(x, y, x, y);
      }
    }
  }

  // 2) 14 VARIED ASYMMETRIC OPEN-WALL ENTERABLE TOWN BUILDINGS (ZERO boxy grid symmetry!)
  // (1) Monastery Chapel of Varendal (stone hall north of Wishing Well Square, open south portal)
  lc.paintOpenWallRoom(lx(65), ly(227), lx(82), ly(238), TileType.StoneWall, TileType.TownPlaza, [
    (x, y) => y === ly(238) && x >= lx(72) && x <= lx(75),
  ]);
  // (2) The Golden Tankard Tavern & Inn (warm timber lodge NE of market, open south & west doors)
  lc.paintOpenWallRoom(lx(91), ly(231), lx(107), ly(241), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(241) && x >= lx(97) && x <= lx(99),
    (x, y) => x === lx(91) && y >= ly(235) && y <= ly(237),
  ]);
  // (3) Varendal Vault & Bank Hall (sturdy stone hall west of Wishing Well Square)
  lc.paintOpenWallRoom(lx(46), ly(245), lx(58), ly(251), TileType.StoneWall, TileType.TownPlaza, [
    (x, y) => y === ly(251) && x >= lx(51) && x <= lx(53),
  ]);
  // (4) Blacksmith & Smeltery Workshop (NW timber forge, open south & east)
  lc.paintOpenWallRoom(lx(44), ly(232), lx(57), ly(240), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(240) && x >= lx(49) && x <= lx(51),
    (x, y) => x === lx(57) && y >= ly(235) && y <= ly(237),
  ]);
  // (5) Artisans' Timber Supply Shed (cozy SW craft shed)
  lc.paintOpenWallRoom(lx(44), ly(255), lx(52), ly(260), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(255) && x >= lx(47) && x <= lx(49),
    (x, y) => x === lx(52) && y >= ly(257) && y <= ly(258),
  ]);
  // (6) Arcane Sanctum & Scriptorium (stone lodge SW of Fountain Park)
  lc.paintOpenWallRoom(lx(51), ly(265), lx(63), ly(273), TileType.StoneWall, TileType.TownPlaza, [
    (x, y) => y === ly(265) && x >= lx(56) && x <= lx(58),
  ]);
  // (7) Guardhouse & Town Armory (stone barracks SE of Market)
  lc.paintOpenWallRoom(lx(95), ly(264), lx(109), ly(272), TileType.StoneWall, TileType.TownPlaza, [
    (x, y) => y === ly(264) && x >= lx(100) && x <= lx(103),
  ]);
  // (8) Village Bakery Open Pavilion (cozy open-front timber courtyard right off the market!)
  lc.paintOpenWallRoom(lx(86), ly(252), lx(94), ly(258), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(252) && x >= lx(88) && x <= lx(92),
    (x, y) => x === lx(94) && y >= ly(254) && y <= ly(256),
  ]);
  // (9) Scholar's Cozy Cottage (tucked north-east behind the Monastery!)
  lc.paintOpenWallRoom(lx(84), ly(223), lx(92), ly(229), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(229) && x >= lx(87) && x <= lx(89),
  ]);
  // (10) Herbalist's Garden Cottage (organic east-edge town house near the Swamp road!)
  lc.paintOpenWallRoom(lx(112), ly(246), lx(120), ly(252), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(252) && x >= lx(115) && x <= lx(117),
  ]);
  // (11) North Gatekeeper's Timber Cottage (warm roadside cottage greeting travelers from Ironpeak!)
  lc.paintOpenWallRoom(lx(51), ly(219), lx(59), ly(225), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => x === lx(59) && y >= ly(221) && y <= ly(223),
  ]);
  // (12) South Orchard Cottage (cozy residential house nestled in the southern apple orchards!)
  lc.paintOpenWallRoom(lx(68), ly(275), lx(77), ly(281), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(275) && x >= lx(71) && x <= lx(73),
  ]);
  // (13) Harbor Master's Cargo Warehouse on the North Quay
  lc.paintOpenWallRoom(lx(27), ly(238), lx(34), ly(244), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => x === lx(27) && y >= ly(240) && y <= ly(242),
    (x, y) => y === ly(244) && x >= lx(30) && x <= lx(31),
  ]);
  // (14) South Harbor Boatwright Shed on the South Quay
  lc.paintOpenWallRoom(lx(27), ly(266), lx(34), ly(272), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(266) && x >= lx(29) && x <= lx(31),
    (x, y) => x === lx(27) && y >= ly(268) && y <= ly(270),
  ]);

  // 3) INTRICATE WESTERN HARBOR — 3 STAGGERED PIERS + 2 MODULAR 3-PIECE GALLEONS!
  for (let wy = 245; wy <= 246; wy++) {
    for (let wx = 12; wx <= 26; wx++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }
  for (let wy = 253; wy <= 256; wy++) {
    for (let wx = 8; wx <= 26; wx++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }
  for (let wy = 262; wy <= 263; wy++) {
    for (let wx = 13; wx <= 26; wx++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }
  // Charming wooden footbridge spanning the scenic Town Pond's south inlet!
  for (let wx = 117; wx <= 126; wx++) {
    lc.set(lx(wx), ly(238), TileType.WoodFloor);
    lc.set(lx(wx), ly(239), TileType.WoodFloor);
    lc.reserveRect(lx(wx), ly(238), lx(wx), ly(239));
  }

  // Docked Modular Caravel #1 (North of Grand Royal Pier — floating cleanly in deep bay water!)
  lc.addProp(lx(10.5), ly(250.5), "ship_bow", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 4 });
  lc.addProp(lx(13.5), ly(250.5), "ship_mid_mast", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 4 });
  lc.addProp(lx(16.5), ly(250.5), "ship_stern_cabin", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 4 });

  // Docked Modular Caravel #2 (South of Grand Royal Pier — floating cleanly in deep bay water!)
  lc.addProp(lx(10.5), ly(259.5), "ship_bow", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 4 });
  lc.addProp(lx(13.5), ly(259.5), "ship_mid_mast", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 4 });
  lc.addProp(lx(16.5), ly(259.5), "ship_stern_cabin", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 4 });

  // Harbor Cranes, Moored Rowboats (strictly on deep open Water!), Cargo Crates & Quay Banners
  lc.addProp(lx(23.5), ly(253.5), "harbor_crane", true, { footprintW: 2, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 3 });
  lc.addProp(lx(21.5), ly(245.5), "harbor_crane", true, { footprintW: 2, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 3 });
  lc.placeWaterBoat(lx(13), ly(241));
  lc.placeWaterBoat(lx(13), ly(267));
  // Harbor Master's Cargo Warehouse Interior (wx: 28..33, wy: 239..243)
  lc.addProp(lx(29.2), ly(239.6), "ale_keg_stand", true, { reservePad: 0 });
  lc.addProp(lx(32.2), ly(239.6), "sack_grain_pile", true, { reservePad: 0 });
  lc.addProp(lx(32.2), ly(242.2), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(28.6), ly(242.4), "bookshelf_desk", true, { reservePad: 0 });
  // South Harbor Boatwright & Carpenter Shed Interior (wx: 28..33, wy: 267..271)
  lc.addProp(lx(32.3), ly(267.9), "tool_rack", true, { reservePad: 0 });
  lc.addProp(lx(31.6), ly(270.2), "woodworking_bench", true, { reservePad: 0 });
  lc.addProp(lx(28.6), ly(270.4), "log_pile", true, { reservePad: 0 });
  // Lively Quay Promenade Dock Cargo & Seating (leaving wide clear path to all 3 piers!)
  lc.addProp(lx(32.8), ly(247.5), "wooden_cart", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(33.2), ly(250.2), "sack_grain_pile", true, { reservePad: 0 });
  lc.addProp(lx(33.2), ly(258.2), "ale_keg_stand", true, { reservePad: 0 });
  lc.addProp(lx(32.8), ly(261.2), "town_bench", true, { reservePad: 0 });
  lc.addProp(lx(26.5), ly(251.5), "town_banner_post", true, { reservePad: 0 });
  lc.addProp(lx(26.5), ly(258.5), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(25.5), ly(256.8), "signpost", true, { label: "Varendal Royal Harbor", reservePad: 0 });

  // 4) FURNISH ALL 14 ORGANIC CAPITAL BUILDINGS, SQUARES, GARDENS & WINDMILL FARM!
  // Grand Wishing Well Square + Player Spawn
  lc.entities.push(makePlayerSpawn(lx(74.5), ly(256.5)));
  lc.addProp(lx(74.5), ly(252.5), "well_shrine", true, { footprintW: 3, footprintH: 2, reservePad: 1, visualPadX: 2, visualPadUp: 2 });
  lc.addProp(lx(68.5), ly(250.5), "notice_board", true, { label: "Varendal Capital Square", reservePad: 0 });
  lc.addProp(lx(68.5), ly(255.8), "town_bench", true, { reservePad: 0 });
  lc.addProp(lx(80.5), ly(255.8), "town_bench", true, { reservePad: 0 });
  lc.addProp(lx(70.5), ly(248.5), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(78.5), ly(248.5), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(66.5), ly(252.8), "town_banner_post", true, { reservePad: 0 });
  lc.addProp(lx(81.5), ly(251.5), "town_banner_post", true, { reservePad: 0 });
  lc.addProp(lx(77.5), ly(257.8), "campfire", true, { reservePad: 0 });

  // Monastery Chapel Interior + Crypt Stairs
  lc.addProp(lx(73.5), ly(230.2), "church_altar", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 2 });
  lc.addProp(lx(73.5), ly(234.5), "woven_rug", false);
  lc.addProp(lx(69.5), ly(233.5), "wooden_pew", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(77.5), ly(233.5), "wooden_pew", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(69.5), ly(236.0), "wooden_pew", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(77.5), ly(236.0), "wooden_pew", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(67.2), ly(229.6), "bookshelf_desk", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(66.5), ly(232.0), "alchemist_shelf", true, { reservePad: 0 });
  lc.addProp(lx(80.0), ly(233.5), "cottage_table_mugs", true, { reservePad: 0 });
  lc.addPortal(lx(78.5), ly(230.5), "stairs_down", "stairs_stone_down", -1, 78.5, 232.3, "Descend to Monastery Crypt");
  lc.addProp(lx(68.5), ly(240.0), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(79.5), ly(240.0), "herb_garden_box", true, { footprintW: 2, reservePad: 0 });

  // Golden Tankard Tavern & Inn + Cellar Stairs (Rich Medieval Tavern Interior!)
  lc.addProp(lx(97.0), ly(233.0), "tavern_bar", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 2 });
  lc.addProp(lx(101.8), ly(232.2), "hearth_fireplace", true, { reservePad: 0 });
  lc.addProp(lx(105.0), ly(232.4), "ale_keg_stand", true, { reservePad: 0 });
  lc.addProp(lx(93.0), ly(232.8), "cozy_bed", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(98.0), ly(236.2), "woven_rug", false);
  lc.addProp(lx(94.0), ly(238.6), "dining_table_feast", true, { reservePad: 0 });
  lc.addProp(lx(101.4), ly(238.6), "cottage_table_mugs", true, { reservePad: 0 });
  lc.addProp(lx(105.0), ly(239.0), "sack_grain_pile", true, { reservePad: 0 });
  lc.addPortal(lx(104.5), ly(235.5), "stairs_down", "stairs_stone_down", -1, 104.5, 237.3, "Descend to Tavern Cellar");
  lc.addProp(lx(102.5), ly(243.0), "signpost", true, { label: "The Golden Tankard Inn", reservePad: 0 });

  // Varendal Vault & Bank Hall
  lc.addProp(lx(49.5), ly(247.5), "bank_chest", true, { label: "Varendal Vault Bank", reservePad: 0 });
  lc.addProp(lx(54.5), ly(247.5), "bank_chest", true, { reservePad: 0 });
  lc.addProp(lx(47.3), ly(247.2), "armor_stand", true, { reservePad: 0 });
  lc.addProp(lx(56.2), ly(247.0), "bookshelf_desk", true, { reservePad: 0 });
  lc.addProp(lx(52.0), ly(248.6), "woven_rug", false);
  lc.addProp(lx(47.8), ly(253.2), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(56.5), ly(253.2), "town_banner_post", true, { reservePad: 0 });

  // Blacksmith & Smeltery Workshop
  lc.addProp(lx(47.0), ly(234.8), "forge_anvil", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(50.5), ly(233.9), "tool_rack", true, { reservePad: 0 });
  lc.addProp(lx(53.5), ly(234.4), "craft_workbench", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(55.5), ly(234.0), "armor_stand", true, { reservePad: 0 });
  lc.addProp(lx(46.2), ly(238.2), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(54.5), ly(238.4), "log_pile", true, { reservePad: 0 });
  lc.addProp(lx(42.5), ly(236.5), "wooden_cart", true, { footprintW: 2, reservePad: 0 });

  // Artisans' Woodworker & Timber Shed
  lc.addProp(lx(45.3), ly(256.8), "tool_rack", true, { reservePad: 0 });
  lc.addProp(lx(46.5), ly(258.6), "woodworking_bench", true, { reservePad: 0 });
  lc.addProp(lx(50.2), ly(258.6), "log_pile", true, { reservePad: 0 });

  // Arcane Sanctum & Apothecary
  lc.addProp(lx(57.0), ly(267.4), "rug_blue_nordic", false);
  lc.addProp(lx(57.0), ly(269.6), "arcane_table", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(53.2), ly(266.8), "bookshelf_desk", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(60.8), ly(266.8), "alchemist_shelf", true, { reservePad: 0 });
  lc.addProp(lx(53.2), ly(270.8), "alchemist_shelf", true, { reservePad: 0 });
  lc.addProp(lx(60.8), ly(270.8), "cave_crystal_prop", true, { reservePad: 0 });
  lc.addProp(lx(57.0), ly(271.5), "cottage_table_mugs", true, { reservePad: 0 });
  lc.addProp(lx(52.5), ly(263.5), "herb_garden_box", true, { footprintW: 2, reservePad: 0 });

  // Village Bakery & Market Plaza (glowing animated bread oven + flour sacks + market feast!)
  lc.addProp(lx(88.5), ly(255.8), "bakery_oven", true, { footprintW: 2, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 2 });
  lc.addProp(lx(92.0), ly(253.6), "cottage_table_mugs", true, { reservePad: 0 });
  lc.addProp(lx(92.0), ly(256.5), "sack_grain_pile", true, { reservePad: 0 });
  lc.addProp(lx(98.5), ly(250.0), "market_stall", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 2 });
  lc.addProp(lx(100.5), ly(256.0), "merchant_wagon", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 2 });
  lc.addProp(lx(93.5), ly(248.5), "wooden_cart", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(86.8), ly(249.5), "herb_garden_box", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(105.5), ly(252.5), "town_banner_post", true, { reservePad: 0 });

  // Guardhouse & Town Armory
  lc.addProp(lx(96.5), ly(266.1), "armor_stand", true, { reservePad: 0 });
  lc.addProp(lx(107.2), ly(266.1), "armor_stand", true, { reservePad: 0 });
  lc.addProp(lx(98.8), ly(266.9), "weapon_rack", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(105.0), ly(266.9), "weapon_rack", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(101.8), ly(267.2), "woven_rug", false);
  lc.addProp(lx(97.8), ly(270.2), "dining_table_feast", true, { reservePad: 0 });
  lc.addProp(lx(102.0), ly(270.2), "bookshelf_desk", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(106.2), ly(270.2), "cozy_bed", true, { reservePad: 0 });
  lc.addProp(lx(107.4), ly(268.0), "ale_keg_stand", true, { reservePad: 0 });
  lc.addProp(lx(96.5), ly(262.2), "town_banner_post", true, { reservePad: 0 });
  lc.addProp(lx(107.5), ly(262.2), "campfire", true, { reservePad: 0 });

  // Cozy Furnished Residential Cottages (Scholar, Herbalist, North Gatekeeper, South Orchard)
  // Scholar's Cottage (wx: 85..91, wy: 224..228)
  lc.addProp(lx(88.0), ly(224.2), "hearth_fireplace", true, { reservePad: 0 });
  lc.addProp(lx(85.5), ly(225.2), "bookshelf_desk", true, { reservePad: 0 });
  lc.addProp(lx(90.3), ly(225.2), "cozy_bed", true, { reservePad: 0 });
  lc.addProp(lx(85.6), ly(227.4), "cottage_table_mugs", true, { reservePad: 0 });
  lc.addProp(lx(88.0), ly(226.6), "woven_rug", false);
  lc.addProp(lx(85.0), ly(230.8), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });

  // Herbalist's Cottage (wx: 113..119, wy: 247..251)
  lc.addProp(lx(116.0), ly(247.2), "alchemist_shelf", true, { reservePad: 0 });
  lc.addProp(lx(113.5), ly(248.2), "cozy_bed", true, { reservePad: 0 });
  lc.addProp(lx(118.4), ly(248.0), "cottage_table_mugs", true, { reservePad: 0 });
  lc.addProp(lx(118.4), ly(250.2), "wooden_wardrobe", true, { reservePad: 0 });
  lc.addProp(lx(116.0), ly(249.4), "woven_rug", false);
  lc.addProp(lx(112.5), ly(254.0), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(121.8), ly(250.5), "herb_garden_box", true, { footprintW: 2, reservePad: 0 });

  // North Gatekeeper's Cottage (wx: 52..58, wy: 220..224)
  lc.addProp(lx(55.2), ly(220.2), "hearth_fireplace", true, { reservePad: 0 });
  lc.addProp(lx(52.5), ly(221.0), "cozy_bed", true, { reservePad: 0 });
  lc.addProp(lx(52.5), ly(223.4), "wooden_wardrobe", true, { reservePad: 0 });
  lc.addProp(lx(55.6), ly(223.5), "cottage_table_mugs", true, { reservePad: 0 });
  lc.addProp(lx(55.4), ly(221.9), "woven_rug", false);
  lc.addProp(lx(52.5), ly(226.8), "log_pile", true, { reservePad: 0 });

  // South Orchard Cottage (wx: 69..76, wy: 276..280)
  lc.addProp(lx(69.6), ly(276.2), "hearth_fireplace", true, { reservePad: 0 });
  lc.addProp(lx(75.2), ly(276.2), "wooden_wardrobe", true, { reservePad: 0 });
  lc.addProp(lx(69.8), ly(279.2), "cozy_bed", true, { reservePad: 0 });
  lc.addProp(lx(74.6), ly(279.2), "dining_table_feast", true, { reservePad: 0 });
  lc.addProp(lx(72.2), ly(277.8), "woven_rug", false);
  lc.addProp(lx(66.2), ly(277.5), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });

  // South Fountain Garden Park
  lc.addProp(lx(74.5), ly(268.2), "stone_fountain", true, { footprintW: 3, footprintH: 2, reservePad: 0, visualPadX: 2, visualPadUp: 2 });
  lc.addProp(lx(69.2), ly(268.5), "town_bench", true, { reservePad: 0 });
  lc.addProp(lx(79.8), ly(268.5), "town_bench", true, { reservePad: 0 });
  lc.addProp(lx(70.5), ly(271.5), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(78.5), ly(271.5), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });

  // ICONIC VILLAGE WINDMILL & GOLDEN WHEAT FARMSTEAD (SE Outskirts of Varendal!)
  lc.addProp(lx(127.5), ly(265.5), "windmill_tower", true, {
    footprintW: 3,
    footprintH: 3,
    reservePad: 1,
    visualPadX: 3,
    visualPadUp: 4,
  });
  lc.addProp(lx(123.5), ly(270.5), "scarecrow", true, { reservePad: 0 });
  lc.addProp(lx(132.5), ly(268.5), "wooden_cart", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(122.0), ly(266.0), "hay_bale", true, { reservePad: 0 });
  lc.addProp(lx(131.0), ly(264.5), "hay_bale", true, { reservePad: 0 });
  lc.addProp(lx(120.0), ly(273.5), "wood_fence_h", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(123.0), ly(273.5), "wood_fence_h", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(130.0), ly(273.5), "wood_fence_h", true, { footprintW: 2, reservePad: 0 });
  // Dense swaying golden wheat field around the windmill & scarecrow (never overlaps fences/scarecrow/windmill!)
  for (let wy = 266; wy <= 275; wy++) {
    for (let wx = 119; wx <= 135; wx++) {
      if (lc.get(lx(wx), ly(wy)) !== TileType.DirtAutumn) continue;
      if (lc.isDecorOccupied(lx(wx), ly(wy)) || lc.hasNearbySolid(lx(wx), ly(wy), 1)) continue;
      if (hash2(wx, wy, 419) < 0.56) {
        lc.addProp(lx(wx), ly(wy), "wheat_patch", false);
      }
    }
  }

  // Helpful Organic Crossroads Signposts (zero clutter!)
  lc.addProp(lx(77.5), ly(222.5), "signpost", true, { label: "North: Ironpeak Crags & Frosthold", reservePad: 0 });
  lc.addProp(lx(125.5), ly(254.5), "signpost", true, { label: "East: Murkwood Poison Swamp", reservePad: 0 });
  lc.addProp(lx(54.5), ly(279.5), "signpost", true, { label: "South-West: Westreach Passage", reservePad: 0 });
  lc.addProp(lx(86.5), ly(283.5), "signpost", true, { label: "South: Ashen Wasteland & Sunspire Dunes", reservePad: 0 });

  // Cozy Asymmetric Lanterns (strictly clearance-checked via addLight — NEVER clips under ANY structure!)
  const townLanterns: Array<[number, number]> = [
    [66.5, 244.5],
    [81.5, 243.5],
    [64.5, 257.5],
    [83.5, 258.5],
    [96.5, 244.5],
    [108.5, 259.5],
    [59.5, 244.5],
    [40.5, 249.5],
    [39.5, 261.5],
    [25.5, 245.5],
    [25.5, 262.5],
    [14.5, 255.0],
    [65.5, 264.5],
    [83.5, 267.5],
    [116.5, 239.5],
    [124.5, 262.5],
    [71.5, 226.5],
    [90.5, 229.5],
  ];
  for (const [tx, ty] of townLanterns) {
    lc.addLight(lx(tx), ly(ty), "lantern", "#ffd27d", 5.8, 0.88, 4.4);
  }
  // Warm Monastery Altar Braziers
  lc.addLight(lx(69.5), ly(229.8), "brazier", "#ff9e3d", 5.2, 0.9, 7.0);
  lc.addLight(lx(77.0), ly(229.8), "brazier", "#ff9e3d", 5.2, 0.9, 7.0);

  // Hand-crafted Town Trees & Orchards INSIDE the green city pockets (so town feels lush & alive!)
  const townTrees: Array<[number, number, string]> = [
    [61, 235, "apple_tree"],
    [62, 240, "oak_sapling"],
    [85, 236, "birch_tree"],
    [87, 241, "autumn_tree"],
    [62, 258, "apple_tree"],
    [65, 262, "flowering_bush"],
    [83, 262, "lemon_tree"],
    [88, 266, "birch_tree"],
    [63, 276, "apple_tree"],
    [80, 276, "lemon_tree"],
    [84, 273, "autumn_tree"],
    [60, 224, "oak_tree"],
    [63, 229, "berry_bush"],
    [109, 236, "willow_tree"],
    [114, 232, "willow_tree"],
    [127, 232, "willow_tree"],
    [110, 258, "apple_tree"],
    [40, 232, "pine_tree"],
    [39, 245, "birch_tree"],
    [39, 265, "oak_tree"],
    [45, 293, "oak_tree"],
    [47, 295, "flowering_bush"],
    [48, 293, "birch_tree"],
  ];
  for (const [tx, ty, kind] of townTrees) {
    if (lc.get(lx(tx), ly(ty)) === TileType.Grass && !lc.isReserved(lx(tx), ly(ty), 0)) {
      lc.addProp(lx(tx), ly(ty), kind, true, { reservePad: 0 });
    }
  }

  // 5) Clean Coastlines + LUSH Foliage & Wildflower Carpet across ALL Heartlands AND Town Green Lawns!
  applyCleanCoastRim(lc, worldTx, worldTy);
  scatterBiomeFoliageAndDetails(lc, worldTx, worldTy, {
    // Only prevent wild dense forest trees from choking the inner city streets; walk-over wildflowers & ferns fill EVERY green town lawn!
    skipTreesRect: { x0: 36, y0: 222, x1: 122, y1: 280 },
  });

  // 6) Beginner Resources & Starter Mobs in outer Heartlands
  for (const [rx, ry, id] of [
    [62, 214, "oak_tree"],
    [98, 218, "oak_tree"],
    [136, 226, "oak_tree"],
    [138, 246, "oak_tree"],
    [140, 278, "oak_tree"],
    [52, 286, "oak_tree"],
    [94, 286, "oak_tree"],
    [106, 212, "copper_vein"],
    [114, 216, "copper_vein"],
    [134, 286, "copper_vein"],
  ] as const) {
    if (lc.get(lx(rx), ly(ry)) === TileType.Grass || lc.get(lx(rx), ly(ry)) === TileType.DirtAutumn) {
      lc.addResource(lx(rx), ly(ry), id);
    }
  }

  for (const [mx, my, id] of [
    [122, 262, "chicken"],
    [134, 264, "chicken"],
    [136, 274, "chicken"],
    [66, 284, "chicken"],
    [82, 286, "chicken"],
    [132, 242, "chicken"],
    [142, 232, "slime"],
    [144, 262, "slime"],
    [44, 282, "slime"],
    [96, 216, "slime"],
    [120, 225, "fishing_spider"],
    [131, 238, "fishing_spider"],
    [140, 216, "baby_seedling"],
    [104, 284, "baby_seedling"],
    [138, 284, "mushroom"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Varendal_Crossing",
    uid: 1,
    iid: "lvl-varendal-crossing",
    zoneName: "Varendal Capital",
    biome: "overworld",
    ambientColor: "#ffffff",
    floor: 0,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 2. MURKWOOD SWAMP (Floor 0 | 150, 206 | 102 × 92)
//    NEW EAST BIOME — POISONOUS ANIMATED GREEN SWAMP PONDS, BOARDWALKS, WILLOWS, LOTUS & TOTEM!
// =============================================================================
function buildMurkwoodSwamp(): LevelSpec {
  const worldTx = 150;
  const worldTy = 206;
  const W = 102;
  const H = 92;
  const lc = new LevelCanvas(W, H, TileType.SwampGround);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  // 5 Organic Winding Bayou Poison Ponds (multi-lobe domain-warped shapes — never sterile ovals!)
  const SWAMP_PONDS: Array<{ cx: number; cy: number; rx: number; ry: number; ang: number }> = [
    { cx: 182, cy: 233, rx: 10.5, ry: 6.4, ang: 0.38 },
    { cx: 191, cy: 238, rx: 6.8, ry: 5.0, ang: -0.4 },
    { cx: 213, cy: 235, rx: 10.2, ry: 6.0, ang: -0.35 },
    { cx: 204, cy: 231, rx: 6.0, ry: 4.5, ang: 0.5 },
    { cx: 194, cy: 258, rx: 12.2, ry: 7.6, ang: -0.18 },
    { cx: 204, cy: 263, rx: 7.4, ry: 5.5, ang: 0.35 },
    { cx: 218, cy: 269, rx: 9.2, ry: 5.8, ang: 0.42 },
    { cx: 175, cy: 274, rx: 9.0, ry: 5.4, ang: 0.28 },
    { cx: 183, cy: 278, rx: 5.8, ry: 4.4, ang: -0.35 },
  ];

  // 1) Paint Western Meadow Transition -> Deep Mossy SwampGround -> Bubbling Poisonous SwampWater Ponds!
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const wx = worldTx + x;
      const wy = worldTy + y;
      const n1 = fbm(wx, wy, 223);
      const n2 = fbm(wx, wy, 251);
      const margin = islandLandMargin(wx, wy);

      if (margin <= 0) {
        const islet = offshoreIsletTile(wx, wy);
        lc.set(x, y, islet ?? TileType.Water);
        if (islet === null) lc.reserveRect(x, y, x, y);
        continue;
      }

      let tile = sampleContinentTerrain(wx, wy, margin);

      // Carve poisonous green animated SwampWater ponds ONLY deep inside dry swamp land (margin >= 7.5)!
      if (margin >= 7.5 && wx >= 164 && wy >= 220 && wy <= 286) {
        let bestSdf = -99;
        const wpx = wx + (n2 - 0.5) * 6.5;
        const wpy = wy + (n1 - 0.5) * 5.8;
        for (const p of SWAMP_PONDS) {
          const sdf = ellipseSdf(wpx, wpy, p.cx, p.cy, p.rx, p.ry, p.ang);
          bestSdf = bestSdf < -50 ? sdf : smax(bestSdf, sdf, 4.5);
        }
        // Leave a dry sacred mossy islet right in the heart of Pond #3 for the Ancient Swamp Totem!
        const totemIslet = ellipseSdf(wx, wy, 194, 258, 3.8, 3.2);
        if (totemIslet > 0) {
          bestSdf = -1.5;
        }
        if (bestSdf > 0) {
          tile = TileType.SwampWater;
        } else if (bestSdf > -3.0) {
          tile = TileType.SwampGround;
        }
      }

      // Winding East Road through the Swamp (becomes sturdy wooden boardwalk over SwampWater!)
      const dRoad = minWorldRoadDist(wx, wy);
      const wobble = (n2 - 0.5) * 0.45;
      if (dRoad < 1.32 + wobble) {
        if (tile === TileType.SwampWater) {
          tile = TileType.WoodFloor;
        } else if (tile !== TileType.Water) {
          tile = TileType.DirtAutumn;
        }
      }

      lc.set(x, y, tile);
      if (tile === TileType.Water || tile === TileType.SwampWater || tile === TileType.WoodFloor || dRoad < 1.85) {
        lc.reserveRect(x, y, x, y);
      }
    }
  }

  // 2) Organic Kinked Wooden Swamp Boardwalks spanning the Poison Ponds + East Expansion Pier!
  const paintBoardwalk = (pts: Array<[number, number]>, overWaterOnly = true) => {
    for (let y = 2; y < H - 2; y++) {
      for (let x = 2; x < W - 2; x++) {
        const wx = worldTx + x;
        const wy = worldTy + y;
        if (distToPolyline(wx, wy, pts) < 1.1) {
          const cur = lc.get(x, y);
          if (!overWaterOnly || cur === TileType.SwampWater) {
            lc.set(x, y, TileType.WoodFloor);
            lc.reserveRect(x, y, x, y);
          }
        }
      }
    }
  };
  paintBoardwalk([[181, 224], [184, 232], [183, 240], [186, 247]], true);
  paintBoardwalk([[193, 249], [194, 254], [194, 256]], false);
  paintBoardwalk([[204, 265], [213, 267], [220, 270], [227, 269]], true);
  // East Murkwood Expansion Sailing Pier (wx=232..244, wy=249..251)
  for (let wy = 249; wy <= 251; wy++) {
    for (let wx = 232; wx <= 244; wx++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }

  // 3) Lore Landmarks, Bubbling Poison Bog Cauldrons & Glowing Totem Sanctuary!
  // Western Glade Transition: Abandoned Woodcutter's Shed (before the swamp deepens!)
  lc.addProp(lx(157.5), ly(234.5), "abandoned_shed", true, {
    footprintW: 3,
    footprintH: 2,
    reservePad: 1,
    visualPadX: 2,
    visualPadUp: 3,
    label: "Abandoned Bog-Watcher's Shed",
  });
  lc.addProp(lx(154.0), ly(236.2), "log_pile", true, { reservePad: 0 });
  lc.addProp(lx(161.2), ly(235.5), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(157.5), ly(238.5), "campfire", true, { reservePad: 0 });

  // Sacred Sunken Swamp Totem Islet (center of Pond #3!)
  lc.addProp(lx(194.5), ly(257.8), "swamp_totem", true, {
    footprintW: 2,
    footprintH: 2,
    reservePad: 0,
    label: "Ancient Idol of Murkwood",
  });
  lc.addProp(lx(192.5), ly(259.0), "giant_swamp_mushroom", true, { reservePad: 0 });
  lc.addProp(lx(196.2), ly(259.0), "swamp_glow_shrooms", false);

  // Bubbling Animated Poison Bog Vents / Cauldrons guaranteed on dry mossy SwampGround right beside toxic ponds!
  let ventsPlaced = 0;
  for (const [vx, vy] of [
    [172.5, 244.5],
    [196.5, 244.5],
    [206.5, 252.5],
    [186.5, 267.5],
    [224.5, 257.5],
    [176.5, 226.5],
    [215.5, 246.5],
    [192.5, 274.5],
  ] as const) {
    if (ventsPlaced >= 6) break;
    // Search immediate 3-tile radius for a dry non-reserved SwampGround pad beside the pond!
    let placed = false;
    for (let rad = 0; rad <= 4 && !placed; rad++) {
      for (let dy = -rad; dy <= rad && !placed; dy++) {
        for (let dx = -rad; dx <= rad && !placed; dx++) {
          const cx = Math.floor(lx(vx)) + dx;
          const cy = Math.floor(ly(vy)) + dy;
          if (
            lc.inBounds(cx, cy) &&
            lc.get(cx, cy) === TileType.SwampGround &&
            !lc.isReserved(cx, cy, 1) &&
            !lc.hasNearbySolid(cx, cy, 1)
          ) {
            lc.addProp(cx + 0.5, cy + 0.5, "poison_bog_vent", true, { footprintW: 2, reservePad: 0 });
            ventsPlaced++;
            placed = true;
          }
        }
      }
    }
  }

  // Moss-Drape Ancient Monolith hidden deep in NE Murkwood
  lc.addProp(lx(222.5), ly(224.5), "ancient_monolith", true, {
    footprintW: 2,
    footprintH: 2,
    reservePad: 1,
    label: "Moss-Bound Bog Monolith",
  });
  lc.addProp(lx(219.5), ly(226.5), "giant_swamp_mushroom", true, { reservePad: 0 });
  lc.addProp(lx(225.5), ly(226.5), "giant_swamp_mushroom", true, { reservePad: 0 });

  // Swamp Boardwalk Lanterns & Pier Signpost
  lc.addProp(lx(165.5), ly(251.5), "signpost", true, { label: "Murkwood Poison Swamp — Watch Your Step", reservePad: 0 });
  lc.addProp(lx(233.5), ly(248.0), "signpost", true, { label: "Murkwood East Pier", reservePad: 0 });
  lc.placeWaterBoat(lx(239), ly(254));
  for (const [tx, ty] of [
    [168.5, 251.5],
    [185.5, 247.5],
    [203.5, 252.5],
    [221.5, 251.5],
    [233.5, 252.5],
  ] as const) {
    lc.addLight(lx(tx), ly(ty), "lantern", "#a8ff78", 5.2, 0.84, 4.6);
  }

  // 4) Clean Mossy Banks + Dense Weeping Willows, Cypresses, Glowing Shrooms, Cattails & Floating Lily Pads!
  applyCleanCoastRim(lc, worldTx, worldTy);
  scatterBiomeFoliageAndDetails(lc, worldTx, worldTy, { allowSwampLilypads: true });

  // 5) Swamp Mobs & Resources
  for (const [rx, ry, id] of [
    [156, 224, "oak_tree"],
    [162, 266, "oak_tree"],
    [176, 222, "copper_vein"],
    [214, 282, "iron_vein"],
  ] as const) {
    if (lc.get(lx(rx), ly(ry)) === TileType.Grass || lc.get(lx(rx), ly(ry)) === TileType.SwampGround) {
      lc.addResource(lx(rx), ly(ry), id);
    }
  }
  for (const [mx, my, id] of [
    [172, 246, "slime"],
    [190, 246, "slime"],
    [204, 246, "slime"],
    [216, 256, "slime"],
    [176, 262, "fishing_spider"],
    [202, 272, "fishing_spider"],
    [224, 242, "fishing_spider"],
    [186, 224, "mushroom"],
    [214, 226, "mushroom"],
    [198, 280, "mushroom"],
    [160, 258, "baby_seedling"],
    [182, 282, "baby_seedling"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Murkwood_Swamp",
    uid: 2,
    iid: "lvl-murkwood-swamp",
    zoneName: "Murkwood Poison Swamp",
    biome: "swamp",
    ambientColor: "#d9ebd4",
    floor: 0,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 3. WESTREACH PASSAGE (Floor 0 | 0, 298 | 92 × 62)
//    SOUTH-WEST FOREST ROADHEAD & FRONTIER WAYSTATION FOR FUTURE SECOND CITY EXPANSION!
// =============================================================================
function buildWestreachPassage(): LevelSpec {
  const worldTx = 0;
  const worldTy = 298;
  const W = 92;
  const H = 62;
  const lc = new LevelCanvas(W, H, TileType.Grass);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const wx = worldTx + x;
      const wy = worldTy + y;
      const n1 = fbm(wx, wy, 409);
      const n2 = fbm(wx, wy, 431);
      const margin = islandLandMargin(wx, wy);

      if (margin <= 0) {
        const islet = offshoreIsletTile(wx, wy);
        lc.set(x, y, islet ?? TileType.Water);
        if (islet === null) lc.reserveRect(x, y, x, y);
        continue;
      }

      let tile = sampleContinentTerrain(wx, wy, margin);

      // Scenic Emerald Forest Pond off the Westreach road
      const pDist = Math.hypot((wx - 70) / 5.4, (wy - 318) / 4.0);
      if (pDist < 0.9 + (n1 - 0.5) * 0.2) tile = TileType.Water;
      else if (pDist < 1.32) tile = TileType.DirtAutumn;

      const dRoad = minWorldRoadDist(wx, wy);
      const wobble = (n2 - 0.5) * 0.45;
      if (tile !== TileType.Water && dRoad < 1.35 + wobble) {
        tile = wy > 316 && wx < 56 ? TileType.CobblePath : TileType.DirtAutumn;
      }

      // Cozy Waystation Caravan Courtyard (wx=42..53, wy=316..325)
      if (Math.hypot((wx - 47.5) / 6.2, (wy - 320.5) / 4.4) < 1.0 && tile !== TileType.Water) {
        tile = TileType.CobblePath;
      }

      lc.set(x, y, tile);
      if (tile === TileType.Water || tile === TileType.CobblePath || dRoad < 1.95) {
        lc.reserveRect(x, y, x, y);
      }
    }
  }

  // Frontier Customs Lodge & Waystation (open-wall stone-and-timber outpost with cozy interior!)
  lc.paintOpenWallRoom(lx(41), ly(310), lx(51), ly(316), TileType.StoneWall, TileType.TownPlaza, [
    (x, y) => y === ly(316) && x >= lx(45) && x <= lx(47),
  ]);
  lc.addProp(lx(46.0), ly(311.2), "hearth_fireplace", true, { reservePad: 0 });
  lc.addProp(lx(42.6), ly(312.0), "bookshelf_desk", true, { reservePad: 0 });
  lc.addProp(lx(49.2), ly(312.0), "weapon_rack", true, { reservePad: 0 });
  lc.addProp(lx(42.8), ly(314.2), "cottage_table_mugs", true, { reservePad: 0 });
  lc.addProp(lx(49.2), ly(314.2), "sack_grain_pile", true, { reservePad: 0 });
  lc.addProp(lx(46.0), ly(313.5), "woven_rug", false);
  lc.addProp(lx(44.5), ly(320.5), "campfire", true, { reservePad: 0 });
  lc.addProp(lx(51.5), ly(320.5), "merchant_wagon", true, { footprintW: 3, footprintH: 2, reservePad: 0 });
  lc.addProp(lx(42.5), ly(323.5), "wooden_cart", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(49.5), ly(317.8), "town_banner_post", true, { reservePad: 0 });
  lc.addProp(lx(41.5), ly(317.8), "flower_garden_bed", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(36.5), ly(328.5), "signpost", true, { label: "Westreach Crossing — Western Timberlands", reservePad: 0 });

  // South-West Coastal Pier
  for (let wy = 332; wy <= 335; wy++) {
    for (let wx = 12; wx <= 27; wx++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }
  lc.addProp(lx(26.5), ly(331.0), "town_banner_post", true, { reservePad: 0 });
  lc.addProp(lx(24.5), ly(332.2), "crates_barrels", true, { reservePad: 0 });
  lc.placeWaterBoat(lx(17), ly(338));

  for (const [tx, ty] of [
    [47.5, 317.5],
    [35.5, 331.5],
    [25.5, 333.5],
    [52.5, 304.5],
  ] as const) {
    lc.addLight(lx(tx), ly(ty), "lantern", "#ffd27d", 5.5, 0.88, 4.5);
  }

  applyCleanCoastRim(lc, worldTx, worldTy);
  scatterBiomeFoliageAndDetails(lc, worldTx, worldTy);

  for (const [rx, ry, id] of [
    [62, 308, "oak_tree"],
    [76, 332, "oak_tree"],
    [32, 314, "copper_vein"],
  ] as const) {
    if (lc.get(lx(rx), ly(ry)) === TileType.Grass || lc.get(lx(rx), ly(ry)) === TileType.DirtAutumn) {
      lc.addResource(lx(rx), ly(ry), id);
    }
  }
  for (const [mx, my, id] of [
    [58, 306, "chicken"],
    [66, 328, "slime"],
    [74, 316, "fishing_spider"],
    [38, 306, "baby_seedling"],
    [56, 334, "mushroom"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Westreach_Passage",
    uid: 3,
    iid: "lvl-westreach-passage",
    zoneName: "Westreach Passage",
    biome: "overworld",
    ambientColor: "#ffffff",
    floor: 0,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 4. ASHEN WASTELAND (Floor 0 | 92, 298 | 92 × 62)
//    GREEN BUFFER -> SCORCHED BADLANDS, GIANT BLEACHED BONES, RUINED TEMPLE & OBSIDIAN SHRINE!
// =============================================================================
function buildAshenWasteland(): LevelSpec {
  const worldTx = 92;
  const worldTy = 298;
  const W = 92;
  const H = 62;
  const lc = new LevelCanvas(W, H, TileType.WastelandSoil);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const wx = worldTx + x;
      const wy = worldTy + y;
      const n1 = fbm(wx, wy, 503);
      const n2 = fbm(wx, wy, 541);
      const margin = islandLandMargin(wx, wy);

      if (margin <= 0) {
        const islet = offshoreIsletTile(wx, wy);
        lc.set(x, y, islet ?? TileType.Water);
        if (islet === null) lc.reserveRect(x, y, x, y);
        continue;
      }

      let tile = sampleContinentTerrain(wx, wy, margin);
      const dRoad = minWorldRoadDist(wx, wy);
      const wobble = (n2 - 0.5) * 0.48;
      if (tile !== TileType.Water && dRoad < 1.32 + wobble) {
        tile = TileType.DirtAutumn;
      }

      // Ruined Temple Flagstone Crossroads (wx=124..136, wy=316..326)
      if (Math.hypot((wx - 130) / 6.5, (wy - 321) / 5.0) + (n1 - 0.5) * 0.15 < 1.0 && tile !== TileType.Water) {
        tile = TileType.CobblePath;
      }

      lc.set(x, y, tile);
      if (tile === TileType.Water || tile === TileType.CobblePath || dRoad < 1.95) {
        lc.reserveRect(x, y, x, y);
      }
    }
  }

  // Ruined Obsidian Temple & Glowing Ember Shrine
  lc.addProp(lx(130.5), ly(319.5), "obsidian_shrine", true, {
    footprintW: 2,
    footprintH: 2,
    reservePad: 1,
    visualPadX: 2,
    visualPadUp: 3,
    label: "Shrine of Cinders",
  });
  for (const [px, py] of [
    [125.5, 317.5],
    [135.5, 317.5],
    [125.5, 324.5],
    [135.5, 324.5],
  ] as const) {
    lc.addProp(lx(px), ly(py), "ruined_pillar", true, { reservePad: 0 });
  }
  lc.addLight(lx(127.5), ly(322.5), "brazier", "#ff6b2b", 5.8, 0.92, 7.2);
  lc.addLight(lx(133.5), ly(322.5), "brazier", "#ff6b2b", 5.8, 0.92, 7.2);

  // Dramatic Giant Bleached Bones Storytelling Clusters!
  for (const [bx, by] of [
    [110.5, 326.5],
    [148.5, 330.5],
    [160.5, 314.5],
  ] as const) {
    if (lc.get(lx(bx), ly(by)) === TileType.WastelandSoil) {
      lc.addProp(lx(bx), ly(by), "wasteland_bones", true, { footprintW: 2, reservePad: 0 });
    }
  }

  // South Ashen Cove Expansion Pier (wx=133..135, wy=342..353)
  for (let wy = 342; wy <= 353; wy++) {
    for (let wx = 133; wx <= 135; wx++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }
  lc.addProp(lx(131.5), ly(343.0), "signpost", true, { label: "Ashen Cove Pier", reservePad: 0 });
  lc.placeWaterBoat(lx(138), ly(349));
  lc.addLight(lx(135.5), ly(343.5), "brazier", "#ff8c38", 5.4, 0.88, 6.8);

  applyCleanCoastRim(lc, worldTx, worldTy);

  // Strictly Validated Scorched Mud Hollows (3×3 pure WastelandSoil pad invariant!)
  for (let y = 4; y < H - 4; y++) {
    for (let x = 4; x < W - 4; x++) {
      if (lc.isReserved(x, y, 1) || lc.isDecorOccupied(x, y)) continue;
      if (hash2(worldTx + x, worldTy + y, 661) >= 0.018) continue;
      let allWaste = true;
      for (let dy = -1; dy <= 1 && allWaste; dy++) {
        for (let dx = -1; dx <= 1 && allWaste; dx++) {
          if (lc.get(x + dx, y + dy) !== TileType.WastelandSoil) allWaste = false;
        }
      }
      if (allWaste) lc.addProp(x, y, "mud_hollow", false);
    }
  }

  scatterBiomeFoliageAndDetails(lc, worldTx, worldTy);

  for (const [rx, ry, id] of [
    [114, 318, "copper_vein"],
    [152, 314, "iron_vein"],
    [144, 336, "iron_vein"],
    [104, 334, "copper_vein"],
  ] as const) {
    if (lc.get(lx(rx), ly(ry)) === TileType.WastelandSoil || lc.get(lx(rx), ly(ry)) === TileType.DirtAutumn) {
      lc.addResource(lx(rx), ly(ry), id);
    }
  }
  for (const [mx, my, id] of [
    [116, 326, "bat"],
    [144, 326, "bat"],
    [158, 328, "bat"],
    [122, 336, "slime"],
    [166, 318, "fishing_spider"],
    [106, 312, "mushroom"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Ashen_Wasteland",
    uid: 4,
    iid: "lvl-ashen-wasteland",
    zoneName: "Ashen Wasteland",
    biome: "wasteland",
    ambientColor: "#f2e5d9",
    floor: 0,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 5. SUNSPIRE DUNES (Floor 0 | 184, 298 | 68 × 62)
//    SOUTH-EAST EXPANDABLE GOLDEN DESERT — PALMS, FLOWERING CACTI, OASIS & SANDSTONE OBELISK!
// =============================================================================
function buildSunspireDunes(): LevelSpec {
  const worldTx = 184;
  const worldTy = 298;
  const W = 68;
  const H = 62;
  const lc = new LevelCanvas(W, H, TileType.Sand);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const wx = worldTx + x;
      const wy = worldTy + y;
      const n1 = fbm(wx, wy, 577);
      const n2 = fbm(wx, wy, 599);
      const margin = islandLandMargin(wx, wy);

      if (margin <= 0) {
        const islet = offshoreIsletTile(wx, wy);
        lc.set(x, y, islet ?? TileType.Water);
        if (islet === null) lc.reserveRect(x, y, x, y);
        continue;
      }

      let tile = sampleContinentTerrain(wx, wy, margin);

      // Sunspire Desert Oasis Lagoon (well inland at wx=204, wy=326!)
      const oDist = Math.hypot((wx - 204) / 4.8, (wy - 326) / 3.6);
      if (oDist < 0.88 + (n1 - 0.5) * 0.2) tile = TileType.Water;
      else if (oDist < 1.35) tile = TileType.Sand;

      const dRoad = minWorldRoadDist(wx, wy);
      const wobble = (n2 - 0.5) * 0.45;
      if (tile !== TileType.Water && dRoad < 1.3 + wobble) {
        tile = TileType.DirtAutumn;
      }

      lc.set(x, y, tile);
      if (tile === TileType.Water || dRoad < 1.85) lc.reserveRect(x, y, x, y);
    }
  }

  // Ancient Sandstone Obelisk Sanctuary + Oasis Camp
  lc.addProp(lx(213.5), ly(314.5), "desert_obelisk", true, {
    footprintW: 2,
    footprintH: 2,
    reservePad: 1,
    visualPadX: 2,
    visualPadUp: 3,
    label: "Sunspire Sandstone Obelisk",
  });
  lc.addProp(lx(209.5), ly(316.5), "ruined_pillar", true, { reservePad: 0 });
  lc.addProp(lx(217.5), ly(316.5), "ruined_pillar", true, { reservePad: 0 });
  lc.addProp(lx(200.5), ly(321.5), "campfire", true, { reservePad: 0 });
  lc.addProp(lx(197.5), ly(322.5), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(211.5), ly(327.5), "palm_tree", true, { reservePad: 0 });
  lc.addProp(lx(198.5), ly(329.5), "palm_tree", true, { reservePad: 0 });
  lc.addProp(lx(220.5), ly(326.5), "desert_cactus", true, { reservePad: 0 });
  lc.addProp(lx(195.5), ly(313.5), "desert_cactus", true, { reservePad: 0 });

  // SE Desert Expansion Sailing Pier (wx=228..241, wy=319..321)
  for (let wy = 319; wy <= 321; wy++) {
    for (let wx = 228; wx <= 241; wx++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }
  lc.addProp(lx(229.5), ly(318.0), "signpost", true, { label: "Sunspire Pier — Golden Coast", reservePad: 0 });
  lc.addLight(lx(229.5), ly(322.5), "lantern", "#ffd27d", 5.5, 0.88, 4.4);
  lc.addLight(lx(211.5), ly(318.0), "brazier", "#ff9e3d", 5.2, 0.88, 6.8);

  applyCleanCoastRim(lc, worldTx, worldTy);
  scatterBiomeFoliageAndDetails(lc, worldTx, worldTy);

  for (const [rx, ry, id] of [
    [194, 334, "copper_vein"],
    [222, 310, "iron_vein"],
  ] as const) {
    if (lc.get(lx(rx), ly(ry)) === TileType.Sand) lc.addResource(lx(rx), ly(ry), id);
  }
  for (const [mx, my, id] of [
    [206, 334, "fishing_spider"],
    [222, 330, "slime"],
    [194, 310, "baby_seedling"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Sunspire_Dunes",
    uid: 5,
    iid: "lvl-sunspire-dunes",
    zoneName: "Sunspire Dunes",
    biome: "desert",
    ambientColor: "#fff8e8",
    floor: 0,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 6. IRONPEAK CRAGS (Floor 0 | 32, 146 | 220 × 60)
//    CURVING NE MOUNTAIN RANGE + REAL SOLID IMPASSABLE MOUNTAIN MASSIF FOR FLOOR +1!
// =============================================================================
function buildIronpeakCrags(): LevelSpec {
  const worldTx = 32;
  const worldTy = 146;
  const W = 220;
  const H = 60;
  const lc = new LevelCanvas(W, H, TileType.HighlandRock);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  // 1) Paint Curving NE Mountain Terrain, Highland Tarn, Mine Clearing & SOLID IMPASSABLE MASSIF!
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const wx = worldTx + x;
      const wy = worldTy + y;
      const n1 = fbm(wx, wy, 619);
      const n2 = fbm(wx, wy, 643);
      const margin = islandLandMargin(wx, wy);

      if (margin <= 0) {
        lc.set(x, y, TileType.Water);
        lc.reserveRect(x, y, x, y);
        continue;
      }

      // REAL SOLID IMPASSABLE MOUNTAIN PEAK DIRECTLY BENEATH `Ironpeak_Summit` (Floor +1)!
      // Players see a towering rocky mountain wall on Floor 0 and CANNOT walk under it!
      if (isSolidMountainMassif(wx, wy)) {
        lc.set(x, y, TileType.CliffWall);
        lc.reserveRect(x, y, x, y);
        continue;
      }

      let tile = sampleContinentTerrain(wx, wy, margin);

      // Highland Glacial Tarn Pond (wx=82, wy=178)
      const tarnDist = Math.hypot((wx - 82) / 6.0, (wy - 178) / 4.2);
      if (tarnDist < 0.88 + (n1 - 0.5) * 0.22) tile = TileType.Water;
      else if (tarnDist < 1.32) tile = TileType.HighlandRock;

      // Winding Mountain Highways & Summit / Mine Spurs
      const dRoad = minWorldRoadDist(wx, wy);
      const wobble = (n2 - 0.5) * 0.45;
      if (tile !== TileType.Water && dRoad < 1.38 + wobble) {
        tile = TileType.HighlandRock;
      }

      // Cobble stone staircase landing pad right against the southern cliff face of the Mountain Massif!
      if (wx >= 157 && wx <= 165 && wy >= 186 && wy <= 190) {
        tile = TileType.CobblePath;
      }

      // Ironpeak Deep Mine Timber Clearing (wx=98..106, wy=171..178)
      if (Math.hypot((wx - 102) / 4.6, (wy - 174.5) / 3.8) < 1.0) {
        tile = TileType.HighlandRock;
      }

      lc.set(x, y, tile);
      if (tile === TileType.Water || tile === TileType.CobblePath || dRoad < 1.95) {
        lc.reserveRect(x, y, x, y);
      }
    }
  }

  // 2) Carve a crisp 3-tile wide entry notch into the southern cliff foot of the Massif so the
  //    ascending stairs physically climb UP into the mountain cliff face!
  for (let wx = 160; wx <= 162; wx++) {
    lc.set(lx(wx), ly(186), TileType.CobblePath);
    lc.set(lx(wx), ly(187), TileType.CobblePath);
    lc.set(lx(wx), ly(188), TileType.CobblePath);
    lc.reserveRect(lx(wx), ly(185), lx(wx), ly(189));
  }

  // Portal UP onto Ironpeak Summit (Floor +1 — physically directly on top of the solid massif!)
  lc.addPortal(
    lx(161.5),
    ly(186.5),
    "stairs_up",
    "stairs_stone_up",
    1,
    161.5,
    183.5,
    "Ascend Ironpeak Summit"
  );
  lc.addProp(lx(157.5), ly(188.5), "signpost", true, { label: "Summit Steps — Ironpeak Peak", reservePad: 0 });
  lc.addLight(lx(158.5), ly(186.5), "brazier", "#ff9e3d", 5.4, 0.9, 6.8);
  lc.addLight(lx(164.5), ly(186.5), "brazier", "#ff9e3d", 5.4, 0.9, 6.8);

  // Portal DOWN into Ironpeak Deep Mine
  lc.addPortal(
    lx(102.5),
    ly(174.5),
    "ladder_down",
    "mine_ladder_down",
    -1,
    102.5,
    176.0,
    "Descend to Ironpeak Deep Mine"
  );
  lc.addProp(lx(99.2), ly(173.0), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(105.5), ly(173.2), "wooden_cart", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(99.5), ly(176.8), "signpost", true, { label: "Ironpeak Deep Mine", reservePad: 0 });
  lc.addLight(lx(104.8), ly(176.5), "brazier", "#ff9e3d", 5.6, 0.9, 7.0);

  // Roadside Mountain Waypoints & Campfire Rest Stop along the curving NE Highway
  lc.addProp(lx(124.5), ly(172.5), "campfire", true, { reservePad: 0 });
  lc.addProp(lx(121.5), ly(171.5), "log_pile", true, { reservePad: 0 });
  lc.addProp(lx(126.5), ly(171.5), "town_bench", true, { reservePad: 0 });
  lc.addProp(lx(135.5), ly(160.5), "signpost", true, { label: "North-East: Frosthold Frontier City", reservePad: 0 });

  for (const [tx, ty] of [
    [94.5, 196.5],
    [112.5, 185.5],
    [134.5, 162.5],
    [148.5, 150.5],
  ] as const) {
    lc.addLight(lx(tx), ly(ty), "lantern", "#ffd27d", 5.4, 0.86, 4.4);
  }

  // Crown the impassable solid mountain massif with dramatic crag spires & snow pines for rich visual silhouette!
  for (let wy = 162; wy <= 183; wy += 4) {
    for (let wx = 148; wx <= 176; wx += 5) {
      if (lc.get(lx(wx), ly(wy)) === TileType.CliffWall && hash2(wx, wy, 773) < 0.45) {
        lc.addProp(lx(wx), ly(wy), hash2(wx, wy, 787) < 0.55 ? "crag_spire" : "alpine_pine", false);
      }
    }
  }

  applyCleanCoastRim(lc, worldTx, worldTy);
  scatterBiomeFoliageAndDetails(lc, worldTx, worldTy);

  for (const [rx, ry, id] of [
    [94, 174, "iron_vein"],
    [114, 168, "iron_vein"],
    [138, 178, "iron_vein"],
    [122, 194, "copper_vein"],
    [186, 176, "iron_vein"],
    [172, 194, "copper_vein"],
    [76, 190, "oak_tree"],
  ] as const) {
    const t = lc.get(lx(rx), ly(ry));
    if (t === TileType.HighlandRock || t === TileType.MountainMoss || t === TileType.DirtAutumn) {
      lc.addResource(lx(rx), ly(ry), id);
    }
  }
  for (const [mx, my, id] of [
    [96, 184, "bat"],
    [116, 164, "bat"],
    [136, 170, "bat"],
    [184, 184, "bat"],
    [88, 178, "fishing_spider"],
    [146, 194, "slime"],
    [176, 192, "mushroom"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Ironpeak_Crags",
    uid: 6,
    iid: "lvl-ironpeak-crags",
    zoneName: "Ironpeak Crags",
    biome: "mountain",
    ambientColor: "#f2f6ff",
    floor: 0,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 7. FROSTHOLD PASS (Floor 0 | 68, 86 | 184 × 60)
//    CURVED NE NORTHERN FRONTIER GATEWAY CITY ("FROSTHOLD") -> PASS THROUGH TO REACH UNCHARTED WILDS!
// =============================================================================
function buildFrostholdPass(): LevelSpec {
  const worldTx = 68;
  const worldTy = 86;
  const W = 184;
  const H = 60;
  const lc = new LevelCanvas(W, H, TileType.Snow);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  const FROSTHOLD_LANES: Array<Array<[number, number]>> = [
    [
      [142, 121],
      [154, 124],
      [165, 117],
      [178, 120],
      [190, 116],
    ],
    [
      [146, 108],
      [158, 105],
      [167, 109],
      [181, 104],
    ],
  ];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const wx = worldTx + x;
      const wy = worldTy + y;
      const n1 = fbm(wx, wy, 727);
      const n2 = fbm(wx, wy, 751);
      const margin = islandLandMargin(wx, wy);

      if (margin <= 0) {
        lc.set(x, y, TileType.Water);
        lc.reserveRect(x, y, x, y);
        continue;
      }

      let tile = sampleContinentTerrain(wx, wy, margin);

      // Natural Western & Eastern Glacial Cliff Ridges funnel travelers RIGHT THROUGH Frosthold City!
      const westRidge = ellipseSdf(wx, wy, 126, 102, 14, 10) + (n1 - 0.5) * 3;
      const eastRidge = ellipseSdf(wx, wy, 202, 100, 12, 9) + (n2 - 0.5) * 3;
      if ((westRidge > 0 || eastRidge > 0) && margin > 4.5) {
        tile = TileType.CliffWall;
      }

      // Winding Snow-Swept Town Streets & Main Highway
      const dRoad = minWorldRoadDist(wx, wy);
      let dLane = Infinity;
      for (const lane of FROSTHOLD_LANES) {
        const d = distToPolyline(wx, wy, lane);
        if (d < dLane) dLane = d;
      }
      const wobble = (n2 - 0.5) * 0.45;
      if (tile !== TileType.Water && tile !== TileType.CliffWall) {
        if (dLane < 1.32 + wobble || dRoad < 1.42 + wobble) {
          tile = TileType.CobblePath;
        }
      }

      // Central Frosthold Hearth & Frozen Well Plaza (wx=165, wy=116)
      if (Math.hypot((wx - 165) / 7.2, (wy - 116) / 5.4) + (n1 - 0.5) * 0.14 < 1.0 && tile !== TileType.Water) {
        tile = TileType.TownPlaza;
      }

      lc.set(x, y, tile);
      if (
        tile === TileType.Water ||
        tile === TileType.CliffWall ||
        tile === TileType.TownPlaza ||
        tile === TileType.CobblePath ||
        dRoad < 1.95 ||
        dLane < 1.85
      ) {
        lc.reserveRect(x, y, x, y);
      }
    }
  }

  // 7 ORGANIC, ASYMMETRIC ENTERABLE NORTHERN FRONTIER BUILDINGS OF FROSTHOLD CITY (Zero mirrored symmetry!)
  // (1) Great Hearth Longhouse & Inn (large rustic timber hall tucked SW of frozen well)
  lc.paintOpenWallRoom(lx(142), ly(111), lx(155), ly(119), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => x === lx(155) && y >= ly(114) && y <= ly(116),
    (x, y) => y === ly(119) && x >= lx(148) && x <= lx(150),
  ]);
  // (2) Frosthold Furrier & Expedition Supply Post (staggered NE of plaza)
  lc.paintOpenWallRoom(lx(174), ly(108), lx(186), ly(115), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => x === lx(174) && y >= ly(110) && y <= ly(112),
    (x, y) => y === ly(115) && x >= lx(179) && x <= lx(181),
  ]);
  // (3) Northern Smithy & Outfitter (angled slightly further south-west)
  lc.paintOpenWallRoom(lx(147), ly(126), lx(158), ly(133), TileType.StoneWall, TileType.TownPlaza, [
    (x, y) => y === ly(126) && x >= lx(151) && x <= lx(153),
  ]);
  // (4) Frosthold Vault & Watch-Post (staggered slightly north-east of the Smithy)
  lc.paintOpenWallRoom(lx(172), ly(122), lx(183), ly(129), TileType.StoneWall, TileType.TownPlaza, [
    (x, y) => y === ly(122) && x >= lx(176) && x <= lx(178),
  ]);
  // (5) Trapper's Cozy Cabin (tucked high up near the west ridge!)
  lc.paintOpenWallRoom(lx(145), ly(98), lx(154), ly(104), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(104) && x >= lx(148) && x <= lx(150),
  ]);
  // (6) Northern Expedition Barracks (closer to the northern pass gate)
  lc.paintOpenWallRoom(lx(178), ly(97), lx(189), ly(103), TileType.StoneWall, TileType.TownPlaza, [
    (x, y) => y === ly(103) && x >= lx(182) && x <= lx(184),
  ]);
  // (7) Frost-Lumberjack's Shed (tucked on the SE approach curve!)
  lc.paintOpenWallRoom(lx(186), ly(123), lx(193), ly(128), TileType.WoodWall, TileType.WoodFloor, [
    (x, y) => y === ly(123) && x >= lx(188) && x <= lx(190),
  ]);

  // North Gateway Outpost Checkpoint leading OUT of Frosthold into the Uncharted Frozen Wilds!
  // Short rugged gate flanking stubs + overhead stone_gate_arch (ZERO lanterns anywhere near its towers!)
  for (let wx = 160; wx <= 164; wx++) lc.set(lx(wx), ly(95), TileType.StoneWall);
  for (let wx = 171; wx <= 175; wx++) lc.set(lx(wx), ly(95), TileType.StoneWall);
  lc.reserveRect(lx(158), ly(92), lx(177), ly(98));
  lc.blockVisualRect(lx(159), ly(91), lx(176), ly(97));
  lc.addProp(lx(167.5), ly(95.5), "stone_gate_arch", false, { visualPadX: 4, visualPadUp: 4, visualPadDown: 2 });
  lc.addProp(lx(160.5), ly(95.5), "watchtower_turret", true, { footprintW: 2, footprintH: 2, reservePad: 1, visualPadX: 3, visualPadUp: 4 });
  lc.addProp(lx(174.5), ly(95.5), "watchtower_turret", true, { footprintW: 2, footprintH: 2, reservePad: 1, visualPadX: 3, visualPadUp: 4 });
  lc.addProp(lx(163.5), ly(92.0), "signpost", true, { label: "North: Frostveil Wilds — Dangerous Frontier", reservePad: 0 });

  // Frosthold Central Frozen Well Square + Warm Hearths + Frost Banners!
  lc.addProp(lx(165.5), ly(116.0), "frozen_well", true, { footprintW: 2, footprintH: 2, reservePad: 1, visualPadX: 2, visualPadUp: 2 });
  lc.addProp(lx(160.5), ly(113.5), "winter_notice_board", true, { label: "Frosthold Frontier City", reservePad: 0 });
  lc.addProp(lx(170.5), ly(114.5), "campfire", true, { reservePad: 0 });
  lc.addProp(lx(160.5), ly(119.5), "frost_banner_post", true, { reservePad: 0 });
  lc.addProp(lx(170.5), ly(119.5), "frost_banner_post", true, { reservePad: 0 });
  lc.addProp(lx(165.5), ly(121.0), "town_bench", true, { reservePad: 0 });

  // Furnish All 7 Asymmetric Frosthold Buildings with Warm Nordic RPG Interiors!
  // (1) Great Hearth Longhouse & Inn (wx: 143..154, wy: 112..118)
  lc.addProp(lx(143.6), ly(112.4), "ale_keg_stand", true, { reservePad: 0 });
  lc.addProp(lx(147.2), ly(112.6), "tavern_bar", true, { footprintW: 3, footprintH: 2, reservePad: 0 });
  lc.addProp(lx(151.6), ly(112.3), "hearth_fireplace", true, { reservePad: 0 });
  lc.addProp(lx(149.2), ly(115.2), "rug_blue_nordic", false);
  lc.addProp(lx(144.8), ly(116.8), "dining_table_feast", true, { reservePad: 0 });
  lc.addProp(lx(152.4), ly(117.0), "cottage_table_mugs", true, { reservePad: 0 });

  // (2) Frosthold Furrier & Outfitter (wx: 175..185, wy: 109..114)
  lc.addProp(lx(177.8), ly(109.4), "fur_rack", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(182.8), ly(109.5), "woodworking_bench", true, { reservePad: 0 });
  lc.addProp(lx(184.2), ly(112.8), "wooden_wardrobe", true, { reservePad: 0 });
  lc.addProp(lx(176.0), ly(113.2), "sack_grain_pile", true, { reservePad: 0 });
  lc.addProp(lx(180.0), ly(111.6), "rug_blue_nordic", false);
  lc.addProp(lx(188.5), ly(111.5), "fur_rack", true, { footprintW: 2, reservePad: 0 });

  // (3) Northern Smithy & Carpenter (wx: 148..157, wy: 127..132)
  lc.addProp(lx(149.2), ly(128.4), "forge_anvil", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(155.4), ly(128.4), "craft_workbench", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(148.8), ly(131.2), "armor_stand", true, { reservePad: 0 });
  lc.addProp(lx(152.2), ly(131.4), "log_pile", true, { reservePad: 0 });
  lc.addProp(lx(155.8), ly(131.2), "tool_rack", true, { reservePad: 0 });

  // (4) Frosthold Vault & Watch-Post (wx: 173..182, wy: 123..128)
  lc.addProp(lx(174.4), ly(124.8), "bank_chest", true, { label: "Frosthold Outpost Vault", reservePad: 0 });
  lc.addProp(lx(180.6), ly(124.2), "weapon_rack", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(174.4), ly(127.2), "bookshelf_desk", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(180.8), ly(127.0), "armor_stand", true, { reservePad: 0 });
  lc.addProp(lx(177.5), ly(125.6), "rug_blue_nordic", false);

  // (5) Trapper's Cozy Cabin (wx: 146..153, wy: 99..103)
  lc.addProp(lx(149.5), ly(99.2), "hearth_fireplace", true, { reservePad: 0 });
  lc.addProp(lx(146.6), ly(100.6), "cozy_bed", true, { reservePad: 0 });
  lc.addProp(lx(152.2), ly(99.5), "wooden_wardrobe", true, { reservePad: 0 });
  lc.addProp(lx(152.0), ly(102.0), "cottage_table_mugs", true, { reservePad: 0 });
  lc.addProp(lx(149.5), ly(101.4), "rug_blue_nordic", false);

  // (6) Northern Expedition Barracks (wx: 179..188, wy: 98..102)
  lc.addProp(lx(183.5), ly(98.6), "hearth_fireplace", true, { reservePad: 0 });
  lc.addProp(lx(180.0), ly(98.8), "weapon_rack", true, { reservePad: 0 });
  lc.addProp(lx(187.2), ly(99.1), "armor_stand", true, { reservePad: 0 });
  lc.addProp(lx(180.0), ly(101.3), "cozy_bed", true, { reservePad: 0 });
  lc.addProp(lx(186.4), ly(101.3), "dining_table_feast", true, { reservePad: 0 });
  lc.addProp(lx(183.5), ly(100.6), "rug_blue_nordic", false);

  // (7) Frost-Lumberjack's Shed (wx: 187..192, wy: 124..127)
  lc.addProp(lx(188.0), ly(126.2), "woodworking_bench", true, { reservePad: 0 });
  lc.addProp(lx(191.2), ly(124.9), "tool_rack", true, { reservePad: 0 });
  lc.addProp(lx(191.2), ly(126.6), "log_pile", true, { reservePad: 0 });

  // Frosthold Arctic Harbor Pier (jutting East into the Fjord!)
  for (let wy = 114; wy <= 116; wy++) {
    for (let wx = 198; wx <= 212; wx++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }
  lc.addProp(lx(200.5), ly(113.0), "signpost", true, { label: "Frosthold Arctic Fjord Pier", reservePad: 0 });
  lc.placeWaterBoat(lx(214), ly(119));
  lc.addProp(lx(197.5), ly(117.8), "crates_barrels", true, { reservePad: 0 });

  // Warm Frosthold Braziers & Banners (placed strictly away from towers/arches!)
  for (const [tx, ty] of [
    [159.5, 123.5],
    [171.5, 123.5],
    [159.5, 108.5],
    [172.5, 108.5],
    [164.5, 134.5],
    [192.5, 117.5],
    [200.5, 117.5],
  ] as const) {
    lc.addLight(lx(tx), ly(ty), "brazier", "#ff9e3d", 5.8, 0.9, 6.8);
  }
  lc.addProp(lx(162.5), ly(134.5), "frost_banner_post", true, { reservePad: 0 });
  lc.addProp(lx(168.5), ly(134.5), "frost_banner_post", true, { reservePad: 0 });

  applyCleanCoastRim(lc, worldTx, worldTy);
  scatterBiomeFoliageAndDetails(lc, worldTx, worldTy, {
    skipTreesRect: { x0: 142, y0: 93, x1: 190, y1: 135 },
  });

  for (const [rx, ry, id] of [
    [136, 126, "pine_tree"],
    [192, 126, "pine_tree"],
    [140, 92, "iron_vein"],
    [192, 94, "iron_vein"],
  ] as const) {
    if (lc.get(lx(rx), ly(ry)) === TileType.Snow) lc.addResource(lx(rx), ly(ry), id);
  }
  for (const [mx, my, id] of [
    [134, 134, "bat"],
    [194, 132, "bat"],
    [140, 116, "slime"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Frosthold_Pass",
    uid: 7,
    iid: "lvl-frosthold-pass",
    zoneName: "Frosthold Frontier City",
    biome: "frosthold",
    ambientColor: "#eef6ff",
    floor: 0,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 8. FROSTVEIL WILDS (Floor 0 | 88, 0 | 164 × 86)
//    VAST UNCHARTED FROZEN NORTH BEYOND FROSTHOLD — ICE CRYSTAL SPIRES, FROZEN SHIPWRECK & MONOLITH!
// =============================================================================
function buildFrostveilWilds(): LevelSpec {
  const worldTx = 88;
  const worldTy = 0;
  const W = 164;
  const H = 86;
  const lc = new LevelCanvas(W, H, TileType.Snow);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const wx = worldTx + x;
      const wy = worldTy + y;
      const n1 = fbm(wx, wy, 821);
      const n2 = fbm(wx, wy, 853);
      const margin = islandLandMargin(wx, wy);

      if (margin <= 0) {
        const islet = offshoreIsletTile(wx, wy);
        lc.set(x, y, islet ?? TileType.Water);
        if (islet === null) lc.reserveRect(x, y, x, y);
        continue;
      }

      let tile = sampleContinentTerrain(wx, wy, margin);

      // Deep Glacial Mirror Lake (well inland at wx=154, wy=48!)
      const lakeDist = Math.hypot((wx - 154) / 8.8, (wy - 48) / 6.2);
      if (lakeDist < 0.9 + (n1 - 0.5) * 0.22) tile = TileType.Water;
      else if (lakeDist < 1.32) tile = TileType.Snow;

      const dRoad = minWorldRoadDist(wx, wy);
      const wobble = (n2 - 0.5) * 0.48;
      if (tile !== TileType.Water && dRoad < 1.32 + wobble) {
        tile = TileType.HighlandRock;
      }

      lc.set(x, y, tile);
      if (tile === TileType.Water || dRoad < 1.9) lc.reserveRect(x, y, x, y);
    }
  }

  // Glacial Mirror Lake Timber Fishing Jetty
  for (let wx = 161; wx <= 167; wx++) {
    for (let wy = 47; wy <= 48; wy++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }

  // Lore Landmark #1: Wreck of the Frostfang (Icebound Viking Shipwreck on NW Frozen Shore!)
  lc.addProp(lx(132.5), ly(58.5), "frozen_shipwreck", true, {
    footprintW: 4,
    footprintH: 2,
    reservePad: 1,
    visualPadX: 3,
    visualPadUp: 3,
    label: "Wreck of the Frostfang",
  });
  lc.addProp(lx(128.5), ly(60.5), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(136.5), ly(60.0), "ice_crystal_spire", true, { reservePad: 0 });

  // Lore Landmark #2: Boreal Ancient Monolith Sanctuary (Far NE Ice Crystal Ring!)
  lc.addProp(lx(192.5), ly(26.5), "ancient_monolith", true, {
    footprintW: 2,
    footprintH: 2,
    reservePad: 1,
    visualPadX: 2,
    visualPadUp: 3,
    label: "Boreal Monolith of Frostveil",
  });
  for (const [cx, cy] of [
    [188.5, 24.5],
    [196.5, 24.5],
    [188.5, 29.5],
    [196.5, 29.5],
    [192.5, 21.5],
  ] as const) {
    lc.addProp(lx(cx), ly(cy), "ice_crystal_spire", true, { reservePad: 0 });
  }

  // Abandoned Frozen Explorer Camp halfway into the wilds
  lc.addProp(lx(181.5), ly(62.5), "campfire", true, { reservePad: 0 });
  lc.addProp(lx(178.5), ly(61.5), "fur_rack", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(184.5), ly(61.8), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(181.5), ly(65.5), "frost_banner_post", true, { reservePad: 0 });

  // Far NE Arctic Expedition Pier (wx=224..236, wy=42..44)
  for (let wy = 42; wy <= 44; wy++) {
    for (let wx = 224; wx <= 236; wx++) {
      lc.set(lx(wx), ly(wy), TileType.WoodFloor);
      lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
    }
  }
  lc.addProp(lx(225.5), ly(41.0), "signpost", true, { label: "Frostveil Harbor Pier", reservePad: 0 });
  lc.addLight(lx(225.5), ly(45.5), "brazier", "#ff9e3d", 5.4, 0.88, 6.8);
  lc.addLight(lx(175.5), ly(44.5), "brazier", "#ff9e3d", 5.2, 0.88, 6.8);

  applyCleanCoastRim(lc, worldTx, worldTy);
  scatterBiomeFoliageAndDetails(lc, worldTx, worldTy);

  for (const [rx, ry, id] of [
    [164, 68, "pine_tree"],
    [198, 56, "pine_tree"],
    [206, 36, "pine_tree"],
    [146, 36, "shadow_crystal_vein"],
    [204, 24, "shadow_crystal_vein"],
    [214, 52, "iron_vein"],
  ] as const) {
    if (lc.get(lx(rx), ly(ry)) === TileType.Snow) lc.addResource(lx(rx), ly(ry), id);
  }
  for (const [mx, my, id] of [
    [168, 72, "bat"],
    [196, 66, "bat"],
    [204, 42, "bat"],
    [146, 62, "fishing_spider"],
    [166, 38, "bat"],
    [186, 34, "bat"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Frostveil_Wilds",
    uid: 8,
    iid: "lvl-frostveil-wilds",
    zoneName: "Frostveil Wilds",
    biome: "snow",
    ambientColor: "#e6f2ff",
    floor: 0,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 9. VARENDAL UNDERGROUND (Floor -1 | 66, 224 | 48 × 26)
//    MONASTERY CRYPT SECRETLY LINKED TO THE GOLDEN TANKARD TAVERN CELLAR!
// =============================================================================
function buildVarendalUnderground(): LevelSpec {
  const worldTx = 66;
  const worldTy = 224;
  const W = 48;
  const H = 26;
  const lc = new LevelCanvas(W, H, TileType.CaveWall);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  const carve = (x0: number, y0: number, x1: number, y1: number, tile: number = TileType.CaveFloor) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        lc.set(lx(x), ly(y), tile);
      }
    }
  };

  // West Chamber: Ancient Monastery Crypt (directly beneath wx=78.5, wy=230.5!)
  carve(70, 228, 84, 241, TileType.CaveFloor);
  carve(75, 229, 80, 239, TileType.CaveRunePath);
  // Secret Connecting Catacomb Tunnel (flickering wall torches & bones!)
  carve(84, 235, 97, 238, TileType.CaveFloor);
  carve(84, 236, 97, 237, TileType.CaveRunePath);
  // East Chamber: Golden Tankard Tavern Ale Cellar (directly beneath wx=104.5, wy=235.5!)
  carve(97, 231, 109, 242, TileType.CaveFloor);
  carve(101, 233, 106, 240, TileType.WoodFloor);

  // Return Stairs UP to Monastery Chapel & Tavern
  lc.addPortal(lx(78.5), ly(230.5), "stairs_up", "stairs_stone_up", 0, 78.5, 232.0, "Ascend to Monastery Chapel");
  lc.addPortal(lx(104.5), ly(235.5), "stairs_up", "stairs_stone_up", 0, 104.5, 237.0, "Ascend to Golden Tankard Tavern");

  // Crypt Relics, Shrine, Bones & Tavern Ale Casks
  lc.addProp(lx(73.5), ly(235.5), "obsidian_shrine", true, { footprintW: 2, footprintH: 2, reservePad: 0, label: "Forgotten Crypt Shrine" });
  lc.addProp(lx(72.5), ly(230.5), "ruined_pillar", true, { reservePad: 0 });
  lc.addProp(lx(81.5), ly(239.5), "ruined_pillar", true, { reservePad: 0 });
  lc.addProp(lx(88.5), ly(235.8), "wasteland_bones", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(99.5), ly(233.2), "ale_keg_stand", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(107.2), ly(233.2), "sack_grain_pile", true, { reservePad: 0 });
  lc.addProp(lx(99.5), ly(240.5), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(106.5), ly(240.5), "bookshelf_desk", true, { footprintW: 2, reservePad: 0 });

  for (const [tx, ty] of [
    [76.0, 230.5],
    [81.5, 231.5],
    [72.5, 239.0],
    [86.5, 235.5],
    [93.5, 235.5],
    [101.5, 233.5],
    [106.5, 237.5],
  ] as const) {
    lc.addLight(lx(tx), ly(ty), "torch", "#ff9e3d", 6.0, 0.96, 7.2);
  }

  for (const [mx, my, id] of [
    [74, 238, "bat"],
    [82, 236, "bat"],
    [91, 237, "bat"],
    [102, 239, "slime"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Varendal_Underground",
    uid: 9,
    iid: "lvl-varendal-underground",
    zoneName: "Varendal Crypt & Cellars",
    biome: "cave",
    ambientColor: "#141a30",
    floor: -1,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 10. IRONPEAK DEEP MINE (Floor -1 | 84, 160 | 40 × 32)
//     4-CHAMBER DARK MINING CAVERN DIRECTLY BENEATH IRONPEAK MINE LADDER!
// =============================================================================
function buildIronpeakMine(): LevelSpec {
  const worldTx = 84;
  const worldTy = 160;
  const W = 40;
  const H = 32;
  const lc = new LevelCanvas(W, H, TileType.CaveWall);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  const carveEllipse = (cx: number, cy: number, rx: number, ry: number, tile: number = TileType.CaveFloor) => {
    for (let wy = Math.floor(cy - ry - 2); wy <= Math.ceil(cy + ry + 2); wy++) {
      for (let wx = Math.floor(cx - rx - 2); wx <= Math.ceil(cx + rx + 2); wx++) {
        if (!lc.inBounds(lx(wx), ly(wy))) continue;
        const n = (fbm(wx, wy, 911) - 0.5) * 0.25;
        if (Math.hypot((wx - cx) / rx, (wy - cy) / ry) < 1.0 + n) {
          lc.set(lx(wx), ly(wy), tile);
        }
      }
    }
  };

  // Entry Chamber (centered around ladder at wx=102.5, wy=174.5)
  carveEllipse(102, 175, 7.2, 5.8);
  // West Iron Seam Chamber
  carveEllipse(92, 174, 5.5, 5.2);
  // North Crystal Grotto
  carveEllipse(103, 166, 7.0, 4.4);
  // East Deep Vault Chamber
  carveEllipse(114, 178, 6.2, 5.4);
  // Wide connecting tunnels
  for (let wx = 94; wx <= 112; wx++) {
    lc.set(lx(wx), ly(174), TileType.CaveRunePath);
    lc.set(lx(wx), ly(175), TileType.CaveFloor);
    lc.set(lx(wx), ly(176), TileType.CaveFloor);
  }
  for (let wy = 167; wy <= 175; wy++) {
    lc.set(lx(102), ly(wy), TileType.CaveRunePath);
    lc.set(lx(103), ly(wy), TileType.CaveFloor);
  }

  // Return Stairs UP to Ironpeak Crags (Floor 0!)
  lc.addPortal(lx(102.5), ly(174.5), "stairs_up", "stairs_stone_up", 0, 102.5, 176.2, "Climb to Ironpeak Crags");

  // Mine Props, Crystals & Braziers
  lc.addProp(lx(99.5), ly(173.0), "crates_barrels", true, { reservePad: 0 });
  lc.addProp(lx(105.5), ly(177.2), "wooden_cart", true, { footprintW: 2, reservePad: 0 });
  lc.addProp(lx(100.0), ly(164.5), "cave_crystal_prop", true, { reservePad: 0 });
  lc.addProp(lx(106.5), ly(165.0), "cave_crystal_prop", true, { reservePad: 0 });

  for (const [tx, ty, kind, col] of [
    [100.5, 176.5, "brazier", "#ff9e3d"],
    [105.0, 173.5, "torch", "#ff9e3d"],
    [92.5, 173.5, "brazier", "#ff9e3d"],
    [113.5, 177.5, "brazier", "#ff9e3d"],
    [103.0, 165.5, "crystal", "#38d9ff"],
  ] as const) {
    lc.addLight(lx(tx), ly(ty), kind, col, 6.2, 0.96, 6.8);
  }

  for (const [rx, ry, id] of [
    [89, 172, "iron_vein"],
    [90, 177, "iron_vein"],
    [116, 175, "iron_vein"],
    [115, 181, "iron_vein"],
    [101, 163, "shadow_crystal_vein"],
    [106, 164, "shadow_crystal_vein"],
  ] as const) {
    lc.addResource(lx(rx), ly(ry), id);
  }

  for (const [mx, my, id] of [
    [93, 175, "bat"],
    [103, 167, "bat"],
    [112, 177, "bat"],
    [116, 179, "bat"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Ironpeak_Mine",
    uid: 10,
    iid: "lvl-ironpeak-mine",
    zoneName: "Ironpeak Deep Mine",
    biome: "cave",
    ambientColor: "#11172c",
    floor: -1,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// 11. IRONPEAK SUMMIT (Floor +1 | 144, 158 | 38 × 30)
//     SITS 1:1 DIRECTLY ON TOP OF THE SOLID IMPASSABLE MOUNTAIN MASSIF ON FLOOR 0!
// =============================================================================
function buildIronpeakSummit(): LevelSpec {
  const worldTx = 144;
  const worldTy = 158;
  const W = 38;
  const H = 30;
  const lc = new LevelCanvas(W, H, TileType.Void);
  const lx = (wx: number) => wx - worldTx;
  const ly = (wy: number) => wy - worldTy;

  // 1) Carve Summit Plateau strictly matching `isSolidMountainMassif(wx, wy)` on Floor 0!
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const wx = worldTx + x;
      const wy = worldTy + y;
      if (!isSolidMountainMassif(wx, wy)) continue;
      const n1 = fbm(wx, wy, 977);
      const isCenter = Math.hypot((wx - 162) / 9.5, (wy - 172) / 7.2) < 1.0;
      const tile = isCenter
        ? n1 > 0.44
          ? TileType.Snow
          : TileType.HighlandRock
        : n1 > 0.56
        ? TileType.Snow
        : TileType.MountainMoss;
      lc.set(x, y, tile);
    }
  }

  // 2) Wrap EVERY plateau tile touching Void (8-neighbor check) in continuous CliffWall precipices!
  const cliffMask = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (lc.get(x, y) === TileType.Void) continue;
      let touchesVoid = false;
      for (let dy = -1; dy <= 1 && !touchesVoid; dy++) {
        for (let dx = -1; dx <= 1 && !touchesVoid; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (lc.get(x + dx, y + dy) === TileType.Void) touchesVoid = true;
        }
      }
      if (touchesVoid) cliffMask[y * W + x] = 1;
    }
  }
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (cliffMask[y * W + x]) {
        lc.set(x, y, TileType.CliffWall);
        lc.reserveRect(x, y, x, y);
      }
    }
  }

  // Organic winding alpine summit path curving gently from southern stairs up to Skycrest Monolith!
  const summitTrail: Array<[number, number]> = [
    [161.5, 185],
    [161.5, 182],
    [164.0, 178],
    [163.5, 174],
    [161.5, 171],
  ];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const t = lc.get(x, y);
      if (t === TileType.Void || t === TileType.CliffWall) continue;
      const wx = worldTx + x;
      const wy = worldTy + y;
      if (distToPolyline(wx, wy, summitTrail) < 1.35 + (fbm(wx, wy, 991) - 0.5) * 0.4) {
        lc.set(x, y, TileType.CobblePath);
        lc.reserveRect(x, y, x, y);
      }
    }
  }
  // Keep direct landing apron around the stairs completely clear & walkable
  for (let wy = 183; wy <= 185; wy++) {
    for (let wx = 160; wx <= 162; wx++) {
      if (lc.get(lx(wx), ly(wy)) !== TileType.Void && lc.get(lx(wx), ly(wy)) !== TileType.CliffWall) {
        lc.set(lx(wx), ly(wy), TileType.CobblePath);
        lc.reserveRect(lx(wx), ly(wy), lx(wx), ly(wy));
      }
    }
  }

  // Return Stairs DOWN to exact base of the Mountain Massif on Floor 0!
  lc.addPortal(lx(161.5), ly(185.0), "stairs_down", "stairs_stone_down", 0, 161.5, 188.0, "Descend to Ironpeak Crags");

  // Skycrest Summit Sanctuary: Ancient Monolith, Shimmering Ice Crystals & Mountaineer Campfire
  lc.addProp(lx(161.5), ly(171.0), "ancient_monolith", true, {
    footprintW: 2,
    footprintH: 2,
    reservePad: 1,
    label: "Skycrest Summit Monolith",
  });
  lc.addProp(lx(157.5), ly(170.5), "ice_crystal_spire", true, { reservePad: 0 });
  lc.addProp(lx(165.5), ly(170.5), "ice_crystal_spire", true, { reservePad: 0 });
  lc.addProp(lx(158.0), ly(178.5), "campfire", true, { reservePad: 0 });
  lc.addProp(lx(165.0), ly(178.5), "frost_banner_post", true, { reservePad: 0 });
  lc.addLight(lx(158.5), ly(183.5), "brazier", "#ff9e3d", 5.2, 0.9, 6.6);
  lc.addLight(lx(164.5), ly(183.5), "brazier", "#ff9e3d", 5.2, 0.9, 6.6);

  scatterBiomeFoliageAndDetails(lc, worldTx, worldTy);

  for (const [rx, ry, id] of [
    [152, 173, "shadow_crystal_vein"],
    [171, 173, "shadow_crystal_vein"],
    [154, 166, "iron_vein"],
    [169, 166, "iron_vein"],
  ] as const) {
    const t = lc.get(lx(rx), ly(ry));
    if (t === TileType.Snow || t === TileType.HighlandRock || t === TileType.MountainMoss) {
      lc.addResource(lx(rx), ly(ry), id);
    }
  }
  for (const [mx, my, id] of [
    [154, 175, "bat"],
    [168, 175, "bat"],
  ] as const) {
    lc.addMonster(lx(mx), ly(my), id);
  }

  return {
    id: "Ironpeak_Summit",
    uid: 11,
    iid: "lvl-ironpeak-summit",
    zoneName: "Ironpeak Summit",
    biome: "snow",
    ambientColor: "#e8f4ff",
    floor: 1,
    worldTx,
    worldTy,
    w: W,
    h: H,
    grid: lc.grid,
    entities: lc.entities,
  };
}

// =============================================================================
// LDTK PROJECT ASSEMBLY
// =============================================================================
function buildLdtkLevelObject(spec: LevelSpec) {
  return {
    identifier: spec.id,
    iid: spec.iid,
    uid: spec.uid,
    worldX: spec.worldTx * TILE,
    worldY: spec.worldTy * TILE,
    worldDepth: spec.floor,
    pxWid: spec.w * TILE,
    pxHei: spec.h * TILE,
    __bgColor: spec.floor < 0 ? "#0d111c" : "#6bc0db",
    bgColor: spec.floor < 0 ? "#0d111c" : "#6bc0db",
    useAutoIdentifier: false,
    bgRelPath: null,
    bgPos: null,
    bgPivotX: 0.5,
    bgPivotY: 0.5,
    __smartColor: "#8fc754",
    __bgPos: null,
    externalRelPath: null,
    fieldInstances: [
      {
        __identifier: "zoneName",
        __type: "String",
        __value: spec.zoneName,
        __tile: null,
        defUid: 201,
        realEditorValues: [],
      },
      {
        __identifier: "biome",
        __type: "String",
        __value: spec.biome,
        __tile: null,
        defUid: 202,
        realEditorValues: [],
      },
      {
        __identifier: "ambientColor",
        __type: "Color",
        __value: spec.ambientColor,
        __tile: null,
        defUid: 203,
        realEditorValues: [],
      },
      {
        __identifier: "floor",
        __type: "Int",
        __value: spec.floor,
        __tile: null,
        defUid: 204,
        realEditorValues: [],
      },
    ],
    layerInstances: [
      {
        __identifier: "Entities",
        __type: "Entities",
        __cWid: spec.w,
        __cHei: spec.h,
        __gridSize: TILE,
        __opacity: 1,
        __pxTotalOffsetX: 0,
        __pxTotalOffsetY: 0,
        __tilesetDefUid: null,
        __tilesetRelPath: null,
        iid: `${spec.iid}-entities`,
        levelId: spec.uid,
        layerDefUid: 2,
        pxOffsetX: 0,
        pxOffsetY: 0,
        visible: true,
        optionalRules: [],
        intGridCsv: [],
        autoLayerTiles: [],
        seed: 42,
        overrideTilesetUid: null,
        gridTiles: [],
        entityInstances: spec.entities,
      },
      {
        __identifier: "Terrain",
        __type: "IntGrid",
        __cWid: spec.w,
        __cHei: spec.h,
        __gridSize: TILE,
        __opacity: 1,
        __pxTotalOffsetX: 0,
        __pxTotalOffsetY: 0,
        __tilesetDefUid: 50,
        __tilesetRelPath: "varendal_terrain_autotiles.png",
        iid: `${spec.iid}-terrain`,
        levelId: spec.uid,
        layerDefUid: 1,
        pxOffsetX: 0,
        pxOffsetY: 0,
        visible: true,
        optionalRules: [],
        intGridCsv: spec.grid,
        autoLayerTiles: [],
        seed: 42,
        overrideTilesetUid: null,
        gridTiles: [],
        entityInstances: [],
      },
    ],
    __neighbours: [],
  };
}

export function generateExpandableVarendalLdtk(ldtkPath: string): {
  levelCount: number;
  totalTiles: number;
  entityCounts: Record<string, number>;
} {
  const existing = JSON.parse(readFileSync(ldtkPath, "utf8")) as Record<string, any>;

  const terrainLayer = (existing.defs?.layers ?? []).find(
    (l: Record<string, unknown>) => l.identifier === "Terrain"
  );
  if (terrainLayer && Array.isArray(terrainLayer.intGridValues)) {
    const newVals = [
      { value: 13, identifier: "WastelandSoil", color: "#6b5548", tile: null, groupUid: 0 },
      { value: 14, identifier: "Sand", color: "#e2be78", tile: null, groupUid: 0 },
      { value: 15, identifier: "TownPlaza", color: "#a8a193", tile: null, groupUid: 0 },
      { value: 16, identifier: "WoodFloor", color: "#a67549", tile: null, groupUid: 0 },
      { value: 17, identifier: "WoodWall", color: "#6e452a", tile: null, groupUid: 0 },
      { value: 18, identifier: "StoneWall", color: "#787c87", tile: null, groupUid: 0 },
      { value: 19, identifier: "HighlandRock", color: "#777e8a", tile: null, groupUid: 0 },
      { value: 20, identifier: "MountainMoss", color: "#6f8953", tile: null, groupUid: 0 },
      { value: 21, identifier: "SwampGround", color: "#485936", tile: null, groupUid: 0 },
      { value: 22, identifier: "SwampWater", color: "#2a6139", tile: null, groupUid: 0 },
    ];
    for (const nv of newVals) {
      const idx = terrainLayer.intGridValues.findIndex(
        (v: Record<string, unknown>) => v.value === nv.value
      );
      if (idx >= 0) terrainLayer.intGridValues[idx] = nv;
      else terrainLayer.intGridValues.push(nv);
    }
  }

  entCounter = 1;
  const specs = [
    // Floor 0 — Sprawling Curved Ocean-Bounded Continent (8 Rich Biomes!)
    buildVarendalCrossing(),
    buildMurkwoodSwamp(),
    buildWestreachPassage(),
    buildAshenWasteland(),
    buildSunspireDunes(),
    buildIronpeakCrags(),
    buildFrostholdPass(),
    buildFrostveilWilds(),
    // Floor -1 — Underground Crypt, Cellars & Deep Mountain Mine
    buildVarendalUnderground(),
    buildIronpeakMine(),
    // Floor +1 — Elevated Mountain Peak Plateau sitting 1:1 on top of the solid Ironpeak Massif!
    buildIronpeakSummit(),
  ];

  existing.levels = specs.map(buildLdtkLevelObject);

  writeFileSync(ldtkPath, JSON.stringify(existing, null, 2) + "\n", "utf8");

  const entityCounts: Record<string, number> = {};
  let totalTiles = 0;
  for (const s of specs) {
    totalTiles += s.w * s.h;
    for (const e of s.entities) {
      const k = String(e.__identifier ?? "Unknown");
      entityCounts[k] = (entityCounts[k] ?? 0) + 1;
    }
  }

  return { levelCount: specs.length, totalTiles, entityCounts };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const contentRoot = resolve(process.cwd(), "../../content");
  const ldtkPath = resolve(contentRoot, "world/varendal.ldtk");
  const out = generateExpandableVarendalLdtk(ldtkPath);
  console.log("[buildVarendalWorld]", JSON.stringify(out));
  const wa = JSON.parse(readFileSync(resolve(contentRoot, "world/world-assets.json"), "utf8"));
  const auto = rebuildLdtkAutoLayer({ contentRoot, worldAssets: wa.assets });
  console.log("[rebuildLdtkAutoLayer]", JSON.stringify(auto));
}
