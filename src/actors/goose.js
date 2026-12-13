import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

// A barnacle goose: cream face/belly, black neck, breast, bill and feet,
// warm grey barred wings. One skinned draw call, shared by the whole flock.
// +Z is forward, matching the ground enemy controller.
const WING_ROOT_X = .255;
export const WING_FLAP_AMPLITUDE = 1.35;
export const WING_FLAP_SPEED = 19;
const WING_SPREAD_AXIS = new THREE.Vector3(0, 1, 0);
const WING_FLAP_AXIS = new THREE.Vector3(0, 0, 1);
const FOLDED_FAN_ROLL = .92;
const WING_FOLDED_YAW = Math.PI + Math.PI / 36;
const WING_FOLDED_ROLL = 3 * Math.PI / 4;
// The sculpted feather bars face up and slightly toward the head when spread.
const WING_SPREAD_ROLL = THREE.MathUtils.degToRad(64);

function poseWing(wing, twist, side, open) {
  const yaw = THREE.MathUtils.lerp(WING_FOLDED_YAW, Math.PI / 2, open);
  const roll = THREE.MathUtils.lerp(WING_FOLDED_ROLL, WING_SPREAD_ROLL, open);
  // Twist along the wing span so the tips still sweep in the horizontal plane.
  twist.setFromAxisAngle(WING_FLAP_AXIS, side * roll);
  wing.quaternion.setFromAxisAngle(WING_SPREAD_AXIS, side * yaw).multiply(twist);
}

