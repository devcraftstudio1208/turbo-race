// Dodav Gadi — Lightweight Three.js r150 Visual Pipeline
// Provides: Biome HDRI PMREM Lighting, Planar Reflections (water + wet road),
// Height-Layered Volumetric Fog & Light Shafts, Pooled Particle System,
// and Offscreen GLSL Color Grading + Highlight Bloom + Dynamic Nitro Vignette.

export const GRADE_PRESETS = {
  forest:   { exposure: 1.06, contrast: 1.09, saturation: 1.14, bloom: 0.22, shadowTint: [0.95, 1.00, 1.04], highTint: [1.05, 1.02, 0.95], vig: 0.26 },
  speedway: { exposure: 1.08, contrast: 1.12, saturation: 1.16, bloom: 0.24, shadowTint: [0.95, 0.98, 1.05], highTint: [1.04, 1.03, 0.98], vig: 0.24 },
  mumbai:   { exposure: 1.10, contrast: 1.13, saturation: 1.18, bloom: 0.30, shadowTint: [0.92, 1.01, 1.09], highTint: [1.10, 0.99, 0.88], vig: 0.30 },
  dubai:    { exposure: 1.22, contrast: 1.18, saturation: 1.26, bloom: 0.48, shadowTint: [0.89, 0.97, 1.14], highTint: [1.08, 0.96, 1.08], vig: 0.36 },
  desert:   { exposure: 1.06, contrast: 1.10, saturation: 1.12, bloom: 0.24, shadowTint: [1.02, 0.96, 0.90], highTint: [1.11, 1.02, 0.86], vig: 0.26 },
  manali:   { exposure: 1.05, contrast: 1.08, saturation: 1.08, bloom: 0.22, shadowTint: [0.90, 0.98, 1.10], highTint: [1.01, 1.03, 1.06], vig: 0.24 },
  monaco:   { exposure: 1.08, contrast: 1.11, saturation: 1.18, bloom: 0.26, shadowTint: [0.92, 1.02, 1.08], highTint: [1.06, 1.02, 0.94], vig: 0.25 }
};

export const REFLECTION_CONFIG = {
  dubai:    { water: false, roadWetness: 0.30, tint: 0x9bd7ff },
  mumbai:   { water: true,  roadWetness: 0.20, tint: 0xffd199 },
  monaco:   { water: true,  roadWetness: 0.18, tint: 0xbde6ff },
  manali:   { water: false, roadWetness: 0.14, tint: 0xdbeafe },
  forest:   { water: false, roadWetness: 0.08, tint: 0xcbe8ff },
  speedway: { water: false, roadWetness: 0.09, tint: 0xdbeafe },
  desert:   { water: false, roadWetness: 0.04, tint: 0xffe4b8 }
};

/**
 * 1. Biome-Specific Procedural HDRI PMREM Environment
 * Bakes high-dynamic-range sky zenith, horizon scatter, sun corona (>12x HDR),
 * and ground bounce into a PMREM cubemap tailored to each track.
 */
