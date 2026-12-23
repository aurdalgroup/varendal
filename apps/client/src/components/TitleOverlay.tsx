import React, { useState } from "react";
import { BRAND_CONFIG } from "../game/brandConfig.js";
import { getCoaUiKit } from "../game/coaPixelUi.js";
import type { OtaUpdateState } from "../game/otaUpdater.js";
import {
  isSupabaseAuthConfigured,
  saveHeroName,
  signInWithPassword,
  signOutSession,
  signUpWithPassword,
  type SupabaseAuthSession,
} from "../game/supabaseAuth.js";
import type { WorldDirectoryItem } from "../game/worldDirectory.js";

interface TitleOverlayProps {
  defaultName: string;
  worlds: WorldDirectoryItem[];
  selectedWorld: WorldDirectoryItem | null;
  worldsLoading: boolean;
  onSelectWorld: (world: WorldDirectoryItem) => void;
  onRefreshWorlds: () => void;
  otaState: OtaUpdateState;
  authSession: SupabaseAuthSession | null;
  onAuthSessionChange: (session: SupabaseAuthSession | null) => void;
  onEnterWorld: (heroName: string, accessToken?: string) => void;
}

/**
 * Login / World Picker screen inspired by docs/reference/01_login_screen_world_picker.png:
 * Supports Supabase Email/Password Auth, Quick Play, and live multi-world selection with RTT ping!
 */
