import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'three') specifier = new URL('../vendor/three-0.180.0/build/three.module.min.js', import.meta.url).href;
    if (specifier.startsWith('three/addons/')) specifier = new URL(`../vendor/three-0.180.0/examples/jsm/${specifier.slice(13)}`, import.meta.url).href;
    return nextResolve(specifier, context);
  },
});
globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) };
const THREE = await import('three');
const { kamppiSquareMap } = await import('../src/maps/kamppi-square.js');
const S = kamppiSquareMap.horizontalScale;
const point = (x, z) => [x * S, z * S];
const point3 = (x, y, z) => ({ x: x * S, y, z: z * S });
const { maps, mapOrder } = await import('../src/maps/index.js');
const { createCampaign, createWaveDirector } = await import('../src/campaign/waves.js');
const { createMapManager } = await import('../src/world/map-manager.js');
const { createArenaBoosts } = await import('../src/arena/arena-boosts.js');

test('Kamppi follows Baana, supports direct/debug starts and retains normal difficulty', () => {
  const campaign = createCampaign(maps.map(map => map.id));
  assert.equal(campaign.plan(5).mapId, 'kamppi');
  assert.equal(campaign.plan(7).mapId, 'central-station');
  assert.equal(campaign.plan(9).mapId, 'aleksanterinkatu');
  assert.equal(campaign.plan(11).mapId, 'senate-square');
  assert.deepEqual(mapOrder('kamppi').map(map => map.id), ['kamppi', 'central-station', 'aleksanterinkatu', 'senate-square', 'harbor', 'baana']);
  campaign.setStartingMap('kamppi');
  assert.deepEqual(campaign.plan(1), { number: 1, enemyCount: 8, healthBonus: 0, mapId: 'kamppi' });
});

test('Amos Rex courtyard has open combat lanes, solid landmarks and visible perimeter markers', () => {
  const map = kamppiSquareMap.create();
  assert.equal(map.canStandAt(map.spawn.x, map.spawn.z, .736), true);
  assert.equal(map.name, 'Amos Rex');
  for (const [x, z] of [[0, -14], [0, -6], [8, 0], [12, -5], [-32, 19], [33, 19], [0, 26], [0, 35], [35, 52], [35.8, 27], [-37.4, 34.5], [-32.7, 34.5], [0, 61.5], [0, -39]].map(([x, z]) => point(x, z))) {
    assert.equal(map.canStandAt(x, z, .736), true, `Open lane at ${x}, ${z}`);
  }
  for (const [x, z] of [[0, -29], [-31.5, -12], [-28, 7.5], [-22.8, 6.6], [5, 19], [14, -8], [36, 9], [0, 52], [-27, 42], [27, 42], [-17, 35], [-10, 31.5], [27, -15], [27, -5], [16, -15]].map(([x, z]) => point(x, z))) {
    assert.equal(map.canStandAt(x, z, .736), false, `Solid scenery at ${x}, ${z}`);
  }
  assert.equal(map.lineClear3D(point3(-34, 1, 7.5), point3(-20, 1, 7.5)), false, 'The chapel blocks liquid');
  assert.equal(map.lineClear3D(point3(-10, 1, -19), point3(-7, 1, -19)), true, 'Actors can pass under the mall canopy');
  assert.equal(map.lineClear3D(point3(-40, .4, -7), point3(-38.5, .4, -7)), false);
  assert.equal(map.lineClear3D(point3(-40, 1.5, -7), point3(-38.5, 1.5, -7)), true, 'Liquid clears the low bench');
  assert.equal(map.lineClear(...point(-37.5, -23), ...point(-37.5, 20), .736), true, 'Seating and planting leave the chapel promenade clear');
  assert.ok(map.root.getObjectByName('Kamppi Square boundary'));
  assert.ok(map.root.getObjectByName('Narinkkatori winter market'));
  assert.equal(map.root.getObjectByName('Kamppi pedestrian overpass and bus shelter'), undefined);
  for (const [x, z] of [[32, 49], [36, 49]].map(([x, z]) => point(x, z))) {
    assert.equal(map.canStandAt(x, z, .736), false, `A replacement market stall occupies ${x}, ${z}`);
  }
  const rink = map.root.getObjectByName('Amos Rex ice rink');
  const square = map.root.getObjectByName('Narinkkatori granite square');
  const rinkBounds = new THREE.Box3().setFromObject(rink);
  const squareBounds = new THREE.Box3().setFromObject(square);
  assert.ok(rinkBounds.min.x > squareBounds.min.x && rinkBounds.max.x < squareBounds.max.x
    && rinkBounds.min.z > squareBounds.min.z && rinkBounds.max.z < squareBounds.max.z);
  assert.ok(map.lineClear(...point(-13, rink.position.z), ...point(rink.position.x, rink.position.z), .736), 'The rink gate opens onto the market aisle');
  assert.ok(map.lineClear(...point(-37.4, 27), ...point(-37.4, 42), .736), 'The previous rink footprint is open');
  for (const [x, z] of [[map.bounds.maxX, 0], [map.bounds.minX, 0], [0, map.bounds.minZ], [0, map.bounds.maxZ]]) assert.equal(map.canStandAt(x, z, .736), false);
  map.dispose();
});

