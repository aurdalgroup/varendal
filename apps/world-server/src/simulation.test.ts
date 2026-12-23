import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_LOADOUT,
  Direction,
  distanceTiles,
  isWalkableTileType,
  MonsterState,
  PLAYER_COLLISION_RADIUS,
  PlayerAction,
  TileType,
} from "@varendal/shared";
import type { ItemDef } from "@varendal/content-schema";
import { loadGameContent, type LoadedGameContent } from "./contentLoader.js";
import { WorldSimulation } from "./simulation.js";

function findWalkableAdjacent(
  world: LoadedGameContent["world"],
  tx: number,
  ty: number
): { x: number; y: number } {
  const offsets: Array<[number, number]> = [
    [0, 1.3],
    [1.3, 0],
    [-1.3, 0],
    [0, -1.3],
    [1.2, 1.2],
    [-1.2, 1.2],
    [1.2, -1.2],
    [-1.2, -1.2],
    [0, 2.0],
    [2.0, 0],
  ];
  for (const [dx, dy] of offsets) {
    const cx = tx + dx;
    const cy = ty + dy;
    if (world.isPosWalkable(cx, cy, PLAYER_COLLISION_RADIUS)) {
      return { x: cx, y: cy };
    }
  }
  return { x: tx + 1, y: ty };
}

function withTestItems(base: LoadedGameContent, extraItems: ItemDef[]): LoadedGameContent {
  const items = [...base.raw.items, ...extraItems];
  return {
    ...base,
    raw: { ...base.raw, items },
    itemsById: new Map(items.map((i) => [i.id, i])),
  };
}

test("CoA Level 1-10 monster roster matches Wiki stats with empty drop tables and zero items", () => {
  const content = loadGameContent();
  assert.equal(content.raw.items.length, 0, "Expected items catalog to start empty");
  assert.equal(content.monstersById.has("training_dummy"), false, "Training Dummy must be removed");

  const expected = [
    { id: "bat", level: 1, maxHp: 45, xpReward: 8, goldMin: 1, attackCooldownMs: 2000, respawnSec: 2, attackStat: 2, defenceStat: 3, hpStat: 1, strengthStat: 1, multicombat: true, magicOnly: false },
    { id: "chicken", level: 1, maxHp: 30, xpReward: 10, goldMin: 10, attackCooldownMs: 2000, respawnSec: 2, attackStat: 3, defenceStat: 1, hpStat: 1, strengthStat: 1, multicombat: false, magicOnly: false },
    { id: "slime", level: 4, maxHp: 120, xpReward: 16, goldMin: 3, attackCooldownMs: 1600, respawnSec: 4, attackStat: 5, defenceStat: 7, hpStat: 1, strengthStat: 1, multicombat: false, magicOnly: false },
    { id: "fishing_spider", level: 8, maxHp: 190, xpReward: 38, goldMin: 6, attackCooldownMs: 2000, respawnSec: 3, attackStat: 8, defenceStat: 10, hpStat: 1, strengthStat: 1, multicombat: false, magicOnly: false },
    { id: "mushroom", level: 10, maxHp: 215, xpReward: 46, goldMin: 7, attackCooldownMs: 2000, respawnSec: 3, attackStat: 9, defenceStat: 12, hpStat: 1, strengthStat: 1, multicombat: true, magicOnly: false },
    { id: "baby_seedling", level: 10, maxHp: 220, xpReward: 40, goldMin: 10, attackCooldownMs: 2000, respawnSec: 5, attackStat: 10, defenceStat: 14, hpStat: 1, strengthStat: 8, multicombat: false, magicOnly: true },
  ];

  assert.equal(content.raw.monsters.length, expected.length);
  for (const exp of expected) {
    const m = content.monstersById.get(exp.id);
    assert.ok(m, `Expected monster ${exp.id}`);
    assert.equal(m.level, exp.level);
    assert.equal(m.maxHp, exp.maxHp);
    assert.equal(m.xpReward, exp.xpReward);
    assert.equal(m.goldMin, exp.goldMin);
    assert.equal(m.goldMax, exp.goldMin);
    assert.equal(m.attackCooldownMs, exp.attackCooldownMs);
    assert.equal(m.respawnSec, exp.respawnSec);
    assert.equal(m.attackStat, exp.attackStat);
    assert.equal(m.defenceStat, exp.defenceStat);
    assert.equal(m.hpStat, exp.hpStat);
    assert.equal(m.strengthStat, exp.strengthStat);
    assert.equal(m.multicombat, exp.multicombat);
    assert.equal(m.magicOnly, exp.magicOnly);
    assert.equal(m.dropTable.length, 0, `Expected empty dropTable on ${exp.id}`);
  }
});

