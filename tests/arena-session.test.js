import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SKATE_SPEED_MULTIPLIER } from '../src/arena/arena-balance.js';
import { createArenaSession } from '../src/arena/arena-session.js';
import { createSleighCache } from '../src/arena/sleigh-search.js';
import { createSleighParts } from '../src/models/sleigh.js';
import { createNavigation } from '../src/world/navigation.js';

const district = { id: 'test-arena' };

function setup() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, 1.6, .1, 150);
  camera.position.set(0, 10, -9);
  camera.lookAt(0, 0, 2);
  const hip = new THREE.Group(), knee = new THREE.Group(), ankle = new THREE.Group(), skate = new THREE.Group();
  hip.add(knee); knee.add(ankle); ankle.add(skate);
  const player = {
    root: new THREE.Group(), body: new THREE.Group(), model: { material: {} },
    rig: { legs: [{ hip, knee, ankle, skate, phaseOffset: 0 }] },
    x: 0, z: 0, hp: 5, radius: .72, speed: 3.6, moveSpeed: 0, heading: 0,
    runAngle: 0, runTime: 0, runBlend: 0, tapTimer: 0, invulnerable: 0,
    powerTimer: 0, skateTimer: 0, skateBlend: 0,
  };
  const bounds = { minX: -32, maxX: 32, minZ: -32, maxZ: 32 };
  const world = {
    ...createNavigation({ bounds }),
    bounds,
    pickupPoints: kind => kind === 'sleigh' ? [{ x: 0, z: -24 }] : [],
    update() {},
  };
  const sleighCache = createSleighCache(scene, world, createSleighParts());
  const events = [], bonuses = [], pickups = [], movement = [], poweredSpray = [];
  const session = createArenaSession({
    world, scene, player, sleighCache,
    cameraRig: { camera, frameArena() {} },
    arenaCameos: { actors: [], reset() {}, clear() {}, update() {} },
    arenaBoosts: {
      add: kind => bonuses.push(kind),
      clear() {},
      update(dt, actor, onPickup) { for (const kind of pickups.splice(0)) onPickup(kind); },
    },
    medkits: { reset() {}, add: () => bonuses.push('medkit'), update() {} },
    seagulls: { update() {} },
    getTime: () => 1,
    getSprayRange: () => 6,
    isFiring: () => false,
    isPlaying: () => true,
    movePlayer(dt, firing, multiplier) { movement.push(multiplier); return false; },
    onSpray(dt, firing, targets, powered) { poweredSpray.push(powered); },
    onBoost: kind => events.push(kind),
    onGooseHit: () => events.push('hit'),
    onGooseDefeated: enemy => events.push(enemy),
    onFinish: () => events.push('part'),
  });
  return { session, player, scene, events, bonuses, pickups, movement, poweredSpray };
}

test('an arena session places the cache, places guard posts and signals collection once', context => {
  let seed = 4098;
  context.mock.method(Math, 'random', () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32));
  const { session, player, events, bonuses } = setup();
  session.start({ district, index: 0, arenaStrength: 1 });
  assert.equal(session.enemies.filter(enemy => enemy.guardPost).length, 4);
  assert.ok(bonuses.includes('skates'));
  const { x, z } = session.radarPoint;
  player.x = x;
  player.z = z;
  session.update(1 / 60, true);
  assert.equal(session.radarPoint, null);
  assert.deepEqual(events, ['part']);
  session.clear();
  session.update(1 / 60, true);
  assert.equal(session.enemies.length, 0);
  assert.equal(session.elapsed, 1 / 60);
  assert.deepEqual(events, ['part']);
});

test('a scripted arena owns its staged geese and clears them when the take restarts', () => {
  const { session, scene, events, bonuses } = setup();
  const point = { x: 10, z: 6 };
  let goose;
  session.start({ district, index: 0, arenaStrength: 1, stage(spawn) { goose = spawn(point, { random: () => .5 }); } });
  assert.deepEqual(session.enemies, [goose]);
  assert.equal(goose.root.parent, scene);
  assert.deepEqual(bonuses, []);
  session.hitGoose(goose, new THREE.Vector3(), { damage: goose.hp, knockback: 0 });
  assert.equal(goose.root.parent, null);
  assert.equal(session.defeated, 1);
  assert.deepEqual(events, ['hit', goose]);

  session.start({ district, index: 0, arenaStrength: 4, stage(spawn) { goose = spawn(point, { random: () => .5 }); } });
  assert.equal(session.defeated, 0);
  assert.equal(goose.hp, 3);
  assert.deepEqual(session.enemies, [goose]);
  session.clear();
  assert.equal(goose.root.parent, null);
});

test('boost pickups change spray and movement on simulation time and reset on exit', () => {
  const { session, events, pickups, movement, poweredSpray } = setup();
  session.start({ district, index: 0, arenaStrength: 1, stage() {} });
  pickups.push('battery', 'skates');
  session.update(.5, true);
  assert.deepEqual(events, ['battery', 'skates']);
  assert.deepEqual(poweredSpray, [true], 'The battery affects spray on the pickup step');
  assert.equal(session.boostFraction('battery'), 7.5 / 8);
  assert.equal(session.boostFraction('skates'), 7.5 / 8);
  session.update(.5, true);
  assert.deepEqual(movement, [1, SKATE_SPEED_MULTIPLIER]);
  session.clear();
  assert.equal(session.boostFraction('battery'), 0);
  assert.equal(session.boostFraction('skates'), 0);
});