function buildGooseTemplate() {
  const origins = [[0, 0, 0], [0, .76, .34], [-.15, .31, -.06], [.15, .31, -.06], [-WING_ROOT_X, .71, .24], [WING_ROOT_X, .71, .24]];
  const names = ['goose-body', 'goose-neck', 'goose-leg-left', 'goose-leg-right', 'goose-wing-left', 'goose-wing-right'];
  const bones = origins.map((pivot, index) => {
    const bone = new THREE.Bone(); bone.name = names[index]; bone.position.set(...pivot); return bone;
  });
  for (const bone of bones.slice(1)) bones[0].add(bone);
  const head = new THREE.Bone();
  head.name = 'goose-head';
  head.position.set(0, .65, .115);
  bones[1].add(head);
  bones.push(head);
  bones.slice(4, 6).forEach((wing, i) => {
    const tip = new THREE.Bone();
    tip.name = i ? 'goose-tip-right' : 'goose-tip-left';
    tip.position.z = .48;
    wing.add(tip);
    bones.push(tip);
  });
  const jaw = new THREE.Bone();
  jaw.name = 'goose-jaw';
  jaw.position.set(0, -.063, .16);
  head.add(jaw);
  bones.push(jaw);
  // The trailing feathers wrap over the spine when the wrist folds.
  for (const wing of bones.slice(4, 6)) {
    const fan = new THREE.Bone();
    fan.name = wing.name.replace('wing', 'fan');
    wing.add(fan);
    bones.push(fan);
  }
  for (const leg of bones.slice(2, 4)) {
    const ankle = new THREE.Bone();
    ankle.name = leg.name.replace('leg', 'ankle');
    ankle.position.set(0, -.26, 0);
    leg.add(ankle);
    bones.push(ankle);
  }
  const beak = new THREE.Object3D(); beak.name = 'goose-bill-tip';
  beak.position.set(0, -.055, .40); head.add(beak);
  bones[0].updateMatrixWorld(true);
  const pivots = bones.map(bone => new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).toArray());
  const pieces = [];
  function piece(geometry, color, bone = 0, fan = false) {
    geometry.deleteAttribute('uv');
    if (bone === 4 || bone === 5) {
      const side = bone === 4 ? -1 : 1;
      geometry.rotateZ(-side * Math.atan2(.06, .04));
    }
    geometry.translate(...pivots[bone]);
    const count = geometry.attributes.position.count;
    const weights = new Float32Array(count * 4), indices = new Uint16Array(count * 4);
    for (let i = 0; i < count; i++) { weights[i * 4] = 1; indices[i * 4] = bone; }
    if (bone === 4 || bone === 5) {
      for (let i = 0; i < count; i++) {
        const span = geometry.attributes.position.getZ(i) - pivots[bone][2];
        const tipWeight = THREE.MathUtils.smoothstep(span, .36, .65);
        if (fan) indices[i * 4] = bone + 6;
        indices[i * 4 + 1] = bone + 3;
        weights[i * 4] = 1 - tipWeight;
        weights[i * 4 + 1] = tipWeight;
      }
    }
    if (!geometry.hasAttribute('color')) {
      const colors = new Float32Array(count * 3), shade = new THREE.Color(color);
      for (let i = 0; i < count; i++) shade.toArray(colors, i * 3);
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    }
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    pieces.push(geometry);
  }
  function oval(color, position, scale, bone = 0, rotation = 0, detail = 10) {
    piece(new THREE.SphereGeometry(1, detail, Math.floor(detail * .7)).scale(...scale).rotateX(rotation).translate(...position), color, bone);
  }
  // Join closed cross sections along +Z. Each ring describes its own
  // centreline, profile and plumage, including the underside of the bird.
  function loft(rows, color, bone, { vertical = false, sides = 12, tint, fan = false } = {}) {
    const vertices = [], colors = [], triangles = [];
    for (const [row, [z, y, width, height, x = 0]] of rows.entries()) {
      for (let i = 0; i < sides; i++) {
        const angle = i * 2 * Math.PI / sides;
        const rise = Math.sin(angle);
        const offset = y + height * rise;
        vertices.push(x + width * Math.cos(angle), vertical ? z : offset, vertical ? -offset : z);
        const shade = tint ? tint(z, rise) : color;
        colors.push(...new THREE.Color(shade).toArray());
        if (!row) continue;
        const a = (row - 1) * sides + i, b = (row - 1) * sides + (i + 1) % sides;
        triangles.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
    const last = (rows.length - 1) * sides;
    for (let i = 1; i < sides - 1; i++) triangles.push(0, i + 1, i, last, last + i, last + i + 1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(triangles);
    geometry.computeVertexNormals();
    piece(geometry, color, bone, fan);
  }

  const ink = '#161d2a', ivory = '#fff5db', mantle = '#967456';
  // A high stern, deep keel, pale flanks and a continuous black bib.
  loft([
    [-.81, .65, .072, .044], [-.69, .59, .205, .14], [-.49, .56, .299, .226],
    [-.24, .55, .356, .303], [.04, .56, .361, .334], [.21, .59, .326, .329],
    [.28, .61, .305, .312], [.4, .65, .26, .27], [.52, .69, .177, .19], [.585, .73, .055, .074],
  ], mantle, 0, { sides: 16, tint(z, rise) {
    if (z >= .28 && rise > -.71) return ink;
    if (z < -.49 || rise < -.36) return ivory;
    return rise > .38 ? mantle : '#d4b68f';
  } });
  for (let i = -3; i <= 3; i++) {
    const end = -.97 + .013 * Math.abs(i);
    loft([[end, .692, .027, .009, i * .065], [end + .045, .687, .048, .022, i * .062],
      [-.68, .674, .055, .043, i * .045], [-.46, .71, .04, .03, i * .03]], '#303343', 0, { sides: 4 });
  }

  // The throat curves back above the breast and forward beneath the skull.
  loft([[-.12, .025, .188, .188], [.015, -.005, .179, .173], [.14, -.028, .131, .13],
    [.29, -.022, .106, .11], [.46, -.044, .093, .105], [.57, -.084, .104, .11],
    [.635, -.115, .112, .098]], ink, 1, { vertical: true });
  loft([[-.172, .002, .045, .044], [-.135, .006, .121, .119], [-.084, .01, .156, .155],
    [-.057, .014, .167, .166], [.021, .016, .175, .173], [.105, .008, .151, .146],
    [.158, -.008, .12, .108], [.207, -.032, .077, .065]], ink, 6, {
    sides: 20, tint(z, rise) {
      if (z < -.06 || rise > .6 || (z < .1 && rise < -.82)) return ink;
      return ivory;
    },
  });
  for (const side of [-1, 1]) {
    oval('#32232a', [side * .156, .039, .079], [.024, .036, .037], 6, 0, 8);
    oval('#fff9dc', [side * .176, .051, .089], [.008, .009, .009], 6, 0, 6);
  }
  loft([[.138, -.01, .091, .065], [.206, -.021, .087, .055], [.27, -.038, .074, .036],
    [.355, -.052, .063, .028], [.393, -.064, .047, .021], [.409, -.077, .025, .012]], '#273042', 6);
  loft([[0, 0, .068, .024], [.085, -.006, .075, .027], [.175, -.015, .062, .022],
    [.226, -.018, .035, .012]], ink, 9, { sides: 8, tint: (z, rise) => rise > .8 ? '#ab4141' : ink });

  for (const [side, bone] of [[-1, 4], [1, 5]]) {
    // Layer short, scalloped secondaries under the saddle. The longer
    // primaries fan apart beyond the wrist, with a swept leading edge.
    for (let i = 0; i < 7; i++) {
      const start = .015 + .079 * i;
      const back = .224 + .042 * Math.sin(i * .49);
      loft([[start, -.022, .068, .02, side * .06],
        [start + .12, -.016, .102, .028, side * .155],
        [start + .19, -.014, .072, .023, side * (back - .038)],
        [start + .228, -.016, .024, .009, side * back]],
      i % 2 ? '#735044' : '#855e49', bone, { sides: 4, fan: true });
    }
    const primaries = ['#353440', '#433c43', '#504447', '#594940', '#674e42', '#735444'];
    for (const [i, shade] of primaries.entries()) {
      const tip = 1.075 - i * .048;
      const sweep = -.09 + i * .069;
      loft([[.38, -.012, .052, .017, side * (sweep * .5 - .055)],
        [.65, -.009, .083, .031, side * (sweep * .72 - .054)],
        [tip - .115, -.007, .063, .024, side * (sweep - .046)],
        [tip - .026, .004, .036, .015, side * (sweep - .016)],
        [tip, .01, .009, .005, side * sweep]], shade, bone, { sides: 5 });
    }
    loft([[-.185, -.01, .084, .048], [-.07, .008, .152, .072], [.013, .014, .183, .091],
      [.19, .027, .213, .096], [.39, .03, .226, .089, side * -.015],
      [.55, .028, .217, .073, side * -.032], [.694, .025, .152, .051, side * -.07],
      [.802, .019, .064, .032, side * -.096], [.838, .016, .015, .009, side * -.115]],
    mantle, bone, { sides: 14, tint: (z, rise) => rise < 0 ? '#82634f' : z > .55 ? '#a67450' : '#c18d5c' });
    for (let i = 0; i < 5; i++) {
      const start = .01 + i * .097;
      const ridge = .133 - .009 * Math.abs(i - 2);
      loft([[start, ridge - .034, .04, .012, side * -.057],
        [start + .106, ridge, .084, .019, side * .017],
        [start + .18, ridge - .015, .065, .018, side * .084],
        [start + .218, ridge - .022, .024, .008, side * .127]],
      i % 2 ? '#ab7147' : '#b77f54', bone, { sides: 4 });
    }
  }

  for (const [bone, foot] of [[2, 12], [3, 13]]) {
    loft([[-.266, -.006, .031, .031], [-.215, .035, .026, .027],
      [-.126, .058, .037, .039], [-.085, .042, .032, .036], [.055, -.016, .055, .063]],
    '#30303a', bone, { vertical: true, sides: 7 });
    // Spread webbing behind three tapered toes.
    loft([[-.04, -.004, .025, .017], [.035, -.008, .055, .021],
      [.119, -.023, .095, .012], [.143, -.025, .084, .007]], '#393542', foot, { sides: 8 });
    for (const toe of [-1, 0, 1]) {
      loft([[.008, .001, .014, .015], [.113, -.015, .017, .014, toe * .075],
        [.201 - .035 * Math.abs(toe), -.031, .007, .006, toe * .106]], ink, foot, { sides: 5 });
    }
  }
  const geometry = mergeGeometries(pieces);
  for (const part of pieces) part.dispose();
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 }));
  mesh.name = 'Barnacle goose'; mesh.add(bones[0]); mesh.bind(new THREE.Skeleton(bones));
  const twist = new THREE.Quaternion();
  poseWing(bones[4], twist, -1, 0);
  poseWing(bones[5], twist, 1, 0);
  for (const [left, right] of [[bones[7], bones[8]], [bones[10], bones[11]]]) {
    left.rotation.z = FOLDED_FAN_ROLL;
    right.rotation.z = -FOLDED_FAN_ROLL;
  }
  mesh.updateMatrixWorld(true);
  mesh.castShadow = mesh.receiveShadow = true;
  // Include the neck lunge, legs and flapping wings in the shared culling bound.
  geometry.computeBoundingSphere();
  mesh.boundingSphere = geometry.boundingSphere.clone();
  mesh.boundingSphere.radius += 1.05;
  const scene = new THREE.Group(); scene.name = 'Barnacle goose template'; scene.add(mesh);
  return scene;
}

