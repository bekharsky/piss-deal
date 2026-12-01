// Each control owns its pointer so moving and spraying work with two thumbs.
export function createTouchControls({ zone, stick, thumb, fireZone, fireButton, fireHome, onFireStart, onInput = () => {} }) {
  const radius = 44;
  const deadzone = 0.1;
  const input = { x: 0, z: 0, aimHeading: null, aimX: 0, aimY: 0, firing: false };
  let enabled = false;
  let movePointer = null, firePointer = null;
  let originX = 0, originY = 0;
  let homeX = 0, homeY = 0, aimX = 0, aimY = 0;

  function resetMove() {
    const pointer = movePointer;
    movePointer = null;
    input.x = input.z = 0;
    stick.hidden = true;
    thumb.style.transform = '';
    zone.classList.remove('engaged');
    if (pointer !== null && zone.hasPointerCapture(pointer)) zone.releasePointerCapture(pointer);
  }

  function drawFire(x, y) {
    fireButton.style.setProperty('--fire-offset-x', `${x - homeX}px`);
    fireButton.style.setProperty('--fire-offset-y', `${y - homeY}px`);
  }

  function resetFire(immediate = false) {
    const pointer = firePointer;
    firePointer = null;
    input.firing = false;
    input.aimHeading = null;
    input.aimX = 0;
    input.aimY = 0;
    fireButton.classList.toggle('returning', !immediate);
    drawFire(homeX, homeY);
    fireButton.classList.remove('pressed');
    if (pointer !== null && fireZone.hasPointerCapture(pointer)) fireZone.releasePointerCapture(pointer);
  }

  function reset() {
    resetMove();
    resetFire(true);
  }

  function move(event) {
    if (event.pointerId !== movePointer) return;
    event.preventDefault();
    let dx = event.clientX - originX, dy = event.clientY - originY;
    const distance = Math.hypot(dx, dy);
    if (distance > radius) {
      // Keep a stable centre for the whole gesture, like a physical stick.
      // The thumb is clamped; long drags cannot move the neutral point.
      dx *= radius / distance;
      dy *= radius / distance;
    }
    const length = Math.min(distance, radius);
    const deflection = Math.max(0, (length / radius - deadzone) / (1 - deadzone));
    const strength = deflection;
    input.x = length ? dx / length * strength : 0;
    input.z = length ? dy / length * strength : 0;
    thumb.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  zone.addEventListener('pointerdown', event => {
    if (!enabled || movePointer !== null || event.button !== 0) return;
    event.preventDefault();
    movePointer = event.pointerId;
    // Anchor each gesture where the finger lands so its starting position is neutral.
    originX = event.clientX;
    originY = event.clientY;
    const bounds = zone.getBoundingClientRect();
    stick.style.left = `${originX - bounds.left}px`;
    stick.style.top = `${originY - bounds.top}px`;
    zone.setPointerCapture(movePointer);
    stick.hidden = false;
    zone.classList.add('engaged');
    onInput();
    move(event);
  });
  zone.addEventListener('pointermove', move);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    zone.addEventListener(name, event => {
      if (event.pointerId === movePointer) resetMove();
    });
    fireZone.addEventListener(name, event => {
      if (event.pointerId === firePointer) resetFire();
    });
  }

  fireZone.addEventListener('pointerdown', event => {
    if (!enabled || firePointer !== null || event.button !== 0 || event.pointerType === 'mouse') return;
    event.preventDefault();
    firePointer = event.pointerId;
    const homeBounds = fireHome.getBoundingClientRect();
    homeX = homeBounds.left + homeBounds.width / 2;
    homeY = homeBounds.top + homeBounds.height / 2;
    fireButton.classList.remove('returning');
    fireButton.classList.add('pressed');
    fireZone.setPointerCapture(firePointer);
    aimX = event.clientX; aimY = event.clientY;
    input.firing = true;
    drawFire(event.clientX, event.clientY);
    onInput();
    onFireStart();
  });
  fireZone.addEventListener('pointermove', event => {
    if (event.pointerId !== firePointer) return;
    event.preventDefault();
    const dx = event.clientX - aimX, dy = event.clientY - aimY;
    const distance = Math.hypot(dx, dy);
    if (distance >= 10) {
      input.aimHeading = Math.atan2(dx, dy);
      input.aimX = dx / distance;
      input.aimY = dy / distance;
    }
    if (distance > radius) {
      aimX = event.clientX - dx * radius / distance;
      aimY = event.clientY - dy * radius / distance;
    }
    drawFire(event.clientX, event.clientY);
  });
  for (const element of [zone, fireZone]) {
    element.addEventListener('contextmenu', event => event.preventDefault());
  }
  window.addEventListener('blur', reset);
  window.addEventListener('resize', reset);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) reset();
  });

  return {
    input,
    reset,
    setEnabled(value) {
      enabled = value;
      zone.parentElement.classList.toggle('enabled', value);
      reset();
    }
  };
}
