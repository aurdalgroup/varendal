import test from "node:test";
import assert from "node:assert/strict";
import { compileLdtkWorld, findPathAStar, isWithinMeleeAoE, levelFromXp, TileType, xpForLevel } from "./index.js";

test("A* pathfinding routes around obstacles without cutting corners", () => {
  // 7x7 open floor with a wall barrier at x=3, y=1..5
  const grid = new Array<number>(49).fill(TileType.Grass);
  for (let y = 1; y <= 5; y++) {
    grid[y * 7 + 3] = TileType.CliffWall;
  }

  const world = compileLdtkWorld({
    jsonVersion: "1.5.3",
    worldLayout: "Free",
    defaultGridSize: 16,
    levels: [
      {
        identifier: "test",
        iid: "lv-1",
        worldX: 0,
        worldY: 0,
        pxWid: 7 * 16,
        pxHei: 7 * 16,
        fieldInstances: [],
        layerInstances: [
          {
            __identifier: "Terrain",
            __type: "IntGrid",
            __cWid: 7,
            __cHei: 7,
            __gridSize: 16,
            intGridCsv: grid,
            entityInstances: [],
          },
        ],
      },
    ],
  });

  const path = findPathAStar(world, 1.5, 3.5, 5.5, 3.5);
  assert.ok(path.length > 0, "Expected path around wall");
  for (const step of path) {
    assert.ok(world.isTileWalkable(Math.floor(step.x), Math.floor(step.y)), "Every waypoint must be walkable");
  }
  const end = path[path.length - 1]!;
  assert.equal(Math.floor(end.x), 5);
  assert.equal(Math.floor(end.y), 3);
});

test("Combat XP curve and melee AoE check work consistently", () => {
  assert.equal(levelFromXp(0), 1);
  assert.equal(levelFromXp(xpForLevel(10)), 10);
  assert.equal(levelFromXp(xpForLevel(50)), 50);
  assert.equal(isWithinMeleeAoE(10, 10, 11.4, 11.2, 2.05), true);
  assert.equal(isWithinMeleeAoE(10, 10, 13.0, 10.0, 2.05), false);
});