let gooseTemplate;

// The source is built once. Each owner gets disposable geometry and materials
// for its template, while its instances share those resources.
export function createGooseModel() {
  gooseTemplate ??= buildGooseTemplate();
  const model = clone(gooseTemplate);
  const mesh = model.children[0];
  mesh.geometry = mesh.geometry.clone();
  mesh.material = mesh.material.clone();
  return model;
}

export function createGooseModelInstance(template) {
  const model = clone(template);
  const mesh = model.children[0];
  return {
    model, mesh, goose: gooseRig(model),
    dispose() {
      model.removeFromParent();
      mesh.skeleton.dispose();
    },
  };
}

export function gooseRig(model) {
  return {
    neck: model.getObjectByName('goose-neck'),
    head: model.getObjectByName('goose-head'),
    jaw: model.getObjectByName('goose-jaw'),
    fans: ['goose-fan-left', 'goose-fan-right'].map(name => model.getObjectByName(name)),
    tips: ['goose-tip-left', 'goose-tip-right'].map(name => model.getObjectByName(name)),
    watchPhase: 0,
    beak: model.getObjectByName('goose-bill-tip'),
    ankles: ['goose-ankle-left', 'goose-ankle-right'].map(name => model.getObjectByName(name)),
    legs: ['goose-leg-left', 'goose-leg-right'].map(name => model.getObjectByName(name)),
    wings: ['goose-wing-left', 'goose-wing-right'].map(name => model.getObjectByName(name)),
    wingTwist: new THREE.Quaternion(),
    wingFlap: new THREE.Quaternion(),
  };
}

