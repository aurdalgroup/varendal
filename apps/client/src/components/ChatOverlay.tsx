import React, { useEffect, useRef, useState } from "react";
import { ChatChannel } from "@varendal/shared";
import { getCoaUiKit, type CoaUiIconKey } from "../game/coaPixelUi.js";

export interface ChatEntry {
  id: number;
  channel: ChatChannel;
  senderName: string;
  text: string;
  timestamp: number;
  receivedAt: number;
}

const PREVIEW_TTL_MS = 8000;
const MAX_PREVIEW_LINES = 8;

interface ChatOverlayProps {
  messages: ChatEntry[];
  showPreview: boolean;
  onOpenModal: () => void;
  layoutTransform?: { dx: number; dy: number; scale: number };
}

/**
 * Authentic CoA Top-Left Chat Feed:
 * - Flush to top-left with zero vertical gap between stacked lines
 * - Each line disappears cleanly after ~8s without fade animation
 * - Caps at 8 visible lines (oldest drops first)
 */
export const ChatPreviewOverlay: React.FC<ChatOverlayProps> = ({
  messages,
  showPreview,
  onOpenModal,
  layoutTransform,
}) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!showPreview) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [showPreview, messages.length]);

  if (!showPreview) return null;

  const active = messages
    .filter((m) => now - m.receivedAt < PREVIEW_TTL_MS)
    .slice(-MAX_PREVIEW_LINES);

  if (active.length === 0) return null;

  return (
    <div
      onClick={onOpenModal}
      style={{
        left: "calc(8px + env(safe-area-inset-left, 0px))",
        ...(layoutTransform
          ? {
              transform: `translate(${layoutTransform.dx}px, ${layoutTransform.dy}px) scale(${layoutTransform.scale})`,
              transformOrigin: "top left",
            }
          : {}),
      }}
      className="fixed top-0 z-20 flex flex-col items-start max-w-[380px] sm:max-w-[460px] cursor-pointer pointer-events-auto"
      title="Click to open Chat"
    >
      {active.map((m) => (
        <div
          key={m.id}
          className="px-1.5 py-[1px] bg-[#100d0a]/68 text-[17px] leading-[1.08] max-w-full truncate"
        >
          <span
            className={
              m.channel === ChatChannel.System
                ? "text-[#4ade80]"
                : m.channel === ChatChannel.Guild
                ? "text-[#60a5fa]"
                : "text-[#ffe14d]"
            }
          >
            {m.senderName} :{" "}
          </span>
          <span
            className={
              m.channel === ChatChannel.System ? "text-[#bbf7d0]" : "text-[#f8f4e8]"
            }
          >
            {m.text}
          </span>
        </div>
      ))}
    </div>
  );
};

interface ChatModalProps {
  worldName: string;
  messages: ChatEntry[];
  showPreview: boolean;
  onTogglePreview: () => void;
  onSend: (channel: ChatChannel, text: string) => void;
  onClose: () => void;
}

type ChatTabId = "ignore" | "whisper" | "guild" | "world" | "system";

const CHAT_TABS: Array<{
  id: ChatTabId;
  label: string;
  icon: CoaUiIconKey;
  channel?: ChatChannel;
  placeholderNote?: string;
}> = [
  {
    id: "ignore",
    label: "Blocked Players",
    icon: "chat_ignore",
    placeholderNote: "Ignore / block list management coming soon.",
  },
  {
    id: "whisper",
    label: "Direct Messages",
    icon: "chat_whisper",
    channel: ChatChannel.Whisper,
    placeholderNote: "Private player whispers and Friends list coming soon.",
  },
  {
    id: "guild",
    label: "Guild Chat",
    icon: "chat_guild",
    channel: ChatChannel.Guild,
    placeholderNote: "Guild system & guild chat coming soon.",
  },
  {
    id: "world",
    label: "World Chat",
    icon: "chat_world",
    channel: ChatChannel.World,
  },
  {
    id: "system",
    label: "System Log",
    icon: "chat_system",
    channel: ChatChannel.System,
  },
];

