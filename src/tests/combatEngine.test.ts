import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BoxingSimulation,
  MIN_FIGHTER_SEPARATION,
  PUNCH_SPECS,
  RING_HALF_SIZE,
} from '../shared/combatEngine.ts';

function createSim(overrides?: Partial<ConstructorParameters<typeof BoxingSimulation>[0]>) {
  return new BoxingSimulation({
    matchId: 'test_match',
    rounds: 3,
    roundDurationSec: 90,
    p1: { fighterId: 'vanguard', gloveId: 'obsidian_pro', displayName: 'Player 1' },
    p2: { fighterId: 'striker', gloveId: 'obsidian_pro', displayName: 'Player 2' },
    skipCountdown: true,
    ...overrides,
  });
}

function advanceSim(sim: BoxingSimulation, totalSec: number, dt = 1 / 30) {
  const steps = Math.ceil(totalSec / dt);
  const allHits = [];
  const allKnockdowns = [];
  let roundEnded = null;
  let matchCompleted = null;
  for (let i = 0; i < steps; i++) {
    const ev = sim.step(dt);
    allHits.push(...ev.hits);
    allKnockdowns.push(...ev.knockdowns);
    if (ev.roundEnded) roundEnded = ev.roundEnded;
    if (ev.matchCompleted) matchCompleted = ev.matchCompleted;
  }
  return { hits: allHits, knockdowns: allKnockdowns, roundEnded, matchCompleted };
}

test('punch transitions cleanly through windup -> active -> recovery -> idle and drains stamina', () => {
  const sim = createSim();
  const initialStamina = sim.fighters[0].stamina;
  sim.queuePunchInput(1, 'jab');

  // Step once to enter windup
  sim.step(1 / 30);
  assert.equal(sim.fighters[0].action, 'windup');
  assert.equal(sim.fighters[0].activePunch, 'jab');
  assert.equal(sim.fighters[0].stamina, initialStamina - PUNCH_SPECS.jab.staminaCost);

  // Advance until active phase
  let sawActive = false;
  let sawRecovery = false;
  let returnedIdle = false;
  for (let i = 0; i < 40; i++) {
    sim.step(1 / 30);
    const currentAction: string = sim.fighters[0].action;
    if (currentAction === 'active') sawActive = true;
    if (currentAction === 'recovery') sawRecovery = true;
    if (sawRecovery && currentAction === 'idle') {
      returnedIdle = true;
      break;
    }
  }
  assert.equal(sawActive, true, 'Punch must pass through active frame window');
  assert.equal(sawRecovery, true, 'Punch must pass through recovery window');
  assert.equal(returnedIdle, true, 'Fighter must return to idle after recovery');
});

test('reach and facing cone reject out-of-range strikes and confirm in-range strikes', () => {
  const sim = createSim();
  // Default separation is 2.9m (-1.45 to +1.45), outside jab reach (1.62m)
  sim.queuePunchInput(1, 'jab');
  const missResult = advanceSim(sim, 0.45);
  assert.equal(missResult.hits.length, 0, 'Out-of-range punch must not connect');
  assert.equal(sim.fighters[1].hp, 100);

  // Move fighters within strike reach (1.2m apart)
  sim.fighters[0].x = -0.6;
  sim.fighters[1].x = 0.6;
  sim.queuePunchInput(1, 'cross');
  const hitResult = advanceSim(sim, 0.5);
  assert.equal(hitResult.hits.length, 1, 'In-range punch must land once');
  assert.equal(hitResult.hits[0].attackerSlot, 1);
  assert.equal(hitResult.hits[0].defenderSlot, 2);
  assert.equal(hitResult.hits[0].blocked, false);
  assert.ok(sim.fighters[1].hp < 100, 'Defender HP must drop on confirmed hit');
});

