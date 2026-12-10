import { useEffect, useMemo, useRef, useState } from 'react';
import { CITY_TILES, type CityTile } from '@omniplay/shared';
import {
  ArrowUpCircle,
  Building2,
  CheckCircle2,
  Coins,
  Dices,
  Lock,
  SkipForward,
  Trophy,
} from 'lucide-react';
import * as sfx from '../services/audio';
import {
  extractPlayers,
  extractStringArray,
  safeJsonParse,
  type GameViewProps,
} from './types';

interface OwnedProperty {
  ownerSeat: number;
  level: number;
}

const SEAT_COLORS = [
  '#10B981',
  '#3B82F6',
  '#F59E0B',
  '#EC4899',
  '#8B5CF6',
  '#EF4444',
];

/**
 * Maps 24 tiles around the perimeter of a 7x7 grid:
 * - 0..6: Bottom row right-to-left (row 7, col 7..1)
 * - 7..11: Left col bottom-to-top (row 6..2, col 1)
 * - 12..18: Top row left-to-right (row 1, col 1..7)
 * - 19..23: Right col top-to-bottom (row 2..6, col 7)
 */
function tileGridPosition(index: number): { gridRow: number; gridColumn: number } {
  if (index <= 6) return { gridRow: 7, gridColumn: 7 - index };
  if (index <= 11) return { gridRow: 7 - (index - 6), gridColumn: 1 };
  if (index <= 18) return { gridRow: 1, gridColumn: index - 11 };
  return { gridRow: index - 17, gridColumn: 7 };
}

function MiniDie({ value }: { value: number }) {
  const pips: Record<number, [number, number][]> = {
    1: [[16, 16]],
    2: [[9, 9], [23, 23]],
    3: [[9, 9], [16, 16], [23, 23]],
    4: [[9, 9], [23, 9], [9, 23], [23, 23]],
    5: [[9, 9], [23, 9], [16, 16], [9, 23], [23, 23]],
    6: [[9, 8], [23, 8], [9, 16], [23, 16], [9, 24], [23, 24]],
  };
  const coords = pips[value] ?? [];
  return (
    <svg viewBox="0 0 32 32" className="h-9 w-9 shrink-0">
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="6"
        fill="#F8FAFC"
        stroke="#94A3B8"
        strokeWidth="1.5"
      />
      {coords.length > 0 ? (
        coords.map(([cx, cy], idx) => (
          <circle key={idx} cx={cx} cy={cy} r="2.6" fill="#0F172A" />
        ))
      ) : (
        <text x="16" y="20" textAnchor="middle" fontSize="11" fontWeight="700" fill="#64748B">
          -
        </text>
      )}
    </svg>
  );
}

function kindBadge(tile: CityTile): string {
  switch (tile.kind) {
    case 'start':
      return 'HUB';
    case 'chance':
      return 'CARD';
    case 'tax':
      return 'TAX';
    case 'jail':
      return 'JAIL';
    case 'free_parking':
      return 'PARK';
    default:
      return '';
  }
}

