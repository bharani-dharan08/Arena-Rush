import type { AiDifficulty, AiPersonality, PracticeDrillMode } from './aiController.ts';
import type { CombatTickEvents } from './combatEngine.ts';
import type { FighterId, MatchStateSnapshot } from './protocol.ts';

export type SoloModeKind = 'practice' | 'career' | 'challenge';

export interface CareerStage {
  id: string;
  stageNumber: number;
  title: string;
  eventBanner: string;
  rivalName: string;
  rivalNickname: string;
  rivalFighterId: FighterId;
  rivalGloveId: string;
  difficulty: AiDifficulty;
  personality: AiPersonality;
  rounds: number;
  roundDurationSec: number;
  rewardCredits: number;
  unlockTitle: string;
  isTitleBout: boolean;
  scoutingNote: string;
}

export const CAREER_CIRCUIT: CareerStage[] = [
  {
    id: 'stage_1_opener',
    stageNumber: 1,
    title: 'Las Vegas Undercard',
    eventBanner: 'STAGE 1 · PRO DEBUT',
    rivalName: 'Devon Mercer',
    rivalNickname: 'Steady Hand',
    rivalFighterId: 'vanguard',
    rivalGloveId: 'obsidian_pro',
    difficulty: 'easy',
    personality: 'balanced',
    rounds: 2,
    roundDurationSec: 75,
    rewardCredits: 150,
    unlockTitle: 'Club Contender',
    isTitleBout: false,
    scoutingNote: 'Telegraphs straight jabs and leaves his body open after swinging.',
  },
  {
    id: 'stage_2_fortress',
    stageNumber: 2,
    title: 'Regional Eliminator',
    eventBanner: 'STAGE 2 · SHELL TEST',
    rivalName: 'Viktor Kovacs',
    rivalNickname: 'Iron Wall',
    rivalFighterId: 'titan',
    rivalGloveId: 'crimson_royal',
    difficulty: 'medium',
    personality: 'defensive',
    rounds: 3,
    roundDurationSec: 80,
    rewardCredits: 250,
    unlockTitle: 'Guard Breaker',
    isTitleBout: false,
    scoutingNote: 'Tight high shell. Work body hooks (U) to drain stamina and crack his guard.',
  },
  {
    id: 'stage_3_viper',
    stageNumber: 3,
    title: 'National Contender Bout',
    eventBanner: 'STAGE 3 · PRESSURE COOKER',
    rivalName: 'Elena Morales',
    rivalNickname: 'Red Viper',
    rivalFighterId: 'phantom',
    rivalGloveId: 'cobalt_strike',
    difficulty: 'hard',
    personality: 'pressure',
    rounds: 3,
    roundDurationSec: 90,
    rewardCredits: 400,
    unlockTitle: 'Ring General',
    isTitleBout: false,
    scoutingNote: 'Cuts off the ring relentlessly. Time lateral slips (Q/E) to spark counter crosses.',
  },
  {
    id: 'stage_4_silk',
    stageNumber: 4,
    title: 'Co-Main Event',
    eventBanner: 'STAGE 4 · SWEET SCIENCE',
    rivalName: 'Ren Takahashi',
    rivalNickname: 'Silent Silk',
    rivalFighterId: 'striker',
    rivalGloveId: 'violet_pulse',
    difficulty: 'brutal',
    personality: 'counter',
    rounds: 3,
    roundDurationSec: 90,
    rewardCredits: 600,
    unlockTitle: 'Main Event Star',
    isTitleBout: false,
    scoutingNote: 'Reads repetitive head-hunting and counters fast. Mix tempo and body shots.',
  },
  {
    id: 'stage_5_champion',
    stageNumber: 5,
    title: 'World Championship Main Event',
    eventBanner: 'STAGE 5 · UNDISPUTED TITLE BOUT',
    rivalName: 'Darius Kroll',
    rivalNickname: 'Undisputed King',
    rivalFighterId: 'titan',
    rivalGloveId: 'amber_gold',
    difficulty: 'critical',
    personality: 'balanced',
    rounds: 3,
    roundDurationSec: 90,
    rewardCredits: 1000,
    unlockTitle: 'Undisputed World Champion',
    isTitleBout: true,
    scoutingNote: 'Adapts live to your guard and dodge habits. Discipline and counters win the belt.',
  },
];

