import { Vector3 } from 'three';

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function arenaBalance(strength) {
  const step = strength - 1;
  return {
    guards: Math.min(6, 3 + strength),
    guardPursuers: Math.min(4, 1 + strength),
    patrols: [16, 19, 21, 23][Math.min(3, strength - 1)],
    openingGeese: 2 + Math.floor(strength / 2),
    openingGrace: strength === 1 ? 3 : 0,
    biteGrace: 2.2 - step * .2,
    firstArrival: strength >= 4 ? 53 - step * 7 : 8,
    arrivalInterval: strength >= 4 ? 42 - step * 5 : 8,
    arrivalJitter: strength >= 4 ? 7 : 2,
    arrivalIntervalJitter: strength >= 4 ? 8 : 2,
    arrivalSize: strength < 3 ? 1 : 2,
    interceptInterval: 12 - step * 2,
    interceptLimit: strength < 3 ? 1 : 2,
  };
}

// Sample every region, then fill the largest gaps between occupied sites.
export function spreadArenaPoints(world, count, avoid, accept = () => true, clearance = .75) {
  const { minX, maxX, minZ, maxZ } = world.bounds;
  const candidates = [];
  const columns = Math.ceil((maxX - minX) / 3), rows = Math.ceil((maxZ - minZ) / 3);
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const x = minX + (i + Math.random()) / columns * (maxX - minX);
    const z = minZ + (j + Math.random()) / rows * (maxZ - minZ);
    const point = { x, z };
    if (accept(point) && world.pickupPoint(point, clearance)) candidates.push({ point, weight: .78 + Math.random() * .44 });
  }
  const points = [];
  while (points.length < count && candidates.length) {
    let best = -1, score = -1;
    const occupied = [...avoid, ...points];
    for (let i = 0; i < candidates.length; i++) {
      const { point, weight } = candidates[i];
      let spacing = Infinity;
      for (const other of occupied) spacing = Math.min(spacing, gap(point, other));
      if (spacing < 3) continue;
      const value = Math.min(spacing, 26) * weight;
      if (value > score) { best = i; score = value; }
    }
    if (best < 0) break;
    points.push(candidates.splice(best, 1)[0].point);
  }
  return points;
}

// The navigation route ends at the hero. Walk back from that end so
// reinforcements land on the path ahead of the hero, not behind him.
export function routeAhead(route, player, minDistance = 6, maxDistance = 26) {
  if (!route.length) return [];
  const first = route[0], last = route[route.length - 1];
  const forward = Math.hypot(first.x - player.x, first.z - player.z)
    <= Math.hypot(last.x - player.x, last.z - player.z);
  const points = [];
  let previous = player, travelled = 0;
  for (let step = 0; step < route.length; step++) {
    const point = route[forward ? step : route.length - 1 - step];
    travelled += Math.hypot(point.x - previous.x, point.z - previous.z);
    previous = point;
    if (travelled > maxDistance) break;
    if (travelled >= minDistance) points.push(point);
  }
  return points;
}


export function placeArenaBonuses(world, player, cache, reserved, strength) {
  const kinds = ['battery', 'medkit', 'skates', 'medkit', 'battery', 'medkit', 'skates', 'battery', 'medkit'];
  if (strength >= 2) kinds.push('skates');
  if (strength >= 3) kinds.push('medkit');
  const avoid = [player, cache, ...reserved];
  const clearance = player.radius + .16;
  const nearby = spreadArenaPoints(world, 1, avoid, candidate => {
    const distance = gap(candidate, player);
    return distance >= 6 && distance <= 14 && world.lineClear(player.x, player.z, candidate.x, candidate.z, .22);
  }, clearance);
  const scattered = spreadArenaPoints(world, kinds.length - nearby.length, [...avoid, ...nearby],
    point => gap(point, player) > 5, clearance);
  return [...nearby, ...scattered].map((point, index) => ({ kind: kinds[index], point }));
}

export const OPENING_GOOSE_RADIUS = 9;

