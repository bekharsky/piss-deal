import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Resolve the browser import map's Three.js entry to the same bundled module.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'three') specifier = new URL('../vendor/three-0.180.0/build/three.module.min.js', import.meta.url).href;
    if (specifier.startsWith('three/addons/')) specifier = new URL(`../vendor/three-0.180.0/examples/jsm/${specifier.slice(13)}`, import.meta.url).href;
    return nextResolve(specifier, context);
  }
});
const THREE = await import('three');
const { createLiquidStream, maxGroundSprayRange } = await import('../src/combat/liquid.js');
const { arenaGooseHealth } = await import('../src/arena/arena-balance.js');
const { createArenaGoose, prepareArenaGooseModel } = await import('../src/arena/arena-goose.js');

function setup(refraction = true, options = {}) {
  const scene = new THREE.Scene();
  const hits = [], impacts = [];
  const stream = createLiquidStream(scene, { lineClear3D: () => true }, (enemy, direction, impact) => {
    hits.push(direction.clone());
    impacts.push({ ...impact });
    if (typeof enemy.hp === 'number') { enemy.hp -= impact.damage; enemy.alive = enemy.hp > 0; }
  }, { refraction, ...options });
  const emitter = new THREE.Object3D();
  emitter.position.set(0, 1.23, 0);
  const facing = { dx: 0, dz: 1 };
  const surface = scene.children.find(mesh => mesh.userData.prewarm && mesh.geometry?.isBufferGeometry && !mesh.isInstancedMesh);
  const droplets = scene.children.find(mesh => mesh.isInstancedMesh);
  const advance = (frames, firing, enemies = []) => {
    let state;
    for (let i = 0; i < frames; i++) state = stream.update(1 / 60, firing, emitter, facing, enemies);
    return { ...state };
  };
  return { stream, surface, droplets, advance, hits, impacts };
}

test('maximum ground spray range matches the fully charged landing marker', () => {
  const { advance } = setup(false, { scale: 1.5 });
  assert.equal(advance(90, true).range, maxGroundSprayRange(1.23, 1.5));
});

test('empty liquid stays hidden without scheduling empty buffer uploads', () => {
  const { surface, droplets, advance } = setup();
  assert.equal(surface.visible, false);
  assert.equal(droplets.visible, false);
  const versions = [surface.geometry.attributes.position.version, droplets.instanceMatrix.version];
  advance(60, false);
  assert.equal(surface.visible, false);
  assert.equal(droplets.visible, false);
  assert.deepEqual([surface.geometry.attributes.position.version, droplets.instanceMatrix.version], versions);
});

test('enemy candidate scans stay below 800 per second of spray', () => {
  let scans = 0;
  const enemyIndex = { update() {}, collect() { scans++; return []; } };
  const { advance } = setup(false, { enemyIndex, showLandingMarker: false });

  advance(60, true);

  assert.ok(scans > 0);
  assert.ok(scans < 800, `Expected throttled enemy scans, got ${scans}`);
});

const target = (x, z, hp = 100) => ({ alive: true, x, z, hp, hitHeight: .3, size: .43 });

test('early geese take two direct hits at low and full pressure', () => {
  for (const charged of [false, true]) {
    const { advance, impacts } = setup();
    const enemy = target(0, charged ? 7.5 : .7, arenaGooseHealth(1));
    if (charged) advance(120, true);
    for (let burst = 0; burst < 30 && enemy.alive; burst++) {
      advance(5, true, [enemy]);
      advance(5, charged, [enemy]);
    }
    assert.equal(enemy.alive, false);
    assert.ok(impacts.every(hit => !hit.groundSplash), 'Count direct contacts only');
    assert.equal(impacts.length, 2);
  }
});

test('goose health increases by one after each three-level difficulty block', () => {
  prepareArenaGooseModel();
  for (const [level, hp] of [[1, 2], [3, 2], [4, 3], [6, 3], [7, 4], [9, 4], [10, 5]]) {
    assert.equal(createArenaGoose(level).hp, hp);
  }
});

test('one short close tap leaves an early goose needing one more hit', () => {
  const { advance, impacts } = setup();
  const enemy = target(0, .7, arenaGooseHealth(1));
  advance(5, true, [enemy]);
  advance(60, false, [enemy]);
  assert.equal(impacts.length, 1);
  assert.equal(enemy.hp, 1);
  assert.equal(enemy.alive, true);
  assert.ok(impacts.every(hit => hit.charge < .1));
});

