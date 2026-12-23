import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { ChatChannel, TICK_MS, TICK_RATE_HZ } from "@varendal/shared";
import {
  decodeClientPacket,
  encodeServerPacket,
  Opcode,
  type ServerPacket,
} from "@varendal/protocol";
import {
  VarendalSupabaseStore,
  loadSupabaseEnv,
} from "@varendal/db";
import { loadGameContent, loadGameContentWithSupabase } from "./contentLoader.js";
import { WorldSimulation, type SimPlayer } from "./simulation.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../../..");
const SPRITES_ROOT = resolve(__dirname, "../../../content/sprites");

const PORT = Number(process.env.PORT ?? 3001);
const WORLD_ID = process.env.WORLD_ID ?? "eu-1";
const WORLD_NAME = process.env.WORLD_NAME ?? "World 1 (EU)";
const WORLD_REGION = process.env.WORLD_REGION ?? "EU";
const WORLD_MAX_PLAYERS = Number(process.env.WORLD_MAX_PLAYERS ?? 500);
const WORLD_SORT_ORDER = Number(process.env.WORLD_SORT_ORDER ?? 1);
const APP_VERSION = process.env.APP_VERSION ?? "0.2.0";
const ADMIN_SECRET = process.env.ADMIN_SECRET ?? "";

// Auto-resolve public URLs cleanly on Railway (`RAILWAY_PUBLIC_DOMAIN`), custom domains, or local dev
const PUBLIC_HTTP_URL = (
  process.env.WORLD_PUBLIC_HTTP_URL ||
  (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : `http://localhost:${PORT}`)
).replace(/\/+$/, "");
const PUBLIC_WS_URL =
  process.env.WORLD_PUBLIC_WS_URL ||
  `${PUBLIC_HTTP_URL.replace(/^http/, "ws")}/ws`;
const IS_LOCAL_DEV_WORLD = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(PUBLIC_HTTP_URL);
const PUBLISH_LOCAL_HEARTBEAT = process.env.PUBLISH_LOCAL_WORLD_HEARTBEAT === "true";

const supabaseEnv = loadSupabaseEnv(REPO_ROOT);
const supabaseStore = supabaseEnv ? new VarendalSupabaseStore(supabaseEnv) : null;
let supabaseSchemaReady = false;
let isDraining = false;
let lastSeenReloadNonce = 0;

let content = loadGameContent();
const sim = new WorldSimulation(content);
let contentVersion = Date.now();
let serializedContentPayload = JSON.stringify({ ...content.raw, contentVersion });

function isAuthorizedAdmin(req: import("node:http").IncomingMessage): boolean {
  if (!ADMIN_SECRET) return true;
  const auth = req.headers.authorization ?? "";
  const headerSecret = req.headers["x-admin-secret"];
  return (
    auth === `Bearer ${ADMIN_SECRET}` ||
    (typeof headerSecret === "string" && headerSecret === ADMIN_SECRET)
  );
}

function buildSelfWorldEntry() {
  return {
    id: WORLD_ID,
    name: WORLD_NAME,
    region: WORLD_REGION,
    httpUrl: PUBLIC_HTTP_URL,
    wsUrl: PUBLIC_WS_URL,
    playersOnline: sim.getPlayerCount(),
    maxPlayers: WORLD_MAX_PLAYERS,
    status: (isDraining ? "draining" : "online") as "online" | "draining" | "maintenance" | "offline",
    contentVersion,
    appVersion: APP_VERSION,
    sortOrder: WORLD_SORT_ORDER,
    lastHeartbeatAt: new Date().toISOString(),
  };
}

async function publishHeartbeat(
  forcedStatus?: "online" | "draining" | "maintenance" | "offline"
): Promise<void> {
  if (!supabaseStore || !supabaseSchemaReady) return;
  // Never let a local dev instance overwrite a live production world row in Supabase `game_worlds`
  if (IS_LOCAL_DEV_WORLD && !PUBLISH_LOCAL_HEARTBEAT) return;
  const entry = buildSelfWorldEntry();
  await supabaseStore.upsertWorldHeartbeat({
    ...entry,
    status: forcedStatus ?? entry.status,
  });
}