export interface CareerProgress {
  completedStageIds: string[];
  unlockedTitles: string[];
  careerCredits: number;
  championshipBeltsWon: number;
  bestDifficultyCleared: AiDifficulty | null;
}

const CAREER_STORAGE_KEY = 'arena_rush_career_v1';
const CHALLENGE_STORAGE_KEY = 'arena_rush_challenges_v1';

export function createDefaultCareerProgress(): CareerProgress {
  return {
    completedStageIds: [],
    unlockedTitles: [],
    careerCredits: 0,
    championshipBeltsWon: 0,
    bestDifficultyCleared: null,
  };
}

export function loadCareerProgress(): CareerProgress {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultCareerProgress();
  }
  try {
    const raw = window.localStorage.getItem(CAREER_STORAGE_KEY);
    if (!raw) return createDefaultCareerProgress();
    const parsed = JSON.parse(raw) as Partial<CareerProgress>;
    return {
      completedStageIds: Array.isArray(parsed.completedStageIds)
        ? parsed.completedStageIds.filter((s): s is string => typeof s === 'string')
        : [],
      unlockedTitles: Array.isArray(parsed.unlockedTitles)
        ? parsed.unlockedTitles.filter((s): s is string => typeof s === 'string')
        : [],
      careerCredits: typeof parsed.careerCredits === 'number' ? parsed.careerCredits : 0,
      championshipBeltsWon:
        typeof parsed.championshipBeltsWon === 'number' ? parsed.championshipBeltsWon : 0,
      bestDifficultyCleared: parsed.bestDifficultyCleared ?? null,
    };
  } catch {
    return createDefaultCareerProgress();
  }
}

export function saveCareerProgress(progress: CareerProgress): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

export function isCareerStageUnlocked(stageIndex: number, progress: CareerProgress): boolean {
  if (stageIndex <= 0) return true;
  const prevStage = CAREER_CIRCUIT[stageIndex - 1];
  return Boolean(prevStage && progress.completedStageIds.includes(prevStage.id));
}

export function recordCareerVictory(
  progress: CareerProgress,
  stageId: string,
): { next: CareerProgress; firstTimeClear: boolean; unlockedTitle: string | null } {
  const stage = CAREER_CIRCUIT.find((s) => s.id === stageId);
  if (!stage) {
    return { next: progress, firstTimeClear: false, unlockedTitle: null };
  }
  const firstTimeClear = !progress.completedStageIds.includes(stage.id);
  const completedStageIds = firstTimeClear
    ? [...progress.completedStageIds, stage.id]
    : progress.completedStageIds;
  const unlockedTitles = progress.unlockedTitles.includes(stage.unlockTitle)
    ? progress.unlockedTitles
    : [...progress.unlockedTitles, stage.unlockTitle];

  const diffOrder: AiDifficulty[] = ['easy', 'medium', 'hard', 'brutal', 'critical'];
  const currentRank = progress.bestDifficultyCleared
    ? diffOrder.indexOf(progress.bestDifficultyCleared)
    : -1;
  const stageRank = diffOrder.indexOf(stage.difficulty);

  const next: CareerProgress = {
    completedStageIds,
    unlockedTitles,
    careerCredits: progress.careerCredits + (firstTimeClear ? stage.rewardCredits : Math.round(stage.rewardCredits * 0.25)),
    championshipBeltsWon: progress.championshipBeltsWon + (stage.isTitleBout ? 1 : 0),
    bestDifficultyCleared:
      stageRank > currentRank ? stage.difficulty : progress.bestDifficultyCleared,
  };

  return {
    next,
    firstTimeClear,
    unlockedTitle: firstTimeClear ? stage.unlockTitle : null,
  };
}

// ---------------------------------------------------------------------------
// Challenge Mode Trials (Combo Trial, Defensive Mastery, Timed Survival)
// ---------------------------------------------------------------------------

