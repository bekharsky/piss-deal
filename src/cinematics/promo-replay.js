import * as THREE from 'three';

const TAKES = [
  {
    id: 'harbor', name: 'Jätkäsaari', action: 'Goose ambush', map: 'harbor', weather: 'clear', duration: 7.5, seed: 136,
    arena: { start: [-7, 7], finish: [2, 4], geese: [[4.7, 0, .05], [6.8, 1.65, 1.15], [7, -1.65, 2.4]] },
    views: {
      directed: [[-5.8, 8.6, 12.8], [-3.6, 6.9, 11.6], [2.4, 1.5, -2.35], 56],
      side: [[-1.6, 5.3, 10.1], [1.9, 4.7, 9.5], [2.45, 1.2, -.8], 57],
      wide: [[-6.1, 13.5, 15.4], [-3.8, 12.5, 14.6], [3, 1.1, -3.4], 59],
    },
  },
  {
    id: 'senate', name: 'Senate Square', action: 'Goose rush', map: 'senate-square', weather: 'snow', duration: 7.5, seed: 243,
    arena: { start: [-5.5, 6.8], finish: [-1.9, .8], geese: [[4.3, 0, .1], [5.9, -1.35, 1.15], [6.4, 1.4, 2.25]] },
    views: {
      directed: [[-4.1, 6.9, 13.4], [-3.1, 5.1, 12.3], [1.6, 2.4, -3.6], 59],
      side: [[-8.3, 6.3, 8], [-8.7, 5.2, 7.1], [1.1, 1.6, -2.95], 58],
      wide: [[.1, 12.1, 17.8], [2.4, 12.4, 16.9], [1.25, 2.4, -4.5], 63],
    },
  },
  {
    id: 'baana', name: 'Baana', action: 'Roadworks', map: 'baana', weather: 'rain', duration: 10.8, seed: 39,
    dodges: [[1, -1], [4.4, 1], [4.57, 1], [9.2, -1]],
    views: {
      directed: [[-2.2, 4.9, 7.8], [2.45, 3.9, 6.2], [0, .85, -8.4], 58],
      side: [[2.7, 3.7, 7.6], [3.15, 3.35, 7.2], [-.65, .8, -5.7], 59],
      wide: [[-1.4, 9.7, 11.1], [1.4, 8.5, 9.4], [0, .8, -11.2], 63],
    },
  },
  {
    id: 'aleksi', name: 'Aleksanterinkatu', action: 'Tram pass', map: 'aleksanterinkatu', weather: 'clear', duration: 11.15, seed: 81,
    dodges: [[4.7, -1], [5.55, 1], [5.7, 1]],
    views: {
      directed: [[-2.8, 4.5, 8.3], [2.5, 4.1, 6.9], [0, 1.8, -10.5], 60],
      side: [[-3.35, 3.8, 8], [-3.55, 3.4, 8.4], [.65, 1.3, -7.2], 59],
      wide: [[2.55, 12.7, 13.4], [.25, 11.7, 11.7], [0, 2.2, -13.1], 61],
    },
  },
];

const ANGLES = [
  ['directed', 'Tracking'],
  ['side', 'Low side'],
  ['wide', 'Wide'],
];

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function takeCard(entry) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'promo-take';
  const image = document.createElement('img');
  image.src = `./promo/${entry.id}.webp`;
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

export function createPromoReplay(shell, query, { canStart, onStart, onIdle }) {
  const selectedTake = TAKES.find(entry => entry.id === query.get('promo'));
  let angle = ANGLES.some(([id]) => id === query.get('camera')) ? query.get('camera') : 'directed';
  const clean = query.has('clean');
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
  let cards = [];
  if (clean) {
    shell.classList.add('promo-clean');
    shell.append(panel);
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
    const library = document.createElement('section');
    library.className = 'promo-takes';
    library.setAttribute('aria-label', 'Takes');
    cards = TAKES.map(entry => {
      const card = takeCard(entry);
      card.addEventListener('click', () => {
        start(entry);
        if (preview.getBoundingClientRect().top < 0) preview.scrollIntoView({ block: 'start' });
      });
      library.append(card);
      return [entry, card];
    });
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
  let motionX = 0, motionZ = 0;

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
    random = seededRandom(take.seed);
    elapsed = nextDodge = directHits = 0;
    shell.dataset.promoDirectHits = '0';
    shell.dataset.promoElapsed = '0';
    movement.x = movement.z = 0;
    movement.aimHeading = null;
    geese = [];
    aimedGoose = null;
    nextBurst = .46;
    done = firing = false;
    running = true;
    lastPosition = `0.0 / ${take.duration.toFixed(1)} s`;
    updateLink();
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
    get random() { return random; },
    ready() {
      ready = true;
      presentState('ready', 'Choose a take');
      if (selectedTake || clean) start();
    },
    loadFailed() { presentState('error', 'Could not load the game. Reload to try again.'); },
    finish,
    togglePanel() { if (clean) panel.hidden = !panel.hidden; },
    recordHit(impact) {
      if (!impact.groundSplash) shell.dataset.promoDirectHits = String(++directHits);
    },
    stageArena(world, stagePlayer, makeEnemy) {
      const { start: [x, z], finish: [endX, endZ], geese: posts } = take.arena;
      const length = Math.hypot(endX - x, endZ - z);
      motionX = (endX - x) / length; motionZ = (endZ - z) / length;
      if (!world.canStandAt(x, z, .35)) throw new Error(`Blocked starting mark in ${take.map}`);
      stagePlayer({ x, z, heading: Math.atan2(motionX, motionZ) });
      for (const [forward, side, grace] of posts) {
        const gx = x + motionX * forward + motionZ * side;
        const gz = z + motionZ * forward - motionX * side;
        if (world.canStandAt(gx, gz, .48)) geese.push(makeEnemy({ x: gx, z: gz }, { guard: true, grace, random }));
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

      const target = geese.find(goose => goose.alive);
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
        const lateral = (emitter.x - player.x) * player.dz - (emitter.z - player.z) * player.dx;
        movement.aimHeading = Math.atan2(dx, dz) - Math.asin(THREE.MathUtils.clamp(lateral / Math.max(distance, .6), -.65, .65));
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
        if (elapsed < .46) {
          movement.x = motionX * .53;
          movement.z = motionZ * .53;
        } else {
          const retreat = distance < 2.45 ? .34 / Math.max(distance, .5) : 0;
          movement.x = -dx * retreat;
          movement.z = -dz * retreat;
        }
      } else {
        movement.x = motionX * .61;
        movement.z = motionZ * .61;
        movement.aimHeading = Math.atan2(motionX, motionZ);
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
      const [from, to, target, fov] = take.views[angle];
      const blend = THREE.MathUtils.smoothstep(elapsed, 0, take.duration);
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