export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  defaultName,
  worlds,
  selectedWorld,
  worldsLoading,
  onSelectWorld,
  onRefreshWorlds,
  otaState,
  authSession,
  onAuthSessionChange,
  onEnterWorld,
}) => {
  const ui = getCoaUiKit();
  const authAvailable = isSupabaseAuthConfigured();
  const [tab, setTab] = useState<"play" | "account">(authAvailable ? "account" : "play");
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [worldPickerOpen, setWorldPickerOpen] = useState(false);
  const [name, setName] = useState(authSession?.heroName || defaultName);
  const [email, setEmail] = useState(authSession?.email || "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleQuickPlay = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim() || defaultName;
    saveHeroName(clean);
    onEnterWorld(clean, authSession?.accessToken);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg("Enter both email and password.");
      return;
    }

    setBusy(true);
    try {
      if (authMode === "signin") {
        const res = await signInWithPassword(email, password);
        if (res.error) {
          setErrorMsg(res.error);
          return;
        }
        if (res.session) {
          onAuthSessionChange(res.session);
          const hero = res.session.heroName || name.trim() || defaultName;
          setName(hero);
          saveHeroName(hero);
          onEnterWorld(hero, res.session.accessToken);
        }
      } else {
        const cleanHero = name.trim() || defaultName;
        if (password.length < 6) {
          setErrorMsg("Password must be at least 6 characters.");
          return;
        }
        const res = await signUpWithPassword(email, password, cleanHero);
        if (res.error) {
          setErrorMsg(res.error);
          return;
        }
        if (res.session) {
          onAuthSessionChange(res.session);
          saveHeroName(cleanHero);
          onEnterWorld(cleanHero, res.session.accessToken);
        } else if (res.needsEmailConfirm) {
          setInfoMsg(
            "Account created! Check your email to confirm, or switch to Quick Play right now."
          );
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    await signOutSession();
    onAuthSessionChange(null);
    setPassword("");
    setInfoMsg("Signed out.");
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0b0f1e]/68 backdrop-blur-[1px] overflow-y-auto flex flex-col items-center px-4 py-2">
      <div className="flex flex-col items-center gap-1.5 sm:gap-3 max-w-md w-full my-auto">
        {/* Pixel-fantasy Title Emblem (centralized via BRAND_CONFIG) */}
        <div className="text-center">
          <div className="text-[11px] uppercase tracking-[0.26em] text-[#7dd3fc] pixel-text">
            {BRAND_CONFIG.gameTagline} · v{BRAND_CONFIG.appVersion}
          </div>
          <h1
            className="text-3xl sm:text-4xl font-black tracking-wider text-[#f5d061] mt-0.5 uppercase leading-none"
            style={{
              textShadow:
                "0 4px 0 #17130f, -2px -2px 0 #17130f, 2px -2px 0 #17130f, -2px 2px 0 #17130f, 2px 2px 0 #17130f, 0 0 24px rgba(56,217,255,0.45)",
            }}
          >
            {BRAND_CONFIG.gameTitle}
          </h1>
          {otaState.phase !== "idle" && otaState.message && (
            <div className="mt-1 inline-block px-2.5 py-0.5 bg-[#10283d]/90 border-2 border-[#38bdf8] text-[11px] text-[#e0f2fe] pixel-text">
              {otaState.message}
            </div>
          )}
        </div>

        {/* Auth / Play CoA 9-Slice Parchment Card */}
        <div className="coa-panel w-full max-w-[356px] flex flex-col gap-2">
          <div className="coa-panel-inner p-2.5 flex flex-col gap-2.5">
            {/* Quick Play vs Account Tabs */}
            {authAvailable && (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setTab("play");
                    setErrorMsg(null);
                  }}
                  className={`py-0 text-[18px] leading-none cursor-pointer ${
                    tab === "play"
                      ? "coa-setting-value text-[#ffe44d]"
                      : "coa-setting-label text-[#fff8e6] hover:brightness-110"
                  }`}
                >
                  Quick Play
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab("account");
                    setErrorMsg(null);
                  }}
                  className={`py-0 text-[18px] leading-none cursor-pointer ${
                    tab === "account"
                      ? "coa-setting-value text-[#ffe44d]"
                      : "coa-setting-label text-[#fff8e6] hover:brightness-110"
                  }`}
                >
                  {authSession ? "Account (Signed In)" : "Account Sign In"}
                </button>
              </div>
            )}

            {tab === "play" && (
              <form onSubmit={handleQuickPlay} className="flex flex-col gap-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-[18px] leading-none text-[#3b2f1f]">Hero Name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={18}
                    autoFocus
                    className="coa-well px-2.5 py-0.5 text-[22px] text-[#fff6db] leading-none focus:outline-none"
                  />
                </label>

                  <button
                    type="submit"
                    className="coa-btn-green py-0.5 text-[23px] leading-none cursor-pointer hover:brightness-110 active:scale-[0.98]"
                  >
                    Enter World
                  </button>
              </form>
            )}

            {tab === "account" && authSession && (
              <form onSubmit={handleQuickPlay} className="flex flex-col gap-2.5">
                <div className="coa-well px-2.5 py-1.5 text-[12px] text-[#e8dec0] flex items-center justify-between gap-2">
                  <span className="truncate flex items-center gap-1.5">
                    <img
                      src={ui.icons.led_on}
                      alt=""
                      className="w-3.5 h-3.5 pixel-img flex-shrink-0"
                      draggable={false}
                    />
                    <span className="truncate">{authSession.email}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="text-[11px] text-[#fca5a5] hover:underline font-bold cursor-pointer flex-shrink-0"
                  >
                    Sign Out
                  </button>
                </div>

                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-bold text-[#3b2f1f]">Hero Name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={18}
                    className="coa-well px-2.5 py-1.5 text-[15px] text-[#fff6db] font-bold pixel-text focus:outline-none"
                  />
                </label>

                <button
                  type="submit"
                  className="coa-btn-green py-1.5 text-[15px] font-bold pixel-text cursor-pointer hover:brightness-110 active:scale-[0.98]"
                >
                  Continue as {name.trim() || defaultName}
                </button>
              </form>
            )}

            {tab === "account" && !authSession && (
              <form onSubmit={handleAuthSubmit} className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px] text-[#3b2f1f]">
                  <span className="font-bold">
                    {authMode === "signin" ? "Account Sign In" : "Create Account"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode((m) => (m === "signin" ? "signup" : "signin"));
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="underline font-bold cursor-pointer text-[#4a3010]"
                  >
                    {authMode === "signin" ? "Need an account?" : "Have an account?"}
                  </button>
                </div>

                {authMode === "signup" && (
                  <label className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-bold text-[#3b2f1f]">Hero Name</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={18}
                      className="coa-well px-2 py-1 text-[13px] text-[#fff6db] font-bold focus:outline-none"
                    />
                  </label>
                )}

                <label className="flex flex-col gap-0.5">
                  <span className="text-[11px] font-bold text-[#3b2f1f]">Email</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="adventurer@varendal.com"
                    className="coa-well px-2 py-1 text-[13px] text-[#fff6db] focus:outline-none"
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <span className="text-[11px] font-bold text-[#3b2f1f]">Password</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="coa-well px-2 py-1 text-[13px] text-[#fff6db] focus:outline-none"
                  />
                </label>

                {errorMsg && (
                  <div className="text-[11px] text-[#fecaca] bg-[#5c1616] border-2 border-[#14110d] px-2 py-1 font-bold pixel-text">
                    {errorMsg}
                  </div>
                )}
                {infoMsg && (
                  <div className="text-[11px] text-[#dcfce7] bg-[#1c4d29] border-2 border-[#14110d] px-2 py-1 font-bold pixel-text">
                    {infoMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="coa-btn-green mt-1 py-1.5 text-[14px] font-bold pixel-text cursor-pointer hover:brightness-110 disabled:opacity-60"
                >
                  {busy
                    ? "Connecting..."
                    : authMode === "signin"
                    ? "Sign In & Enter World"
                    : "Create Account & Play"}
                </button>
              </form>
            )}

            {/* Live Clickable Multi-World Selector Pill */}
            <button
              type="button"
              onClick={() => setWorldPickerOpen((o) => !o)}
              className="coa-header-pill w-full px-2.5 py-0.5 flex items-center justify-between text-[17px] leading-none cursor-pointer hover:brightness-110"
            >
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={selectedWorld?.status === "online" ? ui.icons.led_on : ui.icons.led_off}
                  alt=""
                  className="w-[22px] h-[22px] pixel-img flex-shrink-0"
                  draggable={false}
                />
                <span className="text-[#fff4d6] truncate">
                  {selectedWorld?.name ?? (worldsLoading ? "Finding worlds..." : "World 1 (EU)")}
                </span>
              </div>
              <span className="text-[#c9b993] flex-shrink-0">
                {selectedWorld
                  ? `${selectedWorld.playersOnline}/${selectedWorld.maxPlayers} · ${
                      selectedWorld.pingMs != null ? `${selectedWorld.pingMs}ms` : selectedWorld.status
                    }`
                  : "—"}
              </span>
            </button>

            {worldPickerOpen && (
              <div className="coa-well p-1.5 flex flex-col gap-1 max-h-[140px] overflow-y-auto coa-scroll">
                <div className="flex items-center justify-between px-1 text-[11px] text-[#c9b993] pixel-text">
                  <span>Select World ({worlds.length})</span>
                  <button
                    type="button"
                    onClick={onRefreshWorlds}
                    disabled={worldsLoading}
                    className="text-[#ffe44d] hover:underline cursor-pointer disabled:opacity-50"
                  >
                    {worldsLoading ? "Refreshing..." : "Refresh"}
                  </button>
                </div>
                {worlds.map((w) => {
                  const isSel = selectedWorld?.id === w.id;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => {
                        onSelectWorld(w);
                        setWorldPickerOpen(false);
                      }}
                      className={`w-full px-2 py-1 flex items-center justify-between text-[14px] leading-none cursor-pointer border-2 ${
                        isSel
                          ? "bg-[#3d301d] border-[#ffe44d] text-[#ffe44d]"
                          : "bg-[#1d1712] border-[#14110d] text-[#efe5cb] hover:brightness-110"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <img
                          src={w.status === "online" ? ui.icons.led_on : ui.icons.led_off}
                          alt=""
                          className="w-[18px] h-[18px] pixel-img"
                          draggable={false}
                        />
                        <span className="truncate">{w.name}</span>
                      </span>
                      <span className="text-[12px] text-[#c9b993] flex-shrink-0">
                        {w.status === "online"
                          ? `${w.playersOnline} online · ${w.pingMs ?? "—"}ms`
                          : w.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