export type ChallengeTrialId = 'combo_trial' | 'defense_trial' | 'survival_trial';
export type ChallengeMedal = 'none' | 'bronze' | 'silver' | 'gold';

export interface ChallengeTrialDef {
  id: ChallengeTrialId;
  title: string;
  category: 'OFFENSE' | 'DEFENSE' | 'ENDURANCE';
  description: string;
  objectiveSummary: string;
  durationSec: number;
  opponentName: string;
  opponentFighterId: FighterId;
  opponentDifficulty: AiDifficulty;
  opponentPersonality: AiPersonality;
  drillMode: PracticeDrillMode;
}

export const CHALLENGE_TRIALS: ChallengeTrialDef[] = [
  {
    id: 'combo_trial',
    title: '3-Hit Combo Trials',
    category: 'OFFENSE',
    description:
      'Chain crisp 3-punch combinations (e.g. Jab → Cross → Body Hook) before the timer expires.',
    objectiveSummary: 'Land 3 separate 3-hit combos in 60s',
    durationSec: 60,
    opponentName: 'Sparring Guard',
    opponentFighterId: 'vanguard',
    opponentDifficulty: 'easy',
    opponentPersonality: 'defensive',
    drillMode: 'free_spar',
  },
  {
    id: 'defense_trial',
    title: 'Sweet Science Defense',
    category: 'DEFENSE',
    description:
      'Absorb strikes cleanly on guard or slip past hooks (Q/E), then answer with counter-punches.',
    objectiveSummary: '6 blocks/slips + 2 counter hits in 60s',
    durationSec: 60,
    opponentName: 'Counter Trainer',
    opponentFighterId: 'phantom',
    opponentDifficulty: 'medium',
    opponentPersonality: 'pressure',
    drillMode: 'dodge_drill',
  },
  {
    id: 'survival_trial',
    title: 'Iron Chin Survival',
    category: 'ENDURANCE',
    description:
      'Endure 60 seconds against a relentless Hard pressure fighter without getting KO’d while landing 60+ damage.',
    objectiveSummary: 'Survive 60s & deal 60+ DMG',
    durationSec: 60,
    opponentName: 'Heavy Pressure Pro',
    opponentFighterId: 'titan',
    opponentDifficulty: 'hard',
    opponentPersonality: 'pressure',
    drillMode: 'free_spar',
  },
];

export interface ChallengeRecord {
  bestScore: number;
  medal: ChallengeMedal;
  completions: number;
}

export type ChallengeRecordsMap = Partial<Record<ChallengeTrialId, ChallengeRecord>>;

export function loadChallengeRecords(): ChallengeRecordsMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(CHALLENGE_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as ChallengeRecordsMap;
  } catch {
    return {};
  }
}

