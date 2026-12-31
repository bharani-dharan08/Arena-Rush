import { z } from 'zod';

export const PROTOCOL_VERSION = 1 as const;

export const PunchTypeSchema = z.enum([
  'jab',
  'cross',
  'hook_l',
  'hook_r',
  'uppercut',
]);
export type PunchType = z.infer<typeof PunchTypeSchema>;

export const DodgeDirectionSchema = z.enum(['left', 'right']);
export type DodgeDirection = z.infer<typeof DodgeDirectionSchema>;

export const RoomModeSchema = z.enum([
  'shared_screen',
  'individual_mobile',
  'online_private',
  'quick_match',
  'ranked',
]);
export type RoomMode = z.infer<typeof RoomModeSchema>;

export const FighterIdSchema = z.enum(['vanguard', 'striker', 'titan', 'phantom']);
export type FighterId = z.infer<typeof FighterIdSchema>;

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('room:create'),
    mode: RoomModeSchema,
    rounds: z.number().int().min(1).max(3).default(3),
    roundDurationSec: z.number().int().min(30).max(180).default(90),
    displayName: z.string().trim().min(1).max(24).optional(),
    fighterId: FighterIdSchema.optional(),
    gloveId: z.string().max(40).optional(),
    idToken: z.string().max(4096).optional(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('room:join'),
    roomCode: z.string().trim().min(4).max(12),
    displayName: z.string().trim().min(1).max(24).optional(),
    fighterId: FighterIdSchema.optional(),
    gloveId: z.string().max(40).optional(),
    idToken: z.string().max(4096).optional(),
    asSpectator: z.boolean().optional(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('controller:join'),
    roomCode: z.string().trim().min(4).max(12),
    pairingToken: z.string().trim().min(6).max(64).optional(),
    reconnectToken: z.string().trim().min(8).max(64).optional(),
    preferredSlot: z.union([z.literal(1), z.literal(2)]).optional(),
    displayName: z.string().trim().min(1).max(24).optional(),
    fighterId: FighterIdSchema.optional(),
    gloveId: z.string().max(40).optional(),
    idToken: z.string().max(4096).optional(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('controller:ready'),
    ready: z.boolean(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('fighter:select'),
    fighterId: FighterIdSchema,
    gloveId: z.string().max(40).optional(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('input:move'),
    seq: z.number().int().nonnegative(),
    x: z.number().min(-1).max(1),
    z: z.number().min(-1).max(1),
    ts: z.number().optional(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('input:punch'),
    seq: z.number().int().nonnegative(),
    punch: PunchTypeSchema,
    ts: z.number().optional(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('input:guard'),
    seq: z.number().int().nonnegative(),
    active: z.boolean(),
    ts: z.number().optional(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('input:dodge'),
    seq: z.number().int().nonnegative(),
    direction: DodgeDirectionSchema,
    ts: z.number().optional(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('match:request_start'),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('match:request_rematch'),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('matchmaking:join'),
    queueType: z.enum(['quick_match', 'ranked']),
    displayName: z.string().trim().min(1).max(24).optional(),
    fighterId: FighterIdSchema.optional(),
    gloveId: z.string().max(40).optional(),
    idToken: z.string().max(4096).optional(),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('matchmaking:leave'),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('room:leave'),
  }),
  z.object({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('ping'),
    ts: z.number(),
    lastRttMs: z.number().min(0).max(999).optional(),
  }),
]);

export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export interface RoomSlotSnapshot {
  slot: 1 | 2;
  connected: boolean;
  reconnecting: boolean;
  ready: boolean;
  displayName: string;
  fighterId: FighterId;
  gloveId: string;
  isController: boolean;
  isAuthenticated: boolean;
  rating: number;
  latencyMs: number;
}

export type FighterActionState =
  | 'idle'
  | 'moving'
  | 'windup'
  | 'active'
  | 'recovery'
  | 'guard'
  | 'dodge_l'
  | 'dodge_r'
  | 'hitstun'
  | 'knockdown'
  | 'ko'
  | 'victory';

export interface FighterRuntimeSnapshot {
  slot: 1 | 2;
  fighterId: FighterId;
  gloveId: string;
  displayName: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  guardMeter: number;
  exhausted: boolean;
  guarding: boolean;
  action: FighterActionState;
  activePunch: PunchType | null;
  actionTimer: number;
  actionDuration: number;
  counterWindow: number;
  comboCount: number;
  knockdowns: number;
  knockdownCount: number;
  damageDealt: number;
  hitsLanded: number;
  hitsThrown: number;
  hitFlash: number;
}

export type MatchPhase =
  | 'lobby'
  | 'countdown'
  | 'fighting'
  | 'round_end'
  | 'ko_slowmo'
  | 'completed';

export interface MatchStateSnapshot {
  matchId: string;
  tick: number;
  phase: MatchPhase;
  round: number;
  maxRounds: number;
  roundTimer: number;
  countdownTimer: number;
  winnerSlot: 1 | 2 | null;
  winReason: 'ko' | 'tko' | 'decision' | 'forfeit' | 'draw' | null;
  fighters: [FighterRuntimeSnapshot, FighterRuntimeSnapshot];
}

export interface ConfirmedHitEvent {
  attackerSlot: 1 | 2;
  defenderSlot: 1 | 2;
  punch: PunchType;
  zone: 'head' | 'body';
  damage: number;
  blocked: boolean;
  counter: boolean;
  weight: 'light' | 'medium' | 'heavy';
  impactX: number;
  impactY: number;
  impactZ: number;
  comboCount: number;
}

export interface KnockdownEvent {
  victimSlot: 1 | 2;
  attackerSlot: 1 | 2;
  knockdownNumber: number;
  isKo: boolean;
  punch: PunchType;
}

export interface MatchCompletedPayload {
  matchId: string;
  mode: RoomMode;
  winnerSlot: 1 | 2 | null;
  winReason: 'ko' | 'tko' | 'decision' | 'forfeit' | 'draw';
  durationMs: number;
  roundsCompleted: number;
  stats: [
    {
      slot: 1;
      displayName: string;
      damageDealt: number;
      hitsLanded: number;
      hitsThrown: number;
      knockdowns: number;
      ratingBefore?: number;
      ratingAfter?: number;
      xpEarned?: number;
      currencyEarned?: number;
    },
    {
      slot: 2;
      displayName: string;
      damageDealt: number;
      hitsLanded: number;
      hitsThrown: number;
      knockdowns: number;
      ratingBefore?: number;
      ratingAfter?: number;
      xpEarned?: number;
      currencyEarned?: number;
    },
  ];
  persisted: boolean;
}

export type ServerMessage =
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'room:joined';
      roomCode: string;
      mode: RoomMode;
      assignedSlot: 1 | 2 | 'host' | 'spectator';
      pairingTokens: { slot1: string; slot2: string };
      reconnectToken?: string;
      slots: [RoomSlotSnapshot, RoomSlotSnapshot];
      rounds: number;
      roundDurationSec: number;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'room:player_updated';
      roomCode: string;
      slots: [RoomSlotSnapshot, RoomSlotSnapshot];
      pairingTokens?: { slot1: string; slot2: string };
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'room:ready_state';
      roomCode: string;
      canStart: boolean;
      slots: [RoomSlotSnapshot, RoomSlotSnapshot];
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'match:countdown';
      secondsLeft: number;
      round: number;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'match:state';
      state: MatchStateSnapshot;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'combat:confirmed_hit';
      hit: ConfirmedHitEvent;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'combat:knockdown';
      event: KnockdownEvent;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'match:round_end';
      round: number;
      nextRound: number;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'match:completed';
      result: MatchCompletedPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'matchmaking:status';
      searching: boolean;
      queueType: 'quick_match' | 'ranked';
      waitSec: number;
      playersInQueue: number;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'connection:reconnecting';
      slot: 1 | 2;
      graceSeconds: number;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'connection:recovered';
      slot: 1 | 2;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'pong';
      ts: number;
      serverTs: number;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: 'error';
      code: string;
      message: string;
    };
