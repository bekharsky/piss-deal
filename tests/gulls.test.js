import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { createGullFlight, GULL_COUNT, RUNNER_GULL_COUNT } from '../src/actors/gull-flight.js';
import { createSprayAim } from '../src/combat/spray-aim.js';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'three') specifier = new URL('../vendor/three-0.180.0/build/three.module.min.js', import.meta.url).href;
  if (specifier.startsWith('three/addons/')) specifier = new URL(`../vendor/three-0.180.0/examples/jsm/${specifier.slice(13)}`, import.meta.url).href;
  return nextResolve(specifier, context);
} });
const THREE = await import('three');
const { createSpraySystem } = await import('../src/combat/spray-system.js');
const { createSeagulls } = await import('../src/actors/seagulls.js');

function setup(value = .1, runner = false, options = {}) {
  const impacts = [], player = { x: 0, z: 0, radius: .74 };
  const flight = createGullFlight({ random: () => value, onImpact: impact => impacts.push(impact), ...options });
  flight.reset(player, runner);
  const advance = (seconds, config = {}) => {
    for (let i = 0; i < Math.round(seconds * 120); i++) flight.update(1 / 120, player, { scroll: runner ? 15 : 0, ...config });
  };
  return { flight, player, impacts, advance };
}

test('a single gull makes one attack, then the whole flock stays away before the next visit', () => {
  assert.equal(GULL_COUNT, 3);
  for (const value of [.1, .9]) for (const runner of [false, true]) {
    const { flight, impacts, advance } = setup(value, runner);
    const visible = bird => bird.phase !== 'waiting' && bird.phase !== 'away';
    advance(8);
    assert.equal(flight.birds.filter(visible).length, 0);
    let departures = 0, lastExit = -Infinity;
    const ids = [];
    for (let frame = 0; frame < 100 * 120; frame++) {
      const before = flight.birds.find(visible);
      advance(1 / 120);
      const active = flight.birds.filter(visible);
      assert.ok(active.length <= 1);
      if (before && !active.length) { departures++; lastExit = frame; }
      if (!before && active.length) {
        assert.ok(frame - lastExit >= (runner ? 19 : 24) * 120);
        ids.push(active[0].id);
      }
    }
    assert.ok(departures >= 2 && departures <= 4);
    assert.ok(impacts.length >= departures && impacts.length <= departures + 1);
    assert.ok(impacts.every(hit => hit.hit && hit.type === (value < .5 ? 'drop' : 'dive')));
    assert.deepEqual(ids.slice(0, 2), [0, 1]);
  }
});

test('locked warnings allow sidesteps, runner lane changes, and braking to avoid attacks', () => {
  for (const value of [.1, .9]) for (const runner of [false, true]) {
    const { flight, player, impacts, advance } = setup(value, runner);
    while (!flight.birds.some(b => b.target)) advance(1 / 120);
    const attacking = flight.birds.find(b => b.target), x = attacking.target.x;
    player.x += 4.4; advance(3);
    assert.equal(impacts.length, 1); assert.equal(impacts[0].hit, false);
    assert.equal(impacts[0].x, x, 'The bird cannot chase a dodge');
  }
  const { flight, impacts, advance } = setup(.9, true);
  while (!flight.birds.some(b => b.target)) advance(1 / 120);
  advance(3, { scroll: 7 });
  assert.equal(impacts[0].hit, false);
});

test('gull calls are cued once per arrival, attack and departure', () => {
  for (const runner of [false, true]) {
    const cues = [];
    const { advance } = setup(.1, runner, { onCall: cue => cues.push(cue) });
    advance(26);
    assert.deepEqual(cues, ['arrival', 'attack', 'departure']);
  }
  const cues = [];
  const { advance } = setup(.1, false, { canStandAt: () => false, onCall: cue => cues.push(cue) });
  advance(26);
  assert.deepEqual(cues, ['arrival', 'departure']);
});

test('repelling cancels a dive and the next gull waits for the quiet interval', () => {
  const { flight, impacts, advance } = setup(.9);
  while (!flight.birds.some(b => b.target)) advance(1 / 120);
  const bird = flight.birds.find(b => b.target);
  assert.equal(flight.repel(bird), true); assert.equal(flight.repel(bird), false);
  assert.equal(bird.target, null); assert.equal(bird.alive, false);
  advance(3); assert.equal(impacts.length, 0);
  advance(24);
  assert.ok(flight.birds.every(gull => !gull.alive));
  advance(9);
  assert.equal(flight.birds[1].phase, 'approach');
  assert.equal(bird.alive, false);
});

