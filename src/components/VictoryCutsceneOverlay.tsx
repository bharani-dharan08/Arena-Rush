import React from 'react';
import { Award, FastForward } from 'lucide-react';
import type { VictoryCutsceneFrame } from '../game/victoryCutscene.ts';

interface VictoryCutsceneOverlayProps {
  frame: VictoryCutsceneFrame | null;
  onSkip: () => void;
}

const BEAT_LABELS: Record<VictoryCutsceneFrame['beat'], string> = {
  slowmo_reaction: 'KNOCKOUT TRIUMPH',
  belt_presentation: 'BELT PRESENTATION',
  belt_hoist: 'CHAMPIONSHIP HOIST',
  champion_pose: 'OFFICIAL CHAMPION',
};

export const VictoryCutsceneOverlay: React.FC<VictoryCutsceneOverlayProps> = ({
  frame,
  onSkip,
}) => {
  if (!frame) return null;

  const isCornerOne = frame.winnerSlot === 1;
  const cornerAccent = isCornerOne ? 'bg-cyan-400' : 'bg-violet-400';
  const cornerText = isCornerOne ? 'text-cyan-300' : 'text-violet-300';
  const progressPct = Math.round(Math.max(0, Math.min(1, frame.progress)) * 1000) / 10;

  return (
    <div
      data-testid="victory-cutscene-overlay"
      data-beat={frame.beat}
      className="fixed inset-0 z-30 pointer-events-none select-none flex flex-col justify-between"
    >
      {/* Top 2.39:1 Broadcast Letterbox Bar */}
      <div className="w-full h-9 sm:h-11 bg-[#05070c] border-b border-[#d4a853]/30 px-4 sm:px-8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Award className="w-3.5 h-3.5 text-[#d4a853] shrink-0" />
          <span className="text-[10px] sm:text-[11px] font-mono-num tracking-[0.2em] sm:tracking-[0.26em] text-[#e6c27a] uppercase truncate">
            <span className="hidden sm:inline">ARENA RUSH </span>PPV · {BEAT_LABELS[frame.beat]}
          </span>
        </div>
        <div className="text-[10px] sm:text-[11px] font-mono-num tracking-[0.16em] sm:tracking-[0.2em] text-slate-300 uppercase shrink-0 tabular-nums">
          SLOW-MO {frame.timeScale.toFixed(2)}X
        </div>
      </div>

      {/* Bottom Safe-Zone Broadcast Lower-Third + Bottom Letterbox Bar */}
      <div className="w-full flex flex-col">
        {/* Sleek Vegas PPV Broadcast Lower-Third (compact left corner, center stays unobstructed) */}
        <div className="px-4 sm:px-8 pb-3 sm:pb-5 flex items-end justify-between gap-4">
          <div className="max-w-md bg-[#080b12]/94 border border-white/12 border-t-[#d4a853]/65 shadow-2xl overflow-hidden flex">
            <div className={`w-1.5 shrink-0 ${cornerAccent}`} />
            <div className="px-4 py-3 sm:px-5 sm:py-3.5 space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-[10px] sm:text-[11px] font-mono-num tracking-[0.26em] text-[#d4a853] uppercase">
                <span>{frame.chyronEyebrow}</span>
              </div>
              <h2 className="font-display text-3xl sm:text-5xl font-extrabold text-white tracking-wider uppercase leading-none truncate">
                {frame.chyronHeadline}
              </h2>
              <div className="flex items-center gap-2 text-[10px] sm:text-xs font-mono-num tracking-[0.18em] uppercase text-slate-300 truncate">
                <span className={cornerText}>CORNER {frame.winnerSlot}</span>
                <span className="text-slate-600">·</span>
                <span className="truncate">{frame.chyronSubline}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom 2.39:1 Letterbox Bar with Golden Timeline Progress Hairline & Skip Control */}
        <div className="relative w-full h-10 sm:h-12 bg-[#05070c] border-t border-white/10 px-4 sm:px-8 flex items-center justify-between">
          {/* Champagne-Gold Cutscene Timeline Progress Rail */}
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-white/10">
            <div
              className="h-full bg-[#d4a853] transition-[width] duration-75"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="text-[10px] sm:text-[11px] font-mono-num tracking-[0.22em] text-slate-400 uppercase truncate">
            LAS VEGAS CHAMPIONSHIP MAIN EVENT
          </div>

          <button
            type="button"
            data-testid="skip-victory-cutscene"
            onClick={onSkip}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#141926] hover:bg-[#1e2638] border border-[#d4a853]/45 text-[#e6c27a] text-[11px] font-mono-num tracking-[0.16em] uppercase transition-colors cursor-pointer shrink-0"
          >
            <span>Skip</span>
            <FastForward className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