export default function CityTycoonView({ room, state, sessionId }: GameViewProps) {
  const turnSeat = typeof state.turnSeat === 'number' ? state.turnSeat : 0;
  const dice1 = typeof state.dice1 === 'number' ? state.dice1 : 0;
  const dice2 = typeof state.dice2 === 'number' ? state.dice2 : 0;
  const phase = typeof state.phase === 'string' ? state.phase : 'roll';
  const status = typeof state.status === 'string' ? state.status : 'waiting';
  const winner = typeof state.winner === 'string' ? state.winner : '';

  const properties = useMemo(
    () => safeJsonParse<Record<number, OwnedProperty>>(state.propertiesJson, {}),
    [state.propertiesJson],
  );
  const wallets = useMemo(
    () => safeJsonParse<Record<number, number>>(state.walletsJson, {}),
    [state.walletsJson],
  );
  const positions = useMemo(
    () => safeJsonParse<Record<number, number>>(state.positionsJson, {}),
    [state.positionsJson],
  );
  const jailTurns = useMemo(
    () => safeJsonParse<Record<number, number>>(state.jailJson, {}),
    [state.jailJson],
  );
  const eventLog = useMemo(
    () => extractStringArray(state.eventLog),
    [state.eventLog],
  );
  const players = useMemo(() => extractPlayers(state.players), [state.players]);

  const myPlayer = players.find((p) => p.sessionId === sessionId);
  const mySeat = myPlayer?.seat ?? -1;
  const isMyTurn = status === 'playing' && mySeat === turnSeat;
  const myPos = mySeat >= 0 ? (positions[mySeat] ?? 0) : 0;
  const myWallet = mySeat >= 0 ? (wallets[mySeat] ?? 0) : 0;
  const myJail = mySeat >= 0 ? (jailTurns[mySeat] ?? 0) : 0;

  const [inspectedIdx, setInspectedIdx] = useState<number>(0);
  const prevLogLenRef = useRef<number>(eventLog.length);
  const prevWinnerRef = useRef<string>(winner);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  // Focus inspected tile on active player's current position when turn moves
  useEffect(() => {
    const activePos = positions[turnSeat];
    if (typeof activePos === 'number' && CITY_TILES[activePos]) {
      setInspectedIdx(activePos);
    }
  }, [positions, turnSeat]);

  useEffect(() => {
    if (eventLog.length > prevLogLenRef.current) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    prevLogLenRef.current = eventLog.length;
  }, [eventLog]);

  useEffect(() => {
    if (winner && winner !== prevWinnerRef.current) {
      sfx.playWin();
    }
    prevWinnerRef.current = winner;
  }, [winner]);

  const activeTurnPlayer = players.find((p) => p.seat === turnSeat);
  const currentTile = CITY_TILES[myPos] ?? CITY_TILES[0];
  const inspectedTile = CITY_TILES[inspectedIdx] ?? CITY_TILES[0];
  const inspectedOwned = properties[inspectedTile.index];

  const myUpgradableTiles = useMemo(() => {
    if (mySeat < 0) return [];
    return CITY_TILES.filter((t) => {
      const owned = properties[t.index];
      return (
        owned &&
        owned.ownerSeat === mySeat &&
        owned.level < 4 &&
        myWallet >= (t.upgradeCost ?? 60)
      );
    });
  }, [mySeat, properties, myWallet]);

  const canUpgradeInspected =
    isMyTurn &&
    inspectedOwned !== undefined &&
    inspectedOwned.ownerSeat === mySeat &&
    inspectedOwned.level < 4 &&
    myWallet >= (inspectedTile.upgradeCost ?? 60);

  const canBuyCurrent =
    isMyTurn &&
    phase === 'buy_or_pass' &&
    currentTile.kind === 'property' &&
    !properties[currentTile.index] &&
    myWallet >= (currentTile.price ?? 100);

  const handleRoll = () => {
    if (!isMyTurn || phase !== 'roll') return;
    sfx.playDice();
    room.send('roll');
  };

  const handlePayBail = () => {
    if (!isMyTurn || phase !== 'roll' || myJail <= 0 || myWallet < 50) return;
    sfx.playClick();
    room.send('pay_bail');
  };

  const handleBuy = () => {
    if (!canBuyCurrent) return;
    sfx.playCapture();
    room.send('buy_property');
  };

  const handlePass = () => {
    if (!isMyTurn || phase !== 'buy_or_pass') return;
    sfx.playClick();
    room.send('pass_property');
  };

  const handleUpgrade = (tileIndex: number) => {
    if (!isMyTurn) return;
    sfx.playMove();
    room.send('upgrade_property', { tileIndex });
  };

  const handleEndTurn = () => {
    if (!isMyTurn || (phase !== 'end_turn' && phase !== 'buy_or_pass')) return;
    sfx.playClick();
    room.send('end_turn');
  };

  return (
    <div className="flex h-full w-full flex-col gap-4 xl:flex-row xl:items-start xl:justify-center">
      {/* 7x7 Perimeter Tabletop Board */}
      <div className="w-full max-w-[740px] flex-1">
        <div
          className="grid aspect-square w-full gap-1 rounded-2xl border border-white/[0.1] bg-[#0B0D12] p-1.5 shadow-2xl"
          style={{
            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
            gridTemplateRows: 'repeat(7, minmax(0, 1fr))',
          }}
        >
          {CITY_TILES.map((tile) => {
            const { gridRow, gridColumn } = tileGridPosition(tile.index);
            const owned = properties[tile.index];
            const ownerPlayer = owned
              ? players.find((p) => p.seat === owned.ownerSeat)
              : undefined;
            const ownerColor = owned
              ? ownerPlayer?.color ?? SEAT_COLORS[owned.ownerSeat % SEAT_COLORS.length]
              : undefined;
            const occupants = players.filter((p) => (positions[p.seat] ?? 0) === tile.index);
            const isInspected = inspectedIdx === tile.index;

            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => {
                  setInspectedIdx(tile.index);
                  sfx.playClick();
                }}
                style={{ gridRow, gridColumn }}
                className={`relative flex flex-col justify-between overflow-hidden rounded-lg border text-left transition-all ${
                  isInspected
                    ? 'border-sky-400 bg-[#1B1F2B] ring-1 ring-sky-400/50'
                    : 'border-white/[0.08] bg-[#131620] hover:border-white/20'
                }`}
              >
                {/* District Header or Kind Strip */}
                {tile.kind === 'property' ? (
                  <div
                    className="flex h-3.5 w-full items-center justify-between px-1"
                    style={{ backgroundColor: tile.colorHex ?? '#38BDF8' }}
                  >
                    <span className="text-[8px] font-extrabold tracking-tight text-zinc-950">
                      {owned && owned.level > 0 ? '★'.repeat(owned.level) : ''}
                    </span>
                    {ownerColor && (
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-white shadow"
                        style={{ backgroundColor: ownerColor }}
                        title={ownerPlayer?.nickname ?? `Seat ${(owned?.ownerSeat ?? 0) + 1}`}
                      />
                    )}
                  </div>
                ) : (
                  <div className="flex h-3.5 w-full items-center justify-center bg-white/[0.07] px-1">
                    <span className="text-[8px] font-bold tracking-wider text-zinc-300">
                      {kindBadge(tile)}
                    </span>
                  </div>
                )}

                {/* Tile Name */}
                <div className="px-1 py-0.5">
                  <p className="line-clamp-2 text-[9px] font-semibold leading-tight text-zinc-100 sm:text-[10px]">
                    {tile.name.replace(' (Start)', '')}
                  </p>
                </div>

                {/* Price / Tax + Player Tokens */}
                <div className="flex items-end justify-between px-1 pb-1">
                  <span className="font-mono text-[9px] font-medium text-zinc-400">
                    {tile.price
                      ? `$${tile.price}`
                      : tile.taxAmount
                        ? `-$${tile.taxAmount}`
                        : tile.kind === 'start'
                          ? '+$200'
                          : ''}
                  </span>
                  {occupants.length > 0 && (
                    <div className="flex flex-wrap justify-end gap-0.5">
                      {occupants.map((occ) => (
                        <span
                          key={occ.sessionId}
                          className="flex h-4 w-4 items-center justify-center rounded-full border border-white text-[8px] font-extrabold text-white shadow"
                          style={{
                            backgroundColor:
                              occ.color || SEAT_COLORS[occ.seat % SEAT_COLORS.length],
                          }}
                          title={occ.nickname}
                        >
                          {occ.seat + 1}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </button>
            );
          })}

          {/* Center Tabletop Hub (5x5 inner space) */}
          <div
            style={{ gridRow: '2 / 7', gridColumn: '2 / 7' }}
            className="flex flex-col justify-between gap-2 overflow-hidden rounded-xl border border-white/[0.07] bg-gradient-to-br from-[#121622] to-[#0D1017] p-3"
          >
            {/* Header & Dice */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-2">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-widest text-emerald-400">
                  Sub City Tycoon
                </h2>
                <p className="text-xs text-zinc-300">
                  {status === 'gameover' ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                      <Trophy className="h-3.5 w-3.5" /> {winner} Wins!
                    </span>
                  ) : status === 'waiting' ? (
                    'Waiting for players…'
                  ) : (
                    <>
                      Turn:{' '}
                      <span className="font-semibold text-white">
                        {activeTurnPlayer?.nickname ?? `Seat ${turnSeat + 1}`}
                      </span>
                    </>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <MiniDie value={dice1} />
                <MiniDie value={dice2} />
              </div>
            </div>

            {/* Inspected Tile Card */}
            <div className="rounded-lg border border-white/[0.07] bg-white/[0.03] p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {inspectedTile.colorHex && (
                    <span
                      className="h-3 w-3 shrink-0 rounded-sm"
                      style={{ backgroundColor: inspectedTile.colorHex }}
                    />
                  )}
                  <span className="truncate font-semibold text-zinc-100">
                    {inspectedTile.name}
                  </span>
                </div>
                {inspectedOwned ? (
                  <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                    Lv.{inspectedOwned.level} •{' '}
                    {players.find((p) => p.seat === inspectedOwned.ownerSeat)?.nickname ??
                      `Seat ${inspectedOwned.ownerSeat + 1}`}
                  </span>
                ) : inspectedTile.price ? (
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-emerald-400">
                    ${inspectedTile.price}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 line-clamp-2 text-[11px] text-zinc-400">
                {inspectedTile.description}
              </p>
              {inspectedTile.kind === 'property' && (
                <div className="mt-1.5 flex items-center gap-3 font-mono text-[10px] text-zinc-400">
                  <span>Base Rent: ${inspectedTile.baseRent ?? 20}</span>
                  <span>Upgrade: ${inspectedTile.upgradeCost ?? 60}</span>
                </div>
              )}
            </div>

            {/* Turn Action Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              {isMyTurn && phase === 'roll' && (
                <>
                  <button
                    type="button"
                    onClick={handleRoll}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                  >
                    <Dices className="h-3.5 w-3.5" />
                    Roll Dice
                  </button>
                  {myJail > 0 && myWallet >= 50 && (
                    <button
                      type="button"
                      onClick={handlePayBail}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Pay Bail ($50)
                    </button>
                  )}
                </>
              )}

              {isMyTurn && phase === 'buy_or_pass' && (
                <>
                  <button
                    type="button"
                    onClick={handleBuy}
                    disabled={!canBuyCurrent}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-zinc-950 hover:bg-sky-400 disabled:opacity-40"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    Buy (${currentTile.price ?? 100})
                  </button>
                  <button
                    type="button"
                    onClick={handlePass}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    Pass
                  </button>
                </>
              )}

              {isMyTurn && (phase === 'end_turn' || phase === 'buy_or_pass') && (
                <>
                  {canUpgradeInspected ? (
                    <button
                      type="button"
                      onClick={() => handleUpgrade(inspectedTile.index)}
                      className="inline-flex items-center gap-1 rounded-lg border border-violet-400/40 bg-violet-500/20 px-2.5 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/30"
                    >
                      <ArrowUpCircle className="h-3.5 w-3.5" />
                      Upgrade (${inspectedTile.upgradeCost ?? 60})
                    </button>
                  ) : myUpgradableTiles.length > 0 && phase === 'end_turn' ? (
                    <button
                      type="button"
                      onClick={() => handleUpgrade(myUpgradableTiles[0].index)}
                      className="inline-flex items-center gap-1 rounded-lg border border-violet-400/40 bg-violet-500/20 px-2.5 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/30"
                    >
                      <ArrowUpCircle className="h-3.5 w-3.5" />
                      Upgrade {myUpgradableTiles[0].name.split(' ')[0]}
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={handleEndTurn}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white text-xs font-bold text-zinc-950 px-3 py-2 hover:bg-zinc-200"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    End Turn
                  </button>
                </>
              )}

              {!isMyTurn && status === 'playing' && (
                <p className="w-full py-1 text-center text-xs text-zinc-400">
                  Waiting for {activeTurnPlayer?.nickname ?? `Seat ${turnSeat + 1}`}…
                </p>
              )}
            </div>

            {/* Compact Event Log */}
            <div className="flex-1 overflow-y-auto rounded-lg border border-white/[0.06] bg-black/30 px-2.5 py-1.5 text-[11px] text-zinc-300">
              {eventLog.length === 0 ? (
                <p className="text-zinc-500">City ledger ready…</p>
              ) : (
                <div className="space-y-1">
                  {eventLog.slice(-14).map((entry, idx) => (
                    <p key={idx} className="leading-snug text-zinc-300">
                      • {entry}
                    </p>
                  ))}
                  <div ref={logEndRef} />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Right Sidebar: Player Wallets & Owned Districts */}
      <div className="flex w-full flex-col gap-3 xl:w-72">
        <div className="rounded-xl border border-white/[0.08] bg-[#111115] p-3">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Tycoon Wallets
            </h3>
            <Coins className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <div className="space-y-2">
            {players.map((p) => {
              const cash = wallets[p.seat] ?? 0;
              const inJail = (jailTurns[p.seat] ?? 0) > 0;
              const ownedCount = Object.values(properties).filter(
                (prop) => prop.ownerSeat === p.seat,
              ).length;
              const active = status === 'playing' && turnSeat === p.seat;
              const color = p.color || SEAT_COLORS[p.seat % SEAT_COLORS.length];

              return (
                <div
                  key={p.sessionId}
                  className={`rounded-xl border p-2.5 transition-colors ${
                    active
                      ? 'border-emerald-400/40 bg-emerald-500/10'
                      : 'border-white/[0.06] bg-white/[0.02]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                        style={{ backgroundColor: color }}
                      >
                        {p.seat + 1}
                      </span>
                      <span className="truncate text-xs font-semibold text-zinc-100">
                        {p.nickname}
                        {p.sessionId === sessionId ? ' (You)' : ''}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-bold text-emerald-400">
                      ${cash.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                    <span>{ownedCount} properties</span>
                    {inJail && (
                      <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                        <Lock className="h-2.5 w-2.5" /> Detention ({jailTurns[p.seat]})
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
