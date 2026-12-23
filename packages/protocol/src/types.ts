import type { ChatChannel, CosmeticLoadout, Direction, MonsterState, PlayerAction } from "@varendal/shared";

export const Opcode = {
  // Client -> Server
  C2S_JOIN: 0x01,
  C2S_INPUT: 0x02,
  C2S_INTERACT: 0x03,
  C2S_USE_SLOT: 0x04,
  C2S_SET_LOADOUT: 0x05,
  C2S_CHAT: 0x06,
  C2S_PING: 0x07,
  C2S_RESPAWN: 0x08,
  C2S_BANK_TRANSFER: 0x09,

  // Server -> Client
  S2C_WELCOME: 0x81,
  S2C_SNAPSHOT: 0x82,
  S2C_EVENTS: 0x83,
  S2C_SELF_STATE: 0x84,
  S2C_CHAT: 0x85,
  S2C_PONG: 0x86,
} as const;

export type ClientPacket =
  | { op: typeof Opcode.C2S_JOIN; name: string; loadout: CosmeticLoadout; accessToken?: string }
  | {
      op: typeof Opcode.C2S_INPUT;
      seq: number;
      moveX: number; // -1..1
      moveY: number; // -1..1
      attacking: boolean;
      facing: Direction;
    }
  | { op: typeof Opcode.C2S_INTERACT }
  | { op: typeof Opcode.C2S_USE_SLOT; slotIndex: number }
  | { op: typeof Opcode.C2S_SET_LOADOUT; loadout: CosmeticLoadout }
  | { op: typeof Opcode.C2S_CHAT; channel: ChatChannel; text: string }
  | { op: typeof Opcode.C2S_PING; clientTime: number }
  | { op: typeof Opcode.C2S_RESPAWN }
  | {
      op: typeof Opcode.C2S_BANK_TRANSFER;
      direction: "deposit" | "withdraw";
      slotIndex: number;
      qty: number;
    };

export interface NetPlayer {
  id: number;
  name: string;
  floor: number;
  x: number;
  y: number;
  facing: Direction;
  action: PlayerAction;
  hp: number;
  maxHp: number;
  level: number;
  miningNodeId: number; // 0 = none
  speedBuffSec: number;
  strBuffSec: number;
  loadout: CosmeticLoadout;
}

export interface NetMonster {
  id: number;
  defId: string;
  floor: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  state: MonsterState;
  facing: Direction;
}

export interface NetResourceNode {
  id: number;
  defId: string;
  floor: number;
  x: number;
  y: number;
  charges: number;
  maxCharges: number;
  respawnSec: number;
}

export interface NetLootDrop {
  id: number;
  itemId: string;
  qty: number;
  floor: number;
  x: number;
  y: number;
  ownerId: number; // 0 = public
}

export type WorldEvent =
  | {
      kind: "damage";
      targetType: "player" | "monster";
      targetId: number;
      floor: number;
      x: number;
      y: number;
      amount: number;
      isCrit: boolean;
      isHeal: boolean;
    }
  | {
      kind: "swing";
      playerId: number;
      floor: number;
      x: number;
      y: number;
      facing: Direction;
      hitCount: number;
    }
  | {
      kind: "mine_hit";
      playerId: number;
      nodeId: number;
      floor: number;
      x: number;
      y: number;
      depleted: boolean;
      itemId: string;
      xp: number;
    }
  | {
      kind: "toast";
      text: string;
      tone: "info" | "warn" | "gain";
    }
  | {
      kind: "mob_death";
      monsterId: number;
      defId: string;
      floor: number;
      x: number;
      y: number;
      hitDirX: number;
      hitDirY: number;
    }
  | {
      kind: "loot_drop";
      lootId: number;
      floor: number;
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
    };

export interface InventorySlotState {
  itemId: string;
  qty: number;
}

export interface SelfPlayerState {
  gold: number;
  shards: number;
  meleeXp: number;
  miningXp: number;
  woodcuttingXp: number;
  hpStat: number;
  defStat: number;
  hotbar: Array<InventorySlotState | null>; // 8 quick-use slots
  inventory: Array<InventorySlotState | null>; // 30 backpack slots
  bank: Array<InventorySlotState | null>; // 30 persistent vault slots
  activeBuffs: Array<{ id: string; label: string; remainingSec: number }>;
}

export type ServerPacket =
  | {
      op: typeof Opcode.S2C_WELCOME;
      playerId: number;
      worldName: string;
      region: string;
      tickRateHz: number;
      serverTime: number;
    }
  | {
      op: typeof Opcode.S2C_SNAPSHOT;
      tick: number;
      serverTime: number;
      players: NetPlayer[];
      monsters: NetMonster[];
      nodes: NetResourceNode[];
      loots: NetLootDrop[];
    }
  | {
      op: typeof Opcode.S2C_EVENTS;
      events: WorldEvent[];
    }
  | {
      op: typeof Opcode.S2C_SELF_STATE;
      state: SelfPlayerState;
    }
  | {
      op: typeof Opcode.S2C_CHAT;
      channel: ChatChannel;
      senderName: string;
      text: string;
      timestamp: number;
    }
  | {
      op: typeof Opcode.S2C_PONG;
      clientTime: number;
      serverTime: number;
      playerCount: number;
    };
