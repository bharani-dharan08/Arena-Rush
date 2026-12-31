import React from 'react';
import { Smartphone, Trophy, Users, Settings, User } from 'lucide-react';

interface TitleScreenProps {
  signedInUser: {
    displayName: string;
    rating: number;
    level: number;
  } | null;
  controlsSummary: string;
  onQuickFight: () => void;
  onOpenLobby: () => void;
  onOpenController: () => void;
  onOpenProfile: () => void;
  onOpenRankings: () => void;
  onOpenSettings: () => void;
  onOpenAuth: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  signedInUser,
  controlsSummary,
  onQuickFight,
  onOpenLobby,
  onOpenController,
  onOpenProfile,
  onOpenRankings,
  onOpenSettings,
  onOpenAuth,
}) => {
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-6 sm:p-10">
      {/* Subtle dark editorial scrim preserving full right-center spotlight view of the 3D fighters */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(102deg, rgba(6,8,13,0.90) 0%, rgba(6,8,13,0.56) 36%, rgba(6,8,13,0.06) 72%, rgba(6,8,13,0.18) 100%), linear-gradient(0deg, rgba(6,8,13,0.82) 0%, rgba(6,8,13,0.0) 22%)',
        }}
      />

      {/* Top row: restrained broadcast account & utility controls */}
      <div className="flex items-center justify-between gap-4">
        <div className="pointer-events-auto flex items-center gap-3">
          {signedInUser ? (
            <button
              type="button"
              onClick={onOpenProfile}
              className="flex items-center gap-3 px-4 py-2 bg-[#0b0e16]/94 hover:bg-[#151b29] border border-white/12 text-sm text-slate-100 transition-colors cursor-pointer"
            >
              <User className="w-4 h-4 text-[#d4a853] shrink-0" />
              <span className="font-semibold whitespace-nowrap">{signedInUser.displayName}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="font-mono-num text-xs text-cyan-300">
                {signedInUser.rating} ELO
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="font-mono-num text-xs text-slate-400">
                LVL {signedInUser.level}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="flex items-center gap-2.5 px-4 py-2 bg-[#0b0e16]/94 hover:bg-[#151b29] border border-white/12 text-sm font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <User className="w-4 h-4 text-[#d4a853] shrink-0" />
              <span className="whitespace-nowrap">Sign In / Ranked Account</span>
            </button>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenRankings}
            aria-label="Rankings and Leaderboards"
            className="flex items-center gap-2 px-3.5 py-2 bg-[#0b0e16]/94 hover:bg-[#151b29] border border-white/12 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
          >
            <Trophy className="w-4 h-4 text-[#d4a853] shrink-0" />
            <span className="hidden sm:inline whitespace-nowrap">Rankings</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings and Calibration"
            className="flex items-center gap-2 px-3.5 py-2 bg-[#0b0e16]/94 hover:bg-[#151b29] border border-white/12 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4 text-slate-300 shrink-0" />
            <span className="hidden sm:inline whitespace-nowrap">Settings</span>
          </button>
        </div>
      </div>

      {/* Main Vegas PPV Championship Title Lockup in left negative space */}
      <div className="my-auto max-w-xl">
        <div className="flex items-center gap-3 mb-2 text-[11px] font-mono-num font-semibold tracking-[0.32em] text-[#d4a853] uppercase">
          <span className="w-7 h-[2px] bg-[#d4a853]" aria-hidden="true" />
          <span>CHAMPIONSHIP FIGHT NIGHT  ·  LAS VEGAS</span>
        </div>

        <svg
          viewBox="0 0 540 132"
          className="w-full max-w-[460px] h-auto mb-4 select-none"
          role="img"
          aria-label="ARENA RUSH"
        >
          <defs>
            <linearGradient id="arenaRushGoldRule" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#22D3EE" />
              <stop offset="48%" stopColor="#D4A853" />
              <stop offset="100%" stopColor="#A78BFA" />
            </linearGradient>
          </defs>
          <text
            x="2"
            y="80"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontStyle="italic"
            fontSize="84"
            letterSpacing="3"
            fill="#F8FAFC"
            stroke="#06080D"
            strokeWidth="6"
            paintOrder="stroke fill"
          >
            ARENA
          </text>
          <text
            x="244"
            y="80"
            fontFamily="Barlow Condensed, sans-serif"
            fontWeight="800"
            fontStyle="italic"
            fontSize="84"
            letterSpacing="3"
            fill="#D4A853"
            stroke="#06080D"
            strokeWidth="6"
            paintOrder="stroke fill"
          >
            RUSH
          </text>
          <rect x="4" y="96" width="420" height="2.5" fill="url(#arenaRushGoldRule)" />
          <text
            x="4"
            y="120"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontWeight="600"
            fontSize="13"
            letterSpacing="4.2"
            fill="#CBD5E1"
          >
            WORLD CHAMPIONSHIP MULTIPLAYER BOXING
          </text>
        </svg>

        <p className="text-sm sm:text-base text-slate-300/95 max-w-md leading-relaxed mb-7">
          Step beneath the spotlights solo, pair two phones via QR code for local shared-screen
          bouts, or climb ranked divisions online on an authoritative server.
        </p>

        {/* Primary CTA + 2 compact secondary actions */}
        <div className="pointer-events-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onQuickFight}
            className="px-8 py-3.5 bg-[#d4a853] hover:bg-[#e3ba68] active:scale-[0.98] text-[#07090e] font-display font-extrabold text-2xl tracking-widest uppercase transition-all cursor-pointer shadow-lg shadow-black/40 whitespace-nowrap"
          >
            Enter Ring
          </button>

          <button
            type="button"
            onClick={onOpenLobby}
            className="flex items-center justify-center gap-2.5 px-5 py-3.5 bg-[#0b0e16]/95 hover:bg-[#171e2e] border border-white/16 text-slate-100 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            <Users className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>Modes &amp; Multiplayer</span>
          </button>

          <button
            type="button"
            onClick={onOpenController}
            className="flex items-center justify-center gap-2.5 px-5 py-3.5 bg-[#0b0e16]/95 hover:bg-[#171e2e] border border-violet-400/35 text-violet-200 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
          >
            <Smartphone className="w-4 h-4 text-violet-400 shrink-0" />
            <span>Phone Controller</span>
          </button>
        </div>
      </div>

      {/* Single flat control-hint line in bottom safe margin */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <p className="font-mono-num tracking-wide">{controlsSummary}</p>
        <p className="hidden md:block text-slate-500">
          Press Enter or Space to start bout
        </p>
      </div>
    </div>
  );
};