test("WorldSimulation supports multiplayer movement, Melee AoE, auto-mining, potions & cosmetic sync", () => {
  const base = loadGameContent();
  const content = withTestItems(base, [
    {
      id: "frost_draft",
      name: "Swiftness Draft",
      topCategory: "consumables",
      category: "consumable",
      iconKey: "potion_cyan",
      stackable: true,
      maxStack: 9999,
      requiredLevel: 1,
      buffType: "speed",
      buffDurationSec: 30,
      goldValue: 45,
      description: "Test speed draft",
    },
    {
      id: "copper_ore",
      name: "Copper Ore",
      topCategory: "materials",
      category: "ore",
      iconKey: "ore_copper",
      stackable: true,
      maxStack: 9999,
      requiredLevel: 1,
      goldValue: 18,
      description: "Test copper ore",
    },
  ]);
  const sim = new WorldSimulation(content);

  let now = 1_000_000;
  const p1 = sim.addPlayer("Pwntus", DEFAULT_LOADOUT);
  const p2 = sim.addPlayer("Lucas", DEFAULT_LOADOUT);
  assert.equal(sim.getPlayerCount(), 2);

  // Live cosmetic + GPU dye loadout sync
  sim.setPlayerLoadout(p1.id, {
    ...DEFAULT_LOADOUT,
    weaponId: "weapon_inferno_edge",
    dyeId: "dye_crimson_ember",
  });
  let tick = sim.step((now += 100));
  const netP1 = tick.snapshot.players.find((p) => p.id === p1.id);
  assert.equal(netP1?.loadout.dyeId, "dye_crimson_ember");
  assert.equal(netP1?.loadout.weaponId, "weapon_inferno_edge");

  // Drink Swiftness Draft (slot 3) & verify stack decrement + speed buff
  const beforePotions = p1.hotbar[3]?.qty ?? 0;
  assert.ok(beforePotions > 0);
  sim.handleUseHotbarSlot(p1.id, 3, now);
  assert.equal(p1.hotbar[3]?.qty, beforePotions - 1);
  assert.ok(p1.speedBuffUntil > now, "Expected active speed buff");

  // Directional movement north-east along the curving Ironpeak highway from Varendal Crossing into Ironpeak Crags
  p1.x = 79.5;
  p1.y = 208.5;
  const startY = p1.y;
  sim.setPlayerInput(p1.id, 0.72, -0.7, false, Direction.Up);
  for (let i = 0; i < 20; i++) tick = sim.step((now += 100));
  sim.setPlayerInput(p1.id, 0, 0, false, Direction.Up);
  assert.ok(p1.y < startY - 4, `Expected player to move north-east into Ironpeak Crags (y=${p1.y})`);
  assert.equal(content.world.getZoneAt(Math.floor(p1.x), Math.floor(p1.y), p1.floor).id, "Ironpeak_Crags");

  // Melee AoE hitting a live Slime on Floor 0 cleanly
  const slime = tick.snapshot.monsters.find((m) => m.defId === "slime" && m.floor === 0)!;
  p2.floor = 0;
  p2.x = slime.x - 1.0;
  p2.y = slime.y;
  sim.setPlayerInput(p2.id, 0, 0, true, Direction.Right);
  tick = sim.step((now += 100));
  const dmgEvents = tick.broadcastEvents.filter(
    (e) => e.kind === "damage" && e.targetType === "monster"
  );
  assert.ok(dmgEvents.length >= 1, `Expected Melee AoE to hit monster, hit ${dmgEvents.length}`);
  sim.setPlayerInput(p2.id, 0, 0, false, Direction.Right);

  // Interact-triggered auto-mining on a Copper Vein
  const copperVein = content.world.resourceSpawns.find((n) => n.nodeDefId === "copper_vein");
  assert.ok(copperVein, "Expected copper_vein resource spawn in world");
  const veinPos = findWalkableAdjacent(content.world, copperVein.x, copperVein.y);
  p2.x = veinPos.x;
  p2.y = veinPos.y;
  sim.handleInteract(p2.id, now);
  assert.equal(p2.action, PlayerAction.Mine);
  let mineHits = 0;
  for (let i = 0; i < 15; i++) {
    tick = sim.step((now += 100));
    mineHits += tick.broadcastEvents.filter((e) => e.kind === "mine_hit").length;
  }
  assert.ok(mineHits >= 1, "Expected auto-mining to yield ore");
  const copperSlot = p2.inventory.find((s) => s?.itemId === "copper_ore");
  assert.ok(copperSlot && copperSlot.qty >= 1, "Expected copper_ore in backpack");
});

