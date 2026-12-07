import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'three') specifier = new URL('../vendor/three-0.180.0/build/three.module.min.js', import.meta.url).href;
  if (specifier.startsWith('three/addons/')) specifier = new URL(`../vendor/three-0.180.0/examples/jsm/${specifier.slice(13)}`, import.meta.url).href;
  return next(specifier, context);
} });
globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {}, strokeRect() {}, measureText: text => ({ width: text.length * 24 }) }) }) };
const THREE = await import('three');
const { baanaMap } = await import('../src/maps/baana.js');
const { harborMap } = await import('../src/maps/harbor.js');
const { createMapManager } = await import('../src/world/map-manager.js');
const { CAMEO_KINDS } = await import('../src/actors/cameos/cameo-roster.js');
const { createRunnerRun, TRAFFIC_CAPACITY } = await import('../src/runner/course.js');

test('Baana recycles scenery and traffic with bounded geometry and all rider colour variants', () => {
  const map = baanaMap.create(), run = createRunnerRun({ ...baanaMap.runner, random: () => .6 });
  assert.equal(map.mode, 'runner'); assert.equal(map.canStandAt(0, 0, .736), true);
  assert.equal(map.pickupCapacity('medkit'), 0);
  const meshCount = () => { let count = 0; map.root.traverse(node => { if (node.isMesh) count++; }); return count; };
  const initialCount = meshCount();
  const templates = map.root.getObjectByName('Baana traffic templates');
  const maxModelMeshes = Math.max(...templates.children.map(template => {
    let count = 0; template.traverse(node => { if (node.isMesh) count++; }); return count;
  }));
  for (let i = 0; i < 100; i++) { run.update(.5); map.updateRunner(run.state); }
  assert.ok(meshCount() <= initialCount + TRAFFIC_CAPACITY * maxModelMeshes, 'Traffic variants stay bounded by active slots');
  const pool = map.root.children.filter(node => node.name === 'Baana traffic');
  assert.equal(pool.length, TRAFFIC_CAPACITY);
  assert.equal(pool.filter(node => node.visible).length, run.state.traffic.length);
  assert.ok(pool.every(object => object.children.length <= 1));
  for (const object of pool.filter(node => node.visible)) assert.equal(object.children.length, 1);
  map.reset(); assert.equal(pool.some(node => node.visible), false);
  assert.deepEqual(templates.children.map(node => node.name).filter(Boolean).sort(), [
    'Runner goose template',
    ...CAMEO_KINDS.map(kind => 'cameo ' + kind),
    ...['blue', 'green', 'red'].flatMap(color => [color + ' bike', color + ' scooter']),
    ...['barrier', 'cone', 'tractor', 'trench'].map(kind => 'roadwork ' + kind),
  ].sort());
  const sections = map.root.children.filter(node => node.name === 'Baana cutting section');
  assert.equal(sections.length, 5); assert.ok(sections.every(node => node.position.z >= -128 && node.position.z < 32));
  map.dispose();
});

test('switching between runner and arena disposes shared traffic resources once and restores arena mode', () => {
  const scene = new THREE.Scene(), world = createMapManager(scene, [baanaMap, harborMap], .736);
  world.activate('baana'); const root = scene.children[0], resources = new Set(), disposals = new Map();
  root.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    for (const material of [node.material].flat().filter(Boolean)) resources.add(material);
  });
  for (const resource of resources) resource.addEventListener('dispose', () => disposals.set(resource, (disposals.get(resource) ?? 0) + 1));
  world.activate('harbor'); assert.equal(world.mode, 'arena'); assert.equal(root.parent, null);
  assert.equal(disposals.size, resources.size); assert.ok([...disposals.values()].every(count => count === 1));
  assert.equal(world.canStandAt(world.spawn.x, world.spawn.z, .736), true);
  world.activate('baana'); assert.equal(world.mode, 'runner'); assert.equal(scene.children.length, 1);
  world.dispose();
});


test('rider hit flash is isolated to its slot and cleared models disappear at full scale', () => {
  const map = baanaMap.create();
  const agents = [0, 1].map(id => ({ id, lane: id, kind: 'bike', color: 'red', progress: 20, speed: 5.2, hitUntil: id === 0 ? 1 : 0 }));
  const state = { elapsed: .1, distance: 0, traffic: agents };
  map.updateRunner(state);
  const pool = map.root.children.filter(node => node.name === 'Baana traffic');
  const material = node => node.children.find(child => child.name === 'red bike').children.find(child => child.isMesh).material;
  assert.equal(material(pool[0]).emissiveIntensity, .7);
  assert.equal(material(pool[1]).emissiveIntensity, 0);
  assert.notEqual(material(pool[0]), material(pool[1]));
  state.elapsed = 2; map.updateRunner(state);
  assert.equal(material(pool[0]).emissiveIntensity, 0);
  const oldVariant = pool[0].children[0];
  agents[0].kind = 'scooter'; map.updateRunner(state);
  assert.equal(pool[0].children.length, 1);
  assert.equal(pool[0].children[0].name, 'red scooter');
  assert.notEqual(pool[0].children[0], oldVariant);
  agents[0].cleared = true; map.updateRunner(state);
  assert.equal(pool[0].visible, false);
  assert.deepEqual(pool[0].scale.toArray(), [1, 1, 1]);
  assert.equal(pool[1].visible, true);
  map.dispose();
});
