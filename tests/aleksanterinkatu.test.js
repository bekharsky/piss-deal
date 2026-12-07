import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'three') specifier = new URL('../vendor/three-0.180.0/build/three.module.min.js', import.meta.url).href;
  if (specifier.startsWith('three/addons/')) specifier = new URL(`../vendor/three-0.180.0/examples/jsm/${specifier.slice(13)}`, import.meta.url).href;
  return next(specifier, context);
} });
globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) };
const THREE = await import('three');
const { aleksanterinkatuMap, ALEKSI_LENGTH, ALEKSI_CROSSINGS, ALEKSI_LANES, aleksiRoadSpans } = await import('../src/maps/aleksanterinkatu.js');
const { ALEKSI_LANDMARKS, WATERFRONT_OPENING, QUAY_OPENING, remainingFacadeSpans } = await import('../src/maps/aleksi-landmarks.js');
const { baanaMap } = await import('../src/maps/baana.js');
const { senateSquareMap } = await import('../src/maps/senate-square.js');
const { maps, mapOrder } = await import('../src/maps/index.js');
const { createMapManager } = await import('../src/world/map-manager.js');
const { TRAM_CAR_OFFSET, TRAM_CAR_HALF_LENGTH } = await import('../src/runner/tram-route.js');
const { createGameCamera } = await import('../src/world/game-camera.js');
const { createCampaign, createWaveDirector } = await import('../src/campaign/waves.js');
const { createMedkits } = await import('../src/combat/medkits.js');
const { CAMEO_KINDS, isCameo } = await import('../src/actors/cameos/cameo-roster.js');
const { createRunnerRun, roadworkBlocksMedkit, RUNNER_FOG_LIMIT, RUNNER_OBSTACLE_LEAD, TRAFFIC_CAPACITY, TRAM_LANES, trafficProfile } = await import('../src/runner/course.js');
const { placeRunnerMedkits } = await import('../src/runner/session.js');
const seeded = seed => () => ((seed = seed * 16807 % 2147483647) - 1) / 2147483646;

test('Aleksanterinkatu replaces Esplanadi between Central Station and Senate Square, retaining old preview links', () => {
  assert.deepEqual(maps.map(map => map.id), ['harbor', 'baana', 'kamppi', 'central-station', 'aleksanterinkatu', 'senate-square']);
  assert.equal(mapOrder('esplanadi')[0].id, 'aleksanterinkatu');
  assert.deepEqual(mapOrder('aleksanterinkatu').map(map => map.id), ['aleksanterinkatu', 'senate-square', 'harbor', 'baana', 'kamppi', 'central-station']);
  const campaign = createCampaign(maps.map(map => map.id)), entered = [];
  const waves = createWaveDirector({ campaign, onWave: plan => entered.push(plan), onReinforcements() {} });
  waves.start();
  for (let wave = 2; wave <= 3; wave++) waves.update(1.4, 0);
  waves.completeMap();
  for (let wave = 6; wave <= 9; wave++) waves.update(1.4, 0);
  assert.equal(entered.at(-1).mapId, 'aleksanterinkatu');
  waves.completeMap();
  assert.equal(entered.at(-1).number, 11);
  assert.equal(entered.at(-1).mapId, 'senate-square');
});

test('Aleksanterinkatu adds a center lane between its two tram tracks', () => {
  const run = createRunnerRun(aleksanterinkatuMap.runner);
  assert.deepEqual(run.lanes, [-2.2, 0, 2.2]);
  assert.equal(run.state.x, 0);
  for (let i = 0; i < 10; i++) run.dodge(1);
  run.update(.4); assert.equal(run.state.x, 2.2); assert.equal(run.state.lane, 2);
  for (let i = 0; i < 10; i++) run.dodge(-1);
  run.update(.4); assert.equal(run.state.x, -2.2); assert.equal(run.state.lane, 0);
  assert.deepEqual(createRunnerRun(baanaMap.runner).lanes, [-3, 0, 3]);
  assert.throws(() => createRunnerRun({ lanes: [0] }), /lanes/);
  assert.throws(() => createRunnerRun({ lanes: [2, -2] }), /lanes/);
});

test('the opening tram pair leaves the center lane free', () => {
  const run = createRunnerRun({ ...aleksanterinkatuMap.runner, random: () => .5 });
  run.update(1.8);
  const trams = run.state.traffic.filter(agent => agent.kind === 'tram');
  assert.equal(trams.length, 2);
  assert.deepEqual(trams.map(tram => tram.x), TRAM_LANES);
  for (const tram of trams) {
    assert.notEqual(tram.lane, tram.safeLane);
    assert.ok(TRAM_LANES.includes(tram.x));
  }
});

