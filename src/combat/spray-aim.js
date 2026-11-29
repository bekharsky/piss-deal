export function createSprayAim(isVisible = () => true) {
  const facing = { dx: 0, dz: 1, airborne: false, target: null };
  return (player, birds, airborne, firing = false) => {
    facing.dx = player.dx;
    facing.dz = player.dz;
    facing.airborne = airborne;
    facing.target = null;
    if (!airborne && !firing) return facing;

    let best = Infinity;
    for (const bird of birds) {
      if (!bird.alive) continue;
      const dx = bird.x - player.x, dz = bird.z - player.z;
      const distance = Math.hypot(dx, dz);
      const alignment = distance ? (dx * player.dx + dz * player.dz) / distance : 1;
      if (airborne) {
        if (distance > 13 || (distance > 2 && alignment < .2)) continue;
      } else if (distance > 11 || alignment < .85 || bird.hitHeight > 11) continue;
      const priority = distance + (bird.target ? -4 : 0) + (1 - alignment) * 5;
      if (priority >= best || !isVisible(player, bird)) continue;
      best = priority;
      facing.target = bird;
    }
    if (facing.target) facing.airborne = true;
    return facing;
  };
}