test('released droppings survive repelling the bird; reset clears every pending attack', () => {
  const { flight, player, impacts, advance } = setup();
  while (!flight.birds.some(b => b.drop)) advance(1 / 120);
  const bird = flight.birds.find(b => b.drop);
  assert.equal(flight.repel(bird), true); assert.ok(bird.drop);
  advance(1); assert.equal(impacts.length, 1); assert.equal(impacts[0].hit, true);
  flight.reset(player, true);
  assert.ok(flight.birds.every(b => !b.alive && b.phase === 'waiting' && !b.drop && !b.target));
  advance(5); assert.equal(impacts.length, 1);
});

test('a blocked attack makes the gull give up after a few seconds', () => {
  for (const options of [{ canStandAt: () => false }, { lineClear3D: () => false }]) {
    const { flight, impacts, advance } = setup(.1, false, options);
    advance(30);
    assert.equal(impacts.length, 0);
    assert.equal(flight.birds[0].phase, 'away');
    assert.ok(flight.birds.every(bird => !bird.alive && !bird.target));
  }
});

test('Harbor grace delays the first sighting as well as the first attack', () => {
  const { flight, player, impacts, advance } = setup(.1);
  flight.reset(player, false, { arrivalDelay: 6 });
  advance(18);
  assert.ok(flight.birds.every(bird => bird.phase === 'waiting'));
  advance(1);
  assert.equal(flight.birds[0].phase, 'approach');
  advance(8);
  assert.equal(impacts.length, 1);
  flight.reset(player);
  advance(13);
  assert.equal(flight.birds[0].phase, 'approach');
});

test('fixed-step flight and attacks agree across frame rates; idle updates consume no game time', () => {
  const run = fps => {
    const { flight, player, impacts } = setup(.1, true);
    for (let i = 0; i < 35 * fps; i++) flight.update(1 / fps, player, { scroll: 15 });
    const snapshot = JSON.stringify(flight.birds);
    flight.update(0, player, { scroll: 15 });
    assert.equal(JSON.stringify(flight.birds), snapshot);
    return { impacts, phase: flight.birds.map(b => b.phase) };
  };
  assert.deepEqual(run(30), run(120));
});

test('manual elevation and automatic gull targeting preserve the hero’s ground heading', () => {
  const player = { x: 0, z: 0, dx: 0, dz: -1 };
  const front = { alive: true, x: 2, z: -5, hitHeight: 4 };
  const back = { alive: true, x: 0, z: 3, hitHeight: 4 };
  const blocked = { alive: true, x: 0, z: -2, hitHeight: 3 };
  const aim = createSprayAim((_hero, bird) => bird !== blocked);

  assert.equal(aim(player, [back, front], false).target, null);
  assert.equal(aim(player, [back, front, blocked], false, true).target, front);
  assert.equal(aim(player, [front], false, true).airborne, true);
  front.alive = false;
  assert.deepEqual(aim(player, [back, front, blocked], false, true), {
    dx: 0, dz: -1, airborne: false, target: null,
  });
  assert.equal(aim(player, [back, front], true).airborne, true);
  assert.deepEqual(player, { x: 0, z: 0, dx: 0, dz: -1 });
});

test('changing elevation mid-burst retains charge and can hit a flying bird with real liquid', () => {
  const scene = new THREE.Scene(), hits = [];
  const bird = { alive: true, airborne: true, x: 0, z: 5, hitHeight: 6.3, size: .62 };
  const stream = createSpraySystem(scene, { lineClear3D: () => true }, target => { hits.push(target); target.alive = false; }, { refraction: false });
  const emitter = new THREE.Object3D(); emitter.position.y = 1.23;
  const facing = { dx: 0, dz: 1 };
  const advance = n => {
    let state;
    for (let i = 0; i < n; i++) state = stream.update(1 / 60, true, emitter, facing, [bird], true);
    return { ...state };
  };
  const ground = advance(36);
  assert.equal(hits.length, 0, 'A splash on the ground cannot hit a bird overhead');
  facing.airborne = true; facing.target = bird;
  const air = advance(60);
  assert.ok(air.charge > ground.charge); assert.equal(air.charge, 1);
  assert.equal(hits.length, 1); assert.equal(hits[0], bird);
  facing.airborne = false; facing.target = null;
  assert.equal(advance(1).charge, 1);
  stream.resetPressure(); assert.ok(advance(1).charge < .02, 'A new short burst retains its usual reset');
  stream.clear(); assert.ok(scene.children.every(mesh => !mesh.visible));
});

