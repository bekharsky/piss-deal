import * as THREE from 'three';
import { CAMEO_KINDS, cameoGaitForDistance, STUMBLE_DURATION } from '../actors/cameos/cameo-roster.js';
import { prepareFadingMaterials, setModelAppearance } from '../models/model-appearance.js';
import { createTrafficModel } from '../runner/traffic-models.js';
import { animateCameo } from '../actors/cameos/cameo-models.js';
import { disposeObject } from '../world/dispose.js';

const FIRST_ARRIVAL_DELAY = 1.25;
const ARRIVAL_INTERVAL = 3.6;
const MAX_GUESTS = 6;
const GUEST_SPACING = 5;
const WALK_CLEARANCE = .66;
const NOTICE_RANGE = 18;
const APPROACH_TIME = 3.8;
const APPROACH_COOLDOWN = 5.5;

// The session owns this small pool of civilians across district changes and restarts.
export function createArenaCameos(scene, world, random = Math.random) {
  const group = new THREE.Group(); group.name = 'Arena civilians'; scene.add(group);
  const actors = [];
  const pool = CAMEO_KINDS.map((kind, index) => {
    const root = new THREE.Group(), model = createTrafficModel(kind, 'cameo');
    root.name = `Civilian: ${kind}`; root.add(model); root.visible = false; group.add(root);
    root.userData.prewarmShadow = true;
    const materials = prepareFadingMaterials(model);
    const speechTop = new THREE.Box3().setFromObject(model).max.y;
    return { kind, civilian: true, root, model, materials, speechTop, size: .55, radius: WALK_CLEARANCE, hitHeight: kind === 'bbstu' ? 1.6 : 1.45,
      speed: 2.65 + (index % 4) * .12, standoff: 2.12 + (index % 4) * .24, linger: 1.9 + (index % 5) * .18, alive: false };
  });
  let disposed = false, running = false, untilArrival = FIRST_ARRIVAL_DELAY;
  let firstArrival = true;

  function clear() {
    running = false;
    untilArrival = FIRST_ARRIVAL_DELAY;
    firstArrival = true;
    actors.length = 0;
    for (const actor of pool) {
      actor.alive = false;
      actor.nextSpeechAt = 0;
      actor.root.visible = false;
    }
  }

  function pose(actor, moving, running, lookAt) {
    const viewerYaw = lookAt
      ? Math.atan2(lookAt.x - actor.x, lookAt.z - actor.z) - actor.heading
      : 0;
    const stumbleTime = actor.phase === 'stumble' ? actor.phaseTime : 0;
    animateCameo(actor.model, actor.gait, moving, viewerYaw, moving && !running, 0, stumbleTime);
  }

  function welcomeGuest(viewPosition, player) {
    const available = pool.filter(actor => !actor.alive);
    if (!available.length) return;
    const routeAvailable = route => {
      if (!Array.isArray(route) || route.length < 2) return false;
      if (route.some(([x, z]) => !world.canStandAt(x, z, WALK_CLEARANCE))) return false;
      for (let i = 1; i < route.length; i++) {
        const [x, z] = route[i - 1], [nextX, nextZ] = route[i];
        if (!world.lineClear(x, z, nextX, nextZ, WALK_CLEARANCE)) return false;
      }
      const [[x, z], [nextX, nextZ]] = route, [endX, endZ] = route.at(-1);
      if (Math.hypot(player.x - x, player.z - z) < 6) return false;
      return actors.every(actor => {
        const [otherX, otherZ] = actor.route.at(-1);
        return Math.hypot(actor.x - x, actor.z - z) >= GUEST_SPACING
          && Math.hypot(otherX - endX, otherZ - endZ) >= GUEST_SPACING;
      });
    };
    const entrance = firstArrival ? world.openingCameoRoute : null;
    let route = entrance && routeAvailable(entrance) ? entrance : null;
    if (!route) {
      const routes = world.pedestrianRoutes.filter(routeAvailable);
      if (!routes.length) return;
      route = routes[Math.floor(random() * routes.length)];
    }
    firstArrival = false;
    const actor = available[Math.floor(random() * available.length)];
    const [[x, z], [nextX, nextZ]] = route;
    const heading = Math.atan2(nextX - x, nextZ - z);
    Object.assign(actor, { x, z, alive: true, fleeing: false, approaches: 0, panic: 0, flash: 0, decision: 0, gait: 0, nextJetHit: 0,
      age: 0, heading, route, waypoint: 1, phase: 'arrival', phaseTime: 0, nextApproachAt: 0, leaveAt: Infinity, escapeFrom: null,
      runUntilTrip: 3 + (1 - random()) * 26 });
    actor.root.position.set(actor.x, 0, actor.z); actor.root.rotation.y = actor.heading;
    setModelAppearance(actor.model, actor.materials, 0, 0);
    pose(actor, false, false, viewPosition);
    actors.push(actor);
  }

  function moveWithRoom(actor, player, dx, dz) {
    const separation = Math.hypot(actor.x - player.x, actor.z - player.z);
    const nextSeparation = Math.hypot(actor.x + dx - player.x, actor.z + dz - player.z);
    if (nextSeparation >= separation || nextSeparation > actor.size + player.radius + .22) {
      world.move(actor, dx, dz, actor.radius);
    }
  }

  function walkRoute(actor, player, dt) {
    const next = actor.route[actor.waypoint];
    const dx = next[0] - actor.x, dz = next[1] - actor.z, distance = Math.hypot(dx, dz);
    if (distance > .01) {
      const fraction = Math.min(1, 1.75 * dt / distance);
      moveWithRoom(actor, player, dx * fraction, dz * fraction);
    }
    return Math.hypot(next[0] - actor.x, next[1] - actor.z) < .05;
  }

  function changePhase(actor, phase) {
    if (phase === 'approach') actor.approaches++;
    actor.phase = phase;
    actor.phaseTime = 0;
    actor.decision = 0;
  }

  function retreat(actor, player, dt) {
    actor.decision -= dt;
    if (actor.decision <= 0) {
      const from = actor.panic > 0 ? actor.escapeFrom : player;
      actor.direction = world.flee(actor.x, actor.z, from.x, from.z, actor.heading);
      actor.decision = .24;
    }
    const step = actor.speed * dt;
    const dx = actor.direction.x * step, dz = actor.direction.z * step;
    if (actor.panic > 0) world.move(actor, dx, dz, actor.radius);
    else moveWithRoom(actor, player, dx, dz);
  }

  function beginDeparture(actor) {
    // Rejoin the authored route where there is a straight walk back to it.
    let nearest = Infinity;
    for (let i = 0; i < actor.route.length; i++) {
      const [x, z] = actor.route[i];
      const distance = Math.hypot(actor.x - x, actor.z - z);
      if (distance >= nearest || !world.lineClear(actor.x, actor.z, x, z, actor.radius)) continue;
      actor.waypoint = i;
      nearest = distance;
    }
    changePhase(actor, nearest < Infinity ? 'departure' : 'fade');
  }

  function seesPlayer(actor, player, distance) {
    return distance < NOTICE_RANGE && world.lineClear(actor.x, actor.z, player.x, player.z, actor.radius);
  }

  function approachIfFree(actor) {
    if (actor.age < actor.nextApproachAt
      || actors.some(guest => guest.phase === 'approach' || guest.phase === 'watch')) return false;
    actor.nextApproachAt = actor.age + APPROACH_TIME + APPROACH_COOLDOWN;
    actor.leaveAt = Math.min(actor.leaveAt, actor.age + 19 + 3 * actor.linger);
    changePhase(actor, 'approach');
    return true;
  }

  function act(actor, player, dt) {
    if (actor.panic > 0) { retreat(actor, player, dt); return; }
    actor.phaseTime += dt;
    if (actor.age >= actor.leaveAt && actor.phase !== 'departure' && actor.phase !== 'fade') beginDeparture(actor);
    const dx = player.x - actor.x, dz = player.z - actor.z, distance = Math.hypot(dx, dz);
    const gap = Math.max(actor.standoff, player.radius + actor.size + .6);
    switch (actor.phase) {
      case 'arrival':
        if (actor.age >= .35 && distance > gap + .25 && seesPlayer(actor, player, distance) && approachIfFree(actor)) break;
        if (walkRoute(actor, player, dt)) actor.waypoint++;
        if (actor.waypoint === actor.route.length) {
          actor.leaveAt = actor.age + 19 + 3 * actor.linger;
          changePhase(actor, 'lookout');
        } else if (actor.phaseTime > 28) beginDeparture(actor);
        break;
      case 'lookout':
        if (distance < player.radius + actor.size + .8) {
          if (!seesPlayer(actor, player, distance) || !approachIfFree(actor)) changePhase(actor, 'retreat');
          break;
        }
        actor.decision -= dt;
        if (actor.decision > 0) break;
        actor.decision = .2;
        if (actor.phaseTime >= .45 && seesPlayer(actor, player, distance)) {
          approachIfFree(actor);
        } else if (actor.phaseTime > 5) beginDeparture(actor);
        break;
      case 'approach': {
        if (actor.phaseTime >= APPROACH_TIME || distance > NOTICE_RANGE + 5) {
          changePhase(actor, 'retreat');
          break;
        }
        const sight = world.lineClear(actor.x, actor.z, player.x, player.z, actor.radius);
        if (distance <= gap + .05 && sight) changePhase(actor, 'watch');
        else {
          const direction = sight ? { x: dx, z: dz } : world.chase(actor.x, actor.z, player.x, player.z);
          const length = Math.hypot(direction.x, direction.z);
          const speed = player.skateTimer > 0 ? Math.min(actor.speed, 2.1) : actor.speed;
          const step = Math.min(speed * dt, sight ? distance - gap : length);
          if (length > .01) moveWithRoom(actor, player, direction.x / length * step, direction.z / length * step);
        }
        break;
      }
      case 'watch':
        if (distance > gap + .65 || distance < player.radius + actor.size + .55
          || actor.phaseTime >= actor.linger) changePhase(actor, 'retreat');
        break;
      case 'retreat':
        if (actor.phaseTime >= .95 || (distance > 10 && actor.phaseTime >= .7)) changePhase(actor, 'lookout');
        else retreat(actor, player, dt);
        break;
      case 'stumble':
        if (actor.phaseTime >= STUMBLE_DURATION) changePhase(actor, 'retreat');
        break;
      case 'departure':
        if (walkRoute(actor, player, dt)) actor.waypoint--;
        if (actor.waypoint < 0 || actor.phaseTime > 24) changePhase(actor, 'fade');
        break;
    }
  }

  function update(dt, player, viewPosition) {
    if (dt <= 0 || disposed || !running) return;
    world.routeTo(player.x, player.z);
    for (let i = actors.length - 1; i >= 0; i--) {
      const actor = actors[i];
      actor.age += dt;
      actor.root.visible = true;
      actor.panic = Math.max(0, actor.panic - dt); actor.flash = Math.max(0, actor.flash - dt);
      const oldX = actor.x, oldZ = actor.z;
      const phase = actor.phase;
      act(actor, player, dt);
      const fadeOut = actor.phase === 'fade' ? THREE.MathUtils.smoothstep(actor.phaseTime, 0, .8) : 0;
      if (fadeOut >= 1) {
        actor.alive = false; actor.root.visible = false;
        actors.splice(i, 1);
        continue;
      }
      actor.fleeing = actor.panic > 0;
      const scurrying = actor.fleeing || phase === 'approach' || phase === 'retreat';
      const watching = actor.phase === 'watch' || actor.phase === 'lookout';
      const lookAt = watching || actor.phase === 'retreat' ? player : viewPosition;
      const moved = Math.hypot(actor.x - oldX, actor.z - oldZ);
      if (moved > 1e-6) {
        const heading = Math.atan2(actor.x - oldX, actor.z - oldZ);
        actor.heading += Math.atan2(Math.sin(heading - actor.heading), Math.cos(heading - actor.heading)) * (1 - Math.exp(-12 * dt));
        actor.gait += cameoGaitForDistance(moved, scurrying);
        if (scurrying && !actor.fleeing && phase === actor.phase) {
          actor.runUntilTrip -= moved;
          if (actor.runUntilTrip <= 0) {
            actor.runUntilTrip = 8 + random() * 22;
            const endX = actor.x + Math.sin(actor.heading) * 3.4;
            const endZ = actor.z + Math.cos(actor.heading) * 3.4;
            if (world.lineClear(actor.x, actor.z, endX, endZ, actor.radius)
              && Math.hypot(endX - player.x, endZ - player.z) > player.radius + actor.size
              && !actors.some(guest => guest.phase === 'stumble')) {
              changePhase(actor, 'stumble');
              actor.leaveAt = Math.max(actor.leaveAt, actor.age + 10);
            }
          }
        }
      } else if (!actor.fleeing && watching) {
        const turn = Math.atan2(lookAt.x - actor.x, lookAt.z - actor.z) - actor.heading;
        actor.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-6 * dt));
      }
      actor.root.position.set(actor.x, 0, actor.z); actor.root.rotation.y = actor.heading;
      pose(actor, moved > 1e-6, scurrying, actor.fleeing ? null : lookAt);
      setModelAppearance(actor.model, actor.materials, THREE.MathUtils.smoothstep(actor.age, 0, 1.2) * (1 - fadeOut), actor.flash > 0 ? .45 : 0);
    }
    untilArrival -= dt;
    if (untilArrival <= 0) {
      if (actors.length < MAX_GUESTS) welcomeGuest(viewPosition, player);
      untilArrival = actors.length >= MAX_GUESTS ? .7 : ARRIVAL_INTERVAL;
    }
  }

  return {
    actors, clear, update,
    reset() { clear(); running = !disposed && world.mode !== 'runner'; },
    splash(actor, direction) {
      if (!actor.alive || !actors.includes(actor)) return false;
      if (actor.phase === 'stumble') { actor.flash = .18; return true; }
      const heading = direction && Math.hypot(direction.x, direction.z) > .01
        ? Math.atan2(direction.x, direction.z) : actor.heading;
      actor.escapeFrom = { x: actor.x - 4 * Math.sin(heading), z: actor.z - 4 * Math.cos(heading) };
      actor.leaveAt = Math.min(actor.leaveAt, actor.age + 12);
      changePhase(actor, 'lookout');
      actor.panic = 1.5; actor.flash = .18;
      return true;
    },
    dispose() { if (disposed) return; clear(); disposeObject(group); disposed = true; },
  };
}