test('both hidden Lasipalatsi passages connect the courtyard to the tram street', () => {
  const map = kamppiSquareMap.create();
  try {
    const building = map.root.getObjectByName('Lasipalatsi');
    map.root.updateMatrixWorld(true);
    const direction = new THREE.Vector3(0, 0, 1);
    for (const rawX of [-21, 21]) {
      const x = rawX * S;
      const start = { x, z: 46 * S }, exit = { x, z: 59 * S };
      const hero = { ...start };
      map.move(hero, 0, exit.z - start.z, .736);
      assert.deepEqual(hero, exit);
      map.move(hero, 0, start.z - exit.z, .736);
      assert.deepEqual(hero, start);
      assert.ok(!map.lineClear(Math.sign(x) * 17 * S, start.z, Math.sign(x) * 17 * S, exit.z, .736));
      assert.ok(map.lineClear3D({ ...start, y: 3.45 }, { ...exit, y: 3.45 }));
      assert.ok(!map.lineClear3D({ ...start, y: 3.85 }, { ...exit, y: 3.85 }), 'The lintel blocks spray above the opening');
      const through = height => new THREE.Raycaster(new THREE.Vector3(x, height, start.z), direction, 0, 13 * S)
        .intersectObject(building, true);
      assert.equal(through(3.45).length, 0, 'The model itself has a clear opening');
      assert.ok(through(3.85).length > 0, 'The model retains its lintel');
    }
  } finally { map.dispose(); }
});

test('each Lasipalatsi passage has a reachable goose perch and one collectable bonus under its roof', () => {
  const map = kamppiSquareMap.create(), boosts = createArenaBoosts(new THREE.Scene(), map);
  try {
    assert.equal(kamppiSquareMap.passageAmbushes.length, 2);
    for (const { goose, bonus } of map.passageAmbushes) {
      assert.deepEqual(map.pickupPoint(goose, .65), goose);
      assert.ok(Math.hypot(goose.x - bonus.x, goose.z - bonus.z) > 2);
      assert.ok(!map.lineClear3D({ ...bonus, y: 5 }, { ...bonus, y: .3 }));
      boosts.add(bonus.kind, bonus);
      const collected = [];
      const player = { x: bonus.x, z: bonus.z - .6, radius: .736 };
      for (let i = 0; i < 2; i++) boosts.update(1 / 60, player, kind => collected.push(kind));
      assert.deepEqual(collected, [bonus.kind]);
    }
  } finally {
    boosts.dispose();
    map.dispose();
  }
});

test('the chapel is left of the mall and Kasarmi, Lasipalatsi and tram form successive districts', () => {
  const map = kamppiSquareMap.create();
  const centre = name => new THREE.Box3().setFromObject(map.root.getObjectByName(name)).getCenter(new THREE.Vector3());
  const chapel = centre('Kamppi Chapel of Silence'), mall = centre('Kamppi shopping centre');
  const kasarmi = centre('Kulttuurikasarmi'), lasipalatsi = centre('Lasipalatsi'), clock = centre('Lasipalatsi clock tower');
  assert.ok(chapel.x < mall.x - 10, 'The chapel belongs on the left when facing the mall');
  assert.ok(Math.hypot(clock.x - map.spawn.x, clock.z - map.spawn.z) < 8, 'The player starts in the Amos Rex courtyard beside its clock tower');
  assert.ok(clock.x < 0, 'The clock moves toward the chapel side of the courtyard');
  assert.equal(map.canStandAt(...point(-22, -6.5), .736), true, 'The old chapel footprint no longer blocks walking');
  assert.equal(map.canStandAt(...point(8, 38), .736), true, 'The old clock footprint no longer blocks walking');
  assert.ok(kasarmi.z < map.spawn.z && map.spawn.z < lasipalatsi.z, 'The player starts in the courtyard behind Kasarmi');
  assert.ok(kasarmi.z < clock.z && clock.z < lasipalatsi.z, 'The clock courtyard sits behind Kasarmi');
  assert.ok(lasipalatsi.z < map.root.getObjectByName('Helsinki tram').position.z * S);
  const bounds = map.bounds;
  assert.ok((bounds.maxX - bounds.minX) * (bounds.maxZ - bounds.minZ) > 70 * 71 * 1.4, 'The compressed playable footprint remains broad');
  assert.ok(bounds.maxZ - map.root.getObjectByName('Helsinki tram').position.z * S < 10, 'The map ends just behind the tram corridor');
  const mallBounds = new THREE.Box3().setFromObject(map.root.getObjectByName('Kamppi shopping centre'));
  assert.ok(mallBounds.max.x - mallBounds.min.x > 48, 'The mall retains its broad frontage');
  map.dispose();
});

