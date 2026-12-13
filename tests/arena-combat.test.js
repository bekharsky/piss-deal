import assert from 'node:assert/strict';
import test from 'node:test';
import { createArenaCombat } from '../src/arena/arena-combat.js';
import { sendRouteInterceptors } from '../src/arena/arena-layout.js';

test('nearby patrols cross the route ahead while guards and distant geese hold their posts', () => {
  const bird = (x, z) => ({ x, z, home: { x, z }, size: .5, interest: 0, alive: true });
  const patrol = bird(15, 4), guard = { ...bird(15, 3), guardPost: true }, far = bird(18, -16);
  const hero = { x: 0, z: 0 };
  const route = Array.from({ length: 28 }, (_, x) => ({ x, z: 0 }));
  sendRouteInterceptors({ pickupPoint: point => point, lineClear: () => true }, hero, [patrol, guard, far], route, 5, 2);
  assert.deepEqual(patrol.intercept, { x: 15, z: 0, until: 10.5 });
  assert.equal(guard.intercept, undefined);
  assert.equal(far.intercept, undefined);
});

const enemy = (x = 0) => ({ x, z: 0, alive: true, size: .5, speed: 1, attack: 0, hit: 0, root: { rotation: {}, position: { set() {} } } });
function fixture(enemies, hp = 5, getSprayRange, onAttack, onChase, getGuardLimit) {
  const player = { x: 0, z: 0, radius: .7, hp, invulnerable: 0 };
  const animated = [], bites = [], moves = [];
  const world = { routeTo() {}, lineClear: () => true, chase: () => ({ x: -1, z: 0 }),
    move(actor, x, z) { moves.push(actor); actor.x += x; actor.z += z; } };
  const combat = createArenaCombat({ world, player, enemies, getSprayRange, getGuardLimit, onAttack, onChase,
    animateEnemy: actor => animated.push(actor),
    onBite: actor => { bites.push(actor); return player.hp > 0; } });
  return { combat, player, world, animated, bites, moves };
}

test('a pack can bite only once per invulnerability window and dead enemies are ignored', () => {
  const dead = { ...enemy(), alive: false }, f = fixture([dead, enemy(), enemy()]);
  assert.equal(f.combat.update(1 / 60, 1), true);
  assert.equal(f.player.hp, 4); assert.equal(f.bites.length, 1);
  assert.equal(f.animated.length, 2); assert.equal(dead.attack, 0);
  f.player.invulnerable -= 1;
  f.combat.update(1, 2);
  assert.equal(f.player.hp, 4);
  assert.ok(f.player.invulnerable > 0, 'A full second passes before the pack can land another hit');
});

test('a fatal bite stops the step before later enemies can move or animate', () => {
  const f = fixture([enemy(), enemy(5)], 1);
  assert.equal(f.combat.update(1 / 60, 1), false);
  assert.equal(f.player.hp, 0); assert.equal(f.moves.length, 0); assert.equal(f.animated.length, 0);
});

test('a goose attack can sound without landing a bite and does not repeat each frame', () => {
  const bird = enemy(1), attacks = [];
  const { combat, player, bites } = fixture([bird], 5, undefined, attacker => attacks.push(attacker));
  player.invulnerable = 1;
  combat.update(.1, 1);
  combat.update(.1, 1.1);
  assert.deepEqual(attacks, [bird]);
  assert.deepEqual(bites, []);
  player.invulnerable = 0;
  combat.update(.1, 1.2);
  assert.deepEqual(attacks, [bird, bird]);
  assert.deepEqual(bites, [bird]);
});

test('a goose hisses as soon as it runs, repeats at intervals, and goes quiet when it stops', () => {
  const bird = enemy(12), calls = [];
  const { combat, world } = fixture([bird], 5, undefined, undefined, distance => calls.push(distance));
  combat.update(.1, .1);
  assert.deepEqual(calls, [12]);
  for (let step = 2; step <= 27; step++) combat.update(.1, step / 10);
  assert.equal(calls.length, 1);
  combat.update(.1, 2.8);
  assert.equal(calls.length, 2);

  world.chase = () => ({ x: 0, z: 0 });
  combat.update(.1, 2.9);
  assert.equal(calls.length, 2);
  world.chase = () => ({ x: -1, z: 0 });
  combat.update(.1, 3);
  assert.equal(calls.length, 3);
});

test('one guard spotting the hero alerts the other guards in the same step', () => {
  const sentry = (x, guardPost = true) => ({
    ...enemy(x), home: { x, z: 0 }, guardPost, leash: 20, interest: 0, interestGrace: 9,
  });
  const spotter = sentry(5), partner = sentry(8), patrol = sentry(11, false), distantGuard = sentry(22);
  const { combat, world } = fixture([partner, patrol, spotter, distantGuard], 5, () => 5);
  world.lineClear = x => x === 5;
  combat.update(.1, 1);
  assert.equal(spotter.interest, 9);
  assert.equal(partner.interest, 9);
  assert.ok(partner.x < 8, 'The partner starts chasing before seeing the hero');
  assert.equal(patrol.interest, 0);
  assert.equal(distantGuard.interest, 0);
  world.lineClear = () => false;
  combat.update(.1, 1.1);
  assert.equal(partner.interest, 8.9, 'The shared alert expires without fresh sightings');
});

