import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_TERRAIN_BLEND_RULES,
  renderAutoBorderedTile,
  renderAutoBorderPiece,
  TILE_SIZE,
  TileType,
  type TerrainBlendRule,
  type TileRgba,
} from "./index.js";

function solidTile(r: number, g: number, b: number): TileRgba {
  const data = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
  for (let i = 0; i < TILE_SIZE * TILE_SIZE; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return { width: TILE_SIZE, height: TILE_SIZE, data };
}

test("Continuous organic terrain blender feathers Grass seamlessly into Dirt with zero seam discontinuities", () => {
  const tileVariants = new Map<number, TileRgba[]>([
    [TileType.Grass, [solidTile(80, 160, 60)]],
    [TileType.DirtAutumn, [solidTile(155, 108, 76)]],
  ]);
  const rules = new Map<number, TerrainBlendRule>(
    Object.values(DEFAULT_TERRAIN_BLEND_RULES).map((r) => [r.tileId, r])
  );

  // Grid: row 0 = Grass, row 1 = Dirt
  const getTile = (_tx: number, ty: number) =>
    ty <= 0 ? TileType.Grass : TileType.DirtAutumn;

  // Dirt tile at (5, 1) has Grass to the North -> top edge receives green grass feathering, bottom stays pure dirt!
  const dirtTile = renderAutoBorderedTile({ tx: 5, ty: 1, getTile, tileVariants, rules });
  let topGreenCount = 0;
  for (let x = 0; x < TILE_SIZE; x++) {
    const r = dirtTile.data[(0 * TILE_SIZE + x) * 4]!;
    const g = dirtTile.data[(0 * TILE_SIZE + x) * 4 + 1]!;
    if (g > r + 15) topGreenCount++;
  }
  const bottomPxR = dirtTile.data[(15 * TILE_SIZE + 8) * 4]!;
  assert.ok(topGreenCount >= 6, `expected lush green grass overhang along top of dirt tile, got ${topGreenCount}/16`);
  assert.ok(
    Math.abs(bottomPxR - 155) <= 15,
    `bottom of dirt tile should stay warm autumn dirt (with organic tonal dappling), got R=${bottomPxR}`
  );

  // Grass tile at (5, 0) has Dirt to the South -> upper half stays lush green Grass (with organic tonal dappling)!
  const grassTile = renderAutoBorderedTile({ tx: 5, ty: 0, getTile, tileVariants, rules });
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const idx = (y * TILE_SIZE + x) * 4;
      assert.ok(Math.abs(grassTile.data[idx]! - 80) <= 10);
      assert.ok(Math.abs(grassTile.data[idx + 1]! - 160) <= 16);
      assert.ok(Math.abs(grassTile.data[idx + 2]! - 60) <= 8);
    }
  }
});

test("Continuous organic corner rounding eliminates detached islands along diagonal Snow/Dirt borders", () => {
  const tileVariants = new Map<number, TileRgba[]>([
    [TileType.Snow, [solidTile(245, 249, 254)]],
    [TileType.DirtAutumn, [solidTile(140, 99, 77)]],
  ]);
  const rules = new Map<number, TerrainBlendRule>(
    Object.values(DEFAULT_TERRAIN_BLEND_RULES).map((r) => [r.tileId, r])
  );
  // Diagonal staircase: Snow wherever x + y >= 4, Dirt elsewhere
  const getTile = (tx: number, ty: number) =>
    tx + ty >= 4 ? TileType.Snow : TileType.DirtAutumn;

  // Center of pure interior Snow tile (4, 4) stays 100% pure white snow
  const interiorSnow = renderAutoBorderedTile({ tx: 4, ty: 4, getTile, tileVariants, rules });
  assert.equal(interiorSnow.data[(8 * TILE_SIZE + 8) * 4], 245);

  // Convex Snow corner at (2, 2) has Dirt on N=(2,1) & W=(1,2): its NW pixel (0,0) blends to Dirt
  // while its SE interior (12,12) stays crisp white Snow!
  const cornerSnow = renderAutoBorderedTile({ tx: 2, ty: 2, getTile, tileVariants, rules });
  const nwR = cornerSnow.data[0]!;
  const seR = cornerSnow.data[(12 * TILE_SIZE + 12) * 4]!;
  assert.ok(nwR < 180, `expected NW corner of protruding snow tile to round smoothly into dirt, got R=${nwR}`);
  assert.ok(seR >= 220, `expected SE interior of snow tile to remain bright white snow, got R=${seR}`);
});

test("Water tile next to northern Grass renders a recessed 3/4 shoreline bank overlay", () => {
  const tileVariants = new Map<number, TileRgba[]>([
    [TileType.Grass, [solidTile(80, 160, 60)]],
    [TileType.Water, [solidTile(38, 104, 168)]],
  ]);
  const rules = new Map<number, TerrainBlendRule>(
    Object.values(DEFAULT_TERRAIN_BLEND_RULES).map((r) => [r.tileId, r])
  );
  const getTile = (_tx: number, ty: number) => (ty <= 0 ? TileType.Grass : TileType.Water);

  const overlay = renderAutoBorderedTile({
    tx: 2,
    ty: 1,
    getTile,
    tileVariants,
    rules,
    overlayOnly: true,
  });

  // Top rows have opaque grass overhang + earthen bank, deep bottom stays completely transparent
  assert.equal(overlay.data[(0 * TILE_SIZE + 4) * 4 + 3], 255);
  assert.equal(overlay.data[(14 * TILE_SIZE + 4) * 4 + 3], 0);
});

test("Standalone 12-piece LDtk border overlays preserve transparent interiors and opaque edges", () => {
  const grass = solidTile(86, 131, 60);
  const pieceN = renderAutoBorderPiece(grass, "turf", "N");
  const pieceInnerNW = renderAutoBorderPiece(grass, "turf", "innerNW");
  const pieceOuterSE = renderAutoBorderPiece(grass, "turf", "outerSE");

  // North piece: top opaque, bottom transparent
  assert.equal(pieceN.data[(0 * TILE_SIZE + 8) * 4 + 3], 255);
  assert.equal(pieceN.data[(15 * TILE_SIZE + 8) * 4 + 3], 0);
  // Inner NW fillet fills deeper at (3,3) than pure N edge
  assert.equal(pieceInnerNW.data[(3 * TILE_SIZE + 3) * 4 + 3], 255);
  // Outer SE corner has opaque pixel at (15,15) and transparent at (0,0)
  assert.equal(pieceOuterSE.data[(15 * TILE_SIZE + 15) * 4 + 3], 255);
  assert.equal(pieceOuterSE.data[(0 * TILE_SIZE + 0) * 4 + 3], 0);
});
