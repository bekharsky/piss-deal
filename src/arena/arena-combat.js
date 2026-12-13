// Arena owns enemy pursuit, separation and bite timing. Rendering and round
// lifecycle stay with the coordinator; fatal damage stops the current step.
const PACK_RADIUS = 9;
const PACK_SLOTS = 4;
const GOOSE_SIGHT_MULTIPLIER = 1.75;
const BERSERK_SIGHT_MULTIPLIER = 1.5;
const MOVEMENT_SPACING = 1.17;
const SPACING_TURNS = [0, .65, -.65, 1.25, -1.25].map(angle => ({ cos: Math.cos(angle), sin: Math.sin(angle) }));

export function gooseDetectionRange(sprayRange, berserk = false) {
  return sprayRange * GOOSE_SIGHT_MULTIPLIER * (berserk ? BERSERK_SIGHT_MULTIPLIER : 1);
}

export function damagePlayerByTram(player) {
  if (player.invulnerable > 0 || player.hp <= 0) return 0;
  const damage = Math.min(player.hp, player.maxHp / 4);
  player.hp -= damage;
  player.invulnerable = 1.15;
  return damage;
}

function updateAwareness(world, player, enemies, dt, time, sprayRange, guardLimit) {
  const leaders = [];
  const guards = [];
  let guardsAlerted = false;
  for (const enemy of enemies) {
    if (!enemy.alive || enemy.arrival || !enemy.home || enemy.noticeAfter > time) continue;
    const distance = Math.hypot(player.x - enemy.x, player.z - enemy.z);
    const fromHome = Math.hypot(player.x - enemy.home.x, player.z - enemy.home.z);
    const withinTerritory = fromHome <= enemy.leash;
    const noticeRange = sprayRange == null ? enemy.noticeRange : gooseDetectionRange(sprayRange, enemy.berserk);
    const visible = withinTerritory && distance <= noticeRange
      && world.lineClear(enemy.x, enemy.z, player.x, player.z, .15);
    enemy.interest = visible && !enemy.guardPost ? enemy.interestGrace
      : withinTerritory ? Math.max(0, enemy.interest - dt) : 0;
    if (enemy.guardPost && withinTerritory) {
      guards.push({ enemy, distance });
      guardsAlerted ||= visible;
    }
    if (enemy.berserk && enemy.interest > 0) leaders.push(enemy);
    if (!withinTerritory) enemy.packLeader = null;
  }
  if (guardsAlerted) {
    // Keep guards already in pursuit and send the closest reserves, up to the arena's limit.
    guards.sort((a, b) => Number(b.enemy.interest > 0) - Number(a.enemy.interest > 0) || a.distance - b.distance);
    for (const { enemy } of guards.slice(0, guardLimit)) {
      enemy.interest = enemy.interestGrace;
    }
  }
  for (const enemy of enemies) {
    if (enemy.packLeader && !leaders.includes(enemy.packLeader)) enemy.packLeader = null;
  }
  for (const leader of leaders) {
    const taken = new Set(enemies.filter(enemy => enemy.alive && enemy.packLeader === leader).map(enemy => enemy.packSlot));
    const nearby = enemies.filter(enemy => enemy.alive && enemy.home && !enemy.berserk && !enemy.guardPost
      && !enemy.arrival && !enemy.packLeader && !(enemy.noticeAfter > time)
      && Math.hypot(player.x - enemy.home.x, player.z - enemy.home.z) <= enemy.leash
      && Math.hypot(leader.x - enemy.x, leader.z - enemy.z) <= PACK_RADIUS
      && world.lineClear(enemy.x, enemy.z, leader.x, leader.z, .2));
    nearby.sort((a, b) => Math.hypot(a.x - leader.x, a.z - leader.z) - Math.hypot(b.x - leader.x, b.z - leader.z));
    for (let slot = 0; slot < PACK_SLOTS && nearby.length; slot++) {
      if (taken.has(slot)) continue;
      const follower = nearby.shift();
      follower.packLeader = leader;
      follower.packSlot = slot;
    }
  }
}

