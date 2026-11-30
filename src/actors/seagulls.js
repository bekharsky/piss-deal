import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createGullFlight, RUNNER_GULL_COUNT } from './gull-flight.js';
import { disposeObject } from '../world/dispose.js';

const TRAM_CUE_CALL = .36;
const TRAM_CUE_CATCH_UP = .55;
const TRAM_CUE_BANK = 1.65;
const TRAM_CUE_DURATION = 3.25;
const TRAM_CUE_TRAIL = 2.65;

function tramGullHeight(age) {
  const dip = 1 - THREE.MathUtils.smoothstep(age, 0, TRAM_CUE_CATCH_UP);
  const climb = THREE.MathUtils.clamp((age - TRAM_CUE_BANK) / (TRAM_CUE_DURATION - TRAM_CUE_BANK), 0, 1);
  return 3 + 1.25 * dip + 43 * climb ** 1.85;
}

function tramGullDistance(age) {
  const approach = 1 - THREE.MathUtils.clamp(age / TRAM_CUE_CATCH_UP, 0, 1);
  const departure = Math.max(0, age - TRAM_CUE_BANK);
  return TRAM_CUE_TRAIL + 7.95 * approach ** 2 - 22 * departure ** 1.2;
}

function flapWings(wings, flap) {
  for (const pivot of wings) pivot.rotation.z = flap * pivot.scale.x;
}

