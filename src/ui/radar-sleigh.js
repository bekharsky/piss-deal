import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { Vector3, Box3 } = THREE;
const DEG = Math.PI / 180;
const MODEL_ROTATION = { x: 10 * DEG, y: 33 * DEG, z: 10 * DEG };
const MODEL_POSITION = { x: .1, y: -.2, z: 0 };
const ROLL_AMPLITUDE = 8 * DEG;
const ROLL_SPEED = 1.2;
const VIEW_SIZE = 7.2;
const RADAR_MARKUP = `
  <svg class="radar-base" viewBox="0 0 92 92" aria-hidden="true" focusable="false">
    <circle class="radar-face" cx="46" cy="46" r="44" />
    <circle class="radar-grid" cx="46" cy="46" r="32" />
    <path class="radar-grid" d="M46 6v80M6 46h80" />
    <g class="radar-scan">
      <path d="M46 46 26 11.36A40 40 0 0 1 66 11.36Z" />
      <path d="M46 46V6" />
    </g>
  </svg>
  <svg class="radar-direction" viewBox="0 0 92 92" aria-hidden="true" focusable="false">
    <path class="radar-sector" d="M21.91 11.59A42 42 0 0 1 70.09 11.59L63.78 20.61A31 31 0 0 0 28.22 20.61Z" hidden />
  </svg>
`;

function buildSleighGeometry(parts) {
  const assembled = new THREE.Group();
  for (const { model } of parts) {
    const piece = model.clone(true);
    piece.position.set(0, 0, 0);
    piece.rotation.set(0, 0, 0);
    piece.scale.set(1, 1, 1);
    assembled.add(piece);
  }
  assembled.updateMatrixWorld(true);

  const geometries = [];
  assembled.traverse(node => {
    if (!node.isMesh) return;
    let geometry = node.geometry.clone();
    if (geometry.index) {
      const flattened = geometry.toNonIndexed();
      geometry.dispose();
      geometry = flattened;
    }
    geometry.applyMatrix4(node.matrixWorld);
    for (const name of Object.keys(geometry.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
    }
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
    if (!geometry.getAttribute('uv')) {
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2));
    }

    const color = Array.isArray(node.material) ? node.material[0]?.color : node.material?.color;
    const tint = color ?? new THREE.Color('#ffffff');
    const vertexColors = new Float32Array(geometry.getAttribute('position').count * 3);
    for (let i = 0; i < vertexColors.length; i += 3) vertexColors.set([tint.r, tint.g, tint.b], i);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(vertexColors, 3));
    geometries.push(geometry);
  });
  assembled.clear();

  const geometry = mergeGeometries(geometries, false);
  geometries.forEach(item => item.dispose());
  if (!geometry) throw new Error('Could not combine the sleigh parts for the radar');

  const bounds = new Box3().setFromBufferAttribute(geometry.getAttribute('position'));
  const center = bounds.getCenter(new Vector3());
  geometry.translate(-center.x, -center.y, -center.z);
  geometry.computeBoundingBox();
  return geometry;
}

export function createRadarSleigh(parts, element) {
  element.innerHTML = RADAR_MARKUP;

  const renderer = new THREE.WebGLRenderer({
    alpha: true, antialias: true, powerPreference: 'low-power',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.domElement.className = 'radar-sleigh-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  renderer.domElement.hidden = true;
  element.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-VIEW_SIZE / 2, VIEW_SIZE / 2, VIEW_SIZE / 2, -VIEW_SIZE / 2, .1, 40);
  camera.position.set(0, 4.6, 9.2);
  camera.lookAt(0, -.15, 0);
  camera.updateMatrixWorld();

  const key = new THREE.DirectionalLight(0xffe8c7, 3.2);
  key.position.set(4, 7, 6);
  const fill = new THREE.DirectionalLight(0x8bd9c5, 1.1);
  fill.position.set(-5, 2, -4);
  scene.add(new THREE.HemisphereLight(0xd9f2ff, 0x17242e, 2.4), key, fill);

  const geometry = buildSleighGeometry(parts);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, metalness: .08 });
  const sleigh = new THREE.Mesh(geometry, material);
  sleigh.name = 'Assembled sleigh radar miniature';
  sleigh.rotation.order = 'YXZ';
  sleigh.rotation.set(MODEL_ROTATION.x, MODEL_ROTATION.y, MODEL_ROTATION.z);
  sleigh.position.set(MODEL_POSITION.x, MODEL_POSITION.y, MODEL_POSITION.z);
  scene.add(sleigh);

  const sector = element.querySelector('.radar-sector');
  const canvas = renderer.domElement;
  const rotation = { ...MODEL_ROTATION };
  const offset = { ...MODEL_POSITION };
  let elapsed = 0;
  let width = 0;
  let height = 0;

  function resize() {
    const rect = element.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    width = rect.width;
    height = rect.height;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    const aspect = width / height;
    camera.left = -VIEW_SIZE * .5 * aspect;
    camera.right = VIEW_SIZE * .5 * aspect;
    camera.top = VIEW_SIZE * .5;
    camera.bottom = -VIEW_SIZE * .5;
    camera.updateProjectionMatrix();
  }

  function update(dt, visible) {
    canvas.hidden = !visible;
    if (!visible || width <= 0 || height <= 0) return;
    elapsed += Math.min(dt, .05);
    sleigh.position.set(offset.x, offset.y + Math.sin(elapsed * 1.5) * .016, offset.z);
    sleigh.rotation.set(
      rotation.x,
      rotation.y,
      rotation.z + Math.sin(elapsed * ROLL_SPEED) * ROLL_AMPLITUDE,
    );
    renderer.render(scene, camera);
  }

  function setRotation({ x = rotation.x, y = rotation.y, z = rotation.z } = {}) {
    rotation.x = x;
    rotation.y = y;
    rotation.z = z;
    sleigh.rotation.set(x, y, z);
  }

  function setPosition({ x = offset.x, y = offset.y, z = offset.z } = {}) {
    offset.x = x;
    offset.y = y;
    offset.z = z;
    sleigh.position.set(x, y, z);
  }

  resize();
  return { update, resize, sector, setRotation, setPosition };
}
