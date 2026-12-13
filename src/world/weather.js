import * as THREE from 'three';

const conditions = {
  celebration: { horizon: '#334967', sky: '#111d3d', cloud: '#54627c', cloudiness: .3, sun: '#ffe0bd', fill: '#bfd8ff', bounce: '#6e627a', direct: 2.15, ambient: 1.65, shadow: .72, near: 45, far: 145 },
  clear: { horizon: '#f2ac91', sky: '#46417e', cloud: '#ffcbac', cloudiness: .42, sun: '#ffbf82', fill: '#aac6ff', bounce: '#927096', direct: 2.45, ambient: 1.55, shadow: .86, near: 36, far: 121 },
  rain: { horizon: '#8996bd', sky: '#21305a', cloud: '#706f99', cloudiness: .92, sun: '#ffccb1', fill: '#9abaff', bounce: '#775683', direct: 1.3, ambient: 1.55, shadow: .55, near: 30, far: 96 },
  snow: { horizon: '#958ebc', sky: '#172951', cloud: '#aa9cc4', cloudiness: .62, sun: '#ffcea0', fill: '#92afff', bounce: '#846895', direct: 1.45, ambient: 1.36, shadow: .77, near: 26, far: 88 },
};

export function chooseWeather(roll) {
  return roll < .25 ? 'clear' : roll < .32 ? 'rain' : 'snow';
}

function createSky() {
  const uniforms = {
    horizon: { value: new THREE.Color() }, sky: { value: new THREE.Color() }, cloud: { value: new THREE.Color() },
    cloudiness: { value: 0.5 }, skyTime: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, depthTest: true,
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        vec3 p = mat3(viewMatrix) * position;
        vec4 clip = projectionMatrix * vec4(p, 1.);
        gl_Position = clip.xyww;
      }`,
    fragmentShader: `
      varying vec3 direction;
      uniform vec3 horizon, sky, cloud;
      uniform float cloudiness, skyTime;
      void main() {
        vec3 d = normalize(direction);
        vec3 colour = mix(horizon, sky, smoothstep(-.17, .24, d.y));
        // Slow layered cloud banks keep the city sky from reading as a flat fill.
        vec2 p = d.xz / max(.28, d.y + .62) + vec2(skyTime * .012, -skyTime * .004);
        float cloudForm = .5
          + .18 * sin(p.x * 2.8 + p.y * 1.2 + sin(p.y * 1.4))
          + .15 * cos(p.y * 3.2 - p.x * 1.8)
          + .09 * sin(p.x * 6.3 + p.y * 5.1);
        float cloudCoverage = smoothstep(.36, .72, cloudForm + cloudiness * .12);
        float cloudAmount = cloudiness * (.17 + .48 * cloudCoverage) * smoothstep(-.35, .08, d.y);
        gl_FragColor = vec4(mix(colour, cloud, clamp(cloudAmount, 0., .72)), 1.);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material);
  dome.name = 'Baltic sky'; dome.frustumCulled = false; dome.renderOrder = 1000;
  return dome;
}

