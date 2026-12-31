import { getFighterById, type FighterArchetype } from './catalog.ts';
import {
  CombatAiController,
  legacyNumberToDifficulty,
  type AiControllerConfig,
  type AiDebugSnapshot,
  type AiDifficulty,
} from './aiController.ts';
import type {
  ConfirmedHitEvent,
  DodgeDirection,
  FighterActionState,
  FighterId,
  FighterRuntimeSnapshot,
  KnockdownEvent,
  MatchPhase,
  MatchStateSnapshot,
  PunchType,
} from './protocol.ts';

export const RING_HALF_SIZE = 3.1;
export const MIN_FIGHTER_SEPARATION = 0.88;
export const MAX_KNOCKDOWNS_FOR_TKO = 3;

export interface PunchSpec {
  type: PunchType;
  startupSec: number;
  activeSec: number;
  recoverySec: number;
  staminaCost: number;
  damage: number;
  chipDamage: number;
  guardDamage: number;
  reach: number;
  coneCos: number;
  zone: 'head' | 'body';
  knockback: number;
  hitstunSec: number;
  hitstopSec: number;
  weight: 'light' | 'medium' | 'heavy';
  requiresNonExhausted: boolean;
}

export const PUNCH_SPECS: Record<PunchType, PunchSpec> = {
  jab: {
    type: 'jab',
    startupSec: 0.11,
    activeSec: 0.08,
    recoverySec: 0.15,
    staminaCost: 7,
    damage: 7,
    chipDamage: 1.5,
    guardDamage: 8,
    reach: 1.62,
    coneCos: 0.65,
    zone: 'head',
    knockback: 0.28,
    hitstunSec: 0.16,
    hitstopSec: 0.03,
    weight: 'light',
    requiresNonExhausted: false,
  },
  cross: {
    type: 'cross',
    startupSec: 0.16,
    activeSec: 0.1,
    recoverySec: 0.22,
    staminaCost: 13,
    damage: 13,
    chipDamage: 3,
    guardDamage: 16,
    reach: 1.72,
    coneCos: 0.62,
    zone: 'head',
    knockback: 0.45,
    hitstunSec: 0.24,
    hitstopSec: 0.048,
    weight: 'medium',
    requiresNonExhausted: false,
  },
  hook_l: {
    type: 'hook_l',
    startupSec: 0.21,
    activeSec: 0.11,
    recoverySec: 0.27,
    staminaCost: 17,
    damage: 16,
    chipDamage: 4,
    guardDamage: 24,
    reach: 1.48,
    coneCos: 0.48,
    zone: 'head',
    knockback: 0.56,
    hitstunSec: 0.3,
    hitstopSec: 0.062,
    weight: 'heavy',
    requiresNonExhausted: true,
  },
  hook_r: {
    type: 'hook_r',
    startupSec: 0.22,
    activeSec: 0.11,
    recoverySec: 0.28,
    staminaCost: 18,
    damage: 17,
    chipDamage: 4.5,
    guardDamage: 26,
    reach: 1.48,
    coneCos: 0.48,
    zone: 'body',
    knockback: 0.58,
    hitstunSec: 0.3,
    hitstopSec: 0.065,
    weight: 'heavy',
    requiresNonExhausted: true,
  },
  uppercut: {
    type: 'uppercut',
    startupSec: 0.25,
    activeSec: 0.12,
    recoverySec: 0.34,
    staminaCost: 22,
    damage: 21,
    chipDamage: 5,
    guardDamage: 34,
    reach: 1.38,
    coneCos: 0.55,
    zone: 'head',
    knockback: 0.68,
    hitstunSec: 0.36,
    hitstopSec: 0.075,
    weight: 'heavy',
    requiresNonExhausted: true,
  },
};

export interface FighterInputState {
  moveX: number;
  moveZ: number;
  guard: boolean;
  bufferedPunch: PunchType | null;
  bufferedPunchTimer: number;
  bufferedDodge: DodgeDirection | null;
  bufferedDodgeTimer: number;
  lastMoveInputTime: number;
}

export interface InternalFighter extends FighterRuntimeSnapshot {
  archetype: FighterArchetype;
  exhaustedTimer: number;
  comboDecayTimer: number;
  hasHitCurrentSwing: boolean;
  dodgeInvulnTimer: number;
  dodgeDirX: number;
  dodgeDirZ: number;
  input: FighterInputState;
}

export interface CombatTickEvents {
  hits: ConfirmedHitEvent[];
  knockdowns: KnockdownEvent[];
  dodgedStrikes: Array<{
    defenderSlot: 1 | 2;
    attackerSlot: 1 | 2;
    punch: PunchType;
  }>;
  guardBreaks: Array<{
    attackerSlot: 1 | 2;
    defenderSlot: 1 | 2;
    punch: PunchType;
  }>;
  roundEnded: { round: number; nextRound: number } | null;
  matchCompleted: {
    winnerSlot: 1 | 2 | null;
    winReason: 'ko' | 'tko' | 'decision' | 'forfeit' | 'draw';
  } | null;
  countdownTick: number | null;
}