test('stamina exhaustion blocks heavy punches until stamina recovers', () => {
  const sim = createSim();
  sim.fighters[0].stamina = 8;
  sim.fighters[0].exhausted = true;
  sim.fighters[0].exhaustedTimer = 1.0;

  // Heavy uppercut requires non-exhausted state
  sim.queuePunchInput(1, 'uppercut');
  sim.step(1 / 30);
  assert.notEqual(sim.fighters[0].action, 'windup', 'Exhausted fighter cannot throw heavy uppercut');

  // Rest and recover stamina
  advanceSim(sim, 2.2);
  assert.equal(sim.fighters[0].exhausted, false, 'Fighter should recover from exhaustion');
  assert.ok(sim.fighters[0].stamina >= 28);
});

test('guard reduces damage to chip damage and breaks when guard meter depletes', () => {
  const sim = createSim();
  sim.fighters[0].x = -0.55;
  sim.fighters[1].x = 0.55;
  sim.setGuardInput(2, true);
  sim.step(1 / 30);
  assert.equal(sim.fighters[1].guarding, true);

  // Blocked jab deals chip damage only
  sim.queuePunchInput(1, 'jab');
  const blockedRes = advanceSim(sim, 0.45);
  assert.equal(blockedRes.hits.length, 1);
  assert.equal(blockedRes.hits[0].blocked, true);
  assert.ok(blockedRes.hits[0].damage <= 3, 'Blocked jab must deal chip damage only');

  // Force low guard meter and throw uppercut -> guard break
  sim.fighters[0].x = -0.55;
  sim.fighters[1].x = 0.55;
  sim.fighters[1].guardMeter = 10;
  sim.fighters[1].guarding = true;
  sim.setGuardInput(2, true);
  sim.queuePunchInput(1, 'uppercut');
  const breakRes = advanceSim(sim, 0.65);
  assert.equal(breakRes.hits.length, 1);
  assert.equal(breakRes.hits[0].blocked, false, 'Guard break should convert to unblocked hit');
  assert.equal(sim.fighters[1].guardMeter, 0);
});

test('well-timed dodge grants invulnerability frames and opens a counter window', () => {
  const sim = createSim();
  sim.fighters[0].x = -0.55;
  sim.fighters[1].x = 0.55;

  // P1 winds up a cross; P2 dodges left while P1 is winding up
  sim.queuePunchInput(1, 'cross');
  sim.step(1 / 30);
  assert.equal(sim.fighters[0].action, 'windup');

  sim.queueDodgeInput(2, 'left');
  const evRes = advanceSim(sim, 0.35);
  assert.equal(evRes.hits.length, 0, 'Dodging with active i-frames must evade incoming strike');
  assert.ok(sim.fighters[1].counterWindow > 0, 'Evading incoming strike must grant counter window');

  // P2 immediately counters P1
  sim.fighters[0].x = -0.55;
  sim.fighters[1].x = 0.55;
  sim.fighters[0].z = 0;
  sim.fighters[1].z = 0;
  sim.fighters[1].action = 'idle';
  sim.queuePunchInput(2, 'cross');
  const counterRes = advanceSim(sim, 0.45);
  assert.equal(counterRes.hits.length, 1);
  assert.equal(counterRes.hits[0].counter, true, 'Strike during counter window must flag counter');
  assert.ok(
    counterRes.hits[0].damage > PUNCH_SPECS.cross.damage,
    'Counter hit must apply bonus damage multiplier',
  );
});

