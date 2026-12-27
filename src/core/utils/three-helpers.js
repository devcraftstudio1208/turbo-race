const texCache = new Map();

export function createProceduralTexture(THREE, type, options = {}) {
  const key = `${type}_${JSON.stringify(options)}`;
  if (texCache.has(key)) return texCache.get(key);

  const size = options.size || 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (type === 'asphalt') {
    const w = options.width || 1024;
    const h = options.height || 512;
    canvas.width = w;
    canvas.height = h;
    // Deep motorsport charcoal base
    ctx.fillStyle = options.base || '#2b2f36';
    ctx.fillRect(0, 0, w, h);

    // Subtle aggregate tarmac grain (fine 1px-2px micro-mineral speckle, no huge blobs)
    let seed = 4242;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 42000; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const v = 34 + Math.floor(rand() * 32);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(x, y, rand() > 0.7 ? 2 : 1, 1);
    }

    // Smooth dark rubberized racing-line grooves (matching pro circuit tarmac!)
    const drawGroove = (cx, spread, alpha) => {
      const g = ctx.createLinearGradient(cx - spread, 0, cx + spread, 0);
      g.addColorStop(0, 'rgba(10,12,16,0)');
      g.addColorStop(0.5, `rgba(10,12,16,${alpha})`);
      g.addColorStop(1, 'rgba(10,12,16,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - spread, 0, spread * 2, h);
    };
    drawGroove(w * 0.28, w * 0.085, 0.36);
    drawGroove(w * 0.42, w * 0.06, 0.22);
    drawGroove(w * 0.58, w * 0.06, 0.22);
    drawGroove(w * 0.72, w * 0.085, 0.36);

    // Subtle light grey shoulder runoff wear strips near both edges
    ctx.fillStyle = 'rgba(203,213,225,0.06)';
    ctx.fillRect(0, 0, w * 0.055, h);
    ctx.fillRect(w * 0.945, 0, w * 0.055, h);

    // Faint longitudinal tar expansion seams
    ctx.fillStyle = 'rgba(15,18,24,0.28)';
    ctx.fillRect(w * 0.5, 0, 2, h);

    if (options.laneLines !== false) {
      // Crisp solid white circuit boundary lines
      ctx.fillStyle = 'rgba(248,250,252,0.88)';
      ctx.fillRect(w * 0.048, 0, w * 0.016, h);
      ctx.fillRect(w * 0.936, 0, w * 0.016, h);
      // Subtle dashed overtaking center line
      ctx.fillStyle = 'rgba(226,232,240,0.52)';
      ctx.fillRect(w * 0.494, h * 0.05, w * 0.012, h * 0.30);
      ctx.fillRect(w * 0.494, h * 0.55, w * 0.012, h * 0.30);
    }
  } else if (type === 'grass') {
    ctx.fillStyle = options.base || '#2f6e32';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 14; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const g = 85 + Math.floor(Math.random() * 55);
      ctx.fillStyle = `rgb(${35 + (i % 25)},${g},${35 + (i % 20)})`;
      ctx.fillRect(x, y, 3, 6);
    }
  } else if (type === 'sand') {
    ctx.fillStyle = options.base || '#d99b43';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 4) {
      const wave = Math.sin((y / size) * Math.PI * 6) * 10;
      ctx.fillStyle = `rgba(255,240,200,${0.05 + Math.abs(wave) * 0.004})`;
      ctx.fillRect(0, y, size, 2);
    }
    for (let i = 0; i < size * 10; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(120,53,15,0.12)' : 'rgba(254,243,199,0.14)';
      ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
    }
  } else if (type === 'snow') {
    ctx.fillStyle = options.base || '#e8f1fb';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < size * 8; i++) {
      ctx.fillStyle = Math.random() > 0.4 ? 'rgba(255,255,255,0.5)' : 'rgba(148,163,184,0.18)';
      ctx.fillRect(Math.random() * size, Math.random() * size, 3, 3);
    }
  } else if (type === 'water') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#0284c7');
    grad.addColorStop(0.5, '#0369a1');
    grad.addColorStop(1, '#0ea5e9');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    for (let y = 12; y < size; y += 24) {
      ctx.beginPath();
      for (let x = 0; x <= size; x += 16) {
        const wy = y + Math.sin((x / size) * Math.PI * 4) * 4;
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }
  } else if (type === 'checker') {
    const cells = options.cells || 8;
    const step = size / cells;
    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? (options.light || '#f8fafc') : (options.dark || '#0f172a');
        ctx.fillRect(c * step, r * step, step, step);
      }
    }
  } else if (type === 'wood') {
    ctx.fillStyle = options.base || '#78350f';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 3) {
      ctx.fillStyle = y % 9 === 0 ? 'rgba(40,16,4,0.28)' : 'rgba(180,100,40,0.14)';
      ctx.fillRect(0, y, size, 2);
    }
  } else if (type === 'marble') {
    ctx.fillStyle = options.base || '#e2e8f0';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(100,116,139,0.2)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      ctx.moveTo(Math.random() * size, 0);
      ctx.bezierCurveTo(
        Math.random() * size, size * 0.33,
        Math.random() * size, size * 0.66,
        Math.random() * size, size
      );
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (options.repeat) {
    tex.repeat.set(options.repeat[0], options.repeat[1]);
  }
  tex.needsUpdate = true;
  texCache.set(key, tex);
  return tex;
}

