import type { ChatChannel, CosmeticLoadout, Direction } from "@varendal/shared";
import {
  decodeServerPacket,
  encodeClientPacket,
  Opcode,
  type ClientPacket,
  type SelfPlayerState,
  type ServerPacket,
  type WorldEvent,
} from "@varendal/protocol";
import { resolveServerWsUrl } from "./contentClient.js";

export interface NetworkCallbacks {
  onStatus(status: "connecting" | "connected" | "disconnected"): void;
  onWelcome(info: {
    playerId: number;
    worldName: string;
    region: string;
    tickRateHz: number;
  }): void;
  onSnapshot(pkt: Extract<ServerPacket, { op: typeof Opcode.S2C_SNAPSHOT }>): void;
  onEvents(events: WorldEvent[]): void;
  onSelfState(state: SelfPlayerState): void;
  onChat(msg: {
    channel: ChatChannel;
    senderName: string;
    text: string;
    timestamp: number;
  }): void;
  onPong(pingMs: number, playerCount: number): void;
}

export class WorldNetworkClient {
  private ws: WebSocket | null = null;
  private inputSeq = 0;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private closedManually = false;
  private joinName = "Hero";
  private joinLoadout: CosmeticLoadout | null = null;
  private joinAccessToken: string | undefined = undefined;

  constructor(private callbacks: NetworkCallbacks) {}

  connect(playerName: string, loadout: CosmeticLoadout, accessToken?: string): void {
    this.closedManually = false;
    this.joinName = playerName;
    this.joinLoadout = loadout;
    this.joinAccessToken = accessToken;
    this.openSocket();
  }

  private resolveWsUrl(): string {
    return resolveServerWsUrl();
  }

  private openSocket(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.callbacks.onStatus("connecting");
    const ws = new WebSocket(this.resolveWsUrl());
    ws.binaryType = "arraybuffer";
    this.ws = ws;

    ws.onopen = () => {
      this.callbacks.onStatus("connected");
      if (this.joinLoadout) {
        this.send({
          op: Opcode.C2S_JOIN,
          name: this.joinName,
          loadout: this.joinLoadout,
          accessToken: this.joinAccessToken,
        });
      }
      this.send({ op: Opcode.C2S_PING, clientTime: performance.now() });
      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        this.send({ op: Opcode.C2S_PING, clientTime: performance.now() });
      }, 3000);
    };

    ws.onmessage = (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      try {
        const pkt = decodeServerPacket(ev.data);
        switch (pkt.op) {
          case Opcode.S2C_WELCOME:
            this.callbacks.onWelcome(pkt);
            break;
          case Opcode.S2C_SNAPSHOT:
            this.callbacks.onSnapshot(pkt);
            break;
          case Opcode.S2C_EVENTS:
            this.callbacks.onEvents(pkt.events);
            break;
          case Opcode.S2C_SELF_STATE:
            this.callbacks.onSelfState(pkt.state);
            break;
          case Opcode.S2C_CHAT:
            this.callbacks.onChat(pkt);
            break;
          case Opcode.S2C_PONG: {
            const rtt = Math.max(1, Math.round(performance.now() - pkt.clientTime));
            this.callbacks.onPong(rtt, pkt.playerCount);
            break;
          }
        }
      } catch (err) {
        console.error("[WorldNetworkClient] packet decode error:", err);
      }
    };

    ws.onclose = (ev) => {
      this.callbacks.onStatus("disconnected");
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      // Do not fight another active session if kicked with 4000 ("Session replaced")
      if (ev.code === 4000) {
        this.closedManually = true;
        return;
      }
      if (!this.closedManually) {
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 1500);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  send(pkt: ClientPacket): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(encodeClientPacket(pkt));
    }
  }

  sendInput(moveX: number, moveY: number, attacking: boolean, facing: Direction): void {
    this.inputSeq = (this.inputSeq + 1) & 0xffff;
    this.send({
      op: Opcode.C2S_INPUT,
      seq: this.inputSeq,
      moveX,
      moveY,
      attacking,
      facing,
    });
  }

  sendInteract(): void {
    this.send({ op: Opcode.C2S_INTERACT });
  }

  sendUseSlot(slotIndex: number): void {
    this.send({ op: Opcode.C2S_USE_SLOT, slotIndex });
  }

  sendSetLoadout(loadout: CosmeticLoadout): void {
    this.joinLoadout = loadout;
    this.send({ op: Opcode.C2S_SET_LOADOUT, loadout });
  }

  sendChat(channel: ChatChannel, text: string): void {
    this.send({ op: Opcode.C2S_CHAT, channel, text });
  }

  sendBankTransfer(direction: "deposit" | "withdraw", slotIndex: number, qty: number): void {
    this.send({ op: Opcode.C2S_BANK_TRANSFER, direction, slotIndex, qty });
  }

  destroy(): void {
    this.closedManually = true;
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
