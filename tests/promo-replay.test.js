import test from 'node:test';
import assert from 'node:assert/strict';
import { PROMO_TAKES, replayKeyAt, replayRandom } from '../src/cinematics/promo-takes.js';
import { PROMO_ARENA_RUNS } from '../src/cinematics/promo-arena-runs.js';
import { PROMO_COUNTERATTACKS } from '../src/cinematics/promo-counterattacks.js';
import { maps } from '../src/maps/index.js';
import { createRunnerRun } from '../src/runner/course.js';

test('promo gallery covers the campaign and each take has three angles and a cut', () => {
  assert.deepEqual(PROMO_TAKES.map(take => take.map), maps.map(map => map.id));
  for (const take of PROMO_TAKES) {
    assert.deepEqual(Object.keys(take.views), ['directed', 'side', 'wide']);
    assert.ok(take.cut[0] > 0 && take.cut[0] < take.duration, take.id);
  }
});

test('every arena has a separate sprint with bends and its own camera cut', () => {
  assert.deepEqual(PROMO_ARENA_RUNS.map(take => take.map), maps.filter(map => map.mode !== 'runner').map(map => map.id));
  for (const take of PROMO_ARENA_RUNS) {
    assert.ok(take.arena.path.length >= 5, take.id);
    assert.ok(take.cut[0] > 0 && take.cut[0] < take.duration, take.id);
  }
});

test('counterattacks have separate replay links and use the arena combat script', () => {
  const takes = [...PROMO_TAKES, ...PROMO_ARENA_RUNS, ...PROMO_COUNTERATTACKS];
  assert.equal(new Set(takes.map(take => take.id)).size, takes.length);
  for (const take of PROMO_COUNTERATTACKS) {
    assert.ok(take.arena.footwork.length >= 2 && take.arena.geese.length >= 2, take.id);
    assert.ok(take.arena.fightAt >= 0 && take.arena.fightAt < take.cut[0], take.id);
  }
});

for (const map of maps.filter(map => map.mode === 'runner')) {
  test(`${map.id} promo dodges clear the track at scripted speed`, () => {
    const take = PROMO_TAKES.find(take => take.map === map.id);
    const run = createRunnerRun({ ...map.runner, random: replayRandom(take.seed) });
    let nextDodge = 0;
    for (let frame = 0; frame < Math.round(take.duration * 60); frame++) {
      const elapsed = frame / 60;
      while (nextDodge < take.dodges.length && elapsed + 1e-8 >= take.dodges[nextDodge][0]) {
        run.dodge(take.dodges[nextDodge++][1]);
      }
      run.setThrottle(take.pace[replayKeyAt(take.pace, elapsed)][1]);
      const { damage, crash } = run.update(1 / 60);
      assert.equal(damage, 0, `Collision at ${elapsed}s`);
      assert.ok(!crash, `Crash at ${elapsed}s`);
    }
    assert.ok(run.state.passed >= 6);
    assert.ok(run.state.distance >= 120);
  });
}