export interface MatchConfig {
  matchId: string;
  rounds: number;
  roundDurationSec: number;
  p1: { fighterId: FighterId; gloveId: string; displayName: string };
  p2: { fighterId: FighterId; gloveId: string; displayName: string };
  skipCountdown?: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createFighter(
  slot: 1 | 2,
  fighterId: FighterId,
  gloveId: string,
  displayName: string,
): InternalFighter {
  const archetype = getFighterById(fighterId);
  const startX = slot === 1 ? -1.45 : 1.45;
  const startYaw = slot === 1 ? Math.PI / 2 : -Math.PI / 2;
  const maxStamina = Math.round(100 * archetype.staminaMultiplier);

  return {
    slot,
    fighterId,
    gloveId,
    displayName,
    archetype,
    x: startX,
    z: 0,
    vx: 0,
    vz: 0,
    yaw: startYaw,
    hp: 100,
    maxHp: 100,
    stamina: maxStamina,
    maxStamina,
    guardMeter: 100,
    exhausted: false,
    guarding: false,
    action: 'idle',
    activePunch: null,
    actionTimer: 0,
    actionDuration: 0,
    counterWindow: 0,
    comboCount: 0,
    knockdowns: 0,
    knockdownCount: 0,
    damageDealt: 0,
    hitsLanded: 0,
    hitsThrown: 0,
    hitFlash: 0,
    exhaustedTimer: 0,
    comboDecayTimer: 0,
    hasHitCurrentSwing: false,
    dodgeInvulnTimer: 0,
    dodgeDirX: 0,
    dodgeDirZ: 0,
    input: {
      moveX: 0,
      moveZ: 0,
      guard: false,
      bufferedPunch: null,
      bufferedPunchTimer: 0,
      bufferedDodge: null,
      bufferedDodgeTimer: 0,
      lastMoveInputTime: 0,
    },
  };
}

export class BoxingSimulation {
  public matchId: string;
  public tick = 0;
  public phase: MatchPhase;
  public round = 1;
  public maxRounds: number;
  public roundDurationSec: number;
  public roundTimer: number;
  public countdownTimer: number;
  public roundBreakTimer = 0;
  public koSlowmoTimer = 0;
  public hitstopTimer = 0;
  public elapsedMatchSec = 0;
  public winnerSlot: 1 | 2 | null = null;
  public winReason: 'ko' | 'tko' | 'decision' | 'forfeit' | 'draw' | null = null;
  public fighters: [InternalFighter, InternalFighter];

  private lastAnnouncedCountdown = -1;
  private aiControllers: [CombatAiController, CombatAiController];

  constructor(config: MatchConfig) {
    this.matchId = config.matchId;
    this.maxRounds = clamp(Math.round(config.rounds), 1, 3);
    this.roundDurationSec = clamp(Math.round(config.roundDurationSec), 30, 180);
    this.roundTimer = this.roundDurationSec;
    this.phase = config.skipCountdown ? 'fighting' : 'countdown';
    this.countdownTimer = config.skipCountdown ? 0 : 3.0;
    this.fighters = [
      createFighter(1, config.p1.fighterId, config.p1.gloveId, config.p1.displayName),
      createFighter(2, config.p2.fighterId, config.p2.gloveId, config.p2.displayName),
    ];
    this.aiControllers = [
      new CombatAiController(104729),
      new CombatAiController(224737),
    ];
  }

  public resetBoutState(skipCountdown = true): void {
    this.round = 1;
    this.roundTimer = this.roundDurationSec;
    this.phase = skipCountdown ? 'fighting' : 'countdown';
    this.countdownTimer = skipCountdown ? 0 : 3.0;
    this.roundBreakTimer = 0;
    this.koSlowmoTimer = 0;
    this.hitstopTimer = 0;
    this.elapsedMatchSec = 0;
    this.winnerSlot = null;
    this.winReason = null;
    this.lastAnnouncedCountdown = -1;

    for (let i = 0; i < 2; i++) {
      const prev = this.fighters[i];
      this.fighters[i] = createFighter(
        prev.slot,
        prev.fighterId,
        prev.gloveId,
        prev.displayName,
      );
      this.aiControllers[i].reset(i === 0 ? 104729 : 224737);
    }
  }

  public getAiDebugState(slot: 1 | 2 = 2): AiDebugSnapshot {
    return this.aiControllers[slot - 1].getDebugState();
  }

  public setMoveInput(slot: 1 | 2, x: number, z: number, nowSec: number): void {
    const f = this.fighters[slot - 1];
    const clampedX = Number.isFinite(x) ? clamp(x, -1, 1) : 0;
    const clampedZ = Number.isFinite(z) ? clamp(z, -1, 1) : 0;
    const mag = Math.hypot(clampedX, clampedZ);
    if (mag > 1) {
      f.input.moveX = clampedX / mag;
      f.input.moveZ = clampedZ / mag;
    } else {
      f.input.moveX = clampedX;
      f.input.moveZ = clampedZ;
    }
    f.input.lastMoveInputTime = nowSec;
  }

