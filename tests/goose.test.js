import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'three') specifier = new URL('../vendor/three-0.180.0/build/three.module.min.js', import.meta.url).href;
  if (specifier.startsWith('three/addons/')) specifier = new URL(`../vendor/three-0.180.0/examples/jsm/${specifier.slice(13)}`, import.meta.url).href;
  return nextResolve(specifier, context);
} });
const THREE = await import('three');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { prepareArenaGooseModel, createArenaGoose, animateArenaGoose, disposeArenaGoose } = await import('../src/arena/arena-goose.js');
const { animateGoose, createGooseModel, createGooseModelInstance, gooseRig } = await import('../src/actors/goose.js');
const { createLiquidStream } = await import('../src/combat/liquid.js');
const { arenaGooseHealth } = await import('../src/arena/arena-balance.js');
const { disposeObject } = await import('../src/world/dispose.js');

test('goose wings fold flat along the flanks and open with the barred faces up', () => {
  const model = createGooseModel();
  const actor = { body: model, goose: gooseRig(model), gait: 0, speed: 0, airborne: true };
  const directions = () => actor.goose.wings.map((wing, index) => {
    const side = index === 0 ? -1 : 1;
    return {
      side,
      span: new THREE.Vector3(0, 0, 1).applyQuaternion(wing.quaternion),
      flank: new THREE.Vector3(side, 1, 0).normalize().applyQuaternion(wing.quaternion),
      // Normal to the upper wing panel in its bind pose.
      bars: new THREE.Vector3(side * .06, .04, 0).normalize().applyQuaternion(wing.quaternion),
    };
  });
  const checkFolded = () => {
    for (const { side, span, flank } of directions()) {
      assert.ok(span.z < -.99 && side * span.x < 0, 'The tips point toward the tail');
      assert.ok(side * flank.x > .99 && Math.abs(flank.y) < 1e-6, 'The feathers lie flat against both flanks');
    }
  };

  checkFolded();
  actor.wingOpen = .5;
  animateGoose(actor, 0, false);
  for (const { side, span, bars } of directions()) {
    assert.ok(side * span.x > .6 && span.z < -.6 && Math.abs(span.y) < 1e-6, 'The tips sweep out horizontally');
    assert.ok(bars.y > .7, 'The barred faces turn up as the wings open');
  }
  actor.wingOpen = 1;
  animateGoose(actor, 0, false);
  for (const { side, span, bars } of directions()) {
    assert.ok(side * span.x > .99);
    assert.ok(bars.y > .99 && bars.z > .08 && bars.z < .15, 'The bars face up and slightly forward');
  }
  for (const stroke of [1, -1]) {
    actor.gait = stroke * Math.PI / 2;
    animateGoose(actor, 0, false);
    assert.ok(directions().every(({ span }) => stroke * span.y > .9), 'Both wings stroke in the same direction');
  }
  actor.wingOpen = 0;
  actor.gait = 0;
  animateGoose(actor, 0, false);
  checkFolded();
});

test('geese load without model downloads and share geometry with independent animation and hit state', context => {
  context.mock.method(Math, 'random', () => .5);
  const loaded = [];
  context.mock.method(GLTFLoader.prototype, 'loadAsync', async url => { loaded.push(url); });
  prepareArenaGooseModel();
  assert.deepEqual(loaded, []);
  assert.equal(arenaGooseHealth(1), 2);
  const first = createArenaGoose(1), second = createArenaGoose(1);
  assert.ok([first, second].every(goose => goose.speed >= .92 && goose.speed <= 1.07));
  const meshes = enemy => { const result = []; enemy.model.traverse(node => { if (node.isMesh) result.push(node); }); return result; };
  const a = meshes(first), b = meshes(second);
  assert.equal(a.length, 1); assert.equal(a[0].isSkinnedMesh, true);
  assert.equal(a[0].geometry, b[0].geometry);
  assert.ok(a[0].geometry.attributes.position.count < 6000);
  assert.notEqual(a[0].skeleton, b[0].skeleton); assert.notEqual(first.goose.neck, second.goose.neck);
  assert.equal(a[0].material, b[0].material);
  assert.equal(a[0].geometry.attributes.skinIndex.count, a[0].geometry.attributes.position.count);
  const bounds = new THREE.Box3().setFromObject(first.root).getSize(new THREE.Vector3());
  assert.ok(Math.abs(bounds.z - 1.5) < .001, 'The reduced goose size stays consistent across instances');
  assert.ok(first.size >= bounds.x / 2 && first.size < .5, 'Collision shrinks with the body');

  first.gait = 0;
  animateArenaGoose(first, .1, false);
  assert.ok(first.goose.legs[0].rotation.x * first.goose.legs[1].rotation.x < 0);
  assert.equal(Math.abs(second.goose.legs[0].rotation.x), 0);
  const walkNeck = first.goose.neck.rotation.x;
  for (let i = 0; i < 30; i++) animateArenaGoose(first, 1 / 60, true);
  assert.ok(first.goose.neck.rotation.x > walkNeck + .4);
  first.hit = .18; animateArenaGoose(first, .01, true);
  assert.equal(a[0].material.emissive.getHexString(), 'ffe58c');
  assert.equal(b[0].material.emissive.getHexString(), '000000');
  first.hit = 0; animateArenaGoose(first, .01, false);
  assert.equal(a[0].material.emissive.getHexString(), '000000');

  let geometryDisposals = 0, materialDisposals = 0, firstDisposals = 0, secondDisposals = 0;
  const material = a[0].material;
  a[0].geometry.addEventListener('dispose', () => geometryDisposals++);
  material.addEventListener('dispose', () => materialDisposals++);
  context.mock.method(a[0].skeleton, 'dispose', () => firstDisposals++);
  context.mock.method(b[0].skeleton, 'dispose', () => secondDisposals++);
  disposeArenaGoose(first);
  assert.equal(firstDisposals, 1); assert.equal(secondDisposals, 0);
  animateArenaGoose(second, .1, false); disposeArenaGoose(second);
  assert.equal(secondDisposals, 1);
  assert.equal(geometryDisposals, 0); assert.equal(materialDisposals, 0);

});