// Use only the information a player can see: longitudinal traffic, the
// marked lanes of each warned side-street approach, and spray for geese that
// commit to an attack. No invulnerability.
function steer(run, preferredTrack) {
  const state = run.state;
  const rear = state.traffic.find(a => a.rear && !a.passed);
  if (rear) { run.dodge(rear.safeLane - state.lane); return; }
  const next = state.traffic.filter(a => !a.rear && !a.crossing && !isCameo(a.kind) && a.progress - state.distance > -trafficProfile(a.kind).depth - .6).sort((a, b) => a.progress - b.progress)[0];
  const crossing = state.crossings.find(c => (c.phase === 'warning' || c.phase === 'crossing') && c.progress + 10 > state.distance);
  const closeTraffic = next && next.progress - state.distance < (state.speed + next.speed) * .75 + trafficProfile(next.kind).depth;
  if (crossing && !closeTraffic) {
    const pass = crossing.passes.find(pass => pass.progress + 2 > state.distance);
    if (pass) {
      const opposite = (pass.bias > 0) === (crossing.side < 0) ? run.lanes.length - 1 : 0;
      run.dodge(opposite - state.lane); return;
    }
  }
  const lane = preferredTrack !== undefined && !closeTraffic && state.distance >= 100 ? preferredTrack : next?.safeLane;
  if (lane !== undefined) run.dodge(lane - state.lane);
}

function defend(run) {
  const state = run.state;
  for (const agent of state.traffic) {
    const gap = agent.progress - state.distance;
    if (agent.kind === 'goose' && agent.alive && !agent.passed && gap < 20 && gap > -5) {
      run.sprayHit(agent.id, { damage: 2 });
    }
  }
}

test('tram and cross-scooter traffic leaves a complete safe route across frame rates', () => {
  const courseKinds = new Set();
  let centerCrossing = false;
  for (const fps of [15, 30, 60, 120]) for (const seed of [1, 42, 819, 17, 113]) {
    const run = createRunnerRun({ ...aleksanterinkatuMap.runner, random: seeded(seed) });
    for (const crossing of run.state.crossings) for (const pass of crossing.passes) {
      assert.ok(pass.speed >= 17 * 1.28);
      if (pass.targetLane === 1) centerCrossing = true;
    }
    const sideWarnings = new Set(); let hits = 0, warnings = 0, crosses = 0;
    const seen = new Set(), rearTrams = new Set();
    while (!run.state.finished) {
      steer(run);
      defend(run);
      const result = run.update(1 / fps); hits += result.hits;
      assert.equal(result.crash, null, `${fps} FPS, seed ${seed}`);
      if (result.warning) { warnings++; sideWarnings.add(result.warning.includes('LEFT') ? 'left' : 'right'); }
      for (const agent of run.state.traffic) {
        if (agent.kind === 'cone' || agent.kind === 'barrier') assert.equal(agent.x, 0);
        if (!isCameo(agent.kind)) courseKinds.add(agent.kind);
        if (agent.rear) rearTrams.add(agent.id);
        if (agent.crossing && !seen.has(agent.id)) { seen.add(agent.id); crosses++; }
      }
      assert.ok(run.state.traffic.length <= TRAFFIC_CAPACITY);
    }
    assert.equal(hits, 0, `${fps} FPS, seed ${seed}`);
    assert.equal(run.state.distance, ALEKSI_LENGTH);
    assert.equal(warnings, ALEKSI_CROSSINGS.length);
    assert.equal(crosses, ALEKSI_CROSSINGS.length * 2);
    assert.ok(rearTrams.size <= 1);
    assert.deepEqual([...sideWarnings].sort(), ['left', 'right']);
  }
  assert.ok(centerCrossing);
  assert.deepEqual([...courseKinds].sort(), ['barrier', 'bike', 'cone', 'goose', 'scooter', 'tram']);
});

function rearTramFixture() {
  const run = createRunnerRun({
    ...aleksanterinkatuMap.runner, random: () => .2, tramChance: 0,
    roadworkKinds: [], riderKinds: [CAMEO_KINDS[0]],
  });
  Object.assign(run.state, { distance: 155, elapsed: 15 });
  Object.assign(run.state.crossings[0], { phase: 'clear', launched: 2 });
  return run;
}