test('air spray can repel moving birds in both arena and runner frames', () => {
  for (const runner of [false, true]) {
    const { flight, player, impacts } = setup(.9, runner);
    Object.assign(player, { dx: 0, dz: -1 });
    const emitter = new THREE.Object3D(); emitter.position.y = 1.23;
    const aim = createSprayAim(), repelled = new Set();
    const spray = createSpraySystem(new THREE.Scene(), { lineClear3D: () => true }, bird => {
      if (flight.repel(bird)) repelled.add(bird.id);
    }, { refraction: false });
    for (let frame = 0; frame < 24 * 60; frame++) {
      flight.update(1 / 60, player, { scroll: runner ? 15 : 0 });
      const approaching = flight.birds.find(bird => bird.alive);
      if (approaching) {
        const dx = approaching.x - player.x, dz = approaching.z - player.z;
        const distance = Math.hypot(dx, dz) || 1;
        player.dx = dx / distance;
        player.dz = dz / distance;
      }
      spray.update(1 / 60, true, emitter, aim(player, flight.birds, false, true), flight.birds);
    }
    assert.equal(repelled.size, 1, 'The rest of the flock stays in reserve'); assert.equal(impacts.length, 0);
  }
});

test('ambient attacks work with the real navigation and scenery on every campaign map', async () => {
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, strokeRect() {}, fillText() {}, measureText: text => ({ width: text.length * 24 }) }) }) };
  const { maps } = await import('../src/maps/index.js');
  for (const definition of maps) {
    const world = definition.create(), impacts = [];
    try {
      const player = { ...world.spawn, radius: .74 };
      const flight = createGullFlight({ random: () => .9,
        canStandAt: (...args) => world.canStandAt(...args),
        lineClear3D: (...args) => world.lineClear3D(...args), onImpact: event => impacts.push(event) });
      flight.reset(player, definition.mode === 'runner');
      for (let frame = 0; frame < 29 * 60; frame++) flight.update(1 / 60, player);
      assert.ok(impacts.some(event => event.hit), `${definition.id}: a bird can reach the player in the open`);
    } finally { world.dispose(); }
  }
});

test('the visitor enters from far away, settles and leaves reserve gulls hidden', () => {
  const { flight, impacts, advance } = setup(.1);
  advance(12);
  assert.ok(flight.birds.every(b => b.phase === 'waiting'));
  advance(.5);
  assert.equal(flight.birds[0].phase, 'approach');
  assert.ok(flight.birds[0].z < -80);
  advance(4.5);
  assert.equal(flight.birds[0].phase, 'orbit');
  assert.ok(flight.birds.every(b => !b.target));
  advance(1.2);
  assert.ok(flight.birds[0].target);
  assert.ok(flight.birds.slice(1).every(b => b.phase === 'waiting'));
  assert.equal(impacts.length, 0);
});

test('visible flight stays continuous through facade avoidance, retreat and re-entry', () => {
  for (const runner of [false, true]) {
    let wall = false;
    const { flight, player, advance } = setup(.1, runner, { lineClear3D: () => !wall });
    const bird = flight.birds[0], hidden = phase => phase === 'waiting' || phase === 'away';
    for (let frame = 0; frame < 24 * 60 && bird.phase !== 'orbit'; frame++) advance(1 / 60);
    assert.equal(bird.phase, 'orbit');
    let repelled = false, sawAway = false, sawReturn = false;
    for (let frame = 0; frame < 45 * 60; frame++) {
      wall = frame >= 15 && frame < 45;
      if (frame === 60) { repelled = flight.repel(bird); assert.equal(repelled, true); }
      const from = { x: bird.x, y: bird.hitHeight, z: bird.z, phase: bird.phase };
      flight.update(1 / 60, player, { scroll: runner ? 15 : 0 });
      if (!hidden(from.phase) && !hidden(bird.phase)) {
        assert.ok(Math.hypot(bird.x - from.x, bird.hitHeight - from.y, bird.z - from.z) < 1.2, `${from.phase} → ${bird.phase} cannot teleport`);
      }
      if (bird.phase === 'away') sawAway = true;
      const next = flight.birds[1];
      if (sawAway && next.phase === 'approach' && !sawReturn) {
        sawReturn = true; assert.ok(next.z < -80, 'Return begins with a distant approach');
      }
    }
    assert.ok(sawAway && sawReturn);
  }
});