// The ambient flock and the tram cue share geometry and materials.
export function createSeagulls(scene, world, callbacks = {}) {
  const root = new THREE.Group(); root.name = 'Ambient seagulls'; root.visible = false;
  scene.add(root);
  const white = new THREE.MeshStandardMaterial({ color: '#f7f5e9', roughness: .85 });
  const gold = new THREE.MeshStandardMaterial({ color: '#e7af42', roughness: .7 });
  const black = new THREE.MeshStandardMaterial({ color: '#222e33', roughness: .8 });
  const sphere = new THREE.SphereGeometry(1, 10, 7);
  function mergeSphereParts(parts) {
    const pieces = parts.map(([x, y, z, width, height, depth]) =>
      sphere.clone().scale(width, height, depth).translate(x, y, z));
    const geometry = mergeGeometries(pieces);
    for (const piece of pieces) piece.dispose();
    return geometry;
  }
  const bodyGeometry = mergeSphereParts([
    [0, 0, 0, .25, .23, .62],
    [0, .17, .48, .2, .22, .23],
    [0, -.03, -.64, .2, .07, .3],
  ]);
  const eyeGeometry = mergeSphereParts([
    [-.18, .22, .55, .025, .03, .03],
    [.18, .22, .55, .025, .03, .03],
  ]);
  const cone = new THREE.ConeGeometry(.085, .35, 6).rotateX(Math.PI / 2);
  const wing = new THREE.BufferGeometry();
  const points = [[.05, 0, .28], [.45, .06, .25], [.88, .02, -.07], [1.45, -.04, -.5], [.96, 0, -.43], [.4, 0, -.35], [.05, 0, -.28]];
  const vertices = [], colors = [];
  for (let i = 1; i < points.length - 1; i++) for (const index of [0, i, i + 1]) {
    vertices.push(...points[index]);
    const color = new THREE.Color(index === 3 ? '#293338' : index === 2 || index === 4 ? '#a9b3b5' : '#eff0e7');
    colors.push(color.r, color.g, color.b);
  }
  wing.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  wing.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); wing.computeVertexNormals();
  const wingMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85, side: THREE.DoubleSide });
  const markerGeometry = new THREE.RingGeometry(.87, 1, 32).rotateX(-Math.PI / 2);
  const shadowMaterial = new THREE.MeshBasicMaterial({ color: '#28373a', transparent: true, opacity: .13, depthWrite: false });
  const shadowGeometry = new THREE.CircleGeometry(.5, 20).rotateX(-Math.PI / 2);

  function part(parent, geometry, material, position, scale) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position); mesh.scale.set(...scale); parent.add(mesh);
    return mesh;
  }
  function createBird() {
    const bird = new THREE.Group(); root.add(bird);
    bird.add(new THREE.Mesh(bodyGeometry, white), new THREE.Mesh(eyeGeometry, black));
    part(bird, cone, gold, [0, .14, .78], [1, 1, 1]);
    const wings = [-1, 1].map(side => {
      const pivot = new THREE.Group(); pivot.scale.x = side;
      part(pivot, wing, wingMaterial, [0, 0, 0], [1, 1, 1]); bird.add(pivot);
      return pivot;
    });
    return { bird, wings };
  }

  const models = Array.from({ length: RUNNER_GULL_COUNT }, () => {
    const { bird, wings } = createBird();
    const shadow = part(root, shadowGeometry, shadowMaterial, [0, .09, 0], [2, 1, .8]);
    const marker = part(root, markerGeometry, new THREE.MeshBasicMaterial({ color: '#ffe29b', transparent: true, opacity: .8, depthWrite: false, side: THREE.DoubleSide }), [0, .1, 0], [1, 1, 1]);
    const drop = part(root, sphere, white, [0, 0, 0], [.12, .24, .12]);
    return { bird, wings, shadow, marker, drop };
  });
  const tramCue = createBird();
  tramCue.bird.name = 'Rear tram warning gull';
  tramCue.bird.visible = false;
  let cueTram = null, lastCueAge = 0, chaseX = 0;

  function updateTramWarning(elapsed, tram, playerX) {
    const age = tram ? elapsed - tram.spawnTime : Infinity;
    const bird = tramCue.bird;
    bird.visible = age >= 0 && age < TRAM_CUE_DURATION && !tram.hit && !tram.passed;
    if (!bird.visible) return;
    if (cueTram !== tram) {
      cueTram = tram;
      lastCueAge = -1;
      chaseX = playerX;
      bird.position.x = tram.x;
    }
    if (lastCueAge < TRAM_CUE_CALL && age >= TRAM_CUE_CALL) callbacks.onCall?.('tram');
    const dt = Math.max(age - lastCueAge, 0);
    // Approach from the occupied rail, shadow the runner, then show the escape
    // route while the tram's front is still below the camera frame.
    if (age < TRAM_CUE_BANK) chaseX = THREE.MathUtils.damp(chaseX, playerX, 9, dt);
    const caughtUp = THREE.MathUtils.smoothstep(age, .19, TRAM_CUE_CATCH_UP);
    const bank = THREE.MathUtils.smoothstep(age, TRAM_CUE_BANK, 2.12);
    const x = THREE.MathUtils.lerp(tram.x, chaseX, caughtUp) * (1 - bank);
    const lateral = dt > 0 ? (x - bird.position.x) / dt : 0;
    const climb = (tramGullHeight(age + .02) - tramGullHeight(age - .02)) / .04;
    const forward = Math.max(10, (tramGullDistance(age - .02) - tramGullDistance(age + .02)) / .04);
    bird.position.set(x, tramGullHeight(age), tramGullDistance(age));
    bird.rotation.set(
      -Math.atan2(climb, Math.hypot(forward, lateral)) * .7,
      Math.atan2(lateral, -forward),
      Math.atan2(lateral, forward) * .9,
      'YXZ',
    );
    flapWings(tramCue.wings, Math.sin(age * 15) * .44);
    lastCueAge = age;
  }

  const flight = createGullFlight({ ...callbacks,
    runnerGullCount: RUNNER_GULL_COUNT,
    canStandAt: (...args) => world.canStandAt(...args),
    lineClear3D: (...args) => world.lineClear3D(...args),
  });
  let time = 0;

  function render(dt = 0) {
    for (const state of flight.birds) {
      const model = models[state.id];
      model.bird.visible = state.phase !== 'waiting' && state.phase !== 'away';
      if (model.bird.visible) {
        model.bird.position.set(state.x, state.hitHeight, state.z);
        const speed = Math.hypot(state.vx, state.vz);
        if (speed > .01) {
          const yaw = Math.atan2(state.vx, state.vz), turn = yaw - model.bird.rotation.y;
          model.bird.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-10 * dt));
        }
        model.bird.rotation.x = THREE.MathUtils.damp(model.bird.rotation.x, -Math.atan2(state.vy, speed || 1) * .6, 10, dt);
        const flap = state.phase === 'dive' ? -.6 : Math.sin(time * (!state.alive ? 15 : 8) + state.id * 2) * .3;
        flapWings(model.wings, flap);
        model.shadow.visible = state.hitHeight < 10 && world.canStandAt(state.x, state.z, .1);
        model.shadow.position.set(state.x, .09, state.z);
      } else {
        model.shadow.visible = false;
      }
      model.marker.visible = !!state.target;
      if (state.target) {
        model.marker.position.set(state.target.x, .1, state.target.z);
        model.marker.scale.setScalar(.9 + Math.sin(time * 12) * .08);
        model.marker.material.color.set(state.phase.startsWith('drop') ? '#f8f4db' : '#ffc76b');
      }
      model.drop.visible = !!state.drop;
      if (state.drop) model.drop.position.set(state.drop.x, state.drop.y, state.drop.z);
    }
  }

  return {
    birds: flight.birds,
    reset(player, runner, options) {
      time = 0;
      cueTram = null;
      tramCue.bird.visible = false;
      flight.reset(player, runner, options);
      for (const { bird, shadow, marker, drop } of models.slice(flight.birds.length)) {
        bird.visible = shadow.visible = marker.visible = drop.visible = false;
      }
      root.visible = true;
      render();
    },
    clear() { root.visible = false; },
    update(dt, player, options) { time += dt; flight.update(dt, player, options); render(dt); },
    updateTramWarning,
    repel: flight.repel,
    dispose() { disposeObject(root); },
  };
}
