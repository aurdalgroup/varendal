import type { MonsterDef, ResourceNodeDef } from "@varendal/content-schema";
import {
  ChatChannel,
  DEFAULT_LOADOUT,
  Direction,
  distanceTiles,
  findPathAStar,
  INTERACT_RANGE_TILES,
  isWithinMeleeAoE,
  levelFromXp,
  LOOT_DESPAWN_MS,
  LOOT_PRIVATE_LOCK_MS,
  MELEE_COOLDOWN_MS,
  MELEE_RANGE_TILES,
  MonsterState,
  PLAYER_COLLISION_RADIUS,
  PlayerAction,
  rollMeleeDamage,
  stepPlayerPosition,
  TICK_MS,
  vectorToDirection,
  xpForLevel,
  type CosmeticLoadout,
  type GridPoint,
} from "@varendal/shared";
import type {
  InventorySlotState,
  NetLootDrop,
  NetMonster,
  NetPlayer,
  NetResourceNode,
  SelfPlayerState,
  WorldEvent,
} from "@varendal/protocol";
import type { PersistedCharacterRecord } from "@varendal/db";
import type { LoadedGameContent } from "./contentLoader.js";

export interface SimPlayer {
  id: number;
  name: string;
  floor: number;
  x: number;
  y: number;
  facing: Direction;
  action: PlayerAction;
  hp: number;
  maxHp: number;
  gold: number;
  shards: number;
  meleeXp: number;
  miningXp: number;
  woodcuttingXp: number;
  hpStat: number;
  defStat: number;
  authUserId: string | null;
  email: string | null;
  leaseVersion: number;
  loadout: CosmeticLoadout;
  // Live inputs & sub-tick movement clock (eliminates 100ms start/stop quantization drift!)
  moveX: number;
  moveY: number;
  lastMoveIntegrateAt: number;
  portalCooldownUntil: number;
  attacking: boolean;
  nextAttackAt: number;
  // Auto-mining/woodcutting state
  miningNodeId: number;
  miningProgressTicks: number;
  // Buffs (epoch ms expiration)
  speedBuffUntil: number;
  strBuffUntil: number;
  hadSpeedBuff: boolean;
  hadStrBuff: boolean;
  // Inventory, 30-slot persistent Town Bank & 8-slot hotbar
  hotbar: Array<InventorySlotState | null>;
  inventory: Array<InventorySlotState | null>;
  bank: Array<InventorySlotState | null>;
  selfDirty: boolean;
  pendingPersonalEvents: WorldEvent[];
}

interface SimMonster {
  id: number;
  def: MonsterDef;
  floor: number;
  spawnX: number;
  spawnY: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  state: MonsterState;
  facing: Direction;
  targetPlayerId: number | null;
  path: GridPoint[];
  repathCooldownTicks: number;
  nextAttackAt: number;
  respawnAt: number;
  lastDamagedAt: number;
  wanderWaitUntil: number;
  fleeUntil: number;
}

interface SimResourceNode {
  id: number;
  def: ResourceNodeDef;
  floor: number;
  x: number;
  y: number;
  charges: number;
  maxCharges: number;
  respawnAt: number;
}

interface SimLootDrop {
  id: number;
  itemId: string;
  qty: number;
  floor: number;
  x: number;
  y: number;
  ownerId: number;
  lockUntil: number;
  despawnAt: number;
}

export interface TickOutput {
  tick: number;
  now: number;
  snapshot: {
    players: NetPlayer[];
    monsters: NetMonster[];
    nodes: NetResourceNode[];
    loots: NetLootDrop[];
  };
  broadcastEvents: WorldEvent[];
  personalEvents: Map<number, WorldEvent[]>;
  dirtySelfStates: Map<number, SelfPlayerState>;
  chatBroadcasts: Array<{ channel: ChatChannel; senderName: string; text: string; timestamp: number }>;
}

export class WorldSimulation {
  private content: LoadedGameContent;
  private players = new Map<number, SimPlayer>();
  private monsters = new Map<number, SimMonster>();
  private nodes = new Map<number, SimResourceNode>();
  private loots = new Map<number, SimLootDrop>();
  private nextPlayerId = 1;
  private nextMobId = 1;
  private nextLootId = 1;
  private tickCount = 0;

  constructor(content: LoadedGameContent) {
    this.content = content;
    this.spawnInitialWorld();
  }

  private spawnMonsterAt(def: MonsterDef, x: number, y: number, floor = 0): void {
    const mobId = this.nextMobId++;
    this.monsters.set(mobId, {
      id: mobId,
      def,
      floor,
      spawnX: x,
      spawnY: y,
      x,
      y,
      hp: def.maxHp,
      maxHp: def.maxHp,
      state: MonsterState.Idle,
      facing: Direction.Down,
      targetPlayerId: null,
      path: [],
      repathCooldownTicks: 0,
      nextAttackAt: 0,
      respawnAt: 0,
      lastDamagedAt: 0,
      wanderWaitUntil: Date.now() + 800 + Math.floor(Math.random() * 2800),
      fleeUntil: 0,
    });
  }

  private spawnInitialWorld(): void {
    for (const sp of this.content.world.monsterSpawns) {
      const def = this.content.monstersById.get(sp.monsterId);
      if (!def) continue;
      this.spawnMonsterAt(def, sp.x, sp.y, sp.floor);
    }

    let nodeId = 1;
    for (const sp of this.content.world.resourceSpawns) {
      const def = this.content.nodesById.get(sp.nodeDefId);
      if (!def) continue;
      this.nodes.set(nodeId, {
        id: nodeId,
        def,
        floor: sp.floor,
        x: sp.x,
        y: sp.y,
        charges: def.maxCharges,
        maxCharges: def.maxCharges,
        respawnAt: 0,
      });
      nodeId++;
    }
  }

  getPlayerCount(): number {
    return this.players.size;
  }

  getAllPlayers(): SimPlayer[] {
    return Array.from(this.players.values());
  }

  /** Hot-reloads balance tables (XP curve, monsters, items) live without kicking players! */
  reloadContent(next: LoadedGameContent): void {
    this.content = next;
    const activeSpawnKeys = new Set<string>();
    for (const [mobId, mob] of this.monsters) {
      const updatedDef = next.monstersById.get(mob.def.id);
      if (updatedDef) {
        const hpRatio = mob.maxHp > 0 ? mob.hp / mob.maxHp : 1;
        mob.def = updatedDef;
        mob.maxHp = updatedDef.maxHp;
        mob.hp = Math.max(1, Math.min(updatedDef.maxHp, Math.round(updatedDef.maxHp * hpRatio)));
        activeSpawnKeys.add(`${mob.def.id}:${mob.floor}:${mob.spawnX}:${mob.spawnY}`);
      } else {
        this.monsters.delete(mobId);
      }
    }
    // Spawn any configured LDtk monster spawns that aren't currently active (e.g. after Admin add/seed)
    for (const sp of next.world.monsterSpawns) {
      const def = next.monstersById.get(sp.monsterId);
      if (!def) continue;
      const key = `${def.id}:${sp.floor}:${sp.x}:${sp.y}`;
      if (!activeSpawnKeys.has(key)) {
        this.spawnMonsterAt(def, sp.x, sp.y, sp.floor);
        activeSpawnKeys.add(key);
      }
    }
    // Strip stale item slots if items were removed in Admin
    for (const p of this.players.values()) {
      p.hotbar = p.hotbar.map((s) => (s && next.itemsById.has(s.itemId) ? s : null));
      p.inventory = p.inventory.map((s) => (s && next.itemsById.has(s.itemId) ? s : null));
      p.bank = p.bank.map((s) => (s && next.itemsById.has(s.itemId) ? s : null));
      p.selfDirty = true;
    }
  }

