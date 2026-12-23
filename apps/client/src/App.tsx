import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChatChannel,
  DEFAULT_LOADOUT,
  Direction,
  vectorToDirection,
  type CosmeticLoadout,
} from "@varendal/shared";
import type { SelfPlayerState } from "@varendal/protocol";
import { ActionButtons } from "./components/ActionButtons.js";
import { BottomHudBar, type OpenModalKind } from "./components/BottomHudBar.js";
import { ChatModal, ChatPreviewOverlay, type ChatEntry } from "./components/ChatOverlay.js";
import {
  DEFAULT_HUD_LAYOUT,
  HudLayoutEditor,
  loadHudLayout,
  saveHudLayout,
  type HudLayoutConfig,
} from "./components/HudLayoutEditor.js";
import {
  BankModal,
  CharacterModal,
  SettingsModal,
  WorldMapModal,
  type CharacterTabKind,
} from "./components/Modals.js";
import { RotateLandscapeOverlay } from "./components/RotateLandscapeOverlay.js";
import { TitleOverlay } from "./components/TitleOverlay.js";
import { VirtualJoystick } from "./components/VirtualJoystick.js";
import { getCoaUiKit } from "./game/coaPixelUi.js";
import {
  fetchClientGameContent,
  setActiveWorldServer,
  type ClientGameContent,
} from "./game/contentClient.js";
import { VarendalEngine, type HudFrameSync } from "./game/VarendalEngine.js";
import { WorldNetworkClient } from "./game/network.js";
import {
  applyPwaUpdateNow,
  checkAndApplyOtaUpdate,
  type OtaUpdateState,
} from "./game/otaUpdater.js";
import {
  getSavedHeroName,
  getStoredAuthSession,
  refreshAuthSessionIfNeeded,
  signOutSession,
  type SupabaseAuthSession,
} from "./game/supabaseAuth.js";
import {
  fetchWorldDirectory,
  pickInitialWorld,
  saveSelectedWorldId,
  type WorldDirectoryItem,
} from "./game/worldDirectory.js";

const RANDOM_HERO_NAMES = [
  "Pwntus",
  "Lucas",
  "Kaelen",
  "Lyra",
  "Bram",
  "Soren",
  "Vex",
  "Elowen",
];

function pickRandomHeroName(): string {
  const base = RANDOM_HERO_NAMES[Math.floor(Math.random() * RANDOM_HERO_NAMES.length)] ?? "Hero";
  const num = Math.floor(10 + Math.random() * 89);
  return `${base}${num}`;
}

const INITIAL_SELF_STATE: SelfPlayerState = {
  gold: 1250,
  shards: 250,
  meleeXp: 0,
  miningXp: 0,
  woodcuttingXp: 0,
  hpStat: 14,
  defStat: 12,
  hotbar: new Array(8).fill(null),
  inventory: new Array(30).fill(null),
  bank: new Array(30).fill(null),
  activeBuffs: [],
};

const CHARACTER_TABS = new Set<string>([
  "inventory",
  "pets",
  "skills",
  "craft",
  "boosts",
  "wardrobe",
  "shop",
]);

function isCharacterTab(modal: OpenModalKind): modal is CharacterTabKind {
  return modal !== null && CHARACTER_TABS.has(modal);
}

function readViewportMetrics() {
  const w = window.visualViewport?.width ?? window.innerWidth;
  const h = window.visualViewport?.height ?? window.innerHeight;
  const isTouchLike =
    Math.min(w, h) < 768 || Boolean(window.matchMedia?.("(pointer: coarse)").matches);
  const isPortraitBlocked = isTouchLike && h > w + 24;
  // Scale HUD cleanly on short phone landscape screens (~360-430px tall) to match CoA mobile proportions
  const autoHudScale = h < 540 ? Math.max(0.64, Math.min(0.92, h / 515)) : 1;
  return { width: w, height: h, isPortraitBlocked, autoHudScale };
}

function tryLockLandscape(): void {
  try {
    const orientation = window.screen?.orientation as
      | { lock?: (mode: string) => Promise<void> }
      | undefined;
    if (orientation?.lock) {
      void orientation.lock("landscape").catch(() => {
        // Browsers (especially iOS Safari / desktop) reject lock outside fullscreen — RotateLandscapeOverlay covers them cleanly
      });
    }
  } catch {
    // ignore unsupported orientation API
  }
}

