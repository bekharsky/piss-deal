import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'three') specifier = new URL('../vendor/three-0.180.0/build/three.module.min.js', import.meta.url).href;
  if (specifier.startsWith('three/addons/')) specifier = new URL(`../vendor/three-0.180.0/examples/jsm/${specifier.slice(13)}`, import.meta.url).href;
  return next(specifier, context);
} });
const THREE = await import('three');
const { createMeshBatch } = await import('../src/models/mesh-batch.js');
const { createHelsinkiTramModel } = await import('../src/models/helsinki-tram.js');
const { addTree } = await import('../src/maps/vegetation.js');
const { registerBuilding, createBuildingVisibility } = await import('../src/world/building-visibility.js');
const { disposeObject } = await import('../src/world/dispose.js');

test('multi-colour box batches preserve vertex colours and indices beyond 16 bits', () => {
  const batch = createMeshBatch('Large box batch');
  for (let i = 0; i < 2731; i++) batch.box(i < 2730 ? '#ff0000' : '#0000ff', i, 0, 0, 1, 1, 1);
  const root = batch.finish({ vertexColors: true });
  assert.equal(root.children.length, 1);
  const { geometry } = root.children[0];
  const firstBlueVertex = 2730 * 24;
  const colors = geometry.getAttribute('color');
  assert.equal(colors.count, 2731 * 24);
  assert.deepEqual(Array.from(colors.array.slice((firstBlueVertex - 1) * 3, (firstBlueVertex + 1) * 3)), [1, 0, 0, 0, 0, 1]);
  assert.ok(geometry.index.array instanceof Uint32Array);
  assert.equal(geometry.index.array.at(-2), firstBlueVertex + 23);
  disposeObject(root);
});