function createPrecipitation(count) {
  const seeds = new Float32Array(count * 4);
  // Local deterministic seeds keep particle count and restarts independent of gameplay rolls.
  let seed = 7823;
  for (let i = 0; i < seeds.length; i++) seeds[i] = (seed = seed * 16807 % 2147483647) / 2147483647;
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry().copy(quad);
  quad.dispose();
  geometry.setAttribute('drop', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    uniforms: { seconds: { value: 0 }, travel: { value: 0 }, snow: { value: 0 } },
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute vec4 drop;
      uniform float seconds, travel, snow;
      varying vec2 shape;
      varying float opacity;
      void main() {
        const vec3 volume = vec3(50., 22., 65.);
        float t = seconds * (.8 + .36 * drop.w);
        vec3 p = drop.xyz * volume;
        p.y -= t * mix(14., 1.7, snow);
        p.x += t * mix(2.8, .8, snow) + snow * .6 * sin(t*1.15 + drop.z*24.);
        p.z += travel;
        vec2 centre = cameraPosition.xz - vec2(0., 21.);
        p.xz = mod(p.xz - centre + volume.xz * .5, volume.xz) - volume.xz * .5 + centre;
        p.y = mod(p.y, volume.y);
        vec4 view = viewMatrix * vec4(p, 1.);
        opacity = (.55 + .45*drop.w) * smoothstep(2.,7.,-view.z) * (1.-smoothstep(40.,51.,-view.z));
        float size = (.65 + .65 * drop.w);
        view.xy += vec2(position.x*mix(.026,.106,snow) - position.y*mix(.105,0.,snow),
                        position.y*mix(.56,.106,snow)) * size;
        gl_Position = projectionMatrix * view;
        shape = 2.*uv - 1.;
      }`,
    fragmentShader: `
      varying vec2 shape;
      varying float opacity;
      uniform float snow;
      void main() {
        float edge = 1. - smoothstep(.60, 1., length(shape));
        gl_FragColor = vec4(mix(vec3(.65,.80,.90),vec3(.97,.98,1.),snow),
                            edge * opacity * mix(.52,.88,snow));
        #include <colorspace_fragment>
      }`,
  });
  const field = new THREE.Mesh(geometry, material);
  field.name = 'Precipitation'; field.frustumCulled = false;
  return field;
}

// Keep snow particles in street coordinates so lane changes leave a curved wake
// even on scrolling courses where the runner stays at z = 0.
function createPowderTrail() {
  const count = 80;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  positions.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', positions);
  const trail = new THREE.Points(geometry, new THREE.PointsMaterial({
    color: '#e5f5ff', size: .13, opacity: .8, transparent: true, depthWrite: false, toneMapped: false,
  }));
  trail.frustumCulled = false;
  const particles = Array.from({ length: count }, () => ({ age: 1, lifetime: 0 }));
  let lastX, lastZ, index = 0, remainder = 0;
  function reset() {
    if (lastX === undefined && !trail.visible) return;
    lastZ = undefined;
    trail.visible = false;
    lastX = undefined;
    remainder = 0;
    for (const particle of particles) particle.age = 1;
  }
  function update(dt, player, travel) {
    const x = player.x, z = player.z - travel;
    const dx = x - (lastX ?? x), dz = z - (lastZ ?? z);
    const length = Math.hypot(dx, dz);
    if (length > 2) reset();
    else if (length > 0) {
      const spacing = .075;
      for (let d = spacing - remainder; d <= length; d += spacing) {
        const particle = particles[index];
        const side = Math.sin(index * 2.4) * .46;
        particle.x = lastX + (dx * d + dz * side) / length;
        particle.z = lastZ + (dz * d - dx * side) / length;
        particle.vx = dz / length * side * 2;
        particle.vz = -dx / length * side * 2;
        particle.age = -dt * d / length;
        particle.lifetime = .24 + .18 * (index % 7) / 6;
        index = (index + 1) % count;
      }
      remainder = (remainder + length) % spacing;
    }
    lastX = x;
    lastZ = z;
    let visible = 0;
    for (const particle of particles) {
      particle.age += dt;
      const t = particle.age;
      if (t >= particle.lifetime) continue;
      positions.setXYZ(visible++, particle.x + t * particle.vx, .045 + 6 * t * (particle.lifetime - t),
        particle.z + t * particle.vz + travel);
    }
    trail.visible = visible > 0;
    geometry.setDrawRange(0, visible);
    if (visible) positions.needsUpdate = true;
  }
  reset();
  return { trail, reset, update };
}

export function createWeather(scene, fill, sun, { compact = false } = {}) {
  const sky = createSky(), field = createPrecipitation(compact ? 1050 : 1950);
  const powder = createPowderTrail();
  scene.add(sky, field, powder.trail);
  const surfaceWeather = { value: new THREE.Vector2() }, travel = field.material.uniforms.travel;
  const treated = new WeakSet();
  const fog = new THREE.Fog(0, 40, 130);

  function treatSurface(material) {
    if (!material.isMeshStandardMaterial || treated.has(material)) return;
    treated.add(material);
    material.onBeforeCompile = shader => {
      shader.uniforms.surfaceWeather = surfaceWeather;
      shader.uniforms.courseTravel = travel;
      shader.vertexShader = 'varying vec3 cityPosition;\n' + shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        vec4 cityVertex = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          cityVertex = instanceMatrix * cityVertex;
        #endif
        cityPosition = (modelMatrix * cityVertex).xyz;`);
      shader.fragmentShader = 'varying vec3 cityPosition; uniform vec2 surfaceWeather; uniform float courseTravel;\n' +
        shader.fragmentShader.replace('#include <normal_fragment_maps>', `
          #include <normal_fragment_maps>
          vec3 n = inverseTransformDirection(normal, viewMatrix);
          diffuseColor.rgb *= mix(vec3(.87,.94,1.02),vec3(1.07,1.,.92),smoothstep(-.2,.7,dot(n,vec3(-.6,.6,.4))));
          float pool = 0.;
          if (surfaceWeather.x + surfaceWeather.y > 0.) {
            // Undo course scrolling so wet patches travel with the paving.
            vec2 p = cityPosition.xz - vec2(0.,courseTravel);
            float brush = .5 + .22*sin(.83*p.x+.17*p.y + 1.3*sin(.41*p.y))
                            + .15*sin(1.93*p.x-.36*p.y) + .10*cos(3.8*p.x+.69*p.y);
            // The open water lies below the quays. Roofs can take a deeper
            // dusting than the street, where markings must remain legible.
            float top = smoothstep(.22,.86,n.y) * smoothstep(-.15,-.07,cityPosition.y);
            float raised = smoothstep(.15,1.9,cityPosition.y);
            float wet = surfaceWeather.x * top;
            pool = wet * smoothstep(.49,.9,brush) * (1.-.65*raised);
            float frost = surfaceWeather.y * top * (.045 + .24*brush + .57*raised);
            float baseValue = dot(diffuseColor.rgb, vec3(.22,.68,.10));
            diffuseColor.rgb *= 1.-.42*wet;
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.46,.61,.94)*(.58+.42*smoothstep(.02,.55,baseValue)),frost);
            float ice = surfaceWeather.y * top * (1.-raised) * smoothstep(.24,.83,brush);
            diffuseColor.rgb *= mix(vec3(1.), vec3(.38,.49,.79), surfaceWeather.y * (1.-raised));
            roughnessFactor = mix(roughnessFactor,.34,max(pool, ice));
          }
        `).replace('#include <opaque_fragment>', `
          float grazing = 1.-abs(dot(normal,normalize(vViewPosition)));
          outgoingLight = mix(outgoingLight,vec3(.23,.34,.40),pool * (.035+.21*grazing*grazing));
          #include <opaque_fragment>`);
    };
    material.needsUpdate = true;
  }

  function prepareSurfaces(mapRoot) {
    // Traffic templates and occupied slots keep their painted figure finish.
    function visit(node) {
      if (node.userData.runnerTraffic) return;
      if (node.isMesh) {
        if (Array.isArray(node.material)) node.material.forEach(treatSurface);
        else treatSurface(node.material);
      }
      node.children.forEach(visit);
    }
    visit(mapRoot);
  }

  function enter(kind, mapRoot, fogLimit = Infinity) {
    powder.reset();
    const look = conditions[kind];
    prepareSurfaces(mapRoot);
    for (const key of ['sky','horizon','cloud']) sky.material.uniforms[key].value.set(look[key]);
    sky.material.uniforms.cloudiness.value = look.cloudiness;
    fog.color.set(look.horizon); fog.near = look.near; fog.far = Math.min(look.far, fogLimit);
    scene.background = fog.color; scene.fog = fog;
    sun.color.set(look.sun); sun.intensity = look.direct; sun.shadow.intensity = look.shadow;
    fill.color.set(look.fill); fill.groundColor.set(look.bounce); fill.intensity = look.ambient;
    surfaceWeather.value.set(Number(kind === 'rain'), Number(kind === 'snow'));
    field.visible = kind === 'rain' || kind === 'snow';
    field.material.uniforms.snow.value = Number(kind === 'snow');
    field.material.uniforms.seconds.value = 0; travel.value = 0;
  }
  return {
    enter, prepareSurfaces,
    update(dt, distance, player) {
      if (player && field.material.uniforms.snow.value) powder.update(dt, player, distance);
      else powder.reset();
      field.material.uniforms.seconds.value += dt;
      sky.material.uniforms.skyTime.value += dt;
      travel.value = distance;
    },
    dispose() {
      for (const mesh of [sky, field, powder.trail]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); }
    },
  };
}