async function refreshLiveContent(broadcastNotice = false): Promise<"supabase" | "local"> {
  const loaded = await loadGameContentWithSupabase(supabaseStore);
  content = loaded.content;
  sim.reloadContent(content);
  contentVersion = Date.now();
  serializedContentPayload = JSON.stringify({ ...content.raw, contentVersion });
  if (broadcastNotice && clients.size > 0) {
    broadcastPacket({
      op: Opcode.S2C_CHAT,
      channel: ChatChannel.System,
      senderName: "Server",
      text: "Live world content updated!",
      timestamp: Date.now(),
    });
  }
  void publishHeartbeat();
  return loaded.source;
}

if (supabaseStore) {
  supabaseStore.getStatus().then(async (st) => {
    supabaseSchemaReady = st.schemaReady;
    if (st.schemaReady) {
      const src = await refreshLiveContent(false);
      lastSeenReloadNonce = await supabaseStore.getContentReloadNonce();
      await publishHeartbeat("online");
      console.log(
        `[Varendal World Server] Supabase connected (${st.projectId}) — live config source: ${src} | worldId=${WORLD_ID} | public=${PUBLIC_HTTP_URL}`
      );
    } else if (st.connected) {
      console.log(
        `[Varendal World Server] Supabase reachable (${st.projectId}), waiting for SQL migration (using local content/)`
      );
    }
  });
}

const httpServer = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-admin-secret");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const reqPath = (req.url ?? "/").split("?")[0] ?? "/";

  if (reqPath === "/health") {
    res.writeHead(isDraining ? 503 : 200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify({
        ok: !isDraining,
        worldId: WORLD_ID,
        world: WORLD_NAME,
        region: WORLD_REGION,
        status: isDraining ? "draining" : "online",
        appVersion: APP_VERSION,
        contentVersion,
        tickRateHz: TICK_RATE_HZ,
        playersOnline: sim.getPlayerCount(),
        maxPlayers: WORLD_MAX_PLAYERS,
        supabaseSchemaReady,
      })
    );
    return;
  }

  if (reqPath === "/worlds") {
    const nowMs = Date.now();
    const fromDb = supabaseStore && supabaseSchemaReady ? await supabaseStore.fetchWorldDirectory() : null;
    const worlds =
      fromDb && fromDb.length > 0
        ? fromDb.map((w) => {
            const ageMs = nowMs - Date.parse(w.lastHeartbeatAt);
            return ageMs > 75_000 && w.status === "online" ? { ...w, status: "offline" as const } : w;
          })
        : [buildSelfWorldEntry()];
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ worlds }));
    return;
  }

  if (req.method === "POST" && reqPath === "/admin/reload") {
    if (!isAuthorizedAdmin(req)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
      return;
    }
    const source = await refreshLiveContent(true);
    if (supabaseStore && supabaseSchemaReady) {
      lastSeenReloadNonce = await supabaseStore.bumpContentReloadNonce();
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        source,
        worldId: WORLD_ID,
        monsters: content.raw.monsters.length,
        items: content.raw.items.length,
      })
    );
    return;
  }

  if (req.method === "POST" && reqPath === "/internal/drain") {
    if (!isAuthorizedAdmin(req)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
      return;
    }
    res.writeHead(202, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, draining: true, playersOnline: sim.getPlayerCount() }));
    void gracefulShutdown("World update restart", 10);
    return;
  }

  if (reqPath === "/content") {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" });
    res.end(serializedContentPayload);
    return;
  }

  if (reqPath.startsWith("/sprites/")) {
    const rel = reqPath.slice("/sprites/".length);
    const target = resolve(SPRITES_ROOT, rel);
    if (target.startsWith(SPRITES_ROOT) && existsSync(target)) {
      const ct = target.endsWith(".png")
        ? "image/png"
        : target.endsWith(".json")
        ? "application/json"
        : "application/octet-stream";
      res.writeHead(200, { "Content-Type": ct, "Cache-Control": "no-cache" });
      res.end(readFileSync(target));
      return;
    }
  }

  res.writeHead(404);
  res.end("Not Found");
});

const wss = new WebSocketServer({ server: httpServer, path: "/ws" });
const clients = new Map<WebSocket, number>();
const joiningSockets = new Set<WebSocket>();
const socketsByPlayerId = new Map<number, WebSocket>();