function moveWithSpacing(world, enemy, enemies, spacingCandidates, dx, dz, step) {
  if (!enemy.home) {
    world.move(enemy, dx, dz, enemy.size);
    return;
  }
  const safe = (x, z, candidates) => candidates.every(other => {
    if (other === enemy || !other.alive || other.arrival) return true;
    const minimum = (enemy.size + other.size) * MOVEMENT_SPACING;
    const next = (x - other.x) ** 2 + (z - other.z) ** 2;
    return next >= minimum ** 2 || next > (enemy.x - other.x) ** 2 + (enemy.z - other.z) ** 2 + 1e-8;
  });
  const next = { x: enemy.x, z: enemy.z };
  for (const { cos, sin } of SPACING_TURNS) {
    next.x = enemy.x; next.z = enemy.z;
    const mx = dx * cos - dz * sin;
    const mz = dx * sin + dz * cos;
    if (!safe(next.x + mx, next.z + mz, spacingCandidates)) continue;
    world.move(next, mx, mz, enemy.size);
    // At a map edge navigation may clamp farther than the requested step.
    const clamped = Math.abs(next.x - enemy.x) > step + 1e-8 || Math.abs(next.z - enemy.z) > step + 1e-8;
    const candidates = clamped ? enemies : spacingCandidates;
    if ((next.x !== enemy.x || next.z !== enemy.z) && safe(next.x, next.z, candidates)) {
      enemy.x = next.x; enemy.z = next.z;
      return;
    }
  }
}

const FOLD_DURATION = .46;

