import * as THREE from 'three';
import { balanceSpeech } from './speech-layout.js';

const TEXTURE_SCALE = 4;
const DESIGN_WIDTH = 182;
const PADDING_X = 8;
const PADDING_Y = 5;
const FONT_SIZE = 12;
const LINE_HEIGHT = FONT_SIZE * 1.24;
const TAIL_HEIGHT = 5;
const TAIL_HALF_WIDTH = 6;
const WORLD_WIDTH = 4.2;
const WORLD_PER_PX = WORLD_WIDTH / DESIGN_WIDTH;
const BACKGROUND = 'rgba(255,243,216,.83)';
const INK = '#231c25';

function roundedRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}

function drawSpeech(entry) {
  const { canvas, context } = entry;
  context.font = `650 ${FONT_SIZE * TEXTURE_SCALE}px Inter, sans-serif`;
  const measure = text => context.measureText(text).width;
  const available = (DESIGN_WIDTH - PADDING_X * 2) * TEXTURE_SCALE;
  const rows = balanceSpeech(entry.line, available, measure);
  const textWidth = Math.ceil(Math.max(...rows.map(measure)));
  const width = Math.min(DESIGN_WIDTH * TEXTURE_SCALE, textWidth + PADDING_X * 2 * TEXTURE_SCALE + 1);
  const bodyHeight = Math.ceil(rows.length * LINE_HEIGHT * TEXTURE_SCALE + PADDING_Y * 2 * TEXTURE_SCALE);
  const height = bodyHeight + Math.ceil(TAIL_HEIGHT * TEXTURE_SCALE);

  canvas.width = width;
  canvas.height = height;
  context.font = `650 ${FONT_SIZE * TEXTURE_SCALE}px Inter, sans-serif`;
  context.textBaseline = 'top';
  context.clearRect(0, 0, width, height);
  context.fillStyle = BACKGROUND;
  context.shadowColor = 'rgba(18,22,34,.3)';
  context.shadowBlur = 8 * TEXTURE_SCALE;
  context.shadowOffsetY = 2 * TEXTURE_SCALE;
  roundedRect(context, 0, 0, width, bodyHeight, 6 * TEXTURE_SCALE);
  context.fill();
  context.shadowColor = 'transparent';
  context.shadowBlur = 0;
  context.shadowOffsetY = 0;

  const center = width / 2, tail = TAIL_HALF_WIDTH * TEXTURE_SCALE;
  context.beginPath();
  context.moveTo(center - tail, bodyHeight);
  context.lineTo(center, height);
  context.lineTo(center + tail, bodyHeight);
  context.closePath();
  context.fillStyle = BACKGROUND;
  context.fill();

  context.fillStyle = INK;
  rows.forEach((row, index) => {
    context.fillText(row, PADDING_X * TEXTURE_SCALE, PADDING_Y * TEXTURE_SCALE + index * LINE_HEIGHT * TEXTURE_SCALE);
  });
  entry.texture.needsUpdate = true;
  entry.sprite.scale.set(
    width * WORLD_PER_PX / TEXTURE_SCALE,
    height * WORLD_PER_PX / TEXTURE_SCALE,
    1,
  );
}

export function createCameoSpeech(scene, lines) {
  const group = new THREE.Group();
  group.name = 'Cameo speech';
  scene.add(group);
  const entries = lines.map(line => {
    const canvas = document.createElement('canvas');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.center.set(.5, 0);
    sprite.renderOrder = 2;
    sprite.visible = false;
    group.add(sprite);
    return { line, canvas, context: canvas.getContext('2d'), texture, material, sprite };
  });
  for (const entry of entries) drawSpeech(entry);
  // Canvas draws before the local font is ready with a fallback face. Redraw
  // once so wrapping and texture bounds match the loaded typeface.
  document.fonts?.ready.then(() => entries.forEach(drawSpeech));
  return entries;
}