  public setGuardInput(slot: 1 | 2, active: boolean): void {
    this.fighters[slot - 1].input.guard = Boolean(active);
  }

  public queuePunchInput(slot: 1 | 2, punch: PunchType): void {
    const f = this.fighters[slot - 1];
    f.input.bufferedPunch = punch;
    f.input.bufferedPunchTimer = 0.14;
  }

  public queueDodgeInput(slot: 1 | 2, direction: DodgeDirection): void {
    const f = this.fighters[slot - 1];
    f.input.bufferedDodge = direction;
    f.input.bufferedDodgeTimer = 0.14;
  }

  public clearStaleMoveInputs(nowSec: number, staleAfterSec = 0.55): void {
    for (const f of this.fighters) {
      if (
        (f.input.moveX !== 0 || f.input.moveZ !== 0) &&
        f.input.lastMoveInputTime > 0 &&
        nowSec - f.input.lastMoveInputTime > staleAfterSec
      ) {
        f.input.moveX = 0;
        f.input.moveZ = 0;
      }
    }
  }

  public updateAiController(
    dt: number,
    slot: 1 | 2 = 2,
    difficultyOrConfig: number | AiDifficulty | AiControllerConfig = 'medium',
  ): void {
    if (this.phase !== 'fighting') return;
    const ai = this.fighters[slot - 1];
    const opp = this.fighters[slot === 1 ? 1 : 0];
    const controller = this.aiControllers[slot - 1];

    const config: AiControllerConfig =
      typeof difficultyOrConfig === 'number'
        ? { difficulty: legacyNumberToDifficulty(difficultyOrConfig) }
        : typeof difficultyOrConfig === 'string'
          ? { difficulty: difficultyOrConfig }
          : difficultyOrConfig;

    const cmd = controller.evaluate(dt, ai, opp, config);
    this.setMoveInput(slot, cmd.moveX, cmd.moveZ, this.elapsedMatchSec);
    this.setGuardInput(slot, cmd.guard);
    if (cmd.dodge) {
      this.queueDodgeInput(slot, cmd.dodge);
    }
    if (cmd.punch) {
      this.queuePunchInput(slot, cmd.punch);
    }
  }

  public step(rawDt: number): CombatTickEvents {
    const dt = clamp(rawDt, 0, 0.05);
    this.tick += 1;

    const events: CombatTickEvents = {
      hits: [],
      knockdowns: [],
      dodgedStrikes: [],
      guardBreaks: [],
      roundEnded: null,
      matchCompleted: null,
      countdownTick: null,
    };

    // Decay visual hit flash regardless of hitstop
    for (const f of this.fighters) {
      f.hitFlash = Math.max(0, f.hitFlash - dt * 5.2);
    }

    if (this.phase === 'completed') {
      return events;
    }

    if (this.phase === 'countdown') {
      this.countdownTimer = Math.max(0, this.countdownTimer - dt);
      const sec = Math.ceil(this.countdownTimer);
      if (sec !== this.lastAnnouncedCountdown && sec >= 0) {
        this.lastAnnouncedCountdown = sec;
        events.countdownTick = sec;
      }
      this.updateFacing(dt);
      if (this.countdownTimer <= 0) {
        this.phase = 'fighting';
      }
      return events;
    }

    if (this.phase === 'round_end') {
      this.roundBreakTimer = Math.max(0, this.roundBreakTimer - dt);
      if (this.roundBreakTimer <= 0) {
        this.startNextRound();
      }
      return events;
    }

    if (this.phase === 'ko_slowmo') {
      this.koSlowmoTimer = Math.max(0, this.koSlowmoTimer - dt);
      if (this.koSlowmoTimer <= 0) {
        this.phase = 'completed';
        events.matchCompleted = {
          winnerSlot: this.winnerSlot,
          winReason: this.winReason ?? 'ko',
        };
      }
      return events;
    }

    // Sim-level hitstop freeze on heavy hits
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return events;
    }

    // Active fighting phase
    this.elapsedMatchSec += dt;
    this.roundTimer = Math.max(0, this.roundTimer - dt);

    // Update each fighter state machine
    for (let i = 0; i < 2; i++) {
      const fighter = this.fighters[i];
      const opponent = this.fighters[1 - i];
      this.updateFighter(fighter, opponent, dt);
    }

    // Resolve fighter separation and ring boundary clamping
    this.resolvePositions();
    this.updateFacing(dt);

    // Resolve active punch hit detection simultaneously (snapshot active swings first so same-tick trades resolve fairly)
    const pendingKnockdowns: { victim: InternalFighter; attacker: InternalFighter; punch: PunchType }[] = [];
    const activeSwings: Array<{ index: 0 | 1; punch: PunchType }> = [];