function ease(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

// A short, steerable takeoff becomes a committed pass. A sidestep leaves
// the bird travelling along its old heading until it flares and touches down.
function steerSwoop(enemy, direction, distance, dt) {
  const flight = enemy.swoop;
  flight.age += dt;
  if (distance < 2.75) flight.committed = true;
  const target = Math.atan2(direction.x, direction.z);
  const delta = Math.atan2(Math.sin(target - flight.yaw), Math.cos(target - flight.yaw));
  const turn = flight.committed || flight.descending ? 0 : Math.max(-3 * dt, Math.min(3 * dt, delta));
  flight.yaw += turn;
  direction.x = Math.sin(flight.yaw);
  direction.z = Math.cos(flight.yaw);
  enemy.bank += (-turn / dt * .16 - enemy.bank) * (1 - Math.exp(-9 * dt));
  return ease(flight.age / .36);
}

function poseSwoop(enemy, dt, landing) {
  const flight = enemy.swoop;
  if (landing || flight.age > 1.85 || flight.committed) flight.descending = true;
  if (flight.descending) flight.flare = Math.min(1, flight.flare + dt / .55);
  const lift = ease(flight.age / .38) * (1 - ease(flight.flare));
  enemy.wingOpen = ease(flight.age / .23) * (1 - ease((flight.flare - .45) / .55));
  enemy.flightExtension = lift;
  enemy.wingFlapAmount = enemy.wingOpen * (1 - .78 * ease((flight.age - .54) / .47));
  enemy.landingLift = .34 * flight.flare * enemy.wingOpen;
  enemy.airborne = lift > 0;
  enemy.root.position.set(enemy.x, .87 * lift, enemy.z);
  enemy.hitHeight = flight.groundHeight + .87 * lift;
  if (flight.flare === 1) {
    enemy.swoop = null;
    enemy.bank = 0;
  }
}

export function createArenaCombat({ world, player, enemies, animateEnemy, onBite, getSprayRange, getGuardLimit, onAttack, onChase }) {
  const spacingCandidates = [];
  let nextSwoop = 0;
  return {
    update(dt, time, playerDeltaX = 0, playerDeltaZ = 0) {
      const travel = Math.hypot(playerDeltaX, playerDeltaZ);
      const running = travel > 0 ? Math.min(1, Math.max(0, (travel / (dt * player.speed) - .68) / .24)) : 0;
      world.routeTo(player.x, player.z);
      updateAwareness(world, player, enemies, dt, time, getSprayRange?.(), getGuardLimit?.() ?? Infinity);
      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        if (enemy.arrival) {
          const arrival = enemy.arrival;
          arrival.elapsed += dt;
          if (arrival.elapsed < 0) continue;
          enemy.root.visible = true;
          enemy.age = Math.min(.23, (enemy.age ?? 0) + dt);
          const progress = Math.max(0, Math.min(1, arrival.elapsed / arrival.duration));
          const eased = ease(progress);
          enemy.x = arrival.startX + (arrival.targetX - arrival.startX) * eased;
          enemy.z = arrival.startZ + (arrival.targetZ - arrival.startZ) * eased;
          enemy.root.position.set(enemy.x, arrival.height * (1 - eased) + Math.sin(progress * Math.PI) * .18, enemy.z);
          enemy.root.scale.setScalar(.76 + eased * .24);
          enemy.airborne = progress < 1;
          const flare = ease((progress - .63) / .37);
          const folded = ease((arrival.elapsed - arrival.duration) / FOLD_DURATION);
          enemy.wingOpen = ease(progress / .18) * (1 - folded);
          enemy.flightExtension = 1 - flare;
          enemy.wingFlapAmount = enemy.wingOpen * (1 - flare);
          enemy.landingLift = .38 * flare * enemy.wingOpen;
          animateEnemy(enemy, dt, false, 0);
          if (folded === 1) {
            enemy.x = arrival.targetX; enemy.z = arrival.targetZ;
            enemy.root.position.set(enemy.x, 0, enemy.z);
            enemy.root.scale.setScalar(1);
            enemy.arrival = null; enemy.airborne = false; enemy.age = .24;
          }
          continue;
        }
        enemy.age = Math.min(1, (enemy.age ?? .24) + dt);
        enemy.attack -= dt;
        enemy.hit = Math.max(0, enemy.hit - dt);
        const vx = player.x - enemy.x, vz = player.z - enemy.z;
        const distance = Math.hypot(vx, vz);
        const aggression = enemy.aggression ?? 1;
        const leader = enemy.home ? enemy.packLeader : null;
        const packFollowing = !!leader;
        const activeBerserk = enemy.berserk && enemy.interest > 0;
        if (enemy.intercept?.until <= time) enemy.intercept = null;
        const returning = enemy.home && !packFollowing && enemy.interest <= 0;
        let packTarget = null;
        if (leader) {
          const angle = leader.root.rotation.y ?? Math.atan2(player.x - leader.x, player.z - leader.z);
          const row = 1 + Math.floor(enemy.packSlot / 2);
          const side = enemy.packSlot % 2 === 0 ? -1 : 1;
          const target = {
            x: leader.x - Math.sin(angle) * row * 2.5 + Math.cos(angle) * side * row * 1.55,
            z: leader.z - Math.cos(angle) * row * 2.5 - Math.sin(angle) * side * row * 1.55,
          };
          if (world.lineClear(enemy.x, enemy.z, target.x, target.z, enemy.size)) packTarget = target;
        }
        const away = running && distance > 0 ? (playerDeltaX * vx + playerDeltaZ * vz) / (travel * distance) : 0;
        // Retain some sprint through sideways movement at a corner. A stop or
        // slow walk immediately brings back the ordinary bite and walk pace.
        const previous = enemy.pursuit ?? 0;
        const target = away > .2 ? running : away < -.55 ? 0 : Math.min(previous, running) * .8;
        const pursuit = running ? target + (previous - target) * Math.exp(-(target > previous ? 11 : 7) * dt) : 0;
        enemy.pursuit = pursuit;
        const chaseSpeed = enemy.speed * (activeBerserk ? 1.4 : packFollowing ? 1.26 : 1) * aggression;
        const biteReach = enemy.size + player.radius + .14;
        const attacking = !returning && !packTarget && distance <= biteReach && world.lineClear(enemy.x, enemy.z, player.x, player.z, .1);
        const landingBite = attacking && enemy.attack <= 0 && player.invulnerable <= 0;
        if (attacking && (!enemy.attacking || landingBite)) onAttack?.(enemy);
        enemy.attacking = attacking;
        let heading = Math.atan2(vx, vz);
        if (time >= nextSwoop && !enemy.swoop && enemy.interest > 0 && !packFollowing && !enemy.hit
          && running > .5 && distance > 3.5 && distance < 9
          && world.lineClear(enemy.x, enemy.z, player.x, player.z, enemy.size)) {
          const side = Math.sin(enemy.gait) < 0 ? -1 : 1;
          enemy.swoop = { age: 0, flare: 0, yaw: heading + side * .65, groundHeight: enemy.hitHeight };
          enemy.bank = 0;
          nextSwoop = time + 3.4;
        }
        let speed = 0;
        if (!attacking) {
          const destination = returning ? enemy.intercept ?? enemy.home : packTarget ?? player;
          const destinationGap = Math.hypot(destination.x - enemy.x, destination.z - enemy.z);
          const direction = (returning || packTarget) && destinationGap < .2
            ? { x: 0, z: 0 }
            : world.chase(enemy.x, enemy.z, destination.x, destination.z, returning);
          let step = chaseSpeed * dt;
          if (returning) step = Math.min(step * 1.35, destinationGap);
          else if (packTarget) step = Math.min(step, Math.max(0, destinationGap - .16));
          else if (pursuit > .1) {
            const pace = chaseSpeed + (player.speed * (activeBerserk ? .96 : packFollowing ? .9 : .83) - chaseSpeed) * pursuit;
            step = Math.min(pace * dt, Math.max(0, distance - biteReach * .85));
          }
          spacingCandidates.length = 0;
          const checksSpacing = enemy.home && step > 0;
          const spacingFactor = enemy.home ? 1.55 : .88;
          for (const other of enemies) {
            if (other === enemy || !other.alive || other.arrival) continue;
            const sx = enemy.x - other.x, sz = enemy.z - other.z;
            const size = enemy.size + other.size;
            const spacing = size * spacingFactor;
            if (checksSpacing) {
              // Include any goose that could overlap after one rotated step.
              const reach = size * MOVEMENT_SPACING + step + 1e-8;
              if (Math.abs(sx) <= reach && Math.abs(sz) <= reach) spacingCandidates.push(other);
            }
            // Most pairs are far apart. Check a cheap square first, then take
            // the square root only for actors that could actually overlap.
            if (Math.abs(sx) >= spacing || Math.abs(sz) >= spacing) continue;
            const separation = Math.hypot(sx, sz);
            if (separation > .001 && separation < spacing) {
              direction.x += sx / separation * (spacing - separation) * 1.8;
              direction.z += sz / separation * (spacing - separation) * 1.8;
            }
          }
          if (enemy.swoop && dt > 0 && !returning && !packTarget && !enemy.hit) {
            const thrust = steerSwoop(enemy, direction, distance, dt);
            const glide = thrust * (1 - ease(enemy.swoop.flare));
            step += (player.speed * 1.32 * dt - step) * glide;
          }
          const length = Math.hypot(direction.x, direction.z);
          if (length > .01) {
            const oldX = enemy.x, oldZ = enemy.z;
            if (step > 0) {
              moveWithSpacing(world, enemy, enemies, spacingCandidates, direction.x / length * step, direction.z / length * step, step);
            }
            speed = Math.hypot(enemy.x - oldX, enemy.z - oldZ) / dt;
            heading = Math.atan2(direction.x, direction.z);
          } else if (returning) {
            heading = enemy.root.rotation.y ?? heading;
          }
          enemy.root.position.set(enemy.x, 0, enemy.z);
        } else if (landingBite) {
          const damage = Math.min(1, player.hp);
          player.hp -= damage;
          player.invulnerable = 1.3;
          enemy.attack = 1.2 / aggression;
          if (enemy.recoveryAfterBite) {
            enemy.noticeAfter = time + enemy.recoveryAfterBite;
            enemy.interest = 0;
            enemy.packLeader = enemy.intercept = null;
          }
          if (onBite(enemy, damage) === false) return false;
        }
        if (enemy.swoop) poseSwoop(enemy, dt, returning || packFollowing || attacking || enemy.hit > 0 || speed < .05);
        if (!returning && speed > .05) {
          enemy.chaseCallIn = (enemy.chaseCallIn ?? 0) - dt;
          if (enemy.chaseCallIn <= 0) {
            onChase?.(distance);
            enemy.chaseCallIn = 2.7;
          }
        } else {
          enemy.chaseCallIn = 0;
        }
        const yaw = enemy.root.rotation.y ?? heading;
        const angle = Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw));
        const turn = ((activeBerserk ? 21 : 10) + 15 * pursuit) * aggression * dt;
        enemy.root.rotation.y = Math.abs(angle) <= turn ? heading : yaw + Math.sign(angle) * turn;
        animateEnemy(enemy, dt, attacking, speed);
      }
      return true;
    },
  };
}
