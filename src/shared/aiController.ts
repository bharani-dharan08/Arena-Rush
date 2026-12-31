import type { DodgeDirection, FighterActionState, PunchType } from './protocol.ts';
import type { InternalFighter } from './combatEngine.ts';

export type AiDifficulty = 'easy' | 'medium' | 'hard' | 'brutal' | 'critical';
export type AiPersonality = 'balanced' | 'pressure' | 'defensive' | 'counter';
export type PracticeDrillMode =
  | 'free_spar'
  | 'stationary'
  | 'guard_drill'
  | 'dodge_drill'
  | 'counter_drill';

export type AiTacticalState =
  | 'approach'
  | 'pressure'
  | 'circle'
  | 'bait'
  | 'counter'
  | 'recover'
  | 'shell';

export interface AiDifficultyProfile {
  id: AiDifficulty;
  label: string;
  tagline: string;
  /** Minimum delay (seconds) before reacting to an opponent's strike startup. Never 0ms. */
  reactionDelaySec: number;
  /** Cadence between tactical footwork/offense evaluations. */
  decisionIntervalSec: number;
  /** How strictly AI maintains optimal range (0..1). */
  spacingDiscipline: number;
  /** Minimum stamina reserve before disengaging to recover. */
  staminaReserve: number;
  /** Chance to raise guard in time once reaction timer finishes. */
  blockAccuracy: number;
  /** Chance to execute a timed slip dodge instead of a passive block. */
  slipRate: number;
  /** Maximum consecutive combo length AI will queue cleanly. */
  comboMaxLength: number;
  /** Probability to immediately punish a counter window or opponent whiff. */
  counterPunishRate: number;
  /** Weight of rolling opponent pattern recognition (0..1). */
  adaptationStrength: number;
  /** Base offensive initiative when in range. */
  aggressionBase: number;
}

/**
 * Five genuine, fair AI difficulty tiers.
 * Notice: ZERO hidden damage multipliers, ZERO extra HP, ZERO infinite stamina,
 * and ZERO frame-1 instant reactions. Difficulty scales strictly via realistic
 * reaction time, spacing discipline, stamina conservation, defense, combos, and reads.
 */
export const AI_DIFFICULTY_PROFILES: Record<AiDifficulty, AiDifficultyProfile> = {
  easy: {
    id: 'easy',
    label: 'Easy',
    tagline: 'Telegraphed rhythm, loose guard, high stamina burn.',
    reactionDelaySec: 0.42,
    decisionIntervalSec: 0.48,
    spacingDiscipline: 0.45,
    staminaReserve: 12,
    blockAccuracy: 0.28,
    slipRate: 0.05,
    comboMaxLength: 1,
    counterPunishRate: 0.2,
    adaptationStrength: 0.0,
    aggressionBase: 0.34,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    tagline: 'Solid fundamentals, 2-piece combos, basic blocking.',
    reactionDelaySec: 0.27,
    decisionIntervalSec: 0.34,
    spacingDiscipline: 0.65,
    staminaReserve: 20,
    blockAccuracy: 0.52,
    slipRate: 0.16,
    comboMaxLength: 2,
    counterPunishRate: 0.48,
    adaptationStrength: 0.22,
    aggressionBase: 0.48,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    tagline: 'Sharp ring control, timed slips, body-head mixups.',
    reactionDelaySec: 0.18,
    decisionIntervalSec: 0.24,
    spacingDiscipline: 0.8,
    staminaReserve: 26,
    blockAccuracy: 0.72,
    slipRate: 0.34,
    comboMaxLength: 3,
    counterPunishRate: 0.72,
    adaptationStrength: 0.56,
    aggressionBase: 0.58,
  },
  brutal: {
    id: 'brutal',
    label: 'Brutal',
    tagline: 'Relentless reads, counter-traps, elite stamina management.',
    reactionDelaySec: 0.12,
    decisionIntervalSec: 0.18,
    spacingDiscipline: 0.9,
    staminaReserve: 31,
    blockAccuracy: 0.84,
    slipRate: 0.48,
    comboMaxLength: 3,
    counterPunishRate: 0.86,
    adaptationStrength: 0.82,
    aggressionBase: 0.66,
  },
  critical: {
    id: 'critical',
    label: 'Critical',
    tagline: 'Championship-caliber tactical IQ and live pattern adaptation.',
    reactionDelaySec: 0.085,
    decisionIntervalSec: 0.14,
    spacingDiscipline: 0.96,
    staminaReserve: 35,
    blockAccuracy: 0.91,
    slipRate: 0.58,
    comboMaxLength: 4,
    counterPunishRate: 0.94,
    adaptationStrength: 1.0,
    aggressionBase: 0.72,
  },
};

