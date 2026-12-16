(function (global) {
    'use strict';

    const MODELS = [
        {
            id: 'hatchback',
            name: 'HATCHBACK',
            desc: 'Nimble hot-hatch compact',
            stats: { speed: 6, accel: 7, handling: 8, nitro: 7, offroad: 7 }
        },
        {
            id: 'sports',
            name: 'SPORTS GT',
            desc: 'Mid-engine aero coupe',
            stats: { speed: 8, accel: 7, handling: 9, nitro: 7, offroad: 4 }
        },
        {
            id: 'muscle',
            name: 'MUSCLE V8',
            desc: 'Brutal launch & nitro',
            stats: { speed: 8, accel: 9, handling: 5, nitro: 9, offroad: 4 }
        },
        {
            id: 'suv',
            name: 'OFF-ROAD 4X4',
            desc: 'Unstoppable trail rig',
            stats: { speed: 6, accel: 6, handling: 6, nitro: 6, offroad: 10 }
        },
        {
            id: 'rally',
            name: 'RALLY WRC',
            desc: 'Dirt & hairpin specialist',
            stats: { speed: 7, accel: 8, handling: 7, nitro: 6, offroad: 9 }
        },
        {
            id: 'f1',
            name: 'OPEN WHEEL',
            desc: 'Pure tarmac velocity',
            stats: { speed: 10, accel: 9, handling: 10, nitro: 7, offroad: 1 }
        }
    ];

    const PAINTS = [
        '#ef4444', '#3b82f6', '#facc15', '#22c55e',
        '#a855f7', '#f97316', '#06b6d4', '#ec4899',
        '#f8fafc', '#334155', '#84cc16', '#eab308'
    ];

    const STRIPES = ['none', 'single', 'dual', 'side', 'check'];
    const WHEELS = ['classic', 'sport', 'offroad', 'gold', 'neon'];
    const SPOILERS = ['none', 'lip', 'gt', 'twin'];
    const GLOWS = ['none', '#22d3ee', '#ec4899', '#22c55e', '#facc15', '#f97316', '#a855f7', '#ffffff'];

    function getModel(id) {
        return MODELS.find(m => m.id === id) || MODELS[0];
    }

    function defaultConfig(playerIdx = 0) {
        const idx = Math.max(0, playerIdx | 0);
        const model = MODELS[idx % MODELS.length].id;
        const paint = PAINTS[idx % PAINTS.length];
        return {
            model,
            paint,
            stripe: 'single',
            wheel: model === 'suv' || model === 'rally' ? 'offroad' : 'sport',
            spoiler: model === 'f1' ? 'gt' : model === 'sports' ? 'lip' : 'none',
            glow: 'none'
        };
    }

    function sanitizeConfig(raw, playerIdx = 0) {
        const def = defaultConfig(playerIdx);
        if (!raw || typeof raw !== 'object') return def;
        return {
            model: MODELS.some(m => m.id === raw.model) ? raw.model : def.model,
            paint: PAINTS.includes(raw.paint) ? raw.paint : def.paint,
            stripe: STRIPES.includes(raw.stripe) ? raw.stripe : def.stripe,
            wheel: WHEELS.includes(raw.wheel) ? raw.wheel : def.wheel,
            spoiler: SPOILERS.includes(raw.spoiler) ? raw.spoiler : def.spoiler,
            glow: GLOWS.includes(raw.glow) ? raw.glow : def.glow
        };
    }

    function getPhysics(modelId) {
        const s = getModel(modelId).stats;
        const maxSpeed = 68 + s.speed * 3.0;
        return {
            maxSpeed,
            nitroSpeed: maxSpeed + 14 + s.nitro * 2.2,
            accel: 38 + s.accel * 3.5,
            nitroAccel: 64 + s.accel * 3.5 + s.nitro * 3.0,
            turnRate: 1.45 + s.handling * 0.11,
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
            bevelThickness: bevel ? 0.15 : 0,
            bevelSize: bevel ? 0.11 : 0,
            bevelSegments: bevel ? 2 : 1,
            curveSegments: 4
        });
        geo.translate(0, 0, -width / 2);
        geo.rotateY(-Math.PI / 2);
        return geo;
    }

    function buildCarMesh(THREE, rawCfg, playerColor, showMarker) {
        const cfg = sanitizeConfig(rawCfg, 0);
        const root = new THREE.Group();
        const body = new THREE.Group();
        root.add(body);

        const matCache = {};
        const getMat = (color, opts = {}) => {
            const key = color + (opts.basic ? '_b' : '_l') + (opts.transparent ? '_t' : '');
            if (!matCache[key]) {
                matCache[key] = opts.basic
                    ? new THREE.MeshBasicMaterial({
                        color,
                        transparent: !!opts.transparent,
                        opacity: opts.opacity ?? 1,
                        side: opts.side || THREE.FrontSide
                    })
                    : new THREE.MeshLambertMaterial({ color, flatShading: true });
            }
            return matCache[key];
        };

        const addPart = (geo, color, x, y, z, parent = body, opts = {}) => {
            const m = new THREE.Mesh(geo, getMat(color, opts));
            m.position.set(x, y, z);
            parent.add(m);
            return m;
        };

        const box = (w, h, d, c, x, y, z, parent = body, opts = {}) =>
            addPart(new THREE.BoxGeometry(w, h, d), c, x, y, z, parent, opts);

        const cyl = (rt, rb, h, seg, c, x, y, z, parent = body, opts = {}) =>
            addPart(new THREE.CylinderGeometry(rt, rb, h, seg), c, x, y, z, parent, opts);

        const p = cfg.paint;
        const glass = '#1e293b';
        const dark = '#111827';
        const chrome = '#cbd5e1';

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
            deckY = 1.75; rearZ = -2.85;
            markerBaseY = 4.8;
            wheelRadius = 0.80; wheelWidth = 0.74;
            wheelPositions = [[-1.75, 1.9], [1.75, 1.9], [-1.75, -1.9], [1.75, -1.9]];

            const shellGeo = makeProfileGeo(THREE, [
                [-3.0, 0.55], [3.05, 0.55], [3.15, 1.05], [2.75, 1.48],
                [1.35, 1.65], [0.45, 2.78], [-2.15, 2.78], [-2.95, 1.75]
            ], bodyWidth);
            addPart(shellGeo, p, 0, 0, 0);

            const glassGeo = makeProfileGeo(THREE, [
                [1.22, 1.68], [0.48, 2.62], [-2.02, 2.62], [-2.72, 1.75]
            ], bodyWidth * 0.84, false);
            addPart(glassGeo, glass, 0, 0, 0);

            // Front grille & lower splitter
            box(2.1, 0.42, 0.2, dark, 0, 0.92, 3.22);
            box(3.45, 0.16, 0.65, dark, 0, 0.5, 2.98);
        } else if (cfg.model === 'sports') {
            bodyLen = 7.7; bodyWidth = 3.6;
            hoodY = 1.32; hoodZ = 2.3; hoodLen = 2.2;
            roofY = 2.28; roofZ = -0.3; roofLen = 1.8;
            deckY = 1.52; rearZ = -3.45;
            markerBaseY = 4.3;
            wheelRadius = 0.84; wheelWidth = 0.86;
            wheelPositions = [[-1.92, 2.35], [1.92, 2.35], [-1.96, -2.3], [1.96, -2.3]];

            const shellGeo = makeProfileGeo(THREE, [
                [-3.7, 0.48], [3.65, 0.48], [3.82, 0.88], [3.2, 1.2],
                [1.3, 1.42], [0.25, 2.22], [-1.4, 2.22], [-2.85, 1.52], [-3.75, 1.45]
            ], bodyWidth);
            addPart(shellGeo, p, 0, 0, 0);

            const glassGeo = makeProfileGeo(THREE, [
                [1.18, 1.46], [0.28, 2.1], [-1.32, 2.1], [-2.45, 1.55]
            ], bodyWidth * 0.8, false);
            addPart(glassGeo, glass, 0, 0, 0);

            // Side air vents, front carbon lip, rear diffuser
            for (const s of [-1, 1]) {
                box(0.18, 0.48, 1.2, dark, s * (bodyWidth / 2 + 0.06), 1.0, -0.9);
            }
            box(3.75, 0.14, 0.75, dark, 0, 0.44, 3.6);
            box(2.8, 0.35, 0.3, dark, 0, 0.6, -3.72);
        } else if (cfg.model === 'muscle') {
            bodyLen = 7.9; bodyWidth = 3.6;
            hoodY = 1.72; hoodZ = 2.15; hoodLen = 2.5;
            roofY = 2.66; roofZ = -0.55; roofLen = 2.1;
            deckY = 1.66; rearZ = -3.55;
            markerBaseY = 4.7;
            wheelRadius = 0.88; wheelWidth = 0.9;
            wheelPositions = [[-1.92, 2.4], [1.92, 2.4], [-1.98, -2.35], [1.98, -2.35]];

            const shellGeo = makeProfileGeo(THREE, [
                [-3.8, 0.58], [3.85, 0.58], [3.95, 1.22], [3.65, 1.52],
                [1.05, 1.68], [0.25, 2.58], [-1.65, 2.58], [-2.8, 1.68], [-3.82, 1.58]
            ], bodyWidth);
            addPart(shellGeo, p, 0, 0, 0);

            const glassGeo = makeProfileGeo(THREE, [
                [0.95, 1.7], [0.28, 2.45], [-1.52, 2.45], [-2.45, 1.72]
            ], bodyWidth * 0.82, false);
            addPart(glassGeo, glass, 0, 0, 0);

            // Hood supercharger blower scoop & front grille
            box(1.1, 0.42, 1.45, chrome, 0, 1.85, 1.85);
            box(0.95, 0.26, 0.2, '#ef4444', 0, 1.9, 2.6);
            box(3.1, 0.45, 0.2, dark, 0, 1.1, 3.92);
        } else if (cfg.model === 'suv') {
            bodyLen = 7.4; bodyWidth = 3.65;
            hoodY = 2.15; hoodZ = 2.15; hoodLen = 1.8;
            roofY = 3.55; roofZ = -0.9; roofLen = 3.8;
            deckY = 2.15; rearZ = -3.4;
            markerBaseY = 5.6;
            wheelRadius = 1.08; wheelWidth = 1.02;
            wheelPositions = [[-2.02, 2.25], [2.02, 2.25], [-2.02, -2.25], [2.02, -2.25]];

            const shellGeo = makeProfileGeo(THREE, [
                [-3.55, 0.88], [3.55, 0.88], [3.65, 1.6], [3.45, 2.02],
                [1.35, 2.12], [0.9, 3.45], [-3.2, 3.45], [-3.55, 2.15]
            ], bodyWidth);
            addPart(shellGeo, p, 0, 0, 0);

            const glassGeo = makeProfileGeo(THREE, [
                [1.26, 2.16], [0.92, 3.3], [-3.05, 3.3], [-3.35, 2.18]
            ], bodyWidth * 0.86, false);
            addPart(glassGeo, glass, 0, 0, 0);

            // Tubular front bullbar
            const barL = cyl(0.11, 0.11, 1.1, 8, dark, -0.9, 1.35, 3.78);
            const barR = cyl(0.11, 0.11, 1.1, 8, dark, 0.9, 1.35, 3.78);
            const barTop = cyl(0.11, 0.11, 2.2, 8, dark, 0, 1.82, 3.78);
            barTop.rotation.z = Math.PI / 2;
            void barL; void barR;

            // Roof expedition rack + rear spare tire
            box(2.9, 0.16, 3.2, dark, 0, 3.68, -1.1);
            cyl(0.95, 0.95, 0.58, 14, '#09090b', 0, 1.95, -3.86).rotation.x = Math.PI / 2;
            cyl(0.55, 0.55, 0.62, 10, chrome, 0, 1.95, -3.86).rotation.x = Math.PI / 2;
        } else if (cfg.model === 'rally') {
            bodyLen = 7.0; bodyWidth = 3.55;
            hoodY = 1.68; hoodZ = 2.0; hoodLen = 1.8;
            roofY = 2.86; roofZ = -0.5; roofLen = 2.2;
            deckY = 1.72; rearZ = -3.2;
            markerBaseY = 4.9;
            wheelRadius = 0.92; wheelWidth = 0.92;
            wheelPositions = [[-1.95, 2.15], [1.95, 2.15], [-1.95, -2.15], [1.95, -2.15]];

            const shellGeo = makeProfileGeo(THREE, [
                [-3.35, 0.64], [3.4, 0.64], [3.5, 1.2], [3.1, 1.56],
                [1.15, 1.66], [0.35, 2.78], [-1.75, 2.78], [-2.75, 1.76], [-3.4, 1.66]
            ], bodyWidth);
            addPart(shellGeo, p, 0, 0, 0);

            const glassGeo = makeProfileGeo(THREE, [
                [1.06, 1.68], [0.38, 2.64], [-1.62, 2.64], [-2.45, 1.78]
            ], bodyWidth * 0.84, false);
            addPart(glassGeo, glass, 0, 0, 0);

            // Roof air scoop + 4-pod rally light bar + red mudflaps
            box(0.85, 0.24, 0.75, dark, 0, 2.96, -0.15);
            for (const sx of [-0.85, -0.28, 0.28, 0.85]) {
                cyl(0.22, 0.24, 0.28, 10, dark, sx, 1.62, 3.25).rotation.x = Math.PI / 2;
                cyl(0.18, 0.18, 0.08, 10, '#fef08a', sx, 1.62, 3.4, body, { basic: true }).rotation.x = Math.PI / 2;
            }
            for (const s of [-1, 1]) {
                box(0.7, 0.55, 0.1, '#dc2626', s * 1.65, 0.6, -3.15);
            }
        } else if (cfg.model === 'f1') {
            bodyLen = 8.1; bodyWidth = 1.6;
            hoodY = 1.05; hoodZ = 1.9; hoodLen = 2.6;
            roofY = 1.72; roofZ = -0.8; roofLen = 1.1;
            deckY = 1.22; rearZ = -3.65;
            markerBaseY = 4.2;
            wheelRadius = 0.90; wheelWidth = 1.04;
            wheelPositions = [[-2.05, 2.55], [2.05, 2.55], [-2.12, -2.45], [2.12, -2.45]];

            // Sculpted monocoque fuselage + nosecone
            const f1Body = makeProfileGeo(THREE, [
                [-3.7, 0.45], [3.85, 0.45], [3.9, 0.68], [1.4, 1.08],
                [0.15, 1.12], [-0.45, 1.66], [-1.35, 1.66], [-2.6, 1.2], [-3.75, 1.0]
            ], 1.32);
            addPart(f1Body, p, 0, 0, 0);

            // Sculpted aero sidepods
            for (const s of [-1, 1]) {
                const pod = makeProfileGeo(THREE, [
                    [-2.2, 0.48], [0.85, 0.48], [0.95, 1.0], [-0.5, 1.02], [-2.2, 0.72]
                ], 0.92);
                addPart(pod, p, s * 0.96, 0, 0);
                box(0.75, 0.36, 0.14, dark, s * 0.96, 0.76, 1.02);
            }

            // Multi-element front wing & endplates
            box(4.25, 0.14, 1.05, dark, 0, 0.42, 3.65);
            box(4.0, 0.12, 0.45, p, 0, 0.56, 3.4);
            for (const s of [-1, 1]) {
                box(0.14, 0.42, 1.15, p, s * 2.1, 0.56, 3.62);
            }

            // Cockpit halo hoop & driver helmet
            const halo = new THREE.Mesh(
                new THREE.TorusGeometry(0.55, 0.08, 8, 14, Math.PI),
                getMat(dark)
            );
            halo.rotation.x = Math.PI / 2;
            halo.position.set(0, 1.32, 0.05);
            body.add(halo);
            addPart(new THREE.SphereGeometry(0.38, 12, 10), '#f8fafc', 0, 1.25, -0.25);
            box(0.45, 0.18, 0.42, '#0ea5e9', 0, 1.3, 0.02, body, { basic: true });
        }

        // Headlights, Taillights, Side Mirrors & Exhausts
        if (cfg.model !== 'f1') {
            for (const s of [-1, 1]) {
                // Headlights & Taillights
                box(0.72, 0.28, 0.18, '#fef08a', s * (bodyWidth * 0.34), deckY - 0.38, bodyLen / 2 + 0.06, body, { basic: true });
                box(0.74, 0.28, 0.18, '#ff2222', s * (bodyWidth * 0.34), deckY - 0.38, -bodyLen / 2 - 0.06, body, { basic: true });
                // Side mirrors
                box(0.36, 0.22, 0.28, p, s * (bodyWidth / 2 + 0.2), deckY + 0.12, 0.85);
                // Chrome exhaust pipes
                cyl(0.14, 0.14, 0.45, 10, chrome, s * (bodyWidth * 0.28), 0.55, -bodyLen / 2 - 0.12).rotation.x = Math.PI / 2;
            }
        } else {
            box(0.4, 0.26, 0.18, '#ff2222', 0, 0.85, -3.88, body, { basic: true });
            cyl(0.16, 0.16, 0.5, 10, chrome, 0, 0.72, -3.78).rotation.x = Math.PI / 2;
        }

        // Racing Stripes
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
            box(wSpan, 0.2, 0.12, p, 0, spY + 0.68, rearZ - 0.45);
        } else if (cfg.spoiler === 'twin') {
            const wSpan = cfg.model === 'f1' ? 3.6 : bodyWidth * 1.08;
            for (const s of [-1, 1]) box(0.2, 1.02, 0.46, dark, s * (wSpan * 0.32), spY + 0.36, rearZ);
            box(wSpan, 0.15, 0.65, p, 0, spY + 0.62, rearZ + 0.12);
            box(wSpan, 0.15, 0.65, dark, 0, spY + 0.92, rearZ - 0.18);
        }

        // Detailed 5-Spoke Wheels with Brake Caliper & Lug Hub
        const rimColor =
            cfg.wheel === 'gold' ? '#facc15' :
                cfg.wheel === 'neon' ? (cfg.glow !== 'none' ? cfg.glow : '#22d3ee') :
                    cfg.wheel === 'sport' ? '#e2e8f0' :
                        cfg.wheel === 'offroad' ? '#64748b' : '#475569';

        const tireColor = cfg.wheel === 'offroad' ? '#1c1917' : '#09090b';
        const wRad = cfg.wheel === 'offroad' ? wheelRadius * 1.08 : wheelRadius;

        for (const [wx, wz] of wheelPositions) {
            const wg = new THREE.Group();
            wg.position.set(wx, wRad, wz);
            body.add(wg);

            const tire = new THREE.Mesh(new THREE.CylinderGeometry(wRad, wRad, wheelWidth, 16), getMat(tireColor));
            tire.rotation.z = Math.PI / 2;
            wg.add(tire);

            const rim = new THREE.Mesh(
                new THREE.CylinderGeometry(wRad * 0.6, wRad * 0.6, wheelWidth + 0.04, 12),
                getMat(dark)
            );
            rim.rotation.z = Math.PI / 2;
            wg.add(rim);

            // Outer lip ring
            const lip = new THREE.Mesh(
                new THREE.TorusGeometry(wRad * 0.56, 0.06, 6, 14),
                getMat(rimColor, { basic: cfg.wheel === 'neon' })
            );
            lip.rotation.y = Math.PI / 2;
            lip.position.x = Math.sign(wx) * (wheelWidth * 0.48);
            wg.add(lip);

            // 5 spokes
            for (let k = 0; k < 5; k++) {
                const sp = new THREE.Mesh(
                    new THREE.BoxGeometry(0.08, wRad * 0.96, 0.14),
                    getMat(rimColor, { basic: cfg.wheel === 'neon' })
                );
                sp.position.x = Math.sign(wx) * (wheelWidth * 0.49);
                sp.rotation.x = (k / 5) * Math.PI;
                wg.add(sp);
            }

            // Red brake caliper inside wheel
            box(0.18, wRad * 0.4, wRad * 0.35, '#ef4444', Math.sign(wx) * (wheelWidth * 0.25), wRad * 0.22, -wRad * 0.2, wg);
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
            underglow.position.set(0, 0.2, 0);
            body.add(underglow);
        }

        // Nitro flame
        const flame = new THREE.Mesh(
            new THREE.ConeGeometry(0.8, 4.6, 8),
            new THREE.MeshBasicMaterial({ color: '#fb923c' })
        );
        flame.rotation.x = -Math.PI / 2;
        flame.position.set(0, 0.85, -bodyLen / 2 - 2.3);
        flame.visible = false;
        body.add(flame);

        // Player color marker above car
        let marker = null;
        if (showMarker && playerColor) {
            marker = new THREE.Group();
            marker.position.set(0, markerBaseY, 0);
            const diamond = new THREE.Mesh(
                new THREE.OctahedronGeometry(0.7, 0),
                new THREE.MeshBasicMaterial({ color: playerColor })
            );
            const ring = new THREE.Mesh(
                new THREE.RingGeometry(0.85, 1.1, 14),
                new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide })
            );
            ring.rotation.x = Math.PI / 2;
            marker.add(diamond);
            marker.add(ring);
            root.add(marker);
        }

        // Horn visual ring
        const hornRing = new THREE.Mesh(
            new THREE.RingGeometry(1.4, 2.0, 18),
            new THREE.MeshBasicMaterial({ color: '#facc15', side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
        );
        hornRing.rotation.x = Math.PI / 2;
        hornRing.position.set(0, markerBaseY - 0.9, 0);
        hornRing.visible = false;
        root.add(hornRing);

        root.userData.markerBaseY = markerBaseY;

        return { g: root, b: body, f: flame, marker, hornRing, underglow };
    }

    global.TURBO_CARS = {
        MODELS,
        PAINTS,
        STRIPES,
        WHEELS,
        SPOILERS,
        GLOWS,
        getModel,
        defaultConfig,
        sanitizeConfig,
        getPhysics,
        buildCarMesh
    };
})(window);