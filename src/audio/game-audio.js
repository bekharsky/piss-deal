import { Howl, Howler } from 'howler';

const CLIPS = {
  gooseHiss: new URL('../../assets/audio/goose-hiss.mp3', import.meta.url),
  gooseAttack: new URL('../../assets/audio/goose-attack.mp3', import.meta.url),
  gullAttack: new URL('../../assets/audio/gull-attack.mp3', import.meta.url),
  gullFlight: new URL('../../assets/audio/gull-flight.mp3', import.meta.url),
  babble: new URL('../../assets/audio/cameo-babble.mp3', import.meta.url),
  mumble: new URL('../../assets/audio/cameo-mumble.mp3', import.meta.url),
  music: new URL('../../assets/audio/run-amok.mp3', import.meta.url),
  introMusic: new URL('../../assets/audio/intro-music.mp3', import.meta.url),
  droneFlight: new URL('../../assets/audio/drone-flight.mp3', import.meta.url),
  droneHit: new URL('../../assets/audio/drone-hit.mp3', import.meta.url),
  droneBreak: new URL('../../assets/audio/drone-break.mp3', import.meta.url),
  gong: new URL('../../assets/audio/gong.mp3', import.meta.url),
  fanfare: new URL('../../assets/audio/fanfare.mp3', import.meta.url),
  whoosh: new URL('../../assets/audio/whoosh.mp3', import.meta.url),
};
const MUSIC_VOLUME = { music: .57, introMusic: .49 };
const MUSIC_FADE_IN = .2;
const VOICE_GAIN = .46;
const LOOP_CUES = new Set(['music', 'introMusic']);

