const LEFT_BUTTON = 1;

export function bindGameInput({ canvas, movementZone, movementHandle, sprayZone, canInteract, setFiring, beginSpray, pointMouseAim }) {
  let firing = false;

  function focusGame() {
    if (canInteract()) canvas.focus({ preventScroll: true });
  }

  function onPlayfield(event) {
    if (event.target === canvas || event.target === sprayZone) return true;
    if (event.target !== movementZone) return false;
    const handle = movementHandle?.getBoundingClientRect();
    return !handle || event.clientX < handle.left || event.clientX > handle.right || event.clientY < handle.top || event.clientY > handle.bottom;
  }

  function reset() {
    if (!firing) return;
    firing = false;
    setFiring(false);
  }

  window.addEventListener('pointerdown', event => {
    focusGame();
    if (firing || event.pointerType !== 'mouse' || event.button !== 0 || !canInteract() || !onPlayfield(event)) return;
    event.preventDefault();
    // The transparent joystick zone covers part of the playfield.
    if (event.target === movementZone) event.stopPropagation();
    firing = true;
    pointMouseAim(event);
    setFiring(true);
    beginSpray(true);
  }, true);
  window.addEventListener('focus', focusGame);
  window.addEventListener('pointermove', event => {
    if (firing && event.pointerType === 'mouse' && (!(event.buttons & LEFT_BUTTON) || !canInteract())) reset();
  });
  window.addEventListener('contextmenu', event => {
    if (canInteract() && onPlayfield(event)) event.preventDefault();
  });
  for (const name of ['pointerup', 'pointercancel']) {
    window.addEventListener(name, event => {
      if (event.pointerType === 'mouse' && (name === 'pointercancel' || !(event.buttons & LEFT_BUTTON))) reset();
    });
  }
  canvas.addEventListener('lostpointercapture', event => {
    if (event.pointerType === 'mouse') reset();
  });
  window.addEventListener('pointerout', event => {
    if (event.pointerType === 'mouse' && !event.relatedTarget) reset();
  });
  window.addEventListener('blur', reset);
  return { reset };
}
