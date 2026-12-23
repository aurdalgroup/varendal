import type { XpLevelEntry, XpTableFile } from "@varendal/content-schema";
import { MELEE_RANGE_TILES } from "./constants.js";

/**
 * Exact Curse of Aros Wiki Total Experience table (Levels 1-69 verbatim from CoA Wiki PDF).
 * Levels 70-120 extend via CoA's exact 2^(1/5) (~1.148698355x per level, doubling every 5 levels) curve.
 */
const COA_WIKI_TOTAL_XP_1_TO_69: readonly number[] = [
  0, // Lv 1
  46, // Lv 2
  99, // Lv 3
  159, // Lv 4
  229, // Lv 5
  309, // Lv 6
  401, // Lv 7
  507, // Lv 8
  628, // Lv 9
  768, // Lv 10
  928, // Lv 11
  1112, // Lv 12
  1324, // Lv 13
  1567, // Lv 14
  1847, // Lv 15
  2168, // Lv 16
  2537, // Lv 17
  2961, // Lv 18
  3448, // Lv 19
  4008, // Lv 20
  4651, // Lv 21
  5389, // Lv 22
  6237, // Lv 23
  7212, // Lv 24
  8332, // Lv 25
  9618, // Lv 26
  11095, // Lv 27
  12792, // Lv 28
  14742, // Lv 29
  16982, // Lv 30
  19555, // Lv 31
  22510, // Lv 32
  25905, // Lv 33
  29805, // Lv 34
  34285, // Lv 35
  39431, // Lv 36
  45342, // Lv 37
  52132, // Lv 38
  59932, // Lv 39
  68892, // Lv 40
  79184, // Lv 41
  91006, // Lv 42
  104586, // Lv 43
  120186, // Lv 44
  138106, // Lv 45
  158690, // Lv 46
  182335, // Lv 47
  209496, // Lv 48
  240696, // Lv 49
  276536, // Lv 50
  317705, // Lv 51
  364996, // Lv 52
  419319, // Lv 53
  481720, // Lv 54
  553400, // Lv 55
  635738, // Lv 56
  730320, // Lv 57
  838966, // Lv 58
  963768, // Lv 59
  1107128, // Lv 60
  1271805, // Lv 61
  1460969, // Lv 62
  1678262, // Lv 63
  1927866, // Lv 64
  2214586, // Lv 65
  2543940, // Lv 66
  2922269, // Lv 67
  3356855, // Lv 68
  3856063, // Lv 69
];

/** Generates a complete 1..maxLevel CoA XP curve (exact wiki values 1-69, 2^(1/5) extension 70-120) */
export function buildDefaultCoaXpTable(
  maxLevel = 120,
  scaleMultiplier = 1.0,
  doublingInterval = 5
): XpTableFile {
  const levels: XpLevelEntry[] = [];
  const totals: number[] = [];

  if (Math.abs(scaleMultiplier - 1.0) < 1e-6 && Math.abs(doublingInterval - 5) < 1e-6) {
    // Use exact CoA Wiki numbers for 1..69, then extend cleanly with 2^(1/5)
    for (let lvl = 1; lvl <= maxLevel; lvl++) {
      if (lvl <= COA_WIKI_TOTAL_XP_1_TO_69.length) {
        totals.push(COA_WIKI_TOTAL_XP_1_TO_69[lvl - 1]!);
      } else {
        const prevTotal = totals[lvl - 2]!;
        const delta68to69 =
          COA_WIKI_TOTAL_XP_1_TO_69[68]! - COA_WIKI_TOTAL_XP_1_TO_69[67]!; // 499,208
        const delta = Math.round(delta68to69 * Math.pow(2, (lvl - 69) / 5));
        totals.push(prevTotal + delta);
      }
    }
  } else {
    // Parametric Varendal tuning mode (keeps Level 1 = 0, scales base step & doubling cadence)
    let running = 0;
    totals.push(0);
    for (let lvl = 2; lvl <= maxLevel; lvl++) {
      const step = Math.max(
        1,
        Math.round(46.182 * scaleMultiplier * Math.pow(2, (lvl - 2) / Math.max(1, doublingInterval)))
      );
      running += step;
      totals.push(running);
    }
  }

  for (let i = 0; i < totals.length; i++) {
    const level = i + 1;
    const totalXp = totals[i]!;
    const xpToNext = i + 1 < totals.length ? Math.max(0, totals[i + 1]! - totalXp) : 0;
    levels.push({ level, totalXp, xpToNext });
  }

  return {
    version: 1,
    maxCombatLevel: maxLevel,
    maxSkillLevel: maxLevel,
    maxPetLevel: Math.min(maxLevel, 110),
    petXpRatio: 0.2,
    levels,
  };
}