export const App: React.FC = () => {
  // Ensure 2x-baked 9-slice CoA pixel UI CSS variables & icons are injected immediately on frame 0
  const coaUi = getCoaUiKit();
  const [viewport, setViewport] = useState(readViewportMetrics);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<VarendalEngine | null>(null);
  const netRef = useRef<WorldNetworkClient | null>(null);

  const [content, setContent] = useState<ClientGameContent | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uiIconUrls, setUiIconUrls] = useState<Record<string, string>>({});

  // Connection, auth & title state
  const [joined, setJoined] = useState(false);
  const [authSession, setAuthSession] = useState<SupabaseAuthSession | null>(() =>
    getStoredAuthSession()
  );
  const [defaultName] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("name") || getSavedHeroName() || pickRandomHeroName();
  });
  const [connStatus, setConnStatus] = useState<"connecting" | "connected" | "disconnected">(
    "disconnected"
  );
  const [worlds, setWorlds] = useState<WorldDirectoryItem[]>([]);
  const [selectedWorld, setSelectedWorld] = useState<WorldDirectoryItem | null>(null);
  const [worldsLoading, setWorldsLoading] = useState(true);
  const [otaState, setOtaState] = useState<OtaUpdateState>({ phase: "idle" });
  const [worldName, setWorldName] = useState("World 1 (EU)");
  const [, setPingMs] = useState(12);
  const [, setPlayerCount] = useState(0);

  // Live HUD & Modal state
  const [hud, setHud] = useState<HudFrameSync>({
    zoneName: "Varendal Glade",
    zoneBiome: "overworld",
    playerFloor: 0,
    playerHp: 420,
    playerMaxHp: 420,
    playerLevel: 12,
    playerTileX: 17.5,
    playerTileY: 13.5,
    isMining: false,
    interactPrompt: null,
  });
  const [selfState, setSelfState] = useState<SelfPlayerState>(INITIAL_SELF_STATE);
  const [loadout, setLoadout] = useState<CosmeticLoadout>(DEFAULT_LOADOUT);
  const [activeModal, setActiveModal] = useState<OpenModalKind>(null);

  // CoA Settings & Customizable HUD Layout
  const [lockJoystick, setLockJoystick] = useState(false);
  const [hideNames, setHideNames] = useState(false);
  const [showChatPreview, setShowChatPreview] = useState(true);
  const [showTimers, setShowTimers] = useState(true);
  const [showAttackButton, setShowAttackButton] = useState(true);
  const [hudLayout, setHudLayout] = useState<HudLayoutConfig>(() => loadHudLayout());
  const [editingHud, setEditingHud] = useState(false);

  // Chat & center screen status toast (matching docs/reference/05_settings_audio_game.png)
  const [chatMessages, setChatMessages] = useState<ChatEntry[]>([]);
  const chatIdRef = useRef(1);
  const [toast, setToast] = useState<{ text: string; tone: "info" | "warn" | "gain" } | null>(
    null
  );
  const toastTimerRef = useRef<number | null>(null);

  // Unified input state (Virtual Joystick + Desktop WASD + Attack button)
  const joyVecRef = useRef({ x: 0, y: 0 });
  const keyVecRef = useRef({ x: 0, y: 0 });
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const [keyboardVecUi, setKeyboardVecUi] = useState({ x: 0, y: 0 });
  const attackButtonHeldRef = useRef(false);
  const attackKeyHeldRef = useRef(false);
  const [attackHeldUi, setAttackHeldUi] = useState(false);
  const facingRef = useRef<Direction>(Direction.Down);
  const activeModalRef = useRef<OpenModalKind>(null);
  activeModalRef.current = activeModal;
  const hudRef = useRef<HudFrameSync>(hud);
  hudRef.current = hud;

  const joinedRef = useRef(false);
  joinedRef.current = joined;

  useEffect(() => {
    const syncViewport = () => setViewport(readViewportMetrics());
    syncViewport();
    tryLockLandscape();

    const onFirstGesture = () => tryLockLandscape();
    window.addEventListener("resize", syncViewport);
    window.addEventListener("orientationchange", syncViewport);
    window.visualViewport?.addEventListener("resize", syncViewport);
    window.addEventListener("pointerdown", onFirstGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener("resize", syncViewport);
      window.removeEventListener("orientationchange", syncViewport);
      window.visualViewport?.removeEventListener("resize", syncViewport);
      window.removeEventListener("pointerdown", onFirstGesture);
    };
  }, []);

  useEffect(() => {
    if (!viewport.isPortraitBlocked) return;
    joyVecRef.current = { x: 0, y: 0 };
    keyVecRef.current = { x: 0, y: 0 };
    attackButtonHeldRef.current = false;
    attackKeyHeldRef.current = false;
    setAttackHeldUi(false);
    engineRef.current?.setLocalInput(0, 0, false, facingRef.current);
  }, [viewport.isPortraitBlocked]);

  useEffect(() => {
    void refreshAuthSessionIfNeeded().then((s) => {
      if (s) setAuthSession(s);
    });
    const runOtaCheck = () =>
      void checkAndApplyOtaUpdate(setOtaState, { isInGame: joinedRef.current });
    runOtaCheck();
    const onVisibility = () => {
      if (document.visibilityState === "visible") runOtaCheck();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const intervalId = window.setInterval(runOtaCheck, 120_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(intervalId);
    };
  }, []);

  const refreshWorlds = useCallback(async () => {
    setWorldsLoading(true);
    try {
      const list = await fetchWorldDirectory();
      setWorlds(list);
      setSelectedWorld((prev) => {
        if (prev) {
          const updated = list.find((w) => w.id === prev.id);
          if (updated) return updated;
        }
        return pickInitialWorld(list);
      });
    } finally {
      setWorldsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorlds();
  }, [refreshWorlds]);

  const handleSelectWorld = useCallback((w: WorldDirectoryItem) => {
    saveSelectedWorldId(w.id);
    setSelectedWorld(w);
    setActiveWorldServer(w.httpUrl, w.wsUrl);
    setWorldName(`${w.name} (${w.region})`);
  }, []);

  // Keep active server endpoints synced with the selected world
  useEffect(() => {
    if (!selectedWorld) return;
    setActiveWorldServer(selectedWorld.httpUrl, selectedWorld.wsUrl);
    setWorldName(`${selectedWorld.name} (${selectedWorld.region})`);
  }, [selectedWorld]);

  const pushToast = useCallback((text: string, tone: "info" | "warn" | "gain" = "info") => {
    setToast({ text, tone });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // 1. Fetch Zod-validated LDtk world + game content catalog from selected world server
  useEffect(() => {
    if (worldsLoading && !selectedWorld) return;
    let cancelled = false;
    setLoadError(null);
    fetchClientGameContent(selectedWorld?.httpUrl)
      .then((loaded) => {
        if (!cancelled) setContent(loaded);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedWorld?.httpUrl, worldsLoading]);

  // 2. Boot PixiJS v8 Renderer once content is ready
  useEffect(() => {
    if (!content || !canvasHostRef.current) return;

    const engine = new VarendalEngine(
      canvasHostRef.current,
      content,
      (sync) => setHud(sync),
      (zoneName, biome) => {
        pushToast(
          biome === "cave"
            ? `Entered ${zoneName} — Torches & Emissive Glow Active`
            : `Entered ${zoneName}`,
          "info"
        );
      },
      (icons) => {
        if (alive) setUiIconUrls(icons);
      }
    );
    engineRef.current = engine;

    let alive = true;
    engine.init().then(() => {
      if (alive) {
        setUiIconUrls(engine.getUiIconUrls());
      }
    });

    return () => {
      alive = false;
      engine.destroy();
      engineRef.current = null;
    };
  }, [content, pushToast]);

  // Keep engine name visibility synced with Settings toggle
  useEffect(() => {
    engineRef.current?.setHideNames(hideNames);
  }, [hideNames]);

  // 3. Connect to authoritative 10 Hz World Server once player enters world
  const handleEnterWorld = useCallback(
    (heroName: string, accessToken?: string) => {
      if (netRef.current) return;
      setJoined(true);

      const client = new WorldNetworkClient({
        onStatus: setConnStatus,
        onWelcome: (info) => {
          setWorldName(`${info.worldName} (${info.region})`);
          engineRef.current?.setLocalPlayerId(info.playerId);
        },
        onSnapshot: (snap) => {
          setPlayerCount(snap.players.length);
          engineRef.current?.applySnapshot(snap);
        },
        onEvents: (events) => {
          engineRef.current?.applyWorldEvents(events);
          for (const ev of events) {
            if (ev.kind === "toast") {
              pushToast(ev.text, ev.tone);
            }
          }
        },
        onSelfState: (state) => {
          setSelfState(state);
        },
        onChat: (msg) => {
          setChatMessages((prev) => [
            ...prev.slice(-80),
            { id: chatIdRef.current++, ...msg, receivedAt: Date.now() },
          ]);
        },
        onPong: (ms, count) => {
          setPingMs(ms);
          setPlayerCount(count);
        },
      });

      netRef.current = client;
      client.connect(heroName, loadout, accessToken);
    },
    [loadout, pushToast]
  );

  const handleInteract = useCallback(() => {
    if (hudRef.current.interactPrompt?.kind === "bank") {
      setActiveModal((m) => (m === "bank" ? null : "bank"));
      return;
    }
    netRef.current?.sendInteract();
  }, []);

  const handleHudLayoutChange = useCallback((next: HudLayoutConfig) => {
    setHudLayout(next);
    saveHudLayout(next);
  }, []);

  const handleLogout = useCallback(async () => {
    if (authSession) {
      await signOutSession();
      setAuthSession(null);
    }
    netRef.current?.destroy();
    netRef.current = null;
    setActiveModal(null);
    setJoined(false);
  }, [authSession]);

  // Support ?autojoin=1 for instant multi-tab dev/verification testing
  useEffect(() => {
    if (!content || joined) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("autojoin") === "1") {
      handleEnterWorld(defaultName);
    }
  }, [content, joined, defaultName, handleEnterWorld]);

  useEffect(() => {
    return () => {
      netRef.current?.destroy();
      netRef.current = null;
    };
  }, []);

  // 4. Feed live input directly into PixiJS 60 FPS prediction AND send 20 Hz updates to server
  const sendCombinedInput = useCallback(() => {
    const mapLocked = activeModalRef.current === "map";
    const mx = mapLocked
      ? 0
      : Math.abs(joyVecRef.current.x) > 0.05
      ? joyVecRef.current.x
      : keyVecRef.current.x;
    const my = mapLocked
      ? 0
      : Math.abs(joyVecRef.current.y) > 0.05
      ? joyVecRef.current.y
      : keyVecRef.current.y;
    const attacking = mapLocked ? false : attackButtonHeldRef.current || attackKeyHeldRef.current;
    facingRef.current = vectorToDirection(mx, my, facingRef.current);
    engineRef.current?.setLocalInput(mx, my, attacking, facingRef.current);
    netRef.current?.sendInput(mx, my, attacking, facingRef.current);
  }, []);

  // Immediately halt all movement & held keys when the World Map opens (walking is disabled while map is open!)
  useEffect(() => {
    if (activeModal === "map") {
      pressedKeysRef.current.clear();
      joyVecRef.current = { x: 0, y: 0 };
      keyVecRef.current = { x: 0, y: 0 };
      setKeyboardVecUi({ x: 0, y: 0 });
      attackButtonHeldRef.current = false;
      attackKeyHeldRef.current = false;
      setAttackHeldUi(false);
      engineRef.current?.setLocalInput(0, 0, false, facingRef.current);
      netRef.current?.sendInput(0, 0, false, facingRef.current);
    }
  }, [activeModal]);

  useEffect(() => {
    if (!joined) return;
    const id = window.setInterval(sendCombinedInput, 50);
    return () => window.clearInterval(id);
  }, [joined, sendCombinedInput]);

  // 5. Desktop keyboard bindings (WASD/Arrows, Space/J attack, E/F interact, 1-8 potions, C wardrobe, I inventory, Enter chat)
  useEffect(() => {
    if (!joined) return;
    const pressed = pressedKeysRef.current;

    const recomputeKeys = () => {
      if (activeModalRef.current === "map") {
        keyVecRef.current = { x: 0, y: 0 };
        setKeyboardVecUi({ x: 0, y: 0 });
        sendCombinedInput();
        return;
      }
      let x = 0;
      let y = 0;
      if (pressed.has("KeyA") || pressed.has("ArrowLeft")) x -= 1;
      if (pressed.has("KeyD") || pressed.has("ArrowRight")) x += 1;
      if (pressed.has("KeyW") || pressed.has("ArrowUp")) y -= 1;
      if (pressed.has("KeyS") || pressed.has("ArrowDown")) y += 1;
      const mag = Math.hypot(x, y);
      if (mag > 1) {
        x /= mag;
        y /= mag;
      }
      keyVecRef.current = { x, y };
      setKeyboardVecUi({ x, y });
      sendCombinedInput();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Ignore shortcuts while typing in chat/name inputs
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        if (e.key === "Escape") setActiveModal(null);
        return;
      }

      if (e.key === "Escape") {
        setActiveModal(null);
        return;
      }
      if (e.code === "KeyM") {
        setActiveModal((m) => (m === "map" ? null : "map"));
        return;
      }
      // Disable walking, attacking, and interacting while World Map is open
      if (activeModalRef.current === "map") {
        if (
          [
            "KeyW",
            "KeyA",
            "KeyS",
            "KeyD",
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
            "Space",
          ].includes(e.code)
        ) {
          e.preventDefault();
        }
        return;
      }
      if (e.code === "Enter") {
        e.preventDefault();
        setActiveModal((m) => (m === "chat" ? null : "chat"));
        return;
      }
      if (e.code === "KeyC") {
        setActiveModal((m) => (m === "wardrobe" ? null : "wardrobe"));
        return;
      }
      if (e.code === "KeyI") {
        setActiveModal((m) => (m === "inventory" ? null : "inventory"));
        return;
      }
      if (e.code === "KeyE" || e.code === "KeyF") {
        handleInteract();
        return;
      }
      if (e.code === "Space" || e.code === "KeyJ") {
        e.preventDefault();
        attackKeyHeldRef.current = true;
        setAttackHeldUi(true);
        sendCombinedInput();
        return;
      }
      if (e.key >= "1" && e.key <= "8") {
        netRef.current?.sendUseSlot(Number(e.key) - 1);
        return;
      }

      if (
        [
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
        ].includes(e.code)
      ) {
        e.preventDefault();
        pressed.add(e.code);
        recomputeKeys();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "KeyJ") {
        attackKeyHeldRef.current = false;
        setAttackHeldUi(attackButtonHeldRef.current);
        sendCombinedInput();
        return;
      }
      if (pressed.delete(e.code)) {
        recomputeKeys();
      }
    };

    const onBlur = () => {
      pressed.clear();
      attackKeyHeldRef.current = false;
      attackButtonHeldRef.current = false;
      setAttackHeldUi(false);
      recomputeKeys();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [joined, sendCombinedInput, handleInteract]);

  const handleJoystickVector = useCallback(
    (vec: { x: number; y: number }) => {
      if (activeModalRef.current === "map") return;
      joyVecRef.current = vec;
      sendCombinedInput();
    },
    [sendCombinedInput]
  );

  const handleAttackButton = useCallback(
    (held: boolean) => {
      if (activeModalRef.current === "map") return;
      attackButtonHeldRef.current = held;
      setAttackHeldUi(held || attackKeyHeldRef.current);
      sendCombinedInput();
    },
    [sendCombinedInput]
  );

  // Stable callbacks for WorldMapModal so 12.5 Hz HUD updates NEVER re-render the heavy map canvas!
  const handleRenderWorldMap = useCallback(
    (canvas: HTMLCanvasElement, zoom: number, floor: number) => {
      engineRef.current?.renderWorldMapCanvas(canvas, zoom, floor);
    },
    []
  );

  const handleIsTileExplored = useCallback(
    (tx: number, ty: number, floor: number) =>
      engineRef.current ? engineRef.current.isWorldTileExplored(tx, ty, floor) : true,
    []
  );

  const handleCloseModal = useCallback(() => setActiveModal(null), []);

  const handleLoadoutChange = useCallback((next: CosmeticLoadout) => {
    setLoadout(next);
    netRef.current?.sendSetLoadout(next);
  }, []);

  const currentWeaponDef = content?.cosmeticsById.get(loadout.weaponId);
  const weaponIconKey = `weapon_${currentWeaponDef?.styleKey ?? "glacial"}`;
  const hudScale = viewport.autoHudScale;
  const scaledTransform = (t: { dx: number; dy: number; scale: number }) => ({
    dx: Math.round(t.dx * hudScale),
    dy: Math.round(t.dy * hudScale),
    scale: Number((t.scale * hudScale).toFixed(3)),
  });

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden bg-[#0b0e18]">
      {/* Fullscreen PixiJS v8 Landscape World Canvas */}
      <div ref={canvasHostRef} className="fixed inset-0 w-[100dvw] h-[100dvh] z-0" />

      {/* Landscape-Only Lock Overlay for iOS/Android Phones Held in Portrait */}
      {viewport.isPortraitBlocked && (
        <RotateLandscapeOverlay onTryLockLandscape={tryLockLandscape} />
      )}

      {/* Loading / Error Banner */}
      {!content && !loadError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0e18] text-[#f5d061] text-sm pixel-text">
          Loading Varendal LDtk World & Content...
        </div>
      )}
      {loadError && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#0b0e18] p-6 text-center">
          <div className="text-red-400 font-bold text-sm">
            Could not connect to Varendal World Server
          </div>
          <div className="text-xs text-slate-300 max-w-md">{loadError}</div>
          <div className="text-[11px] text-amber-300">
            Make sure the world server is running via <code>pnpm dev</code>
          </div>
        </div>
      )}

      {/* Title / Login Overlay over live PixiJS canvas */}
      {content && !joined && (
        <TitleOverlay
          defaultName={defaultName}
          worlds={worlds}
          selectedWorld={selectedWorld}
          worldsLoading={worldsLoading}
          onSelectWorld={handleSelectWorld}
          onRefreshWorlds={() => void refreshWorlds()}
          otaState={otaState}
          authSession={authSession}
          onAuthSessionChange={setAuthSession}
          onEnterWorld={handleEnterWorld}
        />
      )}

      {/* Non-intrusive Reconnecting Banner when a world server restarts for an update */}
      {joined && connStatus !== "connected" && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-40 px-3 py-1 bg-[#1a130b]/92 border-2 border-[#f5d061] text-[#ffe44d] text-[13px] pixel-text pointer-events-none">
          {connStatus === "connecting" ? "Connecting to world..." : "Reconnecting to world..."}
        </div>
      )}

      {/* Live OTA Update Ready Banner (PWA & Web — tap to apply immediately!) */}
      {joined && otaState.phase === "ready" && (
        <button
          type="button"
          onClick={() => applyPwaUpdateNow(otaState.version)}
          className="fixed top-2 left-1/2 -translate-x-1/2 z-40 px-3 py-1 bg-[#10283d]/95 border-2 border-[#38bdf8] text-[#e0f2fe] text-[15px] pixel-text cursor-pointer hover:brightness-115 active:scale-95"
        >
          {otaState.message || "Update ready — Tap to reload"}
        </button>
      )}

      {/* Active In-Game CoA HUD */}
      {content && joined && (
        <>
          {/* Top-Left Semi-Transparent Scrolling Chat Overlay */}
          <ChatPreviewOverlay
            messages={chatMessages}
            showPreview={showChatPreview}
            onOpenModal={() => setActiveModal("chat")}
            layoutTransform={scaledTransform(hudLayout.chat)}
          />

          {/* Top-Right Active Buff Timers only (matching authentic CoA HUD — no dev zone pill) */}
          {showTimers && selfState.activeBuffs.length > 0 && (
            <div className="fixed top-2 right-2.5 z-20 flex items-center gap-1.5 pointer-events-none">
              {selfState.activeBuffs.map((buff) => (
                <div
                  key={buff.id}
                  className="coa-slot px-2 py-0.5 flex items-center gap-1.5 text-[11px]"
                >
                  <img
                    src={buff.id === "speed" ? coaUi.icons.stat_luck : coaUi.icons.stat_str}
                    alt={buff.id}
                    className="w-[27px] h-[27px] pixel-img"
                    draggable={false}
                  />
                  <span className="text-[18px] text-[#86efac] pixel-text leading-none">
                    {buff.remainingSec}s
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Center-Screen Status Toast right above HUD Bar (matching "Your speed boost has worn off." in Screenshot 3!) */}
          {toast && (
            <div
              style={{
                bottom: `calc(${Math.round(142 * hudScale)}px + env(safe-area-inset-bottom, 0px))`,
                transform: `translateX(-50%) scale(${hudScale})`,
                transformOrigin: "bottom center",
              }}
              className="fixed left-1/2 z-30 pointer-events-none px-3 py-0.5 bg-[#100d0a]/62"
            >
              <span
                className={`text-[24px] pixel-text whitespace-nowrap leading-none ${
                  toast.tone === "warn"
                    ? "text-[#ffe44d]"
                    : toast.tone === "gain"
                    ? "text-[#7ef29d]"
                    : "text-[#ffe44d]"
                }`}
              >
                {toast.text}
              </span>
            </div>
          )}

          {/* Bottom-Left Lockable Dynamic/Fixed Virtual Joystick */}
          <VirtualJoystick
            locked={lockJoystick}
            onToggleLock={() => setLockJoystick((l) => !l)}
            keyboardVec={keyboardVecUi}
            onVectorChange={handleJoystickVector}
            layoutTransform={scaledTransform(hudLayout.joystick)}
          />

          {/* Bottom-Center Authentic CoA HP / Level / Quick Menu / 8-Slot Consumable Bar */}
          <BottomHudBar
            hp={hud.playerHp}
            maxHp={hud.playerMaxHp}
            level={hud.playerLevel}
            hotbar={selfState.hotbar}
            itemsById={content.itemsById}
            uiIconUrls={uiIconUrls}
            activeModal={activeModal}
            onOpenModal={setActiveModal}
            onUseSlot={(idx) => netRef.current?.sendUseSlot(idx)}
            layoutTransform={scaledTransform(hudLayout.bottomBar)}
          />

          {/* Bottom-Right Stacked Context-Sensitive Interact (auto-hides!) + Hold-to-Attack */}
          <ActionButtons
            weaponIconUrl={uiIconUrls[weaponIconKey] ?? ""}
            weaponName={currentWeaponDef?.name ?? "Sword"}
            attackHeld={attackHeldUi}
            onAttackChange={handleAttackButton}
            interactPrompt={hud.interactPrompt}
            interactIconUrl={
              hud.interactPrompt ? uiIconUrls[hud.interactPrompt.iconKey] ?? "" : ""
            }
            isMining={hud.isMining}
            onInteract={handleInteract}
            showAttackButton={showAttackButton}
            layoutTransform={scaledTransform(hudLayout.actions)}
          />

          {/* CoA Character / Backpack / Tabs Modal */}
          {isCharacterTab(activeModal) && (
            <CharacterModal
              activeTab={activeModal}
              onChangeTab={(tab) => setActiveModal(tab)}
              selfState={selfState}
              loadout={loadout}
              onChangeLoadout={handleLoadoutChange}
              content={content}
              uiIconUrls={uiIconUrls}
              onClose={() => setActiveModal(null)}
            />
          )}

          {activeModal === "chat" && (
            <ChatModal
              worldName={worldName}
              messages={chatMessages}
              showPreview={showChatPreview}
              onTogglePreview={() => setShowChatPreview((s) => !s)}
              onSend={(channel: ChatChannel, text: string) =>
                netRef.current?.sendChat(channel, text)
              }
              onClose={() => setActiveModal(null)}
            />
          )}

          {activeModal === "bank" && (
            <BankModal
              selfState={selfState}
              content={content}
              uiIconUrls={uiIconUrls}
              onTransfer={(dir, slotIndex, qty) =>
                netRef.current?.sendBankTransfer(dir, slotIndex, qty)
              }
              onClose={() => setActiveModal(null)}
            />
          )}

          {activeModal === "settings" && (
            <SettingsModal
              lockJoystick={lockJoystick}
              hideNames={hideNames}
              showChatPreview={showChatPreview}
              showTimers={showTimers}
              showAttackButton={showAttackButton}
              authEmail={authSession?.email ?? null}
              onToggleLockJoystick={() => setLockJoystick((l) => !l)}
              onToggleHideNames={() => setHideNames((h) => !h)}
              onToggleChatPreview={() => setShowChatPreview((s) => !s)}
              onToggleShowTimers={() => setShowTimers((t) => !t)}
              onToggleAttackButton={() => setShowAttackButton((b) => !b)}
              onEditHudLayout={() => setEditingHud(true)}
              onLogout={() => void handleLogout()}
              onRespawn={() => netRef.current?.send({ op: 0x08 })}
              onPlaceholderNotice={(msg) => pushToast(msg, "info")}
              onClose={() => setActiveModal(null)}
            />
          )}

          {editingHud && (
            <HudLayoutEditor
              layout={hudLayout}
              onChange={handleHudLayoutChange}
              onReset={() => handleHudLayoutChange(structuredClone(DEFAULT_HUD_LAYOUT))}
              onDone={() => setEditingHud(false)}
            />
          )}

          {activeModal === "map" && (
            <WorldMapModal
              content={content}
              playerTileX={hud.playerTileX}
              playerTileY={hud.playerTileY}
              playerFloor={hud.playerFloor}
              renderWorldMap={handleRenderWorldMap}
              isTileExplored={handleIsTileExplored}
              onClose={handleCloseModal}
            />
          )}
        </>
      )}
    </div>
  );
};
