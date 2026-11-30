import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { Vector3, Quaternion, Matrix4, Euler, Box3 } = THREE;
const MODEL_YAW = Math.PI / 2;
const DEPTH = 4;
const MODEL_WINDOW_RADIUS = 20.5 / 92;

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

export function createRadarSleigh(scene, parts, element, camera) {
  const layer = new THREE.Group();
  layer.name = 'Radar sleigh model';
  layer.renderOrder = 10000;
  layer.frustumCulled = false;
  layer.visible = false;
  scene.add(layer);

  const backdrop = new THREE.Mesh(
    new THREE.CircleGeometry(1, 40),
    new THREE.MeshBasicMaterial({ color: '#10232f', toneMapped: false, depthTest: false, depthWrite: false }),
  );
  backdrop.renderOrder = 10000;
  backdrop.frustumCulled = false;
  layer.add(backdrop);

  const geometry = buildSleighGeometry(parts);
  const sleigh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, toneMapped: false, fog: false, depthTest: false, depthWrite: false,
    side: THREE.DoubleSide,
  }));
  sleigh.name = 'Assembled sleigh radar miniature';
  sleigh.renderOrder = 10001;
  sleigh.frustumCulled = false;
  layer.add(sleigh);

  const box = geometry.boundingBox;
  const corners = [];
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) corners.push(new Vector3(x, y, z));
    }
  }
  const clipPoint = new Vector3();
  const modelRelative = new Quaternion();
  const modelWorld = new Quaternion();
  const modelEuler = new Euler();
  const modelRotation = new Matrix4();
  const transformed = new Vector3();
  const cameraSpace = new Vector3();
  let radarRect = element.getBoundingClientRect();
  let elapsed = 0;

  function update(dt, visible, width, height) {
    layer.visible = visible;
    if (!visible || width <= 0 || height <= 0) return;
    elapsed += dt;
    camera.updateMatrixWorld(true);

    if (!radarRect.width || !radarRect.height) {
      layer.visible = false;
      return;
    }
    const ndcX = ((radarRect.left + radarRect.width * .5) / width) * 2 - 1;
    const ndcY = 1 - ((radarRect.top + radarRect.height * .5) / height) * 2;
    clipPoint.set(ndcX, ndcY, 0).unproject(camera).applyMatrix4(camera.matrixWorldInverse);
    cameraSpace.copy(clipPoint).multiplyScalar(DEPTH / -clipPoint.z);
    layer.position.copy(cameraSpace).applyMatrix4(camera.matrixWorld);
    layer.quaternion.copy(camera.quaternion);

    modelEuler.set(0, MODEL_YAW + Math.sin(elapsed * .48) * .035, Math.sin(elapsed * .82) * .012);
    modelWorld.setFromEuler(modelEuler);
    modelRelative.copy(camera.quaternion).invert().multiply(modelWorld);
    modelRotation.makeRotationFromQuaternion(modelRelative);

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const corner of corners) {
      transformed.copy(corner).applyMatrix4(modelRotation);
      minX = Math.min(minX, transformed.x); maxX = Math.max(maxX, transformed.x);
      minY = Math.min(minY, transformed.y); maxY = Math.max(maxY, transformed.y);
    }
    const pixelsPerWorld = height / (2 * DEPTH * Math.tan(THREE.MathUtils.degToRad(camera.fov) * .5));
    const windowDiameterPx = radarRect.width * MODEL_WINDOW_RADIUS * 2;
    const desiredWidth = windowDiameterPx * .72 / pixelsPerWorld;
    const desiredHeight = windowDiameterPx * .64 / pixelsPerWorld;
    const scale = Math.min(desiredWidth / (maxX - minX), desiredHeight / (maxY - minY));

    backdrop.position.set(0, 0, -.014);
    backdrop.scale.setScalar((windowDiameterPx * .51) / pixelsPerWorld);
    sleigh.position.set(0, Math.sin(elapsed * 1.65) * 1.05 / pixelsPerWorld, .008);
    sleigh.quaternion.copy(modelRelative);
    sleigh.scale.setScalar(scale);
  }

  return {
    update,
    resize() { radarRect = element.getBoundingClientRect(); },
  };
}