test("CoA monster behaviors: neutral (provoke-only), aggressive (radius), timid (flee on hit), low-HP flee & idle wander", () => {
  const content = loadGameContent();
  const sim = new WorldSimulation(content);

  let now = 2_000_000;
  const hero = sim.addPlayer("Tester", { ...DEFAULT_LOADOUT, weaponId: "none" });
  // Use Lv 1 melee + unarmed power so lucky crits step Fishing Spider cleanly through the <=25% flee window
  hero.meleeXp = 0;
  // With empty items catalog, starter hotbar slots must be cleanly null
  assert.equal(hero.hotbar.every((s) => s === null), true);
  let tick = sim.step((now += 100));

  // 1. Neutral mob (Slime on Floor 0): standing right next to it MUST NOT trigger aggro!
  const slime = tick.snapshot.monsters.find((m) => m.defId === "slime" && m.floor === 0)!;
  hero.x = slime.x + 1.0;
  hero.y = slime.y;
  for (let i = 0; i < 8; i++) tick = sim.step((now += 100));
  const slimeAfterProximity = tick.snapshot.monsters.find((m) => m.id === slime.id)!;
  assert.equal(
    slimeAfterProximity.state,
    MonsterState.Idle,
    "Neutral Slime must NOT aggro merely from player proximity"
  );

  // Attack the neutral Slime -> it MUST provoke into Chase/Attack!
  sim.setPlayerInput(hero.id, 0, 0, true, Direction.Left);
  tick = sim.step((now += 100));
  sim.setPlayerInput(hero.id, 0, 0, false, Direction.Left);
  hero.x = slime.x + 3.0;
  tick = sim.step((now += 100));
  const slimeAfterHit = tick.snapshot.monsters.find((m) => m.id === slime.id)!;
  assert.equal(
    slimeAfterHit.state,
    MonsterState.Chase,
    "Neutral Slime must aggro and A*-chase once attacked"
  );

  // 2. Timid mob (Chicken): peaceful near player, flees when attacked (if not 1-shot)!
  const chicken = tick.snapshot.monsters.find((m) => m.defId === "chicken")!;
  hero.x = chicken.x + 0.9;
  hero.y = chicken.y;
  for (let i = 0; i < 6; i++) tick = sim.step((now += 100));
  assert.equal(
    tick.snapshot.monsters.find((m) => m.id === chicken.id)!.state,
    MonsterState.Idle,
    "Timid Chicken must stay calm when player merely walks nearby"
  );

  const distBefore = distanceTiles(hero.x, hero.y, chicken.x, chicken.y);
  sim.setPlayerInput(hero.id, 0, 0, true, Direction.Left);
  tick = sim.step((now += 100));
  sim.setPlayerInput(hero.id, 0, 0, false, Direction.Left);
  for (let i = 0; i < 12; i++) tick = sim.step((now += 100));
  const chickenAfterHit = tick.snapshot.monsters.find((m) => m.id === chicken.id);
  if (chickenAfterHit) {
    assert.equal(chickenAfterHit.state, MonsterState.Flee, "Timid Chicken must immediately flee on attack");
    const distAfter = distanceTiles(hero.x, hero.y, chickenAfterHit.x, chickenAfterHit.y);
    assert.ok(distAfter > distBefore + 0.5, `Expected fleeing Chicken to run away (${distBefore.toFixed(2)} -> ${distAfter.toFixed(2)})`);
  }

  // 3. Neutral + Low-HP Flee (Fishing Spider, fleeHpPercent = 0.25): fights until <=25% HP, then flees!
  const spider = tick.snapshot.monsters.find((m) => m.defId === "fishing_spider")!;
  hero.x = spider.x + 1.2;
  hero.y = spider.y;
  let sawChase = false;
  let sawLowHpFlee = false;
  for (let round = 0; round < 24; round++) {
    const s = tick.snapshot.monsters.find((m) => m.id === spider.id);
    if (!s) break;
    hero.x = s.x + 1.1;
    hero.y = s.y;
    sim.setPlayerInput(hero.id, 0, 0, true, Direction.Left);
    tick = sim.step((now += 100));
    sim.setPlayerInput(hero.id, 0, 0, false, Direction.Left);
    for (let k = 0; k < 5; k++) tick = sim.step((now += 100));
    const after = tick.snapshot.monsters.find((m) => m.id === spider.id);
    if (!after) break;
    if (after.state === MonsterState.Chase || after.state === MonsterState.Attack) sawChase = true;
    if (after.hp / after.maxHp <= 0.25 && after.state === MonsterState.Flee) {
      sawLowHpFlee = true;
      break;
    }
  }
  assert.ok(sawChase, "Expected Fishing Spider to fight back while above 25% HP");
  assert.ok(sawLowHpFlee, "Expected Fishing Spider to flee once HP drops at or below 25%");

  // 4. Aggressive mob (Bat on Floor 0): aggros proactively when player enters aggroRangeTiles!
  const bat = tick.snapshot.monsters.find((m) => m.defId === "bat" && m.floor === 0)!;
  hero.x = bat.x + 3.0;
  hero.y = bat.y;
  for (let i = 0; i < 6; i++) tick = sim.step((now += 100));
  const batAfterProximity = tick.snapshot.monsters.find((m) => m.id === bat.id)!;
  assert.ok(
    batAfterProximity.state === MonsterState.Chase || batAfterProximity.state === MonsterState.Attack,
    "Aggressive Bat must proactively chase players entering its aggro radius"
  );
});

test("Sub-tick player input integration preserves partial-tick sprint motion without stop rebound", () => {
  const content = loadGameContent();
  const sim = new WorldSimulation(content);

  let now = 3_000_000;
  const p = sim.addPlayer("Runner", DEFAULT_LOADOUT);
  sim.step(now);
  const startX = p.x;

  sim.setPlayerInput(p.id, 1, 0, false, Direction.Right, now);
  sim.setPlayerInput(p.id, 0, 0, false, Direction.Right, now + 80);
  sim.step(now + 100);

  const movedTiles = p.x - startX;
  assert.ok(
    movedTiles > 0.34 && movedTiles < 0.4,
    `Expected exact ~0.368 tiles of sub-tick motion, got ${movedTiles.toFixed(4)}`
  );
});