    for (let i = 0; i < 2; i++) {
      const attacker = this.fighters[i];
      if (attacker.action === 'active' && attacker.activePunch && !attacker.hasHitCurrentSwing) {
        activeSwings.push({ index: i as 0 | 1, punch: attacker.activePunch });
      }
    }

    for (const swing of activeSwings) {
      const attacker = this.fighters[swing.index];
      const defender = this.fighters[1 - swing.index];
      const outcome = this.evaluateHit(attacker, defender, swing.punch);
      if (outcome.dodged) {
        attacker.hasHitCurrentSwing = true;
        events.dodgedStrikes.push({
          defenderSlot: defender.slot,
          attackerSlot: attacker.slot,
          punch: swing.punch,
        });
      } else if (outcome.hit) {
        attacker.hasHitCurrentSwing = true;
        events.hits.push(outcome.hit);
        if (outcome.guardBroken) {
          events.guardBreaks.push({
            attackerSlot: attacker.slot,
            defenderSlot: defender.slot,
            punch: swing.punch,
          });
        }
        if (defender.hp <= 0) {
          pendingKnockdowns.push({
            victim: defender,
            attacker,
            punch: swing.punch,
          });
        }
      }
    }

    // Deterministic resolution of single or simultaneous knockdowns
    if (pendingKnockdowns.length === 2) {
      const resolved = this.resolveSimultaneousFinish();
      this.winnerSlot = resolved.winnerSlot;
      this.winReason = resolved.winReason;
      this.phase = 'ko_slowmo';
      this.koSlowmoTimer = 1.4;
      for (const kd of pendingKnockdowns) {
        kd.victim.action = 'ko';
        kd.victim.knockdowns += 1;
        events.knockdowns.push({
          victimSlot: kd.victim.slot,
          attackerSlot: kd.attacker.slot,
          knockdownNumber: kd.victim.knockdowns,
          isKo: true,
          punch: kd.punch,
        });
      }
      return events;
    } else if (pendingKnockdowns.length === 1) {
      const { victim, attacker, punch } = pendingKnockdowns[0];
      victim.knockdowns += 1;
      victim.hp = 0;
      const isFinalKo =
        victim.knockdowns >= MAX_KNOCKDOWNS_FOR_TKO ||
        (PUNCH_SPECS[punch].weight === 'heavy' && victim.knockdowns >= 2);

      events.knockdowns.push({
        victimSlot: victim.slot,
        attackerSlot: attacker.slot,
        knockdownNumber: victim.knockdowns,
        isKo: isFinalKo,
        punch,
      });

      if (isFinalKo) {
        victim.action = 'ko';
        attacker.action = 'victory';
        this.winnerSlot = attacker.slot;
        this.winReason = victim.knockdowns >= MAX_KNOCKDOWNS_FOR_TKO ? 'tko' : 'ko';
        this.phase = 'ko_slowmo';
        this.koSlowmoTimer = 1.5;
        return events;
      } else {
        victim.action = 'knockdown';
        victim.actionTimer = 0;
        victim.actionDuration = 3.2;
        victim.knockdownCount = 1;
        victim.guarding = false;
        victim.activePunch = null;
      }
    }

    // Check round timeout
    if (this.roundTimer <= 0) {
      if (this.round < this.maxRounds) {
        const endedRound = this.round;
        this.phase = 'round_end';
        this.roundBreakTimer = 2.6;
        events.roundEnded = { round: endedRound, nextRound: endedRound + 1 };
      } else {
        const decision = this.resolveDecisionWinner();
        this.winnerSlot = decision.winnerSlot;
        this.winReason = decision.winReason;
        if (this.winnerSlot) {
          this.fighters[this.winnerSlot - 1].action = 'victory';
        }
        this.phase = 'completed';
        events.matchCompleted = {
          winnerSlot: this.winnerSlot,
          winReason: this.winReason,
        };
      }
    }

    return events;
  }

  public resolveForfeit(disconnectedSlot: 1 | 2): {
    winnerSlot: 1 | 2;
    winReason: 'forfeit';
  } {
    const winnerSlot: 1 | 2 = disconnectedSlot === 1 ? 2 : 1;
    this.winnerSlot = winnerSlot;
    this.winReason = 'forfeit';
    this.phase = 'completed';
    this.fighters[winnerSlot - 1].action = 'victory';
    return { winnerSlot, winReason: 'forfeit' };
  }

