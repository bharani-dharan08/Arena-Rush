import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateElo,
  calculateMatchRewards,
  levelFromXp,
  normalizeUsername,
  validateUsername,
  xpForLevel,
} from '../shared/progression.ts';
import { ClientMessageSchema, PROTOCOL_VERSION } from '../shared/protocol.ts';

test('calculateElo computes zero-sum equal ratings, respects K-factor, and enforces floor of 100', () => {
  const equalWin = calculateElo(1000, 1000, 5, 5, 1);
  assert.equal(equalWin.delta1, 16);
  assert.equal(equalWin.delta2, -16);
  assert.equal(equalWin.player1After, 1016);
  assert.equal(equalWin.player2After, 984);

  // Veteran K-factor drops from 32 to 24 at >= 20 games
  const vetWin = calculateElo(1200, 1200, 25, 25, 1);
  assert.equal(vetWin.delta1, 12);
  assert.equal(vetWin.delta2, -12);

  // Draw between equal players produces 0 delta
  const draw = calculateElo(1100, 1100, 10, 10, 0.5);
  assert.equal(draw.delta1, 0);
  assert.equal(draw.delta2, 0);

  // Rating floor of 100
  const floorTest = calculateElo(105, 1000, 5, 5, 0);
  assert.ok(floorTest.player1After >= 100, 'Elo rating must never drop below 100');
});

test('XP and level curve are monotonically consistent', () => {
  assert.equal(levelFromXp(0), 1);
  assert.equal(levelFromXp(-50), 1);
  for (let lvl = 1; lvl <= 10; lvl++) {
    const req = xpForLevel(lvl);
    assert.equal(levelFromXp(req), lvl);
  }
});

test('match rewards grant zero for forfeit losses and scale ranked matches', () => {
  const forfeitLoss = calculateMatchRewards({
    result: 'loss',
    knockdownsScored: 0,
    damageDealt: 120,
    isRanked: true,
    isForfeit: true,
  });
  assert.deepEqual(forfeitLoss, { xp: 0, currency: 0 });

  const casualWin = calculateMatchRewards({
    result: 'win',
    knockdownsScored: 2,
    damageDealt: 150,
    isRanked: false,
  });
  const rankedWin = calculateMatchRewards({
    result: 'win',
    knockdownsScored: 2,
    damageDealt: 150,
    isRanked: true,
  });
  assert.ok(rankedWin.xp > casualWin.xp);
  assert.ok(rankedWin.currency > casualWin.currency);
});

test('username normalization and validation sanitize untrusted input', () => {
  assert.equal(normalizeUsername('Iron Mike!!'), 'iron_mike');
  assert.equal(validateUsername('iron_mike99').valid, true);
  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('Invalid-Name').valid, false);
});

test('protocol schema validates legitimate messages and rejects forged or out-of-range payloads', () => {
  const okMove = ClientMessageSchema.safeParse({
    v: PROTOCOL_VERSION,
    type: 'input:move',
    seq: 1,
    x: 0.75,
    z: -0.5,
  });
  assert.equal(okMove.success, true);

  // Speed hack attempt (x > 1)
  const badSpeed = ClientMessageSchema.safeParse({
    v: PROTOCOL_VERSION,
    type: 'input:move',
    seq: 2,
    x: 99,
    z: 0,
  });
  assert.equal(badSpeed.success, false);

  // Wrong protocol version
  const badVersion = ClientMessageSchema.safeParse({
    v: 99,
    type: 'input:punch',
    seq: 3,
    punch: 'jab',
  });
  assert.equal(badVersion.success, false);

  // Forged unknown punch type
  const badPunch = ClientMessageSchema.safeParse({
    v: PROTOCOL_VERSION,
    type: 'input:punch',
    seq: 4,
    punch: 'instant_ko',
  });
  assert.equal(badPunch.success, false);
});