test("Phase 1 Woodcutting awards woodcuttingXp + oak_log and Town Bank validates proximity & transfers atomically", () => {
  const content = withTestItems(loadGameContent(), [
    {
      id: "oak_log",
      name: "Oak Logs",
      topCategory: "materials",
      category: "loot",
      iconKey: "log_oak",
      stackable: true,
      maxStack: 9999,
      requiredLevel: 1,
      goldValue: 16,
      description: "Test oak log",
    },
  ]);
  const sim = new WorldSimulation(content);

  let now = 4_000_000;
  const p = sim.addPlayer("Lumberjack", DEFAULT_LOADOUT);
  const startWcXp = p.woodcuttingXp;

  // Stand adjacent to an Oak Tree resource node and chop
  const oakNode = content.world.resourceSpawns.find((n) => n.nodeDefId === "oak_tree");
  assert.ok(oakNode, "Expected oak_tree resource spawn in world");
  const oakStand = findWalkableAdjacent(content.world, oakNode.x, oakNode.y);
  p.x = oakStand.x;
  p.y = oakStand.y;
  sim.handleInteract(p.id, now);
  assert.equal(p.action, PlayerAction.Mine);
  for (let i = 0; i < 16; i++) sim.step((now += 100));

  const oakIdx = p.inventory.findIndex((s) => s?.itemId === "oak_log");
  assert.ok(oakIdx >= 0, "Expected oak_log in backpack after chopping Oak Tree");
  assert.ok(p.woodcuttingXp > startWcXp, "Expected woodcuttingXp to increase");

  // Bank transfer MUST be rejected when far from the Town Bank chest
  const bankChest = content.world.props.find((pr) => pr.kind === "bank_chest");
  assert.ok(bankChest, "Expected bank_chest prop in world");
  p.x = bankChest.x + 20;
  p.y = bankChest.y + 20;
  assert.equal(
    sim.handleBankTransfer(p.id, "deposit", oakIdx, 1),
    false,
    "Bank transfer must fail when out of range of Town Bank chest"
  );

  // Move right beside the Town Bank chest -> deposit & withdraw must succeed!
  const bankStand = findWalkableAdjacent(content.world, bankChest.x, bankChest.y);
  p.x = bankStand.x;
  p.y = bankStand.y;
  const qtyBefore = p.inventory[oakIdx]!.qty;
  assert.equal(sim.handleBankTransfer(p.id, "deposit", oakIdx, qtyBefore), true);
  assert.equal(p.inventory[oakIdx], null);
  const bankIdx = p.bank.findIndex((s) => s?.itemId === "oak_log");
  assert.ok(bankIdx >= 0 && p.bank[bankIdx]!.qty === qtyBefore, "Expected oak_log stored in Bank");

  assert.equal(sim.handleBankTransfer(p.id, "withdraw", bankIdx, qtyBefore), true);
  assert.equal(p.bank[bankIdx], null);
  assert.ok(
    p.inventory.some((s) => s?.itemId === "oak_log" && s.qty === qtyBefore),
    "Expected oak_log withdrawn back to backpack"
  );
});

test("Slaying a monster emits directional mob_death splat event and awards CoA gold & XP", () => {
  const content = loadGameContent();
  const sim = new WorldSimulation(content);

  let now = 5_000_000;
  const hero = sim.addPlayer("Slayer", DEFAULT_LOADOUT);
  const goldBefore = hero.gold;
  const xpBefore = hero.meleeXp;
  let tick = sim.step((now += 100));

  const slime = tick.snapshot.monsters.find((m) => m.defId === "slime" && m.floor === 0)!;
  let sawDeathEvent = false;

  for (let i = 0; i < 16; i++) {
    const live = tick.snapshot.monsters.find((m) => m.id === slime.id);
    if (!live) break;
    hero.x = live.x - 0.9;
    hero.y = live.y;
    sim.setPlayerInput(hero.id, 0, 0, true, Direction.Right);
    tick = sim.step((now += 650));
    sim.setPlayerInput(hero.id, 0, 0, false, Direction.Right);

    for (const ev of tick.broadcastEvents) {
      if (ev.kind === "mob_death" && ev.monsterId === slime.id) {
        sawDeathEvent = true;
        assert.equal(ev.defId, "slime");
        assert.ok(ev.hitDirX > 0.7, `Expected positive hitDirX pointing right, got ${ev.hitDirX}`);
      }
    }
  }

  assert.equal(sawDeathEvent, true, "Expected mob_death event on monster kill");
  assert.equal(hero.gold, goldBefore + 3, "Expected exact CoA Slime gold drop (+3)");
  assert.equal(hero.meleeXp, xpBefore + 16, "Expected exact CoA Slime XP (+16)");
  assert.equal(content.monstersById.get("chicken")?.deathSplat, "blood");
  assert.equal(content.monstersById.get("slime")?.deathSplat, "slime");
});