// The opening flock is composed in screen space. A point within walking
// distance alone can still be behind a wall or outside a narrow viewport.
export function placeOpeningGeese(world, player, camera, count) {
  camera.updateMatrixWorld(true);
  const projected = new Vector3();
  const candidates = [];
  const heading = Math.random() * Math.PI * 2;
  for (const radius of [5.5, 6.8, 8.1, 4.4, 8.8, 3.4]) {
    for (let i = 0; i < 48; i++) {
      const angle = heading + i * Math.PI / 24;
      const location = { x: player.x + Math.cos(angle) * radius, z: player.z + Math.sin(angle) * radius };
      projected.set(location.x, .65, location.z).project(camera);
      if (Math.abs(projected.x) > .82 || Math.abs(projected.y) > .83 || Math.abs(projected.z) >= 1) continue;
      if (!world.pickupPoint(location, .75)
        || !world.lineClear3D(camera.position, { ...location, y: .55 }, .2, { allowOutsideOrigin: true })) continue;
      candidates.push({ location, x: projected.x, y: projected.y, weight: Math.random() });
    }
  }
  const selected = [];
  while (selected.length < count) {
    let best, bestScore = -Infinity;
    for (const candidate of candidates) {
      if (selected.some(other => gap(candidate.location, other.location) < 1.95)) continue;
      const screenGap = Math.min(1, ...selected.map(other => Math.hypot(candidate.x - other.x, candidate.y - other.y)));
      const score = screenGap - Math.hypot(candidate.x, candidate.y) * .4 + candidate.weight * .08;
      if (score > bestScore) { best = candidate; bestScore = score; }
    }
    if (!best) break;
    selected.push(best);
  }
  return selected.map(point => point.location);
}

// Keep most patrols apart, with two or three small groups in open areas.
export function placeArenaPatrols(world, count, player, cache, posts, noticeRange) {
  const avoid = [player, cache, ...posts];
  const fits = point => gap(point, player) > Math.max(OPENING_GOOSE_RADIUS + 1, noticeRange + .9) && gap(point, cache) > 8;
  const groupSizes = count < 14 ? [2] : [3, 2];
  const extra = groupSizes.reduce((sum, size) => sum + size - 1, 0);
  const route = world.pathFrom(cache.x, cache.z);
  const alongRoute = spreadArenaPoints(world, Math.floor(count / 5), avoid, point => fits(point)
    && route.some(step => gap(point, step) < 6 && world.lineClear(point.x, point.z, step.x, step.z, .55)));
  const centres = [...spreadArenaPoints(world, count - extra - alongRoute.length, [...avoid, ...alongRoute], fits), ...alongRoute];
  const patrols = [...centres];
  const groupCentres = new Set();
  for (const size of groupSizes) {
    for (const centre of centres) {
      if (groupCentres.has(centre)) continue;
      const members = [];
      const angle = Math.random() * Math.PI * 2;
      for (let i = 0; i < 16 && members.length < size - 1; i++) {
        const heading = angle + i * Math.PI / 8;
        const point = { x: centre.x + Math.cos(heading) * 2.8, z: centre.z + Math.sin(heading) * 2.8 };
        if (!fits(point) || !world.pickupPoint(point, .75)
          || !world.lineClear(centre.x, centre.z, point.x, point.z, .6)
          || patrols.some(other => other !== centre && gap(point, other) < 3.6)
          || members.some(other => gap(point, other) < 2.25)) continue;
        members.push(point);
      }
      if (members.length !== size - 1) continue;
      groupCentres.add(centre);
      patrols.push(...members);
      break;
    }
  }
  if (patrols.length < count) {
    patrols.push(...spreadArenaPoints(world, count - patrols.length, [...avoid, ...patrols], fits));
  }
  return patrols;
}

export function sendRouteInterceptors(world, player, enemies, route, time, limit) {
  const active = enemies.filter(enemy => enemy.alive && enemy.intercept?.until > time);
  if (active.length >= limit) return false;
  const alreadyIntercepting = active.length;
  const available = enemies.filter(enemy => enemy.alive && enemy.home && !enemy.guardPost
    && !enemy.arrival && !enemy.intercept && !enemy.packLeader && enemy.interest <= 0
    && !(enemy.noticeAfter > time) && (enemy.nextIntercept ?? 0) <= time && gap(enemy, player) < 17);
  for (const point of routeAhead(route, player, 6, 15).reverse()) {
    if (gap(player, point) < 6 || !world.pickupPoint(point, .75)
      || active.some(enemy => gap(point, enemy.intercept) < 4)
      || enemies.some(enemy => enemy.alive && gap(point, enemy) < 2)) continue;
    let best = -1, distance = 10;
    for (const [index, enemy] of available.entries()) {
      const approach = gap(point, enemy);
      if (approach < distance && approach < gap(point, player) * .85
        && world.lineClear(enemy.x, enemy.z, point.x, point.z, enemy.size)) {
        best = index;
        distance = approach;
      }
    }
    if (best < 0) continue;
    const [enemy] = available.splice(best, 1);
    enemy.intercept = { ...point, until: time + 5.5 };
    enemy.nextIntercept = time + 13;
    active.push(enemy);
    if (active.length >= limit || !available.length) break;
  }
  return active.length > alreadyIntercepting;
}