export function saveChallengeRecord(
  records: ChallengeRecordsMap,
  trialId: ChallengeTrialId,
  score: number,
  medal: ChallengeMedal,
): ChallengeRecordsMap {
  const medalRank: Record<ChallengeMedal, number> = {
    none: 0,
    bronze: 1,
    silver: 2,
    gold: 3,
  };
  const prev = records[trialId];
  const next: ChallengeRecordsMap = {
    ...records,
    [trialId]: {
      bestScore: Math.max(prev?.bestScore ?? 0, score),
      medal:
        prev && medalRank[prev.medal] > medalRank[medal] ? prev.medal : medal,
      completions: (prev?.completions ?? 0) + (medal !== 'none' ? 1 : 0),
    },
  };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(CHALLENGE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export interface ChallengeHudSnapshot {
  trialId: ChallengeTrialId;
  title: string;
  primaryLabel: string;
  progressPct: number;
  score: number;
  passed: boolean;
  failed: boolean;
  medal: ChallengeMedal;
  detailLine: string;
}

export class ChallengeTracker {
  public readonly def: ChallengeTrialDef;
  private combosOf3 = 0;
  private lastComboCredited = false;
  private blocksAndSlips = 0;
  private countersLanded = 0;
  private totalDamageDealt = 0;
  private playerKnockdownsTaken = 0;
  private elapsedSec = 0;
  private failed = false;
  private completed = false;

  constructor(trialId: ChallengeTrialId) {
    const found = CHALLENGE_TRIALS.find((c) => c.id === trialId) ?? CHALLENGE_TRIALS[0];
    this.def = found;
  }

  public update(dt: number, events: CombatTickEvents, snap: MatchStateSnapshot): ChallengeHudSnapshot {
    if (snap.phase === 'fighting') {
      this.elapsedSec += dt;
    }

    const [p1] = snap.fighters;
    if (p1.comboCount < 3) {
      this.lastComboCredited = false;
    }

    for (const hit of events.hits) {
      if (hit.attackerSlot === 1) {
        this.totalDamageDealt += hit.damage;
        if (hit.counter && !hit.blocked) {
          this.countersLanded += 1;
        }
        if (!hit.blocked && hit.comboCount >= 3 && !this.lastComboCredited) {
          this.combosOf3 += 1;
          this.lastComboCredited = true;
        }
      } else if (hit.defenderSlot === 1 && hit.blocked) {
        this.blocksAndSlips += 1;
      }
    }

    for (const dodge of events.dodgedStrikes) {
      if (dodge.defenderSlot === 1) {
        this.blocksAndSlips += 1;
      }
    }

    for (const kd of events.knockdowns) {
      if (kd.victimSlot === 1) {
        this.playerKnockdownsTaken += 1;
        if (kd.isKo) {
          this.failed = true;
          this.completed = true;
        }
      }
    }

    if (snap.phase === 'completed' || this.elapsedSec >= this.def.durationSec) {
      this.completed = true;
    }

    return this.getSnapshot();
  }

  public getSnapshot(): ChallengeHudSnapshot {
    if (this.def.id === 'combo_trial') {
      const target = 3;
      const passed = !this.failed && this.combosOf3 >= target;
      const medal: ChallengeMedal = this.failed
        ? 'none'
        : this.combosOf3 >= 5
          ? 'gold'
          : this.combosOf3 >= 4
            ? 'silver'
            : this.combosOf3 >= 3
              ? 'bronze'
              : 'none';
      const score = this.combosOf3 * 250 + Math.round(this.totalDamageDealt * 2);
      return {
        trialId: this.def.id,
        title: this.def.title,
        primaryLabel: `3-Hit Combos: ${this.combosOf3} / ${target}`,
        progressPct: Math.min(100, Math.round((this.combosOf3 / target) * 100)),
        score,
        passed,
        failed: this.failed || (this.completed && !passed),
        medal,
        detailLine: `Damage ${Math.round(this.totalDamageDealt)} · Target: 3 combos (Gold: 5+)`,
      };
    }

    if (this.def.id === 'defense_trial') {
      const defTarget = 6;
      const cntTarget = 2;
      const passed =
        !this.failed &&
        this.blocksAndSlips >= defTarget &&
        this.countersLanded >= cntTarget;
      const medal: ChallengeMedal = !passed
        ? 'none'
        : this.countersLanded >= 4 && this.blocksAndSlips >= 8
          ? 'gold'
          : this.countersLanded >= 3
            ? 'silver'
            : 'bronze';
      const score = this.blocksAndSlips * 100 + this.countersLanded * 220;
      const pct = Math.min(
        100,
        Math.round(
          ((Math.min(this.blocksAndSlips, defTarget) / defTarget) * 0.5 +
            (Math.min(this.countersLanded, cntTarget) / cntTarget) * 0.5) *
            100,
        ),
      );
      return {
        trialId: this.def.id,
        title: this.def.title,
        primaryLabel: `Blocks/Slips ${this.blocksAndSlips}/${defTarget} · Counters ${this.countersLanded}/${cntTarget}`,
        progressPct: pct,
        score,
        passed,
        failed: this.failed || (this.completed && !passed),
        medal,
        detailLine: 'Hold Space to Guard or tap Q/E to Slip & Counter',
      };
    }

    // survival_trial
    const survived = !this.failed && this.elapsedSec >= this.def.durationSec - 0.5;
    const passed = !this.failed && (survived || this.totalDamageDealt >= 180) && this.totalDamageDealt >= 60;
    const medal: ChallengeMedal = !passed
      ? 'none'
      : this.totalDamageDealt >= 130 && this.playerKnockdownsTaken === 0
        ? 'gold'
        : this.totalDamageDealt >= 90
          ? 'silver'
          : 'bronze';
    const score = Math.round(this.elapsedSec * 12 + this.totalDamageDealt * 4 - this.playerKnockdownsTaken * 100);
    return {
      trialId: this.def.id,
      title: this.def.title,
      primaryLabel: `Survival ${Math.min(this.def.durationSec, Math.floor(this.elapsedSec))}s/${this.def.durationSec}s · DMG ${Math.round(this.totalDamageDealt)}/60`,
      progressPct: Math.min(100, Math.round((this.elapsedSec / this.def.durationSec) * 100)),
      score: Math.max(0, score),
      passed,
      failed: this.failed || (this.completed && !passed),
      medal,
      detailLine: `Knockdowns Taken: ${this.playerKnockdownsTaken} · Gold: 130+ DMG, 0 KDs`,
    };
  }
}

// ---------------------------------------------------------------------------
// Practice Training Telemetry Tracker
// ---------------------------------------------------------------------------

export interface PracticeTelemetry {
  drillMode: PracticeDrillMode;
  headHits: number;
  bodyHits: number;
  blocks: number;
  slips: number;
  counters: number;
  guardBreaks: number;
  maxCombo: number;
  coachingTip: string;
}

export class PracticeTracker {
  private drillMode: PracticeDrillMode;
  private headHits = 0;
  private bodyHits = 0;
  private blocks = 0;
  private slips = 0;
  private counters = 0;
  private guardBreaks = 0;
  private maxCombo = 0;

  constructor(drillMode: PracticeDrillMode = 'free_spar') {
    this.drillMode = drillMode;
  }

  public reset(drillMode?: PracticeDrillMode): void {
    if (drillMode) this.drillMode = drillMode;
    this.headHits = 0;
    this.bodyHits = 0;
    this.blocks = 0;
    this.slips = 0;
    this.counters = 0;
    this.guardBreaks = 0;
    this.maxCombo = 0;
  }

  public update(events: CombatTickEvents): PracticeTelemetry {
    for (const hit of events.hits) {
      if (hit.attackerSlot === 1 && !hit.blocked) {
        if (hit.zone === 'body') this.bodyHits += 1;
        else this.headHits += 1;
        if (hit.counter) this.counters += 1;
        if (hit.comboCount > this.maxCombo) this.maxCombo = hit.comboCount;
      } else if (hit.defenderSlot === 1 && hit.blocked) {
        this.blocks += 1;
      }
    }
    for (const d of events.dodgedStrikes) {
      if (d.defenderSlot === 1) this.slips += 1;
    }
    for (const gb of events.guardBreaks) {
      if (gb.attackerSlot === 1) this.guardBreaks += 1;
    }
    return this.getSnapshot();
  }

  public getSnapshot(): PracticeTelemetry {
    const tips: Record<PracticeDrillMode, string> = {
      free_spar: 'Mix J/K head jabs with U body hooks to sap stamina, then Q/E slip to counter.',
      stationary: 'Heavy-bag drill: Chain J → K → U (Body) → I (Uppercut) and watch stamina.',
      guard_drill: 'Hold Guard to absorb strikes, then crack the opponent shell with Body Hooks (U).',
      dodge_drill: 'Tap Q or E right as the rival winds up to trigger a golden Counter Window.',
      counter_drill: 'Slip an incoming hook (Q/E) and immediately fire Cross (K) or Uppercut (I).',
    };
    return {
      drillMode: this.drillMode,
      headHits: this.headHits,
      bodyHits: this.bodyHits,
      blocks: this.blocks,
      slips: this.slips,
      counters: this.counters,
      guardBreaks: this.guardBreaks,
      maxCombo: this.maxCombo,
      coachingTip: tips[this.drillMode],
    };
  }
}