test('the rear tram waits for the hero to be on either track and for the oncoming tram to clear', () => {
  for (const direction of [-1, 1]) {
    const run = rearTramFixture();
    const { state } = run;
    run.update(.1);
    assert.ok(!state.traffic.some(agent => agent.rear), 'There is no trap in the center lane');

    const front = { id: -1, lane: 1 - direction, kind: 'tram', x: -direction * 2.2,
      progress: state.distance + 5, speed: 7.5, alive: true };
    state.traffic.push(front);
    run.dodge(direction);
    for (let i = 0; i < 24; i++) {
      assert.equal(run.update(1 / 60).crash, null);
      assert.ok(!state.traffic.some(agent => agent.rear), 'An oncoming tram on either track postpones the overtake');
    }
    assert.equal(state.x, direction * 2.2);
    run.update(.5);
    const rear = state.traffic.find(agent => agent.rear);
    assert.equal(rear?.x, state.x);
    assert.equal(rear.safeLane, 1);
    assert.ok(front.progress + trafficProfile('tram').depth < state.distance);
  }
});

test('the full course leaves an opening for the overtake as the player chooses to run on either track', () => {
  for (const [seed, track] of [[5001, 0], [5002, 2]]) {
    const run = createRunnerRun({ ...aleksanterinkatuMap.runner, random: seeded(seed) });
    const { state } = run;
    let sawRear = false;
    while (!state.finished && !sawRear) {
      steer(run, track);
      assert.equal(run.update(1 / 60).crash, null);
      const rear = state.traffic.find(agent => agent.rear);
      if (rear) {
        sawRear = true;
        assert.equal(rear.lane, state.lane);
        assert.ok(Math.abs(rear.x - state.x) <= .3);
        assert.ok(!state.traffic.some(agent => agent.kind === 'tram' && !agent.rear
          && agent.progress + trafficProfile('tram').depth >= state.distance));
      }
    }
    assert.ok(sawRear);
  }
});

test('the rear tram gives over two seconds of warning and leaves the center lane clear', () => {
  for (const throttle of [-1, 1]) {
    const run = rearTramFixture();
    const { state } = run;
    run.setThrottle(throttle);
    run.dodge(-1);
    run.update(.2);
    const rear = state.traffic.find(agent => agent.rear);
    assert.ok(rear);
    const warningTime = (rear.z - trafficProfile('tram').depth) / (-rear.speed - state.speed);
    assert.ok(warningTime >= 2);
    run.dodge(1);
    const result = run.update(4);
    assert.equal(result.crash, null);
    assert.equal(result.hits, 0);
    assert.ok(rear.passed && rear.progress > state.distance);
    run.reset();
    assert.ok(!state.traffic.some(agent => agent.rear));
  }
});

test('a reaction after the rear tram nose enters the frame leaves time to dodge', () => {
  for (const [width, height, touch] of [[1440, 900, false], [844, 390, true]]) for (const throttle of [-1, 1]) {
    const run = rearTramFixture();
    run.setThrottle(throttle);
    run.dodge(-1);
    run.update(.2);
    const { state } = run;
    const rear = state.traffic.find(agent => agent.rear);
    assert.ok(rear);
    const rig = createGameCamera();
    rig.resize(width, height, touch);
    const nose = new THREE.Vector3();
    let revealedAt = Infinity, dodged = false;
    while (!rear.passed && state.distance < 250) {
      if (revealedAt === Infinity) {
        rig.frameRunner(run.pace, 0, true, true);
        nose.set(rear.x, 2.36, rear.z - TRAM_CAR_OFFSET - TRAM_CAR_HALF_LENGTH).project(rig.camera);
        if (Math.abs(nose.x) < 1 && Math.abs(nose.y) < .95 && Math.abs(nose.z) < 1) {
          revealedAt = state.elapsed;
          const remaining = (rear.z - trafficProfile('tram').depth) / (-rear.speed - state.speed);
          assert.ok(revealedAt - rear.spawnTime > 1.65, 'The nose appears after the gull starts to bank');
          assert.ok(remaining >= .4 && remaining < .9, `Nose gives ${remaining} seconds`);
        }
      }
      if (!dodged && state.elapsed >= revealedAt + .24) {
        dodged = true;
        run.dodge(1);
      }
      assert.equal(run.update(1 / 60).crash, null);
    }
    assert.ok(dodged && rear.passed);
  }
});