test("Sprawling curved continent features organic capital, Murkwood Swamp, Frosthold City, SW passage, solid mountain peak & multi-layer transitions", () => {
  const content = loadGameContent();
  const { world } = content;

  // Verify sprawling elongated curved continent (substantially bigger than 164x268!)
  assert.ok(
    world.widthTiles >= 240 && world.heightTiles >= 340,
    `Expected sprawling continent (>= 240x340), got ${world.widthTiles}x${world.heightTiles}`
  );
  assert.ok(
    world.heightTiles > world.widthTiles * 1.35,
    `Expected elongated vertical continent, got ${world.widthTiles}x${world.heightTiles}`
  );

  // Verify all 8 surface biomes + 3 multi-layer underground/summit levels exist
  const zoneIds = new Set(world.zones.map((z) => z.id));
  for (const required of [
    "Varendal_Crossing",
    "Murkwood_Swamp",
    "Westreach_Passage",
    "Ashen_Wasteland",
    "Sunspire_Dunes",
    "Ironpeak_Crags",
    "Frosthold_Pass",
    "Frostveil_Wilds",
    "Varendal_Underground",
    "Ironpeak_Mine",
    "Ironpeak_Summit",
  ]) {
    assert.ok(zoneIds.has(required), `Expected LDtk zone ${required}`);
  }
  assert.ok(world.floors.has(-1), "Expected underground floor (-1)");
  assert.ok(world.floors.has(0), "Expected surface floor (0)");
  assert.ok(world.floors.has(1), "Expected summit floor (+1)");

  // Verify geography: Swamp East of Capital, Desert SE of Wasteland, Frosthold NE gateway south of Frostveil Wilds!
  const capitalZone = world.zones.find((z) => z.id === "Varendal_Crossing")!;
  const swampZone = world.zones.find((z) => z.id === "Murkwood_Swamp")!;
  const desertZone = world.zones.find((z) => z.id === "Sunspire_Dunes")!;
  const wasteZone = world.zones.find((z) => z.id === "Ashen_Wasteland")!;
  const frostholdZone = world.zones.find((z) => z.id === "Frosthold_Pass")!;
  const wildsZone = world.zones.find((z) => z.id === "Frostveil_Wilds")!;
  assert.ok(swampZone.tileX >= capitalZone.tileX + capitalZone.widthTiles, "Murkwood_Swamp must sit East of Varendal_Crossing");
  assert.ok(desertZone.tileX >= wasteZone.tileX + wasteZone.widthTiles, "Sunspire_Dunes must sit East of Ashen_Wasteland");
  assert.ok(desertZone.tileY >= wasteZone.tileY, "Sunspire_Dunes must sit in southern Wasteland latitude");
  assert.ok(frostholdZone.tileY >= wildsZone.tileY + wildsZone.heightTiles, "Frosthold_Pass must sit directly south of Frostveil_Wilds");

  // Verify all biome terrain tiles exist on Floor 0 (including new SwampGround + SwampWater!)
  const newTerrains: Array<[string, TileType, boolean]> = [
    ["WastelandSoil", TileType.WastelandSoil, true],
    ["Sand", TileType.Sand, true],
    ["TownPlaza", TileType.TownPlaza, true],
    ["WoodFloor", TileType.WoodFloor, true],
    ["HighlandRock", TileType.HighlandRock, true],
    ["MountainMoss", TileType.MountainMoss, true],
    ["SwampGround", TileType.SwampGround, true],
    ["SwampWater", TileType.SwampWater, false],
  ];
  for (const [label, tileType, expectedWalkable] of newTerrains) {
    assert.equal(isWalkableTileType(tileType), expectedWalkable, `Walkable check mismatch for ${label}`);
    let found = false;
    for (let i = 0; i < world.tiles.length; i++) {
      if (world.tiles[i] === tileType) {
        found = true;
        break;
      }
    }
    assert.ok(found, `Expected at least one ${label} tile painted in the expanded world`);
  }

  // PHYSICAL SOLID MOUNTAIN INVARIANT: Every interior walkable tile of Ironpeak_Summit (Floor +1)
  // MUST be solid & impassable underneath on Floor 0 (no invisible floating floor you can walk beneath!)
  const summitFloor = world.getFloor(1)!;
  let summitWalkableCount = 0;
  for (let gy = 0; gy < summitFloor.heightTiles; gy++) {
    for (let gx = 0; gx < summitFloor.widthTiles; gx++) {
      const tx = summitFloor.minTileX + gx;
      const ty = summitFloor.minTileY + gy;
      const tTop = world.getTile(tx, ty, 1);
      if (!isWalkableTileType(tTop)) continue;
      summitWalkableCount++;
      // Allow only the stair entry notch at the very southern cliff foot (wy >= 185)
      if (ty <= 184) {
        assert.equal(
          world.isTileWalkable(tx, ty, 0),
          false,
          `Tile (${tx},${ty}) beneath Ironpeak Summit (Floor +1) must be solid impassable mountain rock on Floor 0!`
        );
      }
    }
  }
  assert.ok(summitWalkableCount > 200, `Expected spacious summit plateau (>200 tiles), got ${summitWalkableCount}`);

  // Verify rich newly forged swamp, town, arctic, desert & wasteland sprites are placed in-world!
  for (const kind of [
    "swamp_willow",
    "swamp_cypress",
    "giant_swamp_mushroom",
    "swamp_cattails",
    "swamp_lilypads",
    "poison_bog_vent",
    "swamp_totem",
    "swamp_glow_shrooms",
    "flower_garden_bed",
    "herb_garden_box",
    "wheat_patch",
    "scarecrow",
    "town_banner_post",
    "bakery_oven",
    "bookshelf_desk",
    "cozy_bed",
    "wooden_cart",
    "windmill_tower",
    "meadow_wildflowers_lush",
    "ice_crystal_spire",
    "frost_banner_post",
    "fur_rack",
    "frozen_well",
    "desert_cactus",
    "wasteland_bones",
    "ship_bow",
    "ship_mid_mast",
    "ship_stern_cabin",
    "abandoned_shed",
    "ancient_monolith",
    "frozen_shipwreck",
    "obsidian_shrine",
    "desert_obelisk",
  ]) {
    const prop = world.props.find((pr) => pr.kind === kind);
    assert.ok(prop, `Expected prop ${kind} in world`);
  }

  // Verify Varendal Capital has NO boxy perimeter walls & its open-wall buildings are enterable!
  assert.equal(world.isTileWalkable(73, 238, 0), true, "Open Monastery portal must be walkable");
  assert.equal(world.isTileWalkable(98, 241, 0), true, "Open Tavern doorway must be walkable");
  assert.equal(world.isTileWalkable(52, 251, 0), true, "Open Bank Hall doorway must be walkable");
  assert.equal(world.isTileWalkable(50, 240, 0), true, "Open Workshop doorway must be walkable");
  assert.equal(world.isTileWalkable(57, 265, 0), true, "Open Arcane Sanctum doorway must be walkable");
  assert.equal(world.isTileWalkable(101, 264, 0), true, "Open Guardhouse doorway must be walkable");
  assert.equal(world.isTileWalkable(167, 95, 0), true, "Frosthold North Outpost Gate arch must be walkable");

  // Verify TIGHT SUB-TILE COLLISION on small stones (`slate_boulder`) and fences (`wood_fence_h`)!
  const isolatedStone = world.props.find(
    (pr) =>
      pr.floor === 0 &&
      pr.kind === "slate_boulder" &&
      isWalkableTileType(world.getTile(Math.floor(pr.x), Math.floor(pr.y) - 1, 0)) &&
      world.isTileWalkable(Math.floor(pr.x), Math.floor(pr.y) - 1, 0)
  );
  assert.ok(isolatedStone, "Expected an open-north slate_boulder to verify tight sub-tile collision");
  assert.equal(
    world.isPosWalkable(isolatedStone.x, isolatedStone.y + 0.18, PLAYER_COLLISION_RADIUS, 0),
    false,
    "Grounded center of slate_boulder must block player"
  );
  assert.equal(
    world.isPosWalkable(isolatedStone.x, Math.floor(isolatedStone.y) + 0.1, PLAYER_COLLISION_RADIUS, 0),
    true,
    "North edge above slate_boulder must NOT have phantom tile-block collision"
  );

  const farmFence = world.props.find((pr) => pr.kind === "wood_fence_h" && Math.floor(pr.x) === 120);
  assert.ok(farmFence, "Expected windmill farmstead wood_fence_h at x=120");
  assert.equal(
    world.isPosWalkable(farmFence.x, farmFence.y + 0.2, PLAYER_COLLISION_RADIUS, 0),
    false,
    "Centered rail of wood_fence_h must block player"
  );
  assert.equal(
    world.isPosWalkable(farmFence.x, farmFence.y - 0.34, PLAYER_COLLISION_RADIUS, 0),
    true,
    "North side directly behind wood_fence_h must stay walkable"
  );
  assert.equal(
    world.isPosWalkable(farmFence.x + 1.25, farmFence.y + 0.2, PLAYER_COLLISION_RADIUS, 0),
    true,
    "East side beside wood_fence_h must NOT suffer phantom overhang"
  );

  // Verify tall red flowers (rose_bush) are NEVER walkable!
  const roses = world.props.filter((pr) => pr.kind === "rose_bush");
  assert.ok(roses.length > 0, "Expected rose_bush props in world");
  for (const rb of roses) {
    assert.equal(rb.blocksMovement, true, `rose_bush at (${rb.x},${rb.y}) must block movement`);
    assert.equal(
      world.isTileWalkable(Math.floor(rb.x), Math.floor(rb.y), rb.floor),
      false,
      `rose_bush tile (${Math.floor(rb.x)},${Math.floor(rb.y)}) must not be walkable`
    );
  }

  // ZERO-INVISIBLE-OBSTACLE INVARIANT across ALL floors!
  const knownPropKinds = new Set<string>();
  for (const wa of content.raw.worldAssets) {
    if (wa.spriteUrl) {
      knownPropKinds.add(wa.id);
      if (wa.ldtkPropKind) knownPropKinds.add(wa.ldtkPropKind);
    }
  }
  const missingKinds = new Set<string>();
  for (const pr of world.props) {
    if (!knownPropKinds.has(pr.kind)) {
      missingKinds.add(pr.kind);
    }
  }
  assert.deepEqual(
    Array.from(missingKinds),
    [],
    `Found LDtk props without registered forged sprites: ${Array.from(missingKinds).join(", ")}`
  );

  // ZERO-CLIPPING-LANTERN INVARIANT: no LightSource may stand on a wall/water or overlap a watchtower/gate!
  const towerProps = world.props.filter((p) => p.kind === "watchtower_turret" || p.kind === "stone_gate_arch");
  for (const l of world.lights) {
    const lt = world.getTile(Math.floor(l.x), Math.floor(l.y), l.floor);
    assert.equal(isWalkableTileType(lt), true, `LightSource at (${l.x},${l.y}) floor ${l.floor} sits on non-walkable tile ${lt}`);
    for (const tw of towerProps) {
      if (tw.floor !== l.floor) continue;
      assert.ok(
        distanceTiles(l.x, l.y, tw.x, tw.y) >= 2.4,
        `LightSource at (${l.x},${l.y}) clips under ${tw.kind} at (${tw.x},${tw.y})`
      );
    }
  }

  // Verify EVERY portal destination lands cleanly on a walkable tile on its target floor!
  assert.ok(world.portals.length >= 8, `Expected >= 8 bidirectional layer portals, got ${world.portals.length}`);
  for (const pt of world.portals) {
    assert.equal(
      world.isPosWalkable(pt.targetX, pt.targetY, PLAYER_COLLISION_RADIUS, pt.targetFloor),
      true,
      `Portal "${pt.label}" target (${pt.targetX},${pt.targetY}) on floor ${pt.targetFloor} must be walkable`
    );
  }

  // Verify seamless inter-zone highways + Multi-Layer Floor Transitions + Cross-Floor Combat Isolation!
  const sim = new WorldSimulation(content);
  let now = 6_000_000;
  const explorer = sim.addPlayer("Wayfarer", DEFAULT_LOADOUT);

  // 1. Walk east across Varendal_Crossing -> Murkwood_Swamp
  explorer.floor = 0;
  explorer.x = 148.5;
  explorer.y = 249.5;
  sim.setPlayerInput(explorer.id, 1, 0, false, Direction.Right, now);
  for (let i = 0; i < 12; i++) sim.step((now += 100));
  sim.setPlayerInput(explorer.id, 0, 0, false, Direction.Right, now);
  assert.equal(world.getZoneAt(Math.floor(explorer.x), Math.floor(explorer.y), 0).id, "Murkwood_Swamp");

  // 2. Walk east from Ashen_Wasteland -> Sunspire_Dunes (relocated SE Desert!)
  explorer.x = 182.5;
  explorer.y = 320.5;
  sim.setPlayerInput(explorer.id, 1, 0, false, Direction.Right, now);
  for (let i = 0; i < 12; i++) sim.step((now += 100));
  sim.setPlayerInput(explorer.id, 0, 0, false, Direction.Right, now);
  assert.equal(world.getZoneAt(Math.floor(explorer.x), Math.floor(explorer.y), 0).id, "Sunspire_Dunes");

  // 3. Walk north out of Frosthold_Pass -> Frostveil_Wilds (Uncharted Frozen North!)
  explorer.x = 169.5;
  explorer.y = 87.5;
  sim.setPlayerInput(explorer.id, 0, -1, false, Direction.Up, now);
  for (let i = 0; i < 12; i++) sim.step((now += 100));
  sim.setPlayerInput(explorer.id, 0, 0, false, Direction.Up, now);
  assert.equal(world.getZoneAt(Math.floor(explorer.x), Math.floor(explorer.y), 0).id, "Frostveil_Wilds");

  // 4. Multi-Layer Test A: Walk onto Monastery stairs_down -> descends to Floor -1 (Varendal_Underground)!
  const cryptPortal = world.portals.find((pt) => pt.floor === 0 && pt.label.includes("Monastery Crypt"))!;
  assert.ok(cryptPortal, "Expected Monastery Crypt stairs portal on floor 0");
  explorer.floor = 0;
  explorer.x = cryptPortal.x - 1.0;
  explorer.y = cryptPortal.y;
  explorer.portalCooldownUntil = 0;
  sim.setPlayerInput(explorer.id, 1, 0, false, Direction.Right, now);
  for (let i = 0; i < 6; i++) sim.step((now += 100));
  sim.setPlayerInput(explorer.id, 0, 0, false, Direction.Right, now);
  assert.equal(explorer.floor, -1, "Stepping onto Monastery Crypt stairs must descend to Floor -1");
  assert.equal(
    world.getZoneAt(Math.floor(explorer.x), Math.floor(explorer.y), explorer.floor).id,
    "Varendal_Underground"
  );

  // 5. Multi-Layer Test B: Climb solid mountain cliff stairs -> ascends to Floor +1 (Ironpeak_Summit)!
  const summitPortal = world.portals.find((pt) => pt.floor === 0 && pt.label.includes("Ironpeak Summit"))!;
  assert.ok(summitPortal, "Expected Ironpeak Summit stairs portal on floor 0");
  explorer.floor = 0;
  explorer.x = summitPortal.x;
  explorer.y = summitPortal.y + 1.0;
  explorer.portalCooldownUntil = 0;
  sim.handleInteract(explorer.id, now);
  assert.equal(explorer.floor, 1, "Interacting with Summit stairs must ascend to Floor +1");
  assert.equal(
    world.getZoneAt(Math.floor(explorer.x), Math.floor(explorer.y), explorer.floor).id,
    "Ironpeak_Summit"
  );

  // 6. Cross-Floor Combat Isolation: Swinging on Floor 0 directly above an Underground Crypt Bat MUST NOT hit it!
  const snapNow = sim.step((now += 100));
  const cryptBat = snapNow.snapshot.monsters.find((m) => m.floor === -1)!;
  assert.ok(cryptBat, "Expected underground monster on Floor -1");
  explorer.floor = 0;
  explorer.x = cryptBat.x;
  explorer.y = cryptBat.y;
  sim.setPlayerInput(explorer.id, 0, 0, true, Direction.Down, now);
  const swingTick = sim.step((now += 600));
  sim.setPlayerInput(explorer.id, 0, 0, false, Direction.Down, now);
  const crossFloorHits = swingTick.broadcastEvents.filter(
    (e) => e.kind === "damage" && e.targetType === "monster" && e.targetId === cryptBat.id
  );
  assert.equal(crossFloorHits.length, 0, "Surface melee swing must NEVER hit underground monster on Floor -1");
});

