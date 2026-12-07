import { PROMO_COUNTERATTACKS } from './promo-counterattacks.js';
import { PROMO_TAKES } from './promo-takes.js';

const harbor = PROMO_TAKES.find(take => take.id === 'harbor');
const senate = PROMO_COUNTERATTACKS.find(take => take.id === 'senate-counter');
const station = PROMO_COUNTERATTACKS.find(take => take.id === 'station-counter');
const aleksi = PROMO_TAKES.find(take => take.id === 'aleksi');
const part = { x: -2, z: 5 };
const partView = [[1.8, 1.45, 4.7], [1.32, 2.2, 4.65], [0, .6, -.35], 57];
const chaseView = [[-1.6, 4.4, 7.8], [-2.4, 4.1, 7.7], [1.9, 1, -1.2], 58];
const senateChargeView = [[4.8, 3.9, 6.8], [3.7, 4.15, 7.55], [-1.65, 1.35, -1.85], 59];
const stationCounterView = [[-.8, 4.1, 8.35], [1.65, 4.6, 9.2], [1.8, 1.25, -1.0], 58];
const senateFight = {
  ...senate,
  arena: {
    ...senate.arena,
    footwork: [[0, .64, -.12], [.55, .06, -.24], [1.43, .04, .27], [2.08, .14, .56],
      [2.64, .48, .16], [3.3, .24, -.51], [4, .58, -.13], [4.72, .87, .1], [6.45, .82, -.1]],
  },
  teaserView: senateChargeView,
};
const stationFight = {
  ...station,
  arena: {
    ...station.arena,
    fightUntil: 3.24,
    footwork: [[0, .75, .12], [.52, .25, .08], [1.22, .02, -.04], [1.84, .21, -.49],
      [2.46, .39, .15], [2.86, .51, -.21], [3.24, .69, -.08]],
  },
  teaserView: stationCounterView,
};
const partFall = {
  ...harbor, id: 'teaser-goose-guard', weather: 'celebration', duration: 3.2,
  arena: {
    start: [part.x, part.z], finish: [part.x + 1, part.z],
    geese: [[-1.45, 1.65, .25], [2.5, 1.35, .9], [2.75, -.3, 1.35]],
    fightAt: Infinity, footwork: [[0, 0, 0]],
  },
  teaserPart: { point: part, drop: true },
  teaserView: partView,
};
const harborRun = {
  ...harbor, id: 'teaser-harbor-arrival', weather: 'celebration', duration: 2.7,
  arena: {
    path: [[-8.6, 7.6], [-5.7, 6.45], [part.x, part.z]],
    geese: [[2.3, -3.1, 5]],
  },
  teaserPart: { point: part },
  teaserView: chaseView,
};

const shots = [
  { id: 'intro', at: 0 },
  { id: 'geese', at: 630, take: partFall },
  { id: 'senate', at: 810, lead: 1.05, take: senateFight },
  { id: 'aleksi', at: 1050, lead: 2.75, take: { ...aleksi, teaserView: aleksi.cut[1] } },
  { id: 'station', at: 1170, lead: .43, take: stationFight },
  { id: 'harbor', at: 1410, take: harborRun },
  { id: 'outro', at: 1560 },
];
const subtitles = [
  [109, 282, 'Santa was right on schedule.'],
  [465, 614, 'The first piece was within reach.'],
  [663, 801, 'But the geese got there first.'],
  [823, 1031, 'Time to be good, Bad Bad Boy.'],
];
const openingLocation = 'Helsinki, Christmas Eve';
const locationStart = 24, locationEnd = 165, framesPerLetter = 3;
const frameLength = 1 / 60;
const end = 1800;
const soundtrack = '/debug/promo-teaser.mp3';
export const teaserDistricts = [...new Set(shots.filter(shot => shot.take).map(shot => shot.take.map))];

export function createPromoTeaser(shell, { onShot, onStop }) {
  const overlay = document.createElement('section');
  overlay.className = 'promo-teaser-overlay';
  overlay.setAttribute('aria-label', 'Piss Deal trailer');
  overlay.innerHTML = `
    <p class="promo-teaser-location" role="img" aria-label="${openingLocation}" hidden></p>
    <p class="promo-teaser-caption" hidden></p>
    <div class="promo-teaser-end" hidden>
      <h1>Piss <strong>Deal</strong></h1>
      <a href="https://piss-deal.online/">
        <span class="promo-teaser-cta">Help Santa!</span>
        <span class="promo-teaser-address">piss-deal.online</span>
      </a>
    </div>
    <div class="promo-teaser-controls">
      <button type="button" disabled>Loading teaser…</button>
      <a href="?promo">Promo replays</a>
    </div>`;
  shell.classList.add('promo-mode', 'promo-teaser');
  shell.append(overlay);
  const locationLabel = overlay.querySelector('.promo-teaser-location');
  const caption = overlay.querySelector('.promo-teaser-caption');
  const closing = overlay.querySelector('.promo-teaser-end');
  const controls = overlay.querySelector('.promo-teaser-controls');
  const button = controls.querySelector('button');
  const audio = new Audio(soundtrack);
  audio.preload = 'auto';
  let frame = 0, shot = 0, active = false;

  function stop(state, label) {
    active = false;
    audio.pause();
    shell.dataset.teaserState = state;
    controls.hidden = false;
    button.textContent = label;
    onStop();
  }

  async function play() {
    if (active) return;
    frame = shot = 0;
    active = true;
    shell.dataset.teaserState = 'playing';
    controls.hidden = true;
    locationLabel.hidden = true;
    closing.hidden = true;
    audio.currentTime = 0;
    try {
      onShot(shots[0]);
      await audio.play();
    } catch (error) {
      console.error('Could not play the teaser:', error);
      stop('error', 'Retry teaser');
    }
  }
  button.addEventListener('click', play);
  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (document.hidden) audio.pause();
    else audio.play().catch(() => stop('error', 'Replay teaser'));
  });
  shell.dataset.teaserState = 'loading';

  return {
    ready() {
      shell.dataset.teaserState = 'ready';
      button.textContent = 'Play teaser';
      button.disabled = false;
    },
    loadFailed() { button.textContent = 'Could not load the teaser'; },
    advance(simulate) {
      if (!active || audio.paused && !audio.ended) return 0;
      const target = audio.ended ? end : Math.min(end, Math.floor(audio.currentTime * 60));
      let stepped = 0;
      try {
        while (frame < target && stepped < 18) {
          if (frame === shots[shot + 1]?.at) onShot(shots[++shot]);
          simulate(frameLength);
          frame++;
          stepped++;
        }
      } catch (error) {
        console.error('Could not stage a teaser scene:', error);
        stop('error', 'Replay teaser');
      }
      const id = shell.dataset.teaserShot = shots[shot].id;
      overlay.dataset.teaserShot = id;
      const locationFrame = frame - locationStart;
      locationLabel.hidden = frame < locationStart || frame >= locationEnd;
      if (!locationLabel.hidden) {
        const letters = openingLocation.slice(0, 1 + Math.floor(locationFrame / framesPerLetter));
        if (locationLabel.textContent !== letters) locationLabel.textContent = letters;
      }
      const text = subtitles.find(([from, to]) => frame >= from && frame < to)?.[2] ?? '';
      if (caption.textContent !== text) caption.textContent = text;
      caption.hidden = !text;
      closing.hidden = id !== 'outro';
      if (frame >= end) stop('finished', 'Replay teaser');
      return stepped * frameLength;
    },
  };
}
