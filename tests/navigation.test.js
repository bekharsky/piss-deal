import assert from 'node:assert/strict';
import test from 'node:test';
import { createNavigation } from '../src/world/navigation.js';

const bounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
const wall = { minX: .12, maxX: .13, minZ: -2, maxZ: 2, height: 1 };
const point = (x, y = .5, z = 0) => ({ x, y, z });

test('a route from the hero traces clear steps around a wall to the cache', () => {
  const nav = createNavigation({ bounds, colliders: [{ minX: -.5, maxX: .5, minZ: -3, maxZ: 3, height: 2 }] });
  nav.routeTo(-4.5, .5);
  const route = nav.pathFrom(4.5, .5);
  assert.deepEqual(route[0], { x: -4.5, z: .5 });
  assert.deepEqual(route.at(-1), { x: 4.5, z: .5 });
  assert.ok(route.some(step => Math.abs(step.z) > 3));
  assert.ok(route.slice(1).every(({ x, z }, i) => nav.lineClear(route[i].x, route[i].z, x, z, .56)));
});

test('lazy routes use the latest origin and discard paths after the obstacles change', () => {
  let active = [];
  const nav = createNavigation({ bounds, dynamicColliders: () => active });
  const cache = { x: 4.5, z: .5 };
  nav.routeTo(4.5, .5);
  nav.routeTo(-4.5, .5);
  assert.deepEqual(nav.pathFrom(cache.x, cache.z)[0], { x: -4.5, z: .5 });
  active = [{ minX: -.5, maxX: .5, minZ: -10, maxZ: 10, height: 2 }];
  nav.refresh();
  assert.deepEqual(nav.pathFrom(cache.x, cache.z), []);
  nav.routeTo(-4.5, .5);
  assert.equal(nav.pickupPoint(cache, .5), null);
  assert.deepEqual(nav.pickupPoint({ x: -3.5, z: .5 }, .5), { x: -3.5, z: .5 });
});

test('segments cannot skip thin obstacles in either direction or at zero length', () => {
  const nav = createNavigation({ bounds, colliders: [wall] });
  for (const [a, b] of [[0, 1], [1, 0], [.125, .125], [.125, 1], [0, .125]]) {
    assert.equal(nav.lineClear(a, 0, b, 0, 0), false);
    assert.equal(nav.lineClear3D(point(a), point(b)), false);
  }
  assert.equal(nav.lineClear(0, 0, 0, 0, 0), true);
  assert.equal(nav.lineClear(0, 3, 1, 3, 0), true);
});

test('3D queries respect height, radius, grazing faces and world boundaries', () => {
  const nav = createNavigation({ bounds, colliders: [wall] });
  assert.equal(nav.lineClear3D(point(0, 1), point(1, 1)), true, 'Exact roof contact is clear');
  assert.equal(nav.lineClear3D(point(0, 1.01), point(1, 1.01), .02), false);
  assert.equal(nav.lineClear3D(point(0, -.1), point(1, -.1)), true);
  assert.equal(nav.lineClear3D(point(0, 2), point(1, 2)), true);
  assert.equal(nav.lineClear3D(point(0, 2), point(.125, .5)), false);
  assert.equal(nav.lineClear(0, 2, 1, 2, 0), true, 'Grazing side is clear');
  assert.equal(nav.lineClear(0, 2, 1, 2, .01), false);
  assert.equal(nav.lineClear(0, 3, 11, 3, 0), false);
  assert.equal(nav.lineClear3D(point(-11, 2), point(0, 2)), false);
  assert.equal(nav.lineClear3D(point(-11, 2), point(0, 2), 0, { allowOutsideOrigin: true }), true);
  assert.equal(nav.lineClear3D(point(-11, .5), point(1, .5), 0, { allowOutsideOrigin: true }), false);
  assert.equal(nav.lineClear(0, 3, 10, 3, 0), true);
  assert.equal(nav.lineClear(0, 3, 10, 3, .01), false);
});

test('short rays and expanded radii still find a collider crossing a spatial bucket boundary', () => {
  const nav = createNavigation({ bounds, colliders: [{ minX: -4.05, maxX: -3.95, minZ: -5, maxZ: -3, height: 2 }] });
  assert.equal(nav.lineClear3D(point(-4.2, .5, -4.5), point(-4.01, .5, -4.5)), false);
  assert.equal(nav.lineClear3D(point(-3.9, .5, -3.5), point(-3.8, .5, -3.5), .06), false);
  assert.equal(nav.lineClear3D(point(-4.2, .5, -4), point(-3.8, .5, -4)), false);
  assert.equal(nav.lineClear3D(point(-4.2, 2.1, -4), point(-3.8, 2.1, -4)), true);
  assert.equal(nav.canStandAt(-3.9, -3.5, .04), true);
});

test('dynamic collision data is read once per segment and reflects moving obstacles', () => {
  let calls = 0, active = [];
  const nav = createNavigation({ bounds, dynamicColliders() { calls++; return active; } });
  calls = 0;
  assert.equal(nav.lineClear(-9, 0, 9, 0, 0), true);
  assert.equal(calls, 1);
  active = [wall];
  assert.equal(nav.lineClear3D(point(-9), point(9)), false);
  assert.equal(calls, 2);
  active = [];
  assert.equal(nav.lineClear3D(point(-9), point(9)), true);
});

test('fast movement and knockback cannot tunnel through walls and still slide', () => {
  const nav = createNavigation({ bounds, colliders: [wall] });
  const actor = { x: -1, z: 0 };
  nav.move(actor, 3, .5, .05);
  assert.equal(actor.x, -1);
  assert.equal(actor.z, .5);
  actor.x = .125;
  nav.move(actor, -1, 0, .05);
  assert.ok(actor.x < 0, 'An embedded actor can escape');
});

test('fleeing from a fixed impact turns along walls and map edges without a player route', () => {
  const nav = createNavigation({ bounds, colliders: [{ minX: 4, maxX: 5, minZ: -2, maxZ: 2, height: 3 }] });
  assert.ok(nav.flee(2, 0, 0, 0, Math.PI / 2).x > 0, 'The chosen direction leads away from the player');
  const actor = { x: 3.35, z: 0 };
  let heading = Math.PI / 2;
  for (let i = 0; i < 180; i++) {
    const direction = nav.flee(actor.x, actor.z, 0, 0, heading);
    heading = Math.atan2(direction.x, direction.z);
    nav.move(actor, direction.x * .06, direction.z * .06, .55);
    assert.equal(nav.canStandAt(actor.x, actor.z, .55), true);
  }
  assert.ok(Math.hypot(actor.x, actor.z) > 6, 'A wall does not trap the civilian beside the player');
  const edge = nav.flee(9.35, 0, 0, 0, Math.PI / 2);
  assert.ok(Math.abs(edge.z) > .5, 'A civilian at the map edge turns sideways');
});
