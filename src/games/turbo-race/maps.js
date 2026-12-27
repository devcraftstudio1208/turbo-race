import { createProceduralTexture, createProceduralPBRMaps, disposeObject } from '../../core/utils/three-helpers.js';
import { applyVolumetricHeightFog, createVolumetricShafts } from './effects.js';

// Cleared CC0 Kenney GLB environment props (public/models/env/KENNEY_CC0_LICENSE.txt)
const envCache = new Map();
const envPending = new Map();
let envLoaderPromise = null;

export const ENV_GLB_FILES = [
  'grandStandCovered.glb', 'grandStandAwning.glb', 'bannerTowerRed.glb', 'bannerTowerGreen.glb',
  'billboard.glb', 'flagCheckers.glb', 'lightPostModern.glb', 'lightPostLarge.glb',
  'overheadLights.glb', 'pitsGarage.glb', 'pitsOffice.glb', 'tent.glb',
  'light-curved-double.glb', 'traffic-light.glb', 'sign-highway-wide.glb',
  'building-type-a.glb', 'building-type-b.glb', 'building-type-c.glb', 'building-type-d.glb',
  'building-type-e.glb', 'building-type-f.glb', 'building-type-g.glb', 'building-type-h.glb',
  'building-type-k.glb', 'building-type-l.glb', 'planter.glb', 'tree-large.glb',
  'tree.glb', 'tree-high.glb', 'tree-small.glb', 'treeLarge.glb', 'treeSmall.glb',
  'rocks-high.glb', 'rocks-low.glb', 'stones.glb',
  'barrierRed.glb', 'barrierWhite.glb', 'electricity-pole.glb', 'fence.glb', 'flag.glb',
  'road-sign-warning.glb'
];

// Kenney kits using the shared `colormap` material resolve `Textures/colormap.png`
// relative to the GLB. Every kit ships a different palette, so we intercept
// that one URL per kit and point it at the matching local copy. This removes
// the dozens of 404s and gives buildings/trees/poles their real colours.
const ENV_KIT_BY_FILE = {
  'building-type-a.glb': 'city-suburban', 'building-type-b.glb': 'city-suburban',
  'building-type-c.glb': 'city-suburban', 'building-type-d.glb': 'city-suburban',
  'building-type-e.glb': 'city-suburban', 'building-type-f.glb': 'city-suburban',
  'building-type-g.glb': 'city-suburban', 'building-type-h.glb': 'city-suburban',
  'building-type-k.glb': 'city-suburban', 'building-type-l.glb': 'city-suburban',
  'planter.glb': 'city-suburban', 'tree-large.glb': 'city-suburban', 'tree-small.glb': 'city-suburban',
  'light-curved.glb': 'city-roads', 'light-curved-double.glb': 'city-roads', 'sign-highway-wide.glb': 'city-roads',
  'electricity-pole.glb': 'city-roads', 'traffic-light.glb': 'city-roads', 'road-sign-warning.glb': 'city-roads',
  'tree-high.glb': 'mini-forest', 'tree.glb': 'mini-forest', 'rocks-high.glb': 'mini-forest',
  'rocks-low.glb': 'mini-forest', 'stones.glb': 'mini-forest', 'tent.glb': 'mini-forest',
  'flag.glb': 'mini-forest', 'fence.glb': 'mini-forest'
};
const COLORMAP_KITS = new Set(['city-suburban', 'city-roads', 'mini-forest']);
const envLoaders = new Map();

function getEnvLoader(GLTFLoader, kit) {
  const key = COLORMAP_KITS.has(kit) ? kit : 'city-roads';
  if (envLoaders.has(key)) return envLoaders.get(key);
  let manager;
  try {
    if (globalThis.THREE?.LoadingManager) {
      manager = new globalThis.THREE.LoadingManager();
      const mapped = `public/models/env/colormaps/${key}.png`;
      manager.setURLModifier(url => (/Textures\/colormap\.png$/i.test(url) ? mapped : url));
    }
  } catch {}
  const loader = new GLTFLoader(manager);
  envLoaders.set(key, loader);
  return loader;
}

export function preloadEnvModel(file) {
  if (envCache.has(file)) return Promise.resolve(envCache.get(file));
  if (envPending.has(file)) return envPending.get(file);
  if (!envLoaderPromise) {
    envLoaderPromise = import('../../../vendor/three/GLTFLoader.js').then(({ GLTFLoader }) => GLTFLoader);
  }
  const kit = ENV_KIT_BY_FILE[file] || 'city-roads';
  const p = envLoaderPromise
    .then(GLTFLoader => new Promise(resolve => {
      const loader = getEnvLoader(GLTFLoader, kit);
      loader.load(
        `public/models/env/${file}`,
        gltf => { envCache.set(file, gltf.scene); envPending.delete(file); resolve(gltf.scene); },
        undefined,
        () => { envPending.delete(file); resolve(null); }
      );
    }))
    .catch(() => { envPending.delete(file); return null; });
  envPending.set(file, p);
  return p;
}

export const CORE_ENV_GLB_FILES = [
  'overheadLights.glb', 'flagCheckers.glb', 'bannerTowerRed.glb', 'bannerTowerGreen.glb',
  'grandStandCovered.glb', 'barrierRed.glb', 'barrierWhite.glb', 'lightPostModern.glb',
  'tree-large.glb', 'building-type-a.glb'
];

export function preloadCoreEnvModels() {
  return Promise.all(CORE_ENV_GLB_FILES.map(preloadEnvModel));
}

export function preloadAllEnvModels() {
  return Promise.all(ENV_GLB_FILES.map(preloadEnvModel));
}

function spawnEnvClone(THREE, file, scale, x, groundY, z, rotY = 0, tint = null) {
  const src = envCache.get(file);
  if (!src) return null;
  const obj = src.clone(true);
  obj.scale.setScalar(scale);
  obj.rotation.y = rotY;
  obj.position.set(x, groundY, z);
  obj.traverse(c => {
    if (!c.isMesh) return;
    c.castShadow = true;
    c.receiveShadow = true;
    if (tint && c.material) {
      const m = c.material.clone();
      if (m.color) m.color.multiply(new THREE.Color(tint));
      c.material = m;
    }
  });
  obj.updateMatrixWorld(true);
  if (THREE.Box3) {
    const box = new THREE.Box3().setFromObject(obj);
    if (isFinite(box.min.y)) obj.position.y += groundY - box.min.y;
  }
  return obj;
}

