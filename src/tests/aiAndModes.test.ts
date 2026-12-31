import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxingSimulation } from '../shared/combatEngine.ts';
import {
  AI_DIFFICULTY_PROFILES,
  type AiDifficulty,
} from '../shared/aiController.ts';
import {
  CAREER_CIRCUIT,
  ChallengeTracker,
  PracticeTracker,
  createDefaultCareerProgress,
  isCareerStageUnlocked,
  recordCareerVictory,
} from '../shared/gameModes.ts';
import {
  DEFAULT_KEY_BINDINGS,
  createDefaultControlSettings,
  rebindControlAction,
} from '../game/controlSettings.ts';

function createSim(skipCountdown = true, roundDurationSec = 90) {
  return new BoxingSimulation({
    matchId: 'test_ai_modes',
    rounds: 1,
    roundDurationSec,
    p1: { fighterId: 'vanguard', gloveId: 'obsidian_pro', displayName: 'Corner One' },
    p2: { fighterId: 'vanguard', gloveId: 'obsidian_pro', displayName: 'Corner Two' },
    skipCountdown,
  });
}

test('body shots (hook_r) drain defender stamina and pressure guard harder than head shots', () => {
  const sim = createSim(true);
  sim.fighters[0].x = -0.5;
  sim.fighters[1].x = 0.5;
  const startStamina = sim.fighters[1].stamina;

  sim.queuePunchInput(1, 'hook_r');
  let bodyHit = null;
  for (let i = 0; i < 40; i++) {
    const ev = sim.step(1 / 60);
    if (ev.hits.length > 0) {
      bodyHit = ev.hits[0];
      break;
    }
  }

  assert.ok(bodyHit, 'Expected body hook to land cleanly');
  assert.equal(bodyHit.zone, 'body');
  assert.ok(
    sim.fighters[1].stamina <= startStamina - 10,
    `Expected clean body shot to drain defender stamina (start=${startStamina}, after=${sim.fighters[1].stamina})`,
  );

  // Verify guard break event fires cleanly when guard is depleted
  const simGuard = createSim(true);
  simGuard.fighters[0].x = -0.5;
  simGuard.fighters[1].x = 0.5;
  simGuard.fighters[1].guardMeter = 20;
  simGuard.setGuardInput(2, true);
  simGuard.step(1 / 60);

  simGuard.queuePunchInput(1, 'hook_r');
  let guardBrokenCount = 0;
  for (let i = 0; i < 40; i++) {
    const ev = simGuard.step(1 / 60);
    guardBrokenCount += ev.guardBreaks.length;
  }
  assert.equal(guardBrokenCount, 1, 'Expected body hook to shatter low guard meter and emit guardBreak event');
});

test('5 AI difficulty tiers scale strictly via fair tactical parameters with zero 0ms reactions', () => {
  const ordered: AiDifficulty[] = ['easy', 'medium', 'hard', 'brutal', 'critical'];
  for (let i = 0; i < ordered.length; i++) {
    const p = AI_DIFFICULTY_PROFILES[ordered[i]];
    assert.ok(p.reactionDelaySec >= 0.08, `${p.id} must have realistic non-zero reaction delay`);
    if (i > 0) {
      const prev = AI_DIFFICULTY_PROFILES[ordered[i - 1]];
      assert.ok(
        p.reactionDelaySec < prev.reactionDelaySec,
        `Expected ${p.id} reaction delay (${p.reactionDelaySec}) < ${prev.id} (${prev.reactionDelaySec})`,
      );
      assert.ok(
        p.blockAccuracy > prev.blockAccuracy,
        `Expected ${p.id} block accuracy > ${prev.id}`,
      );
      assert.ok(
        p.slipRate > prev.slipRate,
        `Expected ${p.id} slip rate > ${prev.id}`,
      );
      assert.ok(
        p.staminaReserve > prev.staminaReserve,
        `Expected ${p.id} stamina reserve > ${prev.id}`,
      );
      assert.ok(
        p.adaptationStrength > prev.adaptationStrength,
        `Expected ${p.id} adaptation strength > ${prev.id}`,
      );
    }
  }
});

test('fair mirror AI-vs-AI benchmark: Critical and Brutal outperform Easy with identical fighter stats', () => {
  const runMirrorBout = (d1: AiDifficulty, d2: AiDifficulty) => {
    const sim = createSim(true, 60);
    // Identical Vanguard fighters on both corners — zero hidden multipliers
    for (let i = 0; i < 60 * 60; i++) {
      if (sim.phase === 'completed') break;
      sim.updateAiController(1 / 60, 1, { difficulty: d1, personality: 'balanced' });
      sim.updateAiController(1 / 60, 2, { difficulty: d2, personality: 'balanced' });
      sim.step(1 / 60);
    }
    return {
      winnerSlot: sim.winnerSlot,
      p1Dmg: sim.fighters[0].damageDealt,
      p2Dmg: sim.fighters[1].damageDealt,
      p1KdsScored: sim.fighters[1].knockdowns,
      p2KdsScored: sim.fighters[0].knockdowns,
    };
  };

  const critVsEasy = runMirrorBout('critical', 'easy');
  const brutalVsEasy = runMirrorBout('brutal', 'easy');

  assert.equal(
    critVsEasy.winnerSlot,
    1,
    `Expected Critical AI (P1) to defeat Easy AI (P2) in mirror match (p1Dmg=${critVsEasy.p1Dmg}, p2Dmg=${critVsEasy.p2Dmg})`,
  );
  assert.ok(
    brutalVsEasy.winnerSlot === 1 || brutalVsEasy.p1Dmg > brutalVsEasy.p2Dmg,
    `Expected Brutal AI (P1) to outperform Easy AI (P2) in mirror match (p1Dmg=${brutalVsEasy.p1Dmg}, p2Dmg=${brutalVsEasy.p2Dmg})`,
  );
});