export function createBiomeHDREnvironment(THREE, renderer, mapDef) {
  if (!THREE?.PMREMGenerator || !renderer || !mapDef) return null;
  try {
    const isNight = mapDef.id === 'dubai';
    const isSunset = mapDef.id === 'mumbai';
    const isDesert = mapDef.id === 'desert';
    const isSnow = mapDef.id === 'manali';

    const envScene = new THREE.Scene();

    // Smooth vertex-colored HDR sky dome
    const domeGeo = new THREE.SphereGeometry(40, 32, 20);
    const pos = domeGeo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const zenith = new THREE.Color(mapDef.skyColor).multiplyScalar(isNight ? 0.55 : 1.9);
    const horizon = new THREE.Color(mapDef.fogColor).lerp(
      new THREE.Color(isNight ? 0x3b2d8a : isSunset ? 0xff9b42 : isDesert ? 0xffd27a : 0xffffff),
      isNight ? 0.45 : isSunset ? 0.65 : 0.4
    ).multiplyScalar(isNight ? 0.9 : 2.3);
    const nadir = new THREE.Color(mapDef.groundColor || 0x1e293b).multiplyScalar(isSnow ? 1.5 : isNight ? 0.25 : 0.65);

    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 40;
      if (y >= 0) c.copy(horizon).lerp(zenith, Math.pow(Math.min(1, y * 1.25), 0.65));
      else c.copy(horizon).lerp(nadir, Math.min(1, -y * 2.2));
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    envScene.add(new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

    // Key HDR sun or moon softbox aligned with the directional light vector
    const sunDir = new THREE.Vector3(240, 380, 180).normalize();
    const sunColor = isNight
      ? new THREE.Color(3.5, 4.4, 6.2)
      : isSunset
        ? new THREE.Color(15.0, 9.2, 4.6)
        : new THREE.Color(14.5, 13.8, 12.2);
    const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(4.5, 16, 12), new THREE.MeshBasicMaterial({ color: sunColor }));
    sunDisc.position.copy(sunDir).multiplyScalar(32);
    envScene.add(sunDisc);

    // Horizon specular reflection strips (for crisp car-body clearcoat roll)
    const strips = isNight
      ? [
          [-26, 5, -14, 2, 12, 18, 0.4, 4.8, 6.8],
          [26, 6, 10, 2, 14, 18, 6.8, 0.9, 4.6],
          [0, 3, -28, 22, 6, 2, 4.8, 3.6, 0.8],
          [0, 26, 0, 14, 0.5, 14, 1.4, 1.8, 3.2]
        ]
      : [
          [-28, 10, 12, 2, 8, 24, 5.5, 5.2, 4.4],
          [28, 12, -10, 2, 8, 24, 3.2, 4.4, 6.2],
          [0, 28, 0, 18, 0.5, 14, 4.2, 4.6, 5.2]
        ];
    for (const [x, y, z, w, h, d, r, g, b] of strips) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) }));
      m.position.set(x, y, z);
      envScene.add(m);
    }

    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.025, 0.1, 100);
    envScene.traverse(o => {
      o.geometry?.dispose?.();
      o.material?.dispose?.();
    });
    pmrem.dispose?.();
    return rt;
  } catch (err) {
    console.warn('[effects.js] Biome HDRI fallback:', err);
    return null;
  }
}

/**
 * 2. Height-Layered Volumetric Fog Patch (Three.js r150 MeshStandardMaterial hook)
 * Pools richer mist in valleys/water/roads while keeping peaks and sky crisp.
 */
export function applyVolumetricHeightFog(mat, THREE, options = {}) {
  if (!mat || typeof mat.onBeforeCompile !== 'function' || !THREE) return;
  const baseY = options.baseY ?? 0;
  const falloff = options.falloff ?? 0.032;
  const boost = options.boost ?? 1.45;
  const hazeCol = new THREE.Color(options.color ?? 0x93c5fd);

  mat.onBeforeCompile = shader => {
    shader.uniforms.uVolBaseY = { value: baseY };
    shader.uniforms.uVolFalloff = { value: falloff };
    shader.uniforms.uVolBoost = { value: boost };
    shader.uniforms.uVolColor = { value: hazeCol };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVolWorldPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvVolWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVolWorldPos;\nuniform float uVolBaseY;\nuniform float uVolFalloff;\nuniform float uVolBoost;\nuniform vec3 uVolColor;')
      .replace(
        '#include <fog_fragment>',
        `#include <fog_fragment>
        #ifdef USE_FOG
          float hDiff = max(0.0, vVolWorldPos.y - uVolBaseY);
          float hLayer = exp(-hDiff * uVolFalloff);
          float vDist = length(vVolWorldPos - cameraPosition);
          float volAmt = clamp((1.0 - exp(-vDist * 0.0022)) * hLayer * 0.42 * uVolBoost, 0.0, 0.62);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, uVolColor, 0.35), volAmt);
        #endif`
      );
  };
  mat.customProgramCacheKey = () => `volfog_${baseY}_${falloff}_${boost}_${hazeCol.getHex()}`;
}

/**
 * 2b. Volumetric Sun God-Rays & Night Streetlight Light Cones
 */