function addSkyBackdrop(THREE, mapGroup, def) {
  if (!THREE.SphereGeometry) return;
  const isNight = def.id === 'dubai';
  const top = new THREE.Color(def.skyColor);
  const horizon = new THREE.Color(def.fogColor).lerp(new THREE.Color(isNight ? 0x312e81 : 0xffe4b8), isNight ? 0.35 : 0.55);
  const low = horizon.clone().multiplyScalar(0.72);
  const geo = new THREE.SphereGeometry(1250, 32, 20);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 1250;
    if (y >= 0) c.copy(horizon).lerp(top, Math.pow(Math.min(1, y * 1.18), 0.62));
    else c.copy(horizon).lerp(low, Math.min(1, -y * 2.4));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false
  }));
  dome.position.y = 30;
  dome.renderOrder = -100;
  dome.frustumCulled = false;
  mapGroup.add(dome);

  if (isNight && THREE.BufferGeometry && THREE.Points && THREE.PointsMaterial) {
    // Lightweight star field for the night circuit
    const count = 340;
    const starPos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const az = (i * 2.39996) % (Math.PI * 2);
      const el = 0.14 + ((i * 0.6180339) % 1) * 1.28;
      const r = 1130;
      starPos[i * 3] = Math.cos(az) * Math.cos(el) * r;
      starPos[i * 3 + 1] = Math.sin(el) * r + 30;
      starPos[i * 3 + 2] = Math.sin(az) * Math.cos(el) * r;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({
      color: 0xffffff, size: 2.6, sizeAttenuation: false, transparent: true, opacity: 0.8, fog: false, depthWrite: false
    }));
    stars.renderOrder = -99;
    stars.frustumCulled = false;
    mapGroup.add(stars);
  } else if (THREE.CircleGeometry) {
    // Soft glowing daytime sun aligned with the directional key light
    const sunDir = new THREE.Vector3(240, 380, 180).normalize();
    const sunPos = sunDir.multiplyScalar(1080).add(new THREE.Vector3(0, 30, 0));
    const halo = new THREE.Mesh(
      new THREE.CircleGeometry(155, 32),
      new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.16, fog: false, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    halo.position.copy(sunPos);
    halo.lookAt(0, 30, 0);
    halo.renderOrder = -98;
    mapGroup.add(halo);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(58, 32),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb, fog: false, depthWrite: false })
    );
    disc.position.copy(sunPos).add(sunDir.multiplyScalar(-2));
    disc.lookAt(0, 30, 0);
    disc.renderOrder = -97;
    mapGroup.add(disc);
  }
}

export const MAPS = [
  {
    id: 'forest',
    name: 'PINE VALLEY',
    desc: 'Fast woodland sweeps & bridges',
    difficulty: 'EASY',
    defaultLaps: 3,
    skyColor: 0x60a5fa,
    fogColor: 0x93c5fd,
    fogDensity: 0.0008,
    groundColor: 0x265c29,
    groundTex: 'grass',
    curbColor1: 0xef4444,
    curbColor2: 0xf8fafc,
    trackWidth: 26,
    points: [
      [0, 0, -260], [130, 8, -210], [240, 16, -90], [210, 8, 70],
      [270, 0, 190], [180, -4, 270], [30, 0, 230], [-80, 10, 290],
      [-210, 20, 230], [-240, 12, 100], [-160, 4, 10], [-250, -2, -110],
      [-170, -6, -240], [-50, -2, -270]
    ]
  },
  {
    id: 'speedway',
    name: 'TURBO OVAL',
    desc: 'High-speed tri-oval with pit lane',
    difficulty: 'EASY',
    defaultLaps: 5,
    skyColor: 0x38bdf8,
    fogColor: 0x7dd3fc,
    fogDensity: 0.0007,
    groundColor: 0x1e6b34,
    groundTex: 'grass',
    curbColor1: 0xfacc15,
    curbColor2: 0x111827,
    trackWidth: 28,
    points: [
      [0, 0, -260], [160, 8, -230], [260, 14, -90], [250, 6, 90],
      [140, 0, 240], [-140, 0, 240], [-250, 6, 90], [-260, 14, -90],
      [-160, 8, -230]
    ]
  },
  {
    id: 'mumbai',
    name: 'MARINE COAST',
    desc: 'Coastal highway with sea-link turns',
    difficulty: 'MEDIUM',
    defaultLaps: 3,
    skyColor: 0xfb923c,
    fogColor: 0xfdba74,
    fogDensity: 0.0010,
    groundColor: 0x0f766e,
    groundTex: 'water',
    curbColor1: 0xef4444,
    curbColor2: 0xf8fafc,
    trackWidth: 26,
    points: [
      [0, 2, -270], [100, 4, -210], [180, 12, -80], [130, 6, 70],
      [230, 2, 180], [170, 2, 280], [20, 2, 250], [-90, 4, 190],
      [-190, 8, 250], [-260, 6, 130], [-210, 4, 0], [-270, 2, -150],
      [-190, 2, -250]
    ]
  },
  {
    id: 'dubai',
    name: 'NEON NIGHTS',
    desc: 'Skyscrapers & glowing highway curves',
    difficulty: 'MEDIUM',
    defaultLaps: 3,
    skyColor: 0x070b19,
    fogColor: 0x0f172a,
    fogDensity: 0.0014,
    groundColor: 0x090d16,
    groundTex: 'asphalt',
    curbColor1: 0x06b6d4,
    curbColor2: 0xec4899,
    trackWidth: 26,
    points: [
      [0, 0, -260], [190, 0, -260], [260, 0, -150], [260, 0, 70],
      [150, 0, 130], [240, 0, 230], [170, 0, 290], [-30, 0, 270],
      [-190, 0, 290], [-260, 0, 170], [-170, 0, 70], [-270, 0, -40],
      [-270, 0, -190], [-150, 0, -260]
    ]
  },
  {
    id: 'desert',
    name: 'DUNES CANYON',
    desc: 'Sandstone arches & desert chicanes',
    difficulty: 'MEDIUM',
    defaultLaps: 3,
    skyColor: 0xfde047,
    fogColor: 0xfef08a,
    fogDensity: 0.0010,
    groundColor: 0xd97706,
    groundTex: 'sand',
    curbColor1: 0xb91c1c,
    curbColor2: 0xfef3c7,
    trackWidth: 26,
    points: [
      [0, 0, -250], [140, 8, -220], [190, 18, -110], [120, 10, -30],
      [220, 4, 90], [270, 12, 220], [150, 18, 280], [30, 8, 240],
      [-80, 2, 280], [-210, 10, 220], [-260, 20, 90], [-170, 14, 10],
      [-250, 6, -110], [-180, 0, -220]
    ]
  },
  {
    id: 'manali',
    name: 'ALPINE PASS',
    desc: 'Snowy hairpins & icy elevation changes',
    difficulty: 'HARD',
    defaultLaps: 3,
    skyColor: 0x93c5fd,
    fogColor: 0xdbeafe,
    fogDensity: 0.0013,
    groundColor: 0xf1f5f9,
    groundTex: 'snow',
    curbColor1: 0xef4444,
    curbColor2: 0x3b82f6,
    trackWidth: 24,
    points: [
      [0, 0, -230], [130, 16, -190], [190, 32, -90], [100, 44, 0],
      [200, 54, 100], [130, 62, 200], [30, 50, 160], [-60, 40, 240],
      [-180, 28, 180], [-120, 18, 90], [-220, 12, 0], [-150, 6, -120],
      [-190, 2, -220]
    ]
  },
  {
    id: 'monaco',
    name: 'AZURE HARBOR',
    desc: 'Tight barriers & seaside chicane',
    difficulty: 'HARD',
    defaultLaps: 4,
    skyColor: 0x38bdf8,
    fogColor: 0xbae6fd,
    fogDensity: 0.0008,
    groundColor: 0x0284c7,
    groundTex: 'water',
    curbColor1: 0xef4444,
    curbColor2: 0xf8fafc,
    trackWidth: 22,
    points: [
      [0, 0, -230], [100, 4, -210], [170, 10, -160], [200, 16, -80],
      [160, 12, 10], [120, 6, -20], [180, 2, 70], [210, 0, 180],
      [140, 0, 250], [40, 0, 230], [20, 0, 180], [-50, 0, 200],
      [-140, 0, 250], [-220, 2, 190], [-230, 6, 90], [-180, 4, 20],
      [-230, 0, -80], [-170, 0, -180], [-90, 0, -220]
    ]
  }
];

