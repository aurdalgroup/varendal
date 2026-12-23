import type { ChatChannel, CosmeticLoadout, Direction, MonsterState, PlayerAction } from "@varendal/shared";
import {
  Opcode,
  type ClientPacket,
  type NetLootDrop,
  type NetMonster,
  type NetPlayer,
  type NetResourceNode,
  type SelfPlayerState,
  type ServerPacket,
  type WorldEvent,
} from "./types.js";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/** Dynamic binary writer backed by a growable Uint8Array + DataView */
class BinaryWriter {
  private buf: Uint8Array;
  private view: DataView;
  private offset = 0;

  constructor(initialSize = 256) {
    this.buf = new Uint8Array(initialSize);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(extra: number): void {
    const needed = this.offset + extra;
    if (needed <= this.buf.byteLength) return;
    let nextSize = this.buf.byteLength * 2;
    while (nextSize < needed) nextSize *= 2;
    const next = new Uint8Array(nextSize);
    next.set(this.buf.subarray(0, this.offset));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  u8(v: number): void {
    this.ensure(1);
    this.view.setUint8(this.offset, v & 0xff);
    this.offset += 1;
  }

  i8(v: number): void {
    this.ensure(1);
    this.view.setInt8(this.offset, Math.max(-128, Math.min(127, Math.round(v))));
    this.offset += 1;
  }

  u16(v: number): void {
    this.ensure(2);
    this.view.setUint16(this.offset, v & 0xffff, true);
    this.offset += 2;
  }

  i16(v: number): void {
    this.ensure(2);
    this.view.setInt16(this.offset, Math.max(-32768, Math.min(32767, Math.round(v))), true);
    this.offset += 2;
  }

  u32(v: number): void {
    this.ensure(4);
    this.view.setUint32(this.offset, v >>> 0, true);
    this.offset += 4;
  }

  f32(v: number): void {
    this.ensure(4);
    this.view.setFloat32(this.offset, v, true);
    this.offset += 4;
  }

  f64(v: number): void {
    this.ensure(8);
    this.view.setFloat64(this.offset, v, true);
    this.offset += 8;
  }

  str(s: string): void {
    const encoded = textEncoder.encode(s);
    this.u16(encoded.byteLength);
    this.ensure(encoded.byteLength);
    this.buf.set(encoded, this.offset);
    this.offset += encoded.byteLength;
  }

  finish(): Uint8Array {
    return this.buf.subarray(0, this.offset);
  }
}

class BinaryReader {
  private view: DataView;
  private bytes: Uint8Array;
  private offset = 0;

  constructor(data: ArrayBuffer | Uint8Array) {
    if (data instanceof Uint8Array) {
      this.bytes = data;
      this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    } else {
      this.bytes = new Uint8Array(data);
      this.view = new DataView(data);
    }
  }

  u8(): number {
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  i8(): number {
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  u16(): number {
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  i16(): number {
    const v = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return v;
  }

  u32(): number {
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  f32(): number {
    const v = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return v;
  }

  f64(): number {
    const v = this.view.getFloat64(this.offset, true);
    this.offset += 8;
    return v;
  }

  str(): string {
    const len = this.u16();
    const slice = this.bytes.subarray(this.offset, this.offset + len);
    this.offset += len;
    return textDecoder.decode(slice);
  }
}

function writeLoadout(w: BinaryWriter, l: CosmeticLoadout): void {
  w.str(l.helmId);
  w.str(l.chestId);
  w.str(l.capeId);
  w.str(l.weaponId);
  w.str(l.shieldId);
  w.str(l.dyeId);
}

function readLoadout(r: BinaryReader): CosmeticLoadout {
  return {
    helmId: r.str(),
    chestId: r.str(),
    capeId: r.str(),
    weaponId: r.str(),
    shieldId: r.str(),
    dyeId: r.str(),
  };
}

export function encodeClientPacket(pkt: ClientPacket): Uint8Array {
  const w = new BinaryWriter();
  w.u8(pkt.op);
  switch (pkt.op) {
    case Opcode.C2S_JOIN:
      w.str(pkt.name);
      writeLoadout(w, pkt.loadout);
      w.str(pkt.accessToken ?? "");
      break;
    case Opcode.C2S_INPUT:
      w.u16(pkt.seq & 0xffff);
      w.i8(Math.round(Math.max(-1, Math.min(1, pkt.moveX)) * 127));
      w.i8(Math.round(Math.max(-1, Math.min(1, pkt.moveY)) * 127));
      w.u8(pkt.attacking ? 1 : 0);
      w.u8(pkt.facing);
      break;
    case Opcode.C2S_INTERACT:
    case Opcode.C2S_RESPAWN:
      break;
    case Opcode.C2S_USE_SLOT:
      w.u8(pkt.slotIndex);
      break;
    case Opcode.C2S_SET_LOADOUT:
      writeLoadout(w, pkt.loadout);
      break;
    case Opcode.C2S_CHAT:
      w.u8(pkt.channel);
      w.str(pkt.text);
      break;
    case Opcode.C2S_PING:
      w.f64(pkt.clientTime);
      break;
    case Opcode.C2S_BANK_TRANSFER:
      w.u8(pkt.direction === "withdraw" ? 1 : 0);
      w.u8(pkt.slotIndex);
      w.u16(pkt.qty);
      break;
  }
  return w.finish();
}

export function decodeClientPacket(data: ArrayBuffer | Uint8Array): ClientPacket {
  const r = new BinaryReader(data);
  const op = r.u8();
  switch (op) {
    case Opcode.C2S_JOIN: {
      const name = r.str();
      const loadout = readLoadout(r);
      const token = r.str();
      return token ? { op, name, loadout, accessToken: token } : { op, name, loadout };
    }
    case Opcode.C2S_INPUT:
      return {
        op,
        seq: r.u16(),
        moveX: r.i8() / 127,
        moveY: r.i8() / 127,
        attacking: r.u8() !== 0,
        facing: r.u8() as Direction,
      };
    case Opcode.C2S_INTERACT:
      return { op };
    case Opcode.C2S_RESPAWN:
      return { op };
    case Opcode.C2S_USE_SLOT:
      return { op, slotIndex: r.u8() };
    case Opcode.C2S_SET_LOADOUT:
      return { op, loadout: readLoadout(r) };
    case Opcode.C2S_CHAT:
      return { op, channel: r.u8() as ChatChannel, text: r.str() };
    case Opcode.C2S_PING:
      return { op, clientTime: r.f64() };
    case Opcode.C2S_BANK_TRANSFER:
      return {
        op,
        direction: r.u8() === 1 ? "withdraw" : "deposit",
        slotIndex: r.u8(),
        qty: r.u16(),
      };
    default:
      throw new Error(`Unknown client opcode: 0x${op.toString(16)}`);
  }
}

export function encodeServerPacket(pkt: ServerPacket): Uint8Array {
  const w = new BinaryWriter(512);
  w.u8(pkt.op);
  switch (pkt.op) {
    case Opcode.S2C_WELCOME:
      w.u32(pkt.playerId);
      w.str(pkt.worldName);
      w.str(pkt.region);
      w.u8(pkt.tickRateHz);
      w.f64(pkt.serverTime);
      break;
    case Opcode.S2C_SNAPSHOT: {
      w.u32(pkt.tick);
      w.f64(pkt.serverTime);

      w.u16(pkt.players.length);
      for (const p of pkt.players) {
        w.u32(p.id);
        w.str(p.name);
        w.i8(p.floor);
        w.f32(p.x);
        w.f32(p.y);
        w.u8(p.facing);
        w.u8(p.action);
        w.u16(p.hp);
        w.u16(p.maxHp);
        w.u16(p.level);
        w.u16(p.miningNodeId);
        w.u16(Math.round(p.speedBuffSec * 10));
        w.u16(Math.round(p.strBuffSec * 10));
        writeLoadout(w, p.loadout);
      }

      w.u16(pkt.monsters.length);
      for (const m of pkt.monsters) {
        w.u16(m.id);
        w.str(m.defId);
        w.i8(m.floor);
        w.f32(m.x);
        w.f32(m.y);
        w.u16(m.hp);
        w.u16(m.maxHp);
        w.u8(m.state);
        w.u8(m.facing);
      }

      w.u16(pkt.nodes.length);
      for (const n of pkt.nodes) {
        w.u16(n.id);
        w.str(n.defId);
        w.i8(n.floor);
        w.f32(n.x);
        w.f32(n.y);
        w.u8(n.charges);
        w.u8(n.maxCharges);
        w.u16(Math.round(n.respawnSec * 10));
      }

      w.u16(pkt.loots.length);
      for (const l of pkt.loots) {
        w.u32(l.id);
        w.str(l.itemId);
        w.u16(l.qty);
        w.i8(l.floor);
        w.f32(l.x);
        w.f32(l.y);
        w.u32(l.ownerId);
      }
      break;
    }
    case Opcode.S2C_EVENTS: {
      w.u16(pkt.events.length);
      for (const ev of pkt.events) {
        if (ev.kind === "damage") {
          w.u8(1);
          w.u8(ev.targetType === "player" ? 0 : 1);
          w.u32(ev.targetId);
          w.i8(ev.floor);
          w.f32(ev.x);
          w.f32(ev.y);
          w.u16(ev.amount);
          w.u8((ev.isCrit ? 1 : 0) | (ev.isHeal ? 2 : 0));
        } else if (ev.kind === "swing") {
          w.u8(2);
          w.u32(ev.playerId);
          w.i8(ev.floor);
          w.f32(ev.x);
          w.f32(ev.y);
          w.u8(ev.facing);
          w.u8(ev.hitCount);
        } else if (ev.kind === "mine_hit") {
          w.u8(3);
          w.u32(ev.playerId);
          w.u16(ev.nodeId);
          w.i8(ev.floor);
          w.f32(ev.x);
          w.f32(ev.y);
          w.u8(ev.depleted ? 1 : 0);
          w.str(ev.itemId);
          w.u16(ev.xp);
        } else if (ev.kind === "toast") {
          w.u8(4);
          w.str(ev.text);
          w.u8(ev.tone === "warn" ? 1 : ev.tone === "gain" ? 2 : 0);
        } else if (ev.kind === "mob_death") {
          w.u8(5);
          w.u16(ev.monsterId);
          w.str(ev.defId);
          w.i8(ev.floor);
          w.f32(ev.x);
          w.f32(ev.y);
          w.i8(Math.round(Math.max(-1, Math.min(1, ev.hitDirX)) * 127));
          w.i8(Math.round(Math.max(-1, Math.min(1, ev.hitDirY)) * 127));
        } else if (ev.kind === "loot_drop") {
          w.u8(6);
          w.u32(ev.lootId);
          w.i8(ev.floor);
          w.f32(ev.fromX);
          w.f32(ev.fromY);
          w.f32(ev.toX);
          w.f32(ev.toY);
        }
      }
      break;
    }
    case Opcode.S2C_SELF_STATE: {
      w.str(JSON.stringify(pkt.state));
      break;
    }
    case Opcode.S2C_CHAT: {
      w.u8(pkt.channel);
      w.str(pkt.senderName);
      w.str(pkt.text);
      w.f64(pkt.timestamp);
      break;
    }
    case Opcode.S2C_PONG: {
      w.f64(pkt.clientTime);
      w.f64(pkt.serverTime);
      w.u16(pkt.playerCount);
      break;
    }
  }
  return w.finish();
}

export function decodeServerPacket(data: ArrayBuffer | Uint8Array): ServerPacket {
  const r = new BinaryReader(data);
  const op = r.u8();
  switch (op) {
    case Opcode.S2C_WELCOME:
      return {
        op,
        playerId: r.u32(),
        worldName: r.str(),
        region: r.str(),
        tickRateHz: r.u8(),
        serverTime: r.f64(),
      };
    case Opcode.S2C_SNAPSHOT: {
      const tick = r.u32();
      const serverTime = r.f64();

      const pCount = r.u16();
      const players: NetPlayer[] = [];
      for (let i = 0; i < pCount; i++) {
        players.push({
          id: r.u32(),
          name: r.str(),
          floor: r.i8(),
          x: r.f32(),
          y: r.f32(),
          facing: r.u8() as Direction,
          action: r.u8() as PlayerAction,
          hp: r.u16(),
          maxHp: r.u16(),
          level: r.u16(),
          miningNodeId: r.u16(),
          speedBuffSec: r.u16() / 10,
          strBuffSec: r.u16() / 10,
          loadout: readLoadout(r),
        });
      }

      const mCount = r.u16();
      const monsters: NetMonster[] = [];
      for (let i = 0; i < mCount; i++) {
        monsters.push({
          id: r.u16(),
          defId: r.str(),
          floor: r.i8(),
          x: r.f32(),
          y: r.f32(),
          hp: r.u16(),
          maxHp: r.u16(),
          state: r.u8() as MonsterState,
          facing: r.u8() as Direction,
        });
      }

      const nCount = r.u16();
      const nodes: NetResourceNode[] = [];
      for (let i = 0; i < nCount; i++) {
        nodes.push({
          id: r.u16(),
          defId: r.str(),
          floor: r.i8(),
          x: r.f32(),
          y: r.f32(),
          charges: r.u8(),
          maxCharges: r.u8(),
          respawnSec: r.u16() / 10,
        });
      }

      const lCount = r.u16();
      const loots: NetLootDrop[] = [];
      for (let i = 0; i < lCount; i++) {
        loots.push({
          id: r.u32(),
          itemId: r.str(),
          qty: r.u16(),
          floor: r.i8(),
          x: r.f32(),
          y: r.f32(),
          ownerId: r.u32(),
        });
      }

      return { op, tick, serverTime, players, monsters, nodes, loots };
    }
    case Opcode.S2C_EVENTS: {
      const count = r.u16();
      const events: WorldEvent[] = [];
      for (let i = 0; i < count; i++) {
        const tag = r.u8();
        if (tag === 1) {
          const targetType = r.u8() === 0 ? "player" : "monster";
          const targetId = r.u32();
          const floor = r.i8();
          const x = r.f32();
          const y = r.f32();
          const amount = r.u16();
          const flags = r.u8();
          events.push({
            kind: "damage",
            targetType,
            targetId,
            floor,
            x,
            y,
            amount,
            isCrit: (flags & 1) !== 0,
            isHeal: (flags & 2) !== 0,
          });
        } else if (tag === 2) {
          events.push({
            kind: "swing",
            playerId: r.u32(),
            floor: r.i8(),
            x: r.f32(),
            y: r.f32(),
            facing: r.u8() as Direction,
            hitCount: r.u8(),
          });
        } else if (tag === 3) {
          events.push({
            kind: "mine_hit",
            playerId: r.u32(),
            nodeId: r.u16(),
            floor: r.i8(),
            x: r.f32(),
            y: r.f32(),
            depleted: r.u8() !== 0,
            itemId: r.str(),
            xp: r.u16(),
          });
        } else if (tag === 4) {
          const text = r.str();
          const toneByte = r.u8();
          events.push({
            kind: "toast",
            text,
            tone: toneByte === 1 ? "warn" : toneByte === 2 ? "gain" : "info",
          });
        } else if (tag === 5) {
          events.push({
            kind: "mob_death",
            monsterId: r.u16(),
            defId: r.str(),
            floor: r.i8(),
            x: r.f32(),
            y: r.f32(),
            hitDirX: r.i8() / 127,
            hitDirY: r.i8() / 127,
          });
        } else if (tag === 6) {
          events.push({
            kind: "loot_drop",
            lootId: r.u32(),
            floor: r.i8(),
            fromX: r.f32(),
            fromY: r.f32(),
            toX: r.f32(),
            toY: r.f32(),
          });
        }
      }
      return { op, events };
    }
    case Opcode.S2C_SELF_STATE:
      return { op, state: JSON.parse(r.str()) as SelfPlayerState };
    case Opcode.S2C_CHAT:
      return {
        op,
        channel: r.u8() as ChatChannel,
        senderName: r.str(),
        text: r.str(),
        timestamp: r.f64(),
      };
    case Opcode.S2C_PONG:
      return {
        op,
        clientTime: r.f64(),
        serverTime: r.f64(),
        playerCount: r.u16(),
      };
    default:
      throw new Error(`Unknown server opcode: 0x${op.toString(16)}`);
  }
}
