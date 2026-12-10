import { useEffect, useMemo, useRef, useState } from 'react';
import type { Room } from 'colyseus.js';
import {
  CATEGORIES,
  GAMES_CATALOG,
  type GameCategory,
  type GameDefinition,
} from '@omniplay/shared';
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  Crown,
  HelpCircle,
  Link2,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  Shuffle,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { isMuted, playClick, playNotify, toggleMute } from '../services/audio';
import { buildRoomInviteUrl } from '../services/colyseus';

export interface RoomPlayerInfo {
  sessionId: string;
  name: string;
  color: string;
  isBot?: boolean;
  isHost?: boolean;
  score?: number;
  connected?: boolean;
  seat?: number;
  ready?: boolean;
}

export interface ChatMessageItem {
  id: string;
  sender: string;
  color?: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export interface RoomFrameProps {
  game: GameDefinition;
  roomCode: string;
  room: Room | null;
  players: RoomPlayerInfo[];
  currentSessionId?: string;
  turnSessionId?: string;
  statusText?: string;
  chatMessages?: ChatMessageItem[];
  onSendChat?: (text: string) => void;
  onLeaveRoom: () => void;
  onAddBot?: () => void;
  onRematch?: () => void;
  onSwitchGame?: (gameId: string) => void;
  deviceMode?: 'phone' | 'tablet' | 'desktop';
  onOpenTour?: () => void;
  children: React.ReactNode;
}

const QUICK_REACTIONS = [
  '👍',
  '🔥',
  '😂',
  'GG',
  'Rematch?',
  'Nice move!',
] as const;

export function RoomFrame({
  game,
  roomCode,
  room,
  players,
  currentSessionId,
  turnSessionId,
  statusText,
  chatMessages = [],
  onSendChat,
  onLeaveRoom,
  onAddBot,
  onRematch,
  onSwitchGame,
  deviceMode,
  onOpenTour,
  children,
}: RoomFrameProps) {
  const [muted, setMutedState] = useState<boolean>(() => isMuted());
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Chat drawer is COLLAPSED by default for distraction-free play
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const lastSeenCountRef = useRef<number>(chatMessages.length);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const copyCodeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyLinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Switch Game modal picker
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [switchQuery, setSwitchQuery] = useState('');
  const [switchCategory, setSwitchCategory] = useState<'all' | GameCategory>('all');

  useEffect(() => {
    return () => {
      if (copyCodeTimerRef.current) clearTimeout(copyCodeTimerRef.current);
      if (copyLinkTimerRef.current) clearTimeout(copyLinkTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (chatMessages.length < lastSeenCountRef.current) {
      lastSeenCountRef.current = chatMessages.length;
      setUnreadCount(0);
      return;
    }

    if (chatOpen) {
      lastSeenCountRef.current = chatMessages.length;
      setUnreadCount(0);
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else if (chatMessages.length > lastSeenCountRef.current) {
      const delta = chatMessages.length - lastSeenCountRef.current;
      setUnreadCount((prev) => prev + delta);
      lastSeenCountRef.current = chatMessages.length;
      playNotify();
    }
  }, [chatMessages.length, chatOpen]);

  useEffect(() => {
    if (!switchModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSwitchModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [switchModalOpen]);

  const switchCandidates = useMemo(() => {
    const q = switchQuery.trim().toLowerCase();
    return GAMES_CATALOG.filter((g) => {
      if (switchCategory !== 'all' && g.category !== switchCategory) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.rulesShort.toLowerCase().includes(q)
      );
    });
  }, [switchQuery, switchCategory]);

  const connectedPlayersCount = useMemo(
    () => players.filter((p) => p.connected !== false).length,
    [players],
  );
  const maxRoomPlayers = Math.max(game.maxPlayers || 2, connectedPlayersCount, 2);
  const minRoomPlayers = Math.max(2, game.minPlayers || 2);
  const friendsReady = connectedPlayersCount >= minRoomPlayers;
  const roomTierLabel =
    maxRoomPlayers === 2 ? '2P' : maxRoomPlayers === 3 ? '3P' : 'Group';

  const copyText = async (value: string, kind: 'code' | 'link') => {
    playClick();
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement('textarea');
      el.value = value;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }

    if (kind === 'code') {
      if (copyCodeTimerRef.current) clearTimeout(copyCodeTimerRef.current);
      setCopiedCode(true);
      copyCodeTimerRef.current = setTimeout(() => setCopiedCode(false), 1800);
    } else {
      if (copyLinkTimerRef.current) clearTimeout(copyLinkTimerRef.current);
      setCopiedLink(true);
      copyLinkTimerRef.current = setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const handleAddBot = () => {
    playClick();
    if (onAddBot) {
      onAddBot();
    } else {
      room?.send('add_bot');
    }
  };

  const handleRematch = () => {
    playClick();
    if (onRematch) {
      onRematch();
    } else {
      room?.send('rematch');
    }
  };

  const handlePickSwitchGame = (targetGameId: string) => {
    playClick();
    room?.send('switch_game', { gameId: targetGameId });
    onSwitchGame?.(targetGameId);
    setSwitchModalOpen(false);
  };

  const sendChatText = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    playClick();
    if (onSendChat) {
      onSendChat(trimmed);
    } else {
      room?.send('chat', { text: trimmed });
    }
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    sendChatText(chatInput);
    setChatInput('');
  };

  const isPhoneMode = deviceMode === 'phone';

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#09090B] text-zinc-100">
      {/* Minimal Calm Top Bar */}
      <header className="glass-bar z-20 shrink-0">
        <div
          className={`flex flex-wrap items-center justify-between gap-2 ${
            isPhoneMode ? 'px-2.5 py-2' : 'px-3 py-2.5 sm:px-5'
          }`}
        >
          {/* Left: Back + Game Title + Room Code */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                playClick();
                onLeaveRoom();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Lobby</span>
            </button>

            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: game.accentColor }}
              />
              <h1 className="max-w-[160px] truncate text-sm font-semibold text-white sm:max-w-[240px]">
                {game.name}
              </h1>
            </div>

            <button
              type="button"
              onClick={() => void copyText(roomCode.toUpperCase(), 'code')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-2.5 py-1 font-mono text-xs font-semibold tracking-wider text-indigo-200 transition hover:border-indigo-400/60 hover:bg-indigo-500/20"
              title="Click to copy room code"
            >
              <span>CLUB: {roomCode.toUpperCase()}</span>
              {copiedCode ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 opacity-75" />
              )}
            </button>
          </div>

          {/* Right: Room Actions */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => void copyText(buildRoomInviteUrl(game.id, roomCode), 'link')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                copiedLink
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-white/10 bg-white/[0.04] text-zinc-200 hover:border-white/20 hover:bg-white/[0.09]'
              }`}
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Copy Invite Link</span>
                  <span className="md:hidden">Invite</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleAddBot}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.09]"
              title="Add an AI Bot to this room"
            >
              <Bot className="h-3.5 w-3.5 text-cyan-400" />
              <span className="hidden lg:inline">Add AI Bot</span>
            </button>

            <button
              type="button"
              onClick={handleRematch}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.09]"
              title="Restart / Rematch"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Rematch</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClick();
                setSwitchModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-indigo-400/40 hover:bg-indigo-500/15 hover:text-indigo-200"
              title="Switch the entire room to another game"
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Switch Game</span>
            </button>

            {onOpenTour && (
              <button
                type="button"
                onClick={() => {
                  playClick();
                  onOpenTour();
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] px-2 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
                aria-label="Open quick tour"
                title="Quick Tour"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">Tour</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMutedState(toggleMute())}
              className="rounded-xl border border-white/10 bg-white/[0.03] p-1.5 text-zinc-400 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-zinc-100"
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                playClick();
                setChatOpen((prev) => !prev);
              }}
              className={`relative inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                chatOpen
                  ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-100'
                  : unreadCount > 0
                    ? 'border-indigo-400/45 bg-indigo-500/10 text-indigo-100 hover:bg-indigo-500/20'
                    : 'border-white/10 bg-white/[0.04] text-zinc-200 hover:border-white/20 hover:bg-white/[0.09]'
              }`}
              aria-expanded={chatOpen}
              aria-label={
                !chatOpen && unreadCount > 0
                  ? `Toggle room chat (${unreadCount} unread)`
                  : 'Toggle room chat'
              }
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Chat</span>
              {!chatOpen && unreadCount > 0 && (
                <span
                  data-testid="unread-chat-badge"
                  className="ml-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-indigo-500 px-1 text-[10px] font-bold leading-none text-white shadow-sm ring-2 ring-[#09090B]"
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Clean Live Players Strip + Room Invite & Connection Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.05] bg-black/25 px-3 py-1.5 sm:px-5">
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
            {/* Room Invite & 2P/3P/Group Connection Pill */}
            <div className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] py-0.5 pl-2.5 pr-1 text-[11px]">
              <span
                className={`h-2 w-2 rounded-full ${
                  friendsReady ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'
                }`}
              />
              <Users className="h-3 w-3 text-zinc-400" />
              <span className="font-medium text-zinc-200">
                {connectedPlayersCount}/{maxRoomPlayers} Friends Ready
              </span>
              <span className="hidden rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline">
                {roomTierLabel}
              </span>
              <button
                type="button"
                onClick={() => void copyText(buildRoomInviteUrl(game.id, roomCode), 'link')}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition ${
                  copiedLink
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-indigo-500/20 text-indigo-200 hover:bg-indigo-500/35'
                }`}
                title="Copy 1-click room invite link"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Link2 className="h-3 w-3" />
                    <span>Copy Invite Link</span>
                  </>
                )}
              </button>
            </div>

