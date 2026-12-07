import * as THREE from 'three';
import { createSleighPartDisplay } from '../models/sleigh.js';

const CACHE_RADIUS = 1.55;
const CACHE_VIEW_HEIGHT = 1.8;

export function sleighGuardPosts(world, point) {
  const posts = [];
  for (const radius of [2.45, 4.3, 6, 8]) {
    const candidates = [];
    for (let i = 0; i < 16; i++) {
      const angle = (i + radius) * Math.PI / 8;
      const x = point.x + Math.cos(angle) * radius, z = point.z + Math.sin(angle) * radius;
      if (world.lineClear(point.x, point.z, x, z, .6) && world.pickupPoint({ x, z }, .65)) {
        candidates.push({ x, z });
      }
    }
    // Spread the posts along the walkable sides, including narrow courtyards.
    for (let i = 0; i < 4 && candidates.length; i++) {
      let best = 0, spread = 0;
      for (let j = 0; j < candidates.length; j++) {
        const { x, z } = candidates[j];
        const gap = Math.min(...posts.map(post => (post.x - x) ** 2 + (post.z - z) ** 2));
        if (gap > spread) { best = j; spread = gap; }
      }
      if (spread < 1.55 ** 2) break;
      posts.push(candidates.splice(best, 1)[0]);
    }
  }
  return posts;
}

export function spacedGuardPosts(world, cache, count, fits = () => true) {
  const points = [];
  const candidates = [];
  for (const radius of [3.4, 4.7, 6, 7.4]) {
    for (let i = 0; i < 24; i++) {
      const angle = i * Math.PI / 12;
      const point = { x: cache.x + Math.cos(angle) * radius, z: cache.z + Math.sin(angle) * radius };
      if (fits(point) && world.lineClear(cache.x, cache.z, point.x, point.z, .55) && world.pickupPoint(point, .75)) {
        candidates.push({ point, angle, radius });
      }
    }
  }
  const chosen = [];
  while (points.length < count) {
    let best = null, bestScore = -Infinity;
    for (const candidate of candidates) {
      const { point, angle, radius } = candidate;
      if (points.some(other => Math.hypot(other.x - point.x, other.z - point.z) < 2.6)) continue;
      const arc = Math.min(Math.PI, ...chosen.map(other => Math.acos(Math.cos(other.angle - angle))));
      const score = arc - (radius - 3.4) * .12;
      if (score > bestScore) { best = candidate; bestScore = score; }
    }
    if (!best) break;
    chosen.push(best);
    points.push(best.point);
  }
  return points;
}

export function randomSleighCachePoint(world, player, radius = .85, camera = null, guardCount = 0, guardFits) {
  const [anchor] = world.pickupPoints('sleigh', radius);
  if (!anchor) return null;
  world.routeTo(player.x, player.z);
  const candidates = [];
  let frustum = null;
  const cacheBounds = new THREE.Sphere(new THREE.Vector3(), 1.9);
  if (camera) {
    camera.updateMatrixWorld(true);
    frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  }
  const inStartingView = point => {
    if (!frustum) return false;
    cacheBounds.center.set(point.x, CACHE_VIEW_HEIGHT, point.z);
    return frustum.intersectsSphere(cacheBounds);
  };
  const addCandidate = point => {
    if (!point || Math.hypot(point.x - player.x, point.z - player.z) < 8 || inStartingView(point)) return;
    if (guardCount ? spacedGuardPosts(world, point, guardCount, guardFits).length < guardCount
      : sleighGuardPosts(world, point).length < 10) return;
    if (candidates.every(other => Math.hypot(other.x - point.x, other.z - point.z) > 2.4)) candidates.push(point);
  };

  for (let attempt = 0; attempt < 48; attempt++) {
    const angle = Math.random() * Math.PI * 2;
    const distance = 3.5 + Math.random() * 7.5;
    const point = world.pickupPoint({
      x: anchor.x + Math.cos(angle) * distance,
      z: anchor.z + Math.sin(angle) * distance,
    }, radius);
    addCandidate(point);
  }

  // Authored sleigh anchors keep the search in a sensible district, while this
  // wider fallback lets a camera-facing anchor move to another reachable spot.
  const bounds = world.bounds;
  if (camera && bounds) for (let attempt = 0; attempt < 320; attempt++) {
    const point = world.pickupPoint({
      x: bounds.minX + 1.1 + Math.random() * (bounds.maxX - bounds.minX - 2.2),
      z: bounds.minZ + 1.1 + Math.random() * (bounds.maxZ - bounds.minZ - 2.2),
    }, radius);
    if (!point || Math.hypot(point.x - player.x, point.z - player.z) < 16) continue;
    addCandidate(point);
  }

  const chooseCandidate = () => {
    if (!candidates.length) return null;
    if (!camera) return candidates[Math.floor(Math.random() * candidates.length)];

    // Keep the cache random, but bias it toward the farther end of reachable
    // routes so each search asks the player to cross more of the district.
    const reachable = candidates.map(point => {
      const path = world.pathFrom(point.x, point.z);
      if (path.length < 2) return null;
      let distance = 0;
      for (let i = 1; i < path.length; i++) {
        distance += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
      }
      return { point, distance };
    }).filter(Boolean).sort((a, b) => a.distance - b.distance);
    if (reachable.length) {
      const farthestPool = reachable.slice(Math.floor(reachable.length * .6));
      return farthestPool[Math.floor(Math.random() * farthestPool.length)].point;
    }
    return null;
  };

  const selected = chooseCandidate();
  if (selected) return selected;

  // Random sampling can miss the few legal spots in a dense district. Scan
  // reachable ground on a one-metre grid only after that happens, and stop as
  // soon as there are enough alternatives to retain the normal random choice.
  if (camera && bounds) {
    const margin = radius + .5;
    const step = 1;
    const columns = Math.floor((bounds.maxX - bounds.minX - margin * 2) / step) + 1;
    const rows = Math.floor((bounds.maxZ - bounds.minZ - margin * 2) / step) + 1;
    const startColumn = Math.floor(Math.random() * columns);
    const startRow = Math.floor(Math.random() * rows);
    for (let rowOffset = 0; rowOffset < rows && candidates.length < 24; rowOffset++) {
      const row = (startRow + rowOffset) % rows;
      const reverse = rowOffset % 2 === 1;
      for (let columnOffset = 0; columnOffset < columns && candidates.length < 24; columnOffset++) {
        const column = reverse
          ? (startColumn - columnOffset + columns) % columns
          : (startColumn + columnOffset) % columns;
        const point = world.pickupPoint({
          x: bounds.minX + margin + column * step,
          z: bounds.minZ + margin + row * step,
        }, radius);
        addCandidate(point);
      }
    }
  }

  const fallback = chooseCandidate();
  if (fallback) return fallback;
  return camera ? null : anchor;
}