  private startNextRound(): void {
    this.round += 1;
    this.roundTimer = this.roundDurationSec;
    this.phase = 'countdown';
    this.countdownTimer = 2.2;
    this.lastAnnouncedCountdown = -1;

    for (let i = 0; i < 2; i++) {
      const f = this.fighters[i];
      f.x = f.slot === 1 ? -1.45 : 1.45;
      f.z = 0;
      f.vx = 0;
      f.vz = 0;
      f.hp = Math.min(f.maxHp, Math.round(f.hp + 22));
      f.stamina = f.maxStamina;
      f.guardMeter = 100;
      f.exhausted = false;
      f.exhaustedTimer = 0;
      f.action = 'idle';
      f.activePunch = null;
      f.actionTimer = 0;
      f.actionDuration = 0;
      f.comboCount = 0;
    }
  }

  private updateFighter(f: InternalFighter, opp: InternalFighter, dt: number): void {
    // Decrement auxiliary timers
    f.counterWindow = Math.max(0, f.counterWindow - dt);
    f.dodgeInvulnTimer = Math.max(0, f.dodgeInvulnTimer - dt);

    if (f.comboDecayTimer > 0) {
      f.comboDecayTimer = Math.max(0, f.comboDecayTimer - dt);
      if (f.comboDecayTimer === 0) f.comboCount = 0;
    }

    if (f.input.bufferedPunchTimer > 0) {
      f.input.bufferedPunchTimer = Math.max(0, f.input.bufferedPunchTimer - dt);
      if (f.input.bufferedPunchTimer === 0) f.input.bufferedPunch = null;
    }

    if (f.input.bufferedDodgeTimer > 0) {
      f.input.bufferedDodgeTimer = Math.max(0, f.input.bufferedDodgeTimer - dt);
      if (f.input.bufferedDodgeTimer === 0) f.input.bufferedDodge = null;
    }

    if (f.exhaustedTimer > 0) {
      f.exhaustedTimer = Math.max(0, f.exhaustedTimer - dt);
      if (f.exhaustedTimer === 0 && f.stamina >= 22) {
        f.exhausted = false;
      }
    }

    // Handle knockdown recovery sequence
    if (f.action === 'knockdown') {
      f.vx *= Math.exp(-8 * dt);
      f.vz *= Math.exp(-8 * dt);
      f.x += f.vx * dt;
      f.z += f.vz * dt;
      f.actionTimer += dt;
      f.knockdownCount = Math.min(8, Math.floor((f.actionTimer / f.actionDuration) * 8) + 1);
      if (f.actionTimer >= f.actionDuration) {
        f.hp = Math.round(f.maxHp * 0.4);
        f.stamina = Math.round(f.maxStamina * 0.72);
        f.guardMeter = 80;
        f.exhausted = false;
        f.action = 'idle';
        f.actionTimer = 0;
        f.actionDuration = 0;
        f.knockdownCount = 0;
        // Brief push separation on standup
        const dx = f.x - opp.x;
        const dz = f.z - opp.z;
        const dist = Math.hypot(dx, dz) || 1;
        f.x += (dx / dist) * 0.5;
        f.z += (dz / dist) * 0.5;
      }
      return;
    }

    if (f.action === 'ko' || f.action === 'victory') {
      f.vx *= Math.exp(-10 * dt);
      f.vz *= Math.exp(-10 * dt);
      f.x += f.vx * dt;
      f.z += f.vz * dt;
      return;
    }

    // Advance timed combat states
    if (
      f.action === 'windup' ||
      f.action === 'active' ||
      f.action === 'recovery' ||
      f.action === 'hitstun' ||
      f.action === 'dodge_l' ||
      f.action === 'dodge_r'
    ) {
      f.actionTimer += dt;
      if (f.action === 'dodge_l' || f.action === 'dodge_r') {
        const dodgeSpeed = 4.6 * f.archetype.speedMultiplier;
        const progress = clamp(f.actionTimer / Math.max(0.01, f.actionDuration), 0, 1);
        const curve = Math.sin(progress * Math.PI);
        f.vx = f.dodgeDirX * dodgeSpeed * curve;
        f.vz = f.dodgeDirZ * dodgeSpeed * curve;
      } else {
        f.vx *= Math.exp(-9 * dt);
        f.vz *= Math.exp(-9 * dt);
      }

      if (f.actionTimer >= f.actionDuration) {
        if (f.action === 'windup' && f.activePunch) {
          f.action = 'active';
          f.actionTimer = 0;
          f.actionDuration = PUNCH_SPECS[f.activePunch].activeSec;
          // Small forward lunge into active strike
          const lunge = 1.65 * f.archetype.speedMultiplier;
          f.vx += Math.sin(f.yaw) * lunge;
          f.vz += Math.cos(f.yaw) * lunge;
        } else if (f.action === 'active' && f.activePunch) {
          f.action = 'recovery';
          f.actionTimer = 0;
          f.actionDuration = PUNCH_SPECS[f.activePunch].recoverySec;
        } else {
          f.action = 'idle';
          f.activePunch = null;
          f.actionTimer = 0;
          f.actionDuration = 0;
          f.hasHitCurrentSwing = false;
        }
      }

      f.x += f.vx * dt;
      f.z += f.vz * dt;
      return;
    }

    // Free state: accept buffered dodge or punch first
    if (f.input.bufferedDodge && f.stamina >= 12) {
      const dir = f.input.bufferedDodge;
      f.input.bufferedDodge = null;
      f.input.bufferedDodgeTimer = 0;
      f.stamina = Math.max(0, f.stamina - 12);
      if (f.stamina < 10) {
        f.exhausted = true;
        f.exhaustedTimer = 1.1;
      }
      f.guarding = false;
      f.action = dir === 'left' ? 'dodge_l' : 'dodge_r';
      f.actionTimer = 0;
      f.actionDuration = 0.28;
      f.dodgeInvulnTimer = 0.22;

      // Strafe vector perpendicular to facing yaw
      const sign = dir === 'left' ? 1 : -1;
      f.dodgeDirX = Math.cos(f.yaw) * sign;
      f.dodgeDirZ = -Math.sin(f.yaw) * sign;

      // Reward well-timed dodge against an incoming strike with Counter Window
      const dist = Math.hypot(opp.x - f.x, opp.z - f.z);
      if ((opp.action === 'windup' || opp.action === 'active') && dist < 2.05) {
        f.counterWindow = 0.85;
      }
      return;
    }

    if (f.input.bufferedPunch) {
      const spec = PUNCH_SPECS[f.input.bufferedPunch];
      const canThrow =
        f.stamina >= Math.min(spec.staminaCost, 6) &&
        !(f.exhausted && spec.requiresNonExhausted);

      if (canThrow) {
        f.input.bufferedPunch = null;
        f.input.bufferedPunchTimer = 0;
        f.guarding = false;
        f.activePunch = spec.type;
        f.action = 'windup';
        f.actionTimer = 0;
        f.actionDuration = spec.startupSec / f.archetype.speedMultiplier;
        f.hasHitCurrentSwing = false;
        f.hitsThrown += 1;

        f.stamina = Math.max(0, f.stamina - spec.staminaCost);
        if (f.stamina <= 10) {
          f.exhausted = true;
          f.exhaustedTimer = 1.25;
        }
        return;
      } else {
        f.input.bufferedPunch = null;
        f.input.bufferedPunchTimer = 0;
      }
    }

    // Guard state
    const wantsGuard = f.input.guard && f.guardMeter > 8;
    f.guarding = wantsGuard;

    // Movement with acceleration & deceleration
    const baseSpeed = 2.85 * f.archetype.speedMultiplier;
    const speedFactor = f.exhausted ? 0.62 : wantsGuard ? 0.56 : 1.0;
    const targetVx = f.input.moveX * baseSpeed * speedFactor;
    const targetVz = f.input.moveZ * baseSpeed * speedFactor;

    const accel = 13.5;
    const blend = 1 - Math.exp(-accel * dt);
    f.vx += (targetVx - f.vx) * blend;
    f.vz += (targetVz - f.vz) * blend;

    f.x += f.vx * dt;
    f.z += f.vz * dt;

    const movingMag = Math.hypot(f.vx, f.vz);
    f.action = wantsGuard ? 'guard' : movingMag > 0.18 ? 'moving' : 'idle';

    // Stamina & guard recovery
    const staminaRegen = wantsGuard ? 9.5 : movingMag > 0.25 ? 16.5 : 23.0;
    f.stamina = Math.min(f.maxStamina, f.stamina + staminaRegen * dt);
    if (f.exhausted && f.stamina >= 28 && f.exhaustedTimer <= 0) {
      f.exhausted = false;
    }

    const guardRegen = wantsGuard ? 2.5 : 18.0;
    f.guardMeter = Math.min(100, f.guardMeter + guardRegen * dt);
  }

