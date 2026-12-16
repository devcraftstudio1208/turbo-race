(function (global) {
    'use strict';

    const MAPS = [
        {
            id: 'forest',
            name: 'PINE VALLEY',
            desc: 'Fast woodland sweeps & bridges',
            difficulty: 'EASY',
            defaultLaps: 3,
            skyColor: 0x60a5fa,
            fogColor: 0x93c5fd,
            fogDensity: 0.0016,
            groundColor: 0x1e3a1e,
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
            fogDensity: 0.0012,
            groundColor: 0x166534,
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
            fogDensity: 0.0018,
            groundColor: 0x0f766e,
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
            fogDensity: 0.0022,
            groundColor: 0x090d16,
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
            fogDensity: 0.0020,
            groundColor: 0xd97706,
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
            fogDensity: 0.0025,
            groundColor: 0xf1f5f9,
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
            fogDensity: 0.0016,
            groundColor: 0x0284c7,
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

    function getMap(id) {
        return MAPS.find(m => m.id === id) || MAPS[0];
    }

    function buildTrackData(def, numPoints = 600) {
        const v3s = def.points.map(p => new THREE.Vector3(p[0], p[1], p[2]));
        const curve = new THREE.CatmullRomCurve3(v3s, true, 'catmullrom', 0.2);

        const PT = [];
        const TAN = [];
        const NOR = [];

        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;

        for (let i = 0; i < numPoints; i++) {
            const u = i / numPoints;
            const p = curve.getPointAt(u);
            const t = curve.getTangentAt(u).normalize();

            // Right-hand horizontal track normal
            const n = new THREE.Vector3(-t.z, 0, t.x).normalize();

            PT.push(p);
            TAN.push(t);
            NOR.push(n);

            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.z < minZ) minZ = p.z;
            if (p.z > maxZ) maxZ = p.z;
        }

        const cx = (minX + maxX) / 2;
        const cz = (minZ + maxZ) / 2;
        const span = Math.max(maxX - minX, maxZ - minZ) * 1.15;
        const HW = (def.trackWidth || 26) / 2;

        return {
            N: numPoints,
            HW,
            PT,
            TAN,
            NOR,
            cx,
            cz,
            span,
            def
        };
    }

    function disposeMaterial(mat) {
        if (!mat) return;
        for (const k of Object.keys(mat)) {
            const val = mat[k];
            if (val && typeof val === 'object' && typeof val.dispose === 'function') {
                val.dispose();
            }
        }
        mat.dispose();
    }

    function disposeObject(obj) {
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

    function buildMapScene(THREE, scene, track) {
        const def = track.def;
        const mapGroup = new THREE.Group();

        // 1. Atmosphere / Lighting
        scene.background = new THREE.Color(def.skyColor);
        scene.fog = new THREE.FogExp2(def.fogColor, def.fogDensity);

        const hemiLight = new THREE.HemisphereLight(def.skyColor, 0x1e293b, 1.3);
        hemiLight.position.set(0, 300, 0);
        mapGroup.add(hemiLight);

        const sun = new THREE.DirectionalLight(0xfff7ed, 1.8);
        sun.position.set(240, 380, 180);
        mapGroup.add(sun);

        // 2. Terrain ground plane
        const groundGeo = new THREE.PlaneGeometry(2600, 2600, 32, 32);
        const groundMat = new THREE.MeshLambertMaterial({
            color: def.groundColor,
            flatShading: true
        });
        const ground = new THREE.Mesh(groundGeo, groundMat);
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -0.4;
        mapGroup.add(ground);

        // 3. Ribbon road surface mesh
        const N = track.N;
        const HW = track.HW;
        const PT = track.PT;
        const NOR = track.NOR;

        const roadPos = [];
        const roadIndices = [];
        const curbLPos = [];
        const curbRPos = [];
        const curbIndices = [];
        const curbLColors = [];
        const curbRColors = [];

        const col1 = new THREE.Color(def.curbColor1);
        const col2 = new THREE.Color(def.curbColor2);

        for (let i = 0; i <= N; i++) {
            const idx = i % N;
            const p = PT[idx];
            const n = NOR[idx];

            // Road left & right
            const lx = p.x - n.x * HW;
            const ly = p.y + 0.08;
            const lz = p.z - n.z * HW;

            const rx = p.x + n.x * HW;
            const ry = p.y + 0.08;
            const rz = p.z + n.z * HW;

            roadPos.push(lx, ly, lz, rx, ry, rz);

            // Curbs
            const cWidth = 2.0;
            const clx = p.x - n.x * (HW + cWidth);
            const crx = p.x + n.x * (HW + cWidth);

            curbLPos.push(clx, ly + 0.1, p.z - n.z * (HW + cWidth), lx, ly + 0.08, lz);
            curbRPos.push(rx, ry + 0.08, rz, crx, ry + 0.1, p.z + n.z * (HW + cWidth));

            const curbCol = Math.floor(i / 6) % 2 === 0 ? col1 : col2;
            curbLColors.push(curbCol.r, curbCol.g, curbCol.b, curbCol.r, curbCol.g, curbCol.b);
            curbRColors.push(curbCol.r, curbCol.g, curbCol.b, curbCol.r, curbCol.g, curbCol.b);

            if (i < N) {
                const b = i * 2;
                roadIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
                curbIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
            }
        }

        const roadGeo = new THREE.BufferGeometry();
        roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
        roadGeo.setIndex(roadIndices);
        roadGeo.computeVertexNormals();
        const roadMat = new THREE.MeshLambertMaterial({
            color: def.id === 'dubai' ? 0x18181b : 0x27272a,
            flatShading: false
        });
        mapGroup.add(new THREE.Mesh(roadGeo, roadMat));

        // Curbs mesh
        const curbMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
        const curbLGeo = new THREE.BufferGeometry();
        curbLGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbLPos, 3));
        curbLGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbLColors, 3));
        curbLGeo.setIndex(curbIndices);
        mapGroup.add(new THREE.Mesh(curbLGeo, curbMat));

        const curbRGeo = new THREE.BufferGeometry();
        curbRGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbRPos, 3));
        curbRGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbRColors, 3));
        curbRGeo.setIndex(curbIndices);
        mapGroup.add(new THREE.Mesh(curbRGeo, curbMat));

        // Start/Finish Line at idx 0
        const startP = PT[0];
        const startN = NOR[0];
        const gantry = new THREE.Group();
        gantry.position.set(startP.x, startP.y, startP.z);
        gantry.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(track.TAN[0].x, track.TAN[0].z));

        const sfStrip = new THREE.Mesh(
            new THREE.PlaneGeometry(HW * 2, 3.2),
            new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
        );
        sfStrip.rotation.x = -Math.PI / 2;
        sfStrip.position.y = 0.16;
        gantry.add(sfStrip);

        // Overhead start arch
        const archPoleL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 16, 1.4), new THREE.MeshLambertMaterial({ color: 0x334155 }));
        archPoleL.position.set(-HW - 2.8, 8, 0);
        const archPoleR = archPoleL.clone();
        archPoleR.position.set(HW + 2.8, 8, 0);
        const archTop = new THREE.Mesh(new THREE.BoxGeometry(HW * 2 + 7, 2.6, 2.2), new THREE.MeshLambertMaterial({ color: 0x0284c7 }));
        archTop.position.set(0, 16, 0);
        const archSign = new THREE.Mesh(new THREE.PlaneGeometry(HW * 1.4, 2.0), new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide }));
        archSign.position.set(0, 16, 1.15);
        gantry.add(archPoleL, archPoleR, archTop, archSign);
        mapGroup.add(gantry);

        // 4. Special Pit Lane for Speedway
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
            const pitMesh = new THREE.Mesh(pitGeo, new THREE.MeshLambertMaterial({ color: 0x3f3f46 }));
            mapGroup.add(pitMesh);
        }

        // 5. Procedural Thematic Props
        const propGroup = new THREE.Group();
        mapGroup.add(propGroup);

        const treeTrunkGeo = new THREE.CylinderGeometry(0.8, 1.1, 7, 6);
        const treeLeafGeo = new THREE.ConeGeometry(5.2, 14, 7);
        const trunkMat = new THREE.MeshLambertMaterial({ color: 0x451a03, flatShading: true });
        const leafMat = new THREE.MeshLambertMaterial({ color: def.id === 'manali' ? 0xe2e8f0 : 0x15803d, flatShading: true });

        const palmTrunkGeo = new THREE.CylinderGeometry(0.6, 1.0, 16, 6);
        const palmLeafGeo = new THREE.ConeGeometry(7.5, 4.5, 6);
        const palmLeafMat = new THREE.MeshLambertMaterial({ color: 0x16a34a, flatShading: true });

        const rockGeo = new THREE.DodecahedronGeometry(6.5, 1);
        const rockMat = new THREE.MeshLambertMaterial({ color: def.id === 'desert' ? 0x9a3412 : 0x475569, flatShading: true });

        const buildingMat = new THREE.MeshLambertMaterial({ color: 0x0f172a, flatShading: true });
        const neonMats = [
            new THREE.MeshBasicMaterial({ color: 0x06b6d4 }),
            new THREE.MeshBasicMaterial({ color: 0xec4899 }),
            new THREE.MeshBasicMaterial({ color: 0xfacc15 })
        ];

        for (let i = 0; i < N; i += 12) {
            const p = PT[i];
            const n = NOR[i];
            const t = track.TAN[i];
            const sideDist = HW + 18 + ((i * 19) % 36);

            for (const s of [-1, 1]) {
                const px = p.x + n.x * sideDist * s + (t.x * 6);
                const pz = p.z + n.z * sideDist * s + (t.z * 6);
                const py = p.y;

                if (def.id === 'forest' || def.id === 'manali') {
                    const tree = new THREE.Group();
                    tree.position.set(px, py, pz);
                    const trunk = new THREE.Mesh(treeTrunkGeo, trunkMat);
                    trunk.position.y = 3.5;
                    const leaves = new THREE.Mesh(treeLeafGeo, leafMat);
                    leaves.position.y = 12;
                    tree.add(trunk, leaves);
                    const scale = 0.8 + ((i % 5) * 0.15);
                    tree.scale.set(scale, scale, scale);
                    propGroup.add(tree);
                } else if (def.id === 'mumbai' || def.id === 'monaco') {
                    const palm = new THREE.Group();
                    palm.position.set(px, py, pz);
                    const trunk = new THREE.Mesh(palmTrunkGeo, trunkMat);
                    trunk.position.y = 8;
                    trunk.rotation.z = s * 0.12;
                    const leaves = new THREE.Mesh(palmLeafGeo, palmLeafMat);
                    leaves.position.y = 16;
                    palm.add(trunk, leaves);
                    propGroup.add(palm);
                } else if (def.id === 'desert') {
                    const rock = new THREE.Mesh(rockGeo, rockMat);
                    rock.position.set(px, py + 2.5, pz);
                    const sc = 0.8 + ((i % 7) * 0.28);
                    rock.scale.set(sc, sc * 1.5, sc);
                    rock.rotation.set(i * 0.2, i * 0.5, 0);
                    propGroup.add(rock);
                } else if (def.id === 'dubai') {
                    const h = 45 + ((i * 29) % 85);
                    const bldg = new THREE.Mesh(new THREE.BoxGeometry(22, h, 22), buildingMat);
                    bldg.position.set(px, py + h / 2, pz);
                    const stripe = new THREE.Mesh(new THREE.BoxGeometry(22.8, 1.6, 22.8), neonMats[i % neonMats.length]);
                    stripe.position.set(px, py + h * 0.85, pz);
                    propGroup.add(bldg, stripe);
                } else if (def.id === 'speedway') {
                    // Floodlight towers & grandstands
                    if (i % 24 === 0) {
                        const stand = new THREE.Mesh(new THREE.BoxGeometry(32, 14, 12), new THREE.MeshLambertMaterial({ color: 0x334155 }));
                        stand.position.set(px, py + 7, pz);
                        stand.lookAt(p.x, py + 7, p.z);
                        propGroup.add(stand);

                        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 36, 6), new THREE.MeshLambertMaterial({ color: 0x64748b }));
                        pole.position.set(px - 14, py + 18, pz);
                        const lamp = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 2), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
                        lamp.position.set(px - 14, py + 36, pz);
                        propGroup.add(pole, lamp);
                    }
                }
            }
        }

        scene.add(mapGroup);
        return mapGroup;
    }

    global.TURBO_MAPS = {
        MAPS,
        getMap,
        buildTrackData,
        buildMapScene,
        disposeObject
    };
})(window);