export interface AiPersonalityProfile {
  id: AiPersonality;
  label: string;
  description: string;
  idealDistOffset: number;
  aggressionDelta: number;
  slipBias: number;
  guardBias: number;
  bodyShotBias: number;
  preferredOpeners: PunchType[];
}

export const AI_PERSONALITY_PROFILES: Record<AiPersonality, AiPersonalityProfile> = {
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: 'Adaptable all-rounder mixing sharp jabs, crosses, and body hooks.',
    idealDistOffset: 0.0,
    aggressionDelta: 0.0,
    slipBias: 0.0,
    guardBias: 0.0,
    bodyShotBias: 0.28,
    preferredOpeners: ['jab', 'cross', 'hook_l', 'hook_r'],
  },
  pressure: {
    id: 'pressure',
    label: 'Pressure',
    description: 'Walks opponents down, cuts off the ring, and works the body inside.',
    idealDistOffset: -0.22,
    aggressionDelta: 0.18,
    slipBias: -0.06,
    guardBias: -0.05,
    bodyShotBias: 0.46,
    preferredOpeners: ['hook_r', 'hook_l', 'cross', 'uppercut'],
  },
  defensive: {
    id: 'defensive',
    label: 'Defensive',
    description: 'High-shell technician controlling distance with crisp jabs and tight guard.',
    idealDistOffset: 0.2,
    aggressionDelta: -0.14,
    slipBias: 0.05,
    guardBias: 0.18,
    bodyShotBias: 0.2,
    preferredOpeners: ['jab', 'jab', 'cross', 'hook_l'],
  },
  counter: {
    id: 'counter',
    label: 'Counter-Puncher',
    description: 'Baits entries at mid-range, slips wide shots, and fires explosive counters.',
    idealDistOffset: 0.11,
    aggressionDelta: -0.05,
    slipBias: 0.2,
    guardBias: -0.04,
    bodyShotBias: 0.3,
    preferredOpeners: ['jab', 'cross', 'uppercut', 'hook_l'],
  },
};

export interface AiControllerConfig {
  difficulty: AiDifficulty;
  personality?: AiPersonality;
  drillMode?: PracticeDrillMode;
}

export interface AiCommand {
  moveX: number;
  moveZ: number;
  guard: boolean;
  punch: PunchType | null;
  dodge: DodgeDirection | null;
}

interface ObservedOpponentAction {
  kind: 'head_punch' | 'body_punch' | 'guard' | 'dodge_l' | 'dodge_r';
}

export interface AiDebugSnapshot {
  difficulty: AiDifficulty;
  personality: AiPersonality;
  drillMode: PracticeDrillMode;
  tacticalState: AiTacticalState;
  observedSamples: number;
  playerGuardRate: number;
  playerHeadSpamRate: number;
  preferredDodgeRead: DodgeDirection | null;
}

export function mapArchetypePolicyToPersonality(
  policy: 'brawler' | 'outboxer' | 'slugger' | 'counter',
): AiPersonality {
  switch (policy) {
    case 'brawler':
      return 'pressure';
    case 'slugger':
      return 'pressure';
    case 'outboxer':
      return 'defensive';
    case 'counter':
      return 'counter';
    default:
      return 'balanced';
  }
}

