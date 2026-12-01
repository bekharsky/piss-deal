import './ui/style.css';
import { createSleighParts } from './models/sleigh.js';
import { createRadarSleigh } from './ui/radar-sleigh.js';

const elements = [
  document.querySelector('#radar-large'),
  document.querySelector('#radar-small'),
];
const parts = createSleighParts();
const radars = elements.map(element => createRadarSleigh(parts, element));
const bearing = document.querySelector('#radar-bearing');
const bearingValue = document.querySelector('#radar-bearing-value');
const searching = document.querySelector('#radar-searching');
const hidden = document.querySelector('#radar-hidden');
const rotationAxes = ['x', 'y', 'z'].map(axis => ({
  axis,
  input: document.querySelector(`#radar-rotate-${axis}`),
  output: document.querySelector(`#radar-rotate-${axis}-value`),
}));
const resetRotation = document.querySelector('#radar-rotate-reset');
const positionAxes = ['x', 'y', 'z'].map(axis => ({
  axis,
  input: document.querySelector(`#radar-position-${axis}`),
  output: document.querySelector(`#radar-position-${axis}-value`),
}));
const resetPosition = document.querySelector('#radar-position-reset');
const DEG_TO_RAD = Math.PI / 180;
const DEFAULT_ROTATION = { x: 10, y: 33, z: 10 };
const DEFAULT_POSITION = { x: .1, y: -.2, z: 0 };

function applyDirection() {
  const value = Number(bearing.value);
  bearingValue.textContent = `${value}°`;
  for (const radar of radars) {
    radar.sector.toggleAttribute('hidden', false);
    radar.sector.setAttribute('transform', `rotate(${value} 46 46)`);
  }
  elements.forEach(element => element.classList.toggle('searching', searching.checked));
}

function applyRotation() {
  const values = Object.fromEntries(rotationAxes.map(({ axis, input, output }) => {
    const value = Number(input.value);
    output.textContent = `${value}°`;
    return [axis, value * DEG_TO_RAD];
  }));
  for (const radar of radars) radar.setRotation(values);
}

function applyPosition() {
  const values = Object.fromEntries(positionAxes.map(({ axis, input, output }) => {
    const value = Number(input.value);
    output.textContent = value.toFixed(2);
    return [axis, value];
  }));
  for (const radar of radars) radar.setPosition(values);
}

resetRotation.addEventListener('click', () => {
  for (const { axis, input } of rotationAxes) input.value = DEFAULT_ROTATION[axis];
  applyRotation();
});
resetPosition.addEventListener('click', () => {
  for (const { axis, input } of positionAxes) input.value = DEFAULT_POSITION[axis];
  applyPosition();
});
rotationAxes.forEach(({ input }) => input.addEventListener('input', applyRotation));
positionAxes.forEach(({ input }) => input.addEventListener('input', applyPosition));
bearing.addEventListener('input', applyDirection);
searching.addEventListener('change', applyDirection);
window.addEventListener('resize', () => radars.forEach(radar => radar.resize()));
applyDirection();
applyRotation();
applyPosition();

let last = performance.now();
function frame(now) {
  const dt = Math.min(.05, (now - last) / 1000);
  last = now;
  for (const radar of radars) radar.update(dt, !hidden.checked);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
