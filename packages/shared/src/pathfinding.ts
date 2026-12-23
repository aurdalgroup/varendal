import type { CompiledWorld } from "./ldtk.js";

export interface GridPoint {
  x: number;
  y: number;
}

const NEIGHBORS: ReadonlyArray<[number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 1.414],
  [-1, 1, 1.414],
  [1, -1, 1.414],
  [-1, -1, 1.414],
];

/**
 * Server-side bounded A* pathfinder for aggroed monsters chasing players around
 * trees, boulders, cave pillars, and cliff walls without corner cutting.
 */
export function findPathAStar(
  world: CompiledWorld,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  maxIterations = 240,
  floor = 0
): GridPoint[] {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  const gx = Math.floor(goalX);
  const gy = Math.floor(goalY);

  if (sx === gx && sy === gy) return [];
  if (!world.isTileWalkable(gx, gy, floor)) return [];

  const key = (x: number, y: number) => `${x},${y}`;
  const startKey = key(sx, sy);
  const goalKey = key(gx, gy);

  const gScore = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, GridPoint>();
  const closed = new Set<string>();

  interface OpenNode {
    x: number;
    y: number;
    k: string;
    f: number;
  }

  const heuristic = (x: number, y: number) => {
    const dx = Math.abs(x - gx);
    const dy = Math.abs(y - gy);
    return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
  };

  const open: OpenNode[] = [{ x: sx, y: sy, k: startKey, f: heuristic(sx, sy) }];
  let bestFallback: OpenNode = open[0]!;
  let bestFallbackDist = heuristic(sx, sy);

  let iterations = 0;

  while (open.length > 0 && iterations < maxIterations) {
    iterations++;
    // Pop lowest f node
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i]!.f < open[bestIdx]!.f) bestIdx = i;
    }
    const current = open.splice(bestIdx, 1)[0]!;

    if (current.k === goalKey) {
      return reconstructPath(cameFrom, { x: gx, y: gy });
    }

    closed.add(current.k);
    const curH = heuristic(current.x, current.y);
    if (curH < bestFallbackDist) {
      bestFallbackDist = curH;
      bestFallback = current;
    }

    const curG = gScore.get(current.k) ?? Infinity;

    for (const [dx, dy, cost] of NEIGHBORS) {
      const nx = current.x + dx;
      const ny = current.y + dy;
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      if (!world.isTileWalkable(nx, ny, floor)) continue;

      // Prevent diagonal corner cutting around solid walls/trees
      if (dx !== 0 && dy !== 0) {
        if (
          !world.isTileWalkable(current.x + dx, current.y, floor) ||
          !world.isTileWalkable(current.x, current.y + dy, floor)
        ) {
          continue;
        }
      }

      const tentativeG = curG + cost;
      const prevG = gScore.get(nk);
      if (prevG === undefined || tentativeG < prevG) {
        cameFrom.set(nk, { x: current.x, y: current.y });
        gScore.set(nk, tentativeG);
        const f = tentativeG + heuristic(nx, ny);
        const existing = open.find((n) => n.k === nk);
        if (existing) {
          existing.f = f;
        } else {
          open.push({ x: nx, y: ny, k: nk, f });
        }
      }
    }
  }

  // Return partial best path if budget reached so mob still advances around obstacle
  if (bestFallback.k !== startKey) {
    return reconstructPath(cameFrom, { x: bestFallback.x, y: bestFallback.y });
  }
  return [];
}

function reconstructPath(cameFrom: Map<string, GridPoint>, end: GridPoint): GridPoint[] {
  const path: GridPoint[] = [{ x: end.x + 0.5, y: end.y + 0.5 }];
  let cur: GridPoint | undefined = end;
  while (cur) {
    const prev = cameFrom.get(`${cur.x},${cur.y}`);
    if (!prev) break;
    path.push({ x: prev.x + 0.5, y: prev.y + 0.5 });
    cur = prev;
  }
  path.reverse();
  // Drop starting tile
  if (path.length > 0) path.shift();
  return path;
}