export const DEFAULT_COA_XP_TABLE: XpTableFile = buildDefaultCoaXpTable(120);

let activeXpTotals: number[] = DEFAULT_COA_XP_TABLE.levels.map((e) => e.totalXp);
let activeMaxLevel = DEFAULT_COA_XP_TABLE.maxCombatLevel;

/** Hot-loads a custom XP table (from Supabase / Admin Panel / content/config/xp-table.json) */
export function setActiveXpTable(table: XpTableFile): void {
  const sorted = [...table.levels].sort((a, b) => a.level - b.level);
  if (sorted.length > 0) {
    activeXpTotals = sorted.map((e) => e.totalXp);
    activeMaxLevel = Math.max(1, Math.min(table.maxCombatLevel, sorted.length));
  }
}

export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  const idx = level - 1;
  if (idx < activeXpTotals.length) {
    return activeXpTotals[idx]!;
  }
  const lastIdx = activeXpTotals.length - 1;
  const lastTotal = activeXpTotals[lastIdx] ?? 0;
  const prevTotal = activeXpTotals[Math.max(0, lastIdx - 1)] ?? 0;
  const lastDelta = Math.max(46, lastTotal - prevTotal);
  let total = lastTotal;
  for (let l = activeXpTotals.length + 1; l <= level; l++) {
    total += Math.round(lastDelta * Math.pow(2, (l - activeXpTotals.length) / 5));
  }
  return total;
}

export function levelFromXp(xp: number, maxLevel = activeMaxLevel): number {
  const cap = Math.min(maxLevel, activeXpTotals.length);
  let lvl = 1;
  while (lvl < cap && xp >= xpForLevel(lvl + 1)) {
    lvl++;
  }
  return lvl;
}

export function levelProgressPercent(xp: number, maxLevel = activeMaxLevel): number {
  const lvl = levelFromXp(xp, maxLevel);
  if (lvl >= maxLevel) return 100;
  const curBase = xpForLevel(lvl);
  const nextBase = xpForLevel(lvl + 1);
  const span = Math.max(1, nextBase - curBase);
  return Math.max(0, Math.min(100, ((xp - curBase) / span) * 100));
}

export function distanceTiles(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Curse of Aros signature implicit melee AoE: swinging a melee weapon strikes
 * all monsters within immediate melee reach simultaneously.
 */
export function isWithinMeleeAoE(
  attackerX: number,
  attackerY: number,
  targetX: number,
  targetY: number,
  rangeTiles = MELEE_RANGE_TILES
): boolean {
  return distanceTiles(attackerX, attackerY, targetX, targetY) <= rangeTiles;
}

export interface MeleeDamageRoll {
  damage: number;
  isCrit: boolean;
}

export function rollMeleeDamage(params: {
  meleeLevel: number;
  weaponPower: number;
  hasStrengthBuff: boolean;
  rng?: () => number;
}): MeleeDamageRoll {
  const rand = params.rng ?? Math.random;
  const base = 18 + params.meleeLevel * 2.4 + params.weaponPower * 1.35;
  const buffed = params.hasStrengthBuff ? base * 1.28 : base;
  const variance = 0.84 + rand() * 0.32;
  const isCrit = rand() < 0.16;
  const finalDmg = Math.max(1, Math.round(buffed * variance * (isCrit ? 1.55 : 1)));
  return { damage: finalDmg, isCrit };
}
