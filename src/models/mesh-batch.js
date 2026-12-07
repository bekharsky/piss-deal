import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// CPU-only source for the repeated box details in building facades.
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const boxPositions = unitBox.getAttribute('position').array;
const boxNormals = unitBox.getAttribute('normal').array;
const boxUvs = unitBox.getAttribute('uv').array;
const boxIndices = unitBox.index.array;
const boxVertexCount = unitBox.getAttribute('position').count;

function buildBoxGeometry(runs, vertexColors) {
  let count = 0;
  for (const { piece } of runs) count += piece.boxes.length / 7;
  const positions = new Float32Array(count * boxPositions.length);
  const normals = new Float32Array(count * boxNormals.length);
  const uvs = new Float32Array(count * boxUvs.length);
  const colors = vertexColors ? new Float32Array(positions.length) : null;
  const IndexArray = count * boxVertexCount > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(count * boxIndices.length);
  let box = 0;
  for (const { color, piece: { boxes } } of runs) {
    const shade = colors ? new THREE.Color(color) : null;
    for (let offset = 0; offset < boxes.length; offset += 7, box++) {
      const x = boxes[offset], y = boxes[offset + 1], z = boxes[offset + 2];
      const w = boxes[offset + 3], h = boxes[offset + 4], d = boxes[offset + 5];
      const rotation = boxes[offset + 6];
      const cosine = Math.cos(rotation), sine = Math.sin(rotation);
      const firstVertex = box * boxVertexCount;
      for (let vertex = 0; vertex < boxVertexCount; vertex++) {
        const source = vertex * 3, target = (firstVertex + vertex) * 3;
        const localX = boxPositions[source] * w, localY = boxPositions[source + 1] * h;
        positions[target] = localX * cosine - localY * sine + x;
        positions[target + 1] = localX * sine + localY * cosine + y;
        positions[target + 2] = boxPositions[source + 2] * d + z;
        normals[target] = boxNormals[source] * cosine - boxNormals[source + 1] * sine;
        normals[target + 1] = boxNormals[source] * sine + boxNormals[source + 1] * cosine;
        normals[target + 2] = boxNormals[source + 2];
      }
      if (shade) for (let i = firstVertex * 3; i < (firstVertex + boxVertexCount) * 3; i += 3) shade.toArray(colors, i);
      uvs.set(boxUvs, firstVertex * 2);
      for (let i = 0; i < boxIndices.length; i++) indices[box * boxIndices.length + i] = boxIndices[i] + firstVertex;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (colors) geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}

// Own submitted geometry until finish() and return a group with one mesh per
// colour, or a single mesh when vertex colours let every piece share one material.
export function createMeshBatch(name) {
  const group = new THREE.Group();
  group.name = name;
  const batches = new Map();
  let finished = false;
  function geometry(color, piece) {
    if (finished) throw new Error(`Mesh batch ${name} is already finished`);
    if (color == null && !piece.getAttribute('color')) throw new Error('Uncoloured geometry needs a colour attribute');
    // Extruded silhouettes and indexed primitives can share a colour batch.
    if (!piece.index) piece.setIndex(Array.from({ length: piece.attributes.position.count }, (_, i) => i));
    if (!piece.getAttribute('normal')) piece.computeVertexNormals();
    if (!piece.getAttribute('uv')) piece.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(piece.attributes.position.count * 2), 2));
    if (!batches.has(color)) batches.set(color, []);
    batches.get(color).push(piece);
  }
  function box(color, x, y, z, w, h, d, rotation = 0) {
    if (finished) throw new Error(`Mesh batch ${name} is already finished`);
    if (color == null) throw new Error('Boxes need a colour');
    if (!batches.has(color)) batches.set(color, []);
    const pieces = batches.get(color);
    let run = pieces[pieces.length - 1];
    if (!run?.boxes) { run = { boxes: [] }; pieces.push(run); }
    run.boxes.push(x, y, z, w, h, d, rotation);
  }
  function finish({ vertexColors = false, roughness = .65, emissive = '#000000', emissiveIntensity = 0 } = {}) {
    if (finished) return group;
    finished = true;
    if (!batches.size) return group;
    const byColor = Array.from(batches, ([color, pieces]) => pieces.map(piece => ({ color, piece })));
    const groups = vertexColors ? [byColor.flat()] : byColor;
    for (const entries of groups) {
      const { color } = entries[0];
      let merged;
      if (entries.every(({ piece }) => piece.boxes)) {
        // Fill the final buffers directly when all pieces use the unit box.
        merged = buildBoxGeometry(entries, vertexColors);
      } else {
        const pieces = entries.map(entry => {
          const { color, piece } = entry;
          if (piece.boxes) return buildBoxGeometry([entry], vertexColors);
          if (vertexColors && color != null) {
            const shade = new THREE.Color(color);
            const colors = new Float32Array(piece.attributes.position.count * 3);
            for (let i = 0; i < colors.length; i += 3) shade.toArray(colors, i);
            piece.setAttribute('color', new THREE.BufferAttribute(colors, 3));
          }
          return piece;
        });
        merged = mergeGeometries(pieces);
        for (const piece of pieces) piece.dispose();
        if (!merged) throw new Error(`Incompatible geometry in mesh batch ${name}`);
      }
      const material = new THREE.MeshStandardMaterial({ ...(vertexColors || color == null ? { vertexColors: true } : { color }), roughness, emissive, emissiveIntensity });
      const mesh = new THREE.Mesh(merged, material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    batches.clear();
    return group;
  }
  return { group, box, geometry, finish };
}
