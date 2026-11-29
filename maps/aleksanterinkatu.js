import * as THREE from 'three';
import { CAMEO_KINDS } from '../runner/cameo-roster.js';
import { createMap } from '../world/map.js';
import { addTree } from './vegetation.js';
import { createSceneryModel as model } from './scenery-model.js';
import { createRunnerTraffic, createRunnerFinish } from '../runner/track-renderer.js';
import { TRAM_LANES, TRAFFIC_CAPACITY } from '../runner/course.js';
import { ALEKSI_LANDMARKS, createAleksiLandmarks, createAleksiFacade as facade, remainingFacadeSpans } from './aleksi-landmarks.js';
import { createAleksiWaterfront, ALEKSI_SHORE, ALEKSI_TRAM_TURN, aleksiTramRoute } from './aleksi-waterfront.js';
import { TRAM_CAR_OFFSET, TRAM_CAR_HALF_LENGTH, TRAM_CAR_HALF_WIDTH } from '../runner/tram-route.js';
import { createAleksiPaving } from './aleksi-paving.js';
import { addChristmasDecorations } from './christmas-decor.js';
import { addMarketStalls } from './market-stalls.js';

export const ALEKSI_LANES = Object.freeze([TRAM_LANES[0], 0, TRAM_LANES[1]]);
export const ALEKSI_LENGTH = 640;
export const ALEKSI_CROSSINGS = Object.freeze([140, 280, 420, 560]);
// The cross streets own the road surface within these spans. Splitting the
// longitudinal road and pavements prevents coplanar surfaces from flickering.
export function aleksiRoadSpans(from, to) {
  let start = from; const spans = [];
  for (const crossing of ALEKSI_CROSSINGS) {
    const a = Math.max(from, crossing - 6), b = Math.min(to, crossing + 6);
    if (a >= b) continue;
    if (start < a) spans.push([start, a]);
    start = b;
  }
  if (start < to) spans.push([start, to]);
  return spans;
}
export const aleksanterinkatuMap = {
  id: 'aleksanterinkatu', name: 'Aleksanterinkatu', mode: 'runner',
  runner: {
    length: ALEKSI_LENGTH, variety: true, busy: true, roadworkDensity: 1.3, tramRushFactor: .8, cameoShoulder: 6.12,
    riderKinds: ['bike', 'scooter', 'goose', ...CAMEO_KINDS],
    lanes: ALEKSI_LANES, tramLanes: TRAM_LANES, rearTramChance: 1, raisedHero: true,
    openingTrams: true, tramChance: .98, tramStartDelay: 8, tramRoute: aleksiTramRoute,
    roadworkKinds: ['cone', 'barrier'], roadworkLanes: [0], crossingPoints: ALEKSI_CROSSINGS, crossingSpeedScale: 1.28,
    startSpeed: 11, speedLimit: 19, acceleration: .14,
  },
  spawn: { x: ALEKSI_LANES[1], z: 0, heading: Math.PI },
  pickups: { medkit: [{ x: TRAM_LANES[0], z: -300 }] },
  bounds: { minX: -5.3, maxX: 5.3, minZ: -150, maxZ: 35 },
  environment: { background: new THREE.Color('#9ebbc1'), fog: new THREE.Fog('#9ebbc1', 42, 132) },
  create() { return createMap(aleksanterinkatuMap, buildAleksi); },
};

function rod(m, color, from, to, radius = .025) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), direction = b.sub(a);
  const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), 5);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize()));
  m.geometry(color, geometry.translate(...a.addScaledVector(direction, .5).toArray()));
}

