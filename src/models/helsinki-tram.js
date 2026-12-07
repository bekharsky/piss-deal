import * as THREE from 'three';
import { createMeshBatch } from './mesh-batch.js';

function createDestinationDisplay(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#122a29'; ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#ffdf81'; ctx.font = 'bold 64px sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 256, 68, 480);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(1.45, .25), new THREE.MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: '#ffffff', emissiveIntensity: .3 }));
}

export function createHelsinkiTramModel(destinationText) {
  const tram = createMeshBatch('Helsinki tram');
  const { box } = tram;
  const green = '#26734a', yellow = '#edc74f', glass = '#294b50';
  for (const z of [-2.45, 2.45]) {
    box(green, 0, 1.04, z, 1.8, 1.36, 4.45);
    box(yellow, 0, 1.65, z, 1.84, .23, 4.46);
    box('#ddd9ba', 0, 2.69, z, 1.85, .18, 4.5);
    box(yellow, 0, 2.15, z, 1.78, .88, 4.43);
    box('#93998b', 0, 2.85, z + .5, 1.12, .17, 1.26);
    for (let slat = -2; slat <= 2; slat++) box('#616e65', 0, 2.945, z + .5 + slat * .19, .87, .035, .06);
    for (const side of [-1, 1]) {
      for (const offset of [-1.45, -.43, .60]) {
        box('#c9bd90', side * .903, 2.15, z + offset, .03, .80, .99);
        box(glass, side * .925, 2.15, z + offset, .023, .68, .87);
        box('#709397', side * .941, 2.35, z + offset, .01, .15, .84);
        box('#526d64', side * .95, 2.12, z + offset - .19, .016, .64, .04);
      }
      box('#183a32', side * .91, .83, z, .025, .055, 4.2);
      for (const wheel of [-1.5, 1.5]) {
        tram.geometry('#283238', new THREE.CylinderGeometry(.31, .31, .19, 12).rotateZ(Math.PI / 2).translate(side * .74, .31, z + wheel));
        tram.geometry('#728077', new THREE.CylinderGeometry(.15, .15, .04, 12).rotateZ(Math.PI / 2).translate(side * .84, .31, z + wheel));
      }
      box('#344b43', side * .923, 1.47, z + 1.58, .044, 2.08, .92);
      for (const leaf of [-.21, .21]) {
        box('#aabb9c', side * .953, 1.50, z + 1.58 + leaf, .026, 1.87, .36);
        box('#466664', side * .972, 1.87, z + 1.58 + leaf, .02, .91, .27);
      }
      box('#e1c87b', side * .953, .46, z + 1.58, .05, .09, .88);
    }
  }
  box('#4b5149', 0, 1.62, 0, 1.65, 2.1, .5);
  for (const z of [-.18, 0, .18]) box('#242f2b', 0, 1.62, z, 1.71, 2.12, .045);
  const frontDisplay = createDestinationDisplay(destinationText);
  for (const end of [-1, 1]) {
    box(glass, 0, 2.12, end * 4.69, 1.48, .7, .035);
    box(yellow, 0, .77, end * 4.71, 1.8, .12, .05);
    for (const x of [-.62, .62]) box('#fff0bc', x, 1.05, end * 4.72, .2, .2, .04);
    const display = end < 0 ? frontDisplay.clone() : frontDisplay;
    display.position.set(0, 2.56, end * 4.73);
    display.rotation.y = end < 0 ? Math.PI : 0;
    tram.group.add(display);
  }
  // Diamond pantograph and its contact shoe.
  for (const side of [-1, 1]) for (const arm of [-1, 1]) {
    for (const [y, tilt] of [[3.06, 1], [3.64, -1]]) {
      const rod = new THREE.BoxGeometry(.065, .86, .065).rotateX(arm * tilt * .81);
      tram.geometry('#38443f', rod.translate(side * .31, y, -1.3 + arm * .31));
    }
  }
  box('#38443f', 0, 3.94, -1.3, 1.25, .07, .12);
  return tram.finish();
}