export function createGameAudio() {
  let context, master, music, noise;
  let enabled = false;
  let musicSource, musicFade, musicTrack, musicOffset = 0, musicStart = 0;
  let rotor, duckUntil = 0, pendingFanfareUntil = 0;
  let nextStep = 0, lastFoot = -1, nextHiss = 0, nextHonk = 0, nextGull = 0, nextVoice = 0;
  let jetGain, spraying = false;
  let soundLoading = false, musicLoading = false;
  const clips = {};
  const soundClips = {};

  Howler.autoUnlock = true;
  Howler.volume(.8);
  for (const [cue, url] of Object.entries(CLIPS)) {
    if (LOOP_CUES.has(cue)) continue;
    soundClips[cue] = new Howl({ src: [url.href], format: ['mp3'], preload: false });
  }

  function initializeContext() {
    if (!Howler.ctx || !Howler.masterGain) return false;
    if (context === Howler.ctx) return true;
    context = Howler.ctx;
    master = context.createGain();
    master.gain.value = 1;
    master.connect(Howler.masterGain);
    music = context.createGain();
    music.connect(master);
    noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    return true;
  }

  function unlock() {
    if (!enabled) return;
    if (!initializeContext()) return;
    if (!soundLoading) {
      soundLoading = true;
      for (const howl of Object.values(soundClips)) howl.load();
    }
    if (!musicLoading) {
      musicLoading = true;
      for (const [cue, url] of Object.entries(CLIPS)) {
        if (!LOOP_CUES.has(cue)) continue;
        fetch(url).then(response => {
          if (!response.ok) throw new Error('Audio clip unavailable');
          return response.arrayBuffer();
        }).then(bytes => context.decodeAudioData(bytes)).then(buffer => { clips[cue] = buffer; }).catch(() => {});
      }
    }
    if (context.state === 'suspended' || context.state === 'interrupted') context.resume().catch(() => {});
  }

  const ready = () => enabled && context?.state === 'running';

  function envelope(source, start, duration, volume, destination) {
    const gain = context.createGain();
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.linearRampToValueAtTime(volume, start + .012);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    source.connect(gain).connect(destination);
  }

  function filter(source, type, hz, q = .8) {
    const node = context.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    source.connect(node);
    return node;
  }

  function tone(begin, end, start, duration, volume) {
    const oscillator = context.createOscillator();
    oscillator.frequency.setValueAtTime(begin, start);
    if (end !== begin) oscillator.frequency.exponentialRampToValueAtTime(end, start + duration);
    envelope(oscillator, start, duration, volume, master);
    oscillator.start(start);
    oscillator.stop(start + duration);
  }

  function brush(hz, duration, volume) {
    const start = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = noise;
    envelope(filter(source, 'bandpass', hz), start, duration, volume, master);
    source.start(start, Math.random() * .8);
    source.stop(start + duration);
  }

  function setEnabled(value) {
    enabled = value;
    if (!value) pendingFanfareUntil = 0;
    Howler.mute(!value);
    if (!value) {
      setSpraying(false);
      setMusic(null);
      stopDrone();
    }
  }

  function setSpraying(value) {
    const active = value && ready();
    if (spraying === active) return;
    spraying = active;
    if (active && !jetGain) {
      const source = context.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      jetGain = context.createGain();
      jetGain.gain.value = 0;
      filter(source, 'bandpass', 1120, .65).connect(jetGain).connect(master);
      source.start();
    }
    jetGain?.gain.setTargetAtTime(active ? .15 : 0, context.currentTime, active ? .06 : .045);
  }

  function setMusic(track) {
    if (!context || track === musicTrack) return;
    const now = context.currentTime;
    if (musicSource) {
      if (musicTrack === 'music') {
        musicOffset = (musicOffset + now - musicStart) % musicSource.buffer.duration;
      }
      const fadeLevel = MUSIC_VOLUME[musicTrack] * Math.min(1, (now - musicStart) / MUSIC_FADE_IN);
      musicFade.gain.cancelScheduledValues(now);
      musicFade.gain.setValueAtTime(fadeLevel, now);
      musicFade.gain.linearRampToValueAtTime(0, now + .14);
      musicSource.stop(now + .15);
      musicSource = null;
      musicTrack = null;
    }
    const buffer = clips[track];
    if (!buffer) return;
    musicTrack = track;
    musicStart = now;
    musicSource = context.createBufferSource();
    musicSource.buffer = buffer;
    musicSource.loop = true;
    musicFade = context.createGain();
    musicFade.gain.setValueAtTime(0, now);
    musicFade.gain.linearRampToValueAtTime(MUSIC_VOLUME[track], now + MUSIC_FADE_IN);
    musicSource.connect(musicFade).connect(music);
    musicSource.start(now, track === 'music' ? musicOffset : 0);
  }

  function update({ playing, cinematic = false, moving = false, phase = 0, skating = false }) {
    const active = !!(playing && ready());
    setMusic(ready() && cinematic ? 'introMusic' : active ? 'music' : null);
    if (!cinematic) stopDrone();
    if (pendingFanfareUntil) {
      if (performance.now() > pendingFanfareUntil || playFanfare()) pendingFanfareUntil = 0;
    }
    if (!active) {
      lastFoot = -1;
      setSpraying(false);
      return;
    }
    const now = context.currentTime, foot = Math.floor(phase / Math.PI);
    if (moving && foot !== lastFoot && now >= nextStep) {
      brush(skating ? 930 : 465, skating ? .09 : .105, skating ? .020 : .033);
      if (!skating) tone(103, 62, now, .1, .019);
      nextStep = now + (skating ? .29 : .19);
    }
    lastFoot = moving ? foot : -1;
  }

  function playClip(cue, volume, rate = 1) {
    const howl = soundClips[cue];
    if (!howl || howl.state() !== 'loaded') return null;
    const id = howl.play();
    if (typeof id !== 'number') return null;
    howl.rate(rate, id);
    howl.volume(volume, id);
    return { howl, id };
  }

  function duckMusic(duration) {
    const now = context.currentTime;
    duckUntil = Math.max(duckUntil, now + duration);
    music.gain.cancelScheduledValues(now);
    music.gain.setTargetAtTime(.45, now, .025);
    music.gain.setTargetAtTime(1, duckUntil, .18);
  }

  function stopDrone() {
    if (!rotor) return;
    rotor.howl.stop(rotor.id);
    rotor = null;
  }

  function droneFlight() {
    if (!ready()) return;
    const source = playClip('droneFlight', .64);
    if (!source) return;
    rotor = source;
    source.howl.once('end', () => { if (rotor === source) rotor = null; }, source.id);
  }

  function droneHit() {
    stopDrone();
    if (ready() && playClip('droneHit', 1)) duckMusic(.7);
  }

  function droneBreak() {
    if (ready() && playClip('droneBreak', .92)) duckMusic(.9);
  }

  function partFound() {
    if (ready() && playClip('gong', .86)) duckMusic(.6);
  }

  function playFanfare() {
    if (!ready() || !playClip('fanfare', 1.08)) return false;
    duckMusic(1.7);
    return true;
  }

  function fanfare() {
    // Directly opening the outro can beat AudioContext resume or clip decoding.
    pendingFanfareUntil = enabled && !playFanfare() ? performance.now() + 700 : 0;
  }

  function whoosh() {
    if (ready() && playClip('whoosh', .93)) duckMusic(1.5);
  }

  function gooseHiss(distance) {
    if (!ready() || context.currentTime < nextHiss) return;
    const gain = .40 - Math.min(.13, distance * .012);
    if (playClip('gooseHiss', gain, .96 + Math.random() * .10)) {
      nextHiss = context.currentTime + .85;
    }
  }

  function gooseAttack() {
    if (!ready() || context.currentTime < nextHonk) return;
    if (playClip('gooseAttack', .36, .98 + Math.random() * .08)) {
      nextHonk = context.currentTime + .4;
    }
  }

  function gull(cue) {
    if (!ready()) return;
    const now = context.currentTime, attack = cue === 'attack' || cue === 'tram';
    if (!attack && (now < nextGull || Math.random() > .5)) return;
    if (playClip(attack ? 'gullAttack' : 'gullFlight', attack ? .62 : .52, cue === 'tram' ? 1 : .95 + Math.random() * .14)) {
      nextGull = now + 1.5;
      if (attack) duckMusic(.65);
    }
  }

  function chatter(voice) {
    if (!ready() || context.currentTime < nextVoice) return;
    const isFemale = voice % 2 ===0;
    const buffer = clips[isFemale ? 'babble' : 'mumble'];
    if (!buffer) return false;
    const source = context.createBufferSource(), gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = isFemale ?1.25 + (voice % 3) * .05 : .82 + (voice % 3) * .04;
    gain.gain.value = VOICE_GAIN;
    source.connect(gain).connect(master);
    source.start();
    nextVoice = context.currentTime +1.15;
    duckMusic(.85);
    return true;
  }

  function blip(hz, duration) {
    if (ready()) tone(hz, hz, context.currentTime, duration, .053);
  }

  return { setEnabled, unlock, setSpraying, update, gooseHiss, gooseAttack, gull, chatter, blip, droneFlight, droneHit, droneBreak, partFound, fanfare, whoosh };
}