function persistPlayerToSupabase(p: SimPlayer, releaseLease = false): Promise<boolean> {
  if (!supabaseStore || !supabaseSchemaReady) return Promise.resolve(false);
  return supabaseStore.saveCharacterSnapshot({
    name: p.name,
    authUserId: p.authUserId,
    email: p.email,
    worldId: releaseLease ? null : WORLD_ID,
    leaseVersion: p.leaseVersion,
    floor: p.floor,
    tileX: p.x,
    tileY: p.y,
    hp: p.hp,
    maxHp: p.maxHp,
    gold: p.gold,
    meleeXp: p.meleeXp,
    miningXp: p.miningXp,
    woodcuttingXp: p.woodcuttingXp,
    hotbar: p.hotbar,
    inventory: p.inventory,
    bank: p.bank,
    loadout: p.loadout as unknown as Record<string, string>,
  });
}

function sendPacket(ws: WebSocket, pkt: ServerPacket): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(encodeServerPacket(pkt));
  }
}

function broadcastPacket(pkt: ServerPacket): void {
  const encoded = encodeServerPacket(pkt);
  for (const ws of clients.keys()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(encoded);
    }
  }
}

wss.on("connection", (ws) => {
  ws.binaryType = "arraybuffer";

  ws.on("message", (raw) => {
    try {
      const buf =
        raw instanceof ArrayBuffer
          ? raw
          : Array.isArray(raw)
          ? Buffer.concat(raw)
          : raw;
      const bytes =
        buf instanceof Uint8Array
          ? buf
          : new Uint8Array(buf as ArrayBuffer);

      const pkt = decodeClientPacket(bytes);
      const now = Date.now();

      if (pkt.op === Opcode.C2S_JOIN) {
        if (clients.has(ws) || joiningSockets.has(ws)) return;
        if (isDraining) {
          sendPacket(ws, {
            op: Opcode.S2C_EVENTS,
            events: [
              {
                kind: "toast",
                text: `${WORLD_NAME} is restarting for an update — reconnecting shortly...`,
                tone: "warn",
              },
            ],
          });
          ws.close(1012, "World restarting");
          return;
        }
        joiningSockets.add(ws);

        void (async () => {
          try {
            // Verify Supabase Auth JWT server-side (never trust client-asserted user IDs!)
            const verifiedUser =
              pkt.accessToken && supabaseStore
                ? await supabaseStore.verifyAccessToken(pkt.accessToken)
                : null;

            const requestedName = pkt.name.trim().slice(0, 18) || "Adventurer";
            let resolvedName = requestedName;
            let saved = null as Awaited<ReturnType<VarendalSupabaseStore["loadCharacterByName"]>>;

            if (supabaseStore && supabaseSchemaReady) {
              // If authenticated, prioritize the character bound to this account
              if (verifiedUser) {
                saved = await supabaseStore.loadCharacterByAuthUserId(verifiedUser.id);
                if (saved) {
                  resolvedName = saved.name;
                }
              }
              if (!saved) {
                const byName = await supabaseStore.loadCharacterByName(requestedName);
                if (byName) {
                  // Protect authenticated accounts: guests or other accounts can NEVER hijack an owned character!
                  if (byName.ownerAuthUserId && byName.ownerAuthUserId !== verifiedUser?.id) {
                    const suffix = Math.floor(100 + Math.random() * 899);
                    resolvedName = `${requestedName.slice(0, 14)}${suffix}`;
                    saved = null;
                  } else {
                    saved = byName;
                  }
                }
              }
            }

            if (ws.readyState !== WebSocket.OPEN) return;

            // If this same hero/account is already online (e.g. Wi-Fi -> 5G drop), save & replace the old socket cleanly
            for (const [oldWs, existingId] of Array.from(clients.entries())) {
              const existing = sim.getPlayer(existingId);
              if (
                existing &&
                (existing.name.toLowerCase() === resolvedName.toLowerCase() ||
                  (verifiedUser && existing.authUserId === verifiedUser.id))
              ) {
                clients.delete(oldWs);
                socketsByPlayerId.delete(existingId);
                const removed = sim.removePlayer(existingId);
                if (removed) await persistPlayerToSupabase(removed, false);
                oldWs.close(4000, "Session replaced");
              }
            }

            const player = sim.addPlayer(resolvedName, pkt.loadout, verifiedUser);
            if (saved) {
              sim.applyPersistedCharacter(player.id, saved);
            }
            clients.set(ws, player.id);
            socketsByPlayerId.set(player.id, ws);

            const joinNow = Date.now();
            sendPacket(ws, {
              op: Opcode.S2C_WELCOME,
              playerId: player.id,
              worldName: WORLD_NAME,
              region: WORLD_REGION,
              tickRateHz: TICK_RATE_HZ,
              serverTime: joinNow,
            });

            sendPacket(ws, {
              op: Opcode.S2C_SELF_STATE,
              state: sim.getSelfState(player, joinNow),
            });

            if (saved) {
              sendPacket(ws, {
                op: Opcode.S2C_EVENTS,
                events: [
                  {
                    kind: "toast",
                    text: verifiedUser
                      ? `Welcome back, ${player.name} (Account synced)`
                      : `Restored ${player.name} from cloud save`,
                    tone: "gain",
                  },
                ],
              });
            }

            broadcastPacket({
              op: Opcode.S2C_CHAT,
              channel: ChatChannel.System,
              senderName: "Server",
              text: `${player.name} entered ${WORLD_NAME} (${sim.getPlayerCount()} online).`,
              timestamp: joinNow,
            });
            void publishHeartbeat();
          } finally {
            joiningSockets.delete(ws);
          }
        })();
        return;
      }

      const playerId = clients.get(ws);
      if (playerId === undefined) return;

      switch (pkt.op) {
        case Opcode.C2S_INPUT:
          sim.setPlayerInput(playerId, pkt.moveX, pkt.moveY, pkt.attacking, pkt.facing, now);
          break;
        case Opcode.C2S_INTERACT:
          sim.handleInteract(playerId, now);
          break;
        case Opcode.C2S_USE_SLOT: {
          const evs = sim.handleUseHotbarSlot(playerId, pkt.slotIndex, now);
          if (evs.length > 0) {
            broadcastPacket({ op: Opcode.S2C_EVENTS, events: evs });
          }
          break;
        }
        case Opcode.C2S_SET_LOADOUT: {
          sim.setPlayerLoadout(playerId, pkt.loadout);
          const p = sim.getPlayer(playerId);
          if (p) persistPlayerToSupabase(p);
          break;
        }
        case Opcode.C2S_BANK_TRANSFER: {
          const changed = sim.handleBankTransfer(
            playerId,
            pkt.direction,
            pkt.slotIndex,
            pkt.qty
          );
          if (changed) {
            const p = sim.getPlayer(playerId);
            if (p) persistPlayerToSupabase(p);
          }
          break;
        }
        case Opcode.C2S_CHAT: {
          const p = sim.getPlayer(playerId);
          if (!p) break;
          const clean = pkt.text.trim().slice(0, 180);
          if (!clean) break;
          if (clean === "/who") {
            sendPacket(ws, {
              op: Opcode.S2C_CHAT,
              channel: ChatChannel.System,
              senderName: "Server",
              text: `${sim.getPlayerCount()} adventurer(s) currently on ${WORLD_NAME}.`,
              timestamp: now,
            });
          } else if (clean === "/heal") {
            p.hp = p.maxHp;
            sendPacket(ws, {
              op: Opcode.S2C_EVENTS,
              events: [{ kind: "toast", text: "Restored to full Health!", tone: "gain" }],
            });
          } else {
            broadcastPacket({
              op: Opcode.S2C_CHAT,
              channel: pkt.channel,
              senderName: p.name,
              text: clean,
              timestamp: now,
            });
          }
          break;
        }
        case Opcode.C2S_PING:
          sendPacket(ws, {
            op: Opcode.S2C_PONG,
            clientTime: pkt.clientTime,
            serverTime: now,
            playerCount: sim.getPlayerCount(),
          });
          break;
        case Opcode.C2S_RESPAWN: {
          const p = sim.getPlayer(playerId);
          if (p) {
            const sp = content.world.playerSpawns[0] ?? { x: 17.5, y: 13.5, floor: 0 };
            p.floor = sp.floor;
            p.x = sp.x;
            p.y = sp.y;
            p.lastMoveIntegrateAt = now;
            p.hp = p.maxHp;
          }
          break;
        }
      }
    } catch (err) {
      console.error("[world-server] malformed packet:", err);
    }
  });

  ws.on("close", () => {
    joiningSockets.delete(ws);
    const playerId = clients.get(ws);
    if (playerId !== undefined) {
      clients.delete(ws);
      socketsByPlayerId.delete(playerId);
      const removed = sim.removePlayer(playerId);
      if (removed) {
        void persistPlayerToSupabase(removed, true);
        broadcastPacket({
          op: Opcode.S2C_CHAT,
          channel: ChatChannel.System,
          senderName: "Server",
          text: `${removed.name} left ${WORLD_NAME}.`,
          timestamp: Date.now(),
        });
        void publishHeartbeat();
      }
    }
  });
});