  private evaluateHit(
    attacker: InternalFighter,
    defender: InternalFighter,
    punch: PunchType,
  ): { hit: ConfirmedHitEvent | null; dodged: boolean; guardBroken: boolean } {
    if (defender.action === 'knockdown' || defender.action === 'ko') {
      return { hit: null, dodged: false, guardBroken: false };
    }

    const spec = PUNCH_SPECS[punch];
    const dx = defender.x - attacker.x;
    const dz = defender.z - attacker.z;
    const dist = Math.hypot(dx, dz);

    // Check reach envelope (scaled by fighter reach)
    const effectiveReach = spec.reach * attacker.archetype.reachMultiplier;
    if (dist > effectiveReach) {
      return { hit: null, dodged: false, guardBroken: false };
    }

    // Check facing cone alignment against opponent hurtbox
    const forwardX = Math.sin(attacker.yaw);
    const forwardZ = Math.cos(attacker.yaw);
    const dirX = dist > 0.001 ? dx / dist : forwardX;
    const dirZ = dist > 0.001 ? dz / dist : forwardZ;
    const dot = forwardX * dirX + forwardZ * dirZ;
    if (dot < spec.coneCos) {
      return { hit: null, dodged: false, guardBroken: false };
    }

    // Check dodge invulnerability frames — evading grants defender a counter window!
    if (defender.dodgeInvulnTimer > 0) {
      defender.counterWindow = Math.max(defender.counterWindow, 0.9);
      return { hit: null, dodged: true, guardBroken: false };
    }

    const isCounter = attacker.counterWindow > 0 || defender.action === 'windup';
    if (attacker.counterWindow > 0) {
      attacker.counterWindow = 0;
    }

    // Combo scaling prevents infinite stun-locks (diminishes after 4th consecutive hit)
    const comboScale = attacker.comboCount >= 4 ? 0.55 : attacker.comboCount >= 3 ? 0.8 : 1.0;

    let blocked = defender.guarding && defender.guardMeter > 0;
    let guardBroken = false;
    let damage = 0;
    const isBodyShot = spec.zone === 'body';

    if (blocked) {
      // Body shots pressure high-guard harder (+18% guard meter drain & slight stamina sap)
      const zoneGuardBonus = isBodyShot ? 1.18 : 1.0;
      defender.guardMeter = Math.max(
        0,
        defender.guardMeter - spec.guardDamage * zoneGuardBonus * attacker.archetype.powerMultiplier,
      );
      if (isBodyShot) {
        defender.stamina = Math.max(0, defender.stamina - 4);
      }
      if (defender.guardMeter <= 0) {
        // Guard break!
        blocked = false;
        guardBroken = true;
        defender.guarding = false;
        damage = Math.round(spec.damage * 0.72 * attacker.archetype.powerMultiplier);
        defender.action = 'hitstun';
        defender.actionTimer = 0;
        defender.actionDuration = 0.42;
      } else {
        damage = Math.max(1, Math.round(spec.chipDamage * attacker.archetype.powerMultiplier));
      }
    } else {
      const counterMult = isCounter ? (isBodyShot ? 1.34 : 1.44) : 1.0;
      const exhaustedPenalty = attacker.exhausted ? 0.7 : 1.0;
      damage = Math.max(
        2,
        Math.round(
          spec.damage *
            attacker.archetype.powerMultiplier *
            counterMult *
            comboScale *
            exhaustedPenalty,
        ),
      );

      // Authentic boxing body-shot stamina drain: clean body blows wind the defender
      if (isBodyShot) {
        const staminaDrain = Math.round(12 * attacker.archetype.powerMultiplier * (isCounter ? 1.25 : 1.0));
        defender.stamina = Math.max(0, defender.stamina - staminaDrain);
        if (defender.stamina <= 10) {
          defender.exhausted = true;
          defender.exhaustedTimer = Math.max(defender.exhaustedTimer, 1.15);
        }
      }

      // Apply hitstun unless defender reached combo escape threshold
      if (attacker.comboCount < 4) {
        defender.action = 'hitstun';
        defender.activePunch = null;
        defender.actionTimer = 0;
        defender.actionDuration = spec.hitstunSec * (isCounter ? 1.2 : 1.0);
      } else {
        // Pushback reset to prevent infinite combos
        defender.vx += dirX * 3.1;
        defender.vz += dirZ * 3.1;
      }
    }

    defender.hp = Math.max(0, defender.hp - damage);
    defender.hitFlash = blocked ? 0.45 : 1.0;

    // Knockback impulse
    const kb = spec.knockback * (blocked ? 0.45 : isCounter ? 1.35 : 1.0);
    defender.vx += dirX * kb * 5.2;
    defender.vz += dirZ * kb * 5.2;

    attacker.damageDealt += damage;
    attacker.hitsLanded += 1;
    if (!blocked) {
      attacker.comboCount += 1;
      attacker.comboDecayTimer = 1.65;
    }

    // Trigger hitstop on clean medium/heavy hits
    if (!blocked && spec.hitstopSec > 0) {
      this.hitstopTimer = Math.max(this.hitstopTimer, spec.hitstopSec * (isCounter ? 1.25 : 1.0));
    }

    const impactX = defender.x - dirX * 0.25;
    const impactY = spec.zone === 'head' ? 1.54 : 1.15;
    const impactZ = defender.z - dirZ * 0.25;

    return {
      hit: {
        attackerSlot: attacker.slot,
        defenderSlot: defender.slot,
        punch,
        zone: spec.zone,
        damage,
        blocked,
        counter: isCounter && !blocked,
        weight: blocked ? 'light' : isCounter ? 'heavy' : spec.weight,
        impactX,
        impactY,
        impactZ,
        comboCount: attacker.comboCount,
      },
      dodged: false,
      guardBroken,
    };
  }

