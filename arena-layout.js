const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function arenaBalance(district, strength) {
  const area = (district.bounds.maxX - district.bounds.minX) * (district.bounds.maxZ - district.bounds.minZ);
  const patrols = district.id === 'harbor' && strength === 1 ? 5
    : Math.min(17, 8 + strength * 2 + Math.max(0, Math.round(area / 2500) - 3));
  return {
    guards: Math.min(5, 2 + strength),
    patrols,
    firstArrival: Math.max(29, 48 - (strength - 1) * 6),
    arrivalInterval: Math.max(22, 35 - (strength - 1) * 4),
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