  /** Hydrates a connected player from Supabase Postgres persistence (including multi-floor & fencing lease) */
  applyPersistedCharacter(playerId: number, saved: PersistedCharacterRecord): void {
    const p = this.players.get(playerId);
    if (!p) return;
    const targetFloor = Number.isFinite(saved.floor) ? saved.floor : 0;
    if (
      this.content.world.getFloor(targetFloor) &&
      this.content.world.isPosWalkable(saved.tileX, saved.tileY, PLAYER_COLLISION_RADIUS, targetFloor)
    ) {
      p.floor = targetFloor;
      p.x = saved.tileX;
      p.y = saved.tileY;
    } else if (this.content.world.isPosWalkable(saved.tileX, saved.tileY, PLAYER_COLLISION_RADIUS, 0)) {
      p.floor = 0;
      p.x = saved.tileX;
      p.y = saved.tileY;
    }
    p.leaseVersion = Math.max(1, (saved.leaseVersion ?? 0) + 1);
    p.maxHp = Math.max(100, saved.maxHp);
    p.hp = Math.max(1, Math.min(p.maxHp, saved.hp));
    p.gold = Math.max(0, saved.gold);
    p.meleeXp = Math.max(0, saved.meleeXp);
    p.miningXp = Math.max(0, saved.miningXp);
    p.woodcuttingXp = Math.max(0, saved.woodcuttingXp ?? 0);
    const keepValid = (slots: Array<InventorySlotState | null>) =>
      slots.map((s) => (s && this.content.itemsById.has(s.itemId) ? s : null));
    p.hotbar = keepValid(saved.hotbar);
    p.inventory = keepValid(saved.inventory);
    if (saved.bank) {
      p.bank = keepValid(saved.bank);
    }
    if (saved.loadout) {
      p.loadout = this.sanitizeLoadout(saved.loadout as unknown as CosmeticLoadout);
    }
    p.selfDirty = true;
  }

  private sanitizeLoadout(raw?: Partial<CosmeticLoadout>): CosmeticLoadout {
    const pickCosmetic = (id: string | undefined, slot: string, fallback: string) => {
      if (id) {
        const def = this.content.cosmeticsById.get(id);
        if (def && def.slot === slot) return def.id;
      }
      return fallback;
    };
    const dyeId = raw?.dyeId && this.content.dyesById.has(raw.dyeId) ? raw.dyeId : DEFAULT_LOADOUT.dyeId;
    return {
      helmId: pickCosmetic(raw?.helmId, "helm", DEFAULT_LOADOUT.helmId),
      chestId: pickCosmetic(raw?.chestId, "chest", DEFAULT_LOADOUT.chestId),
      capeId: pickCosmetic(raw?.capeId, "cape", DEFAULT_LOADOUT.capeId),
      weaponId: pickCosmetic(raw?.weaponId, "weapon", DEFAULT_LOADOUT.weaponId),
      shieldId: pickCosmetic(raw?.shieldId, "shield", DEFAULT_LOADOUT.shieldId),
      dyeId,
    };
  }

  addPlayer(
    name: string,
    loadout?: Partial<CosmeticLoadout>,
    authUser?: { id: string; email: string | null } | null
  ): SimPlayer {
    const id = this.nextPlayerId++;
    const spawn = this.content.world.playerSpawns[0] ?? { x: 17.5, y: 13.5, floor: 0 };
    // Slight deterministic offset so multiple tabs don't stack identically on pixel 0
    const angle = ((id - 1) * 1.4) % (Math.PI * 2);
    const radius = id === 1 ? 0 : 0.9;
    let sx = spawn.x + Math.cos(angle) * radius;
    let sy = spawn.y + Math.sin(angle) * radius;
    if (!this.content.world.isPosWalkable(sx, sy, PLAYER_COLLISION_RADIUS, spawn.floor)) {
      sx = spawn.x;
      sy = spawn.y;
    }

    const cleanName = name.trim().slice(0, 18) || `Adventurer${id}`;
    const candidateHotbar: Array<InventorySlotState | null> = [
      { itemId: "hp_potion_small", qty: 48 },
      { itemId: "hp_potion_greater", qty: 24 },
      { itemId: "fire_tonic", qty: 15 },
      { itemId: "frost_draft", qty: 15 },
      { itemId: "honey_elixir", qty: 18 },
      { itemId: "mana_vial", qty: 12 },
      { itemId: "forest_soup", qty: 16 },
      { itemId: "moss_salve", qty: 10 },
    ];
    const starterHotbar = candidateHotbar.map((s) =>
      s && this.content.itemsById.has(s.itemId) ? s : null
    );
    const inventory: Array<InventorySlotState | null> = new Array(30).fill(null);
    const bank: Array<InventorySlotState | null> = new Array(30).fill(null);

    const player: SimPlayer = {
      id,
      name: cleanName,
      floor: spawn.floor,
      x: sx,
      y: sy,
      facing: Direction.Down,
      action: PlayerAction.Idle,
      hp: 420,
      maxHp: 420,
      gold: 1250,
      shards: 250,
      meleeXp: xpForLevel(12),
      miningXp: xpForLevel(5),
      woodcuttingXp: xpForLevel(1),
      hpStat: 14,
      defStat: 12,
      authUserId: authUser?.id ?? null,
      email: authUser?.email ?? null,
      leaseVersion: 1,
      loadout: this.sanitizeLoadout(loadout),
      moveX: 0,
      moveY: 0,
      lastMoveIntegrateAt: 0,
      portalCooldownUntil: 0,
      attacking: false,
      nextAttackAt: 0,
      miningNodeId: 0,
      miningProgressTicks: 0,
      speedBuffUntil: 0,
      strBuffUntil: 0,
      hadSpeedBuff: false,
      hadStrBuff: false,
      hotbar: starterHotbar,
      inventory,
      bank,
      selfDirty: true,
      pendingPersonalEvents: [],
    };
    this.players.set(id, player);
    return player;
  }

  removePlayer(id: number): SimPlayer | undefined {
    const p = this.players.get(id);
    this.players.delete(id);
    return p;
  }