  private resolvePositions(): void {
    const f1 = this.fighters[0];
    const f2 = this.fighters[1];

    // Prevent fighters walking through each other
    const dx = f2.x - f1.x;
    const dz = f2.z - f1.z;
    const dist = Math.hypot(dx, dz);

    if (dist < MIN_FIGHTER_SEPARATION) {
      const nx = dist > 0.001 ? dx / dist : 1;
      const nz = dist > 0.001 ? dz / dist : 0;
      const overlap = (MIN_FIGHTER_SEPARATION - dist) * 0.5;
      f1.x -= nx * overlap;
      f1.z -= nz * overlap;
      f2.x += nx * overlap;
      f2.z += nz * overlap;
    }

    // Clamp strictly inside ring ropes
    for (const f of this.fighters) {
      f.x = clamp(f.x, -RING_HALF_SIZE, RING_HALF_SIZE);
      f.z = clamp(f.z, -RING_HALF_SIZE, RING_HALF_SIZE);
    }
  }

  private updateFacing(dt: number): void {
    const [f1, f2] = this.fighters;
    const turnBlend = 1 - Math.exp(-12 * dt);

    const targetYaw1 = Math.atan2(f2.x - f1.x, f2.z - f1.z);
    const targetYaw2 = Math.atan2(f1.x - f2.x, f1.z - f2.z);

    if (f1.action !== 'knockdown' && f1.action !== 'ko') {
      f1.yaw = lerpAngle(f1.yaw, targetYaw1, turnBlend);
    }
    if (f2.action !== 'knockdown' && f2.action !== 'ko') {
      f2.yaw = lerpAngle(f2.yaw, targetYaw2, turnBlend);
    }
  }