test('staying in the rear tram track causes a collision before the tram passes', () => {
  const run = rearTramFixture();
  run.dodge(1);
  run.update(.2);
  const rear = run.state.traffic.find(agent => agent.rear);
  assert.ok(rear);
  const result = run.update(3);
  assert.ok(rear.hit);
  assert.equal(result.crash?.kind, 'tram');
  assert.ok(run.state.elapsed - rear.spawnTime >= 2);
});

test('the Aleksi camera raises the hero on desktop and mobile', () => {
  for (const [width, height, coarse] of [[1440, 900, false], [844, 390, true]]) {
    const rig = createGameCamera();
    rig.resize(width, height, coarse);
    rig.frameRunner(0, 0, true);
    const baanaFoot = new THREE.Vector3().project(rig.camera).y;
    rig.frameRunner(0, 0, true, aleksanterinkatuMap.runner.raisedHero);
    const aleksiFoot = new THREE.Vector3().project(rig.camera).y;
    assert.ok(Math.abs((aleksiFoot - baanaFoot) / 2 - .06) < .001);
  }
});

test('both campaign runners create ordinary traffic and roadworks beyond the visible fog', () => {
  const cameraRig = createGameCamera();
  cameraRig.frameRunner(0, 0, true);
  const nearestPoint = new THREE.Vector3();
  for (const definition of [baanaMap, aleksanterinkatuMap]) {
    const kinds = new Set();
    for (const seed of [1, 42, 819, 17, 113]) {
      const run = createRunnerRun({ ...definition.runner, random: seeded(seed) });
      const seen = new Set();
      while (!run.state.finished) {
        steer(run);
        run.update(1 / 60);
        for (const agent of run.state.traffic) {
          if (seen.has(agent.id)) continue;
          seen.add(agent.id);
          if (agent.crossing || agent.rear || isCameo(agent.kind)) continue;
          const halfLength = trafficProfile(agent.kind).halfLength;
          assert.ok(agent.progress - run.state.distance >= RUNNER_OBSTACLE_LEAD - 1, `${definition.id}: ${agent.kind} spawns early`);
          nearestPoint.set(agent.x, agent.hitHeight + 1.6, agent.z + halfLength).applyMatrix4(cameraRig.camera.matrixWorldInverse);
          assert.ok(-nearestPoint.z >= RUNNER_FOG_LIMIT, `${definition.id}: ${agent.kind} enters beyond the fog`);
          kinds.add(agent.kind);
        }
      }
    }
    assert.ok(kinds.has('cone') || kinds.has('barrier'), definition.id);
    assert.ok(kinds.has('goose'), definition.id);
    if (definition.runner.tramChance) assert.ok(kinds.has('tram'));
  }
});

test('both runners leave a safe path at full brake, boost and changing pace between crossings', () => {
  for (const definition of [baanaMap, aleksanterinkatuMap]) for (const fps of [15, 60]) for (const seed of [1, 42, 17, 113]) for (const mode of [-1, 1, 'vary']) {
    const medkitSites = [];
    const run = createRunnerRun({ ...definition.runner, random: seeded(seed), medkitSites });
    medkitSites.push(...placeRunnerMedkits(run, definition.runner, seeded(seed + 17)));
    let hits = 0;
    while (!run.state.finished) {
      const committedCrossing = run.state.crossings.some(c => c.phase === 'warning' || c.phase === 'crossing');
      if (mode !== 'vary' || !committedCrossing) run.setThrottle(mode === 'vary' ? Math.sin(run.state.elapsed * 1.7) : mode);
      steer(run);
      defend(run);
      const result = run.update(1 / fps); hits += result.hits;
      for (const agent of run.state.traffic) if (agent.speed === 0) {
        assert.ok(!medkitSites.some(kit => roadworkBlocksMedkit(kit, agent.x, agent.progress, trafficProfile(agent.kind).depth)));
      }
      assert.equal(result.crash, null, `${definition.id}, ${fps} FPS, seed ${seed}, throttle ${mode}`);
    }
    assert.equal(hits, 0, `${definition.id}, ${fps} FPS, seed ${seed}, throttle ${mode}`);
    assert.equal(run.state.distance, definition.runner.length);
  }
});

