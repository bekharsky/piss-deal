import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { animateHero, createHero } from '../src/actors/hero.js';
import { createSleighParts } from '../src/models/sleigh.js';
import { createSleighAssembly } from '../src/cinematics/sleigh-assembly.js';
import { createSleighIntro } from '../src/cinematics/sleigh-intro.js';
import { createVictoryFlight } from '../src/cinematics/victory-flight.js';
import { randomSleighCachePoint, sleighGuardPosts, spacedGuardPosts } from '../src/arena/sleigh-search.js';
import { arenaBalance } from '../src/arena/arena-balance.js';
import { OPENING_GOOSE_RADIUS, placeArenaBonuses, placeArenaPatrols, placeOpeningGeese } from '../src/arena/arena-layout.js';
import { maps } from '../src/maps/index.js';
import { createGameCamera } from '../src/world/game-camera.js';

test('every arena keeps its sleigh cache reachable, hidden and surrounded by valid guard posts', () => {
  globalThis.document = { createElement: () => ({ getContext: () => ({
    fillRect() {}, strokeRect() {}, fillText() {}, measureText: () => ({ width: 24 }),
  }) }) };
  for (const district of maps.filter(district => district.mode !== 'runner')) {
    const world = district.create();
    try {
      const [cache, extra] = world.pickupPoints('sleigh', .85);
      assert.ok(cache && !extra, district.id);
      assert.equal(world.pickupPoints('skates', .86).length, 1, `${district.id} has reachable speed skates`);
      const view = createGameCamera();
      view.frame(world.spawn.x, world.spawn.z, 0, true);
      const pickupHeight = { ...cache, y: 1.8 };
      assert.equal(world.lineClear3D(view.camera.position, pickupHeight), false, district.id);
      assert.equal(world.lineClear3D({ ...world.spawn, y: 2.65 }, pickupHeight), false, district.id);
      const posts = sleighGuardPosts(world, cache);
      assert.ok(posts.length >= 8, district.id);
      for (const post of posts) {
        assert.ok(world.pickupPoint(post, .65), district.id);
        assert.equal(world.lineClear(cache.x, cache.z, post.x, post.z, .6), true, district.id);
      }
    } finally { world.dispose(); }
  }
});

test('random sleigh caches stay outside the opening camera and remain guarded', () => {
  for (const district of maps.filter(district => district.mode !== 'runner')) {
    const world = district.create();
    try {
      const view = createGameCamera();
      view.resize(1440, 750, false);
      view.frameArena(world.spawn.x, world.spawn.z, 0, { instant: true });
      view.camera.updateMatrixWorld(true);
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(view.camera.projectionMatrix, view.camera.matrixWorldInverse),
      );
      const caches = Array.from({ length: 3 }, () => randomSleighCachePoint(
        world, { x: world.spawn.x, z: world.spawn.z }, .85, view.camera,
      ));
      for (const cache of caches) {
        assert.ok(cache, `${district.id} finds a hidden cache`);
        assert.ok(world.pickupPoint(cache, .85), `${district.id} cache stays reachable`);
        assert.equal(frustum.intersectsSphere(new THREE.Sphere(new THREE.Vector3(cache.x, 1.8, cache.z), 1.9)), false, district.id);
        assert.ok(sleighGuardPosts(world, cache).length >= 10, `${district.id} cache stays guarded`);
      }
      assert.ok(new Set(caches.map(cache => `${cache.x.toFixed(2)},${cache.z.toFixed(2)}`)).size > 1, `${district.id} varies the cache position`);
    } finally { world.dispose(); }
  }
});

