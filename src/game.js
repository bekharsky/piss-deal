import { arenaBalance, OPENING_GOOSE_RADIUS, placeArenaBonuses, placeArenaPatrols, placeOpeningGeese, routeAhead, sendRouteInterceptors, spreadArenaPoints } from './arena/arena-layout.js';
import { bindShareButtons } from './ui/share.js';
import { createCameoSpeech } from './ui/cameo-speech.js';
import * as THREE from 'three';
import { createHero, animateHero, animateSkating, HERO_HEIGHT, HERO_BASE_HEIGHT } from './actors/hero.js';
import { loadHero } from './models/hero-loader.js';
import { maps, mapOrder } from './maps/index.js';
import { createArenaCombat, damagePlayerByTram, gooseDetectionRange } from './arena/arena-combat.js';
import { createArenaCameos } from './arena/arena-cameos.js';
import { createFrameClock } from './world/frame-clock.js';
import { prepareScene } from './world/render-preparation.js';
import { createMapManager } from './world/map-manager.js';
import { createGameCamera } from './world/game-camera.js';
import { chooseWeather, createWeather } from './world/weather.js';
import { createMapTransition } from './world/map-transition.js';
import { createTransitionRenderer } from './world/transition-renderer.js';
import { createSleighParts } from './models/sleigh.js';
import { createSleighAssembly } from './cinematics/sleigh-assembly.js';
import { createSleighCache, randomSleighCachePoint, spacedGuardPosts } from './arena/sleigh-search.js';
import { createArenaBoosts } from './arena/arena-boosts.js';
import { loadEnemyModels, createEnemy, animateEnemy, disposeEnemy } from './actors/enemies.js';
import { maxGroundSprayRange } from './combat/liquid.js';
import { createSpraySystem } from './combat/spray-system.js';
import { createBiteEffects } from './combat/bites.js';
import { createBurstEffects } from './combat/burst-effects.js';
import { createDusterExplosion } from './combat/duster-explosion.js';
import { createMedkits } from './combat/medkits.js';
import { createTouchControls } from './input/touch-controls.js';
import { movePlayer } from './input/movement.js';
import { createMouseAim } from './input/mouse-aim.js';
import { bindGameInput } from './input/game-input.js';
import { preventGameZoom } from './input/gesture-guard.js';
import { bindRunnerInput } from './runner/runner-input.js';
import { createRunnerSession } from './runner/session.js';
import { RUNNER_FOG_LIMIT } from './runner/course.js';
import { createRunnerFinishReward } from './runner/finish-reward.js';
import { CAMEO_KINDS, isCameo } from './actors/cameos/cameo-roster.js';
import { createSeagulls } from './actors/seagulls.js';
import { createSprayAim } from './combat/spray-aim.js';
import { createLeaderboard } from './ui/leaderboard.js';
import { createVictoryFlight } from './cinematics/victory-flight.js';
import { createPromoReplay } from './cinematics/promo-replay.js';
import { createPromoTeaser, teaserDistricts } from './cinematics/promo-teaser.js';
import { calculateDistrictScore, districtPaceSeconds } from './campaign/campaign-score.js';
import { mountHolidayScreens } from './ui/screen-ui.js';
import { createGameAudio } from './audio/game-audio.js';
import { createRadarSleigh } from './ui/radar-sleigh.js';

// World metres; the hero keeps the same physical size across every map.
const HERO_SCALE = HERO_HEIGHT / HERO_BASE_HEIGHT;
const TURN_KEYS = ['ArrowLeft', 'ArrowRight'];
const RUNNER_DODGE_KEYS = [...TURN_KEYS, 'KeyA', 'KeyD'];
const MOVE_KEYS = [...RUNNER_DODGE_KEYS, 'ArrowUp', 'ArrowDown', 'KeyW', 'KeyS'];
const keys = new Set();
const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
let usingTouchControls = coarsePointer;
// Let Play unlock audio directly on touch devices; desktop keeps its saved choice.
let soundEnabled = true;
if (!coarsePointer) {
  try { soundEnabled = localStorage.getItem('golden-blast-sound') !== 'false'; }
  catch { /* Settings still work when browser storage is unavailable. */ }
}
const gameAudio = createGameAudio();
const { blip } = gameAudio;

const canvas = document.querySelector('#game');
mountHolidayScreens(document);
const gameShell = document.querySelector('.game-shell');
const status = document.querySelector('#load-status');
const startScreen = document.querySelector('#start-screen');
const leaderboardScreen = document.querySelector('#leaderboard-screen');
const leaderboardScore = document.querySelector('#leaderboard-score');
const shareScoreButton = document.querySelector('#share-score');
const startButton = document.querySelector('#start');
const restartButton = document.querySelector('#restart');
const restartPenaltyLabel = document.querySelector('#restart-penalty');
const resetCampaignButton = document.querySelector('#reset-campaign');
const leaderboard = createLeaderboard({
  nameInput: document.querySelector('#player-name'),
  list: document.querySelector('#end-leaderboard-list'),
  listStatus: document.querySelector('#end-leaderboard-status'),
  submitStatus: document.querySelector('#score-submit-status'),
  retryButton: document.querySelector('#retry-score'),
});
const boostHud = ['battery', 'skates'].map(kind => {
  const icon = document.querySelector(`#${kind}-boost`);
  return { icon, ring: icon.querySelector('.boost-time'), percent: 0 };
});
const scoreLabel = document.querySelector('#score');
const levelDial = document.querySelector('#level-dial');
const levelProgressArc = document.querySelector('#level-progress-arc');
const healthProgressArc = document.querySelector('#health-progress-arc');
const sleighProgress = document.querySelector('#sleigh-progress');
const introOverlay = document.querySelector('#sleigh-intro');
const skipIntro = document.querySelector('#skip-intro');
const cameoSpeeches = new Map();
const cameoSpeechPoint = new THREE.Vector3();
const CAMEO_LINES = [
  'We’re deeply concerned',
  'We’re monitoring the situation',
  'We take this very seriously',
  'We call for restraint',
  'All options are on the table',
  'We remain committed to dialogue',
  'We’ll review the matter in due course',
  'We’ll consider the appropriate steps',
];
let nextLine = 0;
const sprayButton = document.querySelector('#mobile-fire');
const sprayZone = document.querySelector('#spray-zone');
const pauseDialog = document.querySelector('#pause-dialog');
const startOver = document.querySelector('#start-over');
const soundButtons = document.querySelectorAll('[data-toggle-sound]');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const query = new URLSearchParams(window.location.search);
const promoTeaser = query.has('teaser') ? createPromoTeaser(gameShell, {
  onShot: stageTeaserShot,
  onStop() { gameAudio.setSpraying(false); },
}) : null;
const promoReplay = promoTeaser || query.has('promo') ? createPromoReplay(gameShell, query, {
  teaser: !!promoTeaser,
  canStart: () => renderingReady,
  onStart(take) {
    itinerary = mapOrder(take.map);
    gameTime = 0;
    startGame();
    frameClock.reset();
  },
  onIdle() { gameAudio.setSpraying(false); },
}) : null;
if (promoReplay) {
  startScreen.classList.add('hidden');
  canvas.removeAttribute('tabindex');
  canvas.setAttribute('aria-label', 'Promo take preview');
} else preventGameZoom(document);
const debugMaps = !promoReplay && query.get('debug') === 'maps';
const autoPlayOutro = !promoReplay && import.meta.env.DEV && query.get('demo') === 'victory';
const mouseSupported = window.matchMedia('(any-pointer: fine)').matches;
const aimRay = new THREE.Raycaster();
const aimScreen = new THREE.Vector2();
const aimPoint = new THREE.Vector3();
const aimOffset = new THREE.Vector3();
const aimGround = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const aimTargetBounds = new THREE.Sphere();
const aimTargetHit = new THREE.Vector3();
const aimVisibility = { allowOutsideOrigin: true };
const sprayReticle = document.querySelector('#spray-reticle');
const reticleCharge = document.querySelector('#reticle-charge');
let sprayCharge = 0, shownReticleCharge = -1;
const mouseAim = promoReplay ? null : createMouseAim({ canvas, onAim: updateMouseAim });
const touchControls = createTouchControls({
  zone: document.querySelector('#joystick-zone'),
  stick: document.querySelector('#joystick'),
  thumb: document.querySelector('#joystick-thumb'),
  fireZone: sprayZone,
  fireButton: sprayButton,
  fireHome: document.querySelector('#spray-home'),
  onFireStart: () => beginSpray(),
  onInput() {
    canvas.focus({ preventScroll: true });
    if (!usingTouchControls) { usingTouchControls = true; syncMouseAim(); }
  }
});

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.debug.checkShaderErrors = import.meta.env.DEV;
// High-density touch screens need fewer shaded pixels and a smaller shadow
// atlas; desktop keeps the full detail tier.
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarsePointer ? 1.25 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#7c929f');
scene.fog = new THREE.Fog('#7c929f', 40, 100);
const cameoBubbles = createCameoSpeech(scene, CAMEO_LINES);
let itinerary = mapOrder(query.get('map'));
const PLAYER_COLLISION_RADIUS = .28 * HERO_SCALE;
const world = createMapManager(scene, maps, PLAYER_COLLISION_RADIUS, { retainDistricts: !!promoTeaser });
const showSenatePreview = !query.has('map');
world.activate(showSenatePreview ? 'senate-square' : itinerary[0].id);
const sleighParts = createSleighParts();
if (sleighParts.length !== maps.length) throw new Error('Each district needs one sleigh part');
const sleighCache = createSleighCache(scene, world, sleighParts);
const runnerReward = createRunnerFinishReward(scene, sleighParts);
const sleighAssembly = createSleighAssembly(sleighParts, document.querySelector('#sleigh-assembly'));
const victoryFlight = createVictoryFlight(scene, sleighParts);