test('the front of an intact tram ends the run even during invulnerability', () => {
  const run = createRunnerRun({ ...aleksanterinkatuMap.runner, riderKinds: ['bike'], tramChance: 1, tramStartDelay: 0, crossingPoints: [], random: () => .2 });
  run.update(.01);
  const tram = run.state.traffic[0]; assert.equal(tram.kind, 'tram');
  Object.assign(tram, { lane: run.state.lane, x: run.state.x, progress: run.state.distance + 8.1 });
  for (let i = 0; i < 100; i++) assert.equal(run.sprayHit(tram.id, { damage: 100 }), false);
  run.state.invulnerable = 1;
  const before = run.state.elapsed;
  const result = run.update(.25);
  assert.equal(result.crash?.kind, 'tram');
  assert.deepEqual(result.impacts, [result.crash]);
  assert.equal(result.hits, 0);
  assert.equal(result.finished, false);
  assert.ok(run.state.elapsed - before < .02, 'Stop at the front, before the tram centre reaches the hero');
  assert.ok(run.state.traffic.includes(tram));
  assert.equal(tram.alive, true);
  assert.ok(!tram.recoiling && !tram.cleared);
  assert.equal(run.state.bonus, 0);
});

test('a fast lateral crossing uses swept contact, is shootable and resets with the round', () => {
  const run = createRunnerRun({ ...aleksanterinkatuMap.runner, tramChance: 0, random: () => .2 });
  const agent = { id: -1, kind: 'scooter', color: 'red', crossing: true, vx: 100, x: -5, progress: 0, speed: 0, hp: .4, alive: true, hit: false, passed: false, hitUntil: 0, size: .7, hitHeight: 1.2 };
  run.state.traffic.push(agent);
  assert.equal(run.update(.05).hits, 1, 'Crossing the hero between frames still hits');
  assert.equal(run.sprayHit(-1), true);
  assert.equal(run.sprayHit(-1), false);
  run.reset();
  assert.equal(run.state.traffic.length, 0);
  assert.ok(run.state.crossings.every(c => c.phase === 'approach' && c.launched === 0));
  const elapsed = run.state.elapsed; run.update(0); assert.equal(run.state.elapsed, elapsed);
});

test('facades frame real cross-street openings; traffic geometry and material count stay bounded', () => {
  const map = aleksanterinkatuMap.create(), run = createRunnerRun({ ...aleksanterinkatuMap.runner, random: seeded(42) });
  const city = map.root.getObjectByName('Aleksanterinkatu street');
  const facades = city.children.filter(node => node.name === 'Aleksi ornate facade');
  assert.ok(facades.length > 20);
  for (const facade of facades) for (const reserved of [...ALEKSI_LANDMARKS, WATERFRONT_OPENING, QUAY_OPENING]) {
    const { side, routeFrom, routeTo } = facade.userData;
    assert.ok(side !== reserved.side || routeTo <= reserved.from + 1e-8 || routeFrom >= reserved.to - 1e-8, 'Generic fronts never cover a landmark or the open square');
  }
  const squares = city.children.filter(node => node.name === 'Aleksi crossing square');
  assert.equal(squares.length, ALEKSI_CROSSINGS.length);
  assert.deepEqual(squares.map(node => -node.position.z), ALEKSI_CROSSINGS);
  const lamps = city.children.filter(node => node.name === 'Aleksi suspended lamp');
  assert.ok(lamps.length > 20);
  assert.equal(new Set(lamps.map(node => node.geometry)).size, 1);
  assert.ok(lamps.filter(node => node.position.z >= 0).every(node => !node.visible), 'Foreground lamps do not hide gameplay');
  function collectResources() {
    const resources = new Set();
    map.root.traverse(node => {
      if (node.geometry) resources.add(node.geometry);
      if (node.material) for (const material of [node.material].flat()) resources.add(material);
    });
    return resources;
  }
  const resources = collectResources();
  for (let i = 0; i < 100; i++) { steer(run); run.update(.5); map.updateRunner(run.state); }
  assert.deepEqual(collectResources(), resources);
  const pool = map.root.children.filter(node => node.name === 'Aleksanterinkatu traffic');
  assert.equal(pool.length, TRAFFIC_CAPACITY);
  assert.ok(map.root.getObjectByName('Aleksanterinkatu traffic templates').children.some(variant => variant.name === 'tram tram'));
  assert.ok(pool.every(node => node.children.length <= 1));
  map.reset(); assert.ok(pool.every(node => !node.visible));
  map.dispose();
});


