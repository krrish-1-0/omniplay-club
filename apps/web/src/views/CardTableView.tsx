import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Coins,
  Hand,
  Layers,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import * as sfx from '../services/audio';
import { extractPlayers, safeJsonParse, type GameViewProps } from './types';

interface PlayingCard {
  id: string;
  suit: 'S' | 'H' | 'D' | 'C' | 'W';
  rank: string;
  value: number;
  color: 'red' | 'blue' | 'green' | 'yellow' | 'black';
}

interface TrickEntry {
  seat: number;
  card: PlayingCard;
}

interface MemoryCard {
  id: number;
  revealed: boolean;
  matched: boolean;
  symbol: string;
}

const SUIT_SYMBOL: Record<string, string> = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣',
  W: '★',
};

const UNO_BG: Record<string, string> = {
  red: 'bg-gradient-to-br from-rose-500 to-red-700 border-rose-300/70 text-white',
  blue: 'bg-gradient-to-br from-sky-500 to-blue-700 border-sky-300/70 text-white',
  green: 'bg-gradient-to-br from-emerald-500 to-green-700 border-emerald-300/70 text-white',
  yellow: 'bg-gradient-to-br from-amber-400 to-yellow-600 border-amber-200/80 text-zinc-950',
  black: 'bg-gradient-to-br from-zinc-800 to-zinc-950 border-white/40 text-white',
};

