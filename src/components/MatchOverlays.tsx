import React from 'react';
import { Award, Film, RotateCcw, Settings, Trophy } from 'lucide-react';
import type { MatchCompletedPayload } from '../shared/protocol.ts';

export const PauseModal: React.FC<{
  isOpen: boolean;
  isMultiplayer: boolean;
  onResume: () => void;
  onRestart: () => void;
  onOpenSettings: () => void;
  onReturnTitle: () => void;
}> = ({
  isOpen,
  isMultiplayer,
  onResume,
  onRestart,
  onOpenSettings,
  onReturnTitle,
}) => {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Match Paused"
      className="fixed inset-0 z-40 bg-black/78 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm bg-[#0b0e16] border border-[#d4a853]/35 overflow-hidden shadow-2xl">
        <div className="h-[2px] bg-gradient-to-r from-cyan-400/70 via-[#d4a853] to-violet-400/70" />
        <div className="p-6 space-y-5 text-center">
          <div>
            <div className="text-[11px] font-mono-num tracking-[0.26em] text-[#d4a853] uppercase">
              {isMultiplayer ? 'BROADCAST MENU' : 'CORNER TIMEOUT'}
            </div>
            <h2 className="font-display text-4xl font-extrabold text-white tracking-wide uppercase mt-1">
              Bout Paused
            </h2>
            {isMultiplayer && (
              <p className="text-xs text-slate-400 mt-1">
                Live multiplayer bouts continue running on the authoritative server.
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={onResume}
              className="w-full py-3 bg-[#d4a853] hover:bg-[#e3ba68] text-[#07090e] font-display font-extrabold text-xl tracking-widest uppercase transition-colors cursor-pointer"
            >
              Resume Bout
            </button>

            {!isMultiplayer && (
              <button
                type="button"
                onClick={onRestart}
                className="w-full py-2.5 bg-[#141926] hover:bg-[#1d2436] border border-white/12 text-slate-100 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 text-cyan-300" />
                <span>Restart Bout</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full py-2.5 bg-[#141926] hover:bg-[#1d2436] border border-white/12 text-slate-200 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4 text-[#d4a853]" />
              <span>Audio & Graphics</span>
            </button>

            <button
              type="button"
              onClick={onReturnTitle}
              className="w-full py-2.5 bg-[#080a10] hover:bg-rose-950/60 border border-white/10 text-slate-400 hover:text-rose-200 font-medium text-sm transition-colors cursor-pointer"
            >
              {isMultiplayer ? 'Leave Match & Return to Title' : 'Return to Title Screen'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const MatchResultModal: React.FC<{
  result: MatchCompletedPayload | null;
  hasReplay: boolean;
  replayingKo: boolean;
  onToggleKoReplay: () => void;
  onReplayVictory?: () => void;
  onRematch: () => void;
  onReturnLobby: () => void;
}> = ({
  result,
  hasReplay,
  replayingKo,
  onToggleKoReplay,
  onReplayVictory,
  onRematch,
  onReturnLobby,
}) => {
  if (!result) return null;

  const winnerName =
    result.winnerSlot === 1
      ? result.stats[0].displayName
      : result.winnerSlot === 2
        ? result.stats[1].displayName
        : 'Draw Decision';

  const durationSec = Math.round(result.durationMs / 1000);
  const mins = Math.floor(durationSec / 60);
  const secs = durationSec % 60;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Official Match Decision"
      className="fixed inset-0 z-40 bg-black/78 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-[#0b0e16] border border-[#d4a853]/35 overflow-hidden shadow-2xl">
        <div className="h-[3px] bg-gradient-to-r from-cyan-400/80 via-[#d4a853] to-violet-400/80" />

        <div className="p-6 space-y-5">
          {/* Official Commission Header */}
          <div className="text-center border-b border-white/10 pb-4 space-y-1">
            <div className="inline-flex items-center gap-2 text-[11px] font-mono-num tracking-[0.28em] text-[#d4a853] uppercase">
              <Trophy className="w-3.5 h-3.5" />
              <span>OFFICIAL COMMISSION DECISION  ·  {result.winReason.toUpperCase()}</span>
            </div>
            <h2 className="font-display text-5xl font-extrabold text-white tracking-wider uppercase">
              {result.winnerSlot ? `${winnerName} Wins` : 'Split Draw'}
            </h2>
            <p className="text-xs font-mono-num text-slate-400">
              {result.roundsCompleted} Round{result.roundsCompleted > 1 ? 's' : ''} · {mins}:
              {secs.toString().padStart(2, '0')} ·{' '}
              {result.persisted ? 'Server Verified & Saved' : 'Practice Exhibition Bout'}
            </p>
          </div>

          {/* Televised Fight Statistics Scorecard */}
          <div className="grid grid-cols-2 gap-3">
            {result.stats.map((s) => {
              const isWinner = result.winnerSlot === s.slot;
              const acc =
                s.hitsThrown > 0 ? Math.round((s.hitsLanded / s.hitsThrown) * 100) : 0;
              return (
                <div
                  key={s.slot}
                  className={`bg-[#080a10] border p-4 space-y-3 ${
                    isWinner
                      ? s.slot === 1
                        ? 'border-cyan-400/60 border-t-2 border-t-cyan-400'
                        : 'border-violet-400/60 border-t-2 border-t-violet-400'
                      : 'border-white/10'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2 border-b border-white/10 pb-2">
                    <span className="font-display text-2xl font-bold text-white uppercase tracking-wide truncate">
                      {s.displayName}
                    </span>
                    <span
                      className={`text-[10px] font-mono-num tracking-widest uppercase shrink-0 ${
                        isWinner ? 'text-[#d4a853] font-bold' : 'text-slate-500'
                      }`}
                    >
                      {isWinner ? 'WINNER' : `CORNER ${s.slot}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs font-mono-num">
                    <div>
                      <div className="text-[10px] tracking-wider text-slate-500 uppercase">Damage</div>
                      <div className="text-lg font-bold text-slate-100 tabular-nums">
                        {s.damageDealt}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] tracking-wider text-slate-500 uppercase">Connect</div>
                      <div className="text-lg font-bold text-slate-100 tabular-nums">
                        {acc}%{' '}
                        <span className="text-xs text-slate-400 font-normal">
                          ({s.hitsLanded}/{s.hitsThrown})
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] tracking-wider text-slate-500 uppercase">
                        Knockdowns
                      </div>
                      <div className="text-lg font-bold text-[#e6c27a] tabular-nums">
                        {s.knockdowns}
                      </div>
                    </div>
                    {typeof s.ratingAfter === 'number' && typeof s.ratingBefore === 'number' && (
                      <div>
                        <div className="text-[10px] tracking-wider text-slate-500 uppercase">
                          Rating
                        </div>
                        <div className="text-lg font-bold text-cyan-300 tabular-nums">
                          {s.ratingAfter} ({s.ratingAfter >= s.ratingBefore ? '+' : ''}
                          {s.ratingAfter - s.ratingBefore})
                        </div>
                      </div>
                    )}
                  </div>

                  {typeof s.xpEarned === 'number' && s.xpEarned > 0 && (
                    <div className="pt-2 border-t border-white/10 text-xs font-mono-num text-emerald-300">
                      +{s.xpEarned} XP · +{s.currencyEarned ?? 0} Arena Credits
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Official Scorecard Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {result.winnerSlot !== null && onReplayVictory && (
                <button
                  type="button"
                  data-testid="replay-victory-cutscene"
                  onClick={onReplayVictory}
                  className="flex items-center gap-2 px-3.5 py-2.5 bg-[#141926] hover:bg-[#1e2638] border border-[#d4a853]/45 text-[#e6c27a] text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Award className="w-4 h-4" />
                  <span>Victory Cutscene</span>
                </button>
              )}
              {hasReplay && (
                <button
                  type="button"
                  onClick={onToggleKoReplay}
                  className="flex items-center gap-2 px-3.5 py-2.5 bg-[#141926] hover:bg-[#1e2638] border border-white/15 text-slate-200 text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Film className="w-4 h-4 text-cyan-300" />
                  <span>{replayingKo ? 'Stop Slow-Mo Replay' : 'Slow-Mo KO Replay'}</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onReturnLobby}
                className="px-4 py-2.5 bg-[#141926] hover:bg-[#1d2436] border border-white/12 text-slate-200 text-sm font-semibold transition-colors cursor-pointer"
              >
                Return to Lobby
              </button>
              <button
                type="button"
                data-start="true"
                onClick={onRematch}
                className="px-7 py-2.5 bg-[#d4a853] hover:bg-[#e3ba68] text-[#07090e] font-display font-extrabold text-xl tracking-widest uppercase transition-colors cursor-pointer"
              >
                Rematch
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
