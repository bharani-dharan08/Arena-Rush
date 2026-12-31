import React, { useEffect, useRef, useState } from 'react';
import type {
  ConfirmedHitEvent,
  DodgeDirection,
  MatchStateSnapshot,
  PunchType,
} from '../shared/protocol.ts';
import type { CameraMode } from '../game/BoxingArenaScene.ts';
import type { ChallengeHudSnapshot, PracticeTelemetry } from '../shared/gameModes.ts';

interface MatchHudProps {
  state: MatchStateSnapshot;
  isMultiplayer: boolean;
  localSlot: 1 | 2 | 'host' | 'spectator';
  latencyMs: number;
  reconnectingSlot: 1 | 2 | null;
  reconnectingGrace: number;
  muted: boolean;
  cameraMode: CameraMode;
  lastHit: ConfirmedHitEvent | null;
  lastGuardBreakTick?: number;
  showTouchControls: boolean;
  controlsSummary: string;
  opponentTag?: string | null;
  careerBanner?: string | null;
  practiceTelemetry?: PracticeTelemetry | null;
  challengeHud?: ChallengeHudSnapshot | null;
  onResetPractice?: () => void;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onPause: () => void;
  onTouchMove?: (x: number, z: number) => void;
  onTouchPunch?: (punch: PunchType) => void;
  onTouchGuard?: (active: boolean) => void;
  onTouchDodge?: (dir: DodgeDirection) => void;
}