  getPlayer(id: number): SimPlayer | undefined {
    return this.players.get(id);
  }

  private integratePlayerMovement(p: SimPlayer, now: number): void {
    if (p.lastMoveIntegrateAt <= 0) {
      p.lastMoveIntegrateAt = now - TICK_MS;
    }
    const elapsedMs = now - p.lastMoveIntegrateAt;
    if (elapsedMs <= 0) return;

    // Cap single integration slice at 150ms for strict server speed authority
    const dtSec = Math.min(0.15, elapsedMs / 1000);
    p.lastMoveIntegrateAt = now;

    const isMoving = Math.abs(p.moveX) > 0.05 || Math.abs(p.moveY) > 0.05;
    if (isMoving) {
      const stepped = stepPlayerPosition(
        this.content.world,
        p.x,
        p.y,
        p.moveX,
        p.moveY,
        dtSec,
        p.speedBuffUntil > now,
        p.floor
      );
      p.x = stepped.x;
      p.y = stepped.y;
      this.tryAutoTriggerPortal(p, now);
    }
  }

  private executePortalTransition(
    p: SimPlayer,
    portal: { targetFloor: number; targetX: number; targetY: number; label: string },
    now: number
  ): void {
    const prevFloor = p.floor;
    p.floor = portal.targetFloor;
    p.x = portal.targetX;
    p.y = portal.targetY;
    p.lastMoveIntegrateAt = now;
    p.portalCooldownUntil = now + 850;
    p.miningNodeId = 0;
    p.miningProgressTicks = 0;
    const floorTag =
      portal.targetFloor === 0
        ? "Surface"
        : portal.targetFloor > 0
        ? `Floor +${portal.targetFloor}`
        : `Floor ${portal.targetFloor}`;
    const verb =
      portal.targetFloor < prevFloor
        ? "Descended to"
        : portal.targetFloor > prevFloor
        ? "Ascended to"
        : "Entered";
    p.pendingPersonalEvents.push({
      kind: "toast",
      text: `${verb} ${portal.label} (${floorTag})`,
      tone: "info",
    });
  }

  private tryAutoTriggerPortal(p: SimPlayer, now: number): boolean {
    if (now < p.portalCooldownUntil) return false;
    const portal = this.content.world.getPortalAt(p.x, p.y, p.floor, 0.54);
    if (!portal) return false;
    this.executePortalTransition(p, portal, now);
    return true;
  }

  setPlayerInput(
    playerId: number,
    moveX: number,
    moveY: number,
    attacking: boolean,
    facing: Direction,
    now?: number
  ): void {
    const p = this.players.get(playerId);
    if (!p) return;

    // Integrate elapsed sub-tick time with the PREVIOUS input before applying the new input!
    // Prevents losing 10..99ms of sprint motion when a player releases movement mid-tick.
    if (now !== undefined) {
      if (p.lastMoveIntegrateAt <= 0) {
        p.lastMoveIntegrateAt = now;
      } else {
        this.integratePlayerMovement(p, now);
      }
    }

    const mag = Math.hypot(moveX, moveY);
    if (mag > 1) {
      p.moveX = moveX / mag;
      p.moveY = moveY / mag;
    } else if (mag < 0.08) {
      p.moveX = 0;
      p.moveY = 0;
    } else {
      p.moveX = moveX;
      p.moveY = moveY;
    }
    p.attacking = attacking;
    if (mag >= 0.08) {
      p.facing = vectorToDirection(p.moveX, p.moveY, facing);
      // Authentic CoA feel: moving immediately stops auto-mining
      if (p.miningNodeId !== 0) {
        p.miningNodeId = 0;
        p.miningProgressTicks = 0;
      }
    } else if (attacking && p.miningNodeId !== 0) {
      p.miningNodeId = 0;
      p.miningProgressTicks = 0;
    }
  }