function calcBlackjackTotal(hand: PlayingCard[]): number {
  let total = 0;
  let aces = 0;
  for (const c of hand) {
    if (c.rank === 'A') {
      aces += 1;
      total += 11;
    } else if (['K', 'Q', 'J'].includes(c.rank)) {
      total += 10;
    } else {
      total += Number(c.rank) || 10;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

function CardTile({
  card,
  unoStyle,
  selected,
  playable,
  compact,
  onClick,
}: {
  card: PlayingCard;
  unoStyle: boolean;
  selected?: boolean;
  playable?: boolean;
  compact?: boolean;
  onClick?: () => void;
}) {
  const sizeClass = compact ? 'h-24 w-16' : 'h-28 w-20 sm:h-32 sm:w-[88px]';
  const isRedSuit = card.suit === 'H' || card.suit === 'D';
  const suitChar = SUIT_SYMBOL[card.suit] ?? '★';

  if (unoStyle) {
    const colorClass =
      card.rank === '8' || card.suit === 'W'
        ? UNO_BG.black
        : (UNO_BG[card.color] ?? UNO_BG.blue);
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={!onClick}
        className={`relative flex ${sizeClass} shrink-0 flex-col justify-between rounded-xl border-2 p-2 shadow-lg transition-all ${colorClass} ${
          selected ? '-translate-y-3 ring-2 ring-amber-300' : ''
        } ${
          onClick && playable
            ? 'cursor-pointer hover:-translate-y-2 hover:shadow-xl'
            : onClick
              ? 'cursor-pointer opacity-85 hover:-translate-y-1'
              : 'cursor-default'
        }`}
      >
        <span className="text-left text-xs font-black leading-none">
          {card.rank === 'DRAW2' ? '+2' : card.rank}
        </span>
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-lg font-black">
          {card.rank === 'DRAW2'
            ? '+2'
            : card.rank === 'SKIP'
              ? '⊘'
              : card.rank === 'REV'
                ? '⇄'
                : card.rank === '8'
                  ? '★8'
                  : card.rank}
        </span>
        <span className="text-right text-xs font-black leading-none">
          {card.rank === 'DRAW2' ? '+2' : card.rank}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`relative flex ${sizeClass} shrink-0 flex-col justify-between rounded-xl border border-zinc-300 bg-[#FCFBF7] p-2 shadow-lg transition-all ${
        isRedSuit ? 'text-rose-600' : 'text-slate-900'
      } ${selected ? '-translate-y-3 ring-2 ring-amber-400' : ''} ${
        onClick && playable !== false
          ? 'cursor-pointer hover:-translate-y-2 hover:shadow-xl'
          : onClick
            ? 'cursor-pointer opacity-75'
            : 'cursor-default'
      }`}
    >
      <div className="flex flex-col items-start leading-none">
        <span className="text-sm font-black">{card.rank}</span>
        <span className="text-xs">{suitChar}</span>
      </div>
      <span className="mx-auto text-3xl leading-none">{suitChar}</span>
      <div className="flex flex-col items-end leading-none">
        <span className="text-xs">{suitChar}</span>
        <span className="text-sm font-black">{card.rank}</span>
      </div>
    </button>
  );
}

export default function CardTableView({ room, state, sessionId, game }: GameViewProps) {
  const variant = typeof state.variant === 'string' ? state.variant : game.variant;
  const turnSeat = typeof state.turnSeat === 'number' ? state.turnSeat : 0;
  const deckCount = typeof state.deckCount === 'number' ? state.deckCount : 0;
  const pot = typeof state.pot === 'number' ? state.pot : 0;
  const roundNumber = typeof state.roundNumber === 'number' ? state.roundNumber : 1;
  const status = typeof state.status === 'string' ? state.status : 'waiting';
  const winner = typeof state.winner === 'string' ? state.winner : '';
  const activeColor = typeof state.activeColor === 'string' ? state.activeColor : '';

  const topCard = useMemo(
    () => safeJsonParse<Partial<PlayingCard>>(state.topCardJson, {}),
    [state.topCardJson],
  );
  const handCounts = useMemo(
    () => safeJsonParse<Record<number, number>>(state.handCountsJson, {}),
    [state.handCountsJson],
  );
  const rawTableCards = useMemo(
    () => safeJsonParse<unknown[]>(state.tableCardsJson, []),
    [state.tableCardsJson],
  );
  const players = useMemo(() => extractPlayers(state.players), [state.players]);

  const [privateHand, setPrivateHand] = useState<PlayingCard[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pendingWildCardId, setPendingWildCardId] = useState<string | null>(null);
  const [goFishTarget, setGoFishTarget] = useState<number>(-1);
  const prevWinnerRef = useRef<string>(winner);

  // Subscribe to private_hand messages from CardTableRoom
  useEffect(() => {
    const unsubscribe = room.onMessage(
      'private_hand',
      (payload: { seat?: number; variant?: string; hand?: PlayingCard[] }) => {
        if (Array.isArray(payload?.hand)) {
          setPrivateHand(payload.hand);
        }
      },
    );
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [room]);

  useEffect(() => {
    setSelectedIds([]);
    setPendingWildCardId(null);
  }, [turnSeat, roundNumber, status]);

  useEffect(() => {
    if (winner && winner !== prevWinnerRef.current) {
      sfx.playWin();
    }
    prevWinnerRef.current = winner;
  }, [winner]);

  const myPlayer = players.find((p) => p.sessionId === sessionId);
  const mySeat = myPlayer?.seat ?? -1;
  const isMyTurn = status === 'playing' && mySeat === turnSeat;

  const isUno = variant === 'crazy_eights';
  const isBlackjack = variant === 'blackjack_21';
  const isHoldem = variant === 'texas_holdem';
  const isGoFish = variant === 'go_fish';
  const isBluff = variant === 'bluff_bs';
  const isGin = variant === 'gin_rummy';
  const isTrick = variant === 'spades' || variant === 'hearts' || variant === 'euchre';
  const isWar = variant === 'war';
  const isMemory = variant === 'memory_pairs';

  const opponents = players.filter((p) => p.seat !== mySeat);
  const effectiveGoFishTarget =
    opponents.some((o) => o.seat === goFishTarget)
      ? goFishTarget
      : (opponents[0]?.seat ?? -1);

  const uniqueHandRanks = useMemo(
    () => Array.from(new Set(privateHand.map((c) => c.rank))),
    [privateHand],
  );

  const activeTurnPlayer = players.find((p) => p.seat === turnSeat);

  const handleCardClick = (card: PlayingCard) => {
    if (!isMyTurn) return;

    if (isBluff) {
      sfx.playClick();
      setSelectedIds((prev) =>
        prev.includes(card.id)
          ? prev.filter((id) => id !== card.id)
          : [...prev, card.id],
      );
      return;
    }

    if (isGoFish || isBlackjack || isHoldem || isWar) {
      return;
    }

    if (isUno) {
      const isWild = card.rank === '8' || card.suit === 'W';
      if (isWild) {
        sfx.playClick();
        setPendingWildCardId(card.id);
        return;
      }
      const matches =
        !topCard.id ||
        card.color === activeColor ||
        card.rank === topCard.rank;
      if (!matches) return;
      sfx.playCard();
      room.send('play_card', { cardId: card.id });
      return;
    }

    sfx.playCard();
    room.send('play_card', { cardId: card.id });
  };

  const handleWildColor = (chosenColor: 'red' | 'blue' | 'green' | 'yellow') => {
    if (!pendingWildCardId) return;
    sfx.playCard();
    room.send('play_card', { cardId: pendingWildCardId, chosenColor });
    setPendingWildCardId(null);
  };

  const handlePlayBluffSelected = () => {
    if (!isMyTurn || selectedIds.length === 0) return;
    sfx.playCard();
    room.send('play_card', { cardIds: selectedIds });
    setSelectedIds([]);
  };

  const memoryCards = isMemory ? (rawTableCards as MemoryCard[]) : [];
  const trickEntries = isTrick ? (rawTableCards as TrickEntry[]) : [];
  const tableCards = !isMemory && !isTrick ? (rawTableCards as PlayingCard[]) : [];

  const myBlackjackTotal = isBlackjack ? calcBlackjackTotal(privateHand) : 0;

  return (
    <div className="flex h-full w-full flex-col items-center gap-3">
      {/* Felt Casino Tabletop */}
      <div className="relative flex w-full max-w-[820px] flex-1 flex-col justify-between gap-4 rounded-3xl border-4 border-[#1D4E3B] bg-gradient-to-b from-[#0E3A2A] via-[#0A2C20] to-[#072017] p-4 shadow-2xl sm:p-5">
        {/* Top Table HUD */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/30 px-3.5 py-2 backdrop-blur-sm">
          <div className="flex items-center gap-2 text-sm">
            {status === 'gameover' ? (
              <>
                <Trophy className="h-4 w-4 text-amber-400" />
                <span className="font-bold text-amber-300">{winner} Wins!</span>
              </>
            ) : status === 'waiting' ? (
              <>
                <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
                <span className="text-emerald-100/80">Waiting for players…</span>
              </>
            ) : (
              <>
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                <span className="font-semibold text-white">
                  {activeTurnPlayer?.nickname ?? `Seat ${turnSeat + 1}`}&apos;s Turn
                </span>
                {isMyTurn && (
                  <span className="rounded-md bg-amber-400/20 px-2 py-0.5 text-xs font-bold text-amber-300">
                    Your Action
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs font-semibold text-emerald-100">
            <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1">
              <Layers className="h-3.5 w-3.5 text-emerald-300" />
              Deck: {deckCount}
            </span>
            {(isHoldem || isBlackjack || pot > 0) && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1 text-amber-300">
                <Coins className="h-3.5 w-3.5" />
                Pot: ${pot}
              </span>
            )}
            <span className="rounded-lg bg-white/10 px-2 py-1 text-emerald-200/80">
              Rd {roundNumber}
            </span>
          </div>
        </div>

        {/* Opponents Row */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {opponents.map((opp) => {
            const count = handCounts[opp.seat] ?? 0;
            const active = status === 'playing' && turnSeat === opp.seat;
            return (
              <div
                key={opp.sessionId}
                className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                  active
                    ? 'border-amber-400/60 bg-amber-400/15 text-white'
                    : 'border-white/10 bg-black/25 text-emerald-100/80'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: opp.color }}
                />
                <span className="font-semibold">{opp.nickname}</span>
                <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px]">
                  {count} cards
                </span>
                {opp.score > 0 && (
                  <span className="font-mono text-[11px] text-amber-300">
                    {opp.score}pt
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Center Felt Area: Memory Grid / Discard / Community / Trick */}
        <div className="flex min-h-[160px] flex-col items-center justify-center gap-3 py-2">
          {isMemory ? (
            <div className="grid w-full max-w-[540px] grid-cols-6 gap-2">
              {memoryCards.map((mc) => (
                <button
                  key={mc.id}
                  type="button"
                  onClick={() => {
                    if (!isMyTurn || mc.matched || mc.revealed) return;
                    sfx.playCard();
                    room.send('flip_pair', { index: mc.id });
                  }}
                  disabled={!isMyTurn || mc.matched || mc.revealed}
                  className={`flex aspect-[3/4] items-center justify-center rounded-xl border-2 text-2xl font-bold shadow transition-all ${
                    mc.matched
                      ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
                      : mc.revealed
                        ? 'border-amber-300 bg-[#FCFBF7] text-slate-900'
                        : 'border-emerald-300/30 bg-[#124936] text-emerald-200/40 hover:border-amber-300/60'
                  }`}
                >
                  {mc.revealed || mc.matched ? mc.symbol : '❖'}
                </button>
              ))}
            </div>
          ) : isTrick ? (
            <div className="flex flex-col items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-200/70">
                Current Trick
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {trickEntries.length === 0 ? (
                  <div className="flex h-24 w-44 items-center justify-center rounded-xl border border-dashed border-white/20 text-xs text-emerald-200/60">
                    Lead any card
                  </div>
                ) : (
                  trickEntries.map((entry, idx) => (
                    <div key={idx} className="flex flex-col items-center gap-1">
                      <CardTile card={entry.card} unoStyle={false} compact />
                      <span className="text-[11px] font-medium text-emerald-100">
                        {players.find((p) => p.seat === entry.seat)?.nickname ??
                          `Seat ${entry.seat + 1}`}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-4">
              {/* Draw Pile Visual */}
              {!isHoldem && !isBlackjack && (
                <button
                  type="button"
                  onClick={() => {
                    if (!isMyTurn) return;
                    sfx.playCard();
                    room.send('draw_card');
                  }}
                  disabled={!isMyTurn || isWar || isBluff || isGoFish}
                  className="flex h-28 w-20 flex-col items-center justify-center rounded-xl border-2 border-emerald-300/40 bg-gradient-to-br from-emerald-800 to-teal-950 text-emerald-100 shadow-lg hover:border-amber-300 disabled:cursor-default disabled:hover:border-emerald-300/40"
                >
                  <span className="text-lg font-black">DECK</span>
                  <span className="font-mono text-xs text-emerald-300">{deckCount}</span>
                </button>
              )}

              {/* Top Discard Card (Crazy Eights / Gin Rummy) */}
              {topCard.id && (
                <div className="flex flex-col items-center gap-1.5">
                  <CardTile card={topCard as PlayingCard} unoStyle={isUno} />
                  {isUno && activeColor && (
                    <span className="rounded-full bg-black/40 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
                      Color: {activeColor}
                    </span>
                  )}
                </div>
              )}

              {/* Community / Dealer / War / Bluff Pile */}
              {tableCards.length > 0 && (
                <div className="flex flex-col items-center gap-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200/75">
                    {isBlackjack
                      ? 'Dealer Hand'
                      : isHoldem
                        ? 'Community Cards'
                        : isBluff
                          ? `Center Pile (${tableCards.length} cards)`
                          : 'Table'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {isBluff ? (
                      <div className="flex h-24 w-20 items-center justify-center rounded-xl border-2 border-amber-300/50 bg-[#1A2B24] font-mono text-lg font-black text-amber-300 shadow-lg">
                        {tableCards.length}
                      </div>
                    ) : (
                      tableCards.map((c, idx) => (
                        <CardTile key={`${c.id}-${idx}`} card={c} unoStyle={false} compact />
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Wild Color Picker for Crazy Eights / UNO */}
        {pendingWildCardId && (
          <div className="mx-auto flex items-center gap-2 rounded-2xl border border-white/20 bg-black/60 px-4 py-2.5 backdrop-blur-md">
            <span className="text-xs font-semibold text-white">Choose Wild Color:</span>
            {(['red', 'blue', 'green', 'yellow'] as const).map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => handleWildColor(col)}
                className={`h-8 w-8 rounded-full border-2 border-white shadow transition-transform hover:scale-110 ${
                  col === 'red'
                    ? 'bg-rose-500'
                    : col === 'blue'
                      ? 'bg-sky-500'
                      : col === 'green'
                        ? 'bg-emerald-500'
                        : 'bg-amber-400'
                }`}
                title={col}
              />
            ))}
          </div>
        )}

        {/* Context-Aware Action Bar */}
        <div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/10 bg-black/30 p-2.5">
          {isUno && (
            <button
              type="button"
              onClick={() => {
                sfx.playCard();
                room.send('draw_card');
              }}
              disabled={!isMyTurn}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
            >
              Draw Card
            </button>
          )}

          {isBlackjack && (
            <>
              <span className="rounded-lg bg-white/10 px-3 py-1.5 font-mono text-xs font-bold text-white">
                Hand Total: {myBlackjackTotal}
              </span>
              <button
                type="button"
                onClick={() => {
                  sfx.playCard();
                  room.send('hit');
                }}
                disabled={!isMyTurn}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                Hit
              </button>
              <button
                type="button"
                onClick={() => {
                  sfx.playClick();
                  room.send('stand');
                }}
                disabled={!isMyTurn}
                className="inline-flex items-center gap-1 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
              >
                <Hand className="h-3.5 w-3.5" />
                Stand
              </button>
            </>
          )}

          {isHoldem && (
            <>
              <button
                type="button"
                onClick={() => {
                  sfx.playClick();
                  room.send('check');
                }}
                disabled={!isMyTurn}
                className="inline-flex items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20 disabled:opacity-40"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Check
              </button>
              {[20, 50, 100].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    sfx.playMove();
                    room.send('bet', { amount: amt });
                  }}
                  disabled={!isMyTurn}
                  className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
                >
                  Bet ${amt}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  sfx.playNotify();
                  room.send('fold');
                }}
                disabled={!isMyTurn}
                className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-40"
              >
                Fold
              </button>
            </>
          )}

          {isGoFish && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {opponents.length > 1 && (
                <div className="flex items-center gap-1">
                  {opponents.map((opp) => (
                    <button
                      key={opp.seat}
                      type="button"
                      onClick={() => {
                        setGoFishTarget(opp.seat);
                        sfx.playClick();
                      }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                        effectiveGoFishTarget === opp.seat
                          ? 'bg-sky-500 text-zinc-950'
                          : 'bg-white/10 text-emerald-100'
                      }`}
                    >
                      {opp.nickname}
                    </button>
                  ))}
                </div>
              )}
              {uniqueHandRanks.length > 0 ? (
                uniqueHandRanks.map((rank) => (
                  <button
                    key={rank}
                    type="button"
                    onClick={() => {
                      if (!isMyTurn) return;
                      sfx.playClick();
                      room.send('ask_rank', {
                        targetSeat: effectiveGoFishTarget,
                        rank,
                      });
                    }}
                    disabled={!isMyTurn}
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                  >
                    Ask {rank}
                  </button>
                ))
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    sfx.playCard();
                    room.send('draw_card');
                  }}
                  disabled={!isMyTurn}
                  className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-zinc-950 disabled:opacity-40"
                >
                  Draw Card
                </button>
              )}
            </div>
          )}

          {isBluff && (
            <>
              <button
                type="button"
                onClick={handlePlayBluffSelected}
                disabled={!isMyTurn || selectedIds.length === 0}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                Play Selected ({selectedIds.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  sfx.playCapture();
                  room.send('call_bs');
                }}
                disabled={status !== 'playing' || tableCards.length === 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-40"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Call BS!
              </button>
            </>
          )}

          {isGin && (
            <>
              <button
                type="button"
                onClick={() => {
                  sfx.playCard();
                  room.send('draw_card');
                }}
                disabled={!isMyTurn}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                Draw Card
              </button>
              <button
                type="button"
                onClick={() => {
                  sfx.playWin();
                  room.send('knock');
                }}
                disabled={!isMyTurn}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Knock
              </button>
            </>
          )}

          {isWar && (
            <button
              type="button"
              onClick={() => {
                sfx.playCard();
                room.send('play_card', {});
              }}
              disabled={!isMyTurn}
              className="rounded-xl bg-amber-400 px-5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-40"
            >
              Flip Top Card
            </button>
          )}

          {isTrick && (
            <span className="text-xs text-emerald-100/80">
              {isMyTurn ? 'Click a legal card in your hand to play to the trick.' : 'Waiting for current player…'}
            </span>
          )}

          {isMemory && (
            <span className="text-xs text-emerald-100/80">
              {isMyTurn ? 'Flip two matching symbols to score a pair.' : 'Waiting for opponent…'}
            </span>
          )}
        </div>

        {/* Private Player Hand */}
        {!isMemory && (
          <div className="flex flex-col items-center gap-2">
            <div className="flex w-full items-center justify-between px-1 text-xs text-emerald-200/80">
              <span className="font-semibold">
                Your Hand ({privateHand.length})
              </span>
              {isUno && isMyTurn && (
                <span className="text-[11px] text-amber-300">
                  Match color, rank, or play an 8 Wild
                </span>
              )}
              {isGin && isMyTurn && (
                <span className="text-[11px] text-amber-300">
                  Draw a card, then click a card below to discard
                </span>
              )}
            </div>
            <div className="flex w-full items-end justify-start gap-1.5 overflow-x-auto pb-1 pt-3 sm:justify-center">
              {privateHand.length === 0 ? (
                <p className="py-4 text-xs text-emerald-200/50">No cards in hand.</p>
              ) : (
                privateHand.map((card) => {
                  const isUnoPlayable =
                    !isUno ||
                    !topCard.id ||
                    card.rank === '8' ||
                    card.suit === 'W' ||
                    card.color === activeColor ||
                    card.rank === topCard.rank;
                  return (
                    <CardTile
                      key={card.id}
                      card={card}
                      unoStyle={isUno}
                      selected={selectedIds.includes(card.id)}
                      playable={isMyTurn && isUnoPlayable}
                      onClick={
                        isMyTurn && !isBlackjack && !isHoldem && !isWar && !isGoFish
                          ? () => handleCardClick(card)
                          : undefined
                      }
                    />
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