export function getMap(id) {
  return MAPS.find(m => m.id === id) || MAPS[0];
}

export function buildTrackData(THREE, def, numPoints = 600) {
  const v3s = def.points.map(p => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(v3s, true, 'catmullrom', 0.25);

  // Uniform arc-length sampling prevents curve pinching and UV stretching
  const spaced = curve.getSpacedPoints(numPoints);
  spaced.pop(); // remove duplicate closing point

  const PT = [];
  const TAN = [];
  const NOR = [];

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let minY = Infinity, maxY = -Infinity;

  for (let i = 0; i < numPoints; i++) {
    const p = spaced[i];
    const prev = spaced[(i - 1 + numPoints) % numPoints];
    const next = spaced[(i + 1) % numPoints];
    const t = new THREE.Vector3().subVectors(next, prev).normalize();
    const n = new THREE.Vector3(-t.z, 0, t.x).normalize();

    PT.push(p);
    TAN.push(t);
    NOR.push(n);

    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const span = Math.max(maxX - minX, maxZ - minZ) * 1.15;
  const HW = (def.trackWidth || 26) / 2;
  const isStreet = def.id === 'monaco' || def.id === 'dubai' || def.id === 'speedway' || def.id === 'manali';
  const railOffset = HW + (isStreet ? 3.2 : 8.0);
  const railLimit = railOffset - 0.8;

  return { N: numPoints, HW, PT, TAN, NOR, cx, cz, span, minY, maxY, def, railOffset, railLimit };
}

export function buildMapScene(THREE, scene, track) {
  const def = track.def;
  const mapGroup = new THREE.Group();

  // 1. Atmosphere & Lighting
  scene.background = new THREE.Color(def.skyColor);
  scene.fog = new THREE.FogExp2(def.fogColor, def.fogDensity);
  addSkyBackdrop(THREE, mapGroup, def);

  const hemiLight = new THREE.HemisphereLight(def.skyColor, 0x1e293b, def.id === 'dubai' ? 0.95 : 1.3);
  hemiLight.position.set(0, 320, 0);
  mapGroup.add(hemiLight);

  const sun = new THREE.DirectionalLight(def.id === 'dubai' ? 0x93c5fd : 0xfff7ed, def.id === 'dubai' ? 1.15 : 1.9);
  sun.position.set(240, 380, 180);
  sun.castShadow = true;
  sun.shadow.mapSize.width = 2048;
  sun.shadow.mapSize.height = 2048;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 1100;
  const d = 360;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 3.2;
  if (sun.target) mapGroup.add(sun.target);
  mapGroup.add(sun);

  // Cool sky fill + warm ground bounce give cars panoramic, Forza-style form
  const fillLight = new THREE.DirectionalLight(0x93c5fd, def.id === 'dubai' ? 0.5 : 0.34);
  fillLight.position.set(-260, 170, -220);
  mapGroup.add(fillLight);
  const bounceLight = new THREE.DirectionalLight(def.id === 'manali' ? 0xdbeafe : 0xffc78a, def.id === 'dubai' ? 0.28 : 0.3);
  bounceLight.position.set(90, 40, 300);
  mapGroup.add(bounceLight);
  mapGroup.userData.sunLight = sun;
  mapGroup.userData.sunOffset = new THREE.Vector3(240, 380, 180);

  // 2. PBR Textured Ground Plane + Height-Layered Volumetric Fog
  const groundTex = createProceduralTexture(THREE, def.groundTex || 'grass', {
    repeat: [28, 28],
    laneLines: false
  });
  const groundPBR = createProceduralPBRMaps(THREE, def.groundTex || 'grass', { repeat: [28, 28] });
  if (THREE.sRGBEncoding !== undefined) groundTex.encoding = THREE.sRGBEncoding;
  const groundGeo = new THREE.PlaneGeometry(2800, 2800, 32, 32);
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    normalMap: groundPBR ? groundPBR.normalMap : null,
    roughnessMap: groundPBR ? groundPBR.roughnessMap : null,
    normalScale: THREE.Vector2 ? new THREE.Vector2(def.groundTex === 'water' ? 0.65 : 0.9, def.groundTex === 'water' ? 0.65 : 0.9) : undefined,
    color: def.groundTex === 'water' ? 0x38bdf8 : 0xffffff,
    roughness: groundPBR ? 1.0 : (def.groundTex === 'water' ? 0.22 : 0.9),
    metalness: def.groundTex === 'water' ? 0.42 : 0.02,
    envMapIntensity: def.groundTex === 'water' ? 1.15 : 0.42
  });
  applyVolumetricHeightFog(groundMat, THREE, { baseY: (track.minY !== undefined ? track.minY : 0) - 2.2, color: def.fogColor, falloff: 0.036, boost: def.id === 'dubai' ? 1.7 : 1.35 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = (track.minY !== undefined ? track.minY : 0) - 2.2;
  ground.receiveShadow = true;
  mapGroup.add(ground);

  // 3. Textured Ribbon Road + Curbs + Guardrails
  const N = track.N;
  const HW = track.HW;
  const PT = track.PT;
  const NOR = track.NOR;

  const roadPos = [];
  const roadUV = [];
  const roadIndices = [];
  const curbLPos = [];
  const curbRPos = [];
  const curbIndices = [];
  const curbLColors = [];
  const curbRColors = [];
  const skirtLPos = [];
  const skirtRPos = [];
  const skirtIndices = [];
  const railLPos = [];
  const railRPos = [];
  const railLIndices = [];
  const railRIndices = [];

  const col1 = new THREE.Color(def.curbColor1);
  const col2 = new THREE.Color(def.curbColor2);
  const groundY = ground.position.y;
  const railOff = track.railOffset || (HW + 3.2);

  for (let i = 0; i <= N; i++) {
    const idx = i % N;
    const p = PT[idx];
    const n = NOR[idx];

    const lx = p.x - n.x * HW;
    const ly = p.y + 0.08;
    const lz = p.z - n.z * HW;

    const rx = p.x + n.x * HW;
    const ry = p.y + 0.08;
    const rz = p.z + n.z * HW;

    roadPos.push(lx, ly, lz, rx, ry, rz);
    roadUV.push(0, i * 0.25, 1, i * 0.25);

    const cWidth = 2.0;
    const clx = p.x - n.x * (HW + cWidth);
    const clz = p.z - n.z * (HW + cWidth);
    const crx = p.x + n.x * (HW + cWidth);
    const crz = p.z + n.z * (HW + cWidth);

    curbLPos.push(clx, ly + 0.1, clz, lx, ly + 0.08, lz);
    curbRPos.push(rx, ry + 0.08, rz, crx, ry + 0.1, crz);

    // Embankment / road skirt down to groundY so elevated sections never float thin
    const skirtBottom = Math.min(ly - 0.6, groundY - 0.2);
    skirtLPos.push(clx, ly + 0.1, clz, clx - n.x * 1.6, skirtBottom, clz - n.z * 1.6);
    skirtRPos.push(crx, ry + 0.1, crz, crx + n.x * 1.6, skirtBottom, crz + n.z * 1.6);

    // Continuous guardrail beam ribbon
    const rlX = p.x - n.x * railOff;
    const rlZ = p.z - n.z * railOff;
    const rrX = p.x + n.x * railOff;
    const rrZ = p.z + n.z * railOff;
    railLPos.push(rlX, ly + 0.85, rlZ, rlX, ly + 1.45, rlZ);
    railRPos.push(rrX, ry + 0.85, rrZ, rrX, ry + 1.45, rrZ);

    const curbCol = Math.floor(i / 6) % 2 === 0 ? col1 : col2;
    curbLColors.push(curbCol.r, curbCol.g, curbCol.b, curbCol.r, curbCol.g, curbCol.b);
    curbRColors.push(curbCol.r, curbCol.g, curbCol.b, curbCol.r, curbCol.g, curbCol.b);

    if (i < N) {
      const b = i * 2;
      roadIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      curbIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      skirtIndices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      railLIndices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      if (!(def.id === 'speedway' && (i >= 535 || i <= 70))) {
        railRIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
  }

  const asphaltTex = createProceduralTexture(THREE, 'asphalt', {
    base: def.id === 'dubai' ? '#1c2028' : '#2b2f36',
    laneLines: true
  });
  const asphaltPBR = createProceduralPBRMaps(THREE, 'asphalt', { size: 512, normalStrength: 2.2 });
  if (THREE.sRGBEncoding !== undefined) asphaltTex.encoding = THREE.sRGBEncoding;
  // Crisp anisotropic filtering so road lines & tarmac grain stay tack-sharp down straights
  if (asphaltTex) asphaltTex.anisotropy = 8;
  if (asphaltPBR?.normalMap) asphaltPBR.normalMap.anisotropy = 8;
  if (asphaltPBR?.roughnessMap) asphaltPBR.roughnessMap.anisotropy = 8;
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUV, 2));
  roadGeo.setIndex(roadIndices);
  roadGeo.computeVertexNormals();
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    normalMap: asphaltPBR ? asphaltPBR.normalMap : null,
    roughnessMap: asphaltPBR ? asphaltPBR.roughnessMap : null,
    normalScale: THREE.Vector2 ? new THREE.Vector2(0.85, 0.85) : undefined,
    roughness: asphaltPBR ? (def.id === 'dubai' ? 0.65 : 0.9) : 0.52,
    metalness: def.id === 'dubai' ? 0.25 : 0.12,
    envMapIntensity: def.id === 'dubai' ? 1.35 : 0.95
  });
  applyVolumetricHeightFog(roadMat, THREE, { baseY: (track.minY !== undefined ? track.minY : 0) - 2, color: def.fogColor, falloff: 0.04, boost: def.id === 'dubai' ? 1.5 : 1.0 });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  mapGroup.add(roadMesh);

  const curbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const curbLGeo = new THREE.BufferGeometry();
  curbLGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbLPos, 3));
  curbLGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbLColors, 3));
  curbLGeo.setIndex(curbIndices);
  curbLGeo.computeVertexNormals();
  const curbLMesh = new THREE.Mesh(curbLGeo, curbMat);
  curbLMesh.receiveShadow = true;
  mapGroup.add(curbLMesh);

  const curbRGeo = new THREE.BufferGeometry();
  curbRGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbRPos, 3));
  curbRGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbRColors, 3));
  curbRGeo.setIndex(curbIndices);
  curbRGeo.computeVertexNormals();
  const curbRMesh = new THREE.Mesh(curbRGeo, curbMat);
  curbRMesh.receiveShadow = true;
  mapGroup.add(curbRMesh);

  // Road embankment skirts & continuous guardrails
  const skirtMat = new THREE.MeshStandardMaterial({
    color: def.id === 'desert' ? 0x92400e : def.id === 'dubai' ? 0x1e293b : 0x334155,
    roughness: 0.9,
    side: THREE.DoubleSide
  });
  for (const posArr of [skirtLPos, skirtRPos]) {
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    sg.setIndex(skirtIndices);
    sg.computeVertexNormals();
    const sm = new THREE.Mesh(sg, skirtMat);
    sm.receiveShadow = true;
    mapGroup.add(sm);
  }

  const railBeamMat = new THREE.MeshStandardMaterial({
    color: def.id === 'dubai' ? 0x38bdf8 : 0xcbd5e1,
    emissive: def.id === 'dubai' ? 0x0284c7 : 0x000000,
    emissiveIntensity: def.id === 'dubai' ? 0.35 : 0,
    metalness: 0.65,
    roughness: 0.3,
    side: THREE.DoubleSide
  });
  for (const [rPos, rIdx] of [[railLPos, railLIndices], [railRPos, railRIndices]]) {
    if (!rIdx.length) continue;
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    rg.setIndex(rIdx);
    rg.computeVertexNormals();
    mapGroup.add(new THREE.Mesh(rg, railBeamMat));
  }

  // Instanced guardrail posts & bridge supports
  const railPostGeo = new THREE.BoxGeometry(0.42, 1.65, 0.42);
  const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.35 });
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.75 });
  const stepRail = def.id === 'monaco' || def.id === 'manali' ? 8 : 14;
  const postPositions = [];
  for (let i = 0; i < N; i += stepRail) {
    const p = PT[i];
    const n = NOR[i];
    for (const s of [-1, 1]) {
      if (def.id === 'speedway' && s === 1 && (i >= 535 || i <= 70)) continue;
      postPositions.push([p.x + n.x * (railOff + 0.1) * s, p.y + 0.85, p.z + n.z * (railOff + 0.1) * s]);
    }
    const elev = p.y - groundY;
    if (elev > 4.0 && i % 24 === 0) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, elev, 10), pillarMat);
      pillar.position.set(p.x, groundY + elev / 2, p.z);
      pillar.castShadow = true;
      mapGroup.add(pillar);
    }
  }
  if (postPositions.length) {
    const instPosts = new THREE.InstancedMesh(railPostGeo, railMat, postPositions.length);
    const dummy = new THREE.Object3D();
    postPositions.forEach(([x, y, z], idx) => {
      dummy.position.set(x, y, z);
      dummy.updateMatrix();
      instPosts.setMatrixAt(idx, dummy.matrix);
    });
    instPosts.castShadow = true;
    mapGroup.add(instPosts);
  }

  // Start / Finish Gantry with Checkered Banner
  const startP = PT[0];
  const gantry = new THREE.Group();
  gantry.position.set(startP.x, startP.y, startP.z);
  gantry.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(track.TAN[0].x, track.TAN[0].z));

  const checkerTex = createProceduralTexture(THREE, 'checker', { cells: 12 });
  if (THREE.sRGBEncoding !== undefined) checkerTex.encoding = THREE.sRGBEncoding;
  const sfStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(HW * 2, 3.6),
    new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.6, side: THREE.DoubleSide })
  );
  sfStrip.rotation.x = -Math.PI / 2;
  sfStrip.position.y = 0.16;
  sfStrip.receiveShadow = true;
  gantry.add(sfStrip);

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.4 });
  const archPoleL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 16, 1.4), poleMat);
  archPoleL.position.set(-HW - 2.8, 8, 0);
  archPoleL.castShadow = true;
  const archPoleR = archPoleL.clone();
  archPoleR.position.set(HW + 2.8, 8, 0);
  const archTop = new THREE.Mesh(
    new THREE.BoxGeometry(HW * 2 + 7, 2.8, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, metalness: 0.3, roughness: 0.4 })
  );
  archTop.position.set(0, 16, 0);
  archTop.castShadow = true;
  const archSign = new THREE.Mesh(
    new THREE.PlaneGeometry(HW * 1.4, 2.0),
    new THREE.MeshBasicMaterial({ map: checkerTex, side: THREE.DoubleSide })
  );
  archSign.position.set(0, 16, 1.15);
  gantry.add(archPoleL, archPoleR, archTop, archSign);
  const cc0Overhead = spawnEnvClone(THREE, 'overheadLights.glb', HW * 2.15, 0, 0, 0, 0);
  if (cc0Overhead) gantry.add(cc0Overhead);
  for (const s of [-1, 1]) {
    const flag = spawnEnvClone(THREE, 'flagCheckers.glb', 12, s * (HW + 5.2), 0, 3.0, s > 0 ? 0 : Math.PI);
    if (flag) gantry.add(flag);
    const tower = spawnEnvClone(THREE, s > 0 ? 'bannerTowerRed.glb' : 'bannerTowerGreen.glb', 12, s * (HW + 7.5), 0, -4.5, 0);
    if (tower) gantry.add(tower);
  }
  mapGroup.add(gantry);

  // Starting Grid Boxes (P1..P8 white painted brackets behind start line!)
  const gridMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
  for (let gi = 0; gi < 8; gi++) {
    const k = (N - 8 - (gi >> 1) * 9 + N) % N;
    const o = gi % 2 ? 5.5 : -5.5;
    const gp = PT[k];
    const gn = NOR[k];
    const gt = track.TAN[k];
    const boxGrp = new THREE.Group();
    boxGrp.position.set(gp.x + gn.x * o, gp.y + 0.135, gp.z + gn.z * o);
    boxGrp.rotation.y = Math.atan2(gt.x, gt.z);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.32), gridMat);
    front.rotation.x = -Math.PI / 2; front.position.set(0, 0, 3.6);
    const sideL = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 2.2), gridMat);
    sideL.rotation.x = -Math.PI / 2; sideL.position.set(-1.95, 0, 2.5);
    const sideR = sideL.clone(); sideR.position.x = 1.95;
    boxGrp.add(front, sideL, sideR);
    mapGroup.add(boxGrp);
  }

  // Braking-zone Distance Marker Boards (150 / 100 / 50) on track approaches
  if (typeof document !== 'undefined' && THREE.CanvasTexture) {
    const makeBoardTex = label => {
      const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
      const cx = cv.getContext('2d');
      cx.fillStyle = '#0f172a'; cx.fillRect(0, 0, 128, 64);
      cx.strokeStyle = '#f97316'; cx.lineWidth = 6; cx.strokeRect(3, 3, 122, 58);
      cx.fillStyle = '#f8fafc'; cx.font = 'bold 42px sans-serif';
      cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(label, 64, 34);
      const t = new THREE.CanvasTexture(cv);
      if (THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;
      return t;
    };
    const bTextures = { '150': makeBoardTex('150'), '100': makeBoardTex('100'), '50': makeBoardTex('50') };
    const bGeo = new THREE.PlaneGeometry(4.4, 2.2);
    for (let i = 0; i < N; i += 150) {
      for (const [offStep, lbl] of [[0, '150'], [6, '100'], [12, '50']]) {
        const k = (i + offStep) % N;
        const p = PT[k]; const n = NOR[k]; const t = track.TAN[k];
        const m = new THREE.Mesh(bGeo, new THREE.MeshBasicMaterial({ map: bTextures[lbl], side: THREE.DoubleSide }));
        m.position.set(p.x - n.x * (railOff + 1.8), p.y + 2.4, p.z - n.z * (railOff + 1.8));
        m.rotation.y = Math.atan2(-t.x, -t.z);
        mapGroup.add(m);
      }
    }
  }

  // 4. Pit Lane for Speedway
  if (def.id === 'speedway') {
    const pitPos = [];
    const pitIndices = [];
    const pitSteps = [];
    for (let i = 540; i <= 600; i++) pitSteps.push(i % N);
    for (let i = 0; i <= 65; i++) pitSteps.push(i);

    for (let s = 0; s < pitSteps.length; s++) {
      const k = pitSteps[s];
      const p = PT[k];
      const n = NOR[k];
      pitPos.push(
        p.x + n.x * (HW + 3), p.y + 0.12, p.z + n.z * (HW + 3),
        p.x + n.x * (HW + 17), p.y + 0.12, p.z + n.z * (HW + 17)
      );
      if (s < pitSteps.length - 1) {
        const b = s * 2;
        pitIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const pitGeo = new THREE.BufferGeometry();
    pitGeo.setAttribute('position', new THREE.Float32BufferAttribute(pitPos, 3));
    pitGeo.setIndex(pitIndices);
    pitGeo.computeVertexNormals();
    const pitMesh = new THREE.Mesh(pitGeo, new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.7 }));
    pitMesh.receiveShadow = true;
    mapGroup.add(pitMesh);
  }

  // 5. Thematic 3D Cartoon Props
  const propGroup = new THREE.Group();
  mapGroup.add(propGroup);

  const treeTrunkGeo = new THREE.CylinderGeometry(0.8, 1.1, 7, 8);
  const treeLeafGeo = new THREE.ConeGeometry(5.2, 14, 9);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c2c0e, roughness: 0.85 });
  const leafMat = new THREE.MeshStandardMaterial({ color: def.id === 'manali' ? 0xe2e8f0 : 0x16a34a, roughness: 0.75 });

  const palmTrunkGeo = new THREE.CylinderGeometry(0.6, 1.0, 16, 8);
  const palmLeafGeo = new THREE.ConeGeometry(7.5, 4.5, 8);
  const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.7 });

  const rockGeo = new THREE.DodecahedronGeometry(6.5, 1);
  const rockMat = new THREE.MeshStandardMaterial({ color: def.id === 'desert' ? 0xb45309 : 0x475569, roughness: 0.9 });

  const buildingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.6, roughness: 0.3 });
  const neonMats = [
    new THREE.MeshBasicMaterial({ color: 0x06b6d4 }),
    new THREE.MeshBasicMaterial({ color: 0xec4899 }),
    new THREE.MeshBasicMaterial({ color: 0xfacc15 })
  ];

  const isClearOfTrack = (px, pz, minClear = HW + 12) => {
    const minSq = minClear * minClear;
    for (let j = 0; j < N; j += 4) {
      const dx = px - PT[j].x;
      const dz = pz - PT[j].z;
      if (dx * dx + dz * dz < minSq) return false;
    }
    return true;
  };

  // Start-straight grandstands & pit garages using cleared CC0 Kenney Racing Kit GLBs
  for (let gi = 0; gi < 3; gi++) {
    const k = (N - 18 + gi * 18) % N;
    const sp = PT[k];
    const sn = NOR[k];
    const yaw = Math.atan2(track.TAN[k].x, track.TAN[k].z);
    const gsX = sp.x - sn.x * (railOff + 18);
    const gsZ = sp.z - sn.z * (railOff + 18);
    if (isClearOfTrack(gsX, gsZ, railOff + 8)) {
      const stand = spawnEnvClone(THREE, gi % 2 === 0 ? 'grandStandCovered.glb' : 'grandStandAwning.glb', 18, gsX, groundY, gsZ, yaw + Math.PI / 2);
      if (stand) propGroup.add(stand);
    }
    const pitX = sp.x + sn.x * (railOff + (def.id === 'speedway' ? 28 : 17));
    const pitZ = sp.z + sn.z * (railOff + (def.id === 'speedway' ? 28 : 17));
    if (isClearOfTrack(pitX, pitZ, railOff + 8)) {
      const pit = spawnEnvClone(THREE, gi === 1 ? 'pitsOffice.glb' : 'pitsGarage.glb', 16, pitX, groundY, pitZ, yaw - Math.PI / 2);
      if (pit) propGroup.add(pit);
    }
  }

  // CC0 Trackside infrastructure & biome buildings/trees/rocks across all 7 circuits
  const cityBuildings = [
    'building-type-a.glb', 'building-type-b.glb', 'building-type-c.glb', 'building-type-d.glb',
    'building-type-e.glb', 'building-type-f.glb', 'building-type-g.glb', 'building-type-h.glb',
    'building-type-k.glb', 'building-type-l.glb'
  ];

  for (let i = 0; i < N; i += 10) {
    const p = PT[i];
    const n = NOR[i];
    const t = track.TAN[i];
    const yaw = Math.atan2(t.x, t.z);
    const sideDist = railOff + 14 + ((i * 19) % 34);

    // Streetlights along road edge for urban/night/speedway/coastal circuits
    if ((def.id === 'dubai' || def.id === 'monaco' || def.id === 'mumbai' || def.id === 'speedway') && i % 20 === 0) {
      const lSide = (i / 20) % 2 === 0 ? 1 : -1;
      const lx = p.x + n.x * (railOff + 2.4) * lSide;
      const lz = p.z + n.z * (railOff + 2.4) * lSide;
      const light = spawnEnvClone(THREE, def.id === 'dubai' ? 'light-curved-double.glb' : 'lightPostModern.glb', def.id === 'dubai' ? 6.5 : 16, lx, p.y, lz, yaw + (lSide > 0 ? Math.PI / 2 : -Math.PI / 2));
      if (light) propGroup.add(light);
    }

    for (const s of [-1, 1]) {
      const px = p.x + n.x * sideDist * s + (t.x * 6);
      const pz = p.z + n.z * sideDist * s + (t.z * 6);
      if (!isClearOfTrack(px, pz, railOff + 8)) continue;
      const py = groundY;

      if (def.id === 'forest' || def.id === 'manali') {
        const treeFile = i % 30 === 0 ? 'rocks-high.glb' : (i % 20 === 0 ? 'tree-high.glb' : 'tree.glb');
        const tint = def.id === 'manali' ? (treeFile.startsWith('rocks') ? '#dbeafe' : '#e2e8f0') : null;
        const cc0 = spawnEnvClone(THREE, treeFile, treeFile.startsWith('rocks') ? 4.8 + (i % 3) * 1.2 : 6.2 + (i % 4) * 1.1, px, py, pz, i * 0.4, tint);
        if (cc0) {
          propGroup.add(cc0);
        } else {
          const tree = new THREE.Group();
          tree.position.set(px, py, pz);
          const trunk = new THREE.Mesh(treeTrunkGeo, trunkMat);
          trunk.position.y = 3.5;
          trunk.castShadow = true;
          const leaves = new THREE.Mesh(treeLeafGeo, leafMat);
          leaves.position.y = 12;
          leaves.castShadow = true;
          tree.add(trunk, leaves);
          const scale = 0.8 + ((i % 5) * 0.15);
          tree.scale.set(scale, scale, scale);
          propGroup.add(tree);
        }
        if (i % 60 === 0 && s === 1) {
          const camp = spawnEnvClone(THREE, 'tent.glb', 5.0, px + n.x * 12, py, pz + n.z * 12, yaw);
          if (camp) propGroup.add(camp);
        }
      } else if (def.id === 'mumbai' || def.id === 'monaco') {
        if (i % 20 === 0 && s === -1) {
          const bFile = cityBuildings[(i / 20) % cityBuildings.length | 0];
          const bldg = spawnEnvClone(THREE, bFile, 11.5, px + n.x * -10, py, pz + n.z * -10, yaw + Math.PI / 2);
          if (bldg) { propGroup.add(bldg); continue; }
        }
        const treeObj = spawnEnvClone(THREE, i % 40 === 0 ? 'planter.glb' : 'tree-large.glb', i % 40 === 0 ? 5.5 : 8.2, px, py, pz, i * 0.3);
        if (treeObj) {
          propGroup.add(treeObj);
        } else {
          const palm = new THREE.Group();
          palm.position.set(px, py, pz);
          const trunk = new THREE.Mesh(palmTrunkGeo, trunkMat);
          trunk.position.y = 8;
          trunk.rotation.z = s * 0.12;
          trunk.castShadow = true;
          const leaves = new THREE.Mesh(palmLeafGeo, palmLeafMat);
          leaves.position.y = 16;
          leaves.castShadow = true;
          palm.add(trunk, leaves);
          propGroup.add(palm);
        }
      } else if (def.id === 'desert') {
        const rockFile = i % 30 === 0 ? 'billboard.glb' : (i % 20 === 0 ? 'rocks-high.glb' : 'rocks-low.glb');
        const obj = spawnEnvClone(THREE, rockFile, rockFile === 'billboard.glb' ? 12 : 6.2 + (i % 4) * 1.6, px, py, pz, yaw, rockFile === 'billboard.glb' ? null : '#f59e0b');
        if (obj) {
          propGroup.add(obj);
        } else {
          const rock = new THREE.Mesh(rockGeo, rockMat);
          rock.position.set(px, py + 2.5, pz);
          const sc = 0.8 + ((i % 7) * 0.28);
          rock.scale.set(sc, sc * 1.5, sc);
          rock.rotation.set(i * 0.2, i * 0.5, 0);
          rock.castShadow = true;
          propGroup.add(rock);
        }
      } else if (def.id === 'dubai') {
        // Real CC0 city buildings around inner blocks + tall glowing skyline towers behind
        if (i % 20 === 0) {
          const bFile = cityBuildings[(i / 20 + (s > 0 ? 3 : 0)) % cityBuildings.length | 0];
          const bldgLow = spawnEnvClone(THREE, bFile, 12.5, px, py, pz, yaw + (s > 0 ? -Math.PI / 2 : Math.PI / 2));
          if (bldgLow) propGroup.add(bldgLow);
        }
        const h = 48 + ((i * 29) % 90);
        const towerX = px + n.x * 24 * s;
        const towerZ = pz + n.z * 24 * s;
        if (isClearOfTrack(towerX, towerZ, railOff + 18)) {
          const bldg = new THREE.Mesh(new THREE.BoxGeometry(22, h, 22), buildingMat);
          bldg.position.set(towerX, py + h / 2, towerZ);
          const stripe = new THREE.Mesh(new THREE.BoxGeometry(22.8, 1.8, 22.8), neonMats[i % neonMats.length]);
          stripe.position.set(towerX, py + h * 0.84, towerZ);
          propGroup.add(bldg, stripe);
        }
      } else if (def.id === 'speedway') {
        if (i % 30 === 0) {
          const stand = spawnEnvClone(THREE, 'grandStandCovered.glb', 17, px, py, pz, yaw + (s > 0 ? -Math.PI / 2 : Math.PI / 2));
          if (stand) propGroup.add(stand);
          const bb = spawnEnvClone(THREE, 'billboard.glb', 13, px + t.x * 16, py, pz + t.z * 16, yaw + Math.PI / 2);
          if (bb) propGroup.add(bb);
        }
        if (i % 40 === 0) {
          const pole = spawnEnvClone(THREE, 'lightPostLarge.glb', 18, px - n.x * 10 * s, py, pz - n.z * 10 * s, yaw);
          if (pole) propGroup.add(pole);
        }
      }
    }
  }

  // Extra CC0 trackside dressing: safety barriers, fences, flags, warning and
  // highway signs, traffic lights, utility poles, overhead lights and small trees.
  const urban = def.id === 'dubai' || def.id === 'monaco' || def.id === 'mumbai' || def.id === 'speedway';
  const forestMap = def.id === 'forest' || def.id === 'manali';
  const dress = (file, scale, x, gy, z, rotY = 0, tint = null) => {
    const o = spawnEnvClone(THREE, file, scale, x, gy, z, rotY, tint);
    if (!o) return null;
    // Kit pieces are modelled around an off-origin pivot; recentre horizontally
    // on the requested trackside point while keeping the grounded height.
    if (THREE.Box3) {
      o.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(o);
      o.position.x += x - (bb.min.x + bb.max.x) / 2;
      o.position.z += z - (bb.min.z + bb.max.z) / 2;
    }
    propGroup.add(o);
    return o;
  };
  for (let i = 0; i < N; i += 3) {
    const p = PT[i];
    const n = NOR[i];
    const t = track.TAN[i];
    const yaw = Math.atan2(t.x, t.z);
    const alongYaw = yaw - Math.PI / 2; // local X along the racing line
    for (const s of [-1, 1]) {
      const faceYaw = Math.atan2(n.z * s, -n.x * s); // thin face turned toward the road
      const side = (dist) => [p.x + n.x * dist * s, p.z + n.z * dist * s];

      // Painted jersey barriers hugging the rail on street & speedway circuits
      if (urban && i % 6 === 0) {
        const [bx, bz] = side(railOff + 1.15);
        if (isClearOfTrack(bx, bz, railOff - 0.4)) {
          dress(i % 12 === 0 ? 'barrierRed.glb' : 'barrierWhite.glb', 7.5, bx, p.y, bz, alongYaw);
        }
      }

      // Sponsor / track flags on poles every so often, alternating sides
      if (i % 24 === 0 && s === ((i / 24) % 2 === 0 ? 1 : -1)) {
        const [fx, fz] = side(railOff + 5.5);
        if (isClearOfTrack(fx, fz, railOff + 4)) dress('flag.glb', 8, fx, p.y, fz, alongYaw);
      }

      // Warning signs on corner entries
      if (i % 36 === 18 && s === 1) {
        const [wx, wz] = side(railOff + 2.6);
        if (isClearOfTrack(wx, wz, railOff + 1.5)) dress('road-sign-warning.glb', 5.5, wx, p.y, wz, faceYaw);
      }

      // Wide highway direction sign (kept modest so its plain back stays subtle)
      if (i % 54 === 12 && s === -1) {
        const [hx2, hz2] = side(railOff + 8.5);
        if (isClearOfTrack(hx2, hz2, railOff + 7)) dress('sign-highway-wide.glb', 6, hx2, p.y, hz2, faceYaw);
      }

      // Traffic lights on city street circuits
      if (urban && i % 27 === 9 && s === 1) {
        const [tx, tz] = side(railOff + 3.0);
        if (isClearOfTrack(tx, tz, railOff + 2)) dress('traffic-light.glb', 7, tx, p.y, tz, faceYaw);
      }

      // Wooden ranch fencing lining forest, mountain and desert trails
      if ((forestMap || def.id === 'desert') && i % 12 === 0) {
        const [ex, ez] = side(railOff + 4.5);
        if (isClearOfTrack(ex, ez, railOff + 3)) {
          dress('fence.glb', 10, ex, p.y, ez, alongYaw, def.id === 'desert' ? '#e7c9a0' : null);
        }
      }

      // Utility poles behind the tree line on rural & city tracks
      if (def.id !== 'speedway' && def.id !== 'dubai' && i % 33 === 0 && s === ((i / 33) % 2 === 0 ? 1 : -1)) {
        const [ux, uz] = side(railOff + 23);
        if (isClearOfTrack(ux, uz, railOff + 16)) dress('electricity-pole.glb', 14, ux, p.y, uz, faceYaw);
      }

      // Small conifers for depth between the tall trees
      if (forestMap && i % 12 === 6) {
        const [sx2, sz2] = side(railOff + 22 + ((i * 7) % 16));
        if (isClearOfTrack(sx2, sz2, railOff + 10)) {
          dress('tree-small.glb', 11 + (i % 3) * 1.4, sx2, p.y, sz2, i * 0.7, def.id === 'manali' ? '#e2e8f0' : null);
        }
      }
    }
  }

  const volShafts = createVolumetricShafts(THREE, mapGroup, track, def);
  mapGroup.userData.volShafts = volShafts;
  scene.add(mapGroup);
  return mapGroup;
}

export { disposeObject };