export function legacyNumberToDifficulty(value: number): AiDifficulty {
  if (value <= 0.35) return 'easy';
  if (value <= 0.58) return 'medium';
  if (value <= 0.76) return 'hard';
  if (value <= 0.9) return 'brutal';
  return 'critical';
}

/**
 * Deterministic, fair FSM + Utility boxing AI with reaction latency and live pattern recognition.
 */
export class CombatAiController {
  private decisionTimer = 0.2;
  private guardTimer = 0;
  private comboQueue: PunchType[] = [];
  private comboStepDelay = 0;
  private intentX = 0;
  private intentZ = 0;
  private strafeDir: 1 | -1 = 1;
  private tacticalState: AiTacticalState = 'approach';

  // Realistic human-like reaction queue for opponent attacks
  private pendingThreatPunch: PunchType | null = null;
  private threatReactionTimer = 0;
  private reactedToCurrentSwing = false;
  private lastOppAction: FighterActionState = 'idle';

  // Rolling opponent pattern tracker (last 12 observed actions)
  private history: ObservedOpponentAction[] = [];
  private guardObservationCooldown = 0;
  private drillTimer = 0.8;
  private drillCycle = 0;
  private prngState = 1337;

  private lastConfig: Required<AiControllerConfig> = {
    difficulty: 'medium',
    personality: 'balanced',
    drillMode: 'free_spar',
  };

  constructor(seed = 1337) {
    this.prngState = seed >>> 0 || 1337;
  }

  public reset(seed = 1337): void {
    this.decisionTimer = 0.2;
    this.guardTimer = 0;
    this.comboQueue = [];
    this.comboStepDelay = 0;
    this.intentX = 0;
    this.intentZ = 0;
    this.strafeDir = 1;
    this.tacticalState = 'approach';
    this.pendingThreatPunch = null;
    this.threatReactionTimer = 0;
    this.reactedToCurrentSwing = false;
    this.lastOppAction = 'idle';
    this.history = [];
    this.guardObservationCooldown = 0;
    this.drillTimer = 0.8;
    this.drillCycle = 0;
    this.prngState = seed >>> 0 || 1337;
  }