test('retreat is rendered until the bird flies out of the frame instead of a timed visibility cut', async () => {
  const { createGameCamera } = await import('../src/world/game-camera.js');
  const scene = new THREE.Scene(), player = { x: 0, z: 0, radius: .74 };
  const gulls = createSeagulls(scene, { canStandAt: () => true, lineClear3D: () => true }, { random: () => .1 });
  gulls.reset(player, false);
  const models = scene.children[0].children.filter(node => node.isGroup);
  assert.ok(models.every(model => !model.visible));
  for (let i = 0; i < 17 * 60; i++) gulls.update(1 / 60, player);
  const bird = gulls.birds[0]; gulls.repel(bird);
  for (let i = 0; i < 1.5 * 60; i++) gulls.update(1 / 60, player, { attacks: false });
  assert.equal(models[0].visible, true, 'The old 1.4-second visibility cut is gone');
  for (let i = 0; i < 1.6 * 60; i++) gulls.update(1 / 60, player, { attacks: false });
  assert.equal(bird.phase, 'away'); assert.equal(models[0].visible, false);
  for (const [width, height, touch] of [[1280, 720, false], [390, 844, true], [844, 390, true]]) {
    const rig = createGameCamera(); rig.resize(width, height, touch); rig.frame(0, 0, 0, true); rig.camera.updateMatrixWorld(true);
    const position = new THREE.Vector3(bird.x, bird.hitHeight, bird.z).project(rig.camera);
    assert.ok(Math.abs(position.x) > 1.1 || Math.abs(position.y) > 1.1, 'Hiding happens outside the visible frame');
  }
  gulls.dispose();
});

test('restarts and map changes reuse bounded bird resources and clear all markers', () => {
  const scene = new THREE.Scene(), player = { x: 0, z: 0, radius: .74 };
  const gulls = createSeagulls(scene, { canStandAt: () => true, lineClear3D: () => true }, { random: () => .1 });
  const root = scene.children[0], geometries = new Set(); root.traverse(node => { if (node.geometry) geometries.add(node.geometry); });
  let meshCount = 0; root.traverse(node => { if (node.isMesh) meshCount++; });
  for (let i = 0; i < 30; i++) {
    gulls.reset(player, i % 2 === 0);
    assert.equal(gulls.birds.length, i % 2 === 0 ? RUNNER_GULL_COUNT : GULL_COUNT);
    for (let frame = 0; frame < 8 * 30; frame++) gulls.update(1 / 30, player);
    gulls.clear(); assert.equal(root.visible, false);
  }
  let finalCount = 0; root.traverse(node => { if (node.isMesh) { finalCount++; assert.ok(geometries.has(node.geometry)); } });
  assert.equal(finalCount, meshCount); assert.equal(scene.children.length, 1);
  gulls.dispose(); assert.equal(scene.children.length, 0);
});

test('the tram warning gull approaches on the correct track, follows the hero and then climbs away', async () => {
  const { createGameCamera } = await import('../src/world/game-camera.js');
  const scene = new THREE.Scene(), player = { x: 0, z: 0, radius: .74 }, calls = [];
  const gulls = createSeagulls(scene, { canStandAt: () => true, lineClear3D: () => true }, { onCall: cue => calls.push(cue) });
  const cue = scene.getObjectByName('Rear tram warning gull');
  const ambient = scene.children[0].children[0];
  assert.equal(cue.children[0].geometry, ambient.children[0].geometry);
  const cameras = [[1440, 900, false], [844, 390, true]].map(([width, height, touch]) => {
    const rig = createGameCamera();
    rig.resize(width, height, touch);
    rig.frameRunner(1, 0, true, true);
    return rig.camera;
  });
  for (const x of [-2.2, 2.2]) {
    gulls.reset(player, true);
    assert.equal(cue.visible, false);
    const tram = { x, spawnTime: 10 };
    gulls.updateTramWarning(10, tram, 0);
    assert.equal(cue.visible, true);
    assert.equal(cue.position.x, x);
    for (const camera of cameras) assert.ok(cue.position.clone().project(camera).y < -1);
    gulls.updateTramWarning(10.6, tram, x);
    assert.ok(Math.abs(cue.position.x - x) < .03);
    const trailedDistance = cue.position.z;
    gulls.updateTramWarning(11.05, tram, x / 2);
    assert.ok(Math.abs(cue.position.x - x / 2) < .03, 'The gull follows a change of lane');
    assert.equal(cue.position.z, trailedDistance, 'The gull holds a short distance behind the hero');
    for (const camera of cameras) assert.ok(Math.abs(cue.position.clone().project(camera).y) < 1);
    gulls.updateTramWarning(11.55, tram, -x);
    assert.ok(Math.abs(cue.position.x) < Math.abs(x / 2));
    assert.ok(Math.sign(cue.position.x) === Math.sign(x), 'The bird banks toward center as the hero steers away');
    gulls.updateTramWarning(12.65, tram, -x);
    for (const camera of cameras) assert.ok(cue.position.clone().project(camera).y > 1);
    gulls.updateTramWarning(12.72, tram, -x);
    assert.equal(cue.visible, false);
    assert.equal(gulls.birds.length, RUNNER_GULL_COUNT);
    gulls.updateTramWarning(10.5, { ...tram, hit: true }, x);
    assert.equal(cue.visible, false);
  }
  assert.deepEqual(calls, ['attack', 'attack']);
  gulls.dispose();
});