test('each arena fills separate guard posts and distributes patrols away from the opening', () => {
  const arenas = maps.filter(district => district.mode !== 'runner');
  for (const [index, district] of arenas.entries()) {
    const world = district.create();
    try {
      const player = world.spawn;
      const strength = index + 1;
      const balance = arenaBalance(strength);
      assert.equal(balance.patrols, [16, 19, 21, 23][index]);
      assert.equal(balance.guardPursuers, [2, 3, 4, 4][index]);
      for (const [width, height] of [[1440, 750], [674, 775], [390, 840], [844, 390]]) {
        const view = createGameCamera();
        view.resize(width, height, width < height);
        view.frameArena(player.x, player.z, 0, { instant: true });
        for (let attempt = 0; attempt < 4; attempt++) {
          world.reset();
          const fromSpawn = point => Math.hypot(point.x - player.x, point.z - player.z);
          const guardFits = point => fromSpawn(point) > OPENING_GOOSE_RADIUS + 1;
          const cache = randomSleighCachePoint(world, player, 1.15, view.camera, balance.guards, guardFits);
          assert.ok(cache, district.id);
          const posts = spacedGuardPosts(world, cache, balance.guards, guardFits);
          const opening = placeOpeningGeese(world, player, view.camera, balance.openingGeese);
          assert.equal(opening.length, [2, 3, 3, 4][index], district.id);
          for (const point of opening) {
            assert.ok(fromSpawn(point) < OPENING_GOOSE_RADIUS);
            assert.ok(world.pickupPoint(point, .75));
            const target = new THREE.Vector3(point.x, .55, point.z);
            assert.ok(world.lineClear3D(view.camera.position, target, .2, { allowOutsideOrigin: true }));
            const ndc = target.project(view.camera);
            assert.ok(Math.abs(ndc.x) < .9 && Math.abs(ndc.y) < .9);
          }
          assert.equal(posts.length, [4, 5, 6, 6][index], district.id);
          for (const [i, post] of posts.entries()) {
            assert.ok(world.canStandAt(post.x, post.z, .75));
            for (const other of posts.slice(0, i)) assert.ok(Math.hypot(post.x - other.x, post.z - other.z) >= 2.6);
          }
          const away = (point, from, radius) => Math.hypot(point.x - from.x, point.z - from.z) > radius;
          const patrols = placeArenaPatrols(world, balance.patrols - opening.length, player, cache, [...posts, ...opening], 8.2);
          assert.ok(patrols.some((point, i) => patrols.slice(i + 1).some(other => !away(point, other, 3))));
          assert.equal(patrols.length + opening.length, balance.patrols, district.id);
          assert.ok([...posts, ...patrols].every(guardFits));
          for (const [i, point] of patrols.entries()) {
            assert.ok(world.canStandAt(point.x, point.z, .75));
            for (const other of patrols.slice(0, i)) assert.ok(away(point, other, 2.2));
          }
        }
      }
    } finally { world.dispose(); }
  }
});