            {players.length === 0 ? (
              <span className="text-xs text-zinc-500">Waiting for players to connect…</span>
            ) : (
              players.map((p) => {
                const isMe = currentSessionId !== undefined && p.sessionId === currentSessionId;
                const isTurn = turnSessionId !== undefined && p.sessionId === turnSessionId;
                return (
                  <div
                    key={p.sessionId}
                    className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-0.5 text-xs transition ${
                      isTurn
                        ? 'border-indigo-400/60 bg-indigo-500/15 text-white shadow-sm'
                        : 'border-white/[0.07] bg-white/[0.03] text-zinc-300'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: p.color || '#6366F1' }}
                    />
                    <span className="font-medium">
                      {p.name}
                      {isMe ? ' (You)' : ''}
                    </span>
                    {p.isHost && <Crown className="h-3 w-3 text-amber-400" />}
                    {p.isBot && (
                      <span className="rounded bg-cyan-500/15 px-1.5 py-0.2 font-mono text-[10px] text-cyan-300">
                        BOT
                      </span>
                    )}
                    {typeof p.score === 'number' && (
                      <span className="font-mono text-[11px] font-semibold text-zinc-200">
                        {p.score}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {statusText && (
            <div className="text-xs font-medium text-zinc-400">{statusText}</div>
          )}
        </div>
      </header>

      {/* Main Game Stage + Collapsible Chat Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main
          className={`flex min-h-0 flex-1 items-center justify-center overflow-auto ${
            isPhoneMode ? 'p-2' : 'p-3 sm:p-5'
          }`}
        >
          {children}
        </main>

        {chatOpen && (
          <aside
            className={`flex shrink-0 flex-col border-l border-white/[0.08] bg-[#101014]/95 backdrop-blur-xl ${
              isPhoneMode
                ? 'absolute inset-y-0 right-0 z-30 w-full max-w-xs'
                : 'w-80 max-sm:absolute max-sm:inset-y-0 max-sm:right-0 max-sm:z-30 max-sm:w-full max-sm:max-w-xs'
            }`}
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Room Chat
                </span>
                <span className="rounded-full bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                  {connectedPlayersCount} online
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  setChatOpen(false);
                }}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-white"
                aria-label="Close chat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {chatMessages.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500">
                  No messages yet. Say hi or tap a quick reaction below!
                </p>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={
                      msg.system
                        ? 'rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-center text-[11px] text-zinc-400'
                        : 'rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2'
                    }
                  >
                    {!msg.system && (
                      <div className="mb-0.5 flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: msg.color || '#6366F1' }}
                        />
                        <span className="text-[11px] font-semibold text-zinc-200">
                          {msg.sender}
                        </span>
                      </div>
                    )}
                    <p className="break-words text-xs leading-relaxed text-zinc-300">
                      {msg.text}
                    </p>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick Emoji & Phrase Reaction Bar (1-tap for Phone & PC) */}
            <div className="border-t border-white/[0.07] bg-black/20 px-3 pt-2.5 pb-1.5">
              <div className="no-scrollbar flex flex-wrap items-center gap-1.5">
                {QUICK_REACTIONS.map((reaction) => (
                  <button
                    key={reaction}
                    type="button"
                    onClick={() => sendChatText(reaction)}
                    className={`rounded-full border border-white/10 bg-white/[0.04] font-medium text-zinc-200 transition hover:border-indigo-400/50 hover:bg-indigo-500/20 hover:text-white active:scale-95 ${
                      isPhoneMode ? 'px-2.5 py-1.5 text-xs' : 'px-2.5 py-1 text-[11px]'
                    }`}
                  >
                    {reaction}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleChatSubmit}
              className="flex items-center gap-2 p-3 pt-1.5"
            >
              <input
                type="text"
                value={chatInput}
                maxLength={240}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type a message..."
                className="flex-1 rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!chatInput.trim()}
                className="rounded-xl bg-indigo-500 p-2 text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="Send message"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </aside>
        )}
      </div>

      {/* Switch Game Modal Picker */}
      {switchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="switch-game-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              playClick();
              setSwitchModalOpen(false);
            }
          }}
        >
          <div className="flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#101014] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div>
                <h2 id="switch-game-title" className="text-base font-semibold text-white">
                  Switch Room Game
                </h2>
                <p className="text-xs text-zinc-400">
                  Everyone in <span className="font-mono text-indigo-300">{roomCode.toUpperCase()}</span> will move to the selected game.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  setSwitchModalOpen(false);
                }}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-2 text-zinc-400 hover:bg-white/[0.08] hover:text-white"
                aria-label="Close switch game modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 border-b border-white/[0.06] px-5 py-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={switchQuery}
                  onChange={(e) => setSwitchQuery(e.target.value)}
                  placeholder="Search all 100 games..."
                  className="w-full rounded-xl border border-white/10 bg-[#09090B] py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500/60 focus:outline-none"
                />
              </div>

              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setSwitchCategory('all')}
                  className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                    switchCategory === 'all'
                      ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-100'
                      : 'border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  All 100
                </button>
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSwitchCategory(cat.id)}
                    className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                      switchCategory === cat.id
                        ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-100'
                        : 'border-white/[0.08] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {cat.icon} {cat.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid flex-1 grid-cols-1 gap-2.5 overflow-y-auto p-5 sm:grid-cols-2">
              {switchCandidates.map((candidate) => {
                const isCurrent = candidate.id === game.id;
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    onClick={() => handlePickSwitchGame(candidate.id)}
                    className={`flex items-start justify-between gap-2 rounded-2xl border p-3 text-left transition ${
                      isCurrent
                        ? 'border-indigo-400/50 bg-indigo-500/15'
                        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: candidate.accentColor }}
                        />
                        <span className="truncate text-xs font-semibold text-zinc-100">
                          {candidate.name}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-1 text-[11px] text-zinc-400">
                        {candidate.rulesShort}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-md border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                      {isCurrent ? 'NOW' : candidate.playerBadge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