export function animateGoose(enemy, dt, attacking, speed = enemy.speed) {
  enemy.gait += dt * (enemy.airborne ? WING_FLAP_SPEED : attacking ? 9 : speed * 9);
  const phase = enemy.gait, stride = attacking ? .12 : .48 * Math.min(1, speed / .45);
  const wingOpen = THREE.MathUtils.clamp(enemy.wingOpen ?? (enemy.airborne ? 1 : 0), 0, 1);
  const wingFlapAmount = THREE.MathUtils.clamp(enemy.wingFlapAmount ?? (enemy.airborne ? 1 : 0), 0, 1);
  const extension = enemy.flightExtension ?? (enemy.airborne ? 1 : 0);
  const beat = Math.sin(phase);
  // A quicker power stroke and a longer recovery between beats.
  const stroke = phase - .28 * beat;
  const wingbeat = enemy.airborne ? Math.sin(stroke) * WING_FLAP_AMPLITUDE * wingFlapAmount
    : attacking ? .25 + beat * .1 : beat * .025 * stride;
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    const swing = -side * beat * stride;
    const step = Math.max(0, side * Math.cos(phase)) * stride;
    const leg = enemy.goose.legs[i];
    leg.rotation.x = THREE.MathUtils.lerp(swing, 1.48, extension);
    leg.position.y = .31 + (.14 * step - .26 * (1 - Math.cos(swing))) * (1 - extension);
    enemy.goose.ankles[i].rotation.x = THREE.MathUtils.lerp(.8 * step - swing, 1.45, extension);
    const wing = enemy.goose.wings[i];
    poseWing(wing, enemy.goose.wingTwist, side, wingOpen);
    // Extend the primaries out of the folded silhouette as the wing fans open.
    wing.scale.z = 1 + .46 * wingOpen;
    enemy.goose.fans[i].rotation.z = -side * FOLDED_FAN_ROLL * (1 - wingOpen);
    wing.scale.x = 1 + .26 * wingOpen;
    wing.scale.y = wing.scale.x;
    enemy.goose.wingFlap.setFromAxisAngle(WING_FLAP_AXIS, side * (wingbeat + (enemy.landingLift ?? 0)));
    wing.quaternion.premultiply(enemy.goose.wingFlap);
    // Flex the outer primaries behind the shoulder on each stroke reversal.
    const wrist = enemy.goose.tips[i];
    const recovery = .5 + .5 * Math.cos(stroke);
    wrist.rotation.z = enemy.goose.fans[i].rotation.z;
    wrist.rotation.x = (.42 * Math.cos(stroke) - .13 * Math.sin(stroke)) * wingFlapAmount;
    wrist.rotation.y = side * (.22 * recovery * wingFlapAmount);
  }
  const watching = !enemy.airborne && !attacking && speed < .05;
  enemy.goose.watchPhase += dt * .95;
  const scan = watching ? .27 * Math.sin(enemy.goose.watchPhase) : 0;
  const lunge = attacking ? .86 + beat * .24 : .34 * stride + Math.sin(phase) * .11 * stride
    + Math.sin(enemy.goose.watchPhase * 1.8) * .045;
  const neck = enemy.goose.neck;
  const jaw = enemy.goose.jaw;
  jaw.rotation.x = THREE.MathUtils.damp(jaw.rotation.x, attacking ? .34 + .22 * beat : 0, 24, dt);
  neck.rotation.x = THREE.MathUtils.damp(neck.rotation.x, THREE.MathUtils.lerp(lunge, 1.32, extension), 15, dt);
  neck.rotation.y = THREE.MathUtils.damp(neck.rotation.y, scan, 5, dt);
  enemy.goose.head.rotation.x = -neck.rotation.x * (.53 + .43 * extension);
  enemy.goose.head.rotation.y = scan * 1.4;
  enemy.goose.head.rotation.z = -(enemy.bank ?? 0) * extension * .68;
  enemy.body.position.y = .033 * (1 - beat) * extension + Math.abs(beat) * .0375 * stride * (1 - extension);
  enemy.body.rotation.z = (enemy.bank ?? 0) * extension + beat * .094 * stride * (1 - extension);
  enemy.body.rotation.x = attacking ? .06 : -.22 * (enemy.landingLift ?? 0);
}
