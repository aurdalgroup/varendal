import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LOADOUT, Direction, MonsterState, PlayerAction } from "@varendal/shared";
import { decodeClientPacket, decodeServerPacket, encodeClientPacket, encodeServerPacket, Opcode } from "./index.js";

test("Binary client input and loadout packets round-trip accurately", () => {
  const inputBytes = encodeClientPacket({
    op: Opcode.C2S_INPUT,
    seq: 42,
    moveX: -0.75,
    moveY: 0.5,
    attacking: true,
    facing: Direction.Left,
  });
  assert.ok(inputBytes.byteLength <= 8, `Expected compact input packet, got ${inputBytes.byteLength} bytes`);
  const decoded = decodeClientPacket(inputBytes);
  assert.equal(decoded.op, Opcode.C2S_INPUT);
  if (decoded.op === Opcode.C2S_INPUT) {
    assert.equal(decoded.seq, 42);
    assert.ok(Math.abs(decoded.moveX + 0.75) < 0.02);
    assert.ok(Math.abs(decoded.moveY - 0.5) < 0.02);
    assert.equal(decoded.attacking, true);
    assert.equal(decoded.facing, Direction.Left);
  }
});

test("Binary server snapshot packet round-trips accurately", () => {
  const bytes = encodeServerPacket({
    op: Opcode.S2C_SNAPSHOT,
    tick: 120,
    serverTime: 1700000000,
    players: [
      {
        id: 1,
        name: "Pwntus",
        floor: 1,
        x: 19.5,
        y: 12.25,
        facing: Direction.Down,
        action: PlayerAction.Attack,
        hp: 180,
        maxHp: 200,
        level: 12,
        miningNodeId: 0,
        speedBuffSec: 12.5,
        strBuffSec: 0,
        loadout: DEFAULT_LOADOUT,
      },
    ],
    monsters: [
      {
        id: 10,
        defId: "cave_bat",
        floor: -1,
        x: 18.2,
        y: -5.5,
        hp: 45,
        maxHp: 75,
        state: MonsterState.Chase,
        facing: Direction.Right,
      },
    ],
    nodes: [
      {
        id: 3,
        defId: "copper_vein",
        floor: -1,
        x: 15.5,
        y: 10.5,
        charges: 4,
        maxCharges: 5,
        respawnSec: 0,
      },
    ],
    loots: [
      {
        id: 99,
        itemId: "copper_ore",
        qty: 2,
        floor: 0,
        x: 15.8,
        y: 11.2,
        ownerId: 1,
      },
    ],
  });

  const decoded = decodeServerPacket(bytes);
  assert.equal(decoded.op, Opcode.S2C_SNAPSHOT);
  if (decoded.op === Opcode.S2C_SNAPSHOT) {
    assert.equal(decoded.tick, 120);
    assert.equal(decoded.players.length, 1);
    assert.equal(decoded.players[0]!.name, "Pwntus");
    assert.equal(decoded.players[0]!.floor, 1);
    assert.equal(decoded.players[0]!.loadout.weaponId, DEFAULT_LOADOUT.weaponId);
    assert.equal(decoded.monsters[0]!.defId, "cave_bat");
    assert.equal(decoded.monsters[0]!.floor, -1);
    assert.equal(decoded.nodes[0]!.charges, 4);
    assert.equal(decoded.nodes[0]!.floor, -1);
    assert.equal(decoded.loots[0]!.qty, 2);
    assert.equal(decoded.loots[0]!.floor, 0);
  }
});

test("Phase 1 C2S_JOIN with accessToken and C2S_BANK_TRANSFER round-trip accurately", () => {
  const joinBytes = encodeClientPacket({
    op: Opcode.C2S_JOIN,
    name: "Pwntus",
    loadout: DEFAULT_LOADOUT,
    accessToken: "jwt.test.token",
  });
  const joinDecoded = decodeClientPacket(joinBytes);
  assert.equal(joinDecoded.op, Opcode.C2S_JOIN);
  if (joinDecoded.op === Opcode.C2S_JOIN) {
    assert.equal(joinDecoded.name, "Pwntus");
    assert.equal(joinDecoded.accessToken, "jwt.test.token");
  }

  const bankBytes = encodeClientPacket({
    op: Opcode.C2S_BANK_TRANSFER,
    direction: "deposit",
    slotIndex: 4,
    qty: 12,
  });
  const bankDecoded = decodeClientPacket(bankBytes);
  assert.equal(bankDecoded.op, Opcode.C2S_BANK_TRANSFER);
  if (bankDecoded.op === Opcode.C2S_BANK_TRANSFER) {
    assert.equal(bankDecoded.direction, "deposit");
    assert.equal(bankDecoded.slotIndex, 4);
    assert.equal(bankDecoded.qty, 12);
  }

  const evBytes = encodeServerPacket({
    op: Opcode.S2C_EVENTS,
    events: [
      {
        kind: "mob_death",
        monsterId: 7,
        defId: "glade_chicken",
        floor: -1,
        x: 15.5,
        y: 16.5,
        hitDirX: 0.8,
        hitDirY: -0.6,
      },
      {
        kind: "loot_drop",
        lootId: 42,
        floor: -1,
        fromX: 15.5,
        fromY: 16.5,
        toX: 16.4,
        toY: 15.9,
      },
    ],
  });
  const evDecoded = decodeServerPacket(evBytes);
  assert.equal(evDecoded.op, Opcode.S2C_EVENTS);
  if (evDecoded.op === Opcode.S2C_EVENTS) {
    assert.equal(evDecoded.events.length, 2);
    const death = evDecoded.events[0]!;
    assert.equal(death.kind, "mob_death");
    if (death.kind === "mob_death") {
      assert.equal(death.defId, "glade_chicken");
      assert.ok(Math.abs(death.hitDirX - 0.8) < 0.02);
      assert.ok(Math.abs(death.hitDirY + 0.6) < 0.02);
    }
    const drop = evDecoded.events[1]!;
    assert.equal(drop.kind, "loot_drop");
    if (drop.kind === "loot_drop") {
      assert.equal(drop.lootId, 42);
      assert.ok(Math.abs(drop.toX - 16.4) < 0.02);
    }
  }
});
