import * as THREE from 'three';
import { createSceneryModel } from './scenery-model.js';

export function addMarketStalls(root, name, stalls, obstacle) {
  const market = createSceneryModel(name);
  for (const { x, z, color, facing = 1 } of stalls) {
    for (const dx of [-1.67, 1.67]) for (const dz of [-1.2, 1.2]) {
      market.box('#73583e', x + dx, 1.15, z + dz, .12, 2.3, .12);
    }
    market.box('#a47a51', x, .67, z + facing * .65, 3.25, 1.13, .58);
    market.box('#dfc89d', x, 1.29, z + facing * .68, 3.4, .13, .66);
    market.box('#796046', x, 1.2, z - facing * 1.17, 3.35, 1.92, .13);
    market.geometry(color, new THREE.ConeGeometry(Math.SQRT2, .76, 4)
      .rotateY(Math.PI / 4).scale(1.94, 1, 1.51).translate(x, 2.63, z));
    for (let i = -3; i <= 3; i++) {
      market.box(i % 2 ? '#eee0bf' : color, x + i * .55, 2.19, z + facing * 1.5, .55, .27, .09);
    }
    for (const [dx, shade] of [[-.98, '#bb6550'], [0, '#738a5c'], [.98, '#cead59']]) {
      market.box('#86664a', x + dx, 1.43, z + facing * .65, .75, .17, .45);
      market.box(shade, x + dx, 1.54, z + facing * .65, .58, .13, .35);
    }
    obstacle?.(x, z, 3.8, 3.02, 3.01);
  }
  root.add(market.finish({ vertexColors: true, roughness: .84 }));
}