const cameraRig = createGameCamera();
const { camera } = cameraRig;
cameraRig.frame(world.spawn.x, world.spawn.z, 0, true);
const radarSleigh = promoReplay ? null : createRadarSleigh(sleighParts, sleighProgress);
const radarSector = radarSleigh?.sector;

const skyLight = new THREE.HemisphereLight();
scene.add(skyLight);
const keyLight = new THREE.DirectionalLight(0xffdfad, 2.6);
keyLight.position.set(-12, 25, 10);
keyLight.castShadow = true;
const shadowSize = coarsePointer ? 1024 : 2048;
keyLight.shadow.mapSize.set(shadowSize, shadowSize);
keyLight.shadow.camera.left = -38;
keyLight.shadow.camera.right = 38;
keyLight.shadow.camera.top = 38;
keyLight.shadow.camera.bottom = -38;
keyLight.shadow.normalBias = 0.035;
keyLight.shadow.intensity = .85;
keyLight.shadow.camera.far = 100;
scene.add(keyLight);
const weather = createWeather(scene, skyLight, keyLight, { compact: coarsePointer || reducedMotion.matches });
const previewWeather = query.get('weather');
function setDistrictWeather() {
  const override = promoReplay?.take?.weather ?? previewWeather;
  const allowed = ['clear', 'rain', 'snow'].includes(override) || (promoTeaser && override === 'celebration');
  const kind = allowed ? override : chooseWeather(Math.random());
  weather.enter(kind, world.root, world.mode === 'runner' ? RUNNER_FOG_LIMIT : undefined);
}
setDistrictWeather();
let firstRound = true;

const player = {
  root: new THREE.Group(),
  body: new THREE.Group(),
  model: null,
  rig: null,
  x: world.spawn.x,
  z: world.spawn.z,
  dx: 0,
  dz: 1,
  heading: 0,
  targetHeading: 0,
  moveX: 0,
  moveZ: 1,
  moveSpeed: 0,
  turnSpeed: 0,
  hp: 5,
  maxHp: 5,
  speed: 3.6,
  radius: PLAYER_COLLISION_RADIUS,
  invulnerable: 0,
  onTramImpact(x, z, side) {
    const damage = damagePlayerByTram(player);
    if (!damage) return;
    recordHealthLost(damage);
    tramSplashPoint.set(x, HERO_HEIGHT * .5, z);
    tramSplashDirection.set(0, 0, side);
    biteEffects.burst(tramSplashPoint, tramSplashDirection, HERO_SCALE, 15);
  },
  powerTimer: 0,
  skateTimer: 0,
  skateBlend: 0,
  tapTimer: 0,
  mouseTap: false,
  runTime: 0,
  runBlend: 0,
  runAngle: 0,
};
player.root.add(player.body);
player.root.position.set(player.x, 0, player.z);
scene.add(player.root);

function hitEnemy(enemy, direction, impact) {
  if (enemy.kind === 'gull') { seagulls.repel(enemy); return; }
  if (enemy.kind === 'dacia-duster') {
    enemy.hp = Math.max(0, enemy.hp - impact.damage);
    if (enemy.hp === 0 && enemy.alive) {
      enemy.alive = false;
      enemy.root.visible = false;
      world.refresh();
      bankedScore += 500;
      updateScore();
      dusterExplosion.burst(enemy.x, .55, enemy.z);
      blip(105, .28);
    }
    return;
  }
  if (enemy.civilian) { arenaCameos.splash(enemy, direction); return; }
  if (isRunner()) {
    if (runnerSession.sprayHit(enemy.id, impact)) {
      burst(enemy.x, enemy.hitHeight, enemy.z, 0xffd34e, 20, null, 3);
      blip(440 + Math.random() * 280, .045);
    }
    return;
  }
  if (enemy.kind === 'goose') promoReplay?.recordHit(impact);
  enemy.hp -= impact.damage;
  enemy.hit = 0.18;
  world.move(enemy, direction.x * impact.knockback, direction.z * impact.knockback, enemy.size);
  enemy.root.position.set(enemy.x, 0, enemy.z);
  if (enemy.hp <= 0) removeEnemy(enemy, true);
}
// The glossy, translucent jet can draw directly over the city in one pass.
const streamOptions = { scale: HERO_HEIGHT / 2.25, showLandingMarker: false, getHitTime: () => gameTime };
const stream = createSpraySystem(scene, world, hitEnemy, streamOptions);

const enemies = [];
const arenaCameos = createArenaCameos(scene, world);
const sprayOrigin = new THREE.Vector3();
const getSprayRange = () => maxGroundSprayRange(player.rig.emitter.getWorldPosition(sprayOrigin).y, streamOptions.scale);
const arenaCombat = createArenaCombat({
  world, player, enemies, animateEnemy, getSprayRange,
  getGuardLimit: () => arenaEncounter.guardPursuers,
  onChase: gameAudio.gooseHiss,
  onAttack: gameAudio.gooseAttack,
  onBite(enemy, damage) {
    player.invulnerable = arenaEncounter.biteGrace;
    recordHealthLost(damage); showBite(enemy);
    if (player.hp <= 0) { endGame(); return false; }
    return true;
  },
});
const effects = createBurstEffects(scene);
const dusterExplosion = createDusterExplosion(scene);
const biteEffects = createBiteEffects(scene);
const tramSplashPoint = new THREE.Vector3(), tramSplashDirection = new THREE.Vector3();
const medkits = createMedkits(scene, world, 4);
const arenaBoosts = createArenaBoosts(scene, world);
const sprayTargetPoint = new THREE.Vector3();
const sprayAim = createSprayAim((hero, bird) => world.lineClear3D(
  sprayOrigin.set(hero.x, HERO_HEIGHT * .52, hero.z),
  sprayTargetPoint.set(bird.x, bird.hitHeight, bird.z),
  .08,
));
const sprayTargets = [];
const arenaActors = [];
const seagulls = createSeagulls(scene, world, {
  onCall: gameAudio.gull,
  onRepel(bird) { burst(bird.x, bird.hitHeight, bird.z, '#f4f1df', 8); blip(620, .05); },
  onImpact(impact) {
    if (impact.type === 'drop' || impact.hit) burst(impact.x, impact.y, impact.z, impact.type === 'drop' ? '#eee9cf' : '#e85e55', 12, null, 2);
    if (!impact.hit || player.invulnerable > 0 || !playing) return;
    const damage = Math.min(1, player.hp);
    player.hp -= damage; player.invulnerable = .9;
    if (isRunner()) runnerSession.state.invulnerable = Math.max(runnerSession.state.invulnerable, .9);
    recordHealthLost(damage); blip(105, .12);
    if (player.hp === 0) endGame();
  },
});
// Battery cans are hidden in back courtyards. Exploration powers up the spray.
const POWER_TIME = 8;
const SKATE_TIME = 8;
const SKATE_SPEED_MULTIPLIER = 1.35;
const RESTART_PENALTY = 100;
let playing = false;
let gameTime = 0;
let dusterDemoPending = query.get('demo') === 'duster-explosion';
let score = 0;
let bankedScore = 0;
let restartPenalty = 0;
let restartTargetIndex = null;
let searchTime = 0;
let nextGooseArrival = 18;
let nextGooseIntercept = 0;
let nextSleighRouteCheck = 0;
let sleighRoute = [];
let sleighRouteOrigin = null;
let sleighWaypoint = null;
let arenaStrength = 1;
let arenaEncounter = null;
let nextArenaBonus = 0;
let arenaBonusNumber = 0;
const arenaBonusSites = [];
const LATE_ARENA_BONUSES = ['battery', 'medkit', 'skates', 'battery', 'medkit', 'medkit'];
let geeseDefeated = 0;
let healthLost = 0;
let levelProgress = 0;
let levelIndex = 0;
const scoreSharing = bindShareButtons({
  gameButton: document.querySelector('#share-game'),
  gameStatus: document.querySelector('#share-game-status'),
  scoreButton: shareScoreButton,
  scoreStatus: document.querySelector('#share-score-status'),
  cardDownload: document.querySelector('#download-score-card'),
  getResult: () => ({
    nickname: document.querySelector('#player-name').value.trim() || 'Bad Bad Boy',
    score,
  }),
});
let foundParts = 0;
let intro = null;
let teaserIntro = null;
let introLoading = false;
let introSeen = false;
let previewingOutro = false;
const FINISH_HOLD = .85;
const CRASH_HOLD = .45;
let runnerArrival = 0;
let runnerCrash = 0;
let renderingReady = false;
let preparedDistrict = null;
const frameClock = createFrameClock();
const isRunner = () => world.mode === 'runner';
const runnerSession = createRunnerSession({
  world, player, cameraRig, seagulls, medkits, touchControls, keys, mouseAim,
  heroHeight: HERO_HEIGHT, heroScale: HERO_SCALE,
  isPlaying: () => playing,
  onImpact({ x, z, kind }, fatal) {
    if (kind === 'goose') gameAudio.gooseAttack();
    burst(x, HERO_HEIGHT * (fatal ? .32 : .42), z, 0xff343e, fatal ? 72 : 40, null, fatal ? 2.7 : 1.8);
  },
  onCrash() {
    runnerCrash = CRASH_HOLD;
    resetInput();
    stream.clear();
    touchControls.setEnabled(false);
  },
  onDamage(hits) {
    const lost = Math.min(player.hp, hits);
    player.hp -= lost;
    recordHealthLost(lost); blip(110, .12);
    if (player.hp === 0) { endGame(); return false; }
    return true;
  },
  onSpray(dt, firing, traffic) { updateSpray(dt, firing, traffic); },
  onCollect: collectMedkit,
  onProgress(fraction) {
    setLevelProgress(fraction);
    updateScore();
    const { distance, elapsed } = runnerSession.state;
    runnerReward.update(distance, elapsed, reducedMotion.matches);
  },
  onFinish() {
    gameAudio.partFound();
    runnerArrival = FINISH_HOLD;
    resetInput();
    stream.clear();
    touchControls.setEnabled(false);
  },
});
const runnerInput = bindRunnerInput({
  canvas,
  canInteract: () => !promoReplay && playing && isRunner() && !pauseDialog.open && !gameInterlude(),
  dodge: direction => runnerSession.dodge(direction),
});