export function createVolumetricShafts(THREE, mapGroup, track, def) {
  if (!THREE?.CylinderGeometry || !THREE?.MeshBasicMaterial || !track?.PT?.length) return null;
  const group = new THREE.Group();
  const isNight = def.id === 'dubai';
  const shaftColor = isNight ? 0x38bdf8 : def.id === 'mumbai' ? 0xfdba74 : def.id === 'desert' ? 0xfef08a : 0xfff7ed;

  const coneGeo = new THREE.CylinderGeometry(isNight ? 0.6 : 12, isNight ? 8.5 : 42, isNight ? 28 : 260, 12, 1, true);
  // Soft vertical alpha gradient via vertex colors + additive blending
  const pos = coneGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const baseC = new THREE.Color(shaftColor);
  for (let i = 0; i < pos.count; i++) {
    const yNorm = (pos.getY(i) / (isNight ? 28 : 260)) + 0.5; // 0 bottom -> 1 top
    const fade = isNight ? Math.pow(yNorm, 1.15) * 0.28 : Math.sin(yNorm * Math.PI) * 0.14;
    colors[i * 3] = baseC.r * fade;
    colors[i * 3 + 1] = baseC.g * fade;
    colors[i * 3 + 2] = baseC.b * fade;
  }
  coneGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const coneMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: isNight ? 0.55 : 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false
  });

  if (isNight) {
    // Glowing volumetric cones beneath streetlights around the circuit
    const { N, PT, NOR, railOff } = { N: track.N, PT: track.PT, NOR: track.NOR, railOff: track.railOffset || (track.HW + 3.2) };
    for (let i = 0; i < N; i += 40) {
      const p = PT[i];
      const n = NOR[i];
      const side = (i / 40) % 2 === 0 ? 1 : -1;
      const m = new THREE.Mesh(coneGeo, coneMat);
      m.position.set(p.x + n.x * (railOff + 0.8) * side, p.y + 13.5, p.z + n.z * (railOff + 0.8) * side);
      group.add(m);
    }
  } else {
    // Diagonal sunbeams slicing across scenic circuit sections
    const sunDir = new THREE.Vector3(240, 380, 180).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), sunDir);
    for (let k = 0; k < 6; k++) {
      const idx = Math.floor((track.N * (k + 0.5)) / 6) % track.N;
      const p = track.PT[idx];
      const beam = new THREE.Mesh(coneGeo, coneMat);
      beam.quaternion.copy(q);
      beam.position.set(p.x + sunDir.x * 90, p.y + 115, p.z + sunDir.z * 90);
      group.add(beam);
    }
  }
  mapGroup.add(group);
  return group;
}

/**
 * 3. Real-Time Planar Reflections (Ocean Water + Wet/Glossy Track Asphalt)
 * Renders an inverted virtual camera into an offscreen RT with a clip plane.
 */
export class PlanarReflection {
  constructor(THREE, size = 512) {
    this.THREE = THREE;
    this.size = size;
    this.rt = null;
    this.vCam = null;
    this.clipPlane = null;
    this.overlays = [];
    this.enabled = false;
    this._texMatrix = null;
    this._init(size);
  }

  _init(size) {
    const T = this.THREE;
    if (!T?.WebGLRenderTarget || !T?.PerspectiveCamera || !T?.Plane || !T?.Matrix4) return;
    this.rt = new T.WebGLRenderTarget(size, size, {
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false
    });
    this.vCam = new T.PerspectiveCamera();
    this.clipPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    this._texMatrix = new T.Matrix4();
    this.enabled = true;
  }

  setSize(size) {
    if (!this.rt || this.size === size) return;
    this.size = size;
    this.rt.setSize(size, size);
  }