export const MatchHud: React.FC<MatchHudProps> = ({
  state,
  isMultiplayer,
  localSlot,
  latencyMs,
  reconnectingSlot,
  reconnectingGrace,
  muted,
  cameraMode,
  lastHit,
  lastGuardBreakTick = 0,
  showTouchControls,
  controlsSummary,
  opponentTag,
  careerBanner,
  practiceTelemetry,
  challengeHud,
  onResetPractice,
  onToggleMute,
  onCycleCamera,
  onPause,
  onTouchMove,
  onTouchPunch,
  onTouchGuard,
  onTouchDodge,
}) => {
  const [f1, f2] = state.fighters;
  const [ghostHp1, setGhostHp1] = useState(f1.hp);
  const [ghostHp2, setGhostHp2] = useState(f2.hp);
  const [bannerText, setBannerText] = useState<string | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  // Smooth delayed trailing damage bar
  useEffect(() => {
    const t = window.setTimeout(() => {
      setGhostHp1(f1.hp);
      setGhostHp2(f2.hp);
    }, 340);
    return () => window.clearTimeout(t);
  }, [f1.hp, f2.hp]);

  // Brief broadcast lower-third style combat callout for Counter / Body Shot / Combo
  useEffect(() => {
    if (!lastHit) return;
    if (lastHit.counter) {
      setBannerText(
        `COUNTER ${lastHit.zone.toUpperCase()} STRIKE  ·  ${lastHit.damage} DMG`,
      );
    } else if (lastHit.comboCount >= 3 && !lastHit.blocked) {
      setBannerText(`${lastHit.comboCount}-PUNCH COMBINATION`);
    } else if (lastHit.zone === 'body' && !lastHit.blocked) {
      setBannerText(`BODY SHOT  ·  STAMINA SAP (-12 STM)`);
    } else {
      return;
    }
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBannerText(null), 920);
  }, [lastHit]);

  useEffect(() => {
    if (!lastGuardBreakTick) return;
    setBannerText('GUARD SHATTERED  ·  STAGGER OPENING');
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBannerText(null), 1050);
  }, [lastGuardBreakTick]);

  const mins = Math.floor(state.roundTimer / 60);
  const secs = Math.floor(state.roundTimer % 60);
  const formattedClock = `${mins}:${secs.toString().padStart(2, '0')}`;

  const renderStandingPips = (knockdownsTaken: number, corner: 1 | 2) => {
    const remainingStanding = Math.max(0, 3 - knockdownsTaken);
    const activeColor = corner === 1 ? '#22D3EE' : '#A78BFA';
    return (
      <div
        className={`flex items-center gap-1 ${corner === 2 ? 'justify-end' : 'justify-start'}`}
        aria-label={`Standing pips: ${remainingStanding} of 3`}
      >
        {[0, 1, 2].map((idx) => {
          const active = idx < remainingStanding;
          return (
            <svg key={idx} viewBox="0 0 14 14" className="w-2.5 h-2.5">
              <polygon
                points="7,1 13,7 7,13 1,7"
                fill={active ? activeColor : '#1b2230'}
                stroke="#07090e"
                strokeWidth="1.2"
              />
            </svg>
          );
        })}
      </div>
    );
  };

  const hpPct1 = Math.max(0, Math.min(100, (f1.hp / f1.maxHp) * 100));
  const ghostPct1 = Math.max(0, Math.min(100, (ghostHp1 / f1.maxHp) * 100));
  const stamPct1 = Math.max(0, Math.min(100, (f1.stamina / f1.maxStamina) * 100));

  const hpPct2 = Math.max(0, Math.min(100, (f2.hp / f2.maxHp) * 100));
  const ghostPct2 = Math.max(0, Math.min(100, (ghostHp2 / f2.maxHp) * 100));
  const stamPct2 = Math.max(0, Math.min(100, (f2.stamina / f2.maxStamina) * 100));

  const statusCue = (f: typeof f1) => {
    if (f.exhausted) return 'EXHAUSTED';
    if (f.counterWindow > 0) return 'COUNTER';
    if (f.guarding) return `GUARD ${f.guardMeter}%`;
    return '';
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4">
      {/* Sleek Vegas PPV TV Broadcast Chyron */}
      <div className="w-full max-w-5xl mx-auto">
        <div className="bg-[#090c14]/94 border border-[#d4a853]/28 shadow-xl shadow-black/50 grid grid-cols-[1fr_auto_1fr] items-stretch overflow-hidden">
          {/* Corner 1 (Cyan) */}
          <div className="border-l-[3px] border-l-cyan-400 px-3 sm:px-4 py-2 flex flex-col justify-center">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-display font-bold text-base sm:text-lg tracking-wider uppercase text-slate-100 truncate">
                  {f1.displayName}
                </span>
                {localSlot === 1 && (
                  <span className="text-[10px] font-mono-num tracking-widest text-cyan-300 shrink-0">
                    P1
                  </span>
                )}
                {f1.comboCount >= 2 && (
                  <span className="text-[11px] font-mono-num font-bold text-amber-300 shrink-0">
                    {f1.comboCount}x
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {statusCue(f1) && (
                  <span
                    className={`hidden sm:inline text-[10px] font-mono-num tracking-wider ${
                      f1.exhausted ? 'text-rose-400' : 'text-amber-300'
                    }`}
                  >
                    {statusCue(f1)}
                  </span>
                )}
                <span className="font-mono-num text-xs font-bold text-slate-200 tabular-nums w-7 text-right">
                  {Math.round(f1.hp)}
                </span>
              </div>
            </div>

            {/* Health bar with smooth warm trailing ghost */}
            <div className="relative h-2 bg-[#161c29] overflow-hidden mb-1">
              <div
                className="absolute inset-y-0 left-0 bg-[#d4a853]/80 transition-all duration-300"
                style={{ width: `${ghostPct1}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-cyan-400 transition-all duration-100"
                style={{ width: `${hpPct1}%` }}
              />
            </div>

            {/* Stamina hairline + standing pips */}
            <div className="flex items-center gap-2">
              <div className="flex-1 h-[3px] bg-[#161c29] overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    f1.exhausted ? 'bg-rose-500' : 'bg-[#e6c27a]'
                  }`}
                  style={{ width: `${stamPct1}%` }}
                />
              </div>
              {renderStandingPips(f1.knockdowns, 1)}
            </div>
          </div>

          {/* Center Televised Round Clock */}
          <div className="border-x border-white/10 bg-[#0d111b] px-3.5 sm:px-5 py-1.5 flex flex-col items-center justify-center min-w-[92px] sm:min-w-[112px]">
            <div className="text-[10px] font-mono-num font-semibold tracking-[0.22em] text-[#d4a853] uppercase">
              RD {state.round}/{state.maxRounds}
            </div>
            <div className="font-display font-extrabold text-2xl sm:text-3xl leading-none text-white tabular-nums mt-0.5">
              {formattedClock}
            </div>
          </div>

          {/* Corner 2 (Violet) */}
          <div className="border-r-[3px] border-r-violet-400 px-3 sm:px-4 py-2 flex flex-col justify-center">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-num text-xs font-bold text-slate-200 tabular-nums w-7">
                  {Math.round(f2.hp)}
                </span>
                {statusCue(f2) && (
                  <span
                    className={`hidden sm:inline text-[10px] font-mono-num tracking-wider ${
                      f2.exhausted ? 'text-rose-400' : 'text-amber-300'
                    }`}
                  >
                    {statusCue(f2)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 min-w-0">
                {f2.comboCount >= 2 && (
                  <span className="text-[11px] font-mono-num font-bold text-amber-300 shrink-0">
                    {f2.comboCount}x
                  </span>
                )}
                {opponentTag && (
                  <span className="hidden md:inline text-[10px] font-mono-num uppercase tracking-wider text-[#d4a853] shrink-0">
                    {opponentTag}
                  </span>
                )}
                {localSlot === 2 && (
                  <span className="text-[10px] font-mono-num tracking-widest text-violet-300 shrink-0">
                    P2
                  </span>
                )}
                <span className="font-display font-bold text-base sm:text-lg tracking-wider uppercase text-slate-100 truncate">
                  {f2.displayName}
                </span>
              </div>
            </div>

            <div className="relative h-2 bg-[#161c29] overflow-hidden mb-1">
              <div
                className="absolute inset-y-0 right-0 bg-[#d4a853]/80 transition-all duration-300"
                style={{ width: `${ghostPct2}%` }}
              />
              <div
                className="absolute inset-y-0 right-0 bg-violet-400 transition-all duration-100"
                style={{ width: `${hpPct2}%` }}
              />
            </div>

            <div className="flex items-center gap-2">
              {renderStandingPips(f2.knockdowns, 2)}
              <div className="flex-1 h-[3px] bg-[#161c29] overflow-hidden">
                <div
                  className={`h-full ml-auto transition-all duration-75 ${
                    f2.exhausted ? 'bg-rose-500' : 'bg-[#e6c27a]'
                  }`}
                  style={{ width: `${stamPct2}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Minimal Broadcast Utility Controls + Mode Telemetry Strip */}
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2">
          <div className="pointer-events-auto flex items-center gap-1 bg-[#090c14]/90 border border-white/10 px-1.5 py-1">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              title="Toggle Mute"
              className="w-7 h-7 flex items-center justify-center hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer transition-colors"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                {muted ? (
                  <>
                    <path d="M11 5L6 9H2v6h4l5 4V5z" />
                    <line x1="23" y1="9" x2="17" y2="15" />
                    <line x1="17" y1="9" x2="23" y2="15" />
                  </>
                ) : (
                  <>
                    <path d="M11 5L6 9H2v6h4l5 4V5z" />
                    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                  </>
                )}
              </svg>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onCycleCamera();
              }}
              aria-label={`Switch camera angle (current: ${cameraMode})`}
              title={`Camera: ${cameraMode}`}
              className="w-7 h-7 flex items-center justify-center hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer transition-colors"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M23 7l-7 5 7 5V7z" />
                <rect x="1" y="5" width="15" height="14" rx="2" />
              </svg>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              aria-label="Pause match"
              title="Pause"
              className="w-7 h-7 flex items-center justify-center hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer transition-colors"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="6" y="4" width="4" height="16" />
                <rect x="14" y="4" width="4" height="16" />
              </svg>
            </button>

            {onResetPractice && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onResetPractice();
                }}
                aria-label="Reset practice session"
                title="Instant Reset Session"
                className="px-2 h-7 flex items-center justify-center hover:bg-white/10 text-[10px] font-mono-num uppercase tracking-wider text-cyan-300 hover:text-white cursor-pointer transition-colors border-l border-white/10 ml-0.5"
              >
                Reset
              </button>
            )}
          </div>

          {careerBanner && (
            <div className="bg-[#090c14]/92 border border-[#d4a853]/45 px-3 py-1 text-[11px] font-mono-num uppercase tracking-[0.18em] text-[#f2d084]">
              {careerBanner}
            </div>
          )}

          {challengeHud && (
            <div className="bg-[#090c14]/94 border border-cyan-400/45 px-3.5 py-1 flex items-center gap-3 text-[11px] font-mono-num">
              <span className="text-[#d4a853] font-bold uppercase">{challengeHud.title}</span>
              <span className="text-slate-200">{challengeHud.primaryLabel}</span>
              <div className="w-20 h-1.5 bg-[#161c29] overflow-hidden hidden sm:block">
                <div
                  className={`h-full transition-all duration-150 ${
                    challengeHud.passed ? 'bg-emerald-400' : 'bg-cyan-400'
                  }`}
                  style={{ width: `${challengeHud.progressPct}%` }}
                />
              </div>
              <span className="text-cyan-300 font-bold">{challengeHud.score} PTS</span>
            </div>
          )}

          {practiceTelemetry && (
            <div className="hidden md:flex items-center gap-3 bg-[#090c14]/90 border border-white/10 px-3 py-1 text-[10px] font-mono-num text-slate-300">
              <span className="text-cyan-300 uppercase font-bold">
                {practiceTelemetry.drillMode.replace('_', ' ')}
              </span>
              <span>HEAD {practiceTelemetry.headHits}</span>
              <span>BODY {practiceTelemetry.bodyHits}</span>
              <span>SLIPS {practiceTelemetry.slips}</span>
              <span>COUNTERS {practiceTelemetry.counters}</span>
              <span>MAX COMBO {practiceTelemetry.maxCombo}x</span>
            </div>
          )}
        </div>
      </div>

      {/* Unobtrusive Broadcast Fight Transitions */}
      <div className="my-auto flex flex-col items-center justify-center text-center gap-2">
        {state.phase === 'countdown' && (
          <div className="px-8 py-3 border-y border-[#d4a853]/55 bg-[#07090e]/78">
            <div className="text-[11px] font-mono-num tracking-[0.35em] text-[#d4a853] uppercase">
              ROUND {state.round} OF {state.maxRounds}
            </div>
            <div className="font-display font-extrabold text-6xl sm:text-7xl text-white leading-none mt-1 tracking-wider tabular-nums drop-shadow">
              {state.countdownTimer > 0.35 ? Math.ceil(state.countdownTimer) : 'FIGHT'}
            </div>
          </div>
        )}

        {state.phase === 'round_end' && (
          <div className="px-8 py-3 border-y border-[#d4a853]/60 bg-[#07090e]/84">
            <div className="font-display font-extrabold text-4xl sm:text-5xl text-[#e6c27a] tracking-widest uppercase">
              END OF ROUND {state.round}
            </div>
            <div className="text-xs font-mono-num tracking-widest text-slate-300 mt-1 uppercase">
              Corners recovering for Round {state.round + 1}
            </div>
          </div>
        )}

        {state.phase === 'ko_slowmo' && (
          <div className="px-10 py-3 border-y-2 border-rose-500/75 bg-[#07090e]/82">
            <div className="text-[11px] font-mono-num tracking-[0.35em] text-rose-300 uppercase">
              CHAMPIONSHIP STOPPAGE
            </div>
            <div className="font-display font-extrabold text-6xl text-white tracking-[0.12em] leading-none mt-0.5">
              KNOCKOUT
            </div>
          </div>
        )}

        {(f1.action === 'knockdown' || f2.action === 'knockdown') && state.phase === 'fighting' && (
          <div className="px-7 py-2.5 border-y border-[#d4a853]/65 bg-[#07090e]/80">
            <div className="text-[10px] font-mono-num tracking-[0.3em] text-[#d4a853] uppercase">
              REFEREE COUNT
            </div>
            <div className="font-display font-extrabold text-5xl text-white tabular-nums leading-none mt-0.5">
              {Math.max(f1.knockdownCount, f2.knockdownCount)}
            </div>
          </div>
        )}

        {bannerText && state.phase === 'fighting' && (
          <div className="px-4 py-1 border-l-2 border-l-[#d4a853] bg-[#090c14]/88 text-xs font-mono-num font-bold tracking-[0.2em] text-slate-100 uppercase">
            {bannerText}
          </div>
        )}

        {reconnectingSlot && (
          <div className="bg-[#090c14]/94 border border-amber-400/50 px-5 py-2.5 text-xs font-mono-num text-amber-200">
            Corner {reconnectingSlot} reconnecting · {reconnectingGrace}s grace remaining
          </div>
        )}
      </div>

      {/* Bottom Perimeter Strip: Sleek Touch Overlay (on mobile viewports) or Quiet Key Strip */}
      {showTouchControls && onTouchMove && onTouchPunch && onTouchGuard && onTouchDodge ? (
        <div className="pointer-events-auto flex items-end justify-between gap-3 touch-controller-surface pb-1">
          <div className="grid grid-cols-3 gap-1.5 w-36">
            <div />
            <button
              type="button"
              onPointerDown={() => onTouchMove(0, -1)}
              onPointerUp={() => onTouchMove(0, 0)}
              onPointerCancel={() => onTouchMove(0, 0)}
              className="h-11 bg-[#0e131e]/92 active:bg-cyan-400/35 border border-white/15 rounded text-xs font-mono-num font-bold text-slate-200"
            >
              UP
            </button>
            <div />
            <button
              type="button"
              onPointerDown={() => onTouchMove(-1, 0)}
              onPointerUp={() => onTouchMove(0, 0)}
              onPointerCancel={() => onTouchMove(0, 0)}
              className="h-11 bg-[#0e131e]/92 active:bg-cyan-400/35 border border-white/15 rounded text-xs font-mono-num font-bold text-slate-200"
            >
              L
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchMove(0, 1)}
              onPointerUp={() => onTouchMove(0, 0)}
              onPointerCancel={() => onTouchMove(0, 0)}
              className="h-11 bg-[#0e131e]/92 active:bg-cyan-400/35 border border-white/15 rounded text-xs font-mono-num font-bold text-slate-200"
            >
              DN
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchMove(1, 0)}
              onPointerUp={() => onTouchMove(0, 0)}
              onPointerCancel={() => onTouchMove(0, 0)}
              className="h-11 bg-[#0e131e]/92 active:bg-cyan-400/35 border border-white/15 rounded text-xs font-mono-num font-bold text-slate-200"
            >
              R
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onPointerDown={() => onTouchPunch('jab')}
              className="px-3.5 h-11 bg-cyan-400/92 active:scale-95 text-[#07090e] font-display font-extrabold text-sm tracking-wider rounded"
            >
              JAB
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchPunch('hook_r')}
              className="px-3.5 h-11 bg-slate-100/95 active:scale-95 text-[#07090e] font-display font-extrabold text-sm tracking-wider rounded"
            >
              BODY
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchPunch('uppercut')}
              className="px-3.5 h-11 bg-[#d4a853] active:scale-95 text-[#07090e] font-display font-extrabold text-sm tracking-wider rounded"
            >
              UPPER
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchDodge('left')}
              className="px-3 h-10 bg-[#0e131e]/92 border border-white/15 text-slate-200 font-semibold text-xs rounded"
            >
              SLIP L
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchGuard(true)}
              onPointerUp={() => onTouchGuard(false)}
              onPointerCancel={() => onTouchGuard(false)}
              className="px-3 h-10 bg-violet-500/90 active:bg-violet-400 text-white font-display font-bold text-sm tracking-wider rounded"
            >
              GUARD
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchDodge('right')}
              className="px-3 h-10 bg-[#0e131e]/92 border border-white/15 text-slate-200 font-semibold text-xs rounded"
            >
              SLIP R
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 text-[11px] font-mono-num text-slate-200 px-3 py-1 bg-[#07090e]/82 border border-white/10">
          <span className="truncate">{controlsSummary}</span>
          {isMultiplayer ? (
            <span className="text-[#d4a853] shrink-0">LIVE · {latencyMs} ms</span>
          ) : practiceTelemetry ? (
            <span className="hidden lg:inline text-slate-400 shrink-0">
              {practiceTelemetry.coachingTip}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
};