test('crossing lane markers match both randomized gates, advance priority and reset without new meshes', () => {
  const map = aleksanterinkatuMap.create();
  const square = map.root.getObjectByName('Aleksanterinkatu street').children.find(n => n.name === 'Aleksi crossing square');
  const markers = square.children.filter(n => n.name === 'Scooter crossing lane marker');
  assert.equal(markers.length, 2);
  for (const seed of [42, 99991]) {
    const run = createRunnerRun({ ...aleksanterinkatuMap.runner, random: seeded(seed) }), state = run.state, crossing = state.crossings[0];
    while (crossing.phase !== 'warning') run.update(1 / 60);
    map.updateRunner(state);
    for (const [i, marker] of markers.entries()) {
      assert.ok(marker.visible);
      assert.equal(marker.position.x, ALEKSI_LANES[crossing.passes[i].targetLane]);
      assert.equal(marker.position.z, crossing.progress - crossing.passes[i].progress);
      assert.equal(marker.scale.x, -crossing.side);
    }
    assert.ok(markers[0].children[0].material.opacity > markers[1].children[0].material.opacity);
    const first = crossing.passes[0];
    state.elapsed = first.launchAt + Math.abs(crossing.side * 14 - ALEKSI_LANES[first.targetLane]) / first.speed + .3;
    map.updateRunner(state);
    assert.equal(markers[0].visible, false);
    assert.ok(markers[1].visible);
    assert.ok(markers[1].children[0].material.opacity > .4);
    run.reset(); map.updateRunner(state);
    assert.ok(markers.every(n => !n.visible));
  }
  map.dispose();
});

test('the complete tram body blocks liquid and map switches release every owned resource once', () => {
  const scene = new THREE.Scene(), world = createMapManager(scene, [baanaMap, aleksanterinkatuMap, senateSquareMap], .736);
  world.activate('baana'); assert.equal(world.runner.lanes, undefined);
  world.activate('aleksanterinkatu'); assert.deepEqual(world.runner.lanes, ALEKSI_LANES);
  const root = scene.children[0], resources = new Set(), disposals = new Map();
  root.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    for (const material of [node.material].flat().filter(Boolean)) {
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
    }
  });
  for (const resource of resources) resource.addEventListener('dispose', () => disposals.set(resource, (disposals.get(resource) ?? 0) + 1));
  const state = { elapsed: 1, distance: 0, traffic: [{ id: 1, kind: 'tram', color: 'tram', lane: 0, x: -2.2, z: -10, progress: 10, speed: 7.5, alive: true }] };
  world.updateRunner(state);
  assert.equal(world.lineClear3D({ x: -2.2, y: 1.4, z: 0 }, { x: -2.2, y: 1.4, z: -4 }), false);
  assert.equal(world.lineClear3D({ x: 2.2, y: 1.4, z: 0 }, { x: 2.2, y: 1.4, z: -14 }), true);
  state.elapsed++; state.traffic[0].hit = true;
  assert.equal(world.lineClear3D({ x: -2.2, y: 1.4, z: 0 }, { x: -2.2, y: 1.4, z: -4 }), false);
  // The live state moves before its next draw call; collision must follow it.
  state.elapsed++; state.traffic[0].z = -30; state.traffic[0].progress = 30;
  assert.equal(world.lineClear3D({ x: -2.2, y: 1.4, z: 0 }, { x: -2.2, y: 1.4, z: -4 }), true);
  world.activate('senate-square');
  assert.equal(world.mode, 'arena'); assert.equal(world.runner, undefined);
  assert.equal(disposals.size, resources.size); assert.ok([...disposals.values()].every(count => count === 1));
  world.dispose();
});