export function createProceduralPBRMaps(THREE, type, options = {}) {
  const key = `pbr_${type}_${JSON.stringify(options)}`;
  if (texCache.has(key)) return texCache.get(key);
  if (typeof document === 'undefined' || !THREE?.CanvasTexture) return null;

  const size = options.size || 256;
  const h = new Float32Array(size * size);
  const rArr = new Uint8Array(size * size);

  // Deterministic pseudo-random helper so maps stay crisp and consistent
  let seed = 1337;
  for (let i = 0; i < type.length; i++) seed = (seed * 31 + type.charCodeAt(i)) >>> 0;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  const idx = (x, y) => ((y + size) % size) * size + ((x + size) % size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const u = x / size;
      const v = y / size;
      if (type === 'asphalt') {
        const grain = rand() * 0.55 + (Math.sin(u * Math.PI * 16) * Math.cos(v * Math.PI * 16)) * 0.12;
        const tireBand = Math.exp(-Math.pow((u - 0.28) / 0.11, 2)) + Math.exp(-Math.pow((u - 0.72) / 0.11, 2));
        const puddle = Math.max(0, Math.sin(u * Math.PI * 4 + 0.4) * Math.cos(v * Math.PI * 6 - 0.7) - 0.35);
        h[i] = grain - tireBand * 0.15 - puddle * 0.28;
        const rough = 0.74 - tireBand * 0.22 - puddle * 0.46 + (rand() - 0.5) * 0.08;
        rArr[i] = Math.round(Math.max(0.14, Math.min(0.95, rough)) * 255);
      } else if (type === 'sand') {
        const ripple = Math.sin(v * Math.PI * 18 + Math.sin(u * Math.PI * 4) * 1.4) * 0.5;
        h[i] = ripple + (rand() - 0.5) * 0.18;
        rArr[i] = Math.round(Math.max(0.55, Math.min(0.98, 0.86 + (rand() - 0.5) * 0.12 - ripple * 0.08)) * 255);
      } else if (type === 'snow') {
        const drift = Math.sin(u * Math.PI * 6) * Math.cos(v * Math.PI * 6) * 0.45;
        const glint = rand() > 0.96 ? -0.42 : 0;
        h[i] = drift + (rand() - 0.5) * 0.25;
        rArr[i] = Math.round(Math.max(0.22, Math.min(0.94, 0.72 + glint + (rand() - 0.5) * 0.1)) * 255);
      } else if (type === 'water') {
        const w1 = Math.sin((u * 6 + v * 2) * Math.PI * 2);
        const w2 = Math.cos((u * 3 - v * 7) * Math.PI * 2);
        const w3 = Math.sin((u * 11 + v * 9) * Math.PI * 2) * 0.4;
        h[i] = (w1 + w2 * 0.7 + w3) * 0.45;
        rArr[i] = Math.round(Math.max(0.08, Math.min(0.32, 0.15 + Math.abs(w3) * 0.14)) * 255);
      } else {
        // grass / curb / default micro-detail
        h[i] = (rand() - 0.5) * 0.7 + Math.sin(u * Math.PI * 10) * Math.sin(v * Math.PI * 10) * 0.22;
        rArr[i] = Math.round(Math.max(0.45, Math.min(0.96, 0.82 + (rand() - 0.5) * 0.16)) * 255);
      }
    }
  }

  const nCanvas = document.createElement('canvas');
  nCanvas.width = nCanvas.height = size;
  const nCtx = nCanvas.getContext('2d');
  const nImg = nCtx.createImageData(size, size);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(size, size);

  const strength = options.normalStrength ?? (type === 'water' ? 1.8 : type === 'sand' ? 2.4 : 2.1);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = (h[idx(x + 1, y)] - h[idx(x - 1, y)]) * strength;
      const dy = (h[idx(x, y + 1)] - h[idx(x, y - 1)]) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const p = i * 4;
      nImg.data[p] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[p + 3] = 255;

      const rv = rArr[i];
      rImg.data[p] = rv;
      rImg.data[p + 1] = rv;
      rImg.data[p + 2] = rv;
      rImg.data[p + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(nCanvas);
  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  for (const t of [normalMap, roughnessMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    if (THREE.LinearEncoding !== undefined) t.encoding = THREE.LinearEncoding;
    if (options.repeat) t.repeat.set(options.repeat[0], options.repeat[1]);
    t.needsUpdate = true;
  }

  const pair = { normalMap, roughnessMap };
  texCache.set(key, pair);
  return pair;
}

export function disposeMaterial(mat) {
  if (!mat) return;
  for (const k of Object.keys(mat)) {
    const val = mat[k];
    if (val && typeof val === 'object' && typeof val.dispose === 'function' && !val.userData?.shared) {
      val.dispose();
    }
  }
  mat.dispose();
}

export function disposeObject(obj) {
  if (!obj) return;
  obj.traverse(child => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach(disposeMaterial);
      } else {
        disposeMaterial(child.material);
      }
    }
  });
}