test('sleigh search falls back to reachable ground when random probes miss', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({
    fillRect() {}, strokeRect() {}, fillText() {}, measureText: () => ({ width: 24 }),
  }) }) };
  const district = maps.find(map => map.id === 'central-station');
  const random = Math.random;
  let world, pickupPoint;
  let probes = 0;
  try {
    world = district.create();
    pickupPoint = world.pickupPoint;
    world.pickupPoint = (...args) => probes++ < 368 ? null : pickupPoint(...args);
    Math.random = () => 0;
    const view = createGameCamera();
    view.resize(1440, 750, false);
    view.frameArena(world.spawn.x, world.spawn.z, 0, { instant: true });
    const player = world.spawn;
    const guardFits = point => Math.hypot(point.x - player.x, point.z - player.z) > OPENING_GOOSE_RADIUS + 1;
    const cache = randomSleighCachePoint(world, player, 1.15, view.camera, 6, guardFits);
    assert.ok(cache, district.id);
    assert.ok(probes > 368, 'the systematic search was used');
    assert.equal(spacedGuardPosts(world, cache, 6, guardFits).length, 6);
  } finally {
    Math.random = random;
    if (world) {
      if (pickupPoint) world.pickupPoint = pickupPoint;
      world.dispose();
    }
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('arena bonuses fill open ground and stay clear of reserved spots and each other', () => {
  const arenas = maps.filter(district => district.mode !== 'runner');
  for (const [index, district] of arenas.entries()) {
    const world = district.create();
    try {
      const player = { ...world.spawn, radius: .736 };
      const [cache] = world.pickupPoints('sleigh', .85);
      const reserved = world.passageAmbushes.flatMap(({ goose, bonus }) => [goose, bonus]);
      world.routeTo(player.x, player.z);
      const bonuses = placeArenaBonuses(world, player, cache, reserved, index + 1);
      assert.equal(bonuses.length, [9, 10, 11, 11][index], district.id);
      const occupied = [player, cache, ...reserved];
      for (const { point } of bonuses) {
        assert.ok(world.pickupPoint(point, .89), district.id);
        assert.ok(occupied.every(other => Math.hypot(point.x - other.x, point.z - other.z) >= 3), district.id);
        occupied.push(point);
      }
    } finally { world.dispose(); }
  }
});

test('the turntable fits one piece per district and clears pieces when a new game starts', () => {
  const parts = createSleighParts();
  assert.equal(parts.length, maps.length);
  assert.equal(new Set(parts.map(part => part.name)).size, maps.length);
  const fields = new Map();
  const overlay = {
    hidden: true,
    querySelector(id) {
      if (!fields.has(id)) fields.set(id, { textContent: '' });
      return fields.get(id);
    },
    classList: { add() {}, remove() {} },
  };
  const assembly = createSleighAssembly(parts, overlay);
  for (const [i, { model }] of parts.entries()) {
    assembly.start(i, true);
    assert.equal(overlay.hidden, false);
    assert.equal(parts.filter(part => part.model.visible).length, i + 1);
    assert.ok(model.position.length() > 0);
    assert.equal(assembly.update(.38), false);
    assert.equal(model.position.length(), 0);
    assert.equal(fields.get('#assembly-count').textContent, `${i + 1} / ${maps.length}`);
    assert.equal(assembly.update(1.5), true);
    assert.equal(overlay.hidden, true);
  }
  assembly.start(0, false);
  assert.equal(parts.filter(part => part.model.visible).length, 1);
});

test('the final assembly plays its fanfare on opening and gives the sleigh a full turn before departure', () => {
  const parts = createSleighParts();
  const fields = { hidden: false, textContent: '' };
  const overlay = { querySelector: () => fields, classList: { add() {}, remove() {} } };
  const assembly = createSleighAssembly(parts, overlay);
  let fanfares = 0;
  assembly.start(parts.length - 1, false, null, () => {
    assert.equal(overlay.hidden, false);
    fanfares++;
  });
  assert.equal(fanfares, 1);
  assert.equal(assembly.update(2.1), false);
  assert.equal(fanfares, 1);
  const turntable = parts[0].model.parent;
  const angle = turntable.rotation.y;
  assert.ok(parts.every(({ model }) => model.visible && model.position.length() === 0));
  assert.equal(fields.textContent, '6 / 6');
  assert.equal(assembly.update(3.8), false);
  assert.ok(turntable.rotation.y - angle > 6);
  assert.equal(assembly.update(.3), true);
  assert.equal(fanfares, 1);
});

test('Santa departs with the assembled sleigh, then reveals the result once with fireworks ongoing', () => {
  for (const reduced of [false, true]) {
    const scene = new THREE.Scene();
    const flight = createVictoryFlight(scene, createSleighParts());
    const witness = { root: new THREE.Group(), body: new THREE.Group() };
    witness.root.add(witness.body);
    const sleigh = scene.getObjectByName('Assembled sleigh');
    const fireworks = scene.getObjectByName('Fireworks over Helsinki Cathedral');
    assert.equal(sleigh.children.length, 7);
    flight.resize(390, 844);
    let launches = 0;
    flight.start(witness, reduced, () => { launches++; });
    assert.equal(launches, 0);
    const start = sleigh.position.clone();
    const heading = witness.root.rotation.y;
    assert.ok(flight.active);
    const bothVisible = () => {
      flight.camera.updateMatrixWorld();
      for (const position of [sleigh.position.clone().add(new THREE.Vector3(0, 2.6, 0)),
        witness.root.position.clone().add(new THREE.Vector3(0, 1.65, 0))]) {
        position.project(flight.camera);
        assert.ok(Math.abs(position.x) < .9 && Math.abs(position.y) < .9);
      }
    };
    bothVisible();
    const takeoff = reduced ? 2.1 : 3.7;
    assert.equal(flight.update(takeoff), false);
    assert.equal(launches, 1);
    bothVisible();
    assert.equal(flight.update(reduced ? .5 : .9), false);
    assert.ok(sleigh.position.y > start.y + 8 && sleigh.position.z < start.z - 10);
    assert.notEqual(witness.root.rotation.y, heading);
    assert.equal(flight.update(reduced ? 2.3 : 4), true);
    assert.equal(sleigh.visible, false);
    assert.ok(fireworks.geometry.drawRange.count > 0);
    assert.equal(flight.active, false);
    assert.equal(flight.update(.4), false);
    for (let i = 0; i < 90; i++) {
      assert.equal(flight.update(.25), false);
      assert.ok(fireworks.geometry.drawRange.count > 0, 'Fireworks remain behind the results');
    }
    assert.equal(launches, 1);
    flight.clear();
    assert.equal(flight.visible, false);
    flight.start(witness, reduced);
    assert.ok(sleigh.visible);
    assert.equal(fireworks.geometry.drawRange.count, 0);
  }
});

test('the intro keeps the hero atlas, normals and original bind pose when animating the head', t => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({
    fillRect() {}, strokeRect() {}, fillText() {}, measureText: () => ({ width: 24 }),
    createRadialGradient: () => ({ addColorStop() {} }), beginPath() {}, arc() {}, fill() {},
  }) }) };
  t.after(() => { globalThis.document = originalDocument; });
  const atlas = new THREE.Texture();
  const source = new THREE.Mesh(
    new THREE.BoxGeometry(.4, 1.5, .4).translate(0, .75, 0),
    new THREE.MeshStandardMaterial({ map: atlas }),
  );
  source.name = 'BadBadBoy';
  const rig = createHero(source);
  const hero = rig.mesh;
  hero.scale.setScalar(2.3);
  animateHero(rig, 1, 1);
  hero.updateMatrixWorld(true);

  const overlay = { style: { setProperty() {} } };
  const intro = createSleighIntro(overlay, {
    heroModel: hero, reducedMotion: true, onImpact() {}, sleighParts: createSleighParts(),
  });
  const disposed = t.mock.fn();
  atlas.addEventListener('dispose', disposed);
  try {
    intro.update(4);
    intro.render({ render(scene) {
      const witness = scene.getObjectByName('Bad Bad Boy watching the sleigh');
      scene.updateMatrixWorld(true);
      assert.equal(witness.material.map, atlas);
      assert.equal(witness.material.onBeforeCompile, THREE.Material.prototype.onBeforeCompile);
      assert.deepEqual(witness.geometry.attributes.normal.array, hero.geometry.attributes.normal.array);
      assert.deepEqual(witness.geometry.attributes.uv.array, hero.geometry.attributes.uv.array);
      assert.ok(witness.skeleton.getBoneByName('witness-head').rotation.x < 0);

      const position = hero.geometry.attributes.position;
      const footIndex = Array.from({ length: position.count }, (_, i) => i).find(i => position.getY(i) === 0);
      const sourceFoot = hero.getVertexPosition(footIndex, new THREE.Vector3());
      const witnessFoot = witness.getVertexPosition(footIndex, new THREE.Vector3());
      assert.ok(sourceFoot.distanceTo(witnessFoot) < 1e-6);
    } });
  } finally {
    intro.dispose();
  }
  assert.equal(disposed.mock.callCount(), 0);
});