  private nextRand(): number {
    // Mulberry32-style deterministic step so AI tests are 100% reproducible
    let t = (this.prngState += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private recordObservation(kind: ObservedOpponentAction['kind']): void {
    this.history.push({ kind });
    if (this.history.length > 12) {
      this.history.shift();
    }
  }

  private getPatternReads(): {
    guardRate: number;
    headSpamRate: number;
    dodgeLeftRate: number;
    dodgeRightRate: number;
  } {
    const n = this.history.length;
    if (n === 0) {
      return { guardRate: 0, headSpamRate: 0, dodgeLeftRate: 0, dodgeRightRate: 0 };
    }
    let guards = 0;
    let head = 0;
    let dodgeL = 0;
    let dodgeR = 0;
    for (const item of this.history) {
      if (item.kind === 'guard') guards += 1;
      else if (item.kind === 'head_punch') head += 1;
      else if (item.kind === 'dodge_l') dodgeL += 1;
      else if (item.kind === 'dodge_r') dodgeR += 1;
    }
    return {
      guardRate: guards / n,
      headSpamRate: head / n,
      dodgeLeftRate: dodgeL / n,
      dodgeRightRate: dodgeR / n,
    };
  }

  public getDebugState(): AiDebugSnapshot {
    const reads = this.getPatternReads();
    let preferredDodgeRead: DodgeDirection | null = null;
    if (reads.dodgeLeftRate >= 0.3 && reads.dodgeLeftRate > reads.dodgeRightRate) {
      preferredDodgeRead = 'left';
    } else if (reads.dodgeRightRate >= 0.3 && reads.dodgeRightRate > reads.dodgeLeftRate) {
      preferredDodgeRead = 'right';
    }
    return {
      difficulty: this.lastConfig.difficulty,
      personality: this.lastConfig.personality,
      drillMode: this.lastConfig.drillMode,
      tacticalState: this.tacticalState,
      observedSamples: this.history.length,
      playerGuardRate: Number(reads.guardRate.toFixed(2)),
      playerHeadSpamRate: Number(reads.headSpamRate.toFixed(2)),
      preferredDodgeRead,
    };
  }

  public evaluate(
    dt: number,
    ai: InternalFighter,
    opp: InternalFighter,
    config: AiControllerConfig,
  ): AiCommand {
    const personality =
      config.personality ?? mapArchetypePolicyToPersonality(ai.archetype.aiPolicy);
    const drillMode = config.drillMode ?? 'free_spar';
    this.lastConfig = {
      difficulty: config.difficulty,
      personality,
      drillMode,
    };

    const cmd: AiCommand = {
      moveX: 0,
      moveZ: 0,
      guard: false,
      punch: null,
      dodge: null,
    };

    if (ai.action === 'knockdown' || ai.action === 'ko' || ai.action === 'victory') {
      this.comboQueue = [];
      return cmd;
    }

    const dx = opp.x - ai.x;
    const dz = opp.z - ai.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const sideX = -dirZ;
    const sideZ = dirX;

    // 1. Practice Drill Modes (deterministic training partners)
    if (drillMode !== 'free_spar') {
      return this.evaluatePracticeDrill(dt, ai, opp, drillMode, dist, dirX, dirZ, sideX, sideZ);
    }

    const diff = AI_DIFFICULTY_PROFILES[config.difficulty];
    const pers = AI_PERSONALITY_PROFILES[personality];

    this.decisionTimer -= dt;
    this.guardTimer = Math.max(0, this.guardTimer - dt);
    this.comboStepDelay = Math.max(0, this.comboStepDelay - dt);
    this.guardObservationCooldown = Math.max(0, this.guardObservationCooldown - dt);

    // 2. Observe opponent actions for fair pattern recognition
    this.observeOpponent(opp);
    const reads = this.getPatternReads();
    const adapt = diff.adaptationStrength;

    // 3. Realistic delayed defensive reaction to incoming strikes
    const oppThreatening =
      (opp.action === 'windup' || opp.action === 'active') && dist < 1.92;

    if (oppThreatening) {
      if (!this.pendingThreatPunch && !this.reactedToCurrentSwing) {
        this.pendingThreatPunch = opp.activePunch ?? 'jab';
        // Slight jitter around configured reaction latency
        const jitter = (this.nextRand() - 0.5) * 0.04;
        // Pattern adaptation trims up to 18% off reaction time when opponent spams head shots
        const patternAnticipation =
          reads.headSpamRate > 0.45 && this.pendingThreatPunch !== 'hook_r'
            ? 1 - 0.18 * adapt
            : 1.0;
        this.threatReactionTimer = Math.max(
          0.06,
          (diff.reactionDelaySec + jitter) * patternAnticipation,
        );
      } else if (this.pendingThreatPunch && !this.reactedToCurrentSwing) {
        this.threatReactionTimer -= dt;
        if (this.threatReactionTimer <= 0) {
          this.reactedToCurrentSwing = true;
          this.pendingThreatPunch = null;
          const roll = this.nextRand();

          const effectiveSlipRate = Math.max(
            0,
            Math.min(
              0.8,
              diff.slipRate +
                pers.slipBias +
                (reads.headSpamRate > 0.5 ? 0.12 * adapt : 0),
            ),
          );
          const effectiveBlockRate = Math.max(
            0.1,
            Math.min(0.95, diff.blockAccuracy + pers.guardBias),
          );

          const busy =
            ai.action === 'windup' || ai.action === 'active' || ai.action === 'hitstun';

          if (!busy) {
            if (roll < effectiveSlipRate && ai.stamina >= Math.max(16, diff.staminaReserve * 0.65)) {
              // Slip perpendicular to opponent strike
              const dodgeDir: DodgeDirection = this.nextRand() < 0.5 ? 'left' : 'right';
              cmd.dodge = dodgeDir;
              this.tacticalState = 'counter';
              this.comboQueue = [];
              return cmd;
            } else if (roll < effectiveSlipRate + effectiveBlockRate && ai.guardMeter > 20) {
              this.guardTimer = 0.36 + this.nextRand() * 0.16;
              this.tacticalState = 'shell';
            }
          }
        }
      }
    } else {
      this.pendingThreatPunch = null;
      this.reactedToCurrentSwing = false;
    }

    // Maintain active guard shell while guardTimer is live
    cmd.guard = this.guardTimer > 0 && ai.guardMeter > 14 && ai.counterWindow <= 0;

    // 4. Immediate counter-window punish (if AI earned a genuine slip/counter window!)
    if (
      ai.counterWindow > 0 &&
      dist <= 1.7 &&
      !ai.exhausted &&
      ai.action !== 'windup' &&
      ai.action !== 'active' &&
      ai.action !== 'dodge_l' &&
      ai.action !== 'dodge_r'
    ) {
      if (this.nextRand() < diff.counterPunishRate) {
        this.tacticalState = 'counter';
        this.guardTimer = 0;
        cmd.guard = false;
        cmd.punch = dist < 1.38 && ai.stamina >= 26 ? 'uppercut' : 'cross';
        if (diff.comboMaxLength >= 2 && ai.stamina >= 44) {
          this.comboQueue = [dist < 1.42 ? 'hook_r' : 'hook_l'];
          this.comboStepDelay = 0.24;
        }
        cmd.moveX = dirX * 0.5;
        cmd.moveZ = dirZ * 0.5;
        return cmd;
      }
    }

    // 5. Execute queued combo follow-up if fighter returned to free state
    if (
      this.comboQueue.length > 0 &&
      this.comboStepDelay <= 0 &&
      (ai.action === 'idle' || ai.action === 'moving') &&
      !ai.exhausted &&
      ai.stamina >= diff.staminaReserve * 0.7 &&
      dist <= 1.72 &&
      opp.action !== 'knockdown'
    ) {
      const nextPunch = this.comboQueue.shift() ?? null;
      if (nextPunch) {
        cmd.punch = nextPunch;
        this.comboStepDelay = 0.22;
        cmd.moveX = dirX * 0.45;
        cmd.moveZ = dirZ * 0.45;
        return cmd;
      }
    }

    // 6. FSM Tactical State & Footwork Evaluation
    if (this.decisionTimer <= 0) {
      const baseIdeal =
        (ai.archetype.reachMultiplier >= 1.02 ? 1.48 : 1.38) + pers.idealDistOffset;
      const distSlack = 0.44 * (1 - diff.spacingDiscipline) + 0.14;

      if (this.nextRand() < 0.35) {
        this.strafeDir = this.strafeDir === 1 ? -1 : 1;
      }

      if (ai.exhausted || ai.stamina < diff.staminaReserve) {
        this.tacticalState = 'recover';
        this.comboQueue = [];
        this.intentX = -dirX * 0.8 + sideX * this.strafeDir * 0.6;
        this.intentZ = -dirZ * 0.8 + sideZ * this.strafeDir * 0.6;
        this.decisionTimer = diff.decisionIntervalSec * 1.15;
      } else if (dist > baseIdeal + distSlack) {
        this.tacticalState = 'approach';
        const angleMix = 0.28 * diff.spacingDiscipline;
        this.intentX = dirX * 0.92 + sideX * this.strafeDir * angleMix;
        this.intentZ = dirZ * 0.92 + sideZ * this.strafeDir * angleMix;
        this.decisionTimer = diff.decisionIntervalSec * 0.9;
      } else if (dist < baseIdeal - distSlack) {
        this.tacticalState = personality === 'pressure' ? 'pressure' : 'circle';
        const retreatWeight = personality === 'pressure' ? 0.15 : 0.55;
        this.intentX = -dirX * retreatWeight + sideX * this.strafeDir * 0.75;
        this.intentZ = -dirZ * retreatWeight + sideZ * this.strafeDir * 0.75;
        this.decisionTimer = diff.decisionIntervalSec;
      } else {
        this.tacticalState =
          personality === 'counter' && this.nextRand() < 0.45
            ? 'bait'
            : personality === 'pressure'
              ? 'pressure'
              : 'circle';
        const pressBias = this.tacticalState === 'pressure' ? 0.35 : this.tacticalState === 'bait' ? -0.18 : 0.08;
        this.intentX = dirX * pressBias + sideX * this.strafeDir * 0.72;
        this.intentZ = dirZ * pressBias + sideZ * this.strafeDir * 0.72;
        this.decisionTimer = diff.decisionIntervalSec;
      }

      // 7. Utility-driven Offensive Strike & Combo Selection
      const oppVulnerable = opp.action === 'recovery' || opp.exhausted || opp.action === 'hitstun';
      const inStrikeRange = dist <= 1.72 * ai.archetype.reachMultiplier;
      const canAttack =
        inStrikeRange &&
        !ai.exhausted &&
        !cmd.guard &&
        ai.stamina >= diff.staminaReserve &&
        opp.action !== 'knockdown';

      if (canAttack) {
        let attackScore = diff.aggressionBase + pers.aggressionDelta;
        if (oppVulnerable) attackScore += 0.3 * diff.counterPunishRate;
        if (this.tacticalState === 'bait') attackScore -= 0.18;
        if (this.tacticalState === 'pressure') attackScore += 0.14;
        if (opp.guarding && reads.guardRate > 0.35) attackScore += 0.12 * adapt;

        if (this.nextRand() < Math.max(0.12, Math.min(0.95, attackScore))) {
          const combo = this.buildCombo(dist, ai, opp, diff, pers, reads);
          cmd.punch = combo[0] ?? 'jab';
          this.comboQueue = combo.slice(1);
          this.comboStepDelay = 0.22;
        }
      }
    }

    cmd.moveX = this.intentX;
    cmd.moveZ = this.intentZ;
    return cmd;
  }

  private buildCombo(
    dist: number,
    ai: InternalFighter,
    opp: InternalFighter,
    diff: AiDifficultyProfile,
    pers: AiPersonalityProfile,
    reads: ReturnType<CombatAiController['getPatternReads']>,
  ): PunchType[] {
    const adapt = diff.adaptationStrength;
    const targetGuardBreak =
      (opp.guarding || reads.guardRate > 0.35) && this.nextRand() < 0.45 + 0.45 * adapt;

    // Pick smart opener based on distance, guard read, and personality
    let opener: PunchType = 'jab';
    if (dist > 1.54) {
      opener = this.nextRand() < 0.62 ? 'jab' : 'cross';
    } else if (targetGuardBreak && dist < 1.48 && ai.stamina >= 32) {
      // Body hooks & uppercuts shatter high-guard campers and drain stamina
      opener = this.nextRand() < 0.65 ? 'hook_r' : 'uppercut';
    } else if (dist < 1.38 && this.nextRand() < pers.bodyShotBias + 0.15 * adapt) {
      opener = 'hook_r';
    } else if (
      (reads.dodgeLeftRate > 0.35 || reads.dodgeRightRate > 0.35) &&
      adapt > 0.4 &&
      dist < 1.5
    ) {
      // Wide hook catches predictable lateral slippers
      opener = reads.dodgeLeftRate > reads.dodgeRightRate ? 'hook_l' : 'hook_r';
    } else {
      const idx = Math.floor(this.nextRand() * pers.preferredOpeners.length);
      opener = pers.preferredOpeners[idx] ?? 'jab';
    }

    const combo: PunchType[] = [opener];
    const maxLen =
      ai.stamina > 68
        ? diff.comboMaxLength
        : ai.stamina > 46
          ? Math.min(2, diff.comboMaxLength)
          : 1;

    if (maxLen >= 2 && this.nextRand() < 0.58 + 0.25 * diff.spacingDiscipline) {
      if (opener === 'jab') {
        combo.push(dist < 1.44 && this.nextRand() < pers.bodyShotBias ? 'hook_r' : 'cross');
      } else if (opener === 'cross') {
        combo.push(this.nextRand() < 0.55 ? 'hook_l' : 'hook_r');
      } else if (opener === 'hook_r') {
        combo.push(this.nextRand() < 0.5 ? 'hook_l' : 'uppercut');
      } else {
        combo.push('cross');
      }
    }

    if (maxLen >= 3 && dist < 1.5 && this.nextRand() < 0.45 * diff.spacingDiscipline) {
      const last = combo[combo.length - 1];
      combo.push(last === 'hook_r' ? 'uppercut' : targetGuardBreak ? 'hook_r' : 'hook_l');
    }

    if (maxLen >= 4 && dist < 1.44 && ai.stamina > 78 && this.nextRand() < 0.32) {
      combo.push('uppercut');
    }

    return combo;
  }

  private observeOpponent(opp: InternalFighter): void {
    if (opp.action !== this.lastOppAction) {
      if (opp.action === 'windup' && opp.activePunch) {
        this.recordObservation(opp.activePunch === 'hook_r' ? 'body_punch' : 'head_punch');
      } else if (opp.action === 'dodge_l') {
        this.recordObservation('dodge_l');
      } else if (opp.action === 'dodge_r') {
        this.recordObservation('dodge_r');
      }
      this.lastOppAction = opp.action;
    }
    if (opp.guarding && this.guardObservationCooldown <= 0) {
      this.recordObservation('guard');
      this.guardObservationCooldown = 1.1;
    }
  }

  private evaluatePracticeDrill(
    dt: number,
    ai: InternalFighter,
    opp: InternalFighter,
    drillMode: PracticeDrillMode,
    dist: number,
    dirX: number,
    dirZ: number,
    sideX: number,
    sideZ: number,
  ): AiCommand {
    const cmd: AiCommand = {
      moveX: 0,
      moveZ: 0,
      guard: false,
      punch: null,
      dodge: null,
    };

    this.drillTimer -= dt;

    if (drillMode === 'stationary') {
      this.tacticalState = 'shell';
      // Gently stay in center ring so player can work combos & head/body hit zones
      if (dist > 2.2) {
        cmd.moveX = dirX * 0.45;
        cmd.moveZ = dirZ * 0.45;
      }
      return cmd;
    }

    // Approach into clean drill range for active drills
    if (dist > 1.56) {
      cmd.moveX = dirX * 0.8;
      cmd.moveZ = dirZ * 0.8;
    } else if (dist < 1.18) {
      cmd.moveX = -dirX * 0.4 + sideX * 0.3;
      cmd.moveZ = -dirZ * 0.4 + sideZ * 0.3;
    }

    if (drillMode === 'guard_drill') {
      this.tacticalState = 'shell';
      // Alternates holding guard (for player guard-break practice) and throwing steady jabs/crosses
      cmd.guard = this.drillTimer > 0.35;
      if (this.drillTimer <= 0 && dist <= 1.68 && opp.action !== 'knockdown') {
        cmd.guard = false;
        cmd.punch = this.drillCycle % 2 === 0 ? 'jab' : 'cross';
        this.drillCycle += 1;
        this.drillTimer = 1.55;
      }
      return cmd;
    }

    if (drillMode === 'dodge_drill') {
      this.tacticalState = 'pressure';
      if (this.drillTimer <= 0 && dist <= 1.66 && opp.action !== 'knockdown') {
        const sequence: PunchType[] = ['cross', 'hook_l', 'hook_r', 'uppercut'];
        cmd.punch = sequence[this.drillCycle % sequence.length];
        this.drillCycle += 1;
        this.drillTimer = 1.4;
      }
      return cmd;
    }

    // counter_drill: Throws clean heavy openings then pauses so player can slip & counter-strike
    this.tacticalState = 'bait';
    if (this.drillTimer <= 0 && dist <= 1.62 && opp.action !== 'knockdown') {
      const sequence: PunchType[] = ['hook_l', 'cross', 'uppercut'];
      cmd.punch = sequence[this.drillCycle % sequence.length];
      this.drillCycle += 1;
      this.drillTimer = 1.85;
    }
    return cmd;
  }
}
