import * as THREE from 'three';
import { createJoulupukki } from '../models/joulupukki.js';

const { lerp, smoothstep } = THREE.MathUtils;
const LAUNCH_TIME = 1.8;
const REVEAL_TIME = 8.4;
const REDUCED_REVEAL_TIME = 4.8;
const SPARKS = 74;
const TAIL = 3;
const LIFETIME = 2.9;
const FIREWORK_CYCLE = 7.05;
const GOLD = '#ffc44e', RED = '#ff605a', MINT = '#5bffc0', BLUE = '#83b9ff', PINK = '#f78ded';

// The shells fill the sky behind Helsinki Cathedral. Staggering each pair
// leaves the sleigh easy to follow while it is low over the square.
const SHELLS = [
  [4.6, -22, 26, -63, GOLD, 10], [5.1, 22, 31, -69, BLUE, 12],
  [5.7, -5, 33, -83, PINK, 11], [6.3, 29, 24, -66, MINT, 10],
  [6.7, -31, 34, -75, RED, 13], [7.3, 10, 25, -61, GOLD, 10],
  [7.8, 31, 36, -80, PINK, 12], [8.1, -15, 36, -76, BLUE, 13],
  [8.7, 1, 29, -63, MINT, 10], [9.0, 18, 34, -79, GOLD, 13],
  [9.3, -25, 24, -62, RED, 10], [9.8, 30, 29, -69, BLUE, 11],
  [10.3, -11, 33, -76, GOLD, 12], [10.5, 12, 37, -85, PINK, 13],
  [11.0, -29, 31, -77, MINT, 12], [11.3, 25, 27, -66, GOLD, 11],
];

function createFireworks() {
  const capacity = SHELLS.length * SPARKS * TAIL;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const glow = new THREE.BufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('sparkColor', colors);
  geometry.setAttribute('glow', glow);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { pixelHeight: { value: 700 } },
    vertexShader: `
      uniform float pixelHeight;
      attribute vec3 sparkColor;
      attribute vec2 glow;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = sparkColor;
        vAlpha = glow.x;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(glow.y * pixelHeight / -view.z, 1.0, 18.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float distanceFromCenter = length(gl_PointCoord - vec2(.5)) * 2.0;
        float halo = 1.0 - smoothstep(0.08, 1.0, distanceFromCenter);
        float core = 1.0 - smoothstep(0.0, .38, distanceFromCenter);
        gl_FragColor = vec4(mix(vColor, vec3(1.0), core * .82), vAlpha * halo);
        #include <colorspace_fragment>
      }
    `,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'Fireworks over Helsinki Cathedral';
  points.frustumCulled = false;
  geometry.setDrawRange(0, 0);
  points.visible = false;
  const palette = SHELLS.map(shell => new THREE.Color(shell[4]));
  const directions = Array.from({ length: SPARKS }, (_, index) => {
    const y = 1 - 2 * (index + .5) / SPARKS;
    const radius = Math.sqrt(1 - y ** 2), angle = index * 2.39996;
    return new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius * .72);
  });
  return {
    points,
    resize(height) { material.uniforms.pixelHeight.value = height; },
    pose(time, reduced) {
      let count = 0;
      for (const [shellIndex, [at, x, y, z, , radius]] of SHELLS.entries()) {
        if (reduced && shellIndex % 4 !== 0) continue;
        if (time < at) continue;
        const age = (time - at) % FIREWORK_CYCLE;
        if (age >= LIFETIME) continue;
        const color = palette[shellIndex];
        for (const [index, direction] of directions.entries()) {
          if (reduced && index % 2) continue;
          for (let tail = 0; tail < (reduced ? 1 : TAIL); tail++) {
            const t = Math.max(0, age - tail * .10);
            const reach = radius * (1 - Math.exp(-t * 1.38)) * (.72 + ((index * 13) % 17) * .021);
            const flicker = reduced ? 1 : .8 + Math.sin(t * 16 + index * 2.1) * .2;
            positions.setXYZ(count, x + direction.x * reach, y + direction.y * reach - t ** 2 * .53, z + direction.z * reach);
            colors.setXYZ(count, color.r, color.g, color.b);
            glow.setXY(count, (1 - smoothstep(age, .9, LIFETIME)) * flicker * (1 - tail * .27), .89 - tail * .21);
            count++;
          }
        }
      }
      points.visible = count > 0;
      geometry.setDrawRange(0, count);
      if (!count) return;
      for (const [attribute, stride] of [[positions, 3], [colors, 3], [glow, 2]]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * stride);
        attribute.needsUpdate = true;
      }
    },
  };
}