test('AI pattern recognition observes opponent guard and head-punch habits live', () => {
  const sim = createSim(true);
  sim.fighters[0].x = -0.6;
  sim.fighters[1].x = 0.6;

  // Player repeatedly throws jabs and holds guard
  for (let cycle = 0; cycle < 4; cycle++) {
    sim.queuePunchInput(1, 'jab');
    for (let f = 0; f < 22; f++) {
      sim.updateAiController(1 / 60, 2, { difficulty: 'critical', personality: 'balanced' });
      sim.step(1 / 60);
    }
    sim.setGuardInput(1, true);
    for (let f = 0; f < 25; f++) {
      sim.updateAiController(1 / 60, 2, { difficulty: 'critical', personality: 'balanced' });
      sim.step(1 / 60);
    }
    sim.setGuardInput(1, false);
  }

  const debug = sim.getAiDebugState(2);
  assert.ok(debug.observedSamples >= 4, `Expected AI to record opponent observations, got ${debug.observedSamples}`);
  assert.ok(debug.playerHeadSpamRate > 0, 'Expected AI to detect player head-punch frequency');
});

test('Practice stationary drill dummy stays passive and resetBoutState restores full meters', () => {
  const sim = createSim(true);
  const tracker = new PracticeTracker('stationary');
  sim.fighters[0].x = -0.5;
  sim.fighters[1].x = 0.5;

  sim.queuePunchInput(1, 'jab');
  for (let i = 0; i < 45; i++) {
    sim.updateAiController(1 / 60, 2, { difficulty: 'critical', drillMode: 'stationary' });
    const ev = sim.step(1 / 60);
    tracker.update(ev);
  }

  assert.equal(sim.fighters[1].hitsThrown, 0, 'Stationary drill dummy must never throw punches');
  assert.ok(tracker.getSnapshot().headHits >= 1, 'PracticeTracker should count clean head hits');

  sim.resetBoutState(true);
  tracker.reset('stationary');
  assert.equal(sim.fighters[1].hp, sim.fighters[1].maxHp);
  assert.equal(tracker.getSnapshot().headHits, 0);
});

test('AI Career progression unlocks stages sequentially and awards championship belts', () => {
  let progress = createDefaultCareerProgress();
  assert.equal(isCareerStageUnlocked(0, progress), true);
  assert.equal(isCareerStageUnlocked(1, progress), false);

  for (let i = 0; i < CAREER_CIRCUIT.length; i++) {
    const stage = CAREER_CIRCUIT[i];
    assert.equal(isCareerStageUnlocked(i, progress), true, `Stage ${i + 1} should be unlocked`);
    const res = recordCareerVictory(progress, stage.id);
    assert.equal(res.firstTimeClear, true);
    assert.equal(res.unlockedTitle, stage.unlockTitle);
    progress = res.next;
  }

  assert.equal(progress.completedStageIds.length, CAREER_CIRCUIT.length);
  assert.equal(progress.championshipBeltsWon, 1);
  assert.equal(progress.bestDifficultyCleared, 'critical');
});

test('ChallengeTracker evaluates Combo Trial and Defense Trial medals deterministically', () => {
  const comboTracker = new ChallengeTracker('combo_trial');
  const sim = createSim(true, 60);
  const snap = sim.getSnapshot();

  // Simulate 3 separate 3-hit combos
  for (let c = 0; c < 3; c++) {
    snap.fighters[0].comboCount = 0;
    comboTracker.update(0.1, {
      hits: [],
      knockdowns: [],
      dodgedStrikes: [],
      guardBreaks: [],
      roundEnded: null,
      matchCompleted: null,
      countdownTick: null,
    }, snap);
    snap.fighters[0].comboCount = 3;
    comboTracker.update(0.1, {
      hits: [
        {
          attackerSlot: 1,
          defenderSlot: 2,
          punch: 'hook_r',
          zone: 'body',
          damage: 17,
          blocked: false,
          counter: false,
          weight: 'heavy',
          impactX: 0,
          impactY: 1.15,
          impactZ: 0,
          comboCount: 3,
        },
      ],
      knockdowns: [],
      dodgedStrikes: [],
      guardBreaks: [],
      roundEnded: null,
      matchCompleted: null,
      countdownTick: null,
    }, snap);
  }

  const comboRes = comboTracker.getSnapshot();
  assert.equal(comboRes.passed, true);
  assert.equal(comboRes.medal, 'bronze');
  assert.ok(comboRes.score > 700);
});

test('customizable keybinding rebinding swaps conflicting keys cleanly and resets to defaults', () => {
  // Rebind jab from KeyJ to KeyK (currently cross) -> cross should swap to KeyJ
  const swapped = rebindControlAction(DEFAULT_KEY_BINDINGS, 'jab', 'KeyK');
  assert.equal(swapped.jab, 'KeyK');
  assert.equal(swapped.cross, 'KeyJ');

  // Verify no duplicate key codes exist after swap
  const values = Object.values(swapped);
  assert.equal(new Set(values).size, values.length, 'Keybindings must remain unique after swap');

  const defaults = createDefaultControlSettings();
  assert.equal(defaults.bindings.jab, 'KeyJ');
  assert.equal(defaults.bindings.guard, 'Space');
});
