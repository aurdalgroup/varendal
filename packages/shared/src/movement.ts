import {
  PLAYER_BASE_SPEED,
  PLAYER_COLLISION_RADIUS,
  PLAYER_SPEED_BUFF_MULT,
} from "./constants.js";
import type { CompiledWorld } from "./ldtk.js";

export interface StepPositionResult {
  x: number;
  y: number;
  moved: boolean;
}

/**
 * Shared directional movement with smooth wall-sliding against LDtk tiles & props.
 * Used identically by both the 10 Hz authoritative server and 60 FPS client prediction
 * so local movement feels instant and matches server reconciliation cleanly.
 */
export function stepPlayerPosition(
  world: CompiledWorld,
  x: number,
  y: number,
  moveX: number,
  moveY: number,
  dtSec: number,
  hasSpeedBuff: boolean,
  floor = 0
): StepPositionResult {
  const mag = Math.hypot(moveX, moveY);
  if (mag < 0.05 || dtSec <= 0) {
    return { x, y, moved: false };
  }

  const nx = mag > 1 ? moveX / mag : moveX;
  const ny = mag > 1 ? moveY / mag : moveY;
  const speed = PLAYER_BASE_SPEED * (hasSpeedBuff ? PLAYER_SPEED_BUFF_MULT : 1);
  const dx = nx * speed * dtSec;
  const dy = ny * speed * dtSec;

  const targetX = x + dx;
  const targetY = y + dy;

  if (world.isPosWalkable(targetX, targetY, PLAYER_COLLISION_RADIUS, floor)) {
    return { x: targetX, y: targetY, moved: true };
  }

  let outX = x;
  let outY = y;
  if (world.isPosWalkable(targetX, y, PLAYER_COLLISION_RADIUS, floor)) {
    outX = targetX;
  }
  if (world.isPosWalkable(outX, targetY, PLAYER_COLLISION_RADIUS, floor)) {
    outY = targetY;
  }

  return {
    x: outX,
    y: outY,
    moved: Math.abs(outX - x) > 1e-5 || Math.abs(outY - y) > 1e-5,
  };
}
