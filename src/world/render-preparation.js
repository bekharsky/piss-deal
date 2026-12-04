import * as THREE from 'three';

// Compile hidden effects before play. Keep ordinary animation paused until this
// promise settles so first-use shader setup does not interrupt gameplay.
export async function prepareScene(renderer, scene, camera, draw = () => renderer.render(scene, camera), { root = scene, fadeMaterials = null } = {}) {
  const target = new THREE.WebGLRenderTarget(1, 1);
  const previousTarget = renderer.getRenderTarget();
  const opaqueMaterials = new Set(), textures = new Set(), transmissionMeshes = [], prewarmMeshes = [];
  const shadowCasters = [];
  root.traverse(node => {
    if (node.userData.prewarmShadow && !node.visible) shadowCasters.push(node);
    if (!node.isMesh) return;
    if (node.userData.prewarm) prewarmMeshes.push([node, node.visible]);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (root === scene && !material.transparent && !material.alphaHash
        && (!fadeMaterials || fadeMaterials.includes(material))) opaqueMaterials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      if (material.transmission > 0 && !node.visible) transmissionMeshes.push(node);
    }
  });
  try {
    // Effects hidden until their first use should not pay shader compilation
    // during gameplay. Their empty geometry keeps this warm-up invisible.
    for (const [mesh] of prewarmMeshes) mesh.visible = true;
    // Materials with alpha hashing already use one program at every opacity.
    // Warm both passes for the remaining effects, including the hero's hit flash.
    for (const transparent of opaqueMaterials.size ? [true, false] : [false]) {
      for (const material of opaqueMaterials) {
        material.transparent = transparent;
        material.needsUpdate = true;
      }
      for (const output of [target, previousTarget]) {
        let compilation;
        try {
          renderer.setRenderTarget(output);
          compilation = renderer.compileAsync(root, camera, scene);
        } finally {
          renderer.setRenderTarget(previousTarget);
        }
        await compilation;
      }
    }
    for (const texture of textures) renderer.initTexture(texture);
    // Three creates depth programs on the first shadow draw, including for
    // characters that enter later. Keep that draw off the visible canvas.
    if (shadowCasters.length) {
      try {
        for (const caster of shadowCasters) caster.visible = true;
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      } finally {
        for (const caster of shadowCasters) caster.visible = false;
        renderer.setRenderTarget(previousTarget);
      }
    }
    // Prepare transmission targets and first-frame allocations behind loading.
    for (const mesh of transmissionMeshes) mesh.visible = true;
    draw();
  } finally {
    for (const material of opaqueMaterials) {
      if (material.transparent) {
        material.transparent = false;
        material.needsUpdate = true;
      }
    }
    for (const mesh of transmissionMeshes) mesh.visible = false;
    for (const [mesh, visible] of prewarmMeshes) mesh.visible = visible;
    renderer.setRenderTarget(previousTarget);
    target.dispose();
  }
}
