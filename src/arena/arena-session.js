import * as THREE from 'three';
import { animateHero, animateSkating, HERO_HEIGHT, HERO_BASE_HEIGHT } from '../actors/hero.js';
import { createArenaGoose, animateArenaGoose, disposeArenaGoose } from './arena-goose.js';
import { ARENA_BOOST_RULES, SKATE_SPEED_MULTIPLIER, arenaBalance } from './arena-balance.js';
import { createArenaCombat, gooseDetectionRange } from './arena-combat.js';
import {
  OPENING_GOOSE_RADIUS, placeArenaBonuses, placeArenaPatrols, placeOpeningGeese,
  routeAhead, sendRouteInterceptors, spreadArenaPoints,
} from './arena-layout.js';
import { randomSleighCachePoint, spacedGuardPosts } from './sleigh-search.js';

const HERO_SCALE = HERO_HEIGHT / HERO_BASE_HEIGHT;
const boostRules = Object.values(ARENA_BOOST_RULES);
const LATE_ARENA_BONUSES = ['battery', 'medkit', 'skates', 'battery', 'medkit', 'medkit'];

// A district owns the encounter state. The shell supplies input and reacts to
// shared events such as damage, pickups, and completion.
export function createArenaSession({
  world, scene, player, cameraRig, sleighCache, arenaCameos, arenaBoosts, medkits, seagulls,
  getTime, getSprayRange, isPlaying, isFiring, movePlayer, onSpray, onMedkit, onBoost,
  onChase, onAttack, onBite, onGooseHit, onGooseDefeated, onDefeat, onFinish,
}) {
  const { camera } = cameraRig;
  const enemies = [], worldActors = [], arenaBonusSites = [];
  let strength = 1, encounter = null, scripted = false, passageAmbushCount = 0;
  let searchTime = 0, geeseDefeated = 0;
  let nextGooseArrival = 0, nextGooseIntercept = 0;
  let nextSleighRouteCheck = 0, sleighRouteOrigin = null, sleighWaypoint = null;
  let nextArenaBonus = 0, arenaBonusNumber = 0;
  const combat = createArenaCombat({
    world, player, enemies, animateEnemy: animateArenaGoose, getSprayRange, onChase, onAttack,
    getGuardLimit: () => encounter.guardPursuers,
    onBite(enemy, damage) {
      player.invulnerable = encounter.biteGrace;
      onBite(enemy, damage);
      if (player.hp > 0) return true;
      onDefeat();
      return false;
    },
  });

  function start({ district, index, arenaStrength, stage }) {
    if (encounter) clear();
    strength = arenaStrength;
    encounter = arenaBalance(strength);
    scripted = !!stage;
    searchTime = geeseDefeated = 0;
    nextSleighRouteCheck = 0;
    sleighRouteOrigin = sleighWaypoint = null;
    arenaCameos.reset();
    if (stage) {
      stage(spawnGoose);
      return;
    }
    nextGooseIntercept = encounter.interceptInterval;
    nextGooseArrival = encounter.firstArrival + Math.random() * encounter.arrivalJitter;
    const ambushes = world.passageAmbushes ?? district.passageAmbushes ?? [];
    passageAmbushCount = district.passageAmbushes?.length ?? 0;
    const reserved = ambushes.flatMap(({ goose, bonus }) => [goose, bonus]);
    const guardFits = point => Math.hypot(point.x - player.x, point.z - player.z) > OPENING_GOOSE_RADIUS + 1
      && reserved.every(site => Math.hypot(site.x - point.x, site.z - point.z) >= 3);
    const cache = randomSleighCachePoint(world, player, 1.15, camera, encounter.guards, guardFits);
    if (!cache) throw new Error(`Missing reachable sleigh part in ${district.id}`);
    sleighCache.place(cache, index);
    updateSleighRoute();
    const posts = spacedGuardPosts(world, cache, encounter.guards, guardFits);
    for (const post of posts) spawnGoose(post, { guard: true });
    const range = getSprayRange();
    const noticeRange = gooseDetectionRange(range);
    const opening = placeOpeningGeese(world, player, camera, encounter.openingGeese);
    for (const point of opening) spawnGoose(point, { grace: encounter.openingGrace });
    const patrols = placeArenaPatrols(world, encounter.patrols - opening.length, player, cache, [...posts, ...opening, ...reserved], noticeRange);
    const leaders = strength;
    const leaderSites = patrols.filter(point => Math.hypot(point.x - player.x, point.z - player.z) > gooseDetectionRange(range, true) + .9);
    const leaderOffset = Math.floor(Math.random() * leaderSites.length);
    const aggressiveSites = new Set([...leaderSites.slice(leaderOffset), ...leaderSites.slice(0, leaderOffset)].slice(0, leaders));
    for (const patrol of patrols) spawnGoose(patrol, { berserk: aggressiveSites.has(patrol) });
    resetArenaBonuses(cache, [...reserved, ...opening, ...posts]);
    for (const { goose, bonus } of ambushes) {
      spawnGoose(goose);
      addArenaBonus(bonus.kind, bonus);
    }
  }

  function spawnGoose(point, { guard = false, berserk = false, arrival = null, grace = 0, random = Math.random } = {}) {
    const { x, z } = point;
    const enemy = createArenaGoose(strength, random);
    enemy.onTramHit = defeatGoose;
    enemy.home = point;
    enemy.guardPost = guard;
    const pressure = Math.max(0, strength - 1);
    enemy.interestGrace = (berserk ? 10 : guard ? 6.5 : 4.5) + pressure * .85;
    enemy.leash = (berserk ? 29 : guard ? 19 : 17) + pressure * 2;
    enemy.aggression = (guard ? 1.05 : .92) + pressure * .08;
    enemy.noticeAfter = getTime() + grace;
    enemy.recoveryAfterBite = encounter.biteGrace;
    enemy.berserk = berserk;
    enemy.interest = 0;
    enemy.age = 0;
    enemy.x = x;
    enemy.z = z;
    enemy.arrival = arrival;
    enemy.airborne = !!arrival;
    if (arrival) {
      enemy.root.visible = arrival.elapsed >= 0;
      enemy.root.position.set(arrival.startX, arrival.height, arrival.startZ);
      enemy.root.rotation.y = Math.atan2(x - arrival.startX, z - arrival.startZ);
      enemy.root.scale.setScalar(.76);
    } else {
      enemy.root.position.set(x, 0, z);
      enemy.root.rotation.y = random() * Math.PI * 2;
    }
    scene.add(enemy.root);
    enemies.push(enemy);
    return enemy;
  }

  function updateSleighRoute() {
    const cache = sleighCache.point;
    if (!cache || searchTime < nextSleighRouteCheck) return;
    nextSleighRouteCheck = searchTime + .8;
    world.routeTo(player.x, player.z);
    const sleighRoute = world.pathFrom(cache.x, cache.z);
    const direct = world.lineClear(player.x, player.z, cache.x, cache.z, player.radius);
    sleighWaypoint = direct ? cache : sleighRoute.slice(1, 7).reverse()
      .find(point => world.lineClear(player.x, player.z, point.x, point.z, player.radius)) ?? cache;
    if (sleighRouteOrigin && searchTime >= nextGooseIntercept) {
      const dx = player.x - sleighRouteOrigin.x, dz = player.z - sleighRouteOrigin.z;
      const towardX = sleighWaypoint.x - player.x, towardZ = sleighWaypoint.z - player.z;
      const distance = Math.hypot(dx, dz) * Math.hypot(towardX, towardZ);
      if (Math.hypot(dx, dz) >= .9 && dx * towardX + dz * towardZ > distance * .25
        && sendRouteInterceptors(world, player, enemies, sleighRoute, getTime(), encounter.interceptLimit)) {
        nextGooseIntercept = searchTime + encounter.interceptInterval;
      }
    }
    sleighRouteOrigin = { x: player.x, z: player.z };
  }

  const flightStart = new THREE.Vector3(), flightProjection = new THREE.Vector3();
  function concealedGooseApproach(x, z) {
    flightStart.set(x, 2.65, z);
    flightProjection.copy(flightStart).project(camera);
    return Math.abs(flightProjection.x) > 1.08 || Math.abs(flightProjection.y) > 1.08
      || Math.abs(flightProjection.z) >= 1
      || !world.lineClear3D(camera.position, flightStart, .2, { allowOutsideOrigin: true });
  }

  function reinforceGeese() {
    if (searchTime < nextGooseArrival) return;
    nextGooseArrival = searchTime + encounter.arrivalInterval + Math.random() * encounter.arrivalIntervalJitter;
    const alive = enemies.filter(enemy => enemy.alive);
    const ambushCount = passageAmbushCount;
    const limit = encounter.guards + encounter.patrols + ambushCount + encounter.arrivalSize;
    let remaining = Math.min(encounter.arrivalSize, limit - alive.length);
    if (remaining <= 0) return;
    world.routeTo(player.x, player.z);
    const sleighRoute = world.pathFrom(sleighCache.point.x, sleighCache.point.z);
    // Land on the route ahead of the hero; never drop reinforcements around
    // his current position.
    const ahead = routeAhead(sleighRoute, player, 9, 26);
    if (!ahead.length) { nextGooseArrival = searchTime + 9; return; }
    const landings = [];
    for (let attempt = 0; attempt < 90 && remaining > 0; attempt++) {
      const heading = Math.random() * Math.PI * 2;
      const anchor = ahead[Math.floor(Math.random() * ahead.length)];
      const point = world.pickupPoint(anchor, .75);
      const approach = point ? Math.hypot(point.x - player.x, point.z - player.z) : 0;
      if (!point || alive.some(enemy => Math.hypot(enemy.x - point.x, enemy.z - point.z) < 3.5)
        || approach < 7 || Math.hypot(point.x - sleighCache.point.x, point.z - sleighCache.point.z) < 7
        || landings.some(other => Math.hypot(other.x - point.x, other.z - point.z) < 5)) continue;
      for (let i = 0; i < 16; i++) {
        const direction = heading + i * Math.PI / 4;
        const reach = i < 8 ? 10 : 16;
        const startX = point.x + Math.cos(direction) * reach, startZ = point.z + Math.sin(direction) * reach;
        const distance = Math.hypot(startX - player.x, startZ - player.z);
        if (distance < approach + 2 || !world.lineClear(startX, startZ, point.x, point.z, .75)
          || !concealedGooseApproach(startX, startZ)) continue;
        spawnGoose(point, { berserk: strength >= 3 && landings.length === 0,
          arrival: { startX, startZ, targetX: point.x, targetZ: point.z,
            elapsed: -landings.length * .7, duration: 1.45, height: 2.65 },
        });
        landings.push(point);
        remaining--;
        break;
      }
    }
    if (!landings.length) nextGooseArrival = searchTime + 9;
  }

  function resetArenaBonuses(cache, reserved) {
    arenaBonusNumber = 0;
    nextArenaBonus = 25;
    arenaBonusSites.length = 0;
    arenaBonusSites.push(cache);
    world.routeTo(player.x, player.z);
    const bonuses = placeArenaBonuses(world, player, cache, reserved, strength);
    medkits.reset(player, []);
    arenaBoosts.clear();
    for (const { kind, point } of bonuses) addArenaBonus(kind, point);
  }

  function addArenaBonus(kind, point) {
    if (kind === 'medkit') medkits.add(point);
    else arenaBoosts.add(kind, point);
    arenaBonusSites.push(point);
  }

  function replenishArenaBonuses() {
    if (arenaBonusNumber >= LATE_ARENA_BONUSES.length || searchTime < nextArenaBonus) return;
    world.routeTo(player.x, player.z);
    const [point] = spreadArenaPoints(world, 1, [...arenaBonusSites, player], candidate => {
      const distance = Math.hypot(player.x - candidate.x, player.z - candidate.z);
      return distance >= 8 && distance <= 24
        && enemies.every(enemy => !enemy.alive || Math.hypot(enemy.x - candidate.x, enemy.z - candidate.z) >= 3);
    }, player.radius + .12);
    if (point) addArenaBonus(LATE_ARENA_BONUSES[arenaBonusNumber++], point);
    nextArenaBonus = searchTime + (point ? 23 : 6);
  }

  function defeatGoose(enemy) {
    if (!enemy.alive) return;
    enemy.alive = false;
    disposeArenaGoose(enemy);
    geeseDefeated++;
    onGooseDefeated(enemy);
  }

  function hitGoose(enemy, direction, impact) {
    onGooseHit(impact);
    enemy.hp -= impact.damage;
    enemy.hit = .18;
    world.move(enemy, direction.x * impact.knockback, direction.z * impact.knockback, enemy.size);
    enemy.root.position.set(enemy.x, enemy.root.position.y, enemy.z);
    if (enemy.hp <= 0) defeatGoose(enemy);
  }

  function collectBoost(kind) {
    const { timer, duration } = ARENA_BOOST_RULES[kind];
    player[timer] += duration;
    onBoost(kind);
  }

  function clear() {
    encounter = null;
    for (const { timer } of boostRules) player[timer] = 0;
    player.skateBlend = 0;
    arenaBoosts.clear();
    sleighCache.clear();
    arenaCameos.clear();
    for (const enemy of enemies) if (enemy.alive) disposeArenaGoose(enemy);
    enemies.length = 0;
    worldActors.length = 0;
    arenaBonusSites.length = 0;
  }

  function update(dt, reduceMotion) {
    if (!encounter) return;
    const gameTime = getTime();
    searchTime += dt;
    if (!scripted) replenishArenaBonuses();
    worldActors.length = 0;
    worldActors.push(player);
    for (const enemy of enemies) if (!enemy.arrival) worldActors.push(enemy);
    for (const actor of arenaCameos.actors) worldActors.push(actor);
    world.update(dt, worldActors);
    if (player.hp <= 0) { onDefeat(); return; }

    const firing = isFiring();
    const oldX = player.x, oldZ = player.z;
    const speedMultiplier = player.skateTimer > 0 ? SKATE_SPEED_MULTIPLIER : 1;
    const moving = movePlayer(dt, firing, speedMultiplier);

    player.root.position.set(player.x, 0, player.z);
    arenaCameos.update(dt, player, camera.position);
    if (!scripted) {
      if (sleighCache.update(gameTime, player, reduceMotion)) { onFinish(); return; }
      updateSleighRoute();
      reinforceGeese();
    }
    if (moving) player.runAngle = Math.atan2(player.x - oldX, player.z - oldZ) - player.heading;
    player.runBlend = THREE.MathUtils.damp(player.runBlend, moving ? 1 : 0, 18, dt);
    player.body.position.y = (Math.abs(Math.sin(player.runTime)) * 0.035 * player.runBlend + Math.sin(gameTime * 1.5) * 0.008 * (1 - player.runBlend)) * HERO_SCALE;
    const stride = player.runBlend * THREE.MathUtils.clamp(player.moveSpeed / player.speed, -1, speedMultiplier);
    player.body.rotation.z = Math.cos(player.runTime) * 0.025 * player.runBlend - Math.sin(player.runAngle) * .06 * stride;
    player.body.rotation.x = 0.07 * Math.cos(player.runAngle) * stride;
    animateHero(player.rig, player.runTime, player.runBlend, player.runAngle);
    player.skateBlend = THREE.MathUtils.damp(player.skateBlend, Number(player.skateTimer > 0), 20, dt);
    if (player.skateBlend > .005) {
      animateSkating(player.rig, player.body, player.runTime * .32, Math.min(1, stride), player.runAngle, player.skateBlend);
    }
    medkits.update(dt, player, onMedkit);
    arenaBoosts.update(dt, player, collectBoost);

    // Each parcel starts at the hands, then follows its own ballistic trajectory.
    seagulls.update(dt, player);
    if (!isPlaying()) return;
    onSpray(dt, firing, enemies, player.powerTimer > 0);
    player.tapTimer = Math.max(0, player.tapTimer - dt);
    for (const { timer } of boostRules) player[timer] = Math.max(0, player[timer] - dt);

    if (!combat.update(dt, gameTime, player.x - oldX, player.z - oldZ)) return;

    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.model.material.opacity = player.invulnerable > 0 && Math.floor(gameTime * 18) % 2 === 0 ? 0.45 : 1;
    player.model.material.transparent = player.invulnerable > 0;

    for (let i = enemies.length - 1; i >= 0; i--) {
      if (!enemies[i].alive) enemies.splice(i, 1);
    }
    cameraRig.frameArena(player.x, player.z, dt, { dx: player.x - oldX, dz: player.z - oldZ });
  }

  return {
    start, update, clear, hitGoose,
    placePart: sleighCache.place,
    poseDroppedPart: sleighCache.poseDroppedPart,
    splashCameo: arenaCameos.splash,
    boostFraction(kind) {
      const { timer, duration } = ARENA_BOOST_RULES[kind];
      return player[timer] / duration;
    },
    get enemies() { return enemies; },
    get cameos() { return arenaCameos.actors; },
    get elapsed() { return searchTime; },
    get defeated() { return geeseDefeated; },
    get radarPoint() { return sleighCache.point ? sleighWaypoint ?? sleighCache.point : null; },
  };
}