/** Authentic CoA 5-Tab Unified 3× Pixel Chat Modal (matching user Screenshot 2) */
export const ChatModal: React.FC<ChatModalProps> = ({
  worldName,
  messages,
  showPreview,
  onTogglePreview,
  onSend,
  onClose,
}) => {
  const ui = getCoaUiKit();
  const [activeTab, setActiveTab] = useState<ChatTabId>("world");
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const tabMeta = CHAT_TABS.find((t) => t.id === activeTab) ?? CHAT_TABS[3]!;
  const shortWorld = worldName.replace(/\s*\(.*\)\s*$/, "").trim() || "World 1";

  const visible =
    activeTab === "world"
      ? messages
      : activeTab === "system"
      ? messages.filter((m) => m.channel === ChatChannel.System)
      : tabMeta.channel !== undefined
      ? messages.filter((m) => m.channel === tabMeta.channel)
      : [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [visible.length, activeTab]);

  useEffect(() => {
    if (activeTab === "world" || activeTab === "guild" || activeTab === "whisper") {
      inputRef.current?.focus();
    }
  }, [activeTab]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    const sendCh =
      activeTab === "guild"
        ? ChatChannel.Guild
        : activeTab === "whisper"
        ? ChatChannel.Whisper
        : ChatChannel.World;
    onSend(sendCh, trimmed);
    setDraft("");
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-3 pointer-events-auto">
      <div className="relative flex items-start">
        {/* Main CoA 3× Pixel Modal Frame */}
        <div className="coa-panel w-[min(680px,84vw)] h-[min(440px,86vh)] flex flex-col gap-[6px]">
          {/* Recessed Bronze Header Trough */}
          <div className="coa-trough flex items-center justify-between gap-2 px-1 py-0.5">
            <div className="coa-header-pill px-3 py-0 text-[24px] leading-none min-w-[165px]">
              {activeTab === "world" ? shortWorld : tabMeta.label}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onTogglePreview}
                className="coa-header-pill px-2.5 py-0 text-[18px] leading-none flex items-center gap-2 cursor-pointer hover:brightness-110"
              >
                <img
                  src={showPreview ? ui.icons.led_on : ui.icons.led_off}
                  alt=""
                  className="w-[24px] h-[24px] pixel-img"
                  draggable={false}
                />
                <span className={showPreview ? "text-[#ffe44d]" : "text-[#d9cca8]"}>
                  Show in chat preview
                </span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close Chat"
                className="w-[36px] h-[36px] flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95 flex-shrink-0"
              >
                <img
                  src={ui.icons.sprite_close_x}
                  alt="Close"
                  className="w-[36px] h-[36px] pixel-img pointer-events-none"
                  draggable={false}
                />
              </button>
            </div>
          </div>

          {/* Inner Parchment Cavity holding Dark Message Well + Bottom Input + Lime-Rimmed Green OK */}
          <div className="coa-panel-inner flex-1 min-h-0 flex flex-col gap-1.5 p-1">
            <div className="coa-well coa-scroll flex-1 min-h-0 overflow-y-auto px-2 py-1.5 flex flex-col gap-0.5 text-[18px]">
              {tabMeta.placeholderNote && visible.length === 0 ? (
                <div className="text-[#c9b993] text-[18px] leading-snug">
                  {tabMeta.placeholderNote}
                </div>
              ) : visible.length === 0 ? (
                <div className="text-[#b8a886] text-[18px]">
                  No messages yet. Say hello or try /who or /heal!
                </div>
              ) : (
                visible.map((m) => (
                  <div key={m.id} className="leading-[1.14] break-words">
                    <span
                      className={
                        m.channel === ChatChannel.System
                          ? "text-[#4ade80]"
                          : m.channel === ChatChannel.Guild
                          ? "text-[#60a5fa]"
                          : "text-[#ffe14d]"
                      }
                    >
                      {m.senderName} :{" "}
                    </span>
                    <span className="text-[#f7f1e1]">{m.text}</span>
                  </div>
                ))
              )}
              <div ref={endRef} />
            </div>

            <form onSubmit={submit} className="flex items-center gap-1.5">
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={180}
                disabled={activeTab === "ignore" || activeTab === "system"}
                placeholder={
                  activeTab === "ignore" || activeTab === "system"
                    ? "Read-only channel"
                    : "Type a message (or /who, /heal)..."
                }
                className="coa-well flex-1 px-2 py-0 text-[18px] text-[#fff8e7] placeholder-[#9e8f70] focus:outline-none disabled:opacity-60 leading-none"
              />
              <button
                type="submit"
                disabled={activeTab === "ignore" || activeTab === "system"}
                className="coa-btn-green px-4 py-0 text-[22px] leading-none cursor-pointer hover:brightness-110 active:scale-95 disabled:opacity-50"
              >
                OK
              </button>
            </form>
          </div>
        </div>

        {/* Right-Side 5 Chunky 3× Pixel Channel Tabs (matching Screenshot 2!) */}
        <div className="flex flex-col gap-[6px] -ml-[12px] mt-11 z-10">
          {CHAT_TABS.map((t) => {
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                title={t.label}
                aria-label={t.label}
                data-active={isActive ? "true" : "false"}
                className="coa-tab-right w-[60px] h-[54px] flex items-center justify-center cursor-pointer hover:brightness-110"
              >
                <img
                  src={ui.icons[t.icon]}
                  alt={t.label}
                  className="w-[42px] h-[42px] pixel-img pointer-events-none"
                  draggable={false}
                />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