const transitionRenderer = createTransitionRenderer(renderer);
const mapTransition = createMapTransition({ onSwap: enterDistrict, onFinish: finishMapTransition });

function gameInterlude() { return intro !== null || mapTransition.active || sleighAssembly.active || victoryFlight.active || runnerArrival > 0 || runnerCrash > 0; }

function finishMapTransition() {
  gameShell.classList.remove('map-changing');
  resetInput();
  touchControls.setEnabled(playing);
  syncMouseAim();
}

function transitionToDistrict(index) {
  if (!mapTransition.start({ index }, reducedMotion.matches ? .5 : 1.2)) return;
  gameShell.classList.add('map-changing');
  touchControls.setEnabled(false);
  syncMouseAim();
}

async function prepareGraphics(root = scene) {
  renderingReady = false;
  startOver.disabled = true;
  try {
    await prepareScene(renderer, scene, camera, () => {
      if (mapTransition.active) transitionRenderer.render(scene, camera, mapTransition.progress, reducedMotion.matches);
      else renderer.render(scene, camera);
    }, { root, fadeMaterials: [player.model.material] });
  } finally {
    frameClock.reset();
    startOver.disabled = false;
  }
  renderingReady = true;
}

function updateCameoSpeech() {
  const promoArena = promoReplay?.take?.arena;
  if (promoTeaser || !playing || pauseDialog.open || gameInterlude() || promoArena?.path || promoArena?.fightAt !== undefined) {
    for (const { entry } of cameoSpeeches.values()) entry.sprite.visible = false;
    return;
  }
  const runner = isRunner();
  const runnerGuest = runner && runnerSession.state.traffic.find(actor =>
    isCameo(actor.kind) && actor.alive && !actor.passed && actor.z >= -30
      && actor.stumbleTime === undefined && actor.panicSide === undefined);
  const inEncounter = actor => actor.approaches > 0
    && (actor.phase === 'approach' || actor.phase === 'watch' || actor.phase === 'retreat');

  for (const [actor, speech] of cameoSpeeches) {
    if (!actor.alive || (runner ? actor !== runnerGuest : actor.approaches === 0)) {
      speech.entry.sprite.visible = false;
      cameoSpeeches.delete(actor);
    }
  }
  const candidates = runner ? (runnerGuest ? [runnerGuest] : []) : arenaCameos.actors;
  for (const actor of candidates) {
    const previous = cameoSpeeches.get(actor);
    if (previous && previous.approach === actor.approaches) continue;
    if (!runner && (!inEncounter(actor) || actor.fleeing || gameTime < actor.nextSpeechAt)) continue;
    if (previous) previous.entry.sprite.visible = false;
    const active = new Set([...cameoSpeeches.values()].filter(speech => speech !== previous).map(speech => speech.entry));
    while (active.has(cameoBubbles[nextLine])) nextLine = (nextLine + 1) % cameoBubbles.length;
    const entry = cameoBubbles[nextLine];
    nextLine = (nextLine + 1) % cameoBubbles.length;
    cameoSpeeches.set(actor, { entry, approach: actor.approaches, start: null });
  }
  if (!cameoSpeeches.size) return;
  for (const [actor, speech] of cameoSpeeches) {
    const { sprite } = speech.entry;
    const canFinishLine = speech.start !== null && actor.phase === 'lookout';
    if ((!runner && (actor.fleeing || (!inEncounter(actor) && !canFinishLine)))
      || (speech.start !== null && gameTime - speech.start >= 4)) {
      sprite.visible = false;
      continue;
    }
    const speechTop = (actor.speechTop ?? 3.4) + .3;
    cameoSpeechPoint.set(actor.x, speechTop, actor.z);
    if (!runner && !world.lineClear3D(camera.position, cameoSpeechPoint, .05, { allowOutsideOrigin: true })) {
      sprite.visible = false;
      continue;
    }
    cameoSpeechPoint.project(camera);
    const { x, y, z } = cameoSpeechPoint;
    if (Math.abs(x) >= 1 || Math.abs(y) >= 1 || Math.abs(z) >= 1) { sprite.visible = false; continue; }

    // Off-screen time shouldn't use up a line before the player sees it.
    if (speech.start === null) {
      speech.start = gameTime;
      gameAudio.chatter(CAMEO_KINDS.indexOf(actor.kind));
      if (!runner) actor.nextSpeechAt = gameTime + 6 + 2 * CAMEO_KINDS.indexOf(actor.kind) / (CAMEO_KINDS.length - 1);
    }
    sprite.visible = true;
    sprite.position.set(actor.x, speechTop, actor.z);
  }
}

function syncLevelUI() {
  const runner = isRunner();
  for (const { entry } of cameoSpeeches.values()) entry.sprite.visible = false;
  cameoSpeeches.clear();
  gameShell.classList.toggle('runner-mode', runner);
  document.querySelector('#joystick-zone').setAttribute('aria-label', runner ? 'Left/right to dodge; up to accelerate, down to brake' : 'Drag to move');
}

if (debugMaps) {
  startScreen.classList.add('map-debug');
  const entries = [
    { id: 'intro', name: 'Intro', play() { prepareDebugCutscene(); playIntro(); } },
    ...maps.map(map => ({
      id: map.id,
      name: map.name,
      play() {
        itinerary = mapOrder(map.id);
        startGame();
      },
    })),
    { id: 'outro', name: 'Outro', play() { prepareDebugCutscene(); showVictoryPreview(); } },
  ];
  for (const picker of document.querySelectorAll('[data-debug-maps]')) {
    picker.hidden = false;
    const title = document.createElement('h3');
    title.textContent = 'DEBUG MAPS';
    picker.append(title);
    for (const entry of entries) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'debug-map-button';
      button.dataset.debugMap = entry.id;
      button.setAttribute('aria-label', `Play ${entry.name}`);
      button.disabled = true;
      const name = document.createElement('strong');
      name.textContent = entry.name;
      button.append(name);
      button.addEventListener('click', () => {
        if (!renderingReady || introLoading) return;
        if (pauseDialog.open) pauseDialog.close();
        requestMobileFullscreen();
        entry.play();
      });
      picker.append(button);
    }
  }
}

