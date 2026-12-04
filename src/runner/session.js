import * as THREE from 'three';
import { animateHero } from '../actors/hero.js';
import { createRunnerRun, roadworkBlocksMedkit, trafficProfile } from './course.js';
import { createLaneSteering, runnerAimTarget, runnerThrottle } from './runner-input.js';

const MEDKIT_SECTIONS = [[.13, .31], [.42, .58], [.68, .87]];

function runnerMedkit(run, definition, from, to, placed = [], random = Math.random) {
  if (from >= to) return null;
  for (let attempt = 0; attempt < 24; attempt++) {
    const progress = from + random() * (to - from);
    if (placed.some(kit => Math.abs(progress + kit.z) < 38)) continue;
    if (definition.crossingPoints?.some(crossing => Math.abs(progress - crossing) < 27)) continue;
    const x = run.lanes[Math.floor(random() * run.lanes.length)];
    const kit = { x, z: -progress };
    if (run.state.traffic.some(agent => agent.alive && agent.speed === 0 &&
      roadworkBlocksMedkit(kit, agent.x, agent.progress, trafficProfile(agent.kind).depth))) continue;
    return kit;
  }
  return null;
}

export function placeRunnerMedkits(run, definition, random = Math.random) {
  return MEDKIT_SECTIONS
    .map(([from, to]) => runnerMedkit(run, definition, run.length * from, run.length * to, [], random))
    .filter(Boolean);
}

// Owns the runner's simulation and presentation. The game shell supplies only
// cross-mode effects (health, spray, and campaign transitions).
export function createRunnerSession({
  world, player, cameraRig, seagulls, medkits, touchControls, keys, mouseAim,
  heroHeight, heroScale, isPlaying, onDamage, onImpact, onCrash, onSpray, onCollect,
  onProgress, onFinish,
}) {
  let run = createRunnerRun(), lastPresented = 0, lastHitStop = 0;
  let course = null, placePickups = true, lateMedkit = false, placedMedkits = [], aimYaw = 0;
  const steering = createLaneSteering(direction => run.dodge(direction));

  function start(definition, { random = definition.random, pickups = true } = {}) {
    placedMedkits = [];
    run = createRunnerRun({ ...definition, random, medkitSites: placedMedkits });
    course = definition;
    placePickups = pickups;
    lateMedkit = false;
    aimYaw = 0;
    if (placePickups) placedMedkits.push(...placeRunnerMedkits(run, course));
    medkits.reset(player, placedMedkits);
    player.invulnerable = 0;
    steering.reset();
    lastPresented = -1;
    present();
  }

  function present(viewPosition = cameraRig.camera?.position) {
    if (lastPresented === run.state.elapsed && lastHitStop === run.state.hitStop) return;
    lastPresented = run.state.elapsed;
    lastHitStop = run.state.hitStop;
    world.updateRunner(run.state, viewPosition);
    if (course?.rearTramChance) seagulls.updateTramWarning(run.state.elapsed, run.state.traffic.find(agent => agent.rear), run.state.x);
    // Update the reward and HUD after simulation and spray, once per frame.
    onProgress(run.state.distance / run.length, run.state.traffic);
  }

  function update(dt, scriptedThrottle) {
    steering.update(touchControls.input.x, dt);
    run.setThrottle(scriptedThrottle ?? runnerThrottle(keys, touchControls.input.z));
    const result = run.update(dt), state = run.state;
    player.x = state.x; player.z = 0;
    const targetAim = runnerAimTarget({
      mouseAiming: !!mouseAim?.aiming,
      mouseX: mouseAim?.position.x ?? .5,
      stickX: touchControls.input.aimX ?? 0,
      firing: touchControls.input.firing,
    });
    aimYaw = THREE.MathUtils.damp(aimYaw, targetAim, 14, dt);
    player.heading = Math.PI - aimYaw;
    player.targetHeading = player.heading;
    player.dx = Math.sin(player.heading); player.dz = Math.cos(player.heading);
    player.root.position.set(player.x, 0, 0); player.root.rotation.y = player.heading;
    const stopped = result.crash || state.hitStop > 0;
    player.moveSpeed = stopped ? 0 : state.speed;
    player.runTime += player.moveSpeed * dt * Math.PI * 2 / (heroHeight * .45);
    player.runBlend = stopped ? 0 : 1;
    player.body.position.y = Math.abs(Math.sin(player.runTime)) * .035 * heroScale * player.runBlend;
    player.body.rotation.x = THREE.MathUtils.damp(player.body.rotation.x, -.05 - run.pace * .15, 8, dt);
    player.body.rotation.z = THREE.MathUtils.damp(player.body.rotation.z, (run.lanes[state.lane] - state.x) * -.055, 12, dt);
    animateHero(player.rig, player.runTime, player.runBlend, aimYaw);
    player.root.updateMatrixWorld(true);
    player.invulnerable = state.invulnerable;
    const firing = keys.has('Space') || keys.has('Fire') || touchControls.input.firing || player.tapTimer > 0;
    for (const impact of result.impacts) onImpact(impact, impact === result.crash);
    if (result.crash) { onCrash(); return; }
    if (result.damage && !onDamage(result.damage)) return;
    seagulls.update(dt, player, { scroll: player.moveSpeed, attacks: !state.finished });
    if (!isPlaying()) return;
    onSpray(dt, firing, state.traffic);
    player.tapTimer = Math.max(0, player.tapTimer - dt);
    if (placePickups && !lateMedkit && state.elapsed >= 35) {
      lateMedkit = true;
      const kit = runnerMedkit(run, course, Math.max(run.length * .58, state.distance + 45), run.length * .91, placedMedkits);
      if (kit) {
        placedMedkits.push(kit);
        medkits.add(kit);
      }
    }
    medkits.update(dt, player, onCollect, state);
    player.invulnerable = state.invulnerable;
    player.model.material.opacity = state.invulnerable > 0 && Math.floor(state.elapsed * 18) % 2 === 0 ? .4 : 1;
    player.model.material.transparent = state.invulnerable > 0;
    cameraRig.frameRunner(run.pace, dt, false, course.raisedHero);
    if (state.finished) onFinish();
  }

  return {
    start, update, present,
    get state() { return run.state; },
    dodge(direction) { steering.reset(); run.dodge(direction); },
    sprayHit(id, impact) { return run.sprayHit(id, impact); },
    resetInput() { run.setThrottle(0); steering.reset(); },
  };
}