test('knockdowns recover until 3-knockdown TKO ends the match', () => {
  const sim = createSim();

  // First knockdown (light punch, knockdown #1 -> recovers)
  sim.fighters[0].x = -0.55;
  sim.fighters[1].x = 0.55;
  sim.fighters[1].hp = 4;
  sim.queuePunchInput(1, 'jab');
  const kd1 = advanceSim(sim, 0.45);
  assert.equal(kd1.knockdowns.length, 1);
  assert.equal(kd1.knockdowns[0].isKo, false);
  assert.equal(sim.fighters[1].action, 'knockdown');

  // Wait for knockdown recovery (~3.3s)
  advanceSim(sim, 3.5);
  assert.equal(sim.fighters[1].action, 'idle');
  assert.ok(sim.fighters[1].hp > 0, 'Recovered fighter should regain partial HP');

  // Second knockdown (light punch, knockdown #2 -> recovers)
  sim.fighters[0].x = -0.55;
  sim.fighters[1].x = 0.55;
  sim.fighters[1].hp = 4;
  sim.queuePunchInput(1, 'jab');
  const kd2 = advanceSim(sim, 0.45);
  assert.equal(kd2.knockdowns.length, 1);
  assert.equal(kd2.knockdowns[0].isKo, false);
  advanceSim(sim, 3.5);

  // Third knockdown -> TKO
  sim.fighters[0].x = -0.55;
  sim.fighters[1].x = 0.55;
  sim.fighters[1].hp = 4;
  sim.queuePunchInput(1, 'jab');
  const kd3 = advanceSim(sim, 2.2);
  assert.equal(kd3.knockdowns.length, 1);
  assert.equal(kd3.knockdowns[0].isKo, true);
  assert.equal(sim.phase, 'completed');
  assert.equal(sim.winnerSlot, 1);
  assert.equal(sim.winReason, 'tko');
});

test('simultaneous double knockout resolves deterministically', () => {
  const sim = createSim();
  sim.fighters[0].x = -0.55;
  sim.fighters[1].x = 0.55;
  sim.fighters[0].hp = 4;
  sim.fighters[1].hp = 4;
  sim.fighters[0].damageDealt = 85;
  sim.fighters[1].damageDealt = 40;

  // Put both fighters into active jab simultaneously
  sim.fighters[0].action = 'active';
  sim.fighters[0].activePunch = 'jab';
  sim.fighters[0].actionDuration = 0.1;
  sim.fighters[1].action = 'active';
  sim.fighters[1].activePunch = 'jab';
  sim.fighters[1].actionDuration = 0.1;

  const res = advanceSim(sim, 1.8);
  assert.equal(res.knockdowns.length, 2, 'Both fighters must register knockdowns');
  assert.equal(sim.phase, 'completed');
  assert.equal(sim.winnerSlot, 1, 'Tiebreaker must award higher damageDealt fighter');
});

test('round timeout resolves by decision on final round', () => {
  const sim = createSim({ rounds: 1, roundDurationSec: 30 });
  sim.fighters[0].hp = 82;
  sim.fighters[1].hp = 64;

  const res = advanceSim(sim, 31);
  assert.equal(sim.phase, 'completed');
  assert.equal(sim.winnerSlot, 1);
  assert.equal(sim.winReason, 'decision');
  assert.ok(res.matchCompleted);
});

test('fighters stay clamped inside ring ropes and maintain minimum separation', () => {
  const sim = createSim();
  // Push both fighters toward the same corner past the ropes
  sim.fighters[0].x = 5.0;
  sim.fighters[0].z = 5.0;
  sim.fighters[1].x = 5.0;
  sim.fighters[1].z = 5.0;

  sim.step(1 / 30);

  for (const f of sim.fighters) {
    assert.ok(Math.abs(f.x) <= RING_HALF_SIZE + 0.001, 'Fighter X must remain inside ring');
    assert.ok(Math.abs(f.z) <= RING_HALF_SIZE + 0.001, 'Fighter Z must remain inside ring');
  }

  // Test center separation
  sim.fighters[0].x = 0;
  sim.fighters[0].z = 0;
  sim.fighters[1].x = 0.1;
  sim.fighters[1].z = 0;
  sim.step(1 / 30);
  const dist = Math.hypot(
    sim.fighters[1].x - sim.fighters[0].x,
    sim.fighters[1].z - sim.fighters[0].z,
  );
  assert.ok(
    dist >= MIN_FIGHTER_SEPARATION - 0.02,
    `Fighters must maintain minimum separation (${dist.toFixed(3)} >= ${MIN_FIGHTER_SEPARATION})`,
  );
});