async function loadModels() {
  try {
    status.textContent = 'Loading the hero and barnacle geese…';
    loadEnemyModels();
    const gltf = await loadHero(message => { status.textContent = message; });
    player.rig = createHero(gltf.scene);
    player.model = player.rig.mesh;
    player.model.scale.setScalar(HERO_SCALE);
    player.body.add(player.model);
    placePlayerAtSpawn(showSenatePreview);
    frameMenuPreview();
    // These hidden representatives retain enemy programs across districts,
    // including runs that start on a track without any arena enemies.
    const enemyPrograms = new THREE.Group();
    enemyPrograms.name = 'Prepared enemy programs';
    enemyPrograms.visible = false;
    enemyPrograms.userData.prewarmShadow = true;
    enemyPrograms.add(createEnemy('goose', 1).root);
    scene.add(enemyPrograms);
    await document.fonts.load('650 15px Inter');
    status.textContent = 'Preparing the graphics…';
    await sleighAssembly.prepare(renderer);
    await victoryFlight.prepare(renderer);
    await prepareGraphics();
    // Keep one district ready ahead of the first pickup, while the loading
    // screen is still up. Leave the preview scene in place until Play.
    if (promoTeaser) await prepareTeaser();
    else try {
      const next = world.prepare(itinerary[1].id);
      weather.prepareSurfaces(next);
      await prepareScene(renderer, scene, camera, () => {}, { root: next });
      preparedDistrict = next;
    } catch (error) {
      console.warn('Could not prepare the next district:', error);
    }
    status.classList.add('hidden');
    startButton.disabled = false;
    startButton.textContent = 'PLAY';
    for (const button of document.querySelectorAll('[data-debug-map]')) button.disabled = false;
    const initialButton = debugMaps ? startScreen.querySelector('[data-debug-map]') : startButton;
    if (!pauseDialog.open && [document.body, canvas].includes(document.activeElement)) initialButton.focus({ preventScroll: true });
    if (autoPlayOutro) showVictoryPreview();
    promoReplay?.ready();
    promoTeaser?.ready();
    window.dispatchEvent(new Event('game:ready'));
  } catch (error) {
    console.error('Could not load game models:', error);
    status.textContent = 'Could not load the models. Check the connection, then refresh the page.';
    promoReplay?.loadFailed();
    promoTeaser?.loadFailed();
    window.dispatchEvent(new CustomEvent('game:load-error', { detail: error }));
  }
}