// Authoritative 10 Hz (100 ms) in-memory world tick loop
const tickInterval = setInterval(() => {
  const out = sim.step(Date.now());

  if (clients.size === 0) return;

  broadcastPacket({
    op: Opcode.S2C_SNAPSHOT,
    tick: out.tick,
    serverTime: out.now,
    players: out.snapshot.players,
    monsters: out.snapshot.monsters,
    nodes: out.snapshot.nodes,
    loots: out.snapshot.loots,
  });

  if (out.broadcastEvents.length > 0) {
    broadcastPacket({
      op: Opcode.S2C_EVENTS,
      events: out.broadcastEvents,
    });
  }

  for (const [playerId, evs] of out.personalEvents) {
    const ws = socketsByPlayerId.get(playerId);
    if (ws) sendPacket(ws, { op: Opcode.S2C_EVENTS, events: evs });
  }

  for (const [playerId, state] of out.dirtySelfStates) {
    const ws = socketsByPlayerId.get(playerId);
    if (ws) sendPacket(ws, { op: Opcode.S2C_SELF_STATE, state });
  }

  for (const chat of out.chatBroadcasts) {
    broadcastPacket({
      op: Opcode.S2C_CHAT,
      ...chat,
    });
  }
}, TICK_MS);

httpServer.listen(PORT, () => {
  console.log(
    `[Varendal World Server] ${WORLD_NAME} (${WORLD_REGION}) running on http://localhost:${PORT} (WS /ws @ ${TICK_RATE_HZ} Hz)`
  );
  console.log(
    `[Varendal World Server] Loaded LDtk zones: ${content.world.zones
      .map((z) => `${z.name} (${z.widthTiles}x${z.heightTiles})`)
      .join(", ")} | Lights: ${content.world.lights.length} | Mobs: ${content.world.monsterSpawns.length} | Nodes: ${content.world.resourceSpawns.length}`
  );
});