test('real frontages keep their street sides, opposite neighbours and a lower Sederholm roofline', () => {
  const map = aleksanterinkatuMap.create();
  const city = map.root.getObjectByName('Aleksanterinkatu street');
  const buildings = city.children.filter(node => node.userData.landmarkId);
  assert.deepEqual(buildings.map(node => node.userData.landmarkId), ['stockmann', 'pohjola', 'lundqvist', 'university', 'sederholm']);
  for (const building of buildings) {
    const bounds = new THREE.Box3().setFromObject(building);
    assert.ok(building.userData.side > 0 ? bounds.min.x > 5.3 : bounds.max.x < -5.3, `${building.name} leaves both tram lanes clear`);
    assert.equal(building.position.z, -(building.userData.routeFrom + building.userData.routeTo) / 2);
  }
  const [stockmann, pohjola, lundqvist, , sederholm] = buildings;
  assert.equal(pohjola.position.z, lundqvist.position.z, 'The two buildings face one another');
  assert.equal(pohjola.userData.side, 1); assert.equal(lundqvist.userData.side, -1);
  const height = node => new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()).y;
  assert.ok(height(sederholm) < height(stockmann) * .6);
  assert.equal(map.root.getObjectByName('Helsinki Cathedral'), undefined);
  const ferry = map.root.getObjectByName('Aleksi finishing ferry');
  assert.ok(ferry);
  const ferryBounds = new THREE.Box3().setFromObject(ferry);
  assert.ok(ferryBounds.max.z < -664, 'The ferry sits beyond the quay in the water');
  const water = new THREE.Box3().setFromObject(map.root.getObjectByName('Aleksi Baltic water'));
  assert.ok(Math.abs(water.max.z + 664) < .001);
  map.updateRunner({ distance: ALEKSI_LENGTH, elapsed: 50, traffic: [], crossings: [] });
  assert.ok(ferry.getWorldPosition(new THREE.Vector3()).z < -50, 'The finish still looks across a quay and sea');
  const cameoGeometries = new Set();
  for (const kind of CAMEO_KINDS) map.root.getObjectByName(`cameo ${kind}`).traverse(node => { if (node.geometry) cameoGeometries.add(node.geometry); });
  const extraTraffic = new Set();
  for (const name of ['Runner goose template', 'roadwork cone', 'roadwork barrier']) {
    map.root.getObjectByName(name).traverse(node => { if (node.geometry) extraTraffic.add(node.geometry); });
  }
  const geometries = new Set(); map.root.traverse(node => { if (node.geometry && !cameoGeometries.has(node.geometry) && !extraTraffic.has(node.geometry)) geometries.add(node.geometry); });
  assert.ok([...geometries].reduce((sum, geometry) => sum + geometry.attributes.position.count, 0) <= 580000, 'Crossing corner details stay within the updated street geometry budget');
  assert.ok([...cameoGeometries].reduce((sum, geometry) => sum + geometry.attributes.position.count, 0) < 310000, 'The full roster fits its 3D geometry budget');
  assert.ok([...extraTraffic].reduce((sum, geometry) => sum + geometry.attributes.position.count, 0) < 10000);
  map.dispose();
});

test('facade reservations split blocks without closing cross streets or the Senate Square opening', () => {
  assert.deepEqual(remainingFacadeSpans(1, -40, 120), [[-40, -20]]);
  assert.deepEqual(remainingFacadeSpans(-1, 300, 400), [[352, 400]]);
  assert.deepEqual(remainingFacadeSpans(1, 580, 680), [[580, 600]]);
  assert.deepEqual(remainingFacadeSpans(-1, 580, 680), []);
  for (const definition of ALEKSI_LANDMARKS) {
    // Only the reserved frontage may replace a facade; none spans a junction.
    assert.ok(ALEKSI_CROSSINGS.every(progress => definition.to <= progress - 20 || definition.from >= progress + 20));
  }
});

test('cross streets own one road surface and warnings only appear on the rails', () => {
  const map = aleksanterinkatuMap.create(); map.root.updateMatrixWorld(true);
  for (const progress of ALEKSI_CROSSINGS) {
    const ray = new THREE.Raycaster(new THREE.Vector3(1.8, 1, -progress - .8), new THREE.Vector3(0, -1, 0));
    const surfaces = ray.intersectObject(map.root, true).filter(hit => Math.abs(hit.point.y - .04) < .001);
    assert.equal(surfaces.length, 1, 'There is no second coplanar road at the junction');
    assert.ok(aleksiRoadSpans(-60, 642).every(([a, b]) => b <= progress - 6 || a >= progress + 6));
  }
  assert.equal(map.root.getObjectByName('Side-street scooter warning'), undefined);
  map.dispose();
});

