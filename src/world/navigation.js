const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export const overlaps = (c, x, z, r, y = null) => x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ
  && (y === null ? !c.minY : y + r > (c.minY ?? 0) && y - r < c.height);

// Intersect the whole segment with the expanded collider, rather than sampling
// points along it. Open slabs preserve overlaps(): touching a face is allowed.
function crosses(c, x, y, z, tx, ty, tz, r) {
  if (y === null && c.minY) return false;
  let enter = 0, leave = 1;
  for (let axis = 0; axis < (y === null ? 2 : 3); axis++) {
    const from = axis === 0 ? x : axis === 1 ? z : y;
    const to = axis === 0 ? tx : axis === 1 ? tz : ty;
    const min = (axis === 0 ? c.minX : axis === 1 ? c.minZ : c.minY ?? 0) - r;
    const max = (axis === 0 ? c.maxX : axis === 1 ? c.maxZ : c.height) + r;
    const change = to - from;
    if (change === 0) {
      if (from <= min || from >= max) return false;
    } else {
      const a = (min - from) / change, b = (max - from) / change;
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
      if (enter >= leave) return false;
    }
  }
  return true;
}

// Gameplay queries use simple collision data, independently of rendered meshes.
export function createNavigation({ bounds, colliders = [], dynamicColliders = () => [], routeRadius: configuredRouteRadius = .56 }) {
  // Most spray segments and movement steps are much shorter than a block.
  // Short queries can use the static buckets they touch, even across a cell edge.
  const bucketSize = 6;
  const bucketWidth = Math.ceil((bounds.maxX - bounds.minX) / bucketSize) + 1;
  const bucketDepth = Math.ceil((bounds.maxZ - bounds.minZ) / bucketSize) + 1;
  const buckets = Array.from({ length: bucketWidth * bucketDepth }, () => []);
  const bucketX = x => Math.floor((x - bounds.minX) / bucketSize);
  const bucketZ = z => Math.floor((z - bounds.minZ) / bucketSize);
  for (const collider of colliders) {
    const x0 = Math.max(0, bucketX(collider.minX)), x1 = Math.min(bucketWidth - 1, bucketX(collider.maxX));
    const z0 = Math.max(0, bucketZ(collider.minZ)), z1 = Math.min(bucketDepth - 1, bucketZ(collider.maxZ));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) buckets[z * bucketWidth + x].push(collider);
    }
  }
  function localColliders(minX, minZ, maxX, maxZ) {
    const x = bucketX(minX), z = bucketZ(minZ);
    if (x < 0 || z < 0 || x >= bucketWidth || z >= bucketDepth
      || x !== bucketX(maxX) || z !== bucketZ(maxZ)) return colliders;
    return buckets[z * bucketWidth + x];
  }
  function outside(x, z, r) {
    return x - r < bounds.minX || x + r > bounds.maxX || z - r < bounds.minZ || z + r > bounds.maxZ;
  }
  function blocked(x, z, r = .4, y = null) {
    return outside(x, z, r) || localColliders(x - r, z - r, x + r, z + r).some(c => overlaps(c, x, z, r, y))
      || dynamicColliders().some(c => overlaps(c, x, z, r, y));
  }
  function move(entity, dx, dz, r) {
    const x = clamp(entity.x + dx, bounds.minX + r, bounds.maxX - r);
    // Permit escape if moving scenery has already overlapped an actor.
    const embedded = blocked(entity.x, entity.z, r);
    if (dx && (embedded ? !blocked(x, entity.z, r) : lineClear(entity.x, entity.z, x, entity.z, r))) entity.x = x;
    const z = clamp(entity.z + dz, bounds.minZ + r, bounds.maxZ - r);
    if (dz && (embedded ? !blocked(entity.x, z, r) : lineClear(entity.x, entity.z, entity.x, z, r))) entity.z = z;
  }
  function lineClear(x, z, tx, tz, r = .5) {
    return segmentClear(x, null, z, tx, null, tz, r);
  }
  function lineClear3D(from, to, radius = 0, { allowOutsideOrigin = false, ignoreColliders = [] } = {}) {
    return segmentClear(from.x, from.y, from.z, to.x, to.y, to.z, radius, allowOutsideOrigin, ignoreColliders);
  }
  function segmentClear(x, y, z, tx, ty, tz, r, allowOutsideOrigin = false, ignoreColliders = []) {
    // Gameplay stays inside the map. A camera can look in from beyond its edge.
    if ((!allowOutsideOrigin && outside(x, z, r)) || outside(tx, tz, r)) return false;
    const minX = bucketX(Math.min(x, tx) - r), minZ = bucketZ(Math.min(z, tz) - r);
    const maxX = bucketX(Math.max(x, tx) + r), maxZ = bucketZ(Math.max(z, tz) + r);
    if (minX >= 0 && minZ >= 0 && maxX < bucketWidth && maxZ < bucketDepth
      && (maxX - minX + 1) * (maxZ - minZ + 1) <= 9) {
      for (let row = minZ; row <= maxZ; row++) {
        for (let col = minX; col <= maxX; col++) {
          for (const c of buckets[row * bucketWidth + col]) {
            if (!ignoreColliders.includes(c) && crosses(c, x, y, z, tx, ty, tz, r)) return false;
          }
        }
      }
    } else {
      for (const c of colliders) {
        if (!ignoreColliders.includes(c) && crosses(c, x, y, z, tx, ty, tz, r)) return false;
      }
    }
    for (const c of dynamicColliders()) if (!ignoreColliders.includes(c) && crosses(c, x, y, z, tx, ty, tz, r)) return false;
    return true;
  }

  // One flood field serves all enemies. Rectangular maps need no special cases.
  const originX = Math.floor(bounds.minX), originZ = Math.floor(bounds.minZ);
  const width = Math.ceil(bounds.maxX) - originX, depth = Math.ceil(bounds.maxZ) - originZ;
  const cells = width * depth;
  const distances = new Int32Array(cells), queue = new Uint32Array(cells), open = new Uint8Array(cells);
  const staticOpen = new Uint8Array(cells);
  const routeRadius = configuredRouteRadius;
  const cell = (x, z) => clamp(Math.floor(z - originZ), 0, depth - 1) * width + clamp(Math.floor(x - originX), 0, width - 1);
  const coords = i => ({ x: i % width + originX + .5, z: Math.floor(i / width) + originZ + .5 });
  const neighbours = i => [i % width > 0 ? i - 1 : -1, i % width < width - 1 ? i + 1 : -1, i >= width ? i - width : -1, i < cells - width ? i + width : -1].filter(n => n >= 0);
  let routeTarget = -1, floodedTarget = null;
  const homeRoutes = new Map();
  // Use the same strict edges as overlaps() when rasterizing collider bounds.
  function closeCells(grid, collider) {
    if (collider.minY) return;
    const minX = Math.max(0, Math.floor(collider.minX - routeRadius - originX - .5) + 1);
    const maxX = Math.min(width - 1, Math.ceil(collider.maxX + routeRadius - originX - .5) - 1);
    const minZ = Math.max(0, Math.floor(collider.minZ - routeRadius - originZ - .5) + 1);
    const maxZ = Math.min(depth - 1, Math.ceil(collider.maxZ + routeRadius - originZ - .5) - 1);
    if (minX > maxX) return;
    for (let z = minZ; z <= maxZ; z++) grid.fill(0, z * width + minX, z * width + maxX + 1);
  }
  // Static scenery is fixed. Refresh only the cells under moving colliders.
  for (let i = 0; i < cells; i++) {
    const { x, z } = coords(i);
    staticOpen[i] = Number(!outside(x, z, routeRadius));
  }
  for (const collider of colliders) closeCells(staticOpen, collider);
  function refresh() {
    homeRoutes.clear();
    open.set(staticOpen);
    for (const collider of dynamicColliders()) closeCells(open, collider);
    routeTarget = -1;
    floodedTarget = null;
  }
  function routeTo(x, z) {
    routeTarget = nearestOpenCell(x, z);
  }
  function ensurePlayerRoute() {
    // Direct pursuit doesn't need a flood field. Rebuild only when a query
    // reads it, using the latest destination and obstacle grid.
    if (routeTarget === floodedTarget) return;
    flood(routeTarget, distances);
    floodedTarget = routeTarget;
  }
  // Read a path back to the current route origin.
  function pathFrom(x, z) {
    ensurePlayerRoute();
    let current = cell(x, z);
    if (distances[current] < 0) return [];
    const path = [{ x, z }];
    while (distances[current] > 0) {
      const point = path[path.length - 1];
      const next = neighbours(current).find(index => {
        if (distances[index] !== distances[current] - 1) return false;
        const to = coords(index);
        return lineClear(point.x, point.z, to.x, to.z, routeRadius);
      });
      if (next === undefined) return [];
      current = next;
      path.push(coords(current));
    }
    return path.reverse();
  }
  function nearestOpenCell(x, z) {
    let target = cell(x, z);
    if (!open[target]) {
      let best = Infinity;
      target = -1;
      for (let i = 0; i < cells; i++) if (open[i]) {
        const p = coords(i), d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < best) { best = d; target = i; }
      }
    }
    return target;
  }
  function flood(target, field) {
    field.fill(-1);
    if (target < 0) return;
    let head = 0, tail = 1;
    queue[0] = target; field[target] = 0;
    while (head < tail) {
      const i = queue[head++];
      // No temporary neighbour arrays per visited cell in the flood field.
      for (let side = 0; side < 4; side++) {
        const n = side === 0 ? (i % width > 0 ? i - 1 : -1)
          : side === 1 ? (i % width < width - 1 ? i + 1 : -1)
          : side === 2 ? (i >= width ? i - width : -1)
          : (i < cells - width ? i + width : -1);
        if (n >= 0 && open[n] && field[n] < 0) { field[n] = field[i] + 1; queue[tail++] = n; }
      }
    }
  }
  function chase(x, z, tx, tz, ownDestination = false) {
    if (lineClear(x, z, tx, tz, routeRadius)) return { x: tx - x, z: tz - z };
    let field = distances;
    if (ownDestination) {
      const target = nearestOpenCell(tx, tz);
      field = homeRoutes.get(target);
      if (!field) {
        field = new Int32Array(cells);
        flood(target, field);
        homeRoutes.set(target, field);
      }
    } else ensurePlayerRoute();
    const here = cell(x, z);
    let next = -1, best = Infinity;
    for (const i of [here, ...neighbours(here)]) if (open[i] && field[i] >= 0) {
      const p = coords(i);
      const value = field[i] + Math.hypot(p.x - x, p.z - z) * .2;
      if (value < best && lineClear(x, z, p.x, p.z, routeRadius)) { best = value; next = i; }
    }
    const p = next < 0 ? { x, z } : coords(next);
    return { x: p.x - x, z: p.z - z };
  }
  function flee(x, z, tx, tz, heading = 0) {
    const away = Math.atan2(x - tx, z - tz);
    const distance = Math.hypot(x - tx, z - tz);
    // Local clearance probes let civilians turn along walls while moving away
    // from the impact, independently of the enemies' route to the player.
    for (const reach of [1.3, .5]) {
      let best = -Infinity, direction = null;
      for (let i = 0; i < 16; i++) {
        const angle = away + i * Math.PI / 8, dx = Math.sin(angle), dz = Math.cos(angle);
        const nx = x + dx * reach, nz = z + dz * reach;
        if (!lineClear(x, z, nx, nz, .55)) continue;
        const score = (Math.hypot(nx - tx, nz - tz) - distance) * 1.4
          + Math.cos(angle - heading) * .35;
        if (score > best) { best = score; direction = { x: dx, z: dz }; }
      }
      if (direction) return direction;
    }
    return { x: 0, z: 0 };
  }
  function spawnPoint(player, index, count, ringStart = 7) {
    ensurePlayerRoute();
    for (let tries = 0; tries < 100; tries++) {
      const angle = index / count * Math.PI * 2 + tries * .41;
      const distance = ringStart + Math.random() * 4;
      const x = player.x + Math.cos(angle) * distance, z = player.z + Math.sin(angle) * distance;
      if (!blocked(x, z, .75) && distances[cell(x, z)] >= 0) return { x, z };
    }
    // A small map may not fit the usual spawn ring. Never fall back to a
    // coordinate from a different map, or to a disconnected courtyard.
    let fallback = null, best = -1;
    for (let i = 0; i < cells; i++) if (distances[i] >= 0) {
      const p = coords(i);
      if (blocked(p.x, p.z, .75)) continue;
      if (distances[i] >= 5 && distances[i] <= 12) return p;
      const distance = Math.hypot(p.x - player.x, p.z - player.z);
      if (distance > best) { best = distance; fallback = p; }
    }
    return fallback;
  }
  function pickupPoint({ x, z, jitter = 0 }, radius) {
    ensurePlayerRoute();
    for (let attempt = 0; attempt < (jitter ? 12 : 0); attempt++) {
      const px = x + (Math.random() - .5) * jitter, pz = z + (Math.random() - .5) * jitter;
      if (!blocked(px, pz, radius) && distances[cell(px, pz)] >= 0) return { x: px, z: pz };
    }
    return !blocked(x, z, radius) && distances[cell(x, z)] >= 0 ? { x, z } : null;
  }
  refresh();
  return { move, lineClear, lineClear3D, routeTo, pathFrom, chase, flee, spawnPoint, pickupPoint, refresh, canStandAt: (x, z, radius) => !blocked(x, z, radius) };
}
