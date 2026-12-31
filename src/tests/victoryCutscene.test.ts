import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  VICTORY_CUTSCENE_DURATION_SEC,
  VictoryCutsceneDirector,
} from '../game/victoryCutscene.ts';

test('victory cutscene progresses cleanly through all 4 slow-motion beats with belt presentation transitions', () => {
  const director = new VictoryCutsceneDirector({
    winnerSlot: 1,
    winnerName: 'Marcus Vance',
    winnerNickname: 'Vanguard',
    winReason: 'ko',
  });

  // Beat 1: Slow-motion KO triumph reaction (belt still hidden)
  const startFrame = director.step(0.016);
  assert.equal(startFrame.active, true);
  assert.equal(startFrame.finished, false);
  assert.equal(startFrame.beat, 'slowmo_reaction');
  assert.equal(startFrame.beltMode, 'hidden');
  assert.ok(startFrame.timeScale <= 0.35, 'reaction beat must run in slow motion');
  assert.equal(startFrame.chyronEyebrow, 'KNOCKOUT VICTORY');

  // Step into Beat 2: Championship Belt Presentation
  let sawPresentationEntry = false;
  let sawHoistEntry = false;
  let presentationFrame = startFrame;
  for (let i = 0; i < 60; i++) {
    presentationFrame = director.step(0.05);
    if (presentationFrame.enteredBeltPresentation) sawPresentationEntry = true;
  }
  assert.equal(sawPresentationEntry, true, 'must emit enteredBeltPresentation trigger once');
  assert.equal(presentationFrame.beat, 'belt_presentation');
  assert.equal(presentationFrame.beltMode, 'presenting');
  assert.ok(presentationFrame.beltTransition > 0.2 && presentationFrame.beltTransition <= 1);

  // Step into Beat 3: Slow-motion Overhead Belt Hoist
  let hoistFrame = presentationFrame;
  for (let i = 0; i < 50; i++) {
    hoistFrame = director.step(0.05);
    if (hoistFrame.enteredBeltHoist) sawHoistEntry = true;
  }
  assert.equal(sawHoistEntry, true, 'must emit enteredBeltHoist trigger once');
  assert.equal(hoistFrame.beat, 'belt_hoist');
  assert.equal(hoistFrame.beltMode, 'hoisted');
  assert.equal(hoistFrame.spotlightFocus, 1.0);
  assert.ok(hoistFrame.timeScale <= 0.4, 'belt hoist must run in slow motion');

  // Step into Beat 4 & completion: Champion Pose with belt secured on waist
  let finalFrame = hoistFrame;
  let sawPoseBeat = false;
  for (let i = 0; i < 90; i++) {
    finalFrame = director.step(0.05);
    if (finalFrame.beat === 'champion_pose' && !finalFrame.finished) {
      sawPoseBeat = true;
      assert.equal(finalFrame.beltMode, 'waist_secured');
    }
  }
  assert.equal(sawPoseBeat, true, 'must visit champion_pose before finishing');
  assert.equal(finalFrame.finished, true);
  assert.equal(finalFrame.active, false);
  assert.equal(finalFrame.progress, 1);
});

test('victory cutscene skip completes immediately and reducedMotion keeps camera orbit steady', () => {
  const director = new VictoryCutsceneDirector({
    winnerSlot: 2,
    winnerName: 'Ren Takahashi',
    winnerNickname: 'Cobalt Flash',
    winReason: 'decision',
    reducedMotion: true,
  });

  const hoistA = director.seek(4.8);
  const hoistB = director.seek(6.4);
  assert.equal(hoistA.beat, 'belt_hoist');
  assert.equal(hoistB.beat, 'belt_hoist');
  // In reducedMotion, horizontal camera angle stays centered (x === 0)
  assert.equal(Math.abs(hoistA.cameraOffset.x) < 0.001, true);
  assert.equal(Math.abs(hoistB.cameraOffset.x) < 0.001, true);

  const skipped = director.skip();
  assert.equal(skipped.finished, true);
  assert.equal(skipped.active, false);
  assert.equal(skipped.elapsedSec, VICTORY_CUTSCENE_DURATION_SEC);
});
