import type { MatchCompletedPayload } from '../shared/protocol.ts';

export type WinReason = MatchCompletedPayload['winReason'];

export type VictoryCutsceneBeat =
  | 'slowmo_reaction'
  | 'belt_presentation'
  | 'belt_hoist'
  | 'champion_pose';

export type BeltPresentationMode =
  | 'hidden'
  | 'presenting'
  | 'hoisted'
  | 'waist_secured';

export interface VictoryCutsceneConfig {
  winnerSlot: 1 | 2;
  winnerName: string;
  winnerNickname: string;
  winReason: WinReason;
  reducedMotion?: boolean;
}

export interface VictoryCutsceneFrame {
  active: boolean;
  finished: boolean;
  winnerSlot: 1 | 2;
  winnerName: string;
  winnerNickname: string;
  winReason: WinReason;
  /** Real elapsed seconds since cutscene start */
  elapsedSec: number;
  /** Total cutscene duration in seconds */
  durationSec: number;
  /** Normalized overall progress [0..1] */
  progress: number;
  /** Current choreographed beat */
  beat: VictoryCutsceneBeat;
  /** Normalized progress within current beat [0..1] */
  beatProgress: number;
  /** Slow-motion multiplier for fighter animation & particles (0.28..0.60) */
  timeScale: number;
  /** Effective slowed delta time for current tick */
  scaledDt: number;
  /** Current 3D championship belt presentation state */
  beltMode: BeltPresentationMode;
  /** Smooth [0..1] interpolation for belt gliding in / lifting / settling */
  beltTransition: number;
  /** Spotlight dramatic focus intensity [0..1] */
  spotlightFocus: number;
  /** Trigger flag true only on the frame belt presentation starts */
  enteredBeltPresentation: boolean;
  /** Trigger flag true only on the frame belt hoist starts */
  enteredBeltHoist: boolean;
  /** Broadcast chyron eyebrow label */
  chyronEyebrow: string;
  /** Broadcast chyron headline */
  chyronHeadline: string;
  /** Broadcast chyron subline */
  chyronSubline: string;
  /** Relative camera offset around the winning fighter (in meters) */
  cameraOffset: { x: number; y: number; z: number };
  /** Camera look-at height relative to fighter root y=0 */
  cameraLookHeight: number;
}

export const VICTORY_CUTSCENE_DURATION_SEC = 8.6;

const BEAT_BOUNDS = {
  REACTION_END: 1.85,
  PRESENTATION_END: 4.35,
  HOIST_END: 6.95,
  TOTAL_END: VICTORY_CUTSCENE_DURATION_SEC,
} as const;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function formatWinReasonLabel(reason: WinReason): string {
  switch (reason) {
    case 'ko':
      return 'KNOCKOUT VICTORY';
    case 'tko':
      return 'TECHNICAL KNOCKOUT';
    case 'decision':
      return 'UNANIMOUS DECISION';
    case 'forfeit':
      return 'VICTORY BY FORFEIT';
    default:
      return 'CHAMPIONSHIP VICTORY';
  }
}

/**
 * Pure, deterministic state machine directing the 4-beat slow-motion
 * championship victory cutscene and belt presentation.
 */
export class VictoryCutsceneDirector {
  private config: VictoryCutsceneConfig;
  private elapsedSec = 0;
  private active = true;
  private finished = false;
  private lastBeat: VictoryCutsceneBeat | null = null;

  constructor(config: VictoryCutsceneConfig) {
    this.config = { ...config };
  }

  public getElapsedSec(): number {
    return this.elapsedSec;
  }

  public isActive(): boolean {
    return this.active && !this.finished;
  }

  public isFinished(): boolean {
    return this.finished;
  }

  public setReducedMotion(reduced: boolean): void {
    this.config.reducedMotion = reduced;
  }

  public skip(): VictoryCutsceneFrame {
    this.elapsedSec = BEAT_BOUNDS.TOTAL_END;
    this.active = false;
    this.finished = true;
    return this.evaluate(0);
  }

  /** Jump directly to a specific second (useful for replay scrubbing or deterministic tests) */
  public seek(sec: number): VictoryCutsceneFrame {
    this.elapsedSec = Math.max(0, Math.min(BEAT_BOUNDS.TOTAL_END, sec));
    this.finished = this.elapsedSec >= BEAT_BOUNDS.TOTAL_END;
    this.active = !this.finished;
    this.lastBeat = null;
    return this.evaluate(0);
  }

  public step(rawDt: number): VictoryCutsceneFrame {
    const dt = Math.max(0, Math.min(rawDt, 0.05));
    if (!this.active || this.finished) {
      return this.evaluate(0);
    }
    this.elapsedSec = Math.min(BEAT_BOUNDS.TOTAL_END, this.elapsedSec + dt);
    if (this.elapsedSec >= BEAT_BOUNDS.TOTAL_END) {
      this.active = false;
      this.finished = true;
    }
    return this.evaluate(dt);
  }