test('the goose body can be hit by both short and charged ground spray using its actual collision profile', () => {
  for (const charged of [false, true]) {
    const enemy = createArenaGoose(1); enemy.x = 0; enemy.z = charged ? 7.5 : .7;
    const impacts = [], emitter = new THREE.Object3D(); emitter.position.y = 1.23;
    const stream = createLiquidStream(new THREE.Scene(), { lineClear3D: () => true }, (target, direction, impact) => {
      impacts.push(impact); target.hp -= impact.damage; target.alive = target.hp > 0;
    }, { refraction: false, scale: 3.45 / 2.25 });
    if (charged) for (let i = 0; i < 120; i++) stream.update(1 / 60, true, emitter, { dx: 0, dz: 1 }, []);
    for (let i = 0; i < 120 && enemy.alive; i++) stream.update(1 / 60, charged || i < 5, emitter, { dx: 0, dz: 1 }, [enemy]);
    // A short tap may make only one contact: another tap must finish the bird.
    if (enemy.alive) {
      stream.resetPressure();
      for (let i = 0; i < 120 && enemy.alive; i++) stream.update(1 / 60, i < 5, emitter, { dx: 0, dz: 1 }, [enemy]);
    }
    assert.equal(enemy.alive, false);
    assert.equal(impacts.length, 2); assert.ok(impacts.every(impact => !impact.groundSplash));
    disposeArenaGoose(enemy);
  }
});

test('runner goose templates share instance geometry and survive an arena or map reload independently', () => {
  const arena = createArenaGoose(1);
  const template = createGooseModel();
  const first = createGooseModelInstance(template), second = createGooseModelInstance(template);
  const root = new THREE.Group();
  root.add(template, first.model, second.model);
  assert.equal(first.mesh.geometry, second.mesh.geometry);
  assert.equal(first.mesh.material, second.mesh.material);
  assert.notEqual(first.mesh.skeleton, second.mesh.skeleton);
  assert.notEqual(first.mesh.material, arena.mesh.material);
  assert.notEqual(first.mesh.geometry, arena.mesh.geometry);
  assert.deepEqual(first.mesh.geometry.attributes.position.array, arena.mesh.geometry.attributes.position.array);
  let runnerGeometryDisposals = 0, arenaGeometryDisposals = 0;
  let firstSkeletonDisposals = 0, secondSkeletonDisposals = 0;
  first.mesh.geometry.addEventListener('dispose', () => runnerGeometryDisposals++);
  arena.mesh.geometry.addEventListener('dispose', () => arenaGeometryDisposals++);
  first.mesh.skeleton.dispose = () => firstSkeletonDisposals++;
  second.mesh.skeleton.dispose = () => secondSkeletonDisposals++;
  first.dispose();
  assert.equal(first.model.parent, null);
  assert.equal(firstSkeletonDisposals, 1);
  assert.equal(secondSkeletonDisposals, 0);
  assert.equal(runnerGeometryDisposals, 0);
  disposeObject(root);
  assert.equal(firstSkeletonDisposals, 1);
  assert.equal(secondSkeletonDisposals, 1);
  assert.equal(runnerGeometryDisposals, 1);
  assert.equal(arenaGeometryDisposals, 0);
  disposeArenaGoose(arena);
});