test('charged liquid keeps stronger knockback after release with fixed direct damage', () => {
  const near = setup(), far = setup();
  const closeEnemy = target(0, .7), farEnemy = target(0, 7.5);
  near.advance(5, true, [closeEnemy]);
  near.advance(60, false, [closeEnemy]);
  far.advance(90, true);
  const released = far.advance(90, false, [farEnemy]);
  assert.equal(released.charge, 0, 'Current pressure is already reset');
  assert.ok(far.impacts.length > 0);
  const weak = near.impacts.find(hit => !hit.groundSplash);
  const strong = far.impacts.find(hit => !hit.groundSplash);
  assert.ok(weak && strong, 'Both near and far shots make direct contact');
  assert.equal(weak.damage, 1);
  assert.equal(strong.damage, 1);
  assert.ok(strong.knockback > weak.knockback * 2.5);
  assert.ok(strong.charge > .8, 'Impact uses the pressure at launch');
});

test('off-target ground splashes do less damage than a direct short burst', () => {
  const direct = setup(), splash = setup();
  const enemy = target(0, .7);
  direct.advance(5, true, [enemy]);
  direct.advance(60, false, [enemy]);
  const bystander = target(.65, .9);
  splash.advance(5, true, [bystander]);
  splash.advance(60, false, [bystander]);
  assert.ok(splash.impacts.length > 0);
  assert.ok(splash.impacts.every(hit => hit.groundSplash));
  assert.ok(splash.impacts[0].damage < direct.impacts[0].damage * .65);
});

test('a newly powered side stream shares the main jet cooldown despite a younger simulation clock', () => {
  let now = 100;
  const main = setup(true, { getHitTime: () => now });
  const side = setup(true, { getHitTime: () => now, showLandingMarker: false });
  const enemy = target(0, .7);
  main.advance(5, true, [enemy]);
  main.advance(60, false, [enemy]);
  assert.equal(main.impacts.length, 1);
  side.advance(5, true, [enemy]);
  side.advance(60, false, [enemy]);
  assert.equal(side.impacts.length, 0, 'A fan cannot bypass the shared hit interval');
  now += .2;
  side.advance(5, true, [enemy]);
  side.advance(60, false, [enemy]);
  assert.equal(side.impacts.length, 1, 'The side stream works as soon as the real cooldown expires');
});

test('stream and drops appear, finish falling after release, and reset for another burst', () => {
  const { stream, surface, droplets, advance } = setup();
  advance(90, true);
  assert.equal(surface.visible, true);
  assert.ok(surface.geometry.drawRange.count > 0);
  assert.equal(droplets.visible, true);
  assert.ok(droplets.count > 0);
  advance(1, false);
  assert.ok(surface.visible || droplets.visible, 'Released liquid remains in flight');
  advance(180, false);
  assert.equal(surface.visible, false);
  assert.equal(droplets.visible, false);
  advance(90, true);
  stream.clear();
  assert.equal(surface.visible, false);
  assert.equal(droplets.visible, false);
  assert.equal(droplets.count, 0);
  advance(90, true);
  assert.equal(surface.visible, true);
  assert.equal(droplets.visible, true);
});

test('opaque liquid preserves pressure, range, and collision damage', () => {
  const desktop = setup(), mobile = setup(false);
  for (const liquid of [desktop, mobile]) {
    assert.equal(liquid.surface.material.isMeshStandardMaterial, true);
    assert.equal(liquid.surface.material.transparent, false);
    assert.equal(liquid.surface.material.opacity, 1);
    assert.equal(liquid.surface.material.transmission, undefined);
  }
  const enemy = () => ({ alive: true, x: 0, z: 1, hitHeight: .3, size: .43 });
  assert.deepEqual(mobile.advance(90, true, [enemy()]), desktop.advance(90, true, [enemy()]));
  assert.ok(mobile.hits.length > 0);
  assert.deepEqual(mobile.hits, desktop.hits);
});

