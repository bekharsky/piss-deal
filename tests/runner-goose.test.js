import assert from 'node:assert/strict';
import test from 'node:test';
import { createRunnerRun } from '../src/runner/course.js';

function gooseCourse() {
  const run = createRunnerRun({
    length: 300, riderKinds: ['goose'], lanes: [-3, 0, 3],
    roadworkKinds: [], tramChance: 0, crossingPoints: [], random: () => .6,
    startSpeed: 9, speedLimit: 9, acceleration: 0,
  });
  const state = run.state;
  // Past the spawn window, so only the geese added below are on the road.
  state.distance = 240;
  state.elapsed = 100;
  state.x = 0;
  state.lane = 1;
  return { run, state };
}

function gooseAgent({ id, lane, x, progress, row }) {
  return {
    id, lane, row, safeLane: 1, kind: 'goose', color: 'goose', x, progress, speed: 3.35,
    hp: 1.5, alive: true, hit: false, passed: false, hitUntil: 0, size: .58, hitHeight: .78,
    z: 0, goosePhase: 'lane', heading: 0,
  };
}

function gooseRun() {
  const { run, state } = gooseCourse();
  const goose = gooseAgent({ id: 1, lane: 0, x: -3, progress: 250, row: 1 });
  state.traffic.push(goose);
  return { run, state, goose };
}

function pairedGooseRun() {
  const { run, state } = gooseCourse();
  const left = gooseAgent({ id: 1, lane: 0, x: -3, progress: 260, row: 7 });
  const right = gooseAgent({ id: 2, lane: 2, x: 3, progress: 260, row: 7 });
  state.traffic.push(left, right);
  return { run, state, left, right };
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

test('paired geese keep their spacing while attacking', () => {
  const { run, left, right } = pairedGooseRun();
  for (let i = 0; i < 60; i++) run.update(1 / 60);
  assert.equal(left.goosePhase, 'attack');
  assert.equal(right.goosePhase, 'attack');
  assert.ok(Math.abs(left.attackOffset - right.attackOffset) >= 1.2);
  assert.ok(Math.abs(left.x - right.x) >= 1.2, 'The pair stays side by side');
});