  setPlayerLoadout(playerId: number, loadout: CosmeticLoadout): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.loadout = this.sanitizeLoadout(loadout);
    const dye = this.content.dyesById.get(p.loadout.dyeId);
    p.pendingPersonalEvents.push({
      kind: "toast",
      text: `Equipped look (${dye?.name ?? "Custom Dye"})`,
      tone: "info",
    });
  }

  handleInteract(playerId: number, now: number): void {
    const p = this.players.get(playerId);
    if (!p) return;

    // 1. Prioritize picking up nearby loot drops on the SAME floor (respecting 30s private killer lock)
    let closestLoot: SimLootDrop | null = null;
    let closestLootDist = INTERACT_RANGE_TILES;
    for (const loot of this.loots.values()) {
      if (loot.floor !== p.floor) continue;
      const canPickup = loot.ownerId === 0 || loot.ownerId === p.id || now >= loot.lockUntil;
      if (!canPickup) continue;
      const d = distanceTiles(p.x, p.y, loot.x, loot.y);
      if (d <= closestLootDist) {
        closestLootDist = d;
        closestLoot = loot;
      }
    }

    if (closestLoot) {
      const added = this.addItemToInventory(p, closestLoot.itemId, closestLoot.qty);
      if (added) {
        this.loots.delete(closestLoot.id);
        const itemDef = this.content.itemsById.get(closestLoot.itemId);
        p.pendingPersonalEvents.push({
          kind: "toast",
          text: `Looted +${closestLoot.qty} ${itemDef?.name ?? closestLoot.itemId}`,
          tone: "gain",
        });
        p.selfDirty = true;
      } else {
        p.pendingPersonalEvents.push({
          kind: "toast",
          text: "Your backpack is full!",
          tone: "warn",
        });
      }
      return;
    }

    // 2. Check nearby stairs / ladder floor portal within Interact range (Tibia + CoA hybrid!)
    if (now >= p.portalCooldownUntil) {
      const nearPortal = this.content.world.getPortalAt(p.x, p.y, p.floor, INTERACT_RANGE_TILES);
      if (nearPortal) {
        this.executePortalTransition(p, nearPortal, now);
        return;
      }
    }

    // 3. Otherwise check nearest active ore/resource node on the SAME floor within Interact range
    let closestNode: SimResourceNode | null = null;
    let closestNodeDist = INTERACT_RANGE_TILES;
    for (const node of this.nodes.values()) {
      if (node.floor !== p.floor || node.charges <= 0) continue;
      const d = distanceTiles(p.x, p.y, node.x, node.y);
      if (d <= closestNodeDist) {
        closestNodeDist = d;
        closestNode = node;
      }
    }

    if (closestNode) {
      p.miningNodeId = closestNode.id;
      p.miningProgressTicks = 0;
      p.facing = vectorToDirection(closestNode.x - p.x, closestNode.y - p.y, p.facing);
      p.action = PlayerAction.Mine;
      const verb = closestNode.def.skill === "woodcutting" ? "Chopping" : "Mining";
      p.pendingPersonalEvents.push({
        kind: "toast",
        text: `${verb} ${closestNode.def.name}...`,
        tone: "info",
      });
    }
  }

  private isNearBankChest(p: SimPlayer): boolean {
    for (const prop of this.content.world.props) {
      if (prop.floor !== p.floor || prop.kind !== "bank_chest") continue;
      if (distanceTiles(p.x, p.y, prop.x, prop.y) <= INTERACT_RANGE_TILES + 1.2) {
        return true;
      }
    }
    return false;
  }

  private addItemToContainer(
    container: Array<InventorySlotState | null>,
    itemId: string,
    qty: number
  ): boolean {
    const def = this.content.itemsById.get(itemId);
    if (def?.stackable !== false) {
      for (const slot of container) {
        if (slot && slot.itemId === itemId) {
          slot.qty += qty;
          return true;
        }
      }
    }
    for (let i = 0; i < container.length; i++) {
      if (container[i] === null) {
        container[i] = { itemId, qty };
        return true;
      }
    }
    return false;
  }

  /**
   * 100% server-authoritative Town Bank deposit / withdraw transfer.
   * Validates player proximity to a bank_chest prop, bounds, and atomic slot transfer.
   */
  handleBankTransfer(
    playerId: number,
    direction: "deposit" | "withdraw",
    slotIndex: number,
    qty: number
  ): boolean {
    const p = this.players.get(playerId);
    if (!p) return false;
    if (!this.isNearBankChest(p)) {
      p.pendingPersonalEvents.push({
        kind: "toast",
        text: "Move closer to the Town Bank chest.",
        tone: "warn",
      });
      return false;
    }

    const src = direction === "deposit" ? p.inventory : p.bank;
    const dst = direction === "deposit" ? p.bank : p.inventory;
    if (slotIndex < 0 || slotIndex >= src.length) return false;
    const slot = src[slotIndex];
    if (!slot || slot.qty <= 0) return false;

    const moveQty = Math.max(1, Math.min(slot.qty, Math.floor(qty)));
    const ok = this.addItemToContainer(dst, slot.itemId, moveQty);
    if (!ok) {
      p.pendingPersonalEvents.push({
        kind: "toast",
        text: direction === "deposit" ? "Your bank vault is full!" : "Your backpack is full!",
        tone: "warn",
      });
      return false;
    }

    const itemName = this.content.itemsById.get(slot.itemId)?.name ?? slot.itemId;
    slot.qty -= moveQty;
    if (slot.qty <= 0) {
      src[slotIndex] = null;
    }
    p.selfDirty = true;
    p.pendingPersonalEvents.push({
      kind: "toast",
      text:
        direction === "deposit"
          ? `Stored ×${moveQty} ${itemName} in Bank`
          : `Withdrew ×${moveQty} ${itemName}`,
      tone: "gain",
    });
    return true;
  }

  handleUseHotbarSlot(playerId: number, slotIndex: number, now: number): WorldEvent[] {
    const p = this.players.get(playerId);
    if (!p || slotIndex < 0 || slotIndex >= p.hotbar.length) return [];
    const slot = p.hotbar[slotIndex];
    if (!slot || slot.qty <= 0) return [];
    const item = this.content.itemsById.get(slot.itemId);
    if (!item || item.category !== "consumable") return [];

    const events: WorldEvent[] = [];
    let consumed = false;

    if (item.healAmount && p.hp < p.maxHp) {
      const before = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + item.healAmount);
      const healed = p.hp - before;
      if (healed > 0) {
        consumed = true;
        events.push({
          kind: "damage",
          targetType: "player",
          targetId: p.id,
          floor: p.floor,
          x: p.x,
          y: p.y,
          amount: healed,
          isCrit: false,
          isHeal: true,
        });
      }
    } else if (item.healAmount && p.hp >= p.maxHp) {
      p.pendingPersonalEvents.push({
        kind: "toast",
        text: "Health is already full.",
        tone: "info",
      });
      return [];
    }

    if (item.buffType === "speed" && item.buffDurationSec) {
      p.speedBuffUntil = now + item.buffDurationSec * 1000;
      p.hadSpeedBuff = true;
      consumed = true;
      p.pendingPersonalEvents.push({
        kind: "toast",
        text: `Speed boost active (+35% for ${item.buffDurationSec}s)`,
        tone: "gain",
      });
    } else if (item.buffType === "strength" && item.buffDurationSec) {
      p.strBuffUntil = now + item.buffDurationSec * 1000;
      p.hadStrBuff = true;
      consumed = true;
      p.pendingPersonalEvents.push({
        kind: "toast",
        text: `Fury active (+28% Melee DMG for ${item.buffDurationSec}s)`,
        tone: "gain",
      });
    }

    if (consumed) {
      slot.qty -= 1;
      if (slot.qty <= 0) {
        p.hotbar[slotIndex] = null;
      }
      p.selfDirty = true;
    }

    return events;
  }

  private addItemToInventory(p: SimPlayer, itemId: string, qty: number): boolean {
    const def = this.content.itemsById.get(itemId);
    // If consumable already on hotbar, top up hotbar stack first!
    if (def?.category === "consumable") {
      for (const slot of p.hotbar) {
        if (slot && slot.itemId === itemId) {
          slot.qty += qty;
          return true;
        }
      }
    }
    // Stack into existing backpack slot
    if (def?.stackable !== false) {
      for (const slot of p.inventory) {
        if (slot && slot.itemId === itemId) {
          slot.qty += qty;
          return true;
        }
      }
    }
    // Place in first empty backpack slot
    for (let i = 0; i < p.inventory.length; i++) {
      if (p.inventory[i] === null) {
        p.inventory[i] = { itemId, qty };
        return true;
      }
    }
    return false;
  }

  getSelfState(p: SimPlayer, now: number): SelfPlayerState {
    const activeBuffs: SelfPlayerState["activeBuffs"] = [];
    if (p.speedBuffUntil > now) {
      activeBuffs.push({
        id: "speed",
        label: "Swiftness",
        remainingSec: Math.ceil((p.speedBuffUntil - now) / 1000),
      });
    }
    if (p.strBuffUntil > now) {
      activeBuffs.push({
        id: "strength",
        label: "Fury",
        remainingSec: Math.ceil((p.strBuffUntil - now) / 1000),
      });
    }
    return {
      gold: p.gold,
      shards: p.shards,
      meleeXp: p.meleeXp,
      miningXp: p.miningXp,
      woodcuttingXp: p.woodcuttingXp,
      hpStat: p.hpStat,
      defStat: p.defStat,
      hotbar: p.hotbar.map((s) => (s ? { ...s } : null)),
      inventory: p.inventory.map((s) => (s ? { ...s } : null)),
      bank: p.bank.map((s) => (s ? { ...s } : null)),
      activeBuffs,
    };
  }

  step(now: number): TickOutput {
    this.tickCount++;
    const dtSec = TICK_MS / 1000;
    const broadcastEvents: WorldEvent[] = [];
    const personalEvents = new Map<number, WorldEvent[]>();
    const dirtySelfStates = new Map<number, SelfPlayerState>();
    const chatBroadcasts: TickOutput["chatBroadcasts"] = [];

    // 1. Update resource node respawns
    for (const node of this.nodes.values()) {
      if (node.charges <= 0 && node.respawnAt > 0 && now >= node.respawnAt) {
        node.charges = node.maxCharges;
        node.respawnAt = 0;
      }
    }

    // 2. Expire old loot drops & release 30s private killer locks
    for (const [id, loot] of this.loots) {
      if (now >= loot.despawnAt) {
        this.loots.delete(id);
      } else if (loot.ownerId !== 0 && now >= loot.lockUntil) {
        loot.ownerId = 0;
      }
    }

    // 3. Process players: movement, buff expiry, hold-to-attack melee AoE, auto-mining
    for (const p of this.players.values()) {
      // Buff wear-off notifications (just like CoA screenshot 05!)
      if (p.hadSpeedBuff && p.speedBuffUntil <= now) {
        p.hadSpeedBuff = false;
        p.pendingPersonalEvents.push({
          kind: "toast",
          text: "Your speed boost has worn off.",
          tone: "warn",
        });
        p.selfDirty = true;
      }
      if (p.hadStrBuff && p.strBuffUntil <= now) {
        p.hadStrBuff = false;
        p.pendingPersonalEvents.push({
          kind: "toast",
          text: "Your fury boost has worn off.",
          tone: "warn",
        });
        p.selfDirty = true;
      }
      // Refresh buff countdown timers every 10 ticks while active
      if ((p.speedBuffUntil > now || p.strBuffUntil > now) && this.tickCount % 10 === 0) {
        p.selfDirty = true;
      }

      // Passive gentle HP regen when out of immediate lethal danger (3 HP/sec)
      if (p.hp < p.maxHp && this.tickCount % 10 === 0) {
        p.hp = Math.min(p.maxHp, p.hp + 3);
      }

      // Sub-tick authoritative directional movement with shared tile wall-sliding
      this.integratePlayerMovement(p, now);
      const isMoving = Math.abs(p.moveX) > 0.05 || Math.abs(p.moveY) > 0.05;
      if (isMoving) {
        p.action = PlayerAction.Walk;
      } else if (p.miningNodeId === 0) {
        p.action = PlayerAction.Idle;
      }

      // Hold-to-attack implicit Melee AoE!
      if (p.attacking) {
        p.action = PlayerAction.Attack;
        if (now >= p.nextAttackAt) {
          p.nextAttackAt = now + MELEE_COOLDOWN_MS;
          const hitCount = this.performPlayerMeleeAoE(p, now, broadcastEvents, chatBroadcasts);
          broadcastEvents.push({
            kind: "swing",
            playerId: p.id,
            floor: p.floor,
            x: p.x,
            y: p.y,
            facing: p.facing,
            hitCount,
          });
        }
      }

      // Auto-mining loop (walk up + Interact once -> mines until moved away / depleted / full)
      if (p.miningNodeId !== 0 && !isMoving && !p.attacking) {
        const node = this.nodes.get(p.miningNodeId);
        if (
          !node ||
          node.floor !== p.floor ||
          node.charges <= 0 ||
          distanceTiles(p.x, p.y, node.x, node.y) > INTERACT_RANGE_TILES + 0.35
        ) {
          p.miningNodeId = 0;
          p.miningProgressTicks = 0;
          p.action = PlayerAction.Idle;
        } else {
          p.action = PlayerAction.Mine;
          p.miningProgressTicks++;
          if (p.miningProgressTicks >= node.def.harvestTicks) {
            p.miningProgressTicks = 0;
            const isWoodcutting = node.def.skill === "woodcutting";
            const hasConfiguredYield = this.content.itemsById.has(node.def.yieldItemId);
            const added = hasConfiguredYield
              ? this.addItemToInventory(p, node.def.yieldItemId, 1)
              : true;
            if (!added) {
              p.miningNodeId = 0;
              p.action = PlayerAction.Idle;
              p.pendingPersonalEvents.push({
                kind: "toast",
                text: `Backpack full! Stopped ${isWoodcutting ? "chopping" : "mining"}.`,
                tone: "warn",
              });
            } else {
              const prevSkillLvl = levelFromXp(isWoodcutting ? p.woodcuttingXp : p.miningXp);
              if (isWoodcutting) {
                p.woodcuttingXp += node.def.xpReward;
              } else {
                p.miningXp += node.def.xpReward;
              }
              const newSkillLvl = levelFromXp(isWoodcutting ? p.woodcuttingXp : p.miningXp);
              node.charges = Math.max(0, node.charges - 1);
              const depleted = node.charges === 0;
              if (depleted) {
                node.respawnAt = now + node.def.respawnSec * 1000;
                p.miningNodeId = 0;
                p.action = PlayerAction.Idle;
              }
              p.selfDirty = true;
              broadcastEvents.push({
                kind: "mine_hit",
                playerId: p.id,
                nodeId: node.id,
                floor: node.floor,
                x: node.x,
                y: node.y,
                depleted,
                itemId: node.def.yieldItemId,
                xp: node.def.xpReward,
              });
              if (newSkillLvl > prevSkillLvl) {
                p.pendingPersonalEvents.push({
                  kind: "toast",
                  text: `${isWoodcutting ? "Woodcutting" : "Mining"} Level Up! Level ${newSkillLvl}`,
                  tone: "gain",
                });
              }
            }
          }
        }
      }
    }

    // 4. Update monsters: Server-side A* pathfinding chase, leash return, melee attacks, respawns
    for (const mob of this.monsters.values()) {
      this.stepMonster(mob, now, dtSec, broadcastEvents);
    }

    // 5. Flush personal events & dirty self states
    for (const p of this.players.values()) {
      if (p.pendingPersonalEvents.length > 0) {
        personalEvents.set(p.id, p.pendingPersonalEvents.splice(0));
      }
      if (p.selfDirty) {
        p.selfDirty = false;
        dirtySelfStates.set(p.id, this.getSelfState(p, now));
      }
    }

    // 6. Build 10 Hz world snapshot
    const players: NetPlayer[] = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id,
        name: p.name,
        floor: p.floor,
        x: p.x,
        y: p.y,
        facing: p.facing,
        action: p.action,
        hp: p.hp,
        maxHp: p.maxHp,
        level: levelFromXp(p.meleeXp),
        miningNodeId: p.miningNodeId,
        speedBuffSec: Math.max(0, (p.speedBuffUntil - now) / 1000),
        strBuffSec: Math.max(0, (p.strBuffUntil - now) / 1000),
        loadout: p.loadout,
      });
    }

    const monsters: NetMonster[] = [];
    for (const m of this.monsters.values()) {
      if (m.state === MonsterState.Dead) continue;
      monsters.push({
        id: m.id,
        defId: m.def.id,
        floor: m.floor,
        x: m.x,
        y: m.y,
        hp: m.hp,
        maxHp: m.maxHp,
        state: m.state,
        facing: m.facing,
      });
    }

    const nodes: NetResourceNode[] = [];
    for (const n of this.nodes.values()) {
      nodes.push({
        id: n.id,
        defId: n.def.id,
        floor: n.floor,
        x: n.x,
        y: n.y,
        charges: n.charges,
        maxCharges: n.maxCharges,
        respawnSec: n.respawnAt > now ? (n.respawnAt - now) / 1000 : 0,
      });
    }

    const loots: NetLootDrop[] = [];
    for (const l of this.loots.values()) {
      loots.push({
        id: l.id,
        itemId: l.itemId,
        qty: l.qty,
        floor: l.floor,
        x: l.x,
        y: l.y,
        ownerId: l.ownerId,
      });
    }

    return {
      tick: this.tickCount,
      now,
      snapshot: { players, monsters, nodes, loots },
      broadcastEvents,
      personalEvents,
      dirtySelfStates,
      chatBroadcasts,
    };
  }

  private performPlayerMeleeAoE(
    p: SimPlayer,
    now: number,
    broadcastEvents: WorldEvent[],
    chatBroadcasts: TickOutput["chatBroadcasts"]
  ): number {
    const weaponDef = this.content.cosmeticsById.get(p.loadout.weaponId);
    const weaponPower = weaponDef?.attackPowerBonus ?? 18;
    const meleeLevel = levelFromXp(p.meleeXp);
    const hasStrengthBuff = p.strBuffUntil > now;

    let hits = 0;
    for (const mob of this.monsters.values()) {
      if (mob.state === MonsterState.Dead || mob.floor !== p.floor) continue;
      if (!isWithinMeleeAoE(p.x, p.y, mob.x, mob.y, MELEE_RANGE_TILES)) continue;

      hits++;
      const roll = rollMeleeDamage({ meleeLevel, weaponPower, hasStrengthBuff });
      mob.hp = Math.max(0, mob.hp - roll.damage);
      mob.lastDamagedAt = now;

      broadcastEvents.push({
        kind: "damage",
        targetType: "monster",
        targetId: mob.id,
        floor: mob.floor,
        x: mob.x,
        y: mob.y,
        amount: roll.damage,
        isCrit: roll.isCrit,
        isHeal: false,
      });

      if (mob.def.isDummy || mob.def.aggroBehavior === "dummy") {
        // Training dummy grants tiny practice XP and never dies/aggros
        p.meleeXp += 4;
        p.selfDirty = true;
        if (mob.hp < mob.maxHp * 0.25) {
          mob.hp = mob.maxHp;
        }
        continue;
      }

      if (mob.hp <= 0) {
        this.handleMonsterDeath(mob, p, now, broadcastEvents, chatBroadcasts);
        continue;
      }

      // Authentic CoA reaction to being attacked:
      // 1. Timid mobs (e.g. Chickens) immediately flee away from the attacker
      // 2. Neutral/Aggressive mobs aggro onto attacker, or switch to Flee if HP <= fleeHpPercent
      mob.targetPlayerId = mob.targetPlayerId ?? p.id;
      const shouldFleeLowHp =
        mob.def.fleeHpPercent > 0 && mob.hp / mob.maxHp <= mob.def.fleeHpPercent;

      if (mob.def.aggroBehavior === "timid" || shouldFleeLowHp) {
        mob.targetPlayerId = p.id;
        mob.state = MonsterState.Flee;
        mob.fleeUntil = now + 6500;
        mob.path = [];
        mob.repathCooldownTicks = 0;
      } else if (mob.state !== MonsterState.Flee) {
        mob.state = MonsterState.Chase;
        mob.repathCooldownTicks = 0;
      }
    }
    return hits;
  }

  private handleMonsterDeath(
    mob: SimMonster,
    killer: SimPlayer,
    now: number,
    broadcastEvents: WorldEvent[],
    chatBroadcasts: TickOutput["chatBroadcasts"]
  ): void {
    mob.state = MonsterState.Dead;
    mob.targetPlayerId = null;
    mob.path = [];
    mob.respawnAt = now + mob.def.respawnSec * 1000;

    // Direction of killing blow (killer -> mob) so loot arcs & death splats fly naturally away from the hit!
    let hitDirX = mob.x - killer.x;
    let hitDirY = mob.y - killer.y;
    const hitMag = Math.hypot(hitDirX, hitDirY);
    if (hitMag > 0.05) {
      hitDirX /= hitMag;
      hitDirY /= hitMag;
    } else {
      hitDirX = killer.facing === Direction.Right ? 1 : killer.facing === Direction.Left ? -1 : 0;
      hitDirY = killer.facing === Direction.Down ? 1 : killer.facing === Direction.Up ? -1 : 0;
    }

    broadcastEvents.push({
      kind: "mob_death",
      monsterId: mob.id,
      defId: mob.def.id,
      floor: mob.floor,
      x: mob.x,
      y: mob.y,
      hitDirX,
      hitDirY,
    });

    // Award Melee XP & Gold
    const prevLvl = levelFromXp(killer.meleeXp);
    killer.meleeXp += mob.def.xpReward;
    const newLvl = levelFromXp(killer.meleeXp);
    const goldGain =
      mob.def.goldMin +
      Math.floor(Math.random() * Math.max(1, mob.def.goldMax - mob.def.goldMin + 1));
    killer.gold += goldGain;
    killer.selfDirty = true;

    if (newLvl > prevLvl) {
      killer.maxHp += 15;
      killer.hp = killer.maxHp;
      killer.pendingPersonalEvents.push({
        kind: "toast",
        text: `Combat Level Up! Reached Level ${newLvl}`,
        tone: "gain",
      });
      chatBroadcasts.push({
        channel: ChatChannel.System,
        senderName: "Server",
        text: `${killer.name} reached Melee Level ${newLvl}!`,
        timestamp: now,
      });
    }

    // Roll monster drop table & launch loot snappily along the direction of the killing hit!
    const baseHitAngle = Math.atan2(hitDirY, hitDirX);
    let droppedIdx = 0;
    for (const drop of mob.def.dropTable) {
      if (!this.content.itemsById.has(drop.itemId)) continue;
      if (Math.random() <= drop.chance) {
        const qty =
          drop.minQty +
          Math.floor(Math.random() * Math.max(1, drop.maxQty - drop.minQty + 1));
        const fanOffset = (droppedIdx === 0 ? 0 : droppedIdx % 2 === 1 ? 0.36 : -0.36) + (Math.random() - 0.5) * 0.34;
        const angle = baseHitAngle + fanOffset;
        const desiredDist = 0.8 + Math.random() * 0.45;
        let lx = mob.x;
        let ly = mob.y;
        // Step back smoothly if the full arc distance hits a wall/water tile
        for (const frac of [1, 0.72, 0.45, 0.25]) {
          const cx = mob.x + Math.cos(angle) * desiredDist * frac;
          const cy = mob.y + Math.sin(angle) * desiredDist * frac;
          if (this.content.world.isPosWalkable(cx, cy, 0.18, mob.floor)) {
            lx = cx;
            ly = cy;
            break;
          }
        }
        droppedIdx++;
        const id = this.nextLootId++;
        this.loots.set(id, {
          id,
          itemId: drop.itemId,
          qty,
          floor: mob.floor,
          x: lx,
          y: ly,
          ownerId: killer.id,
          lockUntil: now + LOOT_PRIVATE_LOCK_MS,
          despawnAt: now + LOOT_DESPAWN_MS,
        });
        broadcastEvents.push({
          kind: "loot_drop",
          lootId: id,
          floor: mob.floor,
          fromX: mob.x,
          fromY: mob.y,
          toX: lx,
          toY: ly,
        });
      }
    }
  }

  private stepMonster(
    mob: SimMonster,
    now: number,
    dtSec: number,
    broadcastEvents: WorldEvent[]
  ): void {
    if (mob.def.isDummy || mob.def.aggroBehavior === "dummy") {
      if (mob.hp < mob.maxHp && now - mob.lastDamagedAt > 2500) {
        mob.hp = mob.maxHp;
      }
      return;
    }

    if (mob.state === MonsterState.Dead) {
      if (now >= mob.respawnAt) {
        mob.x = mob.spawnX;
        mob.y = mob.spawnY;
        mob.hp = mob.maxHp;
        mob.state = MonsterState.Idle;
        mob.targetPlayerId = null;
        mob.path = [];
        mob.wanderWaitUntil = now + 1000 + Math.floor(Math.random() * 2500);
      }
      return;
    }

    // Validate current target & leash rules (if target stepped onto another floor, disengage!)
    let target = mob.targetPlayerId !== null ? this.players.get(mob.targetPlayerId) : undefined;
    if (target && target.floor !== mob.floor) {
      target = undefined;
      mob.targetPlayerId = null;
      mob.state = MonsterState.Return;
      mob.path = findPathAStar(this.content.world, mob.x, mob.y, mob.spawnX, mob.spawnY, 240, mob.floor);
    }
    if (target && mob.state !== MonsterState.Flee) {
      const distFromSpawn = distanceTiles(mob.x, mob.y, mob.spawnX, mob.spawnY);
      const distTargetFromSpawn = distanceTiles(target.x, target.y, mob.spawnX, mob.spawnY);
      if (
        distFromSpawn > mob.def.leashRangeTiles ||
        distTargetFromSpawn > mob.def.leashRangeTiles + 2
      ) {
        target = undefined;
        mob.targetPlayerId = null;
        mob.state = MonsterState.Return;
        mob.path = findPathAStar(this.content.world, mob.x, mob.y, mob.spawnX, mob.spawnY, 240, mob.floor);
      }
    }

    // Proximity aggro scan: ONLY aggressive mobs on the SAME floor proactively chase nearby players!
    // Neutral & timid mobs stay peacefully around spawn until attacked.
    if (
      !target &&
      mob.state === MonsterState.Idle &&
      mob.def.aggroBehavior === "aggressive" &&
      mob.def.aggroRangeTiles > 0
    ) {
      let bestDist = mob.def.aggroRangeTiles;
      for (const p of this.players.values()) {
        if (p.floor !== mob.floor) continue;
        const d = distanceTiles(mob.x, mob.y, p.x, p.y);
        if (d <= bestDist) {
          bestDist = d;
          target = p;
        }
      }
      if (target) {
        mob.targetPlayerId = target.id;
        mob.state = MonsterState.Chase;
        mob.path = [];
        mob.repathCooldownTicks = 0;
      }
    }

    // Returning home to spawn (regenerates HP if unprovoked)
    if (mob.state === MonsterState.Return) {
      const distHome = distanceTiles(mob.x, mob.y, mob.spawnX, mob.spawnY);
      if (distHome < 0.55) {
        mob.x = mob.spawnX;
        mob.y = mob.spawnY;
        mob.hp = mob.maxHp;
        mob.state = MonsterState.Idle;
        mob.targetPlayerId = null;
        mob.path = [];
        mob.wanderWaitUntil = now + 1500 + Math.floor(Math.random() * 2500);
      } else {
        mob.hp = Math.min(mob.maxHp, mob.hp + 15);
        if (mob.path.length === 0) {
          mob.path = findPathAStar(this.content.world, mob.x, mob.y, mob.spawnX, mob.spawnY, 240, mob.floor);
        }
        this.followMobPath(mob, mob.spawnX, mob.spawnY, dtSec, 1.15);
      }
      return;
    }

    // Fleeing state (timid mobs on hit OR neutral/aggressive mobs at low HP)
    if (mob.state === MonsterState.Flee) {
      const threat = target;
      const distToThreat = threat ? distanceTiles(mob.x, mob.y, threat.x, threat.y) : Infinity;
      const safeDist = Math.max(7.5, mob.def.aggroRangeTiles + 2.5);
      const calmedDown =
        !threat ||
        distToThreat >= safeDist ||
        (now >= mob.fleeUntil && now - mob.lastDamagedAt > 4000);

      if (calmedDown) {
        mob.targetPlayerId = null;
        mob.state = MonsterState.Return;
        mob.path = findPathAStar(this.content.world, mob.x, mob.y, mob.spawnX, mob.spawnY, 240, mob.floor);
        return;
      }

      mob.repathCooldownTicks--;
      if (mob.repathCooldownTicks <= 0 || mob.path.length === 0) {
        const escapeGoal = this.pickFleeDestination(mob, threat!.x, threat!.y);
        if (escapeGoal) {
          mob.path = findPathAStar(
            this.content.world,
            mob.x,
            mob.y,
            escapeGoal.x,
            escapeGoal.y,
            240,
            mob.floor
          );
        }
        mob.repathCooldownTicks = 5;
      }
      if (mob.path.length > 0) {
        this.followMobPath(
          mob,
          mob.path[0]!.x,
          mob.path[0]!.y,
          dtSec,
          mob.def.fleeSpeedMult
        );
      }
      return;
    }

    // Idle state: gently stroll around initial spawn within wanderRadiusTiles (CoA feel!)
    if (!target) {
      mob.state = MonsterState.Idle;
      this.stepIdleWander(mob, now, dtSec);
      return;
    }

    // Check orthogonal low-HP flee threshold during combat too
    if (mob.def.fleeHpPercent > 0 && mob.hp / mob.maxHp <= mob.def.fleeHpPercent) {
      mob.state = MonsterState.Flee;
      mob.fleeUntil = now + 6500;
      mob.path = [];
      mob.repathCooldownTicks = 0;
      return;
    }

    const distToTarget = distanceTiles(mob.x, mob.y, target.x, target.y);
    if (distToTarget <= mob.def.attackRangeTiles) {
      mob.state = MonsterState.Attack;
      mob.facing = vectorToDirection(target.x - mob.x, target.y - mob.y, mob.facing);
      if (now >= mob.nextAttackAt && mob.def.damage > 0) {
        mob.nextAttackAt = now + mob.def.attackCooldownMs;
        const mitigated = Math.max(
          2,
          Math.round(mob.def.damage * (0.85 + Math.random() * 0.3) - target.defStat * 0.25)
        );
        target.hp = Math.max(0, target.hp - mitigated);
        broadcastEvents.push({
          kind: "damage",
          targetType: "player",
          targetId: target.id,
          floor: target.floor,
          x: target.x,
          y: target.y,
          amount: mitigated,
          isCrit: false,
          isHeal: false,
        });

        if (target.hp <= 0) {
          this.handlePlayerDeath(target);
          mob.targetPlayerId = null;
          mob.state = MonsterState.Return;
          mob.path = findPathAStar(this.content.world, mob.x, mob.y, mob.spawnX, mob.spawnY, 240, mob.floor);
        }
      }
    } else {
      mob.state = MonsterState.Chase;
      mob.repathCooldownTicks--;
      if (mob.repathCooldownTicks <= 0 || mob.path.length === 0) {
        mob.path = findPathAStar(this.content.world, mob.x, mob.y, target.x, target.y, 240, mob.floor);
        mob.repathCooldownTicks = 4; // Recompute A* every 400ms
      }
      this.followMobPath(mob, target.x, target.y, dtSec, 1.0);
    }
  }

  private stepIdleWander(mob: SimMonster, now: number, dtSec: number): void {
    if (mob.def.wanderRadiusTiles <= 0 || mob.def.speedTilesPerSec <= 0) return;

    if (mob.path.length > 0) {
      this.followMobPath(
        mob,
        mob.path[0]!.x,
        mob.path[0]!.y,
        dtSec,
        mob.def.wanderSpeedMult
      );
      if (mob.path.length === 0) {
        // Finished strolling — pause cleanly using mob-specific CoA cadence (snappy for chickens, slower for golems)
        const [minPause, maxPause] = mob.def.wanderPauseMs;
        const span = Math.max(0, maxPause - minPause);
        mob.wanderWaitUntil = now + minPause + Math.floor(Math.random() * (span + 1));
      }
      return;
    }

    if (now < mob.wanderWaitUntil) return;

    // Pick a short walkable wander destination near initial spawn on the SAME floor
    for (let attempt = 0; attempt < 6; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 0.75 + Math.random() * Math.min(mob.def.wanderRadiusTiles, 2.35);
      const tx = Math.floor(mob.spawnX + Math.cos(angle) * dist);
      const ty = Math.floor(mob.spawnY + Math.sin(angle) * dist);
      if (!this.content.world.isTileWalkable(tx, ty, mob.floor)) continue;
      if (distanceTiles(mob.x, mob.y, tx + 0.5, ty + 0.5) < 0.7) continue;

      const path = findPathAStar(this.content.world, mob.x, mob.y, tx + 0.5, ty + 0.5, 80, mob.floor);
      if (path.length > 0) {
        mob.path = path;
        return;
      }
    }
    mob.wanderWaitUntil = now + 2000;
  }

  /** Choose a walkable escape tile away from the attacker while staying within leash radius */
  private pickFleeDestination(mob: SimMonster, threatX: number, threatY: number): GridPoint | null {
    const awayDx = mob.x - threatX;
    const awayDy = mob.y - threatY;
    const baseAngle =
      Math.hypot(awayDx, awayDy) > 0.05
        ? Math.atan2(awayDy, awayDx)
        : Math.random() * Math.PI * 2;

    const curDistToThreat = distanceTiles(mob.x, mob.y, threatX, threatY);
    const angleOffsets = [0, 0.55, -0.55, 1.1, -1.1, 1.75, -1.75, 2.4, -2.4];
    const probeDistances = [4.5, 3.2, 2.2];

    let best: { x: number; y: number; score: number } | null = null;
    for (const dist of probeDistances) {
      for (const offset of angleOffsets) {
        const a = baseAngle + offset;
        const cx = Math.floor(mob.x + Math.cos(a) * dist);
        const cy = Math.floor(mob.y + Math.sin(a) * dist);
        if (!this.content.world.isTileWalkable(cx, cy, mob.floor)) continue;

        const gx = cx + 0.5;
        const gy = cy + 0.5;
        const fromSpawn = distanceTiles(gx, gy, mob.spawnX, mob.spawnY);
        if (fromSpawn > mob.def.leashRangeTiles) continue;

        const fromThreat = distanceTiles(gx, gy, threatX, threatY);
        const score = fromThreat - curDistToThreat - Math.abs(offset) * 0.4;
        if (!best || score > best.score) {
          best = { x: gx, y: gy, score };
        }
      }
      if (best && best.score > 1.2) break;
    }

    return best ? { x: best.x, y: best.y } : null;
  }

  private followMobPath(
    mob: SimMonster,
    fallbackX: number,
    fallbackY: number,
    dtSec: number,
    speedMult: number
  ): void {
    const stepDist = mob.def.speedTilesPerSec * speedMult * dtSec;
    const waypoint = mob.path[0] ?? { x: fallbackX, y: fallbackY };
    const dx = waypoint.x - mob.x;
    const dy = waypoint.y - mob.y;
    const d = Math.hypot(dx, dy);

    if (d <= stepDist) {
      if (this.content.world.isPosWalkable(waypoint.x, waypoint.y, 0.25, mob.floor)) {
        mob.x = waypoint.x;
        mob.y = waypoint.y;
      }
      if (mob.path.length > 0) mob.path.shift();
    } else if (d > 0.001) {
      const nx = mob.x + (dx / d) * stepDist;
      const ny = mob.y + (dy / d) * stepDist;
      if (this.content.world.isPosWalkable(nx, ny, 0.25, mob.floor)) {
        mob.x = nx;
        mob.y = ny;
      } else {
        // Recompute A* next tick if blocked
        mob.path = [];
        mob.repathCooldownTicks = 0;
      }
      mob.facing = vectorToDirection(dx, dy, mob.facing);
    }
  }

  private handlePlayerDeath(p: SimPlayer): void {
    const spawn = this.content.world.playerSpawns[0] ?? { x: 17.5, y: 13.5, floor: 0 };
    const goldLost = Math.floor(p.gold * 0.05);
    p.gold = Math.max(0, p.gold - goldLost);
    p.hp = p.maxHp;
    p.floor = spawn.floor;
    p.x = spawn.x;
    p.y = spawn.y;
    p.lastMoveIntegrateAt = 0;
    p.miningNodeId = 0;
    p.selfDirty = true;
    p.pendingPersonalEvents.push({
      kind: "toast",
      text: `Defeated! Returned to Varendal Glade (-${goldLost} gold).`,
      tone: "warn",
    });
  }
}
