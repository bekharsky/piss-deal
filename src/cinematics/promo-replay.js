import * as THREE from 'three';
import './promo.css';

import { PROMO_TAKES as TAKES, replayKeyAt, replayRandom } from './promo-takes.js';
import { PROMO_ARENA_RUNS } from './promo-arena-runs.js';
import { PROMO_COUNTERATTACKS } from './promo-counterattacks.js';

const TAKE_GROUPS = [
  ['Action takes', TAKES],
  ['Counterattacks', PROMO_COUNTERATTACKS],
  ['Arena sprints', PROMO_ARENA_RUNS],
];

const ANGLES = [
  ['directed', 'Tracking'],
  ['side', 'Low side'],
  ['wide', 'Wide'],
];

function takeCard(entry) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'promo-take';
  const image = document.createElement('img');
  image.src = `/debug/promo/${entry.id}.webp`;
  image.alt = '';
  image.width = 432;
  image.height = 416;
  const name = document.createElement('strong');
  name.textContent = entry.name;
  const details = document.createElement('span');
  details.textContent = `${entry.action} · ${entry.duration.toFixed(1)} s`;
  card.append(image, name, details);
  return card;
}

export function createPromoReplay(shell, query, { canStart, onStart, onIdle, teaser = false }) {
  const selectedTake = TAKE_GROUPS.flatMap(([, takes]) => takes).find(entry => entry.id === query.get('promo'));
  let angle = ANGLES.some(([id]) => id === query.get('camera')) ? query.get('camera') : 'directed';
  const clean = teaser || query.has('clean');
  const panel = document.createElement('section');
  panel.className = 'promo-player';
  panel.setAttribute('aria-label', 'Replay controls');
  const playback = document.createElement('div');
  playback.className = 'promo-playback';
  const position = document.createElement('output');
  position.setAttribute('aria-live', 'off');
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'promo-play';
  play.textContent = 'Play take';
  const replay = document.createElement('button');
  replay.type = 'button';
  replay.textContent = 'Restart';
  playback.append(play, replay, position);
  const cameraControls = document.createElement('div');
  cameraControls.className = 'promo-angles';
  cameraControls.setAttribute('role', 'group');
  cameraControls.setAttribute('aria-label', 'Camera');
  const cameraButtons = ANGLES.map(([id, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      angle = id;
      syncAngleButtons();
      if (take) updateLink();
    });
    cameraControls.append(button);
    return [id, button];
  });
  panel.append(playback, cameraControls);
  shell.classList.add('promo-mode');
  const cards = [];
  if (clean) {
    shell.classList.add('promo-clean');
    if (!teaser) shell.append(panel);
  } else {
    document.documentElement.classList.add('promo-page');
    document.querySelector('meta[name="viewport"]').content = 'width=device-width, initial-scale=1, viewport-fit=cover';
    const gallery = document.createElement('main');
    gallery.className = 'promo-gallery';
    const title = document.createElement('h1');
    title.textContent = 'Promo replays';
    const layout = document.createElement('div');
    layout.className = 'promo-layout';
    const preview = document.createElement('section');
    preview.className = 'promo-preview';
    preview.setAttribute('aria-label', 'Take preview');
    const library = document.createElement('div');
    for (const [label, entries] of TAKE_GROUPS) {
      const section = document.createElement('section');
      section.className = 'promo-take-group';
      section.setAttribute('aria-label', label);
      const heading = document.createElement('h2');
      heading.textContent = label;
      const grid = document.createElement('div');
      grid.className = 'promo-takes';
      for (const entry of entries) {
        const card = takeCard(entry);
        card.addEventListener('click', () => {
          start(entry);
          if (preview.getBoundingClientRect().top < 0) preview.scrollIntoView({ block: 'start' });
        });
        grid.append(card);
        cards.push([entry, card]);
      }
      section.append(heading, grid);
      library.append(section);
    }
    playback.append(shell.querySelector(':scope > .corner-sound'));
    shell.before(gallery);
    preview.append(shell, panel);
    // The preview and gallery share a single main landmark.
    shell.setAttribute('role', 'presentation');
    layout.append(preview, library);
    gallery.append(title, layout);
  }

  const camera = new THREE.PerspectiveCamera(58, 1, .1, 260);
  const rigPosition = new THREE.Vector3(), rigEnd = new THREE.Vector3(), look = new THREE.Vector3();
  const emitter = new THREE.Vector3();
  const movement = { x: 0, z: 0, aimHeading: null };
  let take = null, elapsed = 0, nextDodge = 0, ready = false, running = false, done = false;
  let firing = false, directHits = 0, geese = [], random, lastPosition;
  let aimedGoose = null, burstStart = 0, nextBurst = 0;
  let motionX = 0, motionZ = 0, arenaWorld = null, nextMark = 1;

  function presentState(state, message) {
    shell.dataset.promoState = state;
    position.textContent = message;
    play.disabled = !ready;
    replay.disabled = !ready;
    play.textContent = running ? 'Pause' : take && !done ? 'Resume' : done ? 'Replay' : 'Play take';
    for (const [entry, card] of cards) {
      card.disabled = !ready;
      card.setAttribute('aria-pressed', String(entry === (take ?? selectedTake ?? TAKES[0])));
    }
  }

  function syncAngleButtons() {
    for (const [id, button] of cameraButtons) button.setAttribute('aria-pressed', String(id === angle));
  }

  function updateLink() {
    const url = new URL(location.href);
    url.searchParams.set('promo', take.id);
    url.searchParams.set('camera', angle);
    history.replaceState(null, '', url);
  }

  function start(entry = take ?? selectedTake ?? TAKES[0]) {
    if (!ready || !canStart()) return;
    take = entry;
    random = replayRandom(take.seed);
    elapsed = nextDodge = directHits = 0;
    nextMark = 1;
    shell.dataset.promoDirectHits = '0';
    shell.dataset.promoElapsed = '0';
    movement.x = movement.z = 0;
    movement.aimHeading = null;
    geese = [];
    aimedGoose = null;
    nextBurst = .23;
    done = firing = false;
    running = true;
    lastPosition = `0.0 / ${take.duration.toFixed(1)} s`;
    if (!teaser) updateLink();
    if (clean) panel.hidden = true;
    presentState('playing', lastPosition);
    try { onStart(take); }
    catch (error) {
      console.error('Could not stage promo take:', error);
      finish('Could not stage this take');
      panel.hidden = false;
    }
  }

  function toggle() {
    if (!ready) return;
    if (!take || done) { start(); return; }
    running = !running;
    if (!running) onIdle();
    presentState(running ? 'playing' : 'paused', lastPosition);
  }

  function finish(message) {
    running = firing = false;
    done = true;
    onIdle();
    presentState('finished', message ?? `${take.duration.toFixed(1)} s · Take complete`);
  }

  play.addEventListener('click', toggle);
  replay.addEventListener('click', () => start());
  syncAngleButtons();
  presentState('loading', 'Loading game…');

  return {
    camera, movement,
    get take() { return take; },
    get running() { return running; },
    get firing() { return firing; },
    get elapsed() { return elapsed; },
    get random() { return random; },
    get throttle() { return take?.pace?.[replayKeyAt(take.pace, elapsed)][1]; },
    ready() {
      ready = true;
      presentState('ready', 'Choose a take');
      if (!teaser && (selectedTake || clean)) start();
    },
    loadFailed() { presentState('error', 'Could not load the game. Reload to try again.'); },
    start, finish,
    togglePanel() { if (clean) panel.hidden = !panel.hidden; },
    recordHit(impact) {
      if (!impact.groundSplash) shell.dataset.promoDirectHits = String(++directHits);
    },
    stageArena(world, stagePlayer, makeEnemy) {
      const { start, finish, path, geese: posts, streetTime } = take.arena;
      const [[x, z], [endX, endZ]] = path ?? [start, finish];
      const length = Math.hypot(endX - x, endZ - z);
      motionX = (endX - x) / length; motionZ = (endZ - z) / length;
      arenaWorld = world;
      if (streetTime) world.update(streetTime, []);
      if (!world.canStandAt(x, z, .35)) throw new Error(`Blocked starting mark in ${take.map}`);
      if (path?.slice(1).some(([px, pz]) => !world.canStandAt(px, pz, .35))) {
        throw new Error(`Blocked sprint mark in ${take.map}`);
      }
      stagePlayer({ x, z, heading: Math.atan2(motionX, motionZ) });
      for (const [forward, side, grace] of posts) {
        const gx = x + motionX * forward + motionZ * side;
        const gz = z + motionZ * forward - motionX * side;
        if (world.canStandAt(gx, gz, .48)) geese.push(makeEnemy({ x: gx, z: gz }, { guard: true, berserk: !!path, grace, random }));
      }
      if (!geese.length) throw new Error(`Blocked goose marks in ${take.map}`);
    },
    beforeStep(player, dodge) {
      if (!take.arena) {
        while (nextDodge < take.dodges.length && elapsed + 1e-8 >= take.dodges[nextDodge][0]) {
          dodge(take.dodges[nextDodge++][1]);
        }
        return;
      }

      const path = take.arena.path;
      if (path) {
        let [x, z] = path[nextMark];
        if (nextMark < path.length - 1 && Math.hypot(x - player.x, z - player.z) < .78) {
          [x, z] = path[++nextMark];
        }
        const direction = arenaWorld.lineClear(player.x, player.z, x, z, player.radius + .08)
          ? { x: x - player.x, z: z - player.z }
          : arenaWorld.chase(player.x, player.z, x, z, true);
        const length = Math.hypot(direction.x, direction.z);
        const pace = 1 / Math.max(nextMark === path.length - 1 ? .75 : .10, length);
        movement.x = direction.x * pace;
        movement.z = direction.z * pace;
        if (length > .03) movement.aimHeading = Math.atan2(direction.x, direction.z);
        return;
      }

      const keys = take.arena.footwork;
      const index = replayKeyAt(keys, elapsed);
      const [from, forward, lateral] = keys[index];
      const [to, nextForward, nextLateral] = keys[index + 1] ?? [take.duration, forward, lateral];
      const blend = THREE.MathUtils.smoothstep(elapsed, from, to);
      const travel = THREE.MathUtils.lerp(forward, nextForward, blend);
      const strafe = THREE.MathUtils.lerp(lateral, nextLateral, blend);
      movement.x = motionX * travel + motionZ * strafe;
      movement.z = motionZ * travel - motionX * strafe;
      // Some takes give the charge time to enter the frame before the hero turns.
      const target = elapsed >= (take.arena.fightAt ?? 0) && elapsed < (take.arena.fightUntil ?? Infinity)
        ? geese.find(goose => goose.alive && arenaWorld.lineClear(player.x, player.z, goose.x, goose.z, .08))
        : undefined;
      if (target) {
        if (target !== aimedGoose) {
          if (aimedGoose) nextBurst = elapsed + .14;
          aimedGoose = target;
          firing = false;
        }
        player.rig.emitter.getWorldPosition(emitter);
        const dx = target.x - player.x, dz = target.z - player.z;
        const distance = Math.hypot(dx, dz);
        // The jet leaves the hand. Align that offset with the goose as it moves.
        const handOffset = (emitter.x - player.x) * player.dz - (emitter.z - player.z) * player.dx;
        movement.aimHeading = Math.atan2(dx, dz) - Math.asin(THREE.MathUtils.clamp(handOffset / Math.max(distance, .6), -.65, .65));
        const turn = movement.aimHeading - player.heading;
        const aligned = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < .14;
        // A held jet gains range. Briefly release between bursts so a nearby
        // goose is caught by the spray instead of standing below its arc.
        const burstDuration = THREE.MathUtils.clamp(.22 + distance * .22, .39, 1.3);
        if (firing && (!aligned || elapsed - burstStart > burstDuration)) {
          firing = false;
          nextBurst = elapsed + .11;
        }
        if (!firing && aligned && elapsed >= nextBurst) {
          firing = true;
          burstStart = elapsed;
        }
        const retreat = THREE.MathUtils.clamp((2.3 - distance) * .54, 0, .66) / Math.max(distance, .5);
        movement.x -= dx * retreat;
        movement.z -= dz * retreat;
      } else {
        const exit = take.arena.exit;
        if (aimedGoose && exit) {
          const route = arenaWorld.chase(player.x, player.z, ...exit, true);
          const pace = .92 / Math.max(1.2, Math.hypot(route.x, route.z));
          movement.x = route.x * pace;
          movement.z = route.z * pace;
        }
        movement.aimHeading = Math.atan2(movement.x, movement.z);
        firing = false;
      }
    },
    afterStep(dt) {
      if (!running) return;
      elapsed += dt;
      if (elapsed + 1e-8 >= take.duration) {
        shell.dataset.promoElapsed = String(take.duration);
        finish();
        return;
      }
      const text = `${elapsed.toFixed(1)} / ${take.duration.toFixed(1)} s`;
      if (text !== lastPosition) {
        shell.dataset.promoElapsed = elapsed.toFixed(1);
        position.textContent = lastPosition = text;
      }
    },
    frame(player, aspect) {
      if (!take) return null;
      const [cutTime, closeView] = take.cut;
      const closeShot = angle === 'directed' && elapsed >= cutTime;
      const [from, to, target, fov] = take.teaserView ?? (closeShot ? closeView : take.views[angle]);
      const blend = take.teaserView ? THREE.MathUtils.smoothstep(elapsed, 0, take.duration)
        : THREE.MathUtils.smoothstep(elapsed, closeShot ? cutTime : 0,
          angle === 'directed' && !closeShot ? cutTime : take.duration);
      // The runners pivot around the street centre so the lens stays inside the cutting.
      const centre = take.arena ? player.x : player.x * .27;
      rigPosition.fromArray(from).lerp(rigEnd.fromArray(to), blend);
      camera.position.set(centre + rigPosition.x, rigPosition.y, player.z + rigPosition.z);
      look.set(player.x * (take.arena ? 1 : .78) + target[0], target[1], player.z + target[2]);
      camera.lookAt(look);
      if (camera.aspect !== aspect || camera.fov !== fov) {
        camera.aspect = aspect;
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
      return camera;
    },
  };
}