export function createSleighCache(scene, world, parts) {
  const root = new THREE.Group();
  root.name = 'Hidden sleigh part';
  scene.add(root);
  const models = parts.map(part => createSleighPartDisplay(part, 1.8));
  root.add(...models);
  const size = 48;
  const alpha = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const radius = Math.hypot((2 * x + 1) / size - 1, (2 * y + 1) / size - 1);
    const value = 255 * Math.max(0, 1 - radius * radius) ** 2.5;
    alpha.set([value, value, value, 255], (y * size + x) * 4);
  }
  const alphaMap = new THREE.DataTexture(alpha, size, size);
  alphaMap.minFilter = alphaMap.magFilter = THREE.LinearFilter;
  alphaMap.needsUpdate = true;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 4.5), new THREE.MeshBasicMaterial({
    color: '#ffc65e', alphaMap, transparent: true, opacity: .7, depthWrite: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = .045;
  root.add(glow);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.09, 1.15, 48),
    new THREE.MeshBasicMaterial({ color: '#ffe8a6', transparent: true, opacity: .8, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = .055;
  root.add(ring);
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(.94, 1.03, .31, 8),
    new THREE.MeshStandardMaterial({ color: '#50332c', roughness: .85 }),
  );
  base.position.y = .16;
  root.add(base);
  let model = null;

  function clear() {
    root.visible = false;
    model = null;
  }
  clear();

  return {
    clear,
    get point() { return model ? root.position : null; },
    place(point, index, { displayStand = true } = {}) {
      models.forEach((piece, position) => { piece.visible = position === index; });
      model = models[index];
      root.position.set(point.x, 0, point.z);
      root.visible = true;
      base.visible = ring.visible = glow.visible = displayStand;
    },
    poseDroppedPart(time, dropping) {
      if (!model) return;
      const fall = dropping && time < .6 ? 2.3 * (1 - (time / .6) ** 2) : 0;
      const bounce = dropping && time >= .6 && time < 1
        ? Math.sin((time - .6) / .4 * Math.PI) * (1 - time) * .8 : 0;
      const drift = dropping ? Math.max(0, 1 - time / 1.03) ** 2 : 0;
      model.position.set(-.42 * drift, .53 + fall + bounce, -.95 * drift);
      model.rotation.set(.16 + fall * .38, .55 + drift * 3.2, -.19 * fall);
    },
    update(time, player, reducedMotion) {
      if (!model) return false;
      model.position.set(0, reducedMotion ? 1.12 : 1.12 + Math.sin(time * 2.4) * .14, 0);
      model.rotation.set(0, reducedMotion ? .55 : time * .9, 0);
      ring.material.opacity = reducedMotion ? .8 : .7 + Math.sin(time * 3) * .23;
      glow.material.opacity = reducedMotion ? .7 : .68 + Math.sin(time * 2.2) * .12;
      const { x, z } = root.position;
      if (Math.hypot(player.x - x, player.z - z) > CACHE_RADIUS || !world.lineClear(player.x, player.z, x, z, .12)) return false;
      clear();
      return true;
    },
  };
}
