import assert from 'node:assert/strict';
import test from 'node:test';
import { createRunnerRun } from '../src/runner/course.js';

function gooseRun() {
  const run = createRunnerRun({
    length: 300, riderKinds: ['goose'], lanes: [-3, 0, 3],
    roadworkKinds: [], tramChance: 0, crossingPoints: [], random: () => .6,
    startSpeed: 9, speedLimit: 9, acceleration: 0,
  });
  const state = run.state;
  // Past the spawn window, so the isolated goose is the only traffic on the road.
  state.distance = 240;
  state.elapsed = 100;
  state.x = 0;
  state.lane = 1;
  const goose = {
    id: 1, lane: 0, kind: 'goose', color: 'goose', x: -3, progress: 250, speed: 3.35,
    hp: 1.5, alive: true, hit: false, passed: false, hitUntil: 0, size: .58, hitHeight: .78,
    z: -10, goosePhase: 'lane', heading: 0,
  };
  state.traffic.push(goose);
  return { run, state, goose };
}

test('a runner goose leaves its lane to intercept and bite the hero', () => {
  const { run, state, goose } = gooseRun();
  let hits = 0;
  for (let i = 0; i < 240 && !goose.hit; i++) hits += run.update(1 / 60).hits;
  assert.equal(hits, 1);
  assert.ok(goose.hit && goose.recoiling);
  assert.ok(goose.x > -3, 'The goose left its lane to reach the hero');
  assert.equal(state.invulnerable, .9, 'The bite, not the generic collision, landed');
});

test('a runner goose gives up once the hero runs past it', () => {
  const { run, state, goose } = gooseRun();
  goose.goosePhase = 'attack';
  state.distance = goose.progress + 4;
  state.invulnerable = 1;
  const result = run.update(1 / 60);
  assert.equal(result.hits, 0);
  assert.equal(goose.goosePhase, 'lane');
});

test('spraying an attacking runner goose still clears it', () => {
  const { run, goose } = gooseRun();
  run.update(.2);
  assert.equal(goose.goosePhase, 'attack');
  assert.equal(run.sprayHit(goose.id, { damage: 2 }), true);
  assert.equal(goose.alive, false);
  assert.equal(goose.cleared, true);
});