export function createVictoryFlight(scene, parts) {
  const camera = new THREE.PerspectiveCamera(46, 1, .1, 240);
  const root = new THREE.Group();
  root.name = 'Victory sleigh flight';
  root.visible = false;
  const sleigh = new THREE.Group();
  sleigh.name = 'Assembled sleigh';
  for (const { model } of parts) {
    const part = model.clone(true);
    part.position.set(0, 0, 0);
    part.rotation.set(0, 0, 0);
    part.visible = true;
    sleigh.add(part);
  }
  const santa = createJoulupukki();
  santa.root.position.set(0, 1.78, -.04);
  sleigh.add(santa.root);
  const fireworks = createFireworks();
  root.add(sleigh, fireworks.points);
  scene.add(root);
  const target = new THREE.Vector3(), closePosition = new THREE.Vector3(), closeTarget = new THREE.Vector3();
  let elapsed = 0, flightStart = 0, reduced = false, revealed = false, witness = null;
  let onLaunch;
  const revealTime = () => reduced && !flightStart ? REDUCED_REVEAL_TIME : REVEAL_TIME;

  function pose() {
    const sceneTime = reduced && !flightStart
      ? Math.min(elapsed, REDUCED_REVEAL_TIME) * (REVEAL_TIME / REDUCED_REVEAL_TIME)
      : elapsed;
    const rise = Math.min(5.75, Math.max(0, sceneTime - LAUNCH_TIME));
    sleigh.visible = rise < 5.75;
    sleigh.position.set(-.6 + .95 * rise + .76 * rise ** 2, .55 * rise + 1.42 * rise ** 2, 5.2 - 1.8 * rise - 1.88 * rise ** 2);
    sleigh.rotation.set(-.24 * smoothstep(rise, 0, 1.45), Math.atan2(.95 + 1.52 * rise, -1.8 - 3.76 * rise),
      .14 * smoothstep(rise, .6, 2.4));
    const wave = reduced ? 0 : smoothstep(sceneTime, .22, .64) * (1 - smoothstep(sceneTime, 1.5, 1.83));
    santa.arms[0].rotation.set(-.24 - wave * 1.85, 0, -.18 - wave * (.45 + .22 * Math.sin(sceneTime * 12)));
    santa.arms[1].rotation.x = -.24;

    if (witness && sleigh.visible) {
      witness.root.rotation.y = Math.atan2(sleigh.position.x - witness.root.position.x, sleigh.position.z - witness.root.position.z);
      witness.body.rotation.x = -.22 * smoothstep(rise, .3, 2.9);
    }

    const pullback = smoothstep(sceneTime, 1.7, 3.55);
    const followSky = smoothstep(sceneTime, 3.45, 6.5);
    const slide = smoothstep(sceneTime, 1.7, 3.12);
    const portrait = camera.aspect < 1;
    // Start inside the square, below the camera's later view over the tram wires.
    camera.position.set(lerp(portrait ? 11.7 : 9.6, 1.3, slide), lerp(5.2, 7.8, pullback) + 2.3 * followSky,
      lerp(7.65, portrait ? 29 : 23, pullback));
    target.set(lerp(-2.4, 1.5, followSky) - 1.8 * Math.sin(Math.PI * pullback), lerp(2.1, 5.7, pullback) + 7.5 * followSky,
      lerp(5.6, -10.5, pullback) - 16.5 * followSky);
    if (flightStart && !reduced) {
      const close = 1 - smoothstep(elapsed - flightStart, .28, 1.55);
      const { x, y, z } = sleigh.position;
      closePosition.set(x - 6, y - 2, z + (portrait ? 12 : 9));
      closeTarget.set(x, y + .7, z);
      camera.position.lerp(closePosition, close);
      target.lerp(closeTarget, close);
    }
    camera.lookAt(target);
    fireworks.pose(sceneTime, reduced);
  }

  return {
    camera,
    prepare(renderer) { return renderer.compileAsync(root, camera, scene); },
    get visible() { return root.visible; },
    get active() { return root.visible && !revealed; },
    start(hero, reducedMotion, onWhoosh, startAt = 0) {
      elapsed = startAt;
      flightStart = startAt;
      revealed = false;
      reduced = reducedMotion;
      witness = hero;
      witness.root.position.set(-4.8, 0, 7.3);
      witness.body.position.set(0, 0, 0);
      witness.body.rotation.set(0, 0, 0);
      root.visible = true;
      onLaunch = startAt ? null : onWhoosh;
      pose();
    },
    update(dt) {
      if (!root.visible) return false;
      if (reduced && revealed) return false;
      elapsed += dt;
      const launchAt = reduced ? LAUNCH_TIME * REDUCED_REVEAL_TIME / REVEAL_TIME : LAUNCH_TIME;
      if (onLaunch && elapsed >= launchAt) {
        onLaunch();
        onLaunch = null;
      }
      pose();
      if (revealed || elapsed < revealTime()) return false;
      revealed = true;
      return true;
    },
    resize(width, height, pixelRatio = 1) {
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.fov = camera.aspect < .7 ? 59 : 46;
      camera.updateProjectionMatrix();
      fireworks.resize(height * pixelRatio);
      if (root.visible) pose();
    },
    clear() {
      onLaunch = null;
      root.visible = false;
      witness = null;
    },
  };
}