  private resolveSimultaneousFinish(): {
    winnerSlot: 1 | 2 | null;
    winReason: 'ko' | 'draw';
  } {
    const [f1, f2] = this.fighters;
    if (f1.knockdowns !== f2.knockdowns) {
      return { winnerSlot: f1.knockdowns < f2.knockdowns ? 1 : 2, winReason: 'ko' };
    }
    if (f1.damageDealt !== f2.damageDealt) {
      return { winnerSlot: f1.damageDealt > f2.damageDealt ? 1 : 2, winReason: 'ko' };
    }
    if (Math.abs(f1.stamina - f2.stamina) > 1) {
      return { winnerSlot: f1.stamina > f2.stamina ? 1 : 2, winReason: 'ko' };
    }
    return { winnerSlot: null, winReason: 'draw' };
  }

  private resolveDecisionWinner(): {
    winnerSlot: 1 | 2 | null;
    winReason: 'decision' | 'draw';
  } {
    const [f1, f2] = this.fighters;
    if (f1.knockdowns !== f2.knockdowns) {
      return { winnerSlot: f1.knockdowns < f2.knockdowns ? 1 : 2, winReason: 'decision' };
    }
    if (Math.round(f1.hp) !== Math.round(f2.hp)) {
      return { winnerSlot: f1.hp > f2.hp ? 1 : 2, winReason: 'decision' };
    }
    if (f1.damageDealt !== f2.damageDealt) {
      return { winnerSlot: f1.damageDealt > f2.damageDealt ? 1 : 2, winReason: 'decision' };
    }
    return { winnerSlot: null, winReason: 'draw' };
  }

  public getSnapshot(): MatchStateSnapshot {
    return {
      matchId: this.matchId,
      tick: this.tick,
      phase: this.phase,
      round: this.round,
      maxRounds: this.maxRounds,
      roundTimer: Number(this.roundTimer.toFixed(2)),
      countdownTimer: Number(this.countdownTimer.toFixed(2)),
      winnerSlot: this.winnerSlot,
      winReason: this.winReason,
      fighters: [
        serializeFighter(this.fighters[0]),
        serializeFighter(this.fighters[1]),
      ],
    };
  }
}

function serializeFighter(f: InternalFighter): FighterRuntimeSnapshot {
  return {
    slot: f.slot,
    fighterId: f.fighterId,
    gloveId: f.gloveId,
    displayName: f.displayName,
    x: Number(f.x.toFixed(3)),
    z: Number(f.z.toFixed(3)),
    vx: Number(f.vx.toFixed(3)),
    vz: Number(f.vz.toFixed(3)),
    yaw: Number(f.yaw.toFixed(3)),
    hp: Math.round(f.hp),
    maxHp: f.maxHp,
    stamina: Math.round(f.stamina),
    maxStamina: f.maxStamina,
    guardMeter: Math.round(f.guardMeter),
    exhausted: f.exhausted,
    guarding: f.guarding,
    action: f.action,
    activePunch: f.activePunch,
    actionTimer: Number(f.actionTimer.toFixed(3)),
    actionDuration: Number(f.actionDuration.toFixed(3)),
    counterWindow: Number(f.counterWindow.toFixed(2)),
    comboCount: f.comboCount,
    knockdowns: f.knockdowns,
    knockdownCount: f.knockdownCount,
    damageDealt: Math.round(f.damageDealt),
    hitsLanded: f.hitsLanded,
    hitsThrown: f.hitsThrown,
    hitFlash: Number(f.hitFlash.toFixed(2)),
  };
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}