test('surrounding city stays outside combat bounds, keeps tram portals clear and fades around the camera', () => {
  const map = kamppiSquareMap.create(), city = map.root.getObjectByName('Kamppi surrounding city');
  assert.ok(city.children.length >= 10, 'Street walls surround the district');
  const bounds = map.bounds;
  const tramZ = 61.5 * S;
  const tramHalfWidth = 52 * S;
  for (const block of city.children) {
    const box = new THREE.Box3().setFromObject(block);
    if (['Salomonkatu offices backdrop', 'Arkadiankatu corner backdrop'].includes(block.name)) {
      assert.ok(box.min.x > bounds.maxX - 2, `${block.name} sits close to the east edge`);
    } else {
      assert.ok(box.max.x < bounds.minX || box.min.x > bounds.maxX || box.max.z < bounds.minZ || box.min.z > bounds.maxZ, `${block.name} stays outside the playable map`);
    }
    assert.ok(box.max.x < -tramHalfWidth - 1 || box.min.x > tramHalfWidth + 1
      || box.max.z < tramZ - 1 || box.min.z > tramZ + 1,
    `${block.name} leaves the tram entry and exit clear`);
  }
  const camera = new THREE.PerspectiveCamera(56, 1, .1, 150), hero = new THREE.Group();
  hero.position.set(0, 0, 67 * S); camera.position.set(0, 12, 82 * S); camera.lookAt(0, 2, 67 * S);
  map.updateVisibility(camera, hero, 3.45, 1);
  const sokos = city.getObjectByName('Sokos Helsinki backdrop');
  assert.ok(sokos.children.every(mesh => mesh.material.opacity < .2), 'The outside building cannot hide the player near the far edge');
  map.reset();
  assert.ok(sokos.children.every(mesh => mesh.material.opacity === 1));
  map.dispose();
});

test('both sides of Kasarmi connect the playable squares and the far tram edge', () => {
  const map = kamppiSquareMap.create();
  for (const { x, z } of [{ x: -22, z: 27 }, { x: 35.8, z: 27 }, { x: 0, z: 35 }, { x: 8, z: 43 }, { x: 35.8, z: 61.5 }, { x: -35, z: 61.5 }].map(({ x, z }) => ({ x: x * S, z: z * S }))) {
    const point = { x, z };
    map.routeTo(point.x, point.z);
    const actor = { ...map.spawn };
    for (let step = 0; step < 7000 && Math.hypot(actor.x - point.x, actor.z - point.z) > .5; step++) {
      const direction = map.chase(actor.x, actor.z, point.x, point.z), length = Math.hypot(direction.x, direction.z);
      if (!length) break;
      map.move(actor, direction.x / length * .05, direction.z / length * .05, .736);
    }
    assert.ok(Math.hypot(actor.x - point.x, actor.z - point.z) <= .5, `Walk to ${point.x}, ${point.z} stopped at ${actor.x}, ${actor.z}`);
  }
  map.dispose();
});

test('all nine Kamppi pickups are reachable by the full-size hero and eight stay hidden', () => {
  const map = kamppiSquareMap.create();
  const medkits = map.pickupPoints('medkit', .86), batteries = map.pickupPoints('battery', .86);
  assert.equal(medkits.length, 5); assert.equal(batteries.length, 4);
  for (const point of [...medkits, ...batteries]) {
    assert.equal(map.canStandAt(point.x, point.z, .86), true);
    map.routeTo(point.x, point.z);
    const actor = { ...map.spawn };
    for (let step = 0; step < 7000 && Math.hypot(actor.x - point.x, actor.z - point.z) > .5; step++) {
      const direction = map.chase(actor.x, actor.z, point.x, point.z), length = Math.hypot(direction.x, direction.z);
      if (!length) break;
      map.move(actor, direction.x / length * .05, direction.z / length * .05, .736);
    }
    assert.ok(Math.hypot(actor.x - point.x, actor.z - point.z) <= .5, `Reachable reward at ${point.x}, ${point.z}; route stopped at ${actor.x}, ${actor.z}; direction ${JSON.stringify(map.chase(actor.x, actor.z, point.x, point.z))}`);
  }
  for (const point of [...medkits.slice(1), ...batteries]) {
    assert.equal(map.lineClear(map.spawn.x, map.spawn.z, point.x, point.z, .1), false, `Hidden reward at ${point.x}, ${point.z}`);
  }
  map.dispose();
});

