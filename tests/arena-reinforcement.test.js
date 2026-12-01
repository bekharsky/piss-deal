import assert from 'node:assert/strict';
import test from 'node:test';
import { routeAhead } from '../src/arena/arena-layout.js';

test('routeAhead keeps reinforcements on the path ahead of the hero', () => {
  const route = Array.from({ length: 12 }, (_, z) => ({ x: 0, z }));
  const player = { x: 0, z: 11 };
  const ahead = routeAhead(route, player, 2, 5);
  assert.deepEqual(ahead.map(point => point.z), [9, 8, 7, 6]);
  assert.ok(ahead.every(point => point.z < player.z), 'No landing behind the hero');
});
