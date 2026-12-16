(function () {
    'use strict';

    const MAX_PLAYERS = 8;
    const HOLD_MS = 15000;
    const FINISH_WAIT = 30000;
    const COL = ['#ef4444', '#3b82f6', '#facc15', '#22c55e', '#a855f7', '#f97316', '#06b6d4', '#ec4899'];
    const ord = r => (r === 1 ? 'ST' : r === 2 ? 'ND' : r === 3 ? 'RD' : 'TH');
    const fmtTime = s => {
        if (!Number.isFinite(s) || s <= 0) return '--.-';
        const m = Math.floor(s / 60);
        const rem = (s % 60).toFixed(1).padStart(4, '0');
        return m > 0 ? `${m}:${rem}` : `${rem}s`;
    };

    const $ = id => document.getElementById(id);

    let toastTimer = null;
    function showToast(msg) {
        const el = $('toast');
        if (!el) return;
        el.textContent = msg;
        el.classList.remove('hidden');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
    }

    // Renderer & Scene
    const R = new THREE.WebGLRenderer({ canvas: $('gl') });
    R.autoClear = false;
    const scene = new THREE.Scene();

    // Showcase / Preview Scene (Home + Host Garage)
    const previewScene = new THREE.Scene();
    previewScene.background = new THREE.Color('#090e24');
    previewScene.add(new THREE.HemisphereLight('#ffffff', '#1e293b', 1.7));
    const pSun = new THREE.DirectionalLight('#fff4d6', 1.6);
    pSun.position.set(12, 18, 10);
    previewScene.add(pSun);
    const pDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(5.5, 5.8, 0.5, 28),
        new THREE.MeshLambertMaterial({ color: '#1e293b', flatShading: true })
    );
    pDisc.position.y = -0.25;
    previewScene.add(pDisc);
    const previewCam = new THREE.PerspectiveCamera(42, 1, 0.5, 100);
    previewCam.position.set(8.2, 3.6, 8.2);
    previewCam.lookAt(0, 0.75, 0);

    let previewCarMesh = null;
    let previewCfg = TURBO_CARS.sanitizeConfig(JSON.parse(localStorage.getItem('tr_host_car') || 'null'), 0);

    function refreshPreviewCar(cfg = previewCfg, color = COL[0]) {
        if (previewCarMesh) {
            previewScene.remove(previewCarMesh.g);
            TURBO_MAPS.disposeObject(previewCarMesh.g);
        }
        previewCarMesh = TURBO_CARS.buildCarMesh(THREE, cfg, color, false);
        previewScene.add(previewCarMesh.g);
    }
    refreshPreviewCar();

    // Map & Track state
    let currentMapId = 'forest';
    let raceLaps = 3;
    let track = null;
    let mapGroup = null;
    let podiumGroup = null;

    function loadMap(mapId) {
        const def = TURBO_MAPS.getMap(mapId);
        currentMapId = def.id;
        raceLaps = Math.max(1, Math.min(10, raceLaps || def.defaultLaps));
        if (mapGroup) {
            scene.remove(mapGroup);
            TURBO_MAPS.disposeObject(mapGroup);
        }
        track = TURBO_MAPS.buildTrackData(def, 600);
        mapGroup = TURBO_MAPS.buildMapScene(THREE, scene, track);
        cars.forEach((c, i) => c && place(c, i));
        renderMapGrid();
        syncAllPhones();
    }

    // Players & State
    const cars = Array(MAX_PLAYERS).fill(null);
    let state = 'home'; // home | lobby | garage | maps | count | race | pause | over
    let pausedFrom = 'race';
    let pauseAt = 0;
    let t0 = 0;
    let finishAt = 0;
    let countStep = 4;
    let winners = [];
    let qualityMode = localStorage.getItem('tr_qual') || 'pixel';
    let leaderIdx = null;
    let lastTel = 0;

    function better(a, b) {
        if (a.done && b.done) return a.done < b.done;
        if (a.done) return true;
        if (b.done) return false;
        if (a.dnf !== b.dnf) return !a.dnf;
        return a.prog > b.prog;
    }

    function rebuildCarMesh(c) {
        if (c.m) {
            scene.remove(c.m.g);
            TURBO_MAPS.disposeObject(c.m.g);
        }
        c.m = TURBO_CARS.buildCarMesh(THREE, c.cfg, COL[c.i], true);
        scene.add(c.m.g);
    }

    function place(c, i) {
        if (!track) return;
        const { N, PT, TAN, NOR } = track;
        const k = N - 8 - (i >> 1) * 9;
        const o = i % 2 ? 5.5 : -5.5;
        Object.assign(c, {
            x: PT[k].x + NOR[k].x * o,
            y: PT[k].y,
            z: PT[k].z + NOR[k].z * o,
            a: Math.atan2(TAN[k].x, TAN[k].z),
            pitch: 0,
            driftA: 0,
            v: 0,
            idx: k,
            prog: k - N,
            curLap: 1,
            lapStart: 0,
            bestLap: Infinity,
            done: 0,
            dnf: false,
            boost: 100,
            hornTimer: 0,
            inPit: false,
            fresh: 1,
            inp: { s: 0 }
        });
    }

    function getLeader() {
        const active = cars.find(c => c && !c.dcAt);
        return active ? active.i : null;
    }

    function syncAllPhones() {
        leaderIdx = getLeader();
        for (const c of cars) {
            if (c && c.conn && c.conn.open) {
                c.conn.send({
                    p: c.i,
                    color: COL[c.i],
                    leader: c.i === leaderIdx,
                    map: currentMapId,
                    laps: raceLaps,
                    state
                });
            }
        }
        renderPlayersList();
        updateLeaderBadge();
    }

    function add(conn, keys, cid = null) {
        const i = cars.findIndex(c => !c);
        if (i < 0) return null;
        const cfg = keys
            ? TURBO_CARS.sanitizeConfig(previewCfg, i)
            : TURBO_CARS.defaultConfig(i);
        const c = {
            i,
            conn,
            keys: !!keys,
            cid,
            dcAt: 0,
            seen: Date.now(),
            fpv: true,
            ready: !!keys,
            cfg,
            inp: { s: 0 },
            m: null,
            cam: new THREE.PerspectiveCamera(72, 1, 0.6, 1600)
        };
        rebuildCarMesh(c);
        place(c, i);
        cars[i] = c;
        syncAllPhones();
        applyQuality();
        return c;
    }

    function drop(c) {
        if (c && cars[c.i] === c) {
            if (c.m) {
                scene.remove(c.m.g);
                TURBO_MAPS.disposeObject(c.m.g);
            }
            cars[c.i] = null;
            syncAllPhones();
            applyQuality();
        }
    }

    function updateLeaderBadge() {
        const el = $('leader-note');
        if (!el) return;
        if (leaderIdx === null) {
            el.textContent = 'Scan QR or press an Arrow key to join';
        } else {
            el.textContent = `P${leaderIdx + 1} ★HOST CONTROLS MAP & START`;
        }
    }

    function renderPlayersList() {
        const now = Date.now();
        const active = cars.filter(Boolean);
        const readyCount = active.filter(c => c.ready).length;
        if ($('ready-count')) {
            $('ready-count').textContent = active.length ? `${readyCount}/${active.length} READY` : '0/8 JOINED';
        }
        const el = $('players');
        if (!el) return;
        el.innerHTML = cars.map((c, i) => {
            if (!c) {
                return `<div class="prow empty"><span class="sw" style="background:${COL[i]}"></span> P${i + 1} <span class="muted">open slot</span></div>`;
            }
            const model = TURBO_CARS.getModel(c.cfg.model).name;
            const crown = i === leaderIdx ? '<span class="crown">★</span>' : '';
            let st = c.ready ? '<span class="ok">READY</span>' : '<span class="warn">GARAGE</span>';
            if (c.keys) st = '<span class="ok">KEYS</span>';
            if (c.dcAt) st = `<span class="warn">HOLD ${Math.max(1, Math.ceil((HOLD_MS - (now - c.dcAt)) / 1000))}s</span>`;
            const kick = `<button class="kick" data-drop="${i}" title="Remove player">×</button>`;
            return `<div class="prow"><span class="sw" style="background:${c.cfg.paint};border-color:${COL[i]}"></span> P${i + 1}${crown} <span class="mdl">${model}</span> ${st} ${kick}</div>`;
        }).join('');

        el.querySelectorAll('[data-drop]').forEach(btn => {
            btn.onclick = () => {
                const target = cars[parseInt(btn.dataset.drop, 10)];
                if (target) {
                    if (target.conn) try { target.conn.close(); } catch (e) { }
                    drop(target);
                }
            };
        });
    }

    // PeerJS Host
    let code, peer;
    function host() {
        code = String(1000 + Math.random() * 9000 | 0);
        peer = new Peer('turborace-' + code, window.PEER_OPTS || {});
        peer.on('open', () => {
            const u = new URL('remote.html?room=' + code, location.href).href;
            $('code').textContent = code;
            $('link').href = u;
            const q = qrcode(0, 'M');
            q.addData(u);
            q.make();
            $('qr').innerHTML = q.createSvgTag({ scalable: true });
            renderPlayersList();
        });
        peer.on('error', e => {
            if (e.type === 'unavailable-id') {
                peer.destroy();
                host();
            } else {
                $('players').textContent = 'Connection problem: ' + e.type;
            }
        });
        peer.on('disconnected', () => {
            if (!peer.destroyed) peer.reconnect();
        });
        peer.on('connection', conn => {
            let c = null, iv = null;
            conn.on('open', () => {
                const cid = conn.metadata && conn.metadata.cid ? String(conn.metadata.cid) : null;
                const held = cid ? cars.find(o => o && !o.keys && o.cid === cid) : null;
                if (held) {
                    const prev = held.conn;
                    held.conn = conn;
                    held.dcAt = 0;
                    held.seen = Date.now();
                    c = held;
                    if (prev && prev !== conn) {
                        try { prev.close(); } catch (e) { }
                    }
                    syncAllPhones();
                    conn.send({
                        p: c.i,
                        color: COL[c.i],
                        restored: 1,
                        leader: c.i === leaderIdx,
                        map: currentMapId,
                        laps: raceLaps,
                        state,
                        cfg: c.cfg
                    });
                } else {
                    c = add(conn, false, cid);
                    if (!c) {
                        conn.send({ full: 1 });
                        return;
                    }
                    c.seen = Date.now();
                    conn.send({
                        p: c.i,
                        color: COL[c.i],
                        leader: c.i === leaderIdx,
                        map: currentMapId,
                        laps: raceLaps,
                        state,
                        cfg: c.cfg
                    });
                }
            });

            conn.on('data', d => {
                if (!c || typeof d !== 'object') return;
                c.seen = Date.now();
                const isLeader = c.i === leaderIdx;

                if (d.cfg) {
                    c.cfg = TURBO_CARS.sanitizeConfig(d.cfg, c.i);
                    if (typeof d.ready === 'boolean') c.ready = d.ready;
                    rebuildCarMesh(c);
                    renderPlayersList();
                } else if (typeof d.ready === 'boolean') {
                    c.ready = d.ready;
                    renderPlayersList();
                }

                if (d.cam) {
                    c.fpv = !c.fpv;
                } else if (d.horn) {
                    c.hornTimer = 0.45;
                    TurboAudio.playHorn();
                } else if (d.start) {
                    if (isLeader) startRace();
                } else if (d.rematch) {
                    if (isLeader && state === 'over') startRace();
                } else if (d.map) {
                    if (isLeader && (state === 'lobby' || state === 'maps' || state === 'over')) {
                        loadMap(String(d.map));
                    }
                } else if (d.laps !== undefined) {
                    if (isLeader && (state === 'lobby' || state === 'maps' || state === 'over')) {
                        raceLaps = Math.max(1, Math.min(10, parseInt(d.laps, 10) || 3));
                        renderMapGrid();
                        syncAllPhones();
                    }
                } else if ('s' in d || 'g' in d || 'b' in d || 'n' in d || 'd' in d) {
                    c.inp = {
                        s: Math.max(-1, Math.min(1, +d.s || 0)),
                        g: !!d.g,
                        b: !!d.b,
                        n: !!d.n,
                        d: !!d.d
                    };
                }
            });

            const bye = () => {
                clearInterval(iv);
                if (c && c.conn === conn) {
                    c.conn = null;
                    c.dcAt = Date.now();
                    c.inp = { s: 0 };
                    syncAllPhones();
                }
            };
            conn.on('close', bye);
            conn.on('error', bye);
            iv = setInterval(() => {
                if (c && c.conn === conn && Date.now() - c.seen > 6000) {
                    bye();
                    try { conn.close(); } catch (e) { }
                }
            }, 1000);
        });
    }

    // Podium 3D cleanup & setup
    function clearPodium() {
        if (podiumGroup) {
            scene.remove(podiumGroup);
            TURBO_MAPS.disposeObject(podiumGroup);
            podiumGroup = null;
        }
    }

    function buildPodium(ranked) {
        clearPodium();
        if (!track || !ranked.length) return;
        const { PT, TAN } = track;
        podiumGroup = new THREE.Group();
        const anchor = PT[0].clone().addScaledVector(TAN[0], 14);
        podiumGroup.position.copy(anchor);
        podiumGroup.rotation.y = Math.atan2(TAN[0].x, TAN[0].z) + Math.PI;
        scene.add(podiumGroup);

        const blocks = [
            { idx: 0, x: 0, h: 3.4, col: '#facc15' },
            { idx: 1, x: -7.5, h: 2.2, col: '#cbd5e1' },
            { idx: 2, x: 7.5, h: 1.4, col: '#d97706' }
        ];

        blocks.forEach(b => {
            const car = ranked[b.idx];
            if (!car) return;
            const ped = new THREE.Mesh(
                new THREE.CylinderGeometry(4.6, 5.2, b.h, 8),
                new THREE.MeshLambertMaterial({ color: b.col, flatShading: true })
            );
            ped.position.set(b.x, b.h / 2, 0);
            podiumGroup.add(ped);

            const clone = TURBO_CARS.buildCarMesh(THREE, car.cfg, COL[car.i], true);
            clone.g.position.set(b.x, b.h, 0);
            podiumGroup.add(clone.g);
        });
    }

    // Screen Flow & UI Management
    function setScreen(next) {
        state = next;
        if (next !== 'over') clearPodium();

        $('scr-home').classList.toggle('hidden', next !== 'home');
        $('scr-lobby').classList.toggle('hidden', next !== 'lobby');
        $('scr-garage').classList.toggle('hidden', next !== 'garage');
        $('scr-maps').classList.toggle('hidden', next !== 'maps');
        $('scr-pause').classList.toggle('hidden', next !== 'pause');
        $('scr-results').classList.toggle('hidden', next !== 'over');
        $('top-bar').classList.toggle('hidden', next === 'home');

        if (next === 'over') renderResults();
        syncAllPhones();
    }

    function startRace() {
        if (state === 'count' || state === 'race') return;
        if (!cars.some(c => c)) {
            showToast('CONNECT A PHONE OR PRESS AN ARROW KEY FIRST');
            return;
        }
        TurboAudio.ensure();
        clearPodium();
        cars.forEach((c, i) => c && place(c, i));
        winners = [];
        finishAt = 0;
        countStep = 4;
        t0 = performance.now();
        setScreen('count');
    }

    function togglePause() {
        if (state === 'race' || state === 'count') {
            pausedFrom = state;
            pauseAt = performance.now();
            setScreen('pause');
            TurboAudio.updateEngine(0, false, false);
        } else if (state === 'pause') {
            const pauseDuration = performance.now() - pauseAt;
            t0 += pauseDuration;
            if (finishAt) finishAt += pauseDuration;
            cars.forEach(c => { if (c && c.lapStart) c.lapStart += pauseDuration; });
            setScreen(pausedFrom);
        }
    }

    function renderResults() {
        const live = cars.filter(Boolean).sort((a, b) => (better(a, b) ? -1 : 1));
        buildPodium(live);
        const header = `<div class="rrow rhead"><span>POS</span><span>CAR</span><span>MODEL</span><span>BEST</span><span>TIME</span></div>`;
        $('res-list').innerHTML = header + live.map((c, idx) => {
            const mName = TURBO_CARS.getModel(c.cfg.model).name;
            const tStr = c.done ? fmtTime(c.done) : 'DNF';
            const bStr = Number.isFinite(c.bestLap) ? fmtTime(c.bestLap) : '--.-';
            return `<div class="rrow ${idx < 3 ? 'top' : ''}">
                <span>${idx + 1}${ord(idx + 1)}</span>
                <span style="color:${COL[c.i]}">P${c.i + 1}</span>
                <span>${mName}</span>
                <span>${bStr}</span>
                <span class="${c.dnf ? 'warn' : 'ok'}">${tStr}</span>
            </div>`;
        }).join('');
    }

    // Host Garage UI
    function buildHostGarageUI() {
        const paintBox = $('hg-paints');
        paintBox.innerHTML = TURBO_CARS.PAINTS.map(col =>
            `<button class="swatch ${previewCfg.paint === col ? 'on' : ''}" data-paint="${col}" style="background:${col}"></button>`
        ).join('');
        paintBox.querySelectorAll('.swatch').forEach(b => {
            b.onclick = () => { previewCfg.paint = b.dataset.paint; saveHostCar(); };
        });

        const mkCycle = (id, list, key) => {
            $(id).textContent = String(previewCfg[key]).toUpperCase();
            $(id).onclick = () => {
                const idx = (list.indexOf(previewCfg[key]) + 1) % list.length;
                previewCfg[key] = list[idx];
                saveHostCar();
            };
        };
        mkCycle('hg-stripe', TURBO_CARS.STRIPES, 'stripe');
        mkCycle('hg-wheel', TURBO_CARS.WHEELS, 'wheel');
        mkCycle('hg-spoiler', TURBO_CARS.SPOILERS, 'spoiler');
        mkCycle('hg-glow', TURBO_CARS.GLOWS, 'glow');
        $('hg-glow').style.color = previewCfg.glow === 'none' ? '#fff' : previewCfg.glow;

        const m = TURBO_CARS.getModel(previewCfg.model);
        $('hg-model').textContent = m.name;
        $('hg-desc').textContent = m.desc;
        const stats = m.stats;
        $('hg-stats').innerHTML = [
            ['SPEED', stats.speed],
            ['ACCEL', stats.accel],
            ['HANDLING', stats.handling],
            ['NITRO', stats.nitro],
            ['OFF-ROAD', stats.offroad]
        ].map(([lbl, val]) =>
            `<div class="srow"><span>${lbl}</span><div class="bar"><i style="width:${val * 10}%"></i></div></div>`
        ).join('');
    }

    function saveHostCar() {
        previewCfg = TURBO_CARS.sanitizeConfig(previewCfg, 0);
        localStorage.setItem('tr_host_car', JSON.stringify(previewCfg));
        refreshPreviewCar(previewCfg, kc ? COL[kc.i] : COL[0]);
        if (kc) {
            kc.cfg = { ...previewCfg };
            rebuildCarMesh(kc);
            renderPlayersList();
        }
        buildHostGarageUI();
    }

    // Map Select UI
    function renderMapGrid() {
        const grid = $('map-grid');
        if (!grid) return;
        grid.innerHTML = TURBO_MAPS.MAPS.map(m => {
            const active = m.id === currentMapId;
            const diffCls = m.difficulty.toLowerCase();
            return `<div class="mcard ${active ? 'active' : ''}" data-map="${m.id}">
                <canvas class="mprev" width="140" height="82" data-prev="${m.id}"></canvas>
                <div class="mname">${m.name}</div>
                <div class="mdesc">${m.desc || ''}</div>
                <span class="diff ${diffCls}">${m.difficulty}</span>
            </div>`;
        }).join('');

        grid.querySelectorAll('.mcard').forEach(card => {
            card.onclick = () => {
                const m = TURBO_MAPS.getMap(card.dataset.map);
                raceLaps = m.defaultLaps;
                loadMap(m.id);
            };
        });

        grid.querySelectorAll('canvas[data-prev]').forEach(cv => {
            const mDef = TURBO_MAPS.getMap(cv.dataset.prev);
            const td = TURBO_MAPS.buildTrackData(mDef, 140);
            const ctx = cv.getContext('2d');
            ctx.clearRect(0, 0, cv.width, cv.height);
            ctx.beginPath();
            td.PT.forEach((p, idx) => {
                const x = cv.width / 2 + (p.x - td.cx) * 116 / td.span;
                const y = cv.height / 2 + (p.z - td.cz) * 68 / td.span;
                if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
            ctx.closePath();
            ctx.strokeStyle = mDef.id === currentMapId ? '#22d3ee' : '#94a3b8';
            ctx.lineWidth = 4;
            ctx.stroke();
        });

        const curDef = TURBO_MAPS.getMap(currentMapId);
        if ($('map-summary')) {
            $('map-summary').textContent = `${curDef.name} • ${curDef.difficulty} • ${raceLaps} LAPS`;
        }
        $('laps-val').textContent = raceLaps;
    }

    // Controls & Buttons
    $('btn-enter-lobby').onclick = () => { TurboAudio.ensure(); setScreen('lobby'); };
    $('btn-solo').onclick = () => {
        TurboAudio.ensure();
        if (!kc || cars[kc.i] !== kc) kc = add(null, true);
        setScreen('maps');
    };
    $('btn-host-garage').onclick = () => {
        TurboAudio.ensure();
        if (!kc || cars[kc.i] !== kc) kc = add(null, true);
        buildHostGarageUI();
        setScreen('garage');
    };
    $('btn-to-maps').onclick = () => { TurboAudio.ensure(); setScreen('maps'); };
    $('btn-garage-back').onclick = () => setScreen('lobby');
    $('btn-maps-back').onclick = () => setScreen('lobby');
    $('btn-start-race').onclick = startRace;
    $('btn-laps-dec').onclick = () => { raceLaps = Math.max(1, raceLaps - 1); renderMapGrid(); syncAllPhones(); };
    $('btn-laps-inc').onclick = () => { raceLaps = Math.min(10, raceLaps + 1); renderMapGrid(); syncAllPhones(); };
    $('hg-prev').onclick = () => {
        const idx = (TURBO_CARS.MODELS.findIndex(m => m.id === previewCfg.model) + TURBO_CARS.MODELS.length - 1) % TURBO_CARS.MODELS.length;
        previewCfg.model = TURBO_CARS.MODELS[idx].id;
        saveHostCar();
    };
    $('hg-next').onclick = () => {
        const idx = (TURBO_CARS.MODELS.findIndex(m => m.id === previewCfg.model) + 1) % TURBO_CARS.MODELS.length;
        previewCfg.model = TURBO_CARS.MODELS[idx].id;
        saveHostCar();
    };

    $('btn-rematch').onclick = startRace;
    $('btn-res-maps').onclick = () => setScreen('maps');
    $('btn-res-lobby').onclick = () => setScreen('lobby');

    $('btn-pause').onclick = () => {
        if (state === 'race' || state === 'count') togglePause();
        else if (state === 'pause') togglePause();
        else { pausedFrom = state; setScreen('pause'); }
    };
    $('btn-resume').onclick = () => {
        if (pausedFrom === 'race' || pausedFrom === 'count') togglePause();
        else setScreen(pausedFrom);
    };
    $('btn-quit-lobby').onclick = () => {
        finishAt = 0;
        winners = [];
        TurboAudio.updateEngine(0, false, false);
        setScreen('lobby');
    };

    // Audio & Quality Settings
    const syncAudioUI = () => {
        const muted = TurboAudio.isMuted();
        $('btn-mute').textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
        $('set-mute').textContent = muted ? 'MUTED' : 'UNMUTED';
        $('set-vol').value = Math.round(TurboAudio.getVolume() * 100);
    };
    $('btn-mute').onclick = () => { TurboAudio.ensure(); TurboAudio.setMuted(!TurboAudio.isMuted()); syncAudioUI(); };
    $('set-mute').onclick = () => { TurboAudio.ensure(); TurboAudio.setMuted(!TurboAudio.isMuted()); syncAudioUI(); };
    $('set-vol').oninput = e => { TurboAudio.ensure(); TurboAudio.setVolume(e.target.value / 100); syncAudioUI(); };

    document.querySelectorAll('[data-qual]').forEach(b => {
        b.onclick = () => {
            qualityMode = b.dataset.qual;
            localStorage.setItem('tr_qual', qualityMode);
            updateQualButtons();
            applyQuality();
        };
    });
    function updateQualButtons() {
        document.querySelectorAll('[data-qual]').forEach(b => b.classList.toggle('active', b.dataset.qual === qualityMode));
    }

    // Keyboard Handling
    const K = {};
    let kc = null;
    onkeydown = e => {
        K[e.code] = 1;
        if (e.code === 'Escape') {
            if (state === 'race' || state === 'count') togglePause();
            else if (state === 'pause') $('btn-resume').click();
            return;
        }
        if (e.code.startsWith('Arrow') || e.code === 'Space') {
            e.preventDefault();
            TurboAudio.ensure();
            if (e.code !== 'Space' && (!kc || cars[kc.i] !== kc)) {
                kc = add(null, true);
                if (state === 'home') setScreen('lobby');
            }
        }
        if (e.repeat) return;
        if (e.code === 'KeyC' && kc) kc.fpv = !kc.fpv;
        if (e.code === 'KeyM') { TurboAudio.ensure(); TurboAudio.setMuted(!TurboAudio.isMuted()); syncAudioUI(); }
        if (e.code === 'KeyH' && kc && (state === 'race' || state === 'lobby')) {
            kc.hornTimer = 0.45;
            TurboAudio.playHorn();
        }
        if (e.code === 'KeyP') {
            const order = ['pixel', 'low', 'med', 'high'];
            qualityMode = order[(order.indexOf(qualityMode) + 1) % order.length];
            localStorage.setItem('tr_qual', qualityMode);
            updateQualButtons();
            applyQuality();
        }
    };
    onkeyup = e => (K[e.code] = 0);
    onblur = () => { for (const k in K) K[k] = 0; };

    // Physics & Simulation
    function trackHeightAndSlope(x, z, bi) {
        const { PT, TAN } = track;
        const dx = x - PT[bi].x;
        const dz = z - PT[bi].z;
        const proj = dx * TAN[bi].x + dz * TAN[bi].z;
        return {
            y: PT[bi].y + proj * TAN[bi].y,
            tan: TAN[bi]
        };
    }

    function update(dt) {
        const now = performance.now();
        const wall = Date.now();

        let heldChanged = false;
        for (const c of cars) {
            if (c && c.dcAt && wall - c.dcAt >= HOLD_MS) {
                drop(c);
                heldChanged = true;
            }
        }
        if (heldChanged) renderPlayersList();

        if (state === 'pause') {
            TurboAudio.updateEngine(0, false, false);
            return;
        }

        if (state === 'count') {
            const rem = Math.ceil(3 - (now - t0) / 1000);
            if (rem < countStep && rem >= 1) {
                countStep = rem;
                TurboAudio.playBeep(false);
            }
            if (now - t0 >= 3000) {
                state = 'race';
                t0 = now;
                cars.forEach(c => { if (c) c.lapStart = now; });
                TurboAudio.playBeep(true);
                syncAllPhones();
            }
        }

        const { N, HW, PT, NOR } = track;
        let maxEngineRatio = 0;
        let anyNitro = false;

        for (const c of cars) {
            if (!c) continue;
            if (c.hornTimer > 0) c.hornTimer = Math.max(0, c.hornTimer - dt);

            if (c.keys) {
                c.inp = {
                    s: (K.ArrowRight || K.KeyD ? 1 : 0) - (K.ArrowLeft || K.KeyA ? 1 : 0),
                    g: !!(K.ArrowUp || K.KeyW),
                    b: !!(K.ArrowDown || K.KeyS),
                    n: !!K.Space,
                    d: !!(K.ShiftLeft || K.ShiftRight)
                };
            }
            if (c.dcAt) c.inp = { s: 0 };

            const go = state === 'race' && !c.done && !c.dnf;
            const p = go ? c.inp : { s: 0 };

            let best = 1e9, bi = c.idx;
            for (let d = -35; d <= 35; d++) {
                const k = (c.idx + d + N) % N;
                const q = (PT[k].x - c.x) ** 2 + (PT[k].z - c.z) ** 2;
                if (q < best) { best = q; bi = k; }
            }
            let dIdx = bi - c.idx;
            if (dIdx > N / 2) dIdx -= N;
            if (dIdx < -N / 2) dIdx += N;
            c.prog += dIdx;
            c.idx = bi;

            const { y: groundY, tan } = trackHeightAndSlope(c.x, c.z, bi);
            c.y += (groundY - c.y) * Math.min(1, 22 * dt);

            const off = (c.x - PT[bi].x) * NOR[bi].x + (c.z - PT[bi].z) * NOR[bi].z;
            const inPitZone = currentMapId === 'speedway' && (bi >= 545 || bi <= 55);
            c.inPit = inPitZone && off > HW + 2 && off < HW + 18;

            const leftLim = -(HW + (currentMapId === 'monaco' ? 4 : 18));
            const rightLim = inPitZone ? (HW + 17) : (HW + (currentMapId === 'monaco' ? 4 : 18));

            if (off < leftLim || off > rightLim) {
                const clamped = off < leftLim ? leftLim : rightLim;
                c.x = PT[bi].x + NOR[bi].x * clamped;
                c.z = PT[bi].z + NOR[bi].z * clamped;
                if (Math.abs(c.v) > 26) {
                    TurboAudio.playCrash(Math.abs(c.v) / 80);
                    if (c.conn && c.conn.open) c.conn.send({ fx: 'crash' });
                }
                c.v *= 0.92;
            }

            const phys = TURBO_CARS.getPhysics(c.cfg.model);
            const dirSlope = (Math.sin(c.a) * tan.x + Math.cos(c.a) * tan.z) * tan.y;
            c.pitch += (Math.asin(Math.max(-0.55, Math.min(0.55, dirSlope))) - c.pitch) * Math.min(1, 14 * dt);

            const nitro = p.n && p.g && c.boost > 0;
            const drifting = p.d && Math.abs(c.v) > 22 && Math.abs(p.s) > 0.15;
            const boostDelta = c.inPit ? 65 : (nitro ? -phys.nitroDrain : phys.nitroGain + (drifting ? 6 : 0));
            c.boost = Math.max(0, Math.min(100, c.boost + boostDelta * dt));

            if (p.g) c.v += (nitro ? phys.nitroAccel : phys.accel) * dt;
            if (p.b) c.v -= 92 * dt;

            if (go) {
                if (!p.g && !p.b && Math.abs(c.v) < 1.5) c.v *= 0.85;
                else c.v -= dirSlope * 42 * dt;
            }

            const offroad = !c.inPit && Math.abs(off) > HW + 2;
            const dragBase = offroad ? phys.offroadDrag : (drifting ? 0.52 : 0.62);
            c.v *= Math.pow(dragBase, dt);
            const topSpd = nitro ? phys.nitroSpeed : phys.maxSpeed;
            c.v = Math.max(-24, Math.min(c.v, topSpd));

            const turnMult = drifting ? 1.38 : 1.0;
            c.a -= p.s * phys.turnRate * turnMult * dt * Math.min(1, Math.abs(c.v) / 18) * Math.sign(c.v);
            const targetDrift = drifting ? -p.s * 0.34 : 0;
            c.driftA += (targetDrift - c.driftA) * Math.min(1, 10 * dt);

            c.x += Math.sin(c.a) * c.v * dt;
            c.z += Math.cos(c.a) * c.v * dt;

            if (go) {
                maxEngineRatio = Math.max(maxEngineRatio, Math.abs(c.v) / phys.maxSpeed);
                if (nitro) anyNitro = true;
            }

            if (c.m) {
                c.m.f.visible = !!nitro;
                c.m.b.rotation.z += ((p.s || 0) * (drifting ? 0.14 : 0.08) - c.m.b.rotation.z) * Math.min(1, 8 * dt);
                c.m.b.rotation.y = c.driftA;
                if (c.m.marker) {
                    const baseY = c.m.g.userData.markerBaseY || 5.2;
                    c.m.marker.rotation.y += 2.5 * dt;
                    c.m.marker.position.y = baseY + Math.sin(now * 0.006 + c.i) * 0.25;
                }
                if (c.m.hornRing) {
                    c.m.hornRing.visible = c.hornTimer > 0;
                    const sc = 1 + (0.45 - c.hornTimer) * 5;
                    c.m.hornRing.scale.set(sc, sc, 1);
                }
            }

            if (go) {
                const lapNow = Math.floor(c.prog / N) + 1;
                if (lapNow > c.curLap) {
                    const lapTime = (now - c.lapStart) / 1000;
                    if (lapTime > 2 && lapTime < c.bestLap) c.bestLap = lapTime;
                    c.lapStart = now;
                    c.curLap = lapNow;
                }
                if (c.prog >= raceLaps * N) {
                    const finalLap = (now - c.lapStart) / 1000;
                    if (finalLap > 2 && finalLap < c.bestLap) c.bestLap = finalLap;
                    c.done = (now - t0) / 1000;
                    winners.push(c);
                    if (!finishAt) finishAt = now;
                    TurboAudio.playFinish();
                    if (c.conn && c.conn.open) c.conn.send({ fx: 'finish' });
                }
            }
        }

        TurboAudio.updateEngine(maxEngineRatio, anyNitro, state === 'race');

        for (let i = 0; i < MAX_PLAYERS; i++) {
            for (let j = i + 1; j < MAX_PLAYERS; j++) {
                const a = cars[i], b = cars[j];
                if (!a || !b) continue;
                const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
                if (d > 0 && d < 5.4) {
                    const k = (5.4 - d) / 2 / d;
                    a.x -= dx * k; a.z -= dz * k;
                    b.x += dx * k; b.z += dz * k;
                    const relV = Math.abs(a.v - b.v);
                    if (relV > 12 && state === 'race') {
                        TurboAudio.playCrash(Math.min(1.5, relV / 50));
                        if (a.conn && a.conn.open) a.conn.send({ fx: 'crash' });
                        if (b.conn && b.conn.open) b.conn.send({ fx: 'crash' });
                    }
                }
            }
        }

        if (state === 'race' && finishAt && now - finishAt >= FINISH_WAIT) {
            for (const c of cars) {
                if (c && !c.done) {
                    c.dnf = true;
                    c.inp = { s: 0 };
                }
            }
            setScreen('over');
        }

        if (state === 'race' && cars.some(c => c) && cars.every(c => !c || c.done || c.dnf)) {
            setScreen('over');
        }

        if ((state === 'race' || state === 'count') && !cars.some(c => c)) {
            finishAt = 0;
            setScreen('lobby');
        }

        if ((state === 'race' || state === 'count' || state === 'over') && now - lastTel > 100) {
            lastTel = now;
            const liveCount = cars.filter(Boolean).length;
            for (const c of cars) {
                if (c && c.conn && c.conn.open) {
                    const rank = 1 + cars.filter(o => o && o !== c && better(o, c)).length;
                    c.conn.send({
                        tel: {
                            spd: Math.round(Math.abs(c.v) * 3),
                            rank,
                            total: liveCount,
                            lap: Math.min(raceLaps, Math.max(1, c.curLap)),
                            laps: raceLaps,
                            nitro: Math.round(c.boost),
                            state
                        }
                    });
                }
            }
        }
    }

    // Rendering & Split Screen
    const hud = $('hud'), g = hud.getContext('2d');
    let W = innerWidth, H = innerHeight, lastPr = 0;
    const lobbyCam = new THREE.PerspectiveCamera(55, 1, 1, 2500);

    function getQuality() {
        const n = state === 'race' || state === 'count' ? Math.max(1, cars.filter(Boolean).length) : 1;
        if (qualityMode === 'pixel') return n <= 2 ? 1 / 3 : n <= 4 ? 1 / 3.5 : n <= 6 ? 0.25 : 1 / 4.5;
        if (qualityMode === 'low') return n <= 2 ? 0.65 : n <= 4 ? 0.55 : 0.45;
        const base = Math.min(2, devicePixelRatio || 1);
        if (qualityMode === 'med') return n === 1 ? Math.min(base, 1.0) : n <= 4 ? 0.8 : 0.6;
        return n === 1 ? base : n === 2 ? Math.min(base, 1.5) : n <= 4 ? Math.min(base, 1.0) : 0.7;
    }

    function applyQuality() {
        const pr = getQuality();
        if (pr !== lastPr) {
            lastPr = pr;
            R.setPixelRatio(pr);
            R.setSize(W, H, false);
        }
    }

    function size() {
        W = innerWidth;
        H = innerHeight;
        lastPr = 0;
        applyQuality();
        const r = devicePixelRatio || 1;
        hud.width = W * r;
        hud.height = H * r;
        g.setTransform(r, 0, 0, r, 0, 0);
    }
    onresize = size;
    size();

    function txt(s, x, y, z, col = '#fff', al = 'center') {
        g.font = `${z}px "Press Start 2P",monospace`;
        g.textAlign = al;
        g.fillStyle = '#000';
        g.fillText(s, x + z * 0.12, y + z * 0.12);
        g.fillStyle = col;
        g.fillText(s, x, y);
    }

    function hudBox(x, y, w, h, border = '#22d3ee55') {
        g.fillStyle = '#060b1ab8';
        g.fillRect(x, y, w, h);
        g.strokeStyle = border;
        g.lineWidth = 2;
        g.strokeRect(x, y, w, h);
    }

    function views(n) {
        if (n <= 1) return [[0, 0, W, H]];
        if (n === 2) return [[0, 0, W / 2, H], [W / 2, 0, W / 2, H]];
        const cols = n <= 4 ? 2 : n <= 6 ? 3 : 4;
        const rows = 2, w = W / cols, h = H / rows, out = [];
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push([c * w, r * h, w, h]);
        return out;
    }

    function minimap(x, y, s, me) {
        if (!track) return;
        g.fillStyle = '#060b1ac8';
        g.fillRect(x, y, s, s);
        g.strokeStyle = '#22d3ee';
        g.lineWidth = 2;
        g.strokeRect(x, y, s, s);

        const m = p => [
            x + s / 2 + ((p.x - track.cx) * s) / track.span,
            y + s / 2 + ((p.z - track.cz) * s) / track.span
        ];
        g.beginPath();
        track.PT.forEach((p, idx) => (idx === 0 ? g.moveTo(...m(p)) : g.lineTo(...m(p))));
        g.closePath();
        g.strokeStyle = '#cbd5e1';
        g.lineWidth = Math.max(2, s / 28);
        g.lineJoin = 'round';
        g.stroke();

        const f = m(track.PT[0]);
        g.fillStyle = '#fff';
        g.fillRect(f[0] - 2, f[1] - s / 16, 4, s / 8);

        for (const c of cars) {
            if (!c) continue;
            const q = m(c), z = s / (c === me ? 13 : 19);
            g.fillStyle = COL[c.i];
            g.fillRect(q[0] - z / 2, q[1] - z / 2, z, z);
            if (c === me) {
                g.strokeStyle = '#fff';
                g.lineWidth = 1.5;
                g.strokeRect(q[0] - z / 2, q[1] - z / 2, z, z);
            }
        }
    }

    function playerHud(c, [x, y, w, h]) {
        const u = Math.max(4, Math.min(w / 50, h / 32));
        g.save();
        g.beginPath();
        g.rect(x, y, w, h);
        g.clip();

        g.strokeStyle = '#000';
        g.lineWidth = 3;
        g.strokeRect(x, y, w, h);

        // Top-left dark pill for clean contrast over snow/sand/sky
        const hasBest = state === 'race' && !c.done && !c.dnf && Number.isFinite(c.bestLap);
        const boxH = state === 'race' && !c.done && !c.dnf ? (hasBest ? u * 8.9 : u * 7.5) : u * 5.8;
        hudBox(x + u * 0.6, y + u * 0.6, u * 15.5, boxH, COL[c.i] + '88');

        const rank = 1 + cars.filter(o => o && o !== c && better(o, c)).length;
        txt(`P${c.i + 1} ${rank}${ord(rank)}`, x + u * 1.1, y + u * 2.4, u * 1.15, COL[c.i], 'left');

        const stTxt = c.done
            ? 'FIN ' + fmtTime(c.done)
            : c.dnf
                ? 'DNF'
                : `LAP ${Math.min(raceLaps, Math.max(1, c.curLap))}/${raceLaps}`;
        txt(stTxt, x + u * 1.1, y + u * 4.2, u * 0.95, c.dnf ? '#ef4444' : '#fff', 'left');

        if (state === 'race' && !c.done && !c.dnf) {
            const curT = (performance.now() - c.lapStart) / 1000;
            txt('TIME ' + fmtTime(curT), x + u * 1.1, y + u * 5.8, u * 0.72, '#e2e8f0', 'left');
            if (hasBest) {
                txt('BEST ' + fmtTime(c.bestLap), x + u * 1.1, y + u * 7.2, u * 0.72, '#4ade80', 'left');
            }
            txt(c.fpv ? 'FPV' : 'CHASE', x + u * 1.1, y + (hasBest ? u * 8.6 : u * 7.1), u * 0.62, '#7dd3fc', 'left');
        } else {
            txt(c.fpv ? 'FPV' : 'CHASE', x + u * 1.1, y + u * 5.6, u * 0.62, '#7dd3fc', 'left');
        }

        if (c.dcAt) txt('RECONNECTING...', x + w / 2, y + h * 0.48, Math.max(7, u * 1.1), '#facc15');
        if (c.hornTimer > 0) txt('BEEP!', x + w / 2, y + h * 0.34, Math.max(8, u * 1.1), '#facc15');
        if (c.inPit) txt('PIT BOOST!', x + w / 2, y + h * 0.24, Math.max(8, u * 1.05), '#22d3ee');

        const ms = Math.min(w, h) * 0.25;
        minimap(x + w - ms - u * 0.7, y + u * 0.7, ms, c);

        // Bottom-right speedometer pill
        hudBox(x + w - u * 12.2, y + h - u * 4.2, u * 11.6, u * 3.5, '#facc1566');
        txt(Math.round(Math.abs(c.v) * 3), x + w - u * 5.2, y + h - u * 1.7, u * 2.0, '#facc15', 'right');
        txt('KMH', x + w - u * 1.1, y + h - u * 1.7, u * 0.85, '#fff', 'right');

        // Bottom-left nitro pill
        hudBox(x + u * 0.6, y + h - u * 4.2, u * 13.4, u * 3.5, '#fb923c66');
        txt(c.inPit ? 'PIT REFILL' : 'NITRO', x + u * 1.1, y + h - u * 2.8, u * 0.72, c.inPit ? '#22d3ee' : '#fb923c', 'left');
        for (let b = 0; b < 10; b++) {
            g.fillStyle = c.boost > b * 10 ? (c.inPit ? '#22d3ee' : '#fb923c') : '#0008';
            g.fillRect(x + u * 1.1 + b * u * 1.2, y + h - u * 2.1, u * 0.95, u * 1.05);
        }

        if (c.fpv) {
            g.fillStyle = '#0b1020e6';
            g.beginPath();
            g.moveTo(x, y + h);
            g.lineTo(x + w * 0.33, y + h);
            g.quadraticCurveTo(x + w / 2, y + h * 0.79, x + w * 0.67, y + h);
            g.fill();
            const wr = Math.min(w * 0.16, h * 0.17);
            g.save();
            g.translate(x + w / 2, y + h * 1.02);
            g.rotate((c.inp.s || 0) * 0.55);
            g.beginPath();
            g.arc(0, 0, wr, 0, 7);
            g.lineWidth = Math.max(3, wr * 0.16);
            g.strokeStyle = '#111';
            g.stroke();
            g.fillStyle = COL[c.i];
            g.fillRect(-wr * 0.05, -wr * 1.08, wr * 0.1, wr * 0.18);
            g.restore();
        }
        g.restore();
    }

    function drawCountdownLights(now) {
        const elapsed = (now - t0) / 1000;
        const lit = Math.min(3, Math.floor(elapsed) + 1);
        const bw = Math.min(320, W * 0.42), bh = bw * 0.34;
        const bx = W / 2 - bw / 2, by = H * 0.28;
        g.fillStyle = '#0f172ae6';
        g.fillRect(bx, by, bw, bh);
        g.strokeStyle = '#38bdf8';
        g.lineWidth = 4;
        g.strokeRect(bx, by, bw, bh);

        for (let i = 0; i < 3; i++) {
            const cx = bx + bw * (0.22 + i * 0.28);
            const cy = by + bh * 0.5;
            const r = bh * 0.28;
            g.beginPath();
            g.arc(cx, cy, r, 0, Math.PI * 2);
            g.fillStyle = i < lit ? '#ef4444' : '#334155';
            g.fill();
            g.lineWidth = 3;
            g.strokeStyle = '#000';
            g.stroke();
        }
        txt(String(Math.max(1, Math.ceil(3 - elapsed))), W / 2, by + bh + H * 0.12, H * 0.11, '#facc15');
    }

    function draw(dt) {
        applyQuality();
        R.setScissorTest(false);
        R.clear();
        g.clearRect(0, 0, W, H);
        const now = performance.now();

        if (state === 'home' || state === 'garage') {
            if (previewCarMesh) previewCarMesh.g.rotation.y += dt * 0.8;
            previewCam.aspect = W / H;
            if (state === 'garage' && W > 780) {
                previewCam.setViewOffset(W, H, W * 0.2, 0, W, H);
            } else {
                previewCam.clearViewOffset();
            }
            previewCam.updateProjectionMatrix();
            R.setViewport(0, 0, W, H);
            R.render(previewScene, previewCam);
            return;
        }

        const live = cars.filter(Boolean);
        if (state === 'lobby' || state === 'maps' || state === 'over' || !live.length) {
            const t = now / 12000;
            lobbyCam.aspect = W / H;
            if (state === 'over' && podiumGroup && W > 780) {
                lobbyCam.setViewOffset(W, H, W * 0.2, 0, W, H);
            } else {
                lobbyCam.clearViewOffset();
            }
            lobbyCam.updateProjectionMatrix();

            if (state === 'over' && podiumGroup) {
                const pPos = podiumGroup.position;
                const rad = 24;
                lobbyCam.position.set(pPos.x + Math.sin(t * 2.2) * rad, pPos.y + 9, pPos.z + Math.cos(t * 2.2) * rad);
                lobbyCam.lookAt(pPos.x, pPos.y + 3, pPos.z);
            } else {
                lobbyCam.position.set(Math.sin(t) * 390, 210, Math.cos(t) * 390);
                lobbyCam.lookAt(0, 10, 0);
            }
            R.setViewport(0, 0, W, H);
            R.render(scene, lobbyCam);
            return;
        }

        const V = views(live.length);
        R.setScissorTest(true);
        live.forEach((c, n) => {
            const [x, y, w, h] = V[n];
            const s = Math.sin(c.a), k = Math.cos(c.a);
            for (const o of live) {
                o.m.g.position.set(o.x, o.y, o.z);
                o.m.g.rotation.set(-o.pitch, o.a, 0, 'YXZ');
                o.m.g.visible = !(o === c && c.fpv);
            }
            const cam = c.cam;
            cam.aspect = w / h;
            cam.fov = 72 + Math.max(0, c.v - 60) * 0.25;
            cam.updateProjectionMatrix();

            if (c.fpv) {
                const eyeY = c.cfg.model === 'suv' ? 3.9 : 3.2;
                cam.position.set(c.x + s * 0.6, c.y + eyeY, c.z + k * 0.6);
                cam.lookAt(c.x + s * 30, c.y + eyeY - 0.5 + Math.sin(c.pitch) * 30, c.z + k * 30);
            } else {
                const target = new THREE.Vector3(c.x - s * 19, c.y + 8.5 - Math.sin(c.pitch) * 5, c.z - k * 19);
                if (c.fresh) cam.position.copy(target);
                else cam.position.lerp(target, 1 - Math.exp(-6 * dt));
                cam.lookAt(c.x, c.y + 2.6, c.z);
            }
            c.fresh = 0;

            const vx = Math.round(x), vy = Math.round(H - y - h), vw = Math.round(x + w) - vx, vh = Math.round(H - y) - vy;
            R.setViewport(vx, vy, vw, vh);
            R.setScissor(vx, vy, vw, vh);
            R.render(scene, cam);
            playerHud(c, V[n]);
        });

        if (V.length > live.length) {
            const [x, y, w, h] = V[live.length], ms = Math.min(w, h) * 0.8;
            minimap(x + (w - ms) / 2, y + (h - ms) / 2, ms, null);
        }

        if (state === 'count') drawCountdownLights(now);
        if (state === 'race' && now - t0 < 950) txt('GO!', W / 2, H * 0.44, H * 0.17, '#22c55e');
        if (state === 'race' && finishAt) {
            const rem = Math.max(0, Math.ceil((FINISH_WAIT - (now - finishAt)) / 1000));
            txt('RACE ENDS IN ' + rem + 's', W / 2, Math.max(54, H * 0.08), Math.min(18, W / 45), '#facc15');
        }
    }

    // Boot
    loadMap('forest');
    host();
    syncAudioUI();
    updateQualButtons();
    setInterval(() => { if (cars.some(c => c && c.dcAt)) renderPlayersList(); }, 1000);

    let prev = performance.now();
    (function loop(n) {
        const dt = Math.min(0.04, (n - prev) / 1000);
        prev = n;
        update(dt);
        draw(dt);
        requestAnimationFrame(loop);
    })(prev);
})();