test('each tram shares its front and rear sign resources and disposes them once', () => {
  const previousDocument = globalThis.document;
  let paints = 0;
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() { paints++; } }) }) };
  try {
    const root = createHelsinkiTramModel('7');
    const signs = root.children.filter(node => node.material.map);
    assert.equal(signs.length, 2);
    assert.equal(paints, 1);
    assert.equal(signs[0].geometry, signs[1].geometry);
    assert.equal(signs[0].material, signs[1].material);
    assert.equal(signs[0].position.z, -signs[1].position.z);
    let disposals = 0;
    signs[0].material.map.addEventListener('dispose', () => disposals++);
    disposeObject(root);
    assert.equal(disposals, 1);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('scenery merges indexed and silhouette geometry, preserves colours and transfers ownership once', () => {
  const model = createMeshBatch('Mixed detail');
  const box = new THREE.BoxGeometry(), triangle = new THREE.BufferGeometry();
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  let disposals = 0;
  box.addEventListener('dispose', () => disposals++);
  triangle.addEventListener('dispose', () => disposals++);
  model.geometry('#ff0000', box); model.geometry('#00ff00', triangle);
  const root = model.finish({ vertexColors: true, roughness: .85 });
  assert.equal(root.children.length, 1); assert.equal(disposals, 2);
  const mesh = root.children[0], colors = mesh.geometry.getAttribute('color');
  assert.equal(colors.getX(0), 1); assert.equal(colors.getY(colors.count - 1), 1);
  assert.equal(mesh.material.roughness, .85);
  assert.equal(model.finish(), root); assert.equal(root.children.length, 1); assert.equal(disposals, 2);
  assert.throws(() => model.box('#fff', 0, 0, 0, 1, 1, 1), /already finished/);
  const combined = createMeshBatch('Preserved detail');
  combined.geometry(null, mesh.geometry.clone().rotateY(Math.PI / 2));
  combined.box('#0000ff', 2, 0, 0, 1, 1, 1);
  const result = combined.finish({ vertexColors: true });
  assert.equal(result.children.length, 1);
  assert.equal(result.children[0].geometry.getAttribute('color').getX(0), 1);
  let released = 0;
  result.children[0].geometry.addEventListener('dispose', () => released++);
  disposeObject(result); assert.equal(released, 1);
  disposeObject(root);
});

test('batched facade boxes preserve the original shape and order around custom geometry', () => {
  const model = createMeshBatch('Facade boxes');
  const x = 1.3, y = 2.1, z = -3.2, w = 1.7, h = .8, d = .3, turn = .37;
  model.box('#ff0000', x, y, z, w, h, d, turn);
  model.box('#ff0000', 4, 5, 6, 2, 1, 3);
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  model.geometry('#ff0000', triangle);
  model.box('#ff0000', -2, 1, 4, .5, .7, .9);
  const mesh = model.finish({ vertexColors: true }).children[0];
  const expected = new THREE.BoxGeometry(w, h, d).rotateZ(turn).translate(x, y, z);
  for (const name of ['position', 'normal', 'uv']) {
    const actual = mesh.geometry.getAttribute(name).array;
    const original = expected.getAttribute(name).array;
    for (let i = 0; i < original.length; i++) assert.ok(Math.abs(actual[i] - original[i]) < 1e-5, `${name}[${i}] changed`);
  }
  assert.deepEqual(Array.from(mesh.geometry.index.array.slice(0, 36)), Array.from(expected.index.array));
  assert.equal(mesh.geometry.index.array[36], expected.index.array[0] + 24, 'Second box uses its own vertices');
  assert.equal(mesh.geometry.getAttribute('position').count, 75);
  assert.equal(mesh.geometry.index.count, 111);
  assert.equal(mesh.geometry.getAttribute('position').getX(48), 0, 'Custom triangle remains between box runs');
  expected.dispose();
});

test('nested facade parts fade together with unique materials and reset shadows', () => {
  const model = createMeshBatch('House'); model.box('#abcdef', 0, 2, 0, 3, 4, 3);
  const root = model.finish({ vertexColors: true }), mesh = root.children[0];
  const nested = new THREE.Group(); nested.add(new THREE.Mesh(mesh.geometry, mesh.material)); root.add(nested);
  const house = registerBuilding(root);
  assert.equal(house.meshes.length, 1, 'Only original shadow casters are tracked'); assert.equal(house.materials.length, 1);
  const camera = new THREE.PerspectiveCamera(), hero = new THREE.Group();
  camera.position.set(0, 2, 10); hero.position.set(0, 0, -4);
  const visibility = createBuildingVisibility([house]); visibility.update(camera, hero, 3.45, 1);
  assert.ok(mesh.material.opacity < .2); assert.equal(mesh.castShadow, false);
  const fadedVersion = mesh.material.version;
  for (let i = 0; i < 60; i++) visibility.update(camera, hero, 3.45, 1 / 60);
  assert.equal(mesh.material.version, fadedVersion, 'An already faded building does not invalidate its shader every frame');
  hero.position.set(20, 0, -4);
  visibility.update(camera, hero, 3.45, 1);
  assert.equal(mesh.material.opacity, 1);
  assert.equal(mesh.material.version, fadedVersion, 'Fading back in uses the same shader');
  assert.equal(nested.children[0].castShadow, false);
  visibility.reset(); assert.equal(mesh.material.opacity, 1); assert.equal(mesh.castShadow, true);
  disposeObject(root);
});

test('tree variants have deterministic geometry and fit one compact scenery mesh', () => {
  for (let variant = 0; variant < 3; variant++) {
    const build = () => { const model = createMeshBatch('Tree'); addTree(model, { height: 4.4, radius: 1.2, variant }); return model.finish({ vertexColors: true }); };
    const first = build(), second = build(), mesh = first.children[0];
    assert.equal(first.children.length, 1);
    assert.ok(mesh.geometry.getAttribute('position').count < 650, 'Small tree geometry budget');
    assert.deepEqual(mesh.geometry.getAttribute('position').array, second.children[0].geometry.getAttribute('position').array);
    mesh.geometry.computeBoundingBox();
    assert.ok(mesh.geometry.boundingBox.max.y <= 4.4);
    assert.ok(mesh.geometry.boundingBox.min.y >= -1e-6);
    assert.ok([...mesh.geometry.getAttribute('normal').array].every(Number.isFinite));
    disposeObject(first); disposeObject(second);
  }
});