// Periodic character autosave + multi-world heartbeat + cross-world reload check every 15s (off the 10 Hz tick!)
const autosaveInterval = setInterval(() => {
  if (!supabaseStore || !supabaseSchemaReady) return;
  for (const p of sim.getAllPlayers()) {
    void persistPlayerToSupabase(p, false);
  }
  void publishHeartbeat();
  void supabaseStore.getContentReloadNonce().then(async (nonce) => {
    if (nonce > lastSeenReloadNonce) {
      lastSeenReloadNonce = nonce;
      await refreshLiveContent(true);
      console.log(`[Varendal World Server] Auto-reloaded content across fleet (nonce=${nonce})`);
    }
  });
}, 15_000);

let shuttingDown = false;
async function gracefulShutdown(reason: string, warnSeconds = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  isDraining = true;
  console.log(`[Varendal World Server] Draining ${WORLD_ID} (${reason})...`);
  await publishHeartbeat("draining");

  if (warnSeconds > 0 && clients.size > 0) {
    const msg = `${WORLD_NAME} is updating in ${warnSeconds}s — progress is saved automatically!`;
    broadcastPacket({
      op: Opcode.S2C_CHAT,
      channel: ChatChannel.System,
      senderName: "Server",
      text: msg,
      timestamp: Date.now(),
    });
    broadcastPacket({
      op: Opcode.S2C_EVENTS,
      events: [{ kind: "toast", text: msg, tone: "warn" }],
    });
    await new Promise((r) => setTimeout(r, warnSeconds * 1000));
  }

  clearInterval(tickInterval);
  clearInterval(autosaveInterval);

  // Atomically flush all online characters & release their world leases before closing sockets
  const onlinePlayers = sim.getAllPlayers();
  if (onlinePlayers.length > 0 && supabaseStore && supabaseSchemaReady) {
    await Promise.allSettled(onlinePlayers.map((p) => persistPlayerToSupabase(p, true)));
  }

  for (const ws of clients.keys()) {
    try {
      ws.close(1012, reason);
    } catch {
      // ignore close errors
    }
  }
  await publishHeartbeat("offline");
  wss.close();
  httpServer.close();
  process.exit(0);
}

process.on("SIGTERM", () => {
  void gracefulShutdown("Server update deploy", 3);
});

process.on("SIGINT", () => {
  void gracefulShutdown("Interrupt", 0);
});