test('only two Harbor guards pursue at once and a reserve can replace a defeated guard', () => {
  const guards = [3, 4, 5, 6].map(x => ({
    ...enemy(x), home: { x, z: 0 }, guardPost: true, leash: 20, interest: 0, interestGrace: 6.5,
  }));
  const { combat } = fixture(guards, 5, () => 8, undefined, undefined, () => 2);
  combat.update(.1, 1);
  assert.deepEqual(guards.map(guard => guard.interest), [6.5, 6.5, 0, 0]);
  guards[0].alive = false;
  combat.update(.1, 1.1);
  assert.deepEqual(guards.slice(1).map(guard => guard.interest), [6.5, 6.5, 0]);
});

test('a goose breaks off after a bite and returns toward its post before it can notice the hero again', () => {
  const bird = { ...enemy(1), home: { x: 7, z: 0 }, leash: 20, interest: 4, interestGrace: 4, recoveryAfterBite: 2.2 };
  const { combat, player, world, bites } = fixture([bird], 5, () => 8);
  world.chase = (x, z, tx, tz) => ({ x: tx - x, z: tz - z });
  combat.update(.1, 1);
  assert.equal(player.hp, 4);
  assert.equal(bird.interest, 0);
  player.invulnerable = 0;
  combat.update(.1, 2);
  assert.ok(bird.x > 1);
  assert.equal(bites.length, 1);
});

test('pursuit obeys navigation and a wall prevents a bite even at close range', () => {
  const actor = enemy(5), f = fixture([actor]);
  f.combat.update(.1, 1);
  assert.ok(Math.abs(actor.x - 4.9) < 1e-9);
  actor.x = 0; f.world.lineClear = () => false;
  f.combat.update(.1, 1.1);
  assert.equal(f.player.hp, 5); assert.equal(f.bites.length, 0);
  assert.equal(f.moves.length, 2);
});

test('nearby enemies still separate while distant enemies leave steering unchanged', () => {
  const first = enemy(4), nearby = enemy(4), distant = enemy(9);
  nearby.z = .4; distant.z = 8;
  const f = fixture([first, nearby, distant]);
  f.combat.update(.1, 1);
  assert.ok(first.z < 0, 'The nearby enemy deflects pursuit');
  assert.equal(distant.z, 8, 'A distant actor does not add separation');
});

test('a navigation clamp beyond the proposed step still checks spacing against other geese', () => {
  const first = { ...enemy(3), home: { x: 3, z: 0 }, interest: 4, interestGrace: 4, leash: 20 };
  const other = enemy(9);
  const { combat, world } = fixture([first, other], 5, () => 10);
  world.move = actor => { actor.x = 9; };
  combat.update(.1, 1);
  assert.equal(first.x, 3);
});

test('geese sprint after a retreating hero and turn quickly around a corner', () => {
  const actor = { ...enemy(-6), speed: 1.2 };
  const { combat, player, world } = fixture([actor]);
  player.speed = 3.6;
  world.chase = (x, z, tx, tz) => ({ x: tx - x, z: tz - z });
  const dt = 1 / 60;
  for (let frame = 0; frame < 60; frame++) {
    player.x += player.speed * dt;
    combat.update(dt, frame * dt, player.speed * dt, 0);
  }
  assert.ok(actor.x > -3.5 && actor.x < -2.9);

  player.z += player.speed * dt;
  world.chase = () => ({ x: 0, z: 1 });
  const sprintHeading = actor.root.rotation.y;
  combat.update(dt, 1, 0, player.speed * dt);
  const sprintTurn = Math.abs(actor.root.rotation.y - sprintHeading);
  assert.ok(actor.z > 2 * actor.speed * dt);

  const oldZ = actor.z, walkHeading = actor.root.rotation.y;
  combat.update(dt, 1 + dt);
  assert.ok(Math.abs(actor.z - oldZ - actor.speed * dt) < 1e-9);
  assert.ok(sprintTurn > 2 * Math.abs(actor.root.rotation.y - walkHeading));
});

test('geese can nip a retreating hero at close range and a head start allows escape', () => {
  const actor = enemy(-1.2);
  const { combat, player, world } = fixture([actor]);
  player.speed = 3.6;
  world.chase = (x, z, tx, tz) => ({ x: tx - x, z: tz - z });
  const dt = 1 / 60;
  player.x += player.speed * dt;
  combat.update(dt, 0, player.speed * dt, 0);
  assert.equal(player.hp, 4);
  assert.equal(actor.x, -1.2);

  actor.x = -4;
  for (let frame = 0; frame < 96; frame++) {
    player.z += player.speed * dt;
    combat.update(dt, frame * dt, 0, player.speed * dt);
    assert.ok(Math.hypot(player.x - actor.x, player.z - actor.z) >= 2.6 - 1e-9);
  }
  assert.equal(player.hp, 4);
});