  attachOverlays(mapGroup, track, def) {
    this.clearOverlays();
    if (!this.enabled || !mapGroup || !track) return;
    const T = this.THREE;
    const cfg = REFLECTION_CONFIG[def.id] || REFLECTION_CONFIG.forest;
    this.planeY = cfg.water ? ((track.minY !== undefined ? track.minY : 0) - 2.0) : (track.PT[0]?.y || 0) + 0.14;

    const makeShaderMat = (strength, ripple) => new T.ShaderMaterial({
      uniforms: {
        uReflTex: { value: this.rt.texture },
        uTexMatrix: { value: this._texMatrix },
        uTint: { value: new T.Color(cfg.tint) },
        uStrength: { value: strength },
        uRipple: { value: ripple },
        uTime: { value: 0 }
      },
      vertexShader: `
        uniform mat4 uTexMatrix;
        varying vec4 vReflUv;
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vReflUv = uTexMatrix * wp;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D uReflTex;
        uniform vec3 uTint;
        uniform float uStrength;
        uniform float uRipple;
        uniform float uTime;
        varying vec4 vReflUv;
        varying vec3 vWorldPos;
        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(0.0, V.y), 2.4);
          vec2 uv = vReflUv.xy / max(0.0001, vReflUv.w);
          if (uRipple > 0.0) {
            uv.x += sin(vWorldPos.z * 0.18 + uTime * 2.1) * uRipple;
            uv.y += cos(vWorldPos.x * 0.16 + uTime * 1.7) * uRipple;
          }
          vec3 col = texture2D(uReflTex, clamp(uv, 0.002, 0.998)).rgb * uTint;
          float alpha = clamp((0.18 + fresnel * 0.82) * uStrength, 0.0, 0.65);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false
    });

    // Water planar reflection overlay for coastal circuits
    if (cfg.water) {
      const wMat = makeShaderMat(0.62, 0.007);
      const wMesh = new T.Mesh(new T.PlaneGeometry(2400, 2400), wMat);
      wMesh.rotation.x = -Math.PI / 2;
      wMesh.position.y = this.planeY + 0.02;
      wMesh.renderOrder = 1;
      mapGroup.add(wMesh);
      this.overlays.push({ mesh: wMesh, mat: wMat, planeY: this.planeY });
    }

    // Wet/glossy asphalt planar reflection ribbon following the track road surface
    if (cfg.roadWetness > 0.05 && track.PT?.length) {
      const pos = [];
      const idx = [];
      const N = track.N;
      const HW = track.HW;
      for (let i = 0; i <= N; i++) {
        const k = i % N;
        const p = track.PT[k];
        const n = track.NOR[k];
        pos.push(p.x - n.x * HW, p.y + 0.13, p.z - n.z * HW, p.x + n.x * HW, p.y + 0.13, p.z + n.z * HW);
        if (i < N) { const b = i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
      const rg = new T.BufferGeometry();
      rg.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      rg.setIndex(idx);
      const rMat = makeShaderMat(cfg.roadWetness, 0.0012);
      const rMesh = new T.Mesh(rg, rMat);
      rMesh.renderOrder = 2;
      mapGroup.add(rMesh);
      this.overlays.push({ mesh: rMesh, mat: rMat, planeY: (track.PT[0]?.y || 0) + 0.13 });
    }
  }

  capture(renderer, scene, camera, timeSec) {
    if (!this.enabled || !this.overlays.length || !renderer || !scene || !camera) return;
    const T = this.THREE;
    const pY = this.planeY;

    for (const o of this.overlays) { o.mesh.visible = false; o.mat.uniforms.uTime.value = timeSec; }

    // Mirror active camera across horizontal plane y = pY
    const camPos = new T.Vector3();
    const camDir = new T.Vector3();
    const camUp = new T.Vector3();
    camera.getWorldPosition(camPos);
    camera.getWorldDirection(camDir);
    camUp.copy(camera.up);

    const vCam = this.vCam;
    vCam.fov = camera.fov;
    vCam.aspect = camera.aspect;
    vCam.near = camera.near;
    vCam.far = camera.far;
    vCam.position.set(camPos.x, 2 * pY - camPos.y, camPos.z);
    vCam.up.set(camUp.x, -camUp.y, camUp.z);
    const target = camPos.clone().add(camDir.multiplyScalar(40));
    target.y = 2 * pY - target.y;
    vCam.lookAt(target);
    vCam.updateMatrixWorld();
    vCam.updateProjectionMatrix();

    // Bias + projection * view maps worldPos -> reflection UV [0..1]
    this._texMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this._texMatrix.multiply(vCam.projectionMatrix);
    this._texMatrix.multiply(vCam.matrixWorldInverse);

    this.clipPlane.set(new T.Vector3(0, 1, 0), -pY + 0.05);
    const prevTarget = renderer.getRenderTarget();
    const prevClip = renderer.clippingPlanes;
    const prevShadowAuto = renderer.shadowMap ? renderer.shadowMap.autoUpdate : false;
    const prevScissor = renderer.getScissorTest ? renderer.getScissorTest() : false;

    renderer.setScissorTest(false);
    renderer.clippingPlanes = [this.clipPlane];
    if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, vCam);

    renderer.clippingPlanes = prevClip;
    if (renderer.shadowMap) renderer.shadowMap.autoUpdate = prevShadowAuto;
    renderer.setRenderTarget(prevTarget);
    if (prevScissor) renderer.setScissorTest(true);

    for (const o of this.overlays) o.mesh.visible = true;
  }

  clearOverlays() {
    for (const o of this.overlays) {
      o.mesh.parent?.remove(o.mesh);
      o.mesh.geometry?.dispose?.();
      o.mat?.dispose?.();
    }
    this.overlays = [];
  }

  dispose() {
    this.clearOverlays();
    this.rt?.dispose?.();
    this.rt = null;
    this.enabled = false;
  }
}

/**
 * 4. GPU-Friendly Pooled 3D Particle System
 * Single draw-call Points buffer for drift smoke, sparks, nitro embers,
 * off-road spray, engine damage smoke/fire, and ambient biome weather.
 */
export class ParticleSystem {
  constructor(THREE, scene, maxCount = 520) {
    this.THREE = THREE;
    this.scene = scene;
    this.maxCount = maxCount;
    this.cursor = 0;
    this.enabled = false;

    if (!THREE?.Points || !THREE?.BufferGeometry || !THREE?.BufferAttribute || !THREE?.ShaderMaterial) return;

    this.pos = new Float32Array(maxCount * 3);
    this.col = new Float32Array(maxCount * 3);
    this.size = new Float32Array(maxCount);
    this.alpha = new Float32Array(maxCount);
    this.vel = new Float32Array(maxCount * 3);
    this.life = new Float32Array(maxCount);
    this.maxLife = new Float32Array(maxCount);
    this.grow = new Float32Array(maxCount);
    this.grav = new Float32Array(maxCount);

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));

    this.mat = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1 } },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        attribute vec3 aColor;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (260.0 / max(1.0, -mv.z)), 1.0, 96.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float d = length(c) * 2.0;
          if (d > 1.0) discard;
          float soft = pow(1.0 - d, 1.65);
          gl_FragColor = vec4(vColor, soft * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      vertexColors: false
    });

    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
    this.enabled = true;
    this._ambientAcc = 0;
  }

  emit({ x, y, z, vx = 0, vy = 2, vz = 0, r = 1, g = 1, b = 1, size = 1.6, life = 0.8, grow = 2.0, grav = 0, alpha = 0.7 }) {
    if (!this.enabled) return;
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxCount;
    const p3 = i * 3;
    this.pos[p3] = x; this.pos[p3 + 1] = y; this.pos[p3 + 2] = z;
    this.vel[p3] = vx; this.vel[p3 + 1] = vy; this.vel[p3 + 2] = vz;
    this.col[p3] = r; this.col[p3 + 1] = g; this.col[p3 + 2] = b;
    this.size[i] = size;
    this.alpha[i] = alpha;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grow[i] = grow;
    this.grav[i] = grav;
  }

  emitDriftSmoke(x, y, z, intensity = 1) {
    this.emit({
      x: x + (Math.random() - 0.5) * 0.8,
      y: y + 0.35,
      z: z + (Math.random() - 0.5) * 0.8,
      vx: (Math.random() - 0.5) * 3.5,
      vy: 1.6 + Math.random() * 2.2,
      vz: (Math.random() - 0.5) * 3.5,
      r: 0.88, g: 0.91, b: 0.96,
      size: 1.7 + intensity * 1.1,
      life: 0.65 + Math.random() * 0.35,
      grow: 4.2,
      grav: -0.6,
      alpha: 0.42 * Math.min(1.2, intensity)
    });
  }

  emitSparks(x, y, z, count = 12) {
    for (let i = 0; i < count; i++) {
      this.emit({
        x, y: y + 0.8, z,
        vx: (Math.random() - 0.5) * 28,
        vy: 5 + Math.random() * 14,
        vz: (Math.random() - 0.5) * 28,
        r: 1.0, g: 0.62 + Math.random() * 0.35, b: 0.14,
        size: 0.7 + Math.random() * 0.6,
        life: 0.25 + Math.random() * 0.32,
        grow: -0.8,
        grav: 36,
        alpha: 0.95
      });
    }
  }

  emitNitro(x, y, z, dirX, dirZ) {
    const cyan = Math.random() > 0.42;
    this.emit({
      x: x + (Math.random() - 0.5) * 0.5,
      y: y + 0.65,
      z: z + (Math.random() - 0.5) * 0.5,
      vx: -dirX * (16 + Math.random() * 12) + (Math.random() - 0.5) * 3,
      vy: (Math.random() - 0.2) * 2.5,
      vz: -dirZ * (16 + Math.random() * 12) + (Math.random() - 0.5) * 3,
      r: cyan ? 0.2 : 1.0,
      g: cyan ? 0.85 : 0.48,
      b: cyan ? 1.0 : 0.12,
      size: 1.0 + Math.random() * 0.9,
      life: 0.22 + Math.random() * 0.2,
      grow: 1.2,
      grav: 0,
      alpha: 0.85
    });
  }

  emitOffroadSpray(x, y, z, mapId) {
    const col = mapId === 'manali' ? [0.95, 0.98, 1.0]
      : mapId === 'desert' ? [0.85, 0.62, 0.28]
        : [0.46, 0.36, 0.22];
    this.emit({
      x: x + (Math.random() - 0.5) * 1.4,
      y: y + 0.4,
      z: z + (Math.random() - 0.5) * 1.4,
      vx: (Math.random() - 0.5) * 6,
      vy: 3.5 + Math.random() * 4.5,
      vz: (Math.random() - 0.5) * 6,
      r: col[0], g: col[1], b: col[2],
      size: 1.6 + Math.random() * 1.2,
      life: 0.45 + Math.random() * 0.3,
      grow: 3.0,
      grav: 9,
      alpha: 0.52
    });
  }

  emitDamageSmoke(x, y, z, severe = false) {
    this.emit({
      x: x + (Math.random() - 0.5) * 0.6,
      y: y + 1.85,
      z: z + (Math.random() - 0.5) * 0.6,
      vx: (Math.random() - 0.5) * 1.8,
      vy: 3.8 + Math.random() * 2.4,
      vz: (Math.random() - 0.5) * 1.8,
      r: severe ? 0.16 : 0.46,
      g: severe ? 0.15 : 0.48,
      b: severe ? 0.18 : 0.52,
      size: severe ? 2.4 : 1.7,
      life: 0.95 + Math.random() * 0.4,
      grow: 3.8,
      grav: -1.4,
      alpha: severe ? 0.66 : 0.42
    });
    if (severe && Math.random() > 0.45) {
      this.emit({
        x: x + (Math.random() - 0.5) * 0.4,
        y: y + 1.75,
        z: z + (Math.random() - 0.5) * 0.4,
        vx: (Math.random() - 0.5) * 2.5,
        vy: 5.5 + Math.random() * 3,
        vz: (Math.random() - 0.5) * 2.5,
        r: 1.0, g: 0.42, b: 0.08,
        size: 0.9,
        life: 0.28,
        grow: 0.4,
        grav: -2,
        alpha: 0.9
      });
    }
  }

  updateAmbient(dt, fx, fy, fz, mapId, particleScale = 1.0) {
    if (!this.enabled) return;
    const rate = (mapId === 'manali' || mapId === 'dubai' ? 58 : 22) * particleScale;
    this._ambientAcc += dt * rate;
    while (this._ambientAcc >= 1) {
      this._ambientAcc -= 1;
      const ox = fx + (Math.random() - 0.5) * 110;
      const oz = fz + (Math.random() - 0.5) * 110;
      if (mapId === 'manali') {
        this.emit({ x: ox, y: fy + 26 + Math.random() * 14, z: oz, vx: -2.2, vy: -9 - Math.random() * 4, vz: 1.2, r: 0.96, g: 0.98, b: 1.0, size: 0.65, life: 3.2, grow: 0, grav: 0, alpha: 0.68 });
      } else if (mapId === 'dubai') {
        this.emit({ x: ox, y: fy + 24 + Math.random() * 16, z: oz, vx: 0, vy: -46, vz: 0, r: 0.62, g: 0.85, b: 1.0, size: 0.45, life: 0.72, grow: 0, grav: 0, alpha: 0.36 });
      } else if (mapId === 'desert') {
        this.emit({ x: ox, y: fy + 2 + Math.random() * 14, z: oz, vx: 6.5, vy: 0.4, vz: 2.2, r: 1.0, g: 0.82, b: 0.46, size: 0.55, life: 2.5, grow: 0.2, grav: 0, alpha: 0.34 });
      } else {
        this.emit({ x: ox, y: fy + 3 + Math.random() * 14, z: oz, vx: (Math.random() - 0.5) * 1.4, vy: 0.5, vz: (Math.random() - 0.5) * 1.4, r: 1.0, g: 0.96, b: 0.78, size: 0.48, life: 2.8, grow: 0, grav: 0, alpha: 0.32 });
      }
    }
  }

  update(dt) {
    if (!this.enabled) return;
    for (let i = 0; i < this.maxCount; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; }
      const p3 = i * 3;
      this.vel[p3 + 1] -= this.grav[i] * dt;
      this.pos[p3] += this.vel[p3] * dt;
      this.pos[p3 + 1] += this.vel[p3 + 1] * dt;
      this.pos[p3 + 2] += this.vel[p3 + 2] * dt;
      this.size[i] = Math.max(0.15, this.size[i] + this.grow[i] * dt);
      const t = this.life[i] / this.maxLife[i];
      if (t < 0.45) this.alpha[i] *= Math.max(0, 1 - dt * 3.8);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }

  dispose() {
    if (!this.enabled) return;
    this.scene?.remove?.(this.points);
    this.geo?.dispose?.();
    this.mat?.dispose?.();
    this.enabled = false;
  }
}

/**
 * 5. Offscreen GLSL Color Grading, Highlight Bloom & Dynamic Nitro Vignette Pass
 * Zero external EffectComposer dependency; performs ACES filmic tone mapping
 * + sRGB encoding cleanly in one pass so colors are never double-toned.
 */
export class ColorGradePass {
  constructor(THREE, renderer, width, height) {
    this.THREE = THREE;
    this.renderer = renderer;
    this.enabled = false;
    this.rt = null;
    this.quadScene = null;
    this.quadCam = null;
    this.mat = null;
    this.preset = GRADE_PRESETS.forest;
    this._init(width || 1280, height || 720);
  }

  _init(w, h) {
    const T = this.THREE;
    if (!T?.WebGLRenderTarget || !T?.OrthographicCamera || !T?.ShaderMaterial || !T?.PlaneGeometry) return;
    // Use UnsignedByteType on WebGL1 or if color_buffer_float is absent so RT never renders black
    const gl2 = Boolean(this.renderer?.capabilities?.isWebGL2);
    const hasExt = gl2 && Boolean(this.renderer?.extensions?.get?.('EXT_color_buffer_float'));
    const rtType = hasExt ? T.HalfFloatType : T.UnsignedByteType;
    this.rt = new T.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      type: rtType,
      depthBuffer: true,
      stencilBuffer: false
    });
    this.quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene = new T.Scene();
    this.mat = new T.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.rt.texture },
        uTexel: { value: new T.Vector2(1 / Math.max(1, w), 1 / Math.max(1, h)) },
        uExposure: { value: 1.06 },
        uContrast: { value: 1.09 },
        uSaturation: { value: 1.14 },
        uBloom: { value: 0.22 },
        uShadowTint: { value: new T.Vector3(0.95, 1.0, 1.04) },
        uHighTint: { value: new T.Vector3(1.05, 1.02, 0.95) },
        uVignette: { value: 0.26 },
        uNitro: { value: 0.0 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexel;
        uniform float uExposure;
        uniform float uContrast;
        uniform float uSaturation;
        uniform float uBloom;
        uniform vec3 uShadowTint;
        uniform vec3 uHighTint;
        uniform float uVignette;
        uniform float uNitro;
        varying vec2 vUv;

        vec3 aces(vec3 x) {
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }

        vec3 toSRGB(vec3 c) {
          return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
        }

        void main() {
          vec2 dir = vUv - vec2(0.5);
          float dist = length(dir);
          // Subtle speed chromatic aberration during Nitro
          float ca = uNitro * 0.004 * dist;
          vec3 col;
          col.r = texture2D(tDiffuse, vUv + dir * ca).r;
          col.g = texture2D(tDiffuse, vUv).g;
          col.b = texture2D(tDiffuse, vUv - dir * ca).b;

          // Cheap thresholded 5-tap highlight bloom halo
          if (uBloom > 0.01) {
            vec2 o = uTexel * 3.8;
            vec3 b = (
              max(texture2D(tDiffuse, vUv + vec2(o.x, 0.0)).rgb - 0.72, vec3(0.0)) +
              max(texture2D(tDiffuse, vUv - vec2(o.x, 0.0)).rgb - 0.72, vec3(0.0)) +
              max(texture2D(tDiffuse, vUv + vec2(0.0, o.y)).rgb - 0.72, vec3(0.0)) +
              max(texture2D(tDiffuse, vUv - vec2(0.0, o.y)).rgb - 0.72, vec3(0.0))
            ) * 0.25;
            col += b * uBloom;
          }

          col = aces(col * uExposure);
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          // Split-tone grading
          col *= mix(uShadowTint, uHighTint, smoothstep(0.15, 0.85, luma));
          // Contrast S-curve & vibrance/saturation
          col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);
          luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(luma), col, uSaturation);
          // Dynamic cinema + nitro speed vignette
          float vig = smoothstep(0.95, 0.32, dist * (1.0 + uNitro * 0.28));
          col *= mix(1.0 - (uVignette + uNitro * 0.16), 1.0, vig);

          gl_FragColor = vec4(toSRGB(col), 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false
    });
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.mat);
    this.quadScene.add(quad);
    this.enabled = true;
  }

  setPreset(mapId) {
    const p = GRADE_PRESETS[mapId] || GRADE_PRESETS.forest;
    this.preset = p;
    if (!this.mat) return;
    this.mat.uniforms.uExposure.value = p.exposure;
    this.mat.uniforms.uContrast.value = p.contrast;
    this.mat.uniforms.uSaturation.value = p.saturation;
    this.mat.uniforms.uBloom.value = p.bloom;
    this.mat.uniforms.uShadowTint.value.set(p.shadowTint[0], p.shadowTint[1], p.shadowTint[2]);
    this.mat.uniforms.uHighTint.value.set(p.highTint[0], p.highTint[1], p.highTint[2]);
    this.mat.uniforms.uVignette.value = p.vig;
  }

  resize(w, h) {
    if (!this.rt || !this.mat) return;
    this.rt.setSize(Math.max(1, w), Math.max(1, h));
    this.mat.uniforms.uTexel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h));
  }

  present(renderer, width, height, nitroAmt = 0, useBloom = true) {
    if (!this.enabled || !renderer) return;
    this.mat.uniforms.uNitro.value = nitroAmt;
    this.mat.uniforms.uBloom.value = useBloom ? this.preset.bloom : 0.0;
    const prevTM = renderer.toneMapping;
    const prevEnc = renderer.outputEncoding;
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor?.(0, 0, width, height);
    renderer.toneMapping = this.THREE.NoToneMapping;
    if (this.THREE.LinearEncoding !== undefined) renderer.outputEncoding = this.THREE.LinearEncoding;
    renderer.render(this.quadScene, this.quadCam);
    renderer.toneMapping = prevTM;
    renderer.outputEncoding = prevEnc;
  }

  dispose() {
    this.rt?.dispose?.();
    this.quadScene?.traverse?.(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    this.rt = null;
    this.enabled = false;
  }
}
