const glbCache = new Map();
const glbPending = new Map();
let loaderPromise = null;

export const CAR_GLB_PATHS = {
  hatchback: 'public/models/wheel_cars/hot-hatchback.glb',
  sports: 'public/models/wheel_cars/rear-engine-sports-coupe.glb',
  muscle: 'public/models/wheel_cars/muscle-coupe.glb',
  suv: 'public/models/wheel_cars/boxy-off-roader.glb',
  rally: 'public/models/wheel_cars/sport-sedan.glb',
  f1: 'public/models/wheel_cars/mid-engine-supercar.glb'
};

export function isCarModelLoaded(id) {
  return glbCache.has(id);
}

export function preloadCarModel(id = 'hatchback') {
  const glbPath = CAR_GLB_PATHS[id];
  if (!glbPath) return Promise.resolve(null);
  if (glbCache.has(id)) return Promise.resolve(glbCache.get(id));
  if (glbPending.has(id)) return glbPending.get(id);

  if (!loaderPromise) {
    loaderPromise = import('../../../vendor/three/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader());
  }

  const p = loaderPromise
    .then(loader => new Promise(resolve => {
      loader.load(
        glbPath,
        gltf => {
          glbCache.set(id, gltf.scene);
          glbPending.delete(id);
          resolve(gltf.scene);
        },
        undefined,
        err => {
          console.warn(`[cars.js] Failed to load ${glbPath}, using procedural fallback:`, err);
          glbPending.delete(id);
          resolve(null);
        }
      );
    }))
    .catch(err => {
      console.warn('[cars.js] GLTFLoader error:', err);
      glbPending.delete(id);
      return null;
    });
  glbPending.set(id, p);
  return p;
}

export function preloadAllCarModels() {
  return Promise.all(MODELS.map(m => preloadCarModel(m.id)));
}

export const MODELS = [
  { id: 'hatchback', name: 'HATCHBACK', desc: 'Nimble hot-hatch compact', stats: { speed: 6, accel: 7, handling: 8, nitro: 7, offroad: 7 } },
  { id: 'sports', name: 'SPORTS GT', desc: 'Mid-engine aero coupe', stats: { speed: 8, accel: 7, handling: 9, nitro: 7, offroad: 4 } },
  { id: 'muscle', name: 'MUSCLE V8', desc: 'Brutal launch & nitro', stats: { speed: 8, accel: 9, handling: 5, nitro: 9, offroad: 4 } },
  { id: 'suv', name: 'OFF-ROAD 4X4', desc: 'Unstoppable trail rig', stats: { speed: 6, accel: 6, handling: 6, nitro: 6, offroad: 10 } },
  { id: 'rally', name: 'RALLY WRC', desc: 'Dirt & hairpin specialist', stats: { speed: 7, accel: 8, handling: 7, nitro: 6, offroad: 9 } },
  { id: 'f1', name: 'OPEN WHEEL', desc: 'Pure tarmac velocity', stats: { speed: 10, accel: 9, handling: 10, nitro: 7, offroad: 1 } }
];

export const PAINTS = [
  '#ef4444', '#3b82f6', '#facc15', '#22c55e',
  '#a855f7', '#f97316', '#06b6d4', '#ec4899',
  '#f8fafc', '#334155', '#84cc16', '#eab308'
];

export const FINISHES = ['gloss', 'metallic', 'matte'];
export const STRIPES = ['none', 'single', 'dual', 'side', 'check'];
export const WHEELS = ['classic', 'sport', 'offroad', 'gold', 'neon'];
export const SPOILERS = ['none', 'lip', 'gt', 'twin'];
export const GLOWS = ['none', '#22d3ee', '#ec4899', '#22c55e', '#facc15', '#f97316', '#a855f7', '#ffffff'];

export function getModel(id) {
  return MODELS.find(m => m.id === id) || MODELS[0];
}

export function defaultConfig(playerIdx = 0) {
  const idx = Math.max(0, playerIdx | 0);
  const model = MODELS[idx % MODELS.length].id;
  const paint = PAINTS[idx % PAINTS.length];
  return {
    model,
    paint,
    finish: 'gloss',
    stripe: 'single',
    wheel: model === 'suv' || model === 'rally' ? 'offroad' : 'sport',
    spoiler: model === 'f1' ? 'gt' : model === 'sports' ? 'lip' : 'none',
    glow: 'none'
  };
}

export function sanitizeConfig(raw, playerIdx = 0) {
  const def = defaultConfig(playerIdx);
  if (!raw || typeof raw !== 'object') return def;
  return {
    model: MODELS.some(m => m.id === raw.model) ? raw.model : def.model,
    paint: PAINTS.includes(raw.paint) ? raw.paint : def.paint,
    finish: FINISHES.includes(raw.finish) ? raw.finish : def.finish,
    stripe: STRIPES.includes(raw.stripe) ? raw.stripe : def.stripe,
    wheel: WHEELS.includes(raw.wheel) ? raw.wheel : def.wheel,
    spoiler: SPOILERS.includes(raw.spoiler) ? raw.spoiler : def.spoiler,
    glow: GLOWS.includes(raw.glow) ? raw.glow : def.glow
  };
}

export function getPhysics(modelId) {
  const s = getModel(modelId).stats;
  // Balanced arcade speeds (~40% lower than legacy) so corners, drifts & overtakes feel natural.
  // Display KPH = v * 3 => ~162-186 KPH cruise, ~195-224 KPH on nitro.
  const maxSpeed = 42 + s.speed * 2.0;
  return {
    maxSpeed,
    nitroSpeed: maxSpeed + 9 + s.nitro * 1.1,
    accel: 24 + s.accel * 2.1,
    nitroAccel: 40 + s.accel * 2.1 + s.nitro * 1.8,
    turnRate: 1.35 + s.handling * 0.10,
    nitroDrain: 42 - s.nitro * 1.8,
    nitroGain: 6 + s.nitro * 0.6,
    offroadDrag: 0.06 + s.offroad * 0.05
  };
}

function makeProfileGeo(THREE, pts, width, bevel = true) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: bevel,
    bevelThickness: bevel ? 0.18 : 0,
    bevelSize: bevel ? 0.13 : 0,
    bevelSegments: bevel ? 3 : 1,
    curveSegments: 8
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

const _radialTextures = new WeakMap();

/** Soft radial sprite/shadow texture shared by every car (cheap, cached). */
export function getCarRadialTexture(THREE, variant = 'glow') {
  if (typeof document === 'undefined' || !THREE?.CanvasTexture) return null;
  let cache = _radialTextures.get(THREE);
  if (!cache) { cache = new Map(); _radialTextures.set(THREE, cache); }
  if (cache.has(variant)) return cache.get(variant);

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = variant === 'beam' ? 256 : size;
  const ctx = canvas.getContext('2d');
  if (variant === 'beam') {
    // Soft feathered perspective headlight beam cone — zero sharp rectangle edges!
    // flipY=true + PlaneGeometry.rotation.x=-PI/2 => y=0 sits near lamp (-Z), y=h projects forward (+Z).
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const rg = ctx.createRadialGradient(w / 2, h * 0.06, 4, w / 2, h * 0.56, h * 0.72);
    rg.addColorStop(0, 'rgba(255,252,240,0.95)');
    rg.addColorStop(0.22, 'rgba(224,242,254,0.58)');
    rg.addColorStop(0.58, 'rgba(186,230,253,0.18)');
    rg.addColorStop(1, 'rgba(186,230,253,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
    // Feather left & right outer edges softly to 0 so beam blends naturally on asphalt
    ctx.globalCompositeOperation = 'destination-in';
    const sideMask = ctx.createLinearGradient(0, 0, w, 0);
    sideMask.addColorStop(0, 'rgba(0,0,0,0)');
    sideMask.addColorStop(0.26, 'rgba(0,0,0,1)');
    sideMask.addColorStop(0.74, 'rgba(0,0,0,1)');
    sideMask.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sideMask;
    ctx.fillRect(0, 0, w, h);
    // Smooth longitudinal falloff from lamp origin (top) toward far forward tip (bottom)
    const lenMask = ctx.createLinearGradient(0, 0, 0, h);
    lenMask.addColorStop(0, 'rgba(0,0,0,0)');
    lenMask.addColorStop(0.14, 'rgba(0,0,0,1)');
    lenMask.addColorStop(0.72, 'rgba(0,0,0,0.62)');
    lenMask.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = lenMask;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    if (variant === 'shadow') {
      g.addColorStop(0, 'rgba(0,0,0,0.82)');
      g.addColorStop(0.55, 'rgba(0,0,0,0.48)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
    } else if (variant === 'pool') {
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.38, 'rgba(255,255,255,0.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
    } else {
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.18, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.42)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
  tex.needsUpdate = true;
  cache.set(variant, tex);
  return tex;
}

/**
 * Builds a tiny synthetic photo-studio and bakes it with PMREM so metallic
 * paint, chrome and glass pick up realistic highlights without loading any
 * external HDRI (works offline / on slow devices).
 */
export function createStudioEnvironment(THREE, renderer) {
  if (!THREE?.PMREMGenerator || !renderer) return null;
  try {
    const envScene = new THREE.Scene();
    const room = new THREE.Mesh(
      new THREE.BoxGeometry(34, 24, 34),
      new THREE.MeshBasicMaterial({ color: 0x0a1020, side: THREE.BackSide })
    );
    envScene.add(room);

    const panels = [
      // x, y, z, w, h, d, r, g, b
      [0, 11.4, 0, 15, 0.3, 9, 9.0, 9.3, 10.0],          // big overhead softbox
      [-11.6, 4.2, 3, 0.3, 7.5, 11, 8.0, 5.2, 2.8],      // warm sunset strip (left)
      [11.6, 5.0, -1, 0.3, 6.5, 11, 2.2, 4.4, 7.5],      // cool cyan strip (right)
      [0, 3.6, -11.6, 10, 4.6, 0.3, 3.0, 3.4, 4.4],      // rear fill wall
      [0, 1.0, 11.6, 8, 2.0, 0.3, 2.6, 1.6, 0.8],        // low front warm kicker
      [-6.5, 9.8, 6.5, 2.4, 0.2, 2.4, 9.5, 9.5, 9.5],    // specular accent lights
      [6.8, 9.8, -5.5, 2.0, 0.2, 2.0, 9.5, 9.5, 9.5]
    ];
    for (const [x, y, z, w, h, d, r, g, b] of panels) {
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b) })
      );
      panel.position.set(x, y, z);
      envScene.add(panel);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.035, 0.1, 80);
    envScene.traverse(o => {
      o.geometry?.dispose?.();
      o.material?.dispose?.();
    });
    pmrem.dispose?.();
    return rt;
  } catch (err) {
    console.warn('[cars.js] Studio environment unavailable:', err);
    return null;
  }
}