function junction(progress, index, paving) {
  const m = model('Aleksi crossing square');
  const awnings = ['#b85a42', '#5d7d69', '#c69c46', '#637e8c'];
  paving.rectangle('square', 90, 40, 0, -progress, .01);
  paving.rectangle('road', 90, 12, 0, -progress, .04);
  for (const z of [-15, 15]) for (let x = -4.7; x < 5; x += 1.15) m.box('#e0dcc9', x, .055, z, .65, .025, 2.2);
  // Give every junction a clear pedestrian signal and a reflective curb edge.
  for (const side of [-1, 1]) {
    for (const z of [-8.5, 8.5]) {
      const x = side * 6.25;
      m.box('#425650', x, 1.72, z, .13, 3.44, .13);
      m.box('#253736', x + side * .12, 2.1, z, .42, .78, .3);
      for (const [lamp, color] of [[2.34, '#ed5b50'], [2.1, '#efc35e'], [1.86, '#76bd7b']]) {
        m.box(color, x + side * .34, lamp, z, .045, .14, .14);
      }
      m.box('#e2c968', x, .09, z, .4, .12, .4);
    }
  }
  for (const z of [-16.2, 16.2]) m.box('#d6c781', 0, .065, z, 11.5, .045, .12);
  for (const side of [-1, 1]) {
    // A square beyond the corner, with planting and benches instead of walls
    // across the side street from which the scooters will emerge.
    for (const z of [-12, 12]) {
      m.box('#999783', side * 13, .45, z, 2.4, .9, 2.4);
      m.box('#7d9168', side * 13, .94, z, 2.2, .1, 2.2);
      addTree(m, { x: side * 13, y: .9, z, height: 5.65, radius: 1.55, variant: index + (side > 0 ? 1 : 0) });
      m.box('#826b4d', side * 10, .65, z + 2, 2.3, .15, .7);
      m.box('#826b4d', side * 10, 1, z + 2.3, 2.3, .6, .1);
    }
    // Every scooter crossing gets two small corner kiosks with its own colour,
    // plus parked bikes and extra street furniture along the side streets.
    const kioskZ = side * (index % 2 ? -2.3 : 2.3), kioskX = side * 9.1;
    m.box('#52685d', kioskX, 1.12, kioskZ, 1.65, 2.24, 1.25);
    m.box(awnings[index], kioskX, 2.31, kioskZ, 1.95, .18, 1.5);
    for (let stripe = -1; stripe <= 1; stripe++) {
      m.box(stripe % 2 ? '#eee2c6' : awnings[index], kioskX + stripe * .32, 2.44, kioskZ + side * .12, .32, .13, 1.52);
    }
    m.box('#e6dbc0', kioskX, 1.42, kioskZ + side * .64, 1.14, .93, .06);
    m.box('#354b47', kioskX, 1.39, kioskZ + side * .69, .94, .68, .035);
    m.box('#d2c49d', kioskX, 2.62, kioskZ + side * .12, .9, .25, .09);
    for (let bin = 0; bin < 2; bin++) {
      const x = side * (14.7 + bin * 1.25), z = side * (5.2 - bin * 1.2);
      m.box('#546960', x, .45, z, .52, .9, .52);
      m.box('#c3b779', x, .92, z, .58, .08, .58);
      m.box('#d3b55b', x, .67, z + side * .27, .28, .28, .025);
    }
    const bikeX = side * 17, bikeZ = side * 7.1;
    for (const x of [bikeX - .43, bikeX + .43]) {
      m.geometry('#52615a', new THREE.TorusGeometry(.29, .035, 6, 14).translate(x, .34, bikeZ));
    }
    for (const [from, to] of [
      [[bikeX - .43, .34, bikeZ], [bikeX - .12, .72, bikeZ]],
      [[bikeX - .12, .72, bikeZ], [bikeX + .43, .34, bikeZ]],
      [[bikeX + .43, .34, bikeZ], [bikeX - .43, .34, bikeZ]],
      [[bikeX - .12, .72, bikeZ], [bikeX + .05, .79, bikeZ]],
      [[bikeX + .43, .34, bikeZ], [bikeX + .53, .83, bikeZ]],
    ]) rod(m, '#475d55', from, to, .045);
    for (const x of [24, 38]) {
      m.box(['#c9baa3', '#c3c6b2', '#bca591'][index % 3], side * x, 7, -15, 12, 14, 10);
      for (let y = 2; y < 14; y += 2.7) for (let dx = -4; dx <= 4; dx += 2) m.box('#47616a', side * x + dx, y, -9.95, 1.2, 1.6, .08);
    }
  }
  const root = m.finish({ vertexColors: true }); root.position.z = -progress;
  // The stalls sit on the corners, outside both the rails and the side-street
  // approaches used by the crossing scooters.
  addMarketStalls(root, 'Aleksi crossing market', [
    { x: -16, z: -11, color: awnings[index] },
    { x: 16, z: 11, color: awnings[(index + 2) % awnings.length], facing: -1 },
  ]);
  const targets = [];
  for (let index = 0; index < 2; index++) {
    const hint = model('Scooter crossing lane marker');
    hint.geometry('#ffd35e', new THREE.RingGeometry(.94, 1.05, 16).rotateX(-Math.PI / 2).translate(0, .096, 0));
    for (const x of [-.38, .38]) for (const z of [-.35, .35]) rod(hint, '#ffd35e', [x - .2, .1, z], [x + .2, .1, 0], .055);
    const object = hint.finish({ vertexColors: true });
    object.children[0].material.transparent = true; object.children[0].material.depthWrite = false;
    object.children[0].material.emissive.set('#ffd35e'); object.children[0].material.emissiveIntensity = .6;
    object.visible = false; root.add(object); targets.push(object);
  }
  return { root, targets };
}