test('runner liquid clears approaching riders while roadwork obstacles survive and still collide', async () => {
  const { createRunnerRun, trafficProfile, riderHealth } = await import('../src/runner/course.js');
  for (const kind of ['bike', 'scooter', 'cone', 'tractor', 'barrier', 'trench']) {
    const run = createRunnerRun();
    const rider = ['bike', 'scooter'].includes(kind);
    const agent = { id: -1, kind, lane: 1, speed: rider ? 5.2 : 0,
      progress: 38, hp: rider ? riderHealth(kind) : 1.5,
      hitHeight: trafficProfile(kind).hitHeight, size: trafficProfile(kind).size,
      x: 0, z: -38, alive: true, hit: false, passed: false };
    run.state.traffic.push(agent);
    const scene = new THREE.Scene(), emitter = new THREE.Object3D();
    emitter.position.set(.083, 1.228, -.356);
    const stream = createLiquidStream(scene, { lineClear3D: () => true }, (target, direction, impact) => run.sprayHit(target.id, impact), { refraction: false });
    for (let frame = 0; frame < 240 && agent.alive; frame++) {
      run.update(1 / 60);
      stream.update(1 / 60, true, emitter, { dx: 0, dz: -1 }, [agent]);
    }
    assert.equal(agent.alive, !rider, kind);
    assert.equal(agent.hit, !rider, rider ? `${kind} clears before colliding` : `${kind} still collides`);
    assert.equal(run.state.cleared, rider ? 1 : 0);
    if (!rider) assert.equal(agent.hp, 1.5);
  }
});


test('runner liquid can startle either passer-by from the adjacent outer lane', async () => {
  const { createRunnerRun, trafficProfile, riderHealth } = await import('../src/runner/course.js');
  for (const [kind, side] of [['cnmroa', -1], ['nelpe', 1]]) {
    const run = createRunnerRun({ riderKinds: [kind], roadworkKinds: [] }), { hitHeight, size } = trafficProfile(kind);
    const lane = side < 0 ? 0 : 2;
    run.dodge(side);
    const agent = { id: -1, kind, x: run.lanes[lane] + side * .85, z: -38, speed: 1.8, progress: 38,
      hp: riderHealth(kind), hitHeight, size, alive: true, passed: false };
    run.state.traffic.push(agent);
    const emitter = new THREE.Object3D();
    emitter.position.set(run.lanes[lane] + .083, 1.228, -.356);
    const stream = createLiquidStream(new THREE.Scene(), { lineClear3D: () => true },
      (target, direction, impact) => run.sprayHit(target.id, impact), { refraction: false });
    for (let frame = 0; frame < 240 && !agent.passed; frame++) {
      assert.equal(run.update(1 / 60).hits, 0);
      stream.update(1 / 60, true, emitter, { dx: 0, dz: -1 }, [agent]);
    }
    assert.equal(agent.panicSide, side, kind);
    assert.ok(Math.abs(agent.x) > 3.85);
    assert.equal(agent.alive, true);
    assert.equal(run.state.cleared, 0);
  }
});

test('a brief uncharged runner spray clears bikes, but scooters survive and still cause contact damage', async () => {
  const { createRunnerRun, trafficProfile, riderHealth } = await import('../src/runner/course.js');
  for (const kind of ['bike', 'scooter']) {
    const run = createRunnerRun(), profile = trafficProfile(kind);
    const agent = { id: -1, kind, lane: 1, speed: 5.2, progress: 7.5, hp: riderHealth(kind),
      hitHeight: profile.hitHeight, size: profile.size, x: 0, z: -7.5, alive: true, hit: false, passed: false };
    run.state.traffic.push(agent);
    const scene = new THREE.Scene(), emitter = new THREE.Object3D();
    emitter.position.set(.083, 1.228, -.356);
    const stream = createLiquidStream(scene, { lineClear3D: () => true }, (target, direction, impact) => run.sprayHit(target.id, impact), { refraction: false, scale: 3.45 / 2.25 });
    let hits = 0;
    for (let frame = 0; frame < 60 && agent.alive; frame++) {
      hits += run.update(1 / 60).hits;
      stream.update(1 / 60, frame < 5, emitter, { dx: 0, dz: -1 }, [agent]);
    }
    assert.equal(agent.alive, kind === 'scooter');
    assert.equal(agent.hit, kind === 'scooter');
    assert.equal(hits, kind === 'scooter' ? 1 : 0);
    assert.equal(run.state.bonus, kind === 'scooter' ? 0 : 50);
  }
});