export function buildCarMesh(THREE, rawCfg, playerColor, showMarker = true) {
  const cfg = sanitizeConfig(rawCfg, 0);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Use real GLB model when preloaded for any of the 6 selectable cars
  if (glbCache.has(cfg.model)) {
    const model = glbCache.get(cfg.model).clone(true);
    model.scale.setScalar(1.55);

    const isMatte = cfg.finish === 'matte';
    const isMetallic = cfg.finish === 'metallic';
    const clonedMats = new Map();
    const paintMats = [];
    const tailLights = [];

    // Wheel & caliper styling per customization option
    const wheelStyles = {
      classic: { alloy: '#64748b', metal: 0.72, rough: 0.34, emissive: '#000000', eInt: 0, tyre: '#121316', tyreRough: 0.88, scale: 1.0 },
      sport: { alloy: '#e2e8f0', metal: 0.92, rough: 0.16, emissive: '#000000', eInt: 0, tyre: '#090a0d', tyreRough: 0.72, scale: 1.02 },
      offroad: { alloy: '#78716c', metal: 0.35, rough: 0.62, emissive: '#000000', eInt: 0, tyre: '#1c1917', tyreRough: 0.96, scale: 1.09 },
      gold: { alloy: '#facc15', metal: 0.88, rough: 0.22, emissive: '#78350f', eInt: 0.12, tyre: '#0b0c0f', tyreRough: 0.8, scale: 1.02 },
      neon: { alloy: cfg.glow !== 'none' ? cfg.glow : '#22d3ee', metal: 0.45, rough: 0.2, emissive: cfg.glow !== 'none' ? cfg.glow : '#22d3ee', eInt: 0.95, tyre: '#07080c', tyreRough: 0.75, scale: 1.02 }
    };
    const wStyle = wheelStyles[cfg.wheel] || wheelStyles.sport;

    // Determine primary paint material names (skip secondary black/grey trim if another Paint_* exists)
    const paintNames = new Set();
    model.traverse(obj => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m?.name && /^Paint_/i.test(m.name)) paintNames.add(m.name);
      }
    });
    const nonNeutral = [...paintNames].filter(n => !/^Paint_(Black|Grey|Gray)$/i.test(n));
    const targetPaints = new Set(nonNeutral.length ? nonNeutral : paintNames);

    model.traverse(obj => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;
      const customizeMat = mat => {
        if (!mat?.name) return mat;
        if (clonedMats.has(mat.uuid)) return clonedMats.get(mat.uuid);

        if (targetPaints.has(mat.name)) {
          let cMat = mat.clone();
          // Upgrade standard GLB paint to clear-coated physical paint so the
          // studio/track environment reflects like a real showroom car.
          if (cMat.isMeshStandardMaterial && THREE.MeshPhysicalMaterial && typeof THREE.MeshPhysicalMaterial.prototype?.copy === 'function') {
            try {
              const phys = new THREE.MeshPhysicalMaterial();
              phys.copy(cMat);
              cMat = phys;
            } catch {}
          }
          if (cMat.color) cMat.color.set(cfg.paint);
          if (typeof cMat.metalness === 'number') cMat.metalness = isMetallic ? 0.78 : isMatte ? 0.08 : 0.32;
          if (typeof cMat.roughness === 'number') cMat.roughness = isMatte ? 0.78 : isMetallic ? 0.2 : 0.24;
          if ('clearcoat' in cMat) {
            cMat.clearcoat = isMatte ? 0.0 : isMetallic ? 0.9 : 0.75;
            cMat.clearcoatRoughness = isMatte ? 0.8 : 0.12;
          }
          clonedMats.set(mat.uuid, cMat);
          paintMats.push({ mat: cMat, baseColor: cMat.color ? cMat.color.clone() : null });
          return cMat;
        }
        if (/^Alloy/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set(wStyle.alloy);
          if (typeof cMat.metalness === 'number') cMat.metalness = wStyle.metal;
          if (typeof cMat.roughness === 'number') cMat.roughness = wStyle.rough;
          if (cMat.emissive) {
            cMat.emissive.set(wStyle.emissive);
            cMat.emissiveIntensity = wStyle.eInt;
          }
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^(Tyre|Tread)/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set(wStyle.tyre);
          if (typeof cMat.roughness === 'number') cMat.roughness = wStyle.tyreRough;
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^Caliper/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set(cfg.wheel === 'gold' ? '#ef4444' : cfg.wheel === 'neon' ? wStyle.alloy : cfg.paint);
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^(Lamp_Red|LED_Red)$/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set('#ff2838');
          if (cMat.emissive) { cMat.emissive.set('#ff1224'); cMat.emissiveIntensity = 2.2; }
          if ('roughness' in cMat) cMat.roughness = 0.12;
          tailLights.push({ material: cMat, baseEmissive: 2.2, brakeEmissive: 4.0 });
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^(Lamp_RedDark|Reflector)$/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set('#dc2626');
          if (cMat.emissive) { cMat.emissive.set('#b91c1c'); cMat.emissiveIntensity = 0.9; }
          if ('roughness' in cMat) cMat.roughness = 0.18;
          tailLights.push({ material: cMat, baseEmissive: 0.9, brakeEmissive: 2.4 });
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^(Lens_Red|Lens_Smoke)$/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set('#ff2436');
          if (cMat.emissive) { cMat.emissive.set('#ff1122'); cMat.emissiveIntensity = 0.55; }
          cMat.transparent = true;
          cMat.opacity = 0.34;
          cMat.depthWrite = false;
          if ('roughness' in cMat) cMat.roughness = 0.05;
          if ('metalness' in cMat) cMat.metalness = 0.08;
          tailLights.push({ material: cMat, baseEmissive: 0.55, brakeEmissive: 1.45 });
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^Lens$/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set('#f8fafc');
          cMat.transparent = true;
          cMat.opacity = 0.18;
          cMat.depthWrite = false;
          if ('roughness' in cMat) cMat.roughness = 0.03;
          if ('metalness' in cMat) cMat.metalness = 0.1;
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^LED$/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set('#ffffff');
          if (cMat.emissive) {
            cMat.emissive.set(cfg.glow !== 'none' ? cfg.glow : '#e0f2fe');
            cMat.emissiveIntensity = 2.8;
          }
          if ('roughness' in cMat) cMat.roughness = 0.08;
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^(Projector|Bulb)$/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set('#fffdf5');
          if (cMat.emissive) { cMat.emissive.set('#fef3c7'); cMat.emissiveIntensity = 2.6; }
          if ('roughness' in cMat) cMat.roughness = 0.05;
          if ('metalness' in cMat) cMat.metalness = 0.15;
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^Lens_Dim$/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set('#fffbeb');
          if (cMat.emissive) { cMat.emissive.set('#fde68a'); cMat.emissiveIntensity = 1.6; }
          if ('roughness' in cMat) cMat.roughness = 0.08;
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^Lamp_Amber$/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set('#fbbf24');
          if (cMat.emissive) { cMat.emissive.set('#f59e0b'); cMat.emissiveIntensity = 1.5; }
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        if (/^(Lamp_Wall|Lamp_Chrome)$/i.test(mat.name)) {
          const cMat = mat.clone();
          if (cMat.color) cMat.color.set('#f1f5f9');
          if ('metalness' in cMat) cMat.metalness = 0.96;
          if ('roughness' in cMat) cMat.roughness = 0.08;
          clonedMats.set(mat.uuid, cMat);
          return cMat;
        }
        return mat;
      };
      const customized = Array.isArray(obj.material) ? obj.material.map(customizeMat) : customizeMat(obj.material);
      obj.material = customized;
      // Real GLB materials pick up the PMREM studio/track environment for
      // glossy paint, chrome and glass reflections.
      for (const m of (Array.isArray(customized) ? customized : [customized])) {
        if (m && 'envMapIntensity' in m) m.envMapIntensity = 1.3;
      }
    });
    body.add(model);

    // Measure exact world bounds inside `body` so stripes, spoilers & underglow sit flush on ALL 6 GLBs
    model.updateMatrixWorld(true);
    let minX = -1.6, maxX = 1.6, minY = 0.0, maxY = 2.1, minZ = -3.4, maxZ = 3.4;
    if (THREE.Box3) {
      const box = new THREE.Box3().setFromObject(model);
      if (isFinite(box.min.x) && isFinite(box.max.x)) {
        minX = box.min.x; maxX = box.max.x;
        minY = box.min.y; maxY = box.max.y;
        minZ = box.min.z; maxZ = box.max.z;
      }
    }
    const bodyLen = Math.max(4.5, maxZ - minZ);
    const bodyWidth = Math.max(2.4, maxX - minX);
    const bodyHeight = Math.max(1.4, maxY - minY);
    const markerBaseY = maxY + 2.2;

    // Collect body-only meshes (excluding wheels) for conformal stripe/spoiler placement
    const wheelSet = new Set();
    for (const wn of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
      const wNode = model.getObjectByName(wn);
      if (wNode) wNode.traverse(c => wheelSet.add(c));
    }
    const bodyMeshes = [];
    model.traverse(obj => {
      if (obj.isMesh && !wheelSet.has(obj)) bodyMeshes.push(obj);
    });

    const isGlassOrTrimMat = mat => {
      const name = String(mat?.name || '');
      if (/glass|frit|seal|wiper|piano|windshield|window|visor|lamp|led|lens|bulb|projector|reflector|mirror|grille|plate|tyre|tire|alloy|caliper|trim|carbon|black|interior|seat|dash|gap|arch/i.test(name)) {
        return true;
      }
      return targetPaints.size > 0 && name !== '' && !targetPaints.has(name);
    };

    const sampleSurface = (x, z, fallbackY) => {
      if (!THREE.Raycaster || !bodyMeshes.length) return { y: fallbackY, isPaint: true, ny: 1 };
      const rc = new THREE.Raycaster(
        new THREE.Vector3(x, maxY + 3.0, z),
        new THREE.Vector3(0, -1, 0),
        0.1,
        bodyHeight + 5.0
      );
      const hits = rc.intersectObjects(bodyMeshes, false);
      if (!hits.length) return { y: fallbackY, isPaint: false, ny: 0 };
      const h = hits[0];
      const mats = h.object?.material;
      const hitMat = Array.isArray(mats) ? mats[h.face?.materialIndex ?? 0] : mats;
      let ny = 1;
      if (h.face?.normal && h.object?.matrixWorld && THREE.Matrix3) {
        const nm = new THREE.Matrix3().getNormalMatrix(h.object.matrixWorld);
        ny = h.face.normal.clone().applyMatrix3(nm).normalize().y;
      }
      return { y: h.point.y, isPaint: !isGlassOrTrimMat(hitMat), ny };
    };

    const stripeCol = cfg.paint === '#f8fafc' ? '#ef4444' : '#ffffff';
    const stripeMat = new THREE.MeshStandardMaterial({
      color: stripeCol,
      roughness: isMatte ? 0.72 : 0.25,
      metalness: isMetallic ? 0.45 : 0.15
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.48, metalness: 0.35 });
    const wingPaintMat = new THREE.MeshStandardMaterial({ color: cfg.paint, roughness: isMatte ? 0.72 : 0.24, metalness: isMetallic ? 0.7 : 0.3 });

    // Conformal body-only racing stripes (skips windshield, rear glass, frit borders, lamps & trim!)
    if (cfg.stripe !== 'none') {
      const addRibbon = (xOff, width, isCheck = false) => {
        const segs = 40;
        const zStart = maxZ - 0.32;
        const zEnd = minZ + 0.32;
        const dz = (zStart - zEnd) / segs;
        for (let i = 0; i < segs; i++) {
          const z0 = zStart - i * dz;
          const z1 = z0 - dz;
          const zm = (z0 + z1) / 2;
          const s0 = sampleSurface(xOff, z0, maxY - 0.25);
          const s1 = sampleSurface(xOff, z1, maxY - 0.25);
          const sm = sampleSurface(xOff, zm, maxY - 0.25);
          const sL = sampleSurface(xOff - width * 0.46, zm, maxY - 0.25);
          const sR = sampleSurface(xOff + width * 0.46, zm, maxY - 0.25);
          // Skip segment cleanly if ANY edge sample hits glass, frit border, windshield, rear window, lamp, or trim
          if (!s0.isPaint || !s1.isPaint || !sm.isPaint || !sL.isPaint || !sR.isPaint) continue;
          if (s0.ny < 0.42 || s1.ny < 0.42 || sm.ny < 0.42) continue;
          if (s0.y < minY + 0.38 || s1.y < minY + 0.38) continue;
          // Also skip steep vertical drops (bumper seams / pillar edges)
          const dy = s1.y - s0.y;
          if (Math.abs(dy) > 0.36) continue;
          const segLen = Math.hypot(dz, dy) + 0.02;
          const pitch = Math.atan2(dy, dz);
          const useMat = isCheck
            ? ((i % 2 === 0) ? darkTrimMat : stripeMat)
            : stripeMat;
          const seg = new THREE.Mesh(new THREE.BoxGeometry(width, 0.032, segLen), useMat);
          seg.position.set(xOff, (s0.y + s1.y) / 2 + 0.024, zm);
          seg.rotation.x = pitch;
          seg.castShadow = false;
          body.add(seg);
        }
      };

      if (cfg.stripe === 'single') {
        addRibbon(0, 0.56, false);
      } else if (cfg.stripe === 'dual') {
        addRibbon(-0.34, 0.26, false);
        addRibbon(0.34, 0.26, false);
      } else if (cfg.stripe === 'check') {
        addRibbon(-0.22, 0.34, true);
        addRibbon(0.22, 0.34, false);
      } else if (cfg.stripe === 'side') {
        const doorY = minY + bodyHeight * 0.42;
        for (const s of [-1, 1]) {
          const sideBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, bodyLen * 0.62), stripeMat);
          sideBar.position.set(s * (bodyWidth * 0.46 + 0.06), doorY, 0);
          const accentBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, bodyLen * 0.62), darkTrimMat);
          accentBar.position.set(s * (bodyWidth * 0.46 + 0.065), doorY - 0.14, 0);
          body.add(sideBar, accentBar);
        }
      }
    }

    // Rear deck spoiler flush to sampled deck height
    if (cfg.spoiler !== 'none') {
      const spZ = minZ + 0.55;
      const deckY = sampleSurface(0, spZ + 0.25, minY + bodyHeight * 0.62).y;
      const wingSpan = bodyWidth * (cfg.spoiler === 'lip' ? 0.84 : 0.96);

      if (cfg.spoiler === 'lip') {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(wingSpan, 0.18, 0.42), darkTrimMat);
        lip.position.set(0, deckY + 0.11, spZ);
        lip.rotation.x = -0.22;
        lip.castShadow = true;
        body.add(lip);
      } else if (cfg.spoiler === 'gt') {
        for (const s of [-1, 1]) {
          const strut = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.68, 0.32), darkTrimMat);
          strut.position.set(s * (wingSpan * 0.32), deckY + 0.34, spZ);
          strut.castShadow = true;
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.36, 0.72), wingPaintMat);
          plate.position.set(s * (wingSpan * 0.5), deckY + 0.68, spZ - 0.08);
          body.add(strut, plate);
        }
        const blade = new THREE.Mesh(new THREE.BoxGeometry(wingSpan, 0.12, 0.68), darkTrimMat);
        blade.position.set(0, deckY + 0.68, spZ - 0.08);
        blade.rotation.x = 0.08;
        blade.castShadow = true;
        const flap = new THREE.Mesh(new THREE.BoxGeometry(wingSpan, 0.12, 0.16), wingPaintMat);
        flap.position.set(0, deckY + 0.74, spZ - 0.38);
        body.add(blade, flap);
      } else if (cfg.spoiler === 'twin') {
        for (const s of [-1, 1]) {
          const strut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.92, 0.34), darkTrimMat);
          strut.position.set(s * (wingSpan * 0.3), deckY + 0.44, spZ);
          strut.castShadow = true;
          const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.54, 0.76), wingPaintMat);
          plate.position.set(s * (wingSpan * 0.5), deckY + 0.78, spZ - 0.1);
          body.add(strut, plate);
        }
        const lowBlade = new THREE.Mesh(new THREE.BoxGeometry(wingSpan, 0.11, 0.48), wingPaintMat);
        lowBlade.position.set(0, deckY + 0.58, spZ + 0.06);
        lowBlade.castShadow = true;
        const highBlade = new THREE.Mesh(new THREE.BoxGeometry(wingSpan, 0.11, 0.54), darkTrimMat);
        highBlade.position.set(0, deckY + 0.92, spZ - 0.22);
        highBlade.castShadow = true;
        body.add(lowBlade, highBlade);
      }
    }

    // Separate rotating & steering wheels
    const wheels = [];
    for (const [wName, isFront, spinDir] of [
      ['Wheel_FL', true, 1],
      ['Wheel_FR', true, -1],
      ['Wheel_RL', false, 1],
      ['Wheel_RR', false, -1]
    ]) {
      const wNode = model.getObjectByName(wName);
      if (!wNode) continue;
      const pivot = new THREE.Group();
      pivot.position.copy(wNode.position);
      wNode.parent.add(pivot);
      wNode.position.set(0, 0, 0);
      if (wStyle.scale !== 1.0) wNode.scale.multiplyScalar(wStyle.scale);
      pivot.add(wNode);
      wheels.push({ pivot, spinGroup: wNode, isFront, spinDir, radius: 0.5 * wStyle.scale });
    }

    const steeringWheel = model.getObjectByName('Steering_Wheel') || null;

    let underglow = null;
    if (cfg.glow !== 'none') {
      const poolTex = getCarRadialTexture(THREE, 'pool');
      const ugMat = new THREE.MeshBasicMaterial({
        color: cfg.glow,
        map: poolTex || undefined,
        transparent: true,
        opacity: poolTex ? 0.95 : 0.52,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      underglow = new THREE.Mesh(new THREE.PlaneGeometry(bodyWidth * 1.85, bodyLen * 1.38), ugMat);
      underglow.rotation.x = -Math.PI / 2;
      underglow.position.set(0, 0.09, 0);
      underglow.renderOrder = 1;
      body.add(underglow);
    }

    // Locate the REAL sculpted headlight & taillight positions inside the GLB
    // so glow sprites and forward light cones sit cleanly on the actual lamps
    // (instead of slapping floating BoxGeometry bricks over the hood/bumper!).
    const glowSprites = [];
    const tailGlows = [];
    const headGlows = [];
    const measureLampCenters = (nameRe, zSign, maxFracY) => {
      const acc = { L: { sx: 0, sy: 0, sz: 0, maxZ: -Infinity, minZ: Infinity, n: 0 }, R: { sx: 0, sy: 0, sz: 0, maxZ: -Infinity, minZ: Infinity, n: 0 } };
      const yCap = minY + bodyHeight * maxFracY;
      const vTmp = THREE.Vector3 ? new THREE.Vector3() : null;
      if (vTmp) {
        body.updateMatrixWorld(true);
        for (const obj of bodyMeshes) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          if (!mats.some(m => nameRe.test(String(m?.name || '')))) continue;
          const pos = obj.geometry?.attributes?.position;
          if (!pos || !pos.count) continue;
          const step = Math.max(1, Math.floor(pos.count / 120));
          for (let i = 0; i < pos.count; i += step) {
            vTmp.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
            body.worldToLocal(vTmp);
            if (zSign > 0 ? vTmp.z <= 0.35 : vTmp.z >= -0.35) continue;
            if (vTmp.y > yCap || Math.abs(vTmp.x) < 0.12) continue;
            const b = vTmp.x < 0 ? acc.L : acc.R;
            b.sx += vTmp.x; b.sy += vTmp.y; b.sz += vTmp.z;
            if (vTmp.z > b.maxZ) b.maxZ = vTmp.z;
            if (vTmp.z < b.minZ) b.minZ = vTmp.z;
            b.n++;
          }
        }
      }
      return [-1, 1].map(s => {
        const b = s < 0 ? acc.L : acc.R;
        if (b.n > 0) {
          return {
            x: b.sx / b.n,
            y: b.sy / b.n,
            z: zSign > 0 ? (b.maxZ + 0.14) : (b.minZ - 0.14)
          };
        }
        return {
          x: s * bodyWidth * 0.31,
          y: minY + bodyHeight * (zSign > 0 ? 0.39 : 0.50),
          z: zSign > 0 ? (maxZ + 0.12) : (minZ - 0.12)
        };
      });
    };

    const headPts = measureLampCenters(/^(Projector|LED|Bulb)$/i, 1, 0.68);
    const tailPts = measureLampCenters(/^(LED_Red|Lamp_Red|Lens_Red|Lens_Smoke)$/i, -1, 0.72);

    const beamTex = getCarRadialTexture(THREE, 'beam');
    const beamMat = new THREE.MeshBasicMaterial({
      color: cfg.glow !== 'none' ? cfg.glow : 0xfff8e7,
      map: beamTex || undefined,
      transparent: true,
      opacity: beamTex ? 0.42 : 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    for (const pt of headPts) {
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 11.5), beamMat);
      beam.rotation.x = -Math.PI / 2;
      beam.position.set(pt.x, 0.11, pt.z + 5.2);
      beam.renderOrder = 1;
      body.add(beam);
    }

    const glowTex = getCarRadialTexture(THREE, 'glow');
    if (glowTex && THREE.Sprite && THREE.SpriteMaterial) {
      const addGlow = (x, y, z, color, sx, sy, opacity, bucket) => {
        const mat = new THREE.SpriteMaterial({
          map: glowTex,
          color,
          transparent: true,
          opacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false
        });
        const sp = new THREE.Sprite(mat);
        sp.position.set(x, y, z);
        sp.scale.set(sx, sy, 1);
        sp.renderOrder = 3;
        body.add(sp);
        glowSprites.push(sp);
        bucket.push(sp);
        return sp;
      };
      for (const pt of headPts) {
        addGlow(pt.x, pt.y, pt.z, 0xfff5d6, 1.38, 0.88, 0.68, headGlows);
      }
      for (const pt of tailPts) {
        addGlow(pt.x, pt.y, pt.z, 0xff1e2d, 1.48, 0.78, 0.65, tailGlows);
      }
    }

    // Soft contact shadow grounds the car in the showroom and on the road.
    let contactShadow = null;
    const shadowTex = getCarRadialTexture(THREE, 'shadow');
    if (shadowTex && THREE.PlaneGeometry) {
      contactShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(bodyWidth * 1.55, bodyLen * 1.18),
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2
        })
      );
      contactShadow.rotation.x = -Math.PI / 2;
      contactShadow.position.set(0, 0.035, 0.05);
      contactShadow.renderOrder = 0;
      root.add(contactShadow);
    }

    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.65, 3.8, 12),
      new THREE.MeshBasicMaterial({ color: '#fb923c', transparent: true, opacity: 0.9 })
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(0, 0.65, minZ - 1.9);
    flame.visible = false;
    body.add(flame);

    let marker = null;
    if (showMarker && playerColor) {
      marker = new THREE.Group();
      marker.position.set(0, markerBaseY, 0);
      const diamond = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.68, 0),
        new THREE.MeshStandardMaterial({ color: playerColor, emissive: playerColor, emissiveIntensity: 0.4, roughness: 0.2 })
      );
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 1.1, 18),
        new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide })
      );
      ring.rotation.x = Math.PI / 2;
      marker.add(diamond, ring);
      root.add(marker);
    }

    const hornRing = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 2.0, 20),
      new THREE.MeshBasicMaterial({ color: '#facc15', side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    hornRing.rotation.x = Math.PI / 2;
    hornRing.position.set(0, markerBaseY - 0.9, 0);
    hornRing.visible = false;
    root.add(hornRing);

    const scratchGroup = new THREE.Group();
    scratchGroup.visible = false;
    const scuffMat = new THREE.MeshBasicMaterial({ color: '#111827', transparent: true, opacity: 0.58 });
    for (const [sx, sz, rot] of [[-bodyWidth * 0.46, 0.8, 0.2], [bodyWidth * 0.46, -0.4, -0.25], [0, maxZ - 0.4, 0.1]]) {
      const sc = new THREE.Mesh(new THREE.BoxGeometry(sx === 0 ? 1.2 : 0.14, 0.14, sx === 0 ? 0.25 : 1.1), scuffMat);
      sc.position.set(sx, minY + bodyHeight * 0.45, sz);
      sc.rotation.z = rot;
      scratchGroup.add(sc);
    }
    body.add(scratchGroup);

    root.userData.markerBaseY = markerBaseY;
    return { g: root, b: body, f: flame, marker, hornRing, underglow, wheels, tailLights, steeringWheel, paintMats, scratchGroup, glowSprites, tailGlows, headGlows, contactShadow };
  }

  const matCache = new Map();
  const getMat = (color, opts = {}) => {
    const key = `${color}_${opts.kind || 'std'}_${opts.transparent ? 't' : 'o'}_${opts.emissive || ''}`;
    if (!matCache.has(key)) {
      let mat;
      if (opts.kind === 'basic') {
        mat = new THREE.MeshBasicMaterial({
          color,
          transparent: Boolean(opts.transparent),
          opacity: opts.opacity ?? 1,
          side: opts.side || THREE.FrontSide
        });
      } else if (opts.kind === 'paint') {
        const isMatte = cfg.finish === 'matte';
        const isMetallic = cfg.finish === 'metallic';
        mat = new THREE.MeshPhysicalMaterial({
          color,
          metalness: isMetallic ? 0.72 : isMatte ? 0.1 : 0.3,
          roughness: isMatte ? 0.72 : isMetallic ? 0.22 : 0.28,
          clearcoat: isMatte ? 0.0 : 0.85,
          clearcoatRoughness: 0.12
        });
      } else if (opts.kind === 'glass') {
        mat = new THREE.MeshPhysicalMaterial({
          color,
          metalness: 0.15,
          roughness: 0.08,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.84
        });
      } else if (opts.kind === 'chrome') {
        mat = new THREE.MeshStandardMaterial({
          color,
          metalness: 0.9,
          roughness: 0.15
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          color,
          metalness: opts.metalness ?? 0.2,
          roughness: opts.roughness ?? 0.6,
          emissive: opts.emissive || 0x000000,
          emissiveIntensity: opts.emissiveIntensity ?? 0
        });
      }
      matCache.set(key, mat);
    }
    return matCache.get(key);
  };

  const addPart = (geo, color, x, y, z, parent = body, opts = {}) => {
    const m = new THREE.Mesh(geo, getMat(color, opts));
    m.position.set(x, y, z);
    if (opts.castShadow !== false) m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  const box = (w, h, d, c, x, y, z, parent = body, opts = {}) =>
    addPart(new THREE.BoxGeometry(w, h, d), c, x, y, z, parent, opts);

  const cyl = (rt, rb, h, seg, c, x, y, z, parent = body, opts = {}) =>
    addPart(new THREE.CylinderGeometry(rt, rb, h, seg), c, x, y, z, parent, opts);

  const p = cfg.paint;
  const glass = '#0f172a';
  const dark = '#111827';
  const chrome = '#e2e8f0';

  let bodyLen = 7.4;
  let bodyWidth = 3.5;
  let hoodY = 1.65;
  let hoodZ = 1.7;
  let hoodLen = 2.0;
  let roofY = 2.9;
  let roofZ = -0.4;
  let roofLen = 2.4;
  let deckY = 1.7;
  let rearZ = -3.3;
  let wheelPositions = [[-1.85, 2.25], [1.85, 2.25], [-1.85, -2.2], [1.85, -2.2]];
  let wheelRadius = 0.84;
  let wheelWidth = 0.78;
  let markerBaseY = 4.9;

  if (cfg.model === 'hatchback') {
    bodyLen = 6.3; bodyWidth = 3.3;
    hoodY = 1.56; hoodZ = 2.1; hoodLen = 1.6;
    roofY = 2.86; roofZ = -0.55; roofLen = 2.7;
    deckY = 1.75; rearZ = -2.85; markerBaseY = 4.8;
    wheelRadius = 0.80; wheelWidth = 0.74;
    wheelPositions = [[-1.75, 1.9], [1.75, 1.9], [-1.75, -1.9], [1.75, -1.9]];

    addPart(makeProfileGeo(THREE, [
      [-3.0, 0.55], [3.05, 0.55], [3.15, 1.05], [2.75, 1.48],
      [1.35, 1.65], [0.45, 2.78], [-2.15, 2.78], [-2.95, 1.75]
    ], bodyWidth), p, 0, 0, 0, body, { kind: 'paint' });

    addPart(makeProfileGeo(THREE, [
      [1.22, 1.68], [0.48, 2.62], [-2.02, 2.62], [-2.72, 1.75]
    ], bodyWidth * 0.84, false), glass, 0, 0, 0, body, { kind: 'glass' });

    box(2.1, 0.42, 0.2, dark, 0, 0.92, 3.22);
    box(3.45, 0.16, 0.65, dark, 0, 0.5, 2.98);
  } else if (cfg.model === 'sports') {
    bodyLen = 7.7; bodyWidth = 3.6;
    hoodY = 1.32; hoodZ = 2.3; hoodLen = 2.2;
    roofY = 2.28; roofZ = -0.3; roofLen = 1.8;
    deckY = 1.52; rearZ = -3.45; markerBaseY = 4.3;
    wheelRadius = 0.84; wheelWidth = 0.86;
    wheelPositions = [[-1.92, 2.35], [1.92, 2.35], [-1.96, -2.3], [1.96, -2.3]];

    addPart(makeProfileGeo(THREE, [
      [-3.7, 0.48], [3.65, 0.48], [3.82, 0.88], [3.2, 1.2],
      [1.3, 1.42], [0.25, 2.22], [-1.4, 2.22], [-2.85, 1.52], [-3.75, 1.45]
    ], bodyWidth), p, 0, 0, 0, body, { kind: 'paint' });

    addPart(makeProfileGeo(THREE, [
      [1.18, 1.46], [0.28, 2.1], [-1.32, 2.1], [-2.45, 1.55]
    ], bodyWidth * 0.8, false), glass, 0, 0, 0, body, { kind: 'glass' });

    for (const s of [-1, 1]) {
      box(0.18, 0.48, 1.2, dark, s * (bodyWidth / 2 + 0.06), 1.0, -0.9);
    }
    box(3.75, 0.14, 0.75, dark, 0, 0.44, 3.6);
    box(2.8, 0.35, 0.3, dark, 0, 0.6, -3.72);
  } else if (cfg.model === 'muscle') {
    bodyLen = 7.9; bodyWidth = 3.6;
    hoodY = 1.72; hoodZ = 2.15; hoodLen = 2.5;
    roofY = 2.66; roofZ = -0.55; roofLen = 2.1;
    deckY = 1.66; rearZ = -3.55; markerBaseY = 4.7;
    wheelRadius = 0.88; wheelWidth = 0.9;
    wheelPositions = [[-1.92, 2.4], [1.92, 2.4], [-1.98, -2.35], [1.98, -2.35]];

    addPart(makeProfileGeo(THREE, [
      [-3.8, 0.58], [3.85, 0.58], [3.95, 1.22], [3.65, 1.52],
      [1.05, 1.68], [0.25, 2.58], [-1.65, 2.58], [-2.8, 1.68], [-3.82, 1.58]
    ], bodyWidth), p, 0, 0, 0, body, { kind: 'paint' });

    addPart(makeProfileGeo(THREE, [
      [0.95, 1.7], [0.28, 2.45], [-1.52, 2.45], [-2.45, 1.72]
    ], bodyWidth * 0.82, false), glass, 0, 0, 0, body, { kind: 'glass' });

    box(1.1, 0.42, 1.45, chrome, 0, 1.85, 1.85, body, { kind: 'chrome' });
    box(0.95, 0.26, 0.2, '#ef4444', 0, 1.9, 2.6);
    box(3.1, 0.45, 0.2, dark, 0, 1.1, 3.92);
  } else if (cfg.model === 'suv') {
    bodyLen = 7.4; bodyWidth = 3.65;
    hoodY = 2.15; hoodZ = 2.15; hoodLen = 1.8;
    roofY = 3.55; roofZ = -0.9; roofLen = 3.8;
    deckY = 2.15; rearZ = -3.4; markerBaseY = 5.6;
    wheelRadius = 1.08; wheelWidth = 1.02;
    wheelPositions = [[-2.02, 2.25], [2.02, 2.25], [-2.02, -2.25], [2.02, -2.25]];

    addPart(makeProfileGeo(THREE, [
      [-3.55, 0.88], [3.55, 0.88], [3.65, 1.6], [3.45, 2.02],
      [1.35, 2.12], [0.9, 3.45], [-3.2, 3.45], [-3.55, 2.15]
    ], bodyWidth), p, 0, 0, 0, body, { kind: 'paint' });

    addPart(makeProfileGeo(THREE, [
      [1.26, 2.16], [0.92, 3.3], [-3.05, 3.3], [-3.35, 2.18]
    ], bodyWidth * 0.86, false), glass, 0, 0, 0, body, { kind: 'glass' });

    cyl(0.11, 0.11, 1.1, 10, dark, -0.9, 1.35, 3.78);
    cyl(0.11, 0.11, 1.1, 10, dark, 0.9, 1.35, 3.78);
    cyl(0.11, 0.11, 2.2, 10, dark, 0, 1.82, 3.78).rotation.z = Math.PI / 2;

    box(2.9, 0.16, 3.2, dark, 0, 3.68, -1.1);
    cyl(0.95, 0.95, 0.58, 16, '#09090b', 0, 1.95, -3.86).rotation.x = Math.PI / 2;
    cyl(0.55, 0.55, 0.62, 12, chrome, 0, 1.95, -3.86, body, { kind: 'chrome' }).rotation.x = Math.PI / 2;
  } else if (cfg.model === 'rally') {
    bodyLen = 7.0; bodyWidth = 3.55;
    hoodY = 1.68; hoodZ = 2.0; hoodLen = 1.8;
    roofY = 2.86; roofZ = -0.5; roofLen = 2.2;
    deckY = 1.72; rearZ = -3.2; markerBaseY = 4.9;
    wheelRadius = 0.92; wheelWidth = 0.92;
    wheelPositions = [[-1.95, 2.15], [1.95, 2.15], [-1.95, -2.15], [1.95, -2.15]];

    addPart(makeProfileGeo(THREE, [
      [-3.35, 0.64], [3.4, 0.64], [3.5, 1.2], [3.1, 1.56],
      [1.15, 1.66], [0.35, 2.78], [-1.75, 2.78], [-2.75, 1.76], [-3.4, 1.66]
    ], bodyWidth), p, 0, 0, 0, body, { kind: 'paint' });

    addPart(makeProfileGeo(THREE, [
      [1.06, 1.68], [0.38, 2.64], [-1.62, 2.64], [-2.45, 1.78]
    ], bodyWidth * 0.84, false), glass, 0, 0, 0, body, { kind: 'glass' });

    box(0.85, 0.24, 0.75, dark, 0, 2.96, -0.15);
    for (const sx of [-0.85, -0.28, 0.28, 0.85]) {
      cyl(0.22, 0.24, 0.28, 12, dark, sx, 1.62, 3.25).rotation.x = Math.PI / 2;
      cyl(0.18, 0.18, 0.08, 12, '#fef08a', sx, 1.62, 3.4, body, { emissive: 0xfef08a, emissiveIntensity: 0.9 }).rotation.x = Math.PI / 2;
    }
    for (const s of [-1, 1]) {
      box(0.7, 0.55, 0.1, '#dc2626', s * 1.65, 0.6, -3.15);
    }
  } else if (cfg.model === 'f1') {
    bodyLen = 8.1; bodyWidth = 1.6;
    hoodY = 1.05; hoodZ = 1.9; hoodLen = 2.6;
    roofY = 1.72; roofZ = -0.8; roofLen = 1.1;
    deckY = 1.22; rearZ = -3.65; markerBaseY = 4.2;
    wheelRadius = 0.90; wheelWidth = 1.04;
    wheelPositions = [[-2.05, 2.55], [2.05, 2.55], [-2.12, -2.45], [2.12, -2.45]];

    addPart(makeProfileGeo(THREE, [
      [-3.7, 0.45], [3.85, 0.45], [3.9, 0.68], [1.4, 1.08],
      [0.15, 1.12], [-0.45, 1.66], [-1.35, 1.66], [-2.6, 1.2], [-3.75, 1.0]
    ], 1.32), p, 0, 0, 0, body, { kind: 'paint' });

    for (const s of [-1, 1]) {
      addPart(makeProfileGeo(THREE, [
        [-2.2, 0.48], [0.85, 0.48], [0.95, 1.0], [-0.5, 1.02], [-2.2, 0.72]
      ], 0.92), p, s * 0.96, 0, 0, body, { kind: 'paint' });
      box(0.75, 0.36, 0.14, dark, s * 0.96, 0.76, 1.02);
    }

    box(4.25, 0.14, 1.05, dark, 0, 0.42, 3.65);
    box(4.0, 0.12, 0.45, p, 0, 0.56, 3.4, body, { kind: 'paint' });
    for (const s of [-1, 1]) {
      box(0.14, 0.42, 1.15, p, s * 2.1, 0.56, 3.62, body, { kind: 'paint' });
    }

    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.08, 10, 18, Math.PI), getMat(dark));
    halo.rotation.x = Math.PI / 2;
    halo.position.set(0, 1.32, 0.05);
    body.add(halo);
    addPart(new THREE.SphereGeometry(0.38, 16, 12), '#f8fafc', 0, 1.25, -0.25, body, { kind: 'paint' });
    box(0.45, 0.18, 0.42, '#0ea5e9', 0, 1.3, 0.02, body, { kind: 'glass' });
  }

  // Headlights, Taillights, Side Mirrors & Exhausts
  const tailLights = [];
  if (cfg.model !== 'f1') {
    for (const s of [-1, 1]) {
      box(0.72, 0.28, 0.18, '#fef08a', s * (bodyWidth * 0.34), deckY - 0.38, bodyLen / 2 + 0.06, body, {
        emissive: 0xfef08a, emissiveIntensity: 0.9
      });
      const tl = box(0.74, 0.28, 0.18, '#ef4444', s * (bodyWidth * 0.34), deckY - 0.38, -bodyLen / 2 - 0.06, body, {
        emissive: 0xef4444, emissiveIntensity: 0.5
      });
      tailLights.push(tl);
      box(0.36, 0.22, 0.28, p, s * (bodyWidth / 2 + 0.2), deckY + 0.12, 0.85, body, { kind: 'paint' });
      cyl(0.14, 0.14, 0.45, 12, chrome, s * (bodyWidth * 0.28), 0.55, -bodyLen / 2 - 0.12, body, { kind: 'chrome' }).rotation.x = Math.PI / 2;
    }
  } else {
    const tl = box(0.4, 0.26, 0.18, '#ef4444', 0, 0.85, -3.88, body, { emissive: 0xef4444, emissiveIntensity: 0.7 });
    tailLights.push(tl);
    cyl(0.16, 0.16, 0.5, 12, chrome, 0, 0.72, -3.78, body, { kind: 'chrome' }).rotation.x = Math.PI / 2;
  }

  // Stripes
  const stripeCol = p === '#f8fafc' ? '#ef4444' : '#ffffff';
  if (cfg.stripe === 'single') {
    box(0.66, 0.06, hoodLen, stripeCol, 0, hoodY + 0.04, hoodZ);
    box(0.66, 0.06, roofLen, stripeCol, 0, roofY + 0.02, roofZ);
  } else if (cfg.stripe === 'dual') {
    for (const sx of [-0.42, 0.42]) {
      box(0.3, 0.06, hoodLen, stripeCol, sx, hoodY + 0.04, hoodZ);
      box(0.3, 0.06, roofLen, stripeCol, sx, roofY + 0.02, roofZ);
    }
  } else if (cfg.stripe === 'side' && cfg.model !== 'f1') {
    for (const s of [-1, 1]) {
      box(0.08, 0.26, bodyLen * 0.76, stripeCol, s * (bodyWidth / 2 + 0.13), deckY - 0.48, 0);
    }
  } else if (cfg.stripe === 'check') {
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      for (let j = 0; j < 2; j++) {
        box(
          0.36, 0.06, hoodLen / steps,
          (i + j) % 2 ? '#111111' : '#ffffff',
          -0.18 + j * 0.36, hoodY + 0.04, hoodZ - hoodLen / 2 + (i + 0.5) * (hoodLen / steps)
        );
      }
    }
  }

  // Spoilers
  const spY = deckY + 0.1;
  if (cfg.spoiler === 'lip') {
    box(bodyWidth * 0.92, 0.22, 0.55, dark, 0, deckY + 0.08, rearZ);
  } else if (cfg.spoiler === 'gt') {
    const wSpan = cfg.model === 'f1' ? 3.5 : bodyWidth * 1.06;
    for (const s of [-1, 1]) box(0.2, 0.82, 0.42, dark, s * (wSpan * 0.32), spY + 0.26, rearZ);
    box(wSpan, 0.18, 0.95, dark, 0, spY + 0.68, rearZ);
    box(wSpan, 0.2, 0.12, p, 0, spY + 0.68, rearZ - 0.45, body, { kind: 'paint' });
  } else if (cfg.spoiler === 'twin') {
    const wSpan = cfg.model === 'f1' ? 3.6 : bodyWidth * 1.08;
    for (const s of [-1, 1]) box(0.2, 1.02, 0.46, dark, s * (wSpan * 0.32), spY + 0.36, rearZ);
    box(wSpan, 0.15, 0.65, p, 0, spY + 0.62, rearZ + 0.12, body, { kind: 'paint' });
    box(wSpan, 0.15, 0.65, dark, 0, spY + 0.92, rearZ - 0.18);
  }

  // Rotating Wheels with Brake Discs & Calipers
  const rimColor =
    cfg.wheel === 'gold' ? '#facc15' :
      cfg.wheel === 'neon' ? (cfg.glow !== 'none' ? cfg.glow : '#22d3ee') :
        cfg.wheel === 'sport' ? '#e2e8f0' :
          cfg.wheel === 'offroad' ? '#64748b' : '#475569';

  const tireColor = cfg.wheel === 'offroad' ? '#1c1917' : '#09090b';
  const wRad = cfg.wheel === 'offroad' ? wheelRadius * 1.08 : wheelRadius;
  const wheels = [];

  for (const [wx, wz] of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, wRad, wz);
    body.add(pivot);

    const spinGroup = new THREE.Group();
    pivot.add(spinGroup);

    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(wRad, wRad, wheelWidth, 20),
      getMat(tireColor, { roughness: 0.85, metalness: 0.05 })
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spinGroup.add(tire);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(wRad * 0.6, wRad * 0.6, wheelWidth + 0.04, 16),
      getMat(dark, { kind: 'chrome' })
    );
    rim.rotation.z = Math.PI / 2;
    spinGroup.add(rim);

    // Brake disc
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(wRad * 0.48, wRad * 0.48, wheelWidth * 0.3, 16),
      getMat('#94a3b8', { kind: 'chrome' })
    );
    disc.rotation.z = Math.PI / 2;
    spinGroup.add(disc);

    const lip = new THREE.Mesh(
      new THREE.TorusGeometry(wRad * 0.56, 0.06, 8, 18),
      getMat(rimColor, cfg.wheel === 'neon' ? { emissive: rimColor, emissiveIntensity: 0.9 } : { kind: 'chrome' })
    );
    lip.rotation.y = Math.PI / 2;
    lip.position.x = Math.sign(wx) * (wheelWidth * 0.48);
    spinGroup.add(lip);

    for (let k = 0; k < 5; k++) {
      const sp = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, wRad * 0.96, 0.14),
        getMat(rimColor, cfg.wheel === 'neon' ? { emissive: rimColor, emissiveIntensity: 0.9 } : { kind: 'chrome' })
      );
      sp.position.x = Math.sign(wx) * (wheelWidth * 0.49);
      sp.rotation.x = (k / 5) * Math.PI;
      spinGroup.add(sp);
    }

    // Caliper stays fixed on pivot (doesn't spin with tire)
    box(0.18, wRad * 0.38, wRad * 0.34, '#ef4444', Math.sign(wx) * (wheelWidth * 0.25), wRad * 0.22, -wRad * 0.2, pivot);

    wheels.push({ pivot, spinGroup, isFront: wz > 0, radius: wRad });
  }

  // Neon underglow
  let underglow = null;
  if (cfg.glow !== 'none') {
    const gMat = new THREE.MeshBasicMaterial({
      color: cfg.glow,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide
    });
    underglow = new THREE.Mesh(new THREE.PlaneGeometry(bodyWidth * 1.35, bodyLen * 1.05), gMat);
    underglow.rotation.x = -Math.PI / 2;
    underglow.position.set(0, 0.18, 0);
    body.add(underglow);
  }

  // Nitro flame
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.78, 4.6, 12),
    new THREE.MeshBasicMaterial({ color: '#fb923c', transparent: true, opacity: 0.9 })
  );
  flame.rotation.x = -Math.PI / 2;
  flame.position.set(0, 0.85, -bodyLen / 2 - 2.3);
  flame.visible = false;
  body.add(flame);

  // Player color marker
  let marker = null;
  if (showMarker && playerColor) {
    marker = new THREE.Group();
    marker.position.set(0, markerBaseY, 0);
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.68, 0),
      new THREE.MeshStandardMaterial({ color: playerColor, emissive: playerColor, emissiveIntensity: 0.4, roughness: 0.2 })
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1.1, 18),
      new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide })
    );
    ring.rotation.x = Math.PI / 2;
    marker.add(diamond, ring);
    root.add(marker);
  }

  // Horn ring
  const hornRing = new THREE.Mesh(
    new THREE.RingGeometry(1.4, 2.0, 20),
    new THREE.MeshBasicMaterial({ color: '#facc15', side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
  );
  hornRing.rotation.x = Math.PI / 2;
  hornRing.position.set(0, markerBaseY - 0.9, 0);
  hornRing.visible = false;
  root.add(hornRing);

  const scratchGroup = new THREE.Group();
  scratchGroup.visible = false;
  const scuffMat = new THREE.MeshBasicMaterial({ color: '#111827', transparent: true, opacity: 0.55 });
  for (const [sx, sz, rot] of [[-bodyWidth * 0.48, 0.7, 0.18], [bodyWidth * 0.48, -0.5, -0.22], [0, bodyLen * 0.48, 0.12]]) {
    const sc = new THREE.Mesh(new THREE.BoxGeometry(sx === 0 ? 1.2 : 0.14, 0.15, sx === 0 ? 0.25 : 1.1), scuffMat);
    sc.position.set(sx, deckY - 0.25, sz);
    sc.rotation.z = rot;
    scratchGroup.add(sc);
  }
  body.add(scratchGroup);

  root.userData.markerBaseY = markerBaseY;

  return { g: root, b: body, f: flame, marker, hornRing, underglow, wheels, tailLights, paintMats: [], scratchGroup };
}

export function getCarCustomizationSupport() {
  return {
    paint: true,
    finish: [...FINISHES],
    stripe: [...STRIPES],
    wheel: [...WHEELS],
    spoiler: [...SPOILERS],
    glow: [...GLOWS],
    taillights: true
  };
}