function makeEnemy(point, { guard = false, berserk = false, arrival = null, grace = 0, random = Math.random } = {}) {
  const { x, z } = point;
  const enemy = createEnemy('goose', arenaStrength, random);
  enemy.onTramHit = removeEnemyByTram;
  enemy.home = point;
  enemy.guardPost = guard;
  const pressure = Math.max(0, arenaStrength - 1);
  enemy.interestGrace = (berserk ? 10 : guard ? 6.5 : 4.5) + pressure * .85;
  enemy.leash = (berserk ? 29 : guard ? 19 : 17) + pressure * 2;
  enemy.aggression = (guard ? 1.05 : .92) + pressure * .08;
  enemy.noticeAfter = gameTime + grace;
  enemy.recoveryAfterBite = arenaEncounter.biteGrace;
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

function removeEnemyByTram(enemy) {
  removeEnemy(enemy, true);
}

function updateSleighRoute() {
  const cache = sleighCache.point;
  if (!cache || searchTime < nextSleighRouteCheck) return;
  nextSleighRouteCheck = searchTime + .8;
  world.routeTo(player.x, player.z);
  sleighRoute = world.pathFrom(cache.x, cache.z);
  const direct = world.lineClear(player.x, player.z, cache.x, cache.z, player.radius);
  sleighWaypoint = direct ? cache : sleighRoute.slice(1, 7).reverse()
    .find(point => world.lineClear(player.x, player.z, point.x, point.z, player.radius)) ?? cache;
  if (sleighRouteOrigin && searchTime >= nextGooseIntercept) {
    const dx = player.x - sleighRouteOrigin.x, dz = player.z - sleighRouteOrigin.z;
    const towardX = sleighWaypoint.x - player.x, towardZ = sleighWaypoint.z - player.z;
    const distance = Math.hypot(dx, dz) * Math.hypot(towardX, towardZ);
    if (Math.hypot(dx, dz) >= .9 && dx * towardX + dz * towardZ > distance * .25
      && sendRouteInterceptors(world, player, enemies, sleighRoute, gameTime, arenaEncounter.interceptLimit)) {
      nextGooseIntercept = searchTime + arenaEncounter.interceptInterval;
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
  nextGooseArrival = searchTime + arenaEncounter.arrivalInterval + Math.random() * arenaEncounter.arrivalIntervalJitter;
  const alive = enemies.filter(enemy => enemy.alive);
  const ambushCount = itinerary[levelIndex].passageAmbushes?.length ?? 0;
  const limit = arenaEncounter.guards + arenaEncounter.patrols + ambushCount + arenaEncounter.arrivalSize;
  let remaining = Math.min(arenaEncounter.arrivalSize, limit - alive.length);
  if (remaining <= 0) return;
  world.routeTo(player.x, player.z);
  sleighRoute = world.pathFrom(sleighCache.point.x, sleighCache.point.z);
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
      makeEnemy(point, { berserk: arenaStrength >= 3 && landings.length === 0,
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
  const bonuses = placeArenaBonuses(world, player, cache, reserved, arenaStrength);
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

function collectSleighPart({ playGong = true } = {}) {
  if (!playing || gameInterlude() || foundParts !== levelIndex) return;
  const award = currentDistrictScore(true);
  bankedScore += award.total;
  foundParts++;
  updateSleighProgress();
  updateScore();
  setLevelProgress(1);
  if (playGong) gameAudio.partFound();
  sleighAssembly.start(levelIndex, reducedMotion.matches, award, gameAudio.fanfare);
  gameShell.classList.add('sleigh-assembling');
  resetInput();
  stream.clear();
  syncMouseAim();
  touchControls.setEnabled(false);
}

function finishSleighAssembly() {
  gameShell.classList.remove('sleigh-assembling');
  if (foundParts === itinerary.length) { endGame(true); return; }
  transitionToDistrict(levelIndex + 1);
}

function enterDistrict({ index }) {
  const district = itinerary[index];
  const openingHarbor = index === 0 && district.id === 'harbor';
  arenaStrength = itinerary.slice(0, index + 1).filter(map => map.mode !== 'runner').length;
  const changedMap = world.activate(district.id);
  levelIndex = index;
  searchTime = geeseDefeated = healthLost = 0;
  nextSleighRouteCheck = 0;
  sleighRoute = [];
  sleighRouteOrigin = sleighWaypoint = null;

  setLevelProgress(0);
  if (promoReplay || changedMap || !firstRound) setDistrictWeather();
  firstRound = false;
  // Keep score and parts while resetting health, attacks, and map navigation.
  clearArena();
  player.hp = player.maxHp; player.invulnerable = 0;
  player.model.material.opacity = 1; player.model.material.transparent = false;
  updateHealth();
  world.reset();
  placePlayerAtSpawn();
  arenaCameos.reset();
  seagulls.reset(player, isRunner(), { arrivalDelay: openingHarbor ? 6 : 0 });
  syncLevelUI();
  if (isRunner()) {
    if (!promoReplay) runnerReward.place(index, world.runner.length);
    runnerSession.start(world.runner, promoReplay ? { random: promoReplay.random, pickups: false } : undefined);
  } else if (promoReplay) {
    arenaEncounter = arenaBalance(arenaStrength);
    promoReplay.stageArena(world, spawn => placePlayerAtSpawn(false, spawn), makeEnemy);
    const piece = promoReplay.take.teaserPart;
    if (piece) {
      sleighCache.place(piece.point, 0, { displayStand: false });
      sleighCache.poseDroppedPart(0, piece.drop);
      // The hidden hero only draws the geese to the runner in this insert.
      if (piece.drop) player.invulnerable = promoReplay.take.duration;
    }
  } else {
    arenaEncounter = arenaBalance(arenaStrength);
    nextGooseIntercept = arenaEncounter.interceptInterval;
    nextGooseArrival = arenaEncounter.firstArrival + Math.random() * arenaEncounter.arrivalJitter;
    const ambushes = world.passageAmbushes ?? district.passageAmbushes ?? [];
    const reserved = ambushes.flatMap(({ goose, bonus }) => [goose, bonus]);
    const guardFits = point => Math.hypot(point.x - player.x, point.z - player.z) > OPENING_GOOSE_RADIUS + 1
      && reserved.every(site => Math.hypot(site.x - point.x, site.z - point.z) >= 3);
    const cache = randomSleighCachePoint(world, player, 1.15, camera, arenaEncounter.guards, guardFits);
    if (!cache) throw new Error(`Missing reachable sleigh part in ${district.id}`);
    sleighCache.place(cache, index);
    updateSleighRoute();
    const posts = spacedGuardPosts(world, cache, arenaEncounter.guards, guardFits);
    for (const post of posts) makeEnemy(post, { guard: true });
    const range = getSprayRange();
    const noticeRange = gooseDetectionRange(range);
    const opening = placeOpeningGeese(world, player, camera, arenaEncounter.openingGeese);
    for (const point of opening) makeEnemy(point, { grace: arenaEncounter.openingGrace });
    const patrols = placeArenaPatrols(world, arenaEncounter.patrols - opening.length, player, cache, [...posts, ...opening, ...reserved], noticeRange);
    const leaders = arenaStrength;
    const leaderSites = patrols.filter(point => Math.hypot(point.x - player.x, point.z - player.z) > gooseDetectionRange(range, true) + .9);
    const leaderOffset = Math.floor(Math.random() * leaderSites.length);
    const aggressiveSites = new Set([...leaderSites.slice(leaderOffset), ...leaderSites.slice(0, leaderOffset)].slice(0, leaders));
    for (const patrol of patrols) makeEnemy(patrol, { berserk: aggressiveSites.has(patrol) });
    resetArenaBonuses(cache, [...reserved, ...opening, ...posts]);
    for (const { goose, bonus } of ambushes) {
      makeEnemy(goose);
      addArenaBonus(bonus.kind, bonus);
    }
  }
  if (changedMap && world.root === preparedDistrict) preparedDistrict = null;
  else if (changedMap && renderingReady && !promoTeaser) {
    prepareGraphics(world.root).catch(error => {
      console.warn('Could not prepare district graphics:', error);
      renderingReady = true;
    });
  }
}

function removeEnemy(enemy, pop = false) {
  if (!enemy.alive) return;
  enemy.alive = false;
  disposeEnemy(enemy);
  if (pop) {
    geeseDefeated++;
    updateScore();
    burst(enemy.x, enemy.hitHeight, enemy.z, 0xffd34e, 10);
    blip(440 + Math.random() * 280, 0.045);
  }
}

function burst(x, y, z, color, count = 8, forward = null, scale = 1) {
  effects.burst(x, y, z, color, count, forward, scale);
}

function showBite(enemy) {
  const attacker = enemy.goose.beak.getWorldPosition(new THREE.Vector3());
  const contact = new THREE.Vector3();
  let nearest = Infinity;
  // Use the nearest animated leg segment, including nips above the shin.
  for (const leg of player.rig.legs) {
    const ankle = leg.ankle.getWorldPosition(new THREE.Vector3());
    const knee = leg.knee.getWorldPosition(new THREE.Vector3());
    const joints = [ankle, knee, leg.hip.getWorldPosition(new THREE.Vector3())];
    for (let i = 1; i < joints.length; i++) {
      const start = joints[i - 1], end = joints[i], segment = end.clone().sub(start);
      const lengthSq = segment.lengthSq();
      const t = lengthSq ? THREE.MathUtils.clamp(attacker.clone().sub(start).dot(segment) / lengthSq, 0, 1) : 0;
      const point = start.clone().addScaledVector(segment, t);
      const distance = point.distanceToSquared(attacker);
      if (distance < nearest) { nearest = distance; contact.copy(point); }
    }
  }
  const outward = new THREE.Vector3(attacker.x - contact.x, 0, attacker.z - contact.z);
  if (outward.lengthSq() < .0001) outward.set(-player.dx, 0, -player.dz);
  outward.normalize();
  contact.addScaledVector(outward, .055 * HERO_SCALE);
  biteEffects.burst(contact, outward, HERO_SCALE);
}

function updateMovement(dt, firing) {
  const runner = isRunner();
  const mouseFiring = isMouseFiring();
  const heading = !runner && mouseAim?.aiming && (mouseFiring || mouseAim.following) ? Math.atan2(aimOffset.x, aimOffset.z) : null;
  return movePlayer(player, world, {
    keys, touch: promoReplay?.movement ?? touchControls.input, dt, firing, height: HERO_HEIGHT,
    speedMultiplier: player.skateTimer > 0 ? SKATE_SPEED_MULTIPLIER : 1,
    cursorHeading: heading,
    shotHeading: !runner && mouseFiring ? heading : null,
    steerWithMouse: !runner && mouseAim?.following,
  });
}

function isMouseFiring() {
  return keys.has('Fire') || (player.mouseTap && player.tapTimer > 0);
}

function updateMouseAim({ x, y }) {
  if (isRunner()) return;
  camera.updateMatrixWorld();
  aimScreen.set(x * 2 - 1, 1 - y * 2);
  aimRay.setFromCamera(aimScreen, camera);
  const { ray } = aimRay;
  const ground = ray.intersectPlane(aimGround, aimPoint);
  const groundDistance = ground ? ray.origin.distanceToSquared(ground) : Infinity;
  let closest = groundDistance < camera.far ** 2 ? groundDistance : Infinity;
  // An actor under the pointer can be above the ground intersection.
  function considerTarget(target) {
    if (!target.alive) return;
    aimTargetBounds.center.set(target.x, target.hitHeight, target.z);
    aimTargetBounds.radius = target.size;
    if (!ray.intersectSphere(aimTargetBounds, aimTargetHit)) return;
    const distance = ray.origin.distanceToSquared(aimTargetHit);
    if (distance >= closest) return;
    const targetOptions = target.collider
      ? { ...aimVisibility, ignoreColliders: [target.collider] }
      : aimVisibility;
    if (!world.lineClear3D(ray.origin, aimTargetHit, .04, targetOptions)) return;
    closest = distance;
    aimPoint.copy(aimTargetHit);
  }
  for (const enemy of enemies) considerTarget(enemy);
  for (const bird of seagulls.birds) considerTarget(bird);
  for (const target of world.targets) considerTarget(target);
  if (closest === Infinity) ray.at(camera.far * .85, aimPoint);
  const dx = aimPoint.x - player.x, dz = aimPoint.z - player.z;
  if (dx * dx + dz * dz > .01) aimOffset.set(dx, aimPoint.y, dz);
  else aimOffset.set(player.dx * .1, 0, player.dz * .1);
}

function syncMouseAim() {
  const enabled = mouseSupported && !usingTouchControls && playing && !pauseDialog.open && !gameInterlude();
  mouseAim?.setEnabled(enabled);
}

function update(dt) {
  if (pauseDialog.open) return;
  if (intro) {
    if (intro.update(dt) && !promoTeaser) finishIntro();
    return;
  }
  if (sleighAssembly.active) {
    if (sleighAssembly.update(dt)) finishSleighAssembly();
    return;
  }
  if (victoryFlight.visible) {
    if (victoryFlight.update(dt) && !promoTeaser) showFinalLeaderboard();
    return;
  }
  if (mapTransition.active) { mapTransition.update(dt); return; }
  if (runnerArrival > 0) {
    runnerArrival = Math.max(0, runnerArrival - dt);
    const { distance, elapsed } = runnerSession.state;
    runnerReward.update(distance, elapsed + FINISH_HOLD - runnerArrival, reducedMotion.matches);
    if (runnerArrival === 0) collectSleighPart({ playGong: false });
    return;
  }
  gameTime += dt;
  // Finish the final bite's splash even after the round ends.
  biteEffects.update(dt);
  effects.update(dt, playing && isRunner() && !runnerCrash ? player.moveSpeed : 0);
  dusterExplosion.update(dt);
  if (runnerCrash > 0) {
    runnerCrash = Math.max(0, runnerCrash - dt);
    if (runnerCrash === 0) endGame(false, { crashed: true });
    return;
  }
  if (!playing) return;
  if (dusterDemoPending && world.id === 'harbor') {
    const duster = world.targets.find(target => target.kind === 'dacia-duster' && target.alive && target.modelRoot);
    if (duster) {
      dusterDemoPending = false;
      hitEnemy(duster, null, { damage: duster.hp });
    }
  }
  if (isRunner()) { runnerSession.update(dt, promoReplay?.throttle); return; }
  searchTime += dt;
  if (!promoReplay) replenishArenaBonuses();
  arenaActors.length = 0;
  arenaActors.push(player);
  for (const enemy of enemies) if (!enemy.arrival) arenaActors.push(enemy);
  for (const actor of arenaCameos.actors) arenaActors.push(actor);
  world.update(dt, arenaActors);
  if (player.hp <= 0) { endGame(); return; }

  const firing = promoReplay?.firing ?? (keys.has('Space') || keys.has('Fire') || touchControls.input.firing || player.tapTimer > 0);
  const oldX = player.x, oldZ = player.z;
  const moving = updateMovement(dt, firing);

  player.root.position.set(player.x, 0, player.z);
  arenaCameos.update(dt, player, camera.position);
  if (!promoReplay) {
    if (sleighCache.update(gameTime, player, reducedMotion.matches)) { collectSleighPart(); return; }
    updateSleighRoute();
    reinforceGeese();
  }
  if (moving) player.runAngle = Math.atan2(player.x - oldX, player.z - oldZ) - player.heading;
  player.runBlend = THREE.MathUtils.damp(player.runBlend, moving ? 1 : 0, 18, dt);
  player.body.position.y = (Math.abs(Math.sin(player.runTime)) * 0.035 * player.runBlend + Math.sin(gameTime * 1.5) * 0.008 * (1 - player.runBlend)) * HERO_SCALE;
  const stride = player.runBlend * THREE.MathUtils.clamp(player.moveSpeed / player.speed, -1, player.skateTimer > 0 ? SKATE_SPEED_MULTIPLIER : 1);
  player.body.rotation.z = Math.cos(player.runTime) * 0.025 * player.runBlend - Math.sin(player.runAngle) * .06 * stride;
  player.body.rotation.x = 0.07 * Math.cos(player.runAngle) * stride;
  animateHero(player.rig, player.runTime, player.runBlend, player.runAngle);
  player.skateBlend = THREE.MathUtils.damp(player.skateBlend, Number(player.skateTimer > 0), 20, dt);
  if (player.skateBlend > .005) {
    animateSkating(player.rig, player.body, player.runTime * .32, Math.min(1, stride), player.runAngle, player.skateBlend);
  }
  medkits.update(dt, player, collectMedkit);
  arenaBoosts.update(dt, player, collectBoost);

  // Each parcel starts at the hands, then follows its own ballistic trajectory.
  seagulls.update(dt, player);
  if (!playing) return;
  updateSpray(dt, firing, enemies, player.powerTimer > 0);
  player.tapTimer = Math.max(0, player.tapTimer - dt);
  player.powerTimer = Math.max(0, player.powerTimer - dt);
  player.skateTimer = Math.max(0, player.skateTimer - dt);

  if (!arenaCombat.update(dt, gameTime, player.x - oldX, player.z - oldZ)) return;

  player.invulnerable = Math.max(0, player.invulnerable - dt);
  player.model.material.opacity = player.invulnerable > 0 && Math.floor(gameTime * 18) % 2 === 0 ? 0.45 : 1;
  player.model.material.transparent = player.invulnerable > 0;

  for (let i = enemies.length - 1; i >= 0; i--) {
    if (!enemies[i].alive) enemies.splice(i, 1);
  }
  cameraRig.frameArena(player.x, player.z, dt, { dx: player.x - oldX, dz: player.z - oldZ });
}

function updateSpray(dt, firing, groundTargets, powered = false) {
  gameAudio.setSpraying(firing && (!isRunner() || !runnerSession.state.hitStop));
  sprayTargets.length = 0;
  for (const target of groundTargets) if ((target.age ?? 1) >= .24) sprayTargets.push(target);
  sprayTargets.push(...seagulls.birds);
  if (!isRunner()) for (const target of world.targets) if (target.alive) sprayTargets.push(target);
  if (!isRunner()) for (const actor of arenaCameos.actors) {
    if (actor.age >= .24) sprayTargets.push(actor);
  }
  const upward = firing && keys.has('KeyE');
  const direction = sprayAim(player, seagulls.birds, upward, firing);
  sprayButton.classList.toggle('auto-aim', direction.target !== null);
  sprayCharge = stream.step(dt, firing, player.rig.emitter, direction, sprayTargets, powered).charge;
  if (touchControls.input.firing) player.tapTimer = 0;
}

function updateHealth() {
  const ratio = Math.max(0, player.hp / player.maxHp);
  healthProgressArc.setAttribute('stroke-dasharray', `${ratio * 100} 100`);
  updateDialLabel();
}

function setLevelProgress(fraction) {
  levelProgress = THREE.MathUtils.clamp(fraction, 0, 1);
  levelProgressArc.setAttribute('stroke-dasharray', `${levelProgress * 100} 100`);
  updateDialLabel();
}

function updateSleighProgress() {
  sleighProgress.setAttribute('aria-valuemax', sleighParts.length);
  sleighProgress.setAttribute('aria-valuenow', foundParts);
  sleighProgress.setAttribute('aria-valuetext', `${foundParts} of ${sleighParts.length} parts found`);
}

const radarOrigin = new THREE.Vector3(), radarProbe = new THREE.Vector3();
const shortestTurn = (from, to) => ((to - from + 540) % 360) - 180;
let radarTargetBearing = null;
let radarBearing = null;
function updateSleighRadar(dt) {
  let bearing = null;
  if (playing && !gameInterlude()) {
    if (isRunner()) bearing = 0;
    else if (sleighCache.point) {
      const { x, z } = sleighWaypoint ?? sleighCache.point;
      const dx = x - player.x, dz = z - player.z;
      const scale = Math.min(1, 3 / Math.hypot(dx, dz));
      radarOrigin.set(player.x, 0, player.z).project(camera);
      radarProbe.set(player.x + dx * scale, 0, player.z + dz * scale).project(camera);
      bearing = THREE.MathUtils.radToDeg(Math.atan2((radarProbe.x - radarOrigin.x) * camera.aspect, radarProbe.y - radarOrigin.y));
    }
  }
  if ((bearing === null) !== (radarTargetBearing === null)) {
    radarSector.toggleAttribute('hidden', bearing === null);
    sleighProgress.classList.toggle('searching', bearing !== null);
  }
  radarTargetBearing = bearing;
  if (bearing === null) {
    radarBearing = null;
    return;
  }
  const turn = radarBearing === null ? 0 : shortestTurn(radarBearing, bearing);
  const next = radarBearing === null || Math.abs(turn) < .1 || reducedMotion.matches ? bearing
    : ((radarBearing + turn * (1 - Math.exp(-5 * dt)) + 540) % 360) - 180;
  if (next === radarBearing) return;
  radarBearing = next;
  radarSector.setAttribute('transform', `rotate(${next.toFixed(2)} 46 46)`);
}

function currentDistrictScore(completed = false) {
  const district = itinerary[levelIndex];
  const run = isRunner() ? runnerSession.state : null;
  return calculateDistrictScore({
    paceSeconds: districtPaceSeconds(district),
    seconds: run?.elapsed ?? searchTime,
    defeated: run?.cleared ?? geeseDefeated,
    healthLost,
    trafficPassed: run?.passed,
    progress: run ? run.distance / world.runner.length : 0,
    completed,
  });
}

function recordHealthLost(amount) {
  healthLost += amount;
  updateHealth();
  updateScore();
}

function updateScore() {
  const inProgress = playing && foundParts === levelIndex;
  score = Math.max(0, bankedScore + (inProgress ? currentDistrictScore().total : 0) - restartPenalty);
  const text = String(score).padStart(4, '0');
  if (scoreLabel.textContent !== text) scoreLabel.textContent = text;
  const fontSize = `${Math.max(9, Math.min(18, 58 / (text.length * 0.5)))}px`;
  if (scoreLabel.style.fontSize !== fontSize) scoreLabel.style.fontSize = fontSize;
  updateDialLabel();
}

function updateDialLabel() {
  const label = `Score ${score.toLocaleString()}, level progress ${Math.round(levelProgress * 100)} percent, health ${player.hp} of ${player.maxHp}`;
  if (levelDial.getAttribute('aria-label') !== label) levelDial.setAttribute('aria-label', label);
}

function updateBoostHud() {
  const show = playing && !gameInterlude();
  const remaining = [player.powerTimer / POWER_TIME, player.skateTimer / SKATE_TIME];
  for (const [index, boost] of boostHud.entries()) {
    const fraction = show ? remaining[index] : 0;
    const hidden = fraction <= 0;
    if (boost.icon.hasAttribute('hidden') !== hidden) boost.icon.toggleAttribute('hidden', hidden);
    const percent = Math.min(100, Math.ceil(fraction * 100));
    if (!hidden && boost.percent !== percent) {
      boost.percent = percent;
      boost.ring.setAttribute('stroke-dasharray', `${percent} 100`);
    }
  }
}

function collectBoost(kind) {
  if (kind === 'skates') {
    player.skateTimer += SKATE_TIME;
    blip(990, .15);
    return;
  }
  player.powerTimer += POWER_TIME;
  blip(880, .15);
}

function collectMedkit(amount) {
  player.hp = Math.min(player.maxHp, player.hp + amount);
  updateHealth();
  blip(740, .12);
}

function placePlayerAtSpawn(menuPreview = false, spawn = world.spawn) {
  player.x = spawn.x;
  player.z = spawn.z;
  player.heading = spawn.heading ?? Math.PI;
  player.dx = Math.sin(player.heading);
  player.dz = Math.cos(player.heading);
  player.targetHeading = player.heading;
  player.moveX = player.dx;
  player.moveZ = player.dz;
  player.moveSpeed = 0;
  player.turnSpeed = 0;
  player.runTime = 0;
  player.runBlend = 0;
  player.runAngle = 0;
  player.root.rotation.y = player.heading;
  player.root.position.set(player.x, 0, player.z);
  player.body.position.set(0, 0, 0);
  player.body.rotation.set(0, 0, 0);
  if (menuPreview) cameraRig.frameMenu(player.x, player.z);
  else if (isRunner()) cameraRig.frameRunner(0, 0, true, world.runner.raisedHero);
  else cameraRig.frameArena(player.x, player.z, 0, { instant: true });
  animateHero(player.rig, 0, 0);
}

function frameMenuPreview() {
  if ((!showSenatePreview && !debugMaps) || world.id !== 'senate-square') return;
  const wide = canvas.clientWidth >= 900;
  const portrait = canvas.clientHeight > canvas.clientWidth;
  camera.position.set(wide ? -22 : -9, 18, 35);
  camera.lookAt(wide ? -20 : -2, portrait ? -6 : 7, -27);
}

function requestMobileFullscreen() {
  if (!coarsePointer || document.fullscreenElement || document.webkitFullscreenElement) return;
  const request = gameShell.requestFullscreen ?? gameShell.webkitRequestFullscreen;
  if (!request) return;
  try { request.call(gameShell)?.catch(() => {}); }
  catch { /* Some mobile browsers restrict fullscreen to video. */ }
}

function playFromMenu() {
  if (!player.model || !renderingReady || intro || introLoading) return;
  if (introSeen || debugMaps || query.has('map')) {
    startGame();
  } else {
    introSeen = true;
    playIntro();
  }
  // requestFullscreen consumes transient user activation. Start/resume audio
  // first while the menu click still grants it on iOS Safari.
  requestMobileFullscreen();
}

async function prepareTeaser() {
  const { createSleighIntro } = await import('./cinematics/sleigh-intro.js');
  teaserIntro = createSleighIntro(introOverlay, {
    reducedMotion: reducedMotion.matches, heroModel: player.model, sleighParts, teaser: true,
  });
  teaserIntro.resize(viewWidth, viewHeight);
  await teaserIntro.prepare(renderer);
  for (const id of teaserDistricts) {
    const root = world.prepare(id);
    weather.prepareSurfaces(root);
    await prepareScene(renderer, scene, camera, () => {}, { root });
  }
}

function stepPromoTake(step) {
  if (!promoReplay.running) return;
  promoReplay.beforeStep(player, runnerSession.dodge);
  update(step);
  if (promoReplay.take.teaserPart) {
    sleighCache.poseDroppedPart(promoReplay.elapsed, promoReplay.take.teaserPart.drop);
  }
  promoReplay.afterStep(step);
}

function stageTeaserShot({ id, take, lead = 0 }) {
  intro = null;
  player.root.visible = id !== 'geese';
  introOverlay.hidden = id !== 'intro';
  gameShell.classList.toggle('intro-playing', id === 'intro');
  if (take) {
    promoReplay.start(take);
    if (!promoReplay.running) throw new Error(`Could not start ${id}`);
    for (let frame = 0; frame < Math.round(lead * 60); frame++) stepPromoTake(1 / 60);
    return;
  }
  playing = false;
  prepareDebugCutscene();
  stopVictoryCelebration();
  if (id === 'intro') {
    intro = teaserIntro;
    intro.reset();
    intro.resize(viewWidth, viewHeight);
    intro.update(0);
  } else startVictoryDeparture(4.05);
}

async function playIntro() {
  gameAudio.unlock();
  introLoading = true;
  try {
    const { createSleighIntro } = await import('./cinematics/sleigh-intro.js');
    introLoading = false;
    intro = createSleighIntro(introOverlay, {
      reducedMotion: reducedMotion.matches,
      onFlight: gameAudio.droneFlight,
      onImpact: gameAudio.droneHit,
      onBreak: gameAudio.droneBreak,
      heroModel: player.model,
      sleighParts,
    });
    intro.resize(canvas.clientWidth, canvas.clientHeight);
    intro.update(0);
    startScreen.classList.add('hidden');
    introOverlay.hidden = false;
    gameShell.classList.add('intro-playing');
    skipIntro.focus({ preventScroll: true });
    frameClock.reset();
  } catch (error) {
    introLoading = false;
    console.warn('Could not start the sleigh intro:', error);
    finishIntro();
  }
}

function finishIntro() {
  intro?.dispose();
  intro = null;
  introOverlay.hidden = true;
  gameShell.classList.remove('intro-playing');
  if (debugMaps) {
    showDebugPicker('intro');
    return;
  }
  startGame({ transition: true });
}

function startGame({ transition = false } = {}) {
  if (!player.model || !renderingReady) return;
  gameAudio.unlock();
  previewingOutro = false;
  stopVictoryCelebration();
  leaderboard.clearResult();
  playing = false;
  runnerArrival = 0;
  runnerCrash = 0;
  sleighAssembly.clear();
  gameShell.classList.remove('sleigh-assembling');
  mapTransition.cancel(); finishMapTransition();
  bankedScore = 0;
  restartPenalty = 0;
  restartTargetIndex = null;
  updateScore();
  foundParts = 0;
  updateSleighProgress();
  if (transition) transitionToDistrict(0);
  else enterDistrict({ index: 0 });
  playing = true;
  touchControls.setEnabled(!promoReplay && !mapTransition.active);
  startScreen.classList.add('hidden');
  leaderboardScreen.classList.add('hidden');
  keys.clear();
  if (!promoReplay) canvas.focus({ preventScroll: true });
  syncMouseAim();
}

function restartDistrict(index = restartTargetIndex ?? levelIndex) {
  if (!player.model || !renderingReady) return;
  stopVictoryCelebration();
  leaderboard.clearResult();
  restartPenalty += RESTART_PENALTY;
  playing = false;
  runnerArrival = 0;
  runnerCrash = 0;
  sleighAssembly.clear();
  gameShell.classList.remove('sleigh-assembling');
  mapTransition.cancel(); finishMapTransition();
  enterDistrict({ index });
  playing = true;
  touchControls.setEnabled(true);
  leaderboardScreen.classList.add('hidden');
  keys.clear();
  canvas.focus({ preventScroll: true });
  updateScore();
  syncMouseAim();
}

function clearArena() {
  resetInput();
  stream.clear();
  seagulls.clear();
  biteEffects.clear();
  medkits.clear();
  player.tapTimer = 0;
  player.powerTimer = 0;
  player.skateTimer = 0;
  player.skateBlend = 0;
  arenaBoosts.clear();
  sleighCache.clear();
  runnerReward.clear();
  arenaCameos.clear();
  for (const enemy of enemies) if (enemy.alive) disposeEnemy(enemy);
  effects.clear();
  dusterExplosion.clear();
  enemies.length = 0;
  arenaActors.length = 0;
}

function stopVictoryCelebration() {
  victoryFlight.clear();
  gameShell.classList.remove('victory-flight');
  leaderboardScreen.classList.remove('victory-result');
}

function prepareDebugCutscene() {
  playing = false;
  runnerArrival = runnerCrash = 0;
  mapTransition.cancel();
  finishMapTransition();
  sleighAssembly.clear();
  gameShell.classList.remove('sleigh-assembling');
  clearArena();
}

function showDebugPicker(previousEntry) {
  previewingOutro = false;
  stopVictoryCelebration();
  leaderboardScreen.classList.add('hidden');
  world.activate('senate-square');
  world.reset();
  setDistrictWeather();
  placePlayerAtSpawn(true);
  frameMenuPreview();
  syncLevelUI();
  startScreen.classList.remove('hidden');
  startScreen.querySelector(`[data-debug-map="${previousEntry}"]`).focus();
}

function startVictoryDeparture(startAt = 0) {
  clearArena();
  world.activate('senate-square');
  world.reset();
  weather.enter('celebration', world.root);
  placePlayerAtSpawn();
  syncLevelUI();
  gameShell.classList.add('victory-flight');
  victoryFlight.start(player, reducedMotion.matches, gameAudio.whoosh, startAt);
}

function showVictoryPreview() {
  gameAudio.unlock();
  previewingOutro = true;
  stopVictoryCelebration();
  leaderboard.clearResult();
  leaderboardScreen.classList.add('hidden');
  bankedScore = 1797;
  foundParts = itinerary.length;
  levelIndex = itinerary.length - 1;
  updateSleighProgress();
  updateScore();
  startScreen.classList.add('hidden');
  gameShell.classList.add('sleigh-assembling');
  sleighAssembly.start(foundParts - 1, reducedMotion.matches, null, gameAudio.fanfare);
}

function showFinalLeaderboard(title = 'HIGH SCORES') {
  const heading = document.querySelector('#final-leaderboard-title');
  heading.textContent = title;
  leaderboardScore.textContent = score.toLocaleString();
  leaderboardScreen.classList.remove('hidden');
  leaderboardScreen.classList.toggle('victory-result', victoryFlight.visible);
  if (!shareScoreButton.disabled) scoreSharing.prepareScore();
  leaderboard.refresh();
  heading.focus({ preventScroll: true });
}

function endGame(won = false, { crashed = false } = {}) {
  if (promoReplay) {
    promoReplay.finish(crashed ? 'Take ended at a collision' : 'Take ended early');
    return;
  }
  stopVictoryCelebration();
  updateScore();
  playing = false;
  syncMouseAim();
  touchControls.setEnabled(false);
  stream.clear();
  seagulls.clear();
  player.tapTimer = 0;
  player.moveSpeed = 0;
  player.turnSpeed = 0;
  player.model.material.opacity = 1;
  player.model.material.transparent = false;
  restartTargetIndex = won ? null : levelIndex;
  restartButton.textContent = won ? (previewingOutro ? 'REPLAY FINALE' : 'RESTART GAME') : 'RESTART LEVEL';
  restartPenaltyLabel.textContent = `−${RESTART_PENALTY} SCORE`;
  restartPenaltyLabel.hidden = won;
  resetCampaignButton.hidden = won && !(debugMaps && previewingOutro);
  resetCampaignButton.textContent = previewingOutro ? 'DEBUG MAPS' : 'RESTART GAME';
  shareScoreButton.disabled = debugMaps && previewingOutro;
  if (!previewingOutro) leaderboard.submit(score, levelIndex + 1);
  if (won) startVictoryDeparture();
  else showFinalLeaderboard(crashed ? 'CRASHED' : 'WASTED');
  blip(won ? 1046 : 80, .25);
  keys.clear();
}

let viewWidth = 0, viewHeight = 0;
function resize() {
  const width = viewWidth = canvas.clientWidth;
  const height = viewHeight = canvas.clientHeight;
  renderer.setSize(width, height, false);
  cameraRig.resize(width, height, window.matchMedia('(pointer: coarse)').matches);
  radarSleigh?.resize();
  if (!playing && !startScreen.classList.contains('hidden')) frameMenuPreview();
  sleighAssembly.resize(width, height);
  victoryFlight.resize(width, height, renderer.getPixelRatio());
  intro?.resize(width, height);
}

function updateSprayReticle() {
  const visible = !promoReplay && playing && mouseSupported && !usingTouchControls && !pauseDialog.open
    && !gameInterlude() && mouseAim.overPlayfield;
  if (visible === sprayReticle.hasAttribute('hidden')) {
    sprayReticle.toggleAttribute('hidden', !visible);
    gameShell.classList.toggle('reticle-active', visible);
  }
  if (!visible) return;
  sprayReticle.style.left = `${mouseAim.position.x * 100}%`;
  sprayReticle.style.top = `${mouseAim.position.y * 100}%`;
  const charge = Math.round(sprayCharge * 100);
  if (charge !== shownReticleCharge) {
    reticleCharge.setAttribute('stroke-dasharray', `${charge} 100`);
    shownReticleCharge = charge;
  }
}

function animate(now) {
  requestAnimationFrame(animate);
  if (document.hidden || !renderingReady) {
    gameAudio.update({ playing: false });
    frameClock.reset();
    return;
  }
  const dt = promoTeaser ? promoTeaser.advance(step => {
    if (intro || victoryFlight.visible) update(step);
    else stepPromoTake(step);
  }) : frameClock.advance(now, step => {
    if (promoReplay) stepPromoTake(step);
    else update(step);
    return !pauseDialog.open && renderingReady && (!promoReplay || promoReplay.running);
  });
  if (!renderingReady) return;
  const view = promoReplay?.frame(player, camera.aspect) ?? camera;
  updateSprayReticle();
  const skating = !isRunner() && player.skateBlend > .3;
  gameAudio.update({
    playing: playing && !pauseDialog.open && !gameInterlude() && (!promoReplay || promoReplay.running),
    cinematic: !pauseDialog.open && (!!intro || victoryFlight.active),
    moving: Math.abs(player.moveSpeed) > .35,
    skating,
    phase: player.runTime * (skating ? .32 : 1),
  });
  if (isRunner()) runnerSession.present(view.position);
  if (!pauseDialog.open && !gameInterlude() && !victoryFlight.visible) weather.update(dt, isRunner() ? runnerSession.state.distance : 0);
  if (player.model && !sleighAssembly.active && !intro && !victoryFlight.visible) world.updateVisibility(view, player.root, HERO_HEIGHT, dt);
  if (radarSleigh) {
    updateSleighRadar(dt);
    radarSleigh.update(dt, playing && !pauseDialog.open && !gameInterlude());
  }
  stream.present();
  if (intro) intro.render(renderer);
  else if (sleighAssembly.active) sleighAssembly.render(renderer);
  else if (victoryFlight.visible) renderer.render(scene, victoryFlight.camera);
  else if (mapTransition.active) {
    transitionRenderer.render(scene, camera, mapTransition.progress, reducedMotion.matches);
  } else renderer.render(scene, view);
  updateBoostHud();
  updateCameoSpeech();
}

function beginSpray(mouse = false) {
  if (gameInterlude()) return;
  player.tapTimer = 0.075;
  player.mouseTap = mouse;
  stream.resetPressure();
  sprayCharge = 0;
}

function resetInput() {
  mouseInput?.reset();
  runnerInput.reset();
  runnerSession.resetInput();
  mouseAim?.resetSteering();
  keys.clear();
  touchControls.reset();
  sprayButton.classList.remove('auto-aim');
  sprayCharge = 0;
  player.tapTimer = 0;
  player.mouseTap = false;
  player.moveSpeed = 0;
  player.turnSpeed = 0;
  player.targetHeading = player.heading;
  player.moveX = Math.sin(player.heading);
  player.moveZ = Math.cos(player.heading);
}

function pauseGame() {
  if (promoReplay || !playing || pauseDialog.open || runnerCrash > 0) return;
  resetInput();
  pauseDialog.showModal();
  syncMouseAim();
}
document.querySelector('#pause-game').addEventListener('click', pauseGame);
pauseDialog.addEventListener('close', () => {
  frameClock.reset();
  resetInput();
  if (playing) canvas.focus({ preventScroll: true });
  syncMouseAim();
});
pauseDialog.querySelector('form').addEventListener('submit', event => {
  event.preventDefault();
  pauseDialog.close();
});

window.addEventListener('keydown', (event) => {
  if (promoReplay) {
    if (event.code === 'Escape' && !event.repeat) promoReplay.togglePanel();
    return;
  }
  if (intro) {
    if (event.code === 'Escape') {
      event.preventDefault();
      finishIntro();
    }
    return;
  }
  if (event.code === 'Escape' && playing) {
    event.preventDefault();
    if (!event.repeat) {
      if (pauseDialog.open) pauseDialog.close();
      else pauseGame();
    }
    return;
  }
  if (pauseDialog.open) return;
  if (gameInterlude()) {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
    return;
  }
  if (playing && isRunner() && RUNNER_DODGE_KEYS.includes(event.code)) {
    event.preventDefault();
    if (!event.repeat) runnerSession.dodge(event.code === 'ArrowLeft' || event.code === 'KeyA' ? -1 : 1);
    return;
  }
  if (event.target instanceof Element && event.target.closest('select, input')) return;
  if (!playing && event.target instanceof Element && event.target.closest('button, a')) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  const movementKey = MOVE_KEYS.includes(event.code);
  if (TURN_KEYS.includes(event.code) && !event.repeat) mouseAim.yieldToKeyboard();
  if (usingTouchControls && (movementKey || event.code === 'KeyE')) {
    usingTouchControls = false;
    syncMouseAim();
  }
  keys.add(event.code);
  if (event.code === 'Space' && !event.repeat && playing) beginSpray();
  if (event.code === 'Enter' && !playing && !startScreen.classList.contains('hidden')) playFromMenu();
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => { resetInput(); if (playing) pauseGame(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    gameAudio.update({ playing: false });
    resetInput();
    if (playing) pauseGame();
  }
});
window.addEventListener('resize', resize);
const mouseInput = promoReplay ? null : bindGameInput({
  canvas,
  movementZone: document.querySelector('#joystick-zone'),
  movementHandle: document.querySelector('.joystick-hint'),
  sprayZone,
  canInteract: () => playing && !pauseDialog.open && !gameInterlude(),
  setFiring(firing) {
    if (firing) keys.add('Fire');
    else keys.delete('Fire');
  },
  beginSpray,
  pointMouseAim: mouseAim.point,
});
startButton.addEventListener('click', playFromMenu);
skipIntro.addEventListener('click', () => {
  if (intro) finishIntro();
});
startOver.addEventListener('click', () => {
  if (!playing || !renderingReady) return;
  pauseDialog.close();
  startGame({ transition: true });
});
restartButton.addEventListener('click', () => {
  if (previewingOutro) showVictoryPreview();
  else if (restartTargetIndex !== null) restartDistrict(restartTargetIndex);
  else startGame();
});
resetCampaignButton.addEventListener('click', () => {
  if (previewingOutro) showDebugPicker('outro');
  else startGame({ transition: true });
});
function syncSound() {
  gameAudio.setEnabled(soundEnabled && !promoTeaser);
  for (const button of soundButtons) {
    button.setAttribute('aria-pressed', String(soundEnabled));
    button.setAttribute('aria-label', soundEnabled ? 'Mute sound' : 'Enable sound');
    button.title = soundEnabled ? 'Mute sound' : 'Enable sound';
    button.querySelector('use').setAttribute('href', soundEnabled ? '#speaker-on' : '#speaker-off');
  }
}

for (const button of soundButtons) {
  button.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    if (!coarsePointer) {
      try { localStorage.setItem('golden-blast-sound', String(soundEnabled)); } catch { /* Storage is optional. */ }
    }
    syncSound();
    if (soundEnabled) gameAudio.unlock();
  });
}

syncSound();
syncMouseAim();
syncLevelUI();
resize();
loadModels();
requestAnimationFrame(animate);