function createRearTramLight() {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { intensity: { value: 0 } },
    vertexShader: `
      varying vec2 roadUv;
      void main() {
        roadUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 roadUv;
      uniform float intensity;
      void main() {
        vec2 offset = roadUv * 2.0 - 1.0;
        float glow = 1.0 - smoothstep(0.08, 1.0, length(offset));
        float rails = 1.0 - smoothstep(0.013, 0.072, abs(abs(offset.x) - 0.49));
        float alpha = intensity * glow * (0.65 + 0.35 * rails);
        gl_FragColor = vec4(mix(vec3(0.96, 0.045, 0.02), vec3(1.0, 0.36, 0.21), rails * 0.8), alpha);
      }`,
  });
  const light = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 9), material);
  light.name = 'Rear tram track glow';
  light.rotation.x = -Math.PI / 2;
  light.visible = false;
  return light;
}

function buildAleksi(root) {
  const city = new THREE.Group(); city.name = 'Aleksanterinkatu street'; root.add(city);
  const paving = createAleksiPaving();
  const lamps = [], lampModel = model('Aleksi suspended lamp');
  rod(lampModel, '#596c62', [0, 7.7, 0], [0, 6.8, 0], .035);
  lampModel.geometry('#426a58', new THREE.CylinderGeometry(.18, .46, .36, 12).translate(0, 6.65, 0));
  lampModel.geometry('#e1d9af', new THREE.CylinderGeometry(.4, .4, .06, 12).translate(0, 6.43, 0));
  const lampTemplate = lampModel.finish({ vertexColors: true }).children[0];
  const ground = model('Aleksi cobbles rails and overhead wires');
  ground.box('#b4aa94', 0, -.17, -(ALEKSI_SHORE - 60) / 2, 110, .2, ALEKSI_SHORE + 60);
  paving.rectangle('square', 110, ALEKSI_SHORE + 60, 0, -(ALEKSI_SHORE - 60) / 2, -.068);
  for (const [from, to] of aleksiRoadSpans(-60, 642)) {
    paving.rectangle('road', 12, to - from, 0, -(from + to) / 2, .04);
    for (const side of [-1, 1]) {
      paving.rectangle('walk', 2.4, to - from, side * 7.2, -(from + to) / 2, .12);
      ground.box('#a4a79d', side * 6, .075, -(from + to) / 2, .18, .09, to - from);
      for (let progress = from + 4; progress < to - 2; progress += 9) {
        ground.box('#616e69', side * 5.76, .049, -progress, .32, .012, .7);
        for (let n = -2; n <= 2; n++) ground.box('#9ba39a', side * 5.76, .057, -progress + n * .12, .27, .006, .035);
      }
    }
  }
  for (const lane of TRAM_LANES) for (const offset of [-.76, .76]) {
    ground.box('#47524f', lane + offset, .055, (40 - ALEKSI_TRAM_TURN.start) / 2, .18, .025, ALEKSI_TRAM_TURN.start + 40);
    ground.box('#b0bab5', lane + offset, .073, (40 - ALEKSI_TRAM_TURN.start) / 2, .065, .025, ALEKSI_TRAM_TURN.start + 40);
  }
  for (const lane of TRAM_LANES) rod(ground, '#4c6159', [lane, 5.12, 40], [lane, 5.12, -ALEKSI_TRAM_TURN.start], .018);
  for (let z = 12; z > -642; z -= 24) {
    // At the open waterfront, poles take over from the facade wire anchors.
    if (z < -580) for (const x of [-9, 9]) {
      rod(ground, '#596c62', [x, 0, z], [x, 10.6, z], .07);
    }
    rod(ground, '#596c62', [-9, 10.5, z], [0, 7.7, z], .023);
    rod(ground, '#596c62', [9, 10.5, z], [0, 7.7, z], .023);
    for (const lane of TRAM_LANES) rod(ground, '#596c62', [lane, 8.4, z], [lane, 5.12, z], .018);
    const lamp = lampTemplate.clone();
    lamp.name = 'Aleksi suspended lamp';
    lamp.material = lampTemplate.material.clone();
    lamp.material.transparent = true; lamp.material.depthWrite = false;
    lamp.position.z = z; lamp.castShadow = false;
    city.add(lamp); lamps.push(lamp);
  }
  const aleksiLights = [], aleksiLetters = [];
  for (let z = 12; z > -642; z -= 24) {
    aleksiLights.push(
      { from: [-9, 10.5, z], to: [0, 7.7, z], sag: .05, spacing: .8, lanternSpacing: 3.5, wire: false, wireFigures: false },
      { from: [0, 7.7, z], to: [9, 10.5, z], sag: .05, spacing: .8, lanternSpacing: 3.5, wire: false, wireFigures: false },
    );
    aleksiLetters.push({ x: 0, y: 7.7, z: z + 1.2, scale: .72 });
  }
  addChristmasDecorations(city, { strands: aleksiLights, letters: aleksiLetters });
  // One figure at each sidewalk position. Leave the approaches to the
  // scooter crossings open and keep each street block in its own render batch.
  const blockEdges = [0, ...ALEKSI_CROSSINGS, ALEKSI_LENGTH];
  const figureOrder = ['cones', 'deer', 'cones', 'gifts', 'cones', 'sleighs', 'cones', 'trees'];
  const figureScale = { cones: .91, deer: .85, gifts: .8, sleighs: .83, trees: .72 };
  const stockmann = ALEKSI_LANDMARKS.find(landmark => landmark.id === 'stockmann');
  const sidewalkDisplays = [];
  let display = 0;
  for (let block = 1; block < blockEdges.length; block++) {
    const groundFigures = { trees: [], deer: [], sleighs: [], gifts: [], cones: [] };
    const from = blockEdges[block - 1] + (block === 1 ? 5 : 10);
    const to = blockEdges[block] - (block === blockEdges.length - 1 ? 5 : 10);
    const intervals = Math.round((to - from) / 8);
    for (let i = 0; i <= intervals; i++, display++) {
      const progress = THREE.MathUtils.lerp(from, to, i / intervals);
      for (const side of [-1, 1]) {
        const kind = figureOrder[(display + (side > 0 ? 3 : 0)) % figureOrder.length];
        const rotationY = kind === 'deer' || kind === 'sleighs' ? side * Math.PI / 2 : side * .18;
        // Stockmann's long canopy and its clock project over the curb.
        const underCanopy = side === stockmann.side && Math.abs(progress - stockmann.from - 28) < 8;
        const scale = kind === 'cones' && underCanopy ? .44 : figureScale[kind];
        groundFigures[kind].push({ x: side * 6.25, y: .125, z: -progress, scale, rotationY });
      }
    }
    sidewalkDisplays.push({ root: addChristmasDecorations(city, { groundFigures }), from, to });
  }
  lampTemplate.material.dispose();
  city.add(ground.finish({ vertexColors: true }));
  const squares = ALEKSI_CROSSINGS.map((progress, index) => junction(progress, index, paving));
  for (const square of squares) city.add(square.root);
  const intervals = [[-40, 120], [160, 260], [300, 400], [440, 540], [580, 680]];
  const facades = createAleksiLandmarks();
  let variant = 0;
  for (const [from, to] of intervals) for (const side of [-1, 1]) {
    for (const [start, end] of remainingFacadeSpans(side, from, to)) {
      const count = Math.ceil((end - start) / 23), depth = (end - start) / count;
      for (let i = 0; i < count; i++) {
        const building = facade(side, start + (i + .5) * depth, depth, variant++);
        Object.assign(building.userData, { side, routeFrom: start + i * depth, routeTo: start + (i + 1) * depth });
        facades.push(building);
      }
    }
  }
  const waterfront = createAleksiWaterfront(paving);
  city.add(...facades, waterfront.root, paving.finish());
  const traffic = createRunnerTraffic(root, 'Aleksanterinkatu', aleksanterinkatuMap.runner);
  const rearTramLight = createRearTramLight();
  root.add(rearTramLight);
  const finish = createRunnerFinish(root, 'Aleksanterinkatu', ALEKSI_LENGTH);
  let currentState = { distance: 0, elapsed: 0, traffic: [], crossings: [] }, colliderTime = -1;
  const tramColliders = [], colliderPool = Array.from({ length: TRAFFIC_CAPACITY * 2 }, () => ({ minX: 0, maxX: 0, minZ: 0, maxZ: 0, height: 3.2 }));
  const tramPose = {};
  function dynamicColliders() {
    if (colliderTime !== currentState.elapsed) {
      colliderTime = currentState.elapsed; tramColliders.length = 0;
      for (const agent of currentState.traffic) if (agent.kind === 'tram' && !agent.cleared) {
        for (const offset of [-TRAM_CAR_OFFSET, TRAM_CAR_OFFSET]) {
          aleksiTramRoute(agent.progress + offset, ALEKSI_LANES[agent.lane], tramPose);
          const c = colliderPool[tramColliders.length], s = Math.abs(Math.sin(tramPose.heading)), cos = Math.abs(Math.cos(tramPose.heading));
          const halfX = TRAM_CAR_HALF_WIDTH * cos + TRAM_CAR_HALF_LENGTH * s, halfZ = TRAM_CAR_HALF_LENGTH * cos + TRAM_CAR_HALF_WIDTH * s;
          c.minX = tramPose.x - halfX; c.maxX = tramPose.x + halfX;
          c.minZ = currentState.distance + tramPose.z - halfZ; c.maxZ = currentState.distance + tramPose.z + halfZ;
          tramColliders.push(c);
        }
      }
    }
    return tramColliders;
  }
  function updateRunner(state, viewPosition) {
    if (state !== currentState) colliderTime = -1;
    currentState = state;
    city.position.z = state.distance;
    // The fog is fully opaque before the front of this window. Skip hidden
    // facade subtrees during draw and shadow traversal.
    const far = Math.min(150, (root.parent?.fog?.far ?? 132) + 5);
    for (const building of facades) {
      const { routeFrom, routeTo } = building.userData;
      building.visible = routeTo >= state.distance - 45 && routeFrom <= state.distance + far;
    }
    for (const display of sidewalkDisplays) {
      display.root.visible = display.to >= state.distance - 45 && display.from <= state.distance + far;
    }
    waterfront.root.visible = state.distance + far >= 580;
    if (waterfront.root.visible) waterfront.update(state.elapsed);
    // Fade nearby hanging lamps before they can conceal a rider or the hero
    // under the following camera. Geometry stays shared across all fixtures.
    for (const lamp of lamps) {
      const ahead = -lamp.position.z - state.distance;
      lamp.visible = ahead > .04 && ahead < far;
      if (lamp.visible) lamp.material.opacity = Math.min(1, ahead / 8);
    }
    for (let i = 0; i < squares.length; i++) {
      const event = state.crossings?.[i];
      for (const [index, marker] of squares[i].targets.entries()) {
        const pass = event?.passes?.[index];
        const active = event && (event.phase === 'warning' || event.phase === 'crossing');
        const expiry = pass ? pass.launchAt + Math.abs(event.side * 14 - ALEKSI_LANES[pass.targetLane]) / pass.speed + .25 : 0;
        marker.visible = !!pass && active && state.elapsed < expiry && state.distance < pass.progress + 2;
        if (marker.visible) {
          marker.position.set(ALEKSI_LANES[pass.targetLane], 0, event.progress - pass.progress);
          marker.scale.x = event.side < 0 ? 1 : -1;
          const first = event.passes[0], firstExpiry = first.launchAt + Math.abs(event.side * 14 - ALEKSI_LANES[first.targetLane]) / first.speed + .25;
          marker.children[0].material.opacity = index === 0 || state.elapsed >= firstExpiry ? .75 + Math.sin(state.elapsed * 5) * .2 : .4;
        }
      }
    }
    const rear = state.traffic.find(agent => agent.rear && !agent.hit && !agent.passed);
    rearTramLight.visible = !!rear;
    if (rear) {
      const approach = 1 - THREE.MathUtils.smoothstep(rear.z, 6, 29);
      rearTramLight.position.set(rear.x, .112, 2.25 - approach * 1.45);
      rearTramLight.material.uniforms.intensity.value = .76 + approach * .23;
    }
    traffic.update(state, viewPosition); finish.update(state);
  }
  return { colliders: [], dynamicColliders, updateRunner, reset() { colliderTime = -1; updateRunner({ distance: 0, elapsed: 0, traffic: [], crossings: [] }); } };
}