  public evaluate(dt: number): VictoryCutsceneFrame {
    const t = this.elapsedSec;
    const progress = Math.max(0, Math.min(1, t / BEAT_BOUNDS.TOTAL_END));
    const reduced = Boolean(this.config.reducedMotion);

    let beat: VictoryCutsceneBeat;
    let beatProgress: number;
    let timeScale: number;
    let beltMode: BeltPresentationMode;
    let beltTransition: number;
    let spotlightFocus: number;
    let chyronEyebrow: string;
    let chyronHeadline: string;
    let chyronSubline: string;

    // Relative camera framing around the winning fighter (fighter faces +Z camera or yaw-aligned hero angle)
    let camAngle: number;
    let camDist: number;
    let camHeight: number;
    let cameraLookHeight: number;

    if (t < BEAT_BOUNDS.REACTION_END) {
      beat = 'slowmo_reaction';
      beatProgress = t / BEAT_BOUNDS.REACTION_END;
      timeScale = 0.28;
      beltMode = 'hidden';
      beltTransition = 0;
      spotlightFocus = smoothstep(0, 0.8, beatProgress) * 0.65;

      chyronEyebrow = formatWinReasonLabel(this.config.winReason);
      chyronHeadline = this.config.winnerName.toUpperCase();
      chyronSubline = `${this.config.winnerNickname.toUpperCase()}  ·  MAIN EVENT`;

      // Dramatic slow-mo low-angle push-in
      camAngle = reduced ? 0.18 : lerp(-0.55, -0.18, smoothstep(0, 1, beatProgress));
      camDist = lerp(3.45, 2.55, smoothstep(0, 1, beatProgress));
      camHeight = lerp(1.52, 1.24, smoothstep(0, 1, beatProgress));
      cameraLookHeight = 1.34;
    } else if (t < BEAT_BOUNDS.PRESENTATION_END) {
      beat = 'belt_presentation';
      beatProgress =
        (t - BEAT_BOUNDS.REACTION_END) /
        (BEAT_BOUNDS.PRESENTATION_END - BEAT_BOUNDS.REACTION_END);
      timeScale = 0.42;
      beltMode = 'presenting';
      beltTransition = smoothstep(0.05, 0.92, beatProgress);
      spotlightFocus = lerp(0.65, 0.92, smoothstep(0, 1, beatProgress));

      chyronEyebrow = 'CHAMPIONSHIP BELT PRESENTATION';
      chyronHeadline = this.config.winnerName.toUpperCase();
      chyronSubline = 'ARENA RUSH WORLD TITLE';

      // Smooth medium hero framing centering on waist & chest as the gleaming gold belt arrives
      camAngle = reduced ? 0.08 : lerp(-0.18, 0.28, smoothstep(0, 1, beatProgress));
      camDist = lerp(2.55, 2.18, smoothstep(0, 1, beatProgress));
      camHeight = lerp(1.24, 1.18, smoothstep(0, 1, beatProgress));
      cameraLookHeight = 1.15;
    } else if (t < BEAT_BOUNDS.HOIST_END) {
      beat = 'belt_hoist';
      beatProgress =
        (t - BEAT_BOUNDS.PRESENTATION_END) /
        (BEAT_BOUNDS.HOIST_END - BEAT_BOUNDS.PRESENTATION_END);
      timeScale = 0.34;
      beltMode = 'hoisted';
      beltTransition = smoothstep(0.0, 0.45, beatProgress);
      spotlightFocus = 1.0;

      chyronEyebrow = 'NEW WORLD CHAMPION';
      chyronHeadline = this.config.winnerName.toUpperCase();
      chyronSubline = `UNDISPUTED  ·  ${formatWinReasonLabel(this.config.winReason)}`;

      // Epic slow-motion low-angle orbital hero sweep tilting up to the hoisted championship belt
      camAngle = reduced ? 0.0 : lerp(0.28, -0.46, smoothstep(0, 1, beatProgress));
      camDist = lerp(2.18, 2.68, smoothstep(0, 1, beatProgress));
      camHeight = lerp(1.18, 1.06, smoothstep(0, 1, beatProgress));
      cameraLookHeight = lerp(1.18, 1.66, smoothstep(0, 0.55, beatProgress));
    } else {
      beat = 'champion_pose';
      beatProgress = Math.min(
        1,
        (t - BEAT_BOUNDS.HOIST_END) / (BEAT_BOUNDS.TOTAL_END - BEAT_BOUNDS.HOIST_END),
      );
      timeScale = 0.52;
      beltMode = 'waist_secured';
      beltTransition = smoothstep(0, 0.4, beatProgress);
      spotlightFocus = 0.94;

      chyronEyebrow = 'OFFICIAL CHAMPIONSHIP RESULT';
      chyronHeadline = this.config.winnerName.toUpperCase();
      chyronSubline = 'LAS VEGAS  ·  ARENA RUSH PPV';

      // Majestic wide-hero hold showing champion with belt secured on waist & fist raised
      camAngle = reduced ? 0.0 : lerp(-0.46, -0.06, smoothstep(0, 1, beatProgress));
      camDist = lerp(2.68, 2.85, smoothstep(0, 1, beatProgress));
      camHeight = lerp(1.06, 1.38, smoothstep(0, 1, beatProgress));
      cameraLookHeight = lerp(1.66, 1.32, smoothstep(0, 0.5, beatProgress));
    }

    const enteredBeltPresentation =
      beat === 'belt_presentation' && this.lastBeat !== 'belt_presentation';
    const enteredBeltHoist = beat === 'belt_hoist' && this.lastBeat !== 'belt_hoist';
    this.lastBeat = beat;

    return {
      active: this.active,
      finished: this.finished,
      winnerSlot: this.config.winnerSlot,
      winnerName: this.config.winnerName,
      winnerNickname: this.config.winnerNickname,
      winReason: this.config.winReason,
      elapsedSec: t,
      durationSec: BEAT_BOUNDS.TOTAL_END,
      progress,
      beat,
      beatProgress,
      timeScale,
      scaledDt: dt * timeScale,
      beltMode,
      beltTransition,
      spotlightFocus,
      enteredBeltPresentation,
      enteredBeltHoist,
      chyronEyebrow,
      chyronHeadline,
      chyronSubline,
      cameraOffset: {
        x: Math.sin(camAngle) * camDist,
        y: camHeight,
        z: Math.cos(camAngle) * camDist,
      },
      cameraLookHeight,
    };
  }
}
