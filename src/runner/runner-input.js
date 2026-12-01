export function bindRunnerInput({ canvas, canInteract, dodge }) {
  let swipe = null;
  canvas.addEventListener('pointerdown', event => {
    if (!canInteract() || event.button !== 0 || event.pointerType === 'mouse') return;
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, used: false };
    canvas.focus({ preventScroll: true });
    try { canvas.setPointerCapture(event.pointerId); } catch { /* Capture is optional in embedded browsers. */ }
  });
  canvas.addEventListener('pointermove', event => {
    if (!canInteract() || !swipe || swipe.id !== event.pointerId || swipe.used) return;
    const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
    if (Math.abs(dx) < 32 || Math.abs(dx) < Math.abs(dy)) return;
    swipe.used = true; dodge(Math.sign(dx));
  });
  const reset = () => { swipe = null; };
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(name, reset);
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', reset);
  return { reset };
}

// A horizontal stick steps through lanes while held; neutral/reversal reacts
// immediately. Timing is simulation based, so pause cannot queue up lane changes.
export function createLaneSteering(dodge) {
  let direction = 0, repeat = 0;
  return {
    reset() { direction = 0; repeat = 0; },
    update(axis, dt) {
      const next = Math.abs(axis) > .25 ? Math.sign(axis) : 0;
      if (next !== direction) { direction = next; repeat = 0; }
      if (!direction) return;
      repeat -= dt;
      if (repeat <= 0) { dodge(direction); repeat = .28; }
    },
  };
}

export const RUNNER_AIM_LIMIT = Math.PI / 4;

// The runner keeps travelling straight while the upper body and spray turn
// toward the pointer or the right stick. Clamp the offset so the hero never
// looks backwards on a track.
export function runnerAimTarget({ mouseAiming = false, mouseX = .5, stickX = 0, firing = false } = {}) {
  const axis = mouseAiming ? (mouseX - .5) * 2 : firing ? stickX : 0;
  return Math.max(-1, Math.min(1, axis)) * RUNNER_AIM_LIMIT;
}

// Both runner maps use the vertical stick axis for speed. Keyboard input takes
// precedence so opposite held keys cancel rather than exposing stale touch input.
export function runnerThrottle(keys, stickZ = 0) {
  const up = keys.has('ArrowUp') || keys.has('KeyW'), down = keys.has('ArrowDown') || keys.has('KeyS');
  if (up || down) return Number(up) - Number(down);
  return Math.abs(stickZ) > .12 ? Math.max(-1, Math.min(1, -stickZ)) : 0;
}