test('Mannerheimintie tram clears player and enemies, blocks liquid and resets with the map', () => {
  const map = kamppiSquareMap.create();
  const tram = map.root.getObjectByName('Helsinki tram');
  const routeZ = 61.5 * S;
  const actors = [{ x: 0, z: routeZ, radius: .736, root: new THREE.Group() }, { x: 0, z: routeZ, size: .52, alive: true, root: new THREE.Group() }];
  const crossing = () => map.lineClear3D({ x: 0, y: 1, z: 59 * S }, { x: 0, y: 1, z: 64 * S });
  assert.equal(tram.visible, false); assert.equal(crossing(), true);
  for (let i = 0; i < 25 * 60 && crossing(); i++) map.update(1 / 60, actors);
  assert.equal(tram.visible, true); assert.equal(crossing(), false);
  for (const actor of actors) {
    assert.ok(Math.abs(actor.z - routeZ) > 1.4);
    assert.equal(map.canStandAt(actor.x, actor.z, actor.radius ?? actor.size), true);
  }
  for (let i = 0; i < 11 * 60; i++) map.update(1 / 60, []);
  assert.equal(crossing(), true);
  map.reset(); assert.equal(tram.visible, false);
  map.dispose();
});

test('switching away from Kamppi releases landmark geometry and paving textures exactly once', () => {
  const scene = new THREE.Scene(), world = createMapManager(scene, maps, .736);
  world.activate('kamppi');
  const root = scene.children[0];
  for (const name of ['Kamppi shopping centre', 'Kamppi Chapel of Silence', 'Kulttuurikasarmi', 'Lasipalatsi', 'Lasipalatsi clock tower', 'Amos Rex skylight mound', 'Entrepreneurs monument', 'Narinkkatori cafe terrace']) {
    assert.ok(root.getObjectByName(name), `${name} is present`);
  }
  const owned = new Set();
  root.traverse(node => {
    if (node.geometry) owned.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!material) continue;
      owned.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) owned.add(value);
    }
  });
  const disposals = new Map();
  for (const resource of owned) resource.addEventListener('dispose', () => disposals.set(resource, (disposals.get(resource) ?? 0) + 1));
  world.activate('senate-square');
  assert.equal(root.parent, null); assert.equal(scene.children.length, 1);
  assert.equal(disposals.size, owned.size);
  assert.ok([...disposals.values()].every(count => count === 1));
  world.activate('kamppi');
  assert.equal(world.canStandAt(world.spawn.x, world.spawn.z, .736), true);
  assert.equal(scene.children[0].getObjectByName('Helsinki tram').visible, false);
  world.dispose();
});


test('the real campaign goes harbor → Baana → Kamppi → Central Station → Aleksanterinkatu → Senate Square and loops after runner completion', () => {
  const campaign = createCampaign(maps.map(map => map.id)), entered = [];
  const director = createWaveDirector({ campaign, onWave: plan => entered.push([plan.number, plan.mapId]), onReinforcements() {} });
  director.start();
  for (let wave = 2; wave <= 3; wave++) director.update(1.4, 0);
  assert.deepEqual(entered.at(-1), [3, 'baana']);
  director.completeMap();
  assert.deepEqual(entered.at(-1), [5, 'kamppi']);
  for (let wave = 6; wave <= 9; wave++) director.update(1.4, 0);
  assert.deepEqual(entered.at(-1), [9, 'aleksanterinkatu']);
  director.completeMap();
  for (let wave = 12; wave <= 13; wave++) director.update(1.4, 0);
  assert.deepEqual(entered.filter(([wave]) => wave % 2), [[1, 'harbor'], [3, 'baana'], [5, 'kamppi'], [7, 'central-station'], [9, 'aleksanterinkatu'], [11, 'senate-square'], [13, 'harbor']]);
  assert.deepEqual(mapOrder('baana').map(map => map.id), ['baana', 'kamppi', 'central-station', 'aleksanterinkatu', 'senate-square', 'harbor']);
});