test('arrival opens the wings, flares, then folds at the post before pursuit', () => {
  const bird = enemy(-2);
  bird.arrival = { startX: -2, startZ: 0, targetX: 0, targetZ: 0, height: 1, duration: 1, elapsed: 0 };
  bird.root.scale = { setScalar() {} };
  const f = fixture([bird]);
  f.combat.update(.09, .09);
  assert.ok(bird.airborne && bird.wingOpen > 0 && bird.wingOpen < 1);
  f.combat.update(.41, .5);
  assert.equal(bird.wingFlapAmount, 1);
  f.combat.update(.4, .9);
  assert.ok(bird.landingLift > 0 && bird.flightExtension < .3);
  f.combat.update(.1, 1);
  assert.equal(bird.airborne, false);
  assert.equal(bird.wingOpen, 1);
  f.combat.update(.23, 1.23);
  assert.ok(Math.abs(bird.wingOpen - .5) < .001 && bird.x === 0);
  f.combat.update(.24, 1.47);
  assert.equal(bird.arrival, null);
  assert.equal(bird.wingOpen, 0);
  assert.equal(f.bites.length, 0);
});

test('a goose notices nearby players, remembers briefly, then returns to its own post', () => {
  const bird = { ...enemy(12), home: { x: 12, z: 0 }, noticeRange: 8, leash: 25, interest: 0, interestGrace: 2 };
  const { combat, player, world } = fixture([bird]);
  world.chase = (x, z, tx, tz) => ({ x: tx - x, z: tz - z });
  combat.update(.25, 0);
  assert.equal(bird.x, 12);
  player.x = 6;
  combat.update(.25, .25);
  assert.ok(bird.x < 12);
  player.x = 0;
  const before = bird.x;
  combat.update(.25, .5);
  assert.ok(bird.x < before);
  for (let i = 0; i < 20; i++) combat.update(.25, .75 + i * .25);
  assert.ok(Math.abs(bird.x - bird.home.x) <= .2);
});

test('an aggressive goose recruits visible patrols into distinct slots and leaves cache guards at their posts', () => {
  const patrol = (x, z, extra) => ({
    ...enemy(x), z, home: { x, z }, noticeRange: 6, leash: 35, interest: 0, interestGrace: 4, ...extra,
  });
  const leader = patrol(10, 0, { berserk: true, noticeRange: 14, interestGrace: 12 });
  const left = patrol(13, -2), right = patrol(13, 2), guard = patrol(14, 0, { guardPost: true });
  const { combat, player, world } = fixture([left, right, guard, leader]);
  world.chase = (x, z, tx, tz) => ({ x: tx - x, z: tz - z });
  combat.update(1 / 60, 0);
  assert.ok(leader.interest > 0);
  assert.equal(left.packLeader, leader);
  assert.equal(right.packLeader, leader);
  assert.notEqual(left.packSlot, right.packSlot);
  assert.ok(!guard.packLeader);
  player.x = -30;
  combat.update(1 / 60, 1);
  assert.ok(!left.packLeader && !right.packLeader);
});

test('ordinary geese notice at 1.75 spray lengths and aggressive geese see 1.5 times farther', () => {
  for (const [distance, berserk, notices] of [[14, false, true], [14.01, false, false], [21, true, true], [21.01, true, false]]) {
    const bird = { ...enemy(distance), home: { x: distance, z: 0 }, berserk, leash: 25, interest: 0, interestGrace: 3 };
    const { combat } = fixture([bird], 5, () => 8);
    combat.update(1 / 60, 0);
    assert.equal(bird.interest > 0, notices);
  }
});

test('a low pass banks, commits to its heading and lands after the player dodges', () => {
  const bird = { ...enemy(-6), home: { x: -6, z: 0 }, interest: 0, interestGrace: 4,
    leash: 20, noticeRange: 12, hitHeight: .5, gait: 0 };
  const { combat, player, world, bites } = fixture([bird]);
  player.speed = 3.6;
  world.chase = (x, z, tx, tz) => ({ x: tx - x, z: tz - z });
  const dt = 1 / 60;
  let time = 0;
  function step(dz = 0) {
    player.z += dz;
    time += dt;
    combat.update(dt, time, 0, dz);
  }
  for (let i = 0; i < 18; i++) step(player.speed * dt);
  assert.ok(bird.airborne && bird.hitHeight > 1 && Math.abs(bird.bank) > .05);
  for (let i = 0; i < 90 && !bird.swoop?.committed; i++) step();
  assert.ok(bird.swoop?.committed);
  const yaw = bird.swoop.yaw;
  for (let i = 0; i < 25; i++) step(-player.speed * dt);
  assert.equal(bird.swoop.yaw, yaw);
  for (let i = 0; i < 10; i++) step(-player.speed * dt);
  assert.equal(bird.swoop, null);
  assert.equal(bird.airborne, false);
  assert.equal(bird.hitHeight, .5);
  assert.equal(bird.wingOpen, 0);
  assert.equal(bites.length, 0);
});
