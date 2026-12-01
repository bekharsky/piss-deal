import assert from 'node:assert/strict';
import test from 'node:test';
import { bindRunnerInput, createLaneSteering, runnerAimTarget, runnerThrottle } from '../src/runner/runner-input.js';

function setup() {
  globalThis.window = new EventTarget(); globalThis.document = new EventTarget();
  const canvas = new EventTarget(), steps = [];
  let enabled = true;
  canvas.focus = () => {}; canvas.setPointerCapture = () => { throw new Error('No capture'); };
  const input = bindRunnerInput({ canvas, canInteract: () => enabled, dodge: value => steps.push(value) });
  function pointer(type, x = 100, y = 100, id = 1) {
    const event = new Event(type); Object.assign(event, { pointerId: id, button: 0, clientX: x, clientY: y }); canvas.dispatchEvent(event);
  }
  return { input, steps, pointer, enable: value => { enabled = value; } };
}

test('horizontal swipes work without pointer capture and cannot repeat within a gesture', () => {
  const game = setup(); game.pointer('pointerdown'); game.pointer('pointermove', 135); game.pointer('pointermove', 200);
  assert.deepEqual(game.steps, [1]);
  game.pointer('pointerup'); game.pointer('pointerdown'); game.pointer('pointermove', 60);
  assert.deepEqual(game.steps, [1, -1]);
  game.pointer('pointerup'); game.pointer('pointerdown'); game.pointer('pointermove', 110, 200);
  assert.equal(game.steps.length, 2, 'Vertical movement is not a dodge');
});

test('vertical stick and W/S or arrow keys control speed independently of lateral steering', () => {
  assert.equal(runnerThrottle(new Set(), -1), 1);
  assert.equal(runnerThrottle(new Set(), .6), -.6);
  assert.equal(runnerThrottle(new Set(), .1), 0);
  for (const key of ['ArrowUp', 'KeyW']) assert.equal(runnerThrottle(new Set([key]), 1), 1);
  for (const key of ['ArrowDown', 'KeyS']) assert.equal(runnerThrottle(new Set([key]), -1), -1);
  assert.equal(runnerThrottle(new Set(['KeyW', 'ArrowDown']), -1), 0);
  assert.equal(runnerThrottle(new Set(['ArrowLeft']), -.7), .7);
  assert.equal(runnerThrottle(new Set(), 0), 0, 'Resetting the stick restores cruise');
});

test('cancel, pause/reset and backgrounding discard an unfinished swipe', () => {
  for (const cancel of ['pointercancel', 'lostpointercapture', 'blur', 'visibilitychange', 'reset']) {
    const game = setup(); game.pointer('pointerdown');
    if (cancel === 'reset') game.input.reset();
    else if (cancel === 'blur') window.dispatchEvent(new Event(cancel));
    else if (cancel === 'visibilitychange') document.dispatchEvent(new Event(cancel));
    else game.pointer(cancel);
    game.pointer('pointermove', 200); assert.deepEqual(game.steps, [], cancel);
  }
});


test('paused runners do not begin swipes', () => {
  const game = setup();
  game.enable(false);
  game.pointer('pointerdown');
  game.enable(true);
  game.pointer('pointermove', 140);
  assert.deepEqual(game.steps, []);
});

test('horizontal joystick steps promptly, repeats while held and resets on neutral, reversal and pause', () => {
  const steps = [], steering = createLaneSteering(value => steps.push(value));
  steering.update(.1, 1); assert.deepEqual(steps, []);
  steering.update(1, .01); assert.deepEqual(steps, [1]);
  steering.update(1, .1); assert.deepEqual(steps, [1]);
  steering.update(1, .19); assert.deepEqual(steps, [1, 1]);
  steering.update(-1, .01); assert.deepEqual(steps, [1, 1, -1]);
  steering.update(0, .01); steering.update(-1, .01); assert.equal(steps.length, 4);
  steering.reset(); steering.update(0, 20); assert.equal(steps.length, 4);
  steering.update(1, .01); assert.equal(steps.at(-1), 1);
});

test('runner aim follows the pointer or the right stick and stays within 45 degrees', () => {
  const limit = Math.PI / 4;
  assert.equal(runnerAimTarget(), 0);
  assert.equal(runnerAimTarget({ mouseAiming: true, mouseX: .5 }), 0);
  assert.equal(runnerAimTarget({ mouseAiming: true, mouseX: 1 }), limit);
  assert.equal(runnerAimTarget({ mouseAiming: true, mouseX: 0 }), -limit);
  assert.equal(runnerAimTarget({ mouseAiming: true, mouseX: 2 }), limit);
  assert.equal(runnerAimTarget({ firing: true, stickX: .5 }), limit / 2);
  assert.equal(runnerAimTarget({ firing: false, stickX: .5 }), 0);
});