test('both Aleksi sidewalks have evenly spaced cone trees from the start to the waterfront', () => {
  const map = aleksanterinkatuMap.create();
  try {
    const sides = [[], []], transform = new THREE.Matrix4(), position = new THREE.Vector3();
    const city = map.root.getObjectByName('Aleksanterinkatu street');
    city.traverse(node => {
      if (node.name !== 'Cone tree concrete bases') return;
      for (let i = 0; i < node.count; i++) {
        node.getMatrixAt(i, transform);
        position.setFromMatrixPosition(transform);
        const baseRadius = .74 * transform.elements[0];
        assert.ok(Math.abs(position.x) - baseRadius > map.bounds.maxX);
        assert.ok(Math.abs(position.x) < 7.6);
        assert.ok(ALEKSI_CROSSINGS.every(crossing => Math.abs(crossing + position.z) >= 10));
        sides[Number(position.x > 0)].push(-position.z);
      }
    });
    for (const positions of sides) {
      positions.sort((a, b) => a - b);
      assert.ok(positions.length >= 35);
      assert.ok(positions[0] < 15 && positions.at(-1) > ALEKSI_LENGTH - 15);
      for (const [i, progress] of positions.slice(1).entries()) {
        const gap = progress - positions[i];
        const crossesJunction = ALEKSI_CROSSINGS.some(p => p > positions[i] && p < progress);
        assert.ok(gap >= 14 && gap <= (crossesJunction ? 38 : 18));
      }
    }
  } finally { map.dispose(); }
});

test('both running stages space three randomized medkits along the course and clear of junctions', () => {
  for (const { runner } of [baanaMap, aleksanterinkatuMap]) {
    const run = createRunnerRun(runner);
    for (let attempt = 0; attempt < 10; attempt++) {
      const kits = placeRunnerMedkits(run, runner, seeded(attempt + 143));
      assert.equal(kits.length, 3);
      assert.ok(kits[0].z - kits[1].z > 50 && kits[1].z - kits[2].z > 50);
      for (const kit of kits) {
        assert.ok(run.lanes.includes(kit.x));
        assert.ok((runner.crossingPoints ?? []).every(crossing => Math.abs(kit.z + crossing) >= 27));
      }
    }
  }
});

test('a configured runner medkit scrolls with the route and grants one capped heal', () => {
  const scene = new THREE.Scene(), world = createMapManager(scene, [aleksanterinkatuMap, baanaMap, senateSquareMap], .736);
  world.activate('aleksanterinkatu');
  assert.deepEqual(world.pickupPoints('medkit', .86), [{ x: TRAM_LANES[0], z: -300 }]);
  const player = { x: TRAM_LANES[0], z: 0, radius: .736, hp: 5, maxHp: 5 };
  const medkits = createMedkits(scene, world), meshes = scene.children.filter(n => n.isInstancedMesh);
  assert.equal(meshes.length, 3);
  const matrix = new THREE.Matrix4(); let healed = 0;
  const collect = amount => { healed += amount; player.hp += amount; };
  const update = distance => medkits.update(.2, player, collect, { distance });
  medkits.reset(player); update(295);
  meshes[0].getMatrixAt(0, matrix);
  assert.ok(Math.abs(matrix.elements[14] + 5) < .0001, 'The kit follows the scrolling route');
  assert.ok(meshes.every(n => n.count === 1));
  update(300);
  assert.equal(healed, 0, 'Full health does not consume the kit');
  player.hp = 2; update(300);
  assert.equal(healed, 2); assert.equal(player.hp, 4);
  assert.ok(meshes.every(n => n.count === 0));
  update(301); assert.equal(healed, 2, 'No second heal');
  medkits.reset(player); update(295); update(300);
  assert.equal(player.hp, 5); assert.equal(healed, 3, 'Healing is capped at maximum health');
  medkits.clear(); assert.ok(meshes.every(n => n.count === 0));
  world.activate('baana'); medkits.reset(player);
  assert.ok(meshes.every(n => n.count === 0), 'A map switch removes the old runner pickup');
  world.dispose();
});

test('boosted pickup sweeps do not miss the kit, collect from the other rail or heal retroactively', () => {
  const map = aleksanterinkatuMap.create(), scene = new THREE.Scene(), medkits = createMedkits(scene, map);
  const player = { x: TRAM_LANES[0], z: 0, radius: .736, hp: 3, maxHp: 5 };
  let healed = 0; const collect = amount => { healed += amount; player.hp += amount; };
  const update = distance => medkits.update(.2, player, collect, { distance });
  medkits.reset(player); update(297); update(303);
  assert.equal(healed, 2, 'A fast frame crossing the whole pickup still heals');
  player.x = TRAM_LANES[1]; player.hp = 3; medkits.reset(player); update(297); update(303);
  assert.equal(healed, 2, 'The other rail cannot collect it');
  player.x = TRAM_LANES[0]; player.hp = 5; medkits.reset(player); update(297); update(303);
  player.hp = 3; update(306);
  assert.equal(healed, 2, 'Damage after passing the kit cannot collect it retroactively');
  map.dispose();
});