test("V1 World QA Invariants: boats strictly on water, zero overlapping props, no debug labels & rich house interiors", () => {
  const content = loadGameContent();
  const { world } = content;

  // 1. ZERO BOATS ON LAND: every rowboat & ship segment sits strictly on TileType.Water (rowboats + all 8 neighbors!)
  const boats = world.props.filter((p) => p.kind === "harbor_rowboat" || p.kind.startsWith("ship_"));
  assert.ok(boats.length >= 10, `Expected >= 10 boats & ship segments, got ${boats.length}`);
  for (const b of boats) {
    const tx = Math.floor(b.x);
    const ty = Math.floor(b.y);
    assert.equal(
      world.getTile(tx, ty, b.floor),
      TileType.Water,
      `Boat ${b.kind} at (${b.x},${b.y}) must sit strictly on Water`
    );
    if (b.kind === "harbor_rowboat") {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          assert.equal(
            world.getTile(tx + dx, ty + dy, b.floor),
            TileType.Water,
            `Rowboat at (${b.x},${b.y}) must be surrounded by pure open Water`
          );
        }
      }
    }
  }

  // 2. ZERO NON-AQUATIC PROPS ON WATER/WALLS
  const aquaticKinds = new Set([
    "harbor_rowboat",
    "ship_bow",
    "ship_mid_mast",
    "ship_stern_cabin",
    "sea_rock",
    "swamp_lilypads",
  ]);
  for (const p of world.props) {
    if (p.kind === "stone_gate_arch" || aquaticKinds.has(p.kind)) continue;
    const t = world.getTile(Math.floor(p.x), Math.floor(p.y), p.floor);
    if (t === TileType.CliffWall && (p.kind === "crag_spire" || p.kind === "alpine_pine")) continue;
    assert.equal(
      isWalkableTileType(t),
      true,
      `Non-aquatic prop ${p.kind} at (${p.x},${p.y}) f=${p.floor} sits on non-walkable tile ${t}`
    );
  }

  // 3. ZERO OVERLAPPING / DOUBLE-PLACED PROPS (dist < 0.85 tiles) across ALL floors
  for (const [flNum, fl] of world.floors.entries()) {
    const buckets = new Map<string, typeof fl.props>();
    for (const p of fl.props) {
      const k = `${Math.floor(p.x / 2)},${Math.floor(p.y / 2)}`;
      const arr = buckets.get(k) ?? [];
      arr.push(p);
      buckets.set(k, arr);
    }
    for (const p of fl.props) {
      const bx = Math.floor(p.x / 2);
      const by = Math.floor(p.y / 2);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const list = buckets.get(`${bx + dx},${by + dy}`);
          if (!list) continue;
          for (const q of list) {
            if (p.id >= q.id) continue;
            const d = distanceTiles(p.x, p.y, q.x, q.y);
            assert.ok(
              d >= 0.85,
              `Overlapping props on floor ${flNum} (d=${d.toFixed(2)}): ${p.kind}(${p.x},${p.y}) <-> ${q.kind}(${q.x},${q.y})`
            );
          }
        }
      }
    }
  }

  // 4. ZERO DEBUG / PLACEHOLDER / "SECOND CITY" / "(FLOOR ±1)" TONE IN ANY LABEL OR ZONE NAME
  const forbiddenPattern = /\b(future|second city|todo|debug|wip)\b|\(floor\s*[+-]?\d+\)/i;
  for (const p of world.props) {
    if (p.label) {
      assert.equal(
        forbiddenPattern.test(p.label),
        false,
        `Prop label "${p.label}" contains forbidden placeholder/debug phrasing`
      );
    }
  }
  for (const pt of world.portals) {
    assert.equal(
      forbiddenPattern.test(pt.label),
      false,
      `Portal label "${pt.label}" contains forbidden placeholder/debug phrasing`
    );
  }
  for (const z of world.zones) {
    assert.equal(
      forbiddenPattern.test(z.name),
      false,
      `Zone name "${z.name}" contains forbidden placeholder/debug phrasing`
    );
  }

  // 5. ALL 12 MEDIEVAL RPG INTERIOR FURNITURE SPRITES PRESENT IN WORLD & REGISTERED
  const requiredInteriors = [
    "woodworking_bench",
    "tool_rack",
    "dining_table_feast",
    "alchemist_shelf",
    "hearth_fireplace",
    "wooden_wardrobe",
    "woven_rug",
    "rug_blue_nordic",
    "ale_keg_stand",
    "cottage_table_mugs",
    "sack_grain_pile",
    "armor_stand",
  ];
  for (const kind of requiredInteriors) {
    const count = world.props.filter((p) => p.kind === kind).length;
    assert.ok(count >= 2, `Expected >= 2 placed instances of interior prop "${kind}", got ${count}`);
  }
});
