import { ConnectionManager } from '../core/connection/connection-manager.js';
import { PlayerManager, MAX_PLAYERS, RECONNECT_GRACE_MS } from '../core/player/player-manager.js';
import { GameMasterManager } from '../core/permissions/game-master-manager.js';
import { GameManager } from '../core/game-engine/game-manager.js';
import { GAME_REGISTRY, getGameManifest } from '../games/registry/games.js';
import { MAPS as RACE_MAPS, buildTrackData as buildRaceTrack, preloadCoreEnvModels } from '../games/turbo-race/maps.js';
import * as RACE_CARS from '../games/turbo-race/cars.js';
import { audioManager } from '../core/audio/audio-manager.js';
import { detectDevice, QUALITY_PRESETS } from '../core/utils/device-detection.js';
import { storage } from '../core/storage/local-storage.js';
import { getAvatar, ord } from '../core/utils/helpers.js';
import { iconSvg, hydrateGamingIcons } from '../core/ui/gaming-icons.js';

const $ = id => document.getElementById(id);
hydrateGamingIcons();
const THREE = window.THREE;

const device = detectDevice();
let qualityKey = storage.get('trp_qual', device.recommendedQuality);
if (!QUALITY_PRESETS[qualityKey]) qualityKey = device.recommendedQuality;

let consolePrefs = Object.assign({
  haptics: true,
  overscan: 0,
  roomPrivacy: 'PRIVATE',
  defaultSens: 1.0
}, storage.get('trp_console_prefs', {}));
document.documentElement.style.setProperty('--safe-pad', `${consolePrefs.overscan}px`);

const glCanvas = $('gl');
const hudCanvas = $('hud');
const hudCtx = hudCanvas.getContext('2d');

const renderer = new THREE.WebGLRenderer({
  canvas: glCanvas,
  antialias: QUALITY_PRESETS[qualityKey].antialias,
  powerPreference: 'high-performance'
});
renderer.autoClear = false;
renderer.shadowMap.enabled = QUALITY_PRESETS[qualityKey].shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const ambientScene = new THREE.Scene();
ambientScene.background = new THREE.Color(0x040714);
ambientScene.fog = new THREE.FogExp2(0x040714, 0.015);
ambientScene.add(new THREE.HemisphereLight(0x38bdf8, 0x0f172a, 1.1));
const ambDir = new THREE.DirectionalLight(0xfacc15, 1.2);
ambDir.position.set(18, 28, 16);
ambientScene.add(ambDir);

const ambGroup = new THREE.Group();
ambientScene.add(ambGroup);
for (let i = 0; i < 18; i++) {
  const geo = i % 3 === 0
    ? new THREE.OctahedronGeometry(1.4, 0)
    : i % 3 === 1
      ? new THREE.TorusGeometry(1.2, 0.35, 10, 20)
      : new THREE.BoxGeometry(1.8, 1.8, 1.8);
  const mat = new THREE.MeshStandardMaterial({
    color: [0x22d3ee, 0xfacc15, 0xf97316, 0xa855f7, 0x22c55e][i % 5],
    roughness: 0.25,
    metalness: 0.35
  });
  const m = new THREE.Mesh(geo, mat);
  const a = (i / 18) * Math.PI * 2;
  const r = 14 + (i % 3) * 6;
  m.position.set(Math.cos(a) * r, ((i % 5) - 2) * 3.5, Math.sin(a) * r);
  ambGroup.add(m);
}
const ambientCam = new THREE.PerspectiveCamera(50, 1, 0.5, 200);

let _lastViewW = 0;
let _lastViewH = 0;
let _lastViewDpr = 0;

function applyQuality() {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  const preset = QUALITY_PRESETS[qualityKey] || QUALITY_PRESETS.medium;
  const pr = Math.min(window.devicePixelRatio || 1, preset.pixelRatioCap);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  renderer.setViewport(0, 0, w, h);
  renderer.shadowMap.enabled = preset.shadows;
  document.querySelectorAll('[data-qual]').forEach(b => b.classList.toggle('active', b.dataset.qual === qualityKey));
  if ($('qual-rec')) $('qual-rec').textContent = QUALITY_PRESETS[device.recommendedQuality].label;
  // Sync active game render targets (e.g. ColorGradePass) to the new drawing buffer
  // so changing quality only changes sharpness/effects and NEVER shrinks the screen.
  gameManager.resize(w, h);
  gameManager.setQuality(qualityKey);
}

function onResize() {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  const r = window.devicePixelRatio || 1;
  _lastViewW = w;
  _lastViewH = h;
  _lastViewDpr = r;
  hudCanvas.width = Math.max(1, Math.round(w * r));
  hudCanvas.height = Math.max(1, Math.round(h * r));
  hudCtx.setTransform(hudCanvas.width / w, 0, 0, hudCanvas.height / h, 0, 0);
  ambientCam.aspect = w / h;
  ambientCam.updateProjectionMatrix();
  applyQuality();
  if (showroomState && typeof showroomState.resize === 'function') showroomState.resize();
}
window.addEventListener('resize', onResize);
if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

const connMgr = new ConnectionManager();
const playerMgr = new PlayerManager();
const gmMgr = new GameMasterManager(playerMgr);

let currentScreen = 'splash'; // splash | console | launch | confirm | setup | gameplay | pause | results
let currentNav = 'home';      // home | games | multiplayer | controllers | settings
let mpSubTab = 'online';      // online | local
let gamesFilter = 'all';      // all | 3d | 2d
let featuredGameId = 'turbo-race';
let selectedGameId = 'turbo-race';
let pendingSettings = {};
let pausedFrom = 'console';
let lastResults = [];
let showroomState = null;

function disposeShowroom() {
  if (showroomState) {
    showroomState.disposed = true;
    cancelAnimationFrame(showroomState.raf);
    try { showroomState.envRT?.dispose?.(); } catch {}
    try { showroomState.renderer.dispose(); } catch {}
    showroomState = null;
  }
}

const gameManager = new GameManager(() => ({
  THREE,
  renderer,
  hudCanvas,
  hudCtx,
  audio: audioManager,
  quality: qualityKey,
  width: window.innerWidth,
  height: window.innerHeight,
  onFinish: (results) => {
    lastResults = results || [];
    setScreen('results');
    renderResults();
    broadcastPlatformState();
  },
  sendToPlayer: (playerId, payload, volatile = false) => connMgr.sendTo(playerId, payload, volatile),
  broadcast: (payload) => connMgr.broadcast(payload)
}));

function setScreen(next) {
  if (currentScreen === 'setup' && next !== 'setup') disposeShowroom();
  currentScreen = next;

  // Typography scope hook for gameplay / game-specific screens.
  if (next === 'console' || next === 'splash') document.body.dataset.game = '';
  else if (selectedGameId) document.body.dataset.game = selectedGameId;

  $('scr-splash').classList.toggle('hidden', next !== 'splash');
  $('console-shell').classList.toggle('hidden', next !== 'console' && next !== 'launch');
  $('scr-launch').classList.toggle('hidden', next !== 'launch');
  $('scr-confirm').classList.toggle('hidden', next !== 'confirm');
  $('scr-setup').classList.toggle('hidden', next !== 'setup');
  $('scr-pause').classList.toggle('hidden', next !== 'pause');
  $('scr-results').classList.toggle('hidden', next !== 'results');
  $('top-bar').classList.toggle('hidden', next !== 'gameplay');

  if (next !== 'gameplay') {
    hudCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }
  broadcastPlatformState();
}

function setNav(tab) {
  currentNav = tab;
  document.querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('active', b.dataset.nav === tab));
  ['home', 'games', 'multiplayer', 'controllers', 'settings'].forEach(v => {
    $('view-' + v).classList.toggle('hidden', v !== tab);
  });
  if (tab === 'home') renderHomeDashboard();
  if (tab === 'games') renderGamesLibrary();
  if (tab === 'multiplayer') renderMultiplayerHub();
  if (tab === 'controllers') renderControllersView();
  audioManager.playClick();
}

function setMpSubTab(sub) {
  mpSubTab = sub;
  $('mp-tab-online').classList.toggle('active', sub === 'online');
  $('mp-tab-local').classList.toggle('active', sub === 'local');
  $('mp-panel-online').classList.toggle('hidden', sub !== 'online');
  $('mp-panel-local').classList.toggle('hidden', sub !== 'local');
  renderMultiplayerHub();
}

function getDetectedGamepads() {
  if (!navigator.getGamepads) return [];
  return Array.from(navigator.getGamepads()).filter(Boolean);
}

let isOfflineSolo = typeof navigator !== 'undefined' && navigator.onLine === false;
let _retrySafetyTimer = null;

function showStatusOverlay({ mode = 'loading', title = 'LOADING...', subtitle = 'Please wait a moment.' } = {}) {
  const ov = $('status-overlay');
  if (!ov) return;
  const offline = mode === 'offline';
  $('status-ov-spinner')?.classList.toggle('hidden', offline);
  $('status-ov-icon')?.classList.toggle('hidden', !offline);
  $('status-ov-actions')?.classList.toggle('hidden', !offline);
  if ($('status-ov-title')) $('status-ov-title').textContent = title;
  if ($('status-ov-sub')) $('status-ov-sub').textContent = subtitle;
  ov.classList.remove('hidden');
}

function hideStatusOverlay() {
  clearTimeout(_retrySafetyTimer);
  $('status-overlay')?.classList.add('hidden');
}

function syncOfflineChip() {
  const chip = $('hdr-room-chip');
  if (!chip) return;
  const offlineNow = isOfflineSolo || (typeof navigator !== 'undefined' && navigator.onLine === false);
  chip.classList.toggle('offline', offlineNow);
  if (offlineNow) {
    $('hdr-room-text').textContent = 'OFFLINE • SOLO';
  } else {
    $('hdr-room-text').textContent = `ROOM ${connMgr.roomCode || '----'} • ${playerMgr.getAll().length}/${MAX_PLAYERS}`;
  }
}

function updateHeaderStatus() {
  const all = playerMgr.getAll();
  syncOfflineChip();
  const gmId = gmMgr.getGameMasterId();
  const gm = gmId ? playerMgr.getById(gmId) : all[0];
  if (gm) {
    const av = getAvatar(gm.avatar);
    $('hdr-avatar').innerHTML = `<span class="av-monogram" style="background:${av.bg};border-color:${gm.color}">${(gm.name || 'H').slice(0, 1).toUpperCase()}</span>`;
    $('hdr-player-label').textContent = gm.name;
  } else {
    $('hdr-avatar').innerHTML = iconSvg('profile', 'g-ico', 16);
    $('hdr-player-label').textContent = 'Host';
  }
}

function broadcastPlatformState() {
  const gmId = gmMgr.getGameMasterId();
  const list = playerMgr.serializeList(gmId);
  const mappedScreen = currentScreen === 'console' || currentScreen === 'launch' ? 'lobby' : currentScreen;

  for (const p of playerMgr.getAll()) {
    if (!p.isKeyboard && p.connected) {
      connMgr.sendTo(p.id, {
        type: 'platform_state',
        screen: mappedScreen,
        player: {
          id: p.id,
          slot: p.slot,
          name: p.name,
          avatar: p.avatar,
          color: p.color,
          ready: p.ready,
          inviteStatus: p.inviteStatus,
          team: p.team,
          isGameMaster: p.id === gmId
        },
        gameId: selectedGameId,
        settings: pendingSettings,
        players: list
      });
    }
  }
  updateHeaderStatus();
  if (currentNav === 'multiplayer') renderMultiplayerHub();
  if (currentNav === 'controllers') renderControllersView();
  renderConfirmList();
  renderSetupPlayers();
}

function renderHomeDashboard() {
  const fg = getGameManifest(featuredGameId) || GAME_REGISTRY[0];
  const banner = $('hero-banner');
  if (banner) {
    banner.style.setProperty('--hero-glow', fg.accent + '44');
    banner.innerHTML = `
      <div class="hero-info">
        <span class="hero-tag">FEATURED • ${fg.badge} • ${fg.minPlayers}-${fg.maxPlayers} PLAYERS</span>
        <h1 class="hero-title" style="color:${fg.accent}">${fg.name}</h1>
        <p class="hero-desc">${fg.description}</p>
        <div style="display:flex;gap:12px;flex-wrap:wrap">
          <button type="button" class="btn btn-primary" id="hero-play-btn">PLAY NOW</button>
          <button type="button" class="btn btn-sec" id="hero-online-btn">HOST ONLINE</button>
        </div>
      </div>
      <div class="hero-art">
        <img src="${fg.logo}" alt="${fg.name}">
        <div class="hero-dots">
          ${GAME_REGISTRY.map(g => `<button class="hero-dot ${g.id === fg.id ? 'active' : ''}" data-dot="${g.id}" aria-label="Feature ${g.name}"></button>`).join('')}
        </div>
      </div>
    `;
    $('hero-play-btn').onclick = () => openGameLaunchModal(fg.id);
    $('hero-online-btn').onclick = () => selectGameAndInvite(fg.id);
    banner.querySelectorAll('[data-dot]').forEach(d => {
      d.onclick = () => {
        featuredGameId = d.dataset.dot;
        audioManager.playClick();
        renderHomeDashboard();
      };
    });
  }

  renderGameCardsInto($('home-games-grid'), GAME_REGISTRY);
}

function renderGamesLibrary() {
  const list = GAME_REGISTRY.filter(g => {
    if (gamesFilter === '2d') return g.id === 'taaj-ne-rakh-ghare';
    if (gamesFilter === '3d') return g.id !== 'taaj-ne-rakh-ghare';
    return true;
  });
  renderGameCardsInto($('games-grid'), list);
}

function renderGameCardsInto(container, list) {
  if (!container) return;
  container.innerHTML = list.map(g => `
    <div class="game-card" data-gid="${g.id}" tabindex="0" style="--card-glow:${g.accent}35;--card-accent:${g.accent}">
      <div style="display:flex;justify-content:space-between;align-items:center;position:relative;z-index:1">
        <span class="game-badge" style="color:${g.accent}">${g.badge}</span>
        <span class="hud-num" style="font-size:12px;color:#cbd5e1;font-weight:700">${g.minPlayers}-${g.maxPlayers}P</span>
      </div>
      <div class="game-card-art">
        <img src="${g.logo}" alt="${g.name}" class="game-card-logo">
      </div>
      <div class="game-card-body">
        <div style="font-weight:800;font-size:17px;margin-bottom:4px;font-family:var(--font-display)">${g.name}</div>
        <div style="font-size:12px;color:#94a3b8;margin-bottom:10px;line-height:1.4">${g.tagline}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <span style="font-size:11px;color:#94a3b8;font-weight:700;letter-spacing:0.03em">PHONE • KEYBOARD</span>
          <button type="button" class="btn btn-primary btn-play-sm">PLAY</button>
        </div>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.game-card').forEach(card => {
    card.onclick = () => openGameLaunchModal(card.dataset.gid);
    card.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openGameLaunchModal(card.dataset.gid);
      }
    };
  });
}

function openGameLaunchModal(gameId) {
  const m = getGameManifest(gameId);
  if (!m) return;
  selectedGameId = m.id;
  featuredGameId = m.id;
  pendingSettings = { ...m.defaultSettings };
  audioManager.playMenuOpen();

  $('launch-logo').src = m.logo;
  $('scr-launch').dataset.game = m.id;
  $('launch-badge').textContent = `${m.badge} • ${m.minPlayers}-${m.maxPlayers} PLAYERS`;
  $('launch-badge').style.color = m.accent;
  $('launch-title').textContent = m.name;
  $('launch-meta').textContent = `${m.tagline} • Controller: ${m.controllerType.toUpperCase()}`;
  $('launch-desc').textContent = m.description;
  setScreen('launch');
}

function renderMultiplayerHub() {
  const count = playerMgr.count();
  if ($('mp-ready-summary')) $('mp-ready-summary').textContent = `${count} / ${MAX_PLAYERS} Connected`;
  const pads = getDetectedGamepads();
  if ($('local-gamepad-status')) {
    $('local-gamepad-status').textContent = pads.length
      ? `${pads.length} Gamepad(s): ${pads.map(p => p.id.slice(0, 26)).join(', ')}`
      : 'No gamepads detected. Press any button on a connected gamepad.';
  }
  renderPlayersGrid($('players-grid'));
  renderPlayersGrid($('local-players-grid'));
}

function renderPlayersGrid(grid) {
  if (!grid) return;
  const gmId = gmMgr.getGameMasterId();
  const gm = gmId ? playerMgr.getById(gmId) : null;
  if ($('lobby-gm-note')) {
    $('lobby-gm-note').textContent = gm
      ? `${gm.name} is Game Master (controls game selection & start)`
      : (mpSubTab === 'local'
        ? 'Add a Keyboard, Gamepad, or Smartphone controller below to play locally'
        : 'Scan the QR code on your smartphone to join as Game Master');
  }

  const now = Date.now();
  grid.innerHTML = playerMgr.slots.map((p, idx) => {
    if (!p) {
      return `
        <div class="player-card empty">
          <div class="avatar-badge" style="background:#1e293b;border-color:#475569">${idx + 1}</div>
          <div class="player-meta">
            <div class="player-name">Slot ${idx + 1}</div>
            <div class="player-sub">Open slot</div>
          </div>
        </div>
      `;
    }
    const av = getAvatar(p.avatar);
    const isGm = p.id === gmId;
    const status = !p.connected
      ? `Hold (${Math.max(1, Math.ceil((RECONNECT_GRACE_MS - (now - p.disconnectedAt)) / 1000))}s)`
      : p.isKeyboard ? 'Keyboard' : 'Phone Ready';

    return `
      <div class="player-card" style="border-color:${p.color}">
        <div class="avatar-badge" style="background:${av.bg};border-color:${p.color}">${(p.name || 'P').slice(0, 1).toUpperCase()}</div>
        <div class="player-meta">
          <div class="player-name" style="color:${p.color}">
            ${p.name}${isGm ? '<span class="gm-tag">GM</span>' : ''}
          </div>
          <div class="player-sub">${status}</div>
        </div>
        ${!isGm && !p.isKeyboard ? `<button type="button" class="icon-btn gm" data-gm="${p.id}" title="Make Game Master" aria-label="Make ${p.name} Game Master">${iconSvg('crown', 'g-ico', 14)}</button>` : ''}
        <button type="button" class="icon-btn" data-kick="${p.id}" title="Remove Player" aria-label="Remove ${p.name}">${iconSvg('close', 'g-ico', 14)}</button>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('[data-kick]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.kick;
      connMgr.sendTo(id, { type: 'kicked' });
      playerMgr.remove(id);
      audioManager.playLeave();
      broadcastPlatformState();
    };
  });
  grid.querySelectorAll('[data-gm]').forEach(btn => {
    btn.onclick = () => {
      const gmNow = gmMgr.getGameMasterId();
      if (gmNow) gmMgr.transfer(gmNow, btn.dataset.gm);
      broadcastPlatformState();
    };
  });
}

function renderControllersView() {
  const list = $('controllers-device-list');
  if (!list) return;
  const active = playerMgr.getAll();
  const pads = getDetectedGamepads();
  const cards = [];

  for (const p of active) {
    const av = getAvatar(p.avatar);
    cards.push(`
      <div class="player-card" style="border-color:${p.color}">
        <div class="avatar-badge" style="background:${av.bg};border-color:${p.color}">${iconSvg(p.isKeyboard ? 'keyboard' : 'smartphone', 'g-ico', 20)}</div>
        <div class="player-meta">
          <div class="player-name" style="color:${p.color}">${p.name} (Slot ${p.slot + 1})</div>
          <div class="player-sub">${p.isKeyboard ? 'Local Keyboard' : (p.connected ? 'WebRTC Phone Controller' : 'Disconnected')}</div>
        </div>
      </div>
    `);
  }
  for (const gp of pads) {
    cards.push(`
      <div class="player-card" style="border-color:#22d3ee">
        <div class="avatar-badge" style="background:#0f172a;border-color:#22d3ee">${iconSvg('controller', 'g-ico', 20)}</div>
        <div class="player-meta">
          <div class="player-name">Gamepad #${gp.index + 1}</div>
          <div class="player-sub">${gp.id.slice(0, 30)}</div>
        </div>
      </div>
    `);
  }
  if (!cards.length) {
    cards.push(`
      <div class="player-card empty">
        <div class="avatar-badge" style="background:#1e293b">${iconSvg('smartphone', 'g-ico', 20)}</div>
        <div class="player-meta">
          <div class="player-name">No Controllers Yet</div>
          <div class="player-sub">Scan the QR code or add Keyboard in Multiplayer</div>
        </div>
      </div>
    `);
  }
  list.innerHTML = cards.join('');
}

function joinKeyboardPlayer() {
  audioManager.ensure();
  const existing = playerMgr.getAll().find(p => p.isKeyboard);
  if (existing) return existing;
  const res = playerMgr.addOrRestore({ id: 'kb_local', isKeyboard: true, profile: { name: 'Keyboard P1' } });
  if (res.full) { showToast('Lobby is full (8/8)'); return null; }
  audioManager.playJoin();
  broadcastPlatformState();
  return res.player;
}

function selectGameAndInvite(gameId, { fromPlayerId = null } = {}) {
  const manifest = getGameManifest(gameId);
  if (!manifest) return;
  if (playerMgr.count() < 1) {
    showToast('Add a Keyboard player or connect a Phone first!');
    audioManager.playError();
    return;
  }

  if (isOfflineSolo || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    showStatusOverlay({
      mode: 'offline',
      title: 'NO INTERNET CONNECTION',
      subtitle: 'Online multiplayer requires internet. You can retry connecting or play all 4 games solo offline right now.'
    });
    return;
  }
  selectedGameId = gameId;
  pendingSettings = { ...manifest.defaultSettings };
  playerMgr.resetInvites();
  playerMgr.resetReady();

  const allPlayers = playerMgr.getAll();
  const otherPhones = allPlayers.filter(p => !p.isKeyboard && p.id !== fromPlayerId);
  for (const p of allPlayers) {
    p.inviteStatus = (p.isKeyboard || p.id === fromPlayerId) ? 'accepted' : 'pending';
  }

  // Solo host flow: if there are no other phones to invite, skip confirm screen
  // and open setup directly so the single player can start right from their controller.
  if (fromPlayerId && otherPhones.length === 0) {
    audioManager.playClick();
    openSetupScreen();
    return;
  }

  audioManager.playInvite();
  $('confirm-title').textContent = `Invite: ${manifest.name}`;
  setScreen('confirm');

  connMgr.broadcast({
    type: 'game_invite',
    gameId: manifest.id,
    name: manifest.name,
    tagline: manifest.tagline
  });
  broadcastPlatformState();
}

function renderConfirmList() {
  const list = $('confirm-list');
  if (!list) return;
  list.innerHTML = playerMgr.getAll().map(p => {
    const st = p.inviteStatus === 'accepted'
      ? '<span style="color:#4ade80;font-weight:700">ACCEPTED</span>'
      : p.inviteStatus === 'declined'
        ? '<span style="color:#ef4444;font-weight:700">DECLINED</span>'
        : '<span style="color:#facc15;font-weight:700">PENDING...</span>';
    return `
      <div class="player-card" style="justify-content:space-between;border-color:${p.color}">
        <span style="font-weight:700;color:${p.color}">${p.name}</span>
        ${st}
      </div>
    `;
  }).join('');
}

function openSetupScreen() {
  const manifest = getGameManifest(selectedGameId);
  if (!manifest) return;
  $('scr-setup').dataset.game = manifest.id;
  $('setup-title').textContent = `${manifest.name} — Setup`;
  renderSetupControls();
  renderSetupPlayers();
  setScreen('setup');
  // Prefetch core Dodav Gadi assets quietly while the player picks car/map so Play feels instant!
  if (selectedGameId === 'turbo-race') {
    const hostCar = RACE_CARS.sanitizeConfig(storage.get('tr_host_car', null), 0);
    RACE_CARS.preloadCarModel(hostCar.model);
    preloadCoreEnvModels();
  }
}

function renderTurboRaceSetup(box) {
  disposeShowroom();
  let hostCarCfg = RACE_CARS.sanitizeConfig(storage.get('tr_host_car', null), 0);
  const kbPlayer = playerMgr.getAll().find(p => p.isKeyboard);
  if (kbPlayer) kbPlayer.gameData = { ...kbPlayer.gameData, carCfg: hostCarCfg };

  box.innerHTML = `
    <div class="tr-setup-wrap">
      <div class="tr-showroom">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <button type="button" class="g-icon-btn" id="tr-car-prev" aria-label="Previous Car">${iconSvg('chevronLeft', 'g-ico', 18)}</button>
          <div style="text-align:center">
            <div id="tr-car-name" style="font-weight:800;color:#facc15;font-size:15px"></div>
            <div id="tr-car-desc" style="font-size:12px;color:#94a3b8"></div>
          </div>
          <button type="button" class="g-icon-btn" id="tr-car-next" aria-label="Next Car">${iconSvg('chevronRight', 'g-ico', 18)}</button>
        </div>
        <div class="tr-car-canvas-wrap" id="tr-car-wrap">
          <canvas id="tr-car-gl"></canvas>
          <div id="tr-car-loading" class="tr-car-loading">LOADING REAL CAR MODEL…</div>
          <div id="tr-car-badge" class="tr-car-badge">3D PREVIEW</div>
          <div class="tr-car-drag-hint">DRAG TO ROTATE</div>
        </div>
        <div id="tr-car-stats" style="display:flex;flex-direction:column;gap:5px"></div>
        <div id="tr-car-paints" class="tr-swatches"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">
          <button class="btn btn-sec" id="tr-opt-finish" style="padding:7px;font-size:11px"></button>
          <button class="btn btn-sec" id="tr-opt-stripe" style="padding:7px;font-size:11px"></button>
          <button class="btn btn-sec" id="tr-opt-wheel" style="padding:7px;font-size:11px"></button>
          <button class="btn btn-sec" id="tr-opt-spoiler" style="padding:7px;font-size:11px"></button>
          <button class="btn btn-sec" id="tr-opt-glow" style="padding:7px;font-size:11px;grid-column:span 2"></button>
        </div>
      </div>

      <div class="tr-map-panel">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
          <div>
            <div style="font-weight:800;font-size:15px;color:#22d3ee">SELECT CIRCUIT</div>
            <div id="tr-map-summary" style="font-size:12px;color:#94a3b8"></div>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            <span style="font-size:12px;font-weight:700;color:#94a3b8">LAPS:</span>
            <button type="button" class="g-icon-btn" id="tr-laps-dec" aria-label="Decrease Laps">${iconSvg('minus', 'g-ico', 15)}</button>
            <span id="tr-laps-val" class="hud-num" style="font-weight:700;color:#facc15;min-width:22px;text-align:center">${pendingSettings.laps || 3}</span>
            <button type="button" class="g-icon-btn" id="tr-laps-inc" aria-label="Increase Laps">${iconSvg('plus', 'g-ico', 15)}</button>
          </div>
        </div>
        <div id="tr-map-grid" class="tr-map-grid"></div>
      </div>
    </div>
  `;

  const canvas = $('tr-car-gl');
  const preset = QUALITY_PRESETS[qualityKey] || QUALITY_PRESETS.medium;
  const sr = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: preset.antialias, powerPreference: 'high-performance' });
  sr.setPixelRatio(Math.min(window.devicePixelRatio || 1, Math.min(1.5, preset.pixelRatioCap)));
  sr.shadowMap.enabled = preset.shadows;
  sr.shadowMap.type = THREE.PCFSoftShadowMap;
  sr.toneMapping = THREE.ACESFilmicToneMapping;
  sr.toneMappingExposure = 1.14;
  if (THREE.sRGBEncoding !== undefined) sr.outputEncoding = THREE.sRGBEncoding;

  const sScene = new THREE.Scene();
  // Baked photo-studio environment = realistic reflections on paint, chrome
  // and glass without any external HDRI/network request.
  let envRT = null;
  try { envRT = RACE_CARS.createStudioEnvironment(THREE, sr); } catch {}
  if (envRT) sScene.environment = envRT.texture;

  sScene.add(new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 0.85));
  const sun = new THREE.DirectionalLight(0xfff7ed, 2.3);
  sun.position.set(11, 16, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0008;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 40;
  sun.shadow.camera.left = -7;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 7;
  sun.shadow.camera.bottom = -7;
  sScene.add(sun);
  const rim = new THREE.DirectionalLight(0x38bdf8, 1.15);
  rim.position.set(-11, 6, -9);
  sScene.add(rim);
  const warmKick = new THREE.DirectionalLight(0xfb923c, 0.75);
  warmKick.position.set(9, 3, -10);
  sScene.add(warmKick);

  // Glossy circular showroom turntable with neon rings
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(5.8, 6.15, 0.42, 48),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.24, metalness: 0.72, envMapIntensity: 0.85 })
  );
  disc.position.y = -0.23;
  disc.receiveShadow = true;
  sScene.add(disc);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85 });
  const turntableRing = new THREE.Mesh(new THREE.TorusGeometry(5.95, 0.055, 8, 96), ringMat);
  turntableRing.rotation.x = Math.PI / 2;
  turntableRing.position.y = 0.0;
  sScene.add(turntableRing);
  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.7, 0.02, 6, 80),
    new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.45 })
  );
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = 0.012;
  sScene.add(innerRing);
  // Warm pedestal glow under the car
  const pedestalGlow = new THREE.Mesh(
    new THREE.CircleGeometry(5.2, 48),
    new THREE.MeshBasicMaterial({ color: 0x1d4ed8, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  pedestalGlow.rotation.x = -Math.PI / 2;
  pedestalGlow.position.y = 0.006;
  sScene.add(pedestalGlow);

  const sCam = new THREE.PerspectiveCamera(38, 1.7, 0.5, 80);
  sCam.position.set(8.6, 3.3, 8.8);
  sCam.lookAt(0, 0.85, 0);

  let carMesh = null;
  let dragging = false;
  let lastX = 0;
  let rotY = 0.6;
  const failedModels = new Set();
  const state = { renderer: sr, raf: 0, envRT, modelId: null };
  showroomState = state;
  const wrap = $('tr-car-wrap');
  const loadTag = $('tr-car-loading');
  const badgeTag = $('tr-car-badge');
  const setLoadState = (text, badge) => {
    if (loadTag) {
      loadTag.style.display = text ? 'flex' : 'none';
      if (text) loadTag.textContent = text;
    }
    if (badgeTag) badgeTag.textContent = badge;
  };

  wrap.onpointerdown = e => { dragging = true; lastX = e.clientX; wrap.setPointerCapture(e.pointerId); wrap.style.cursor = 'grabbing'; };
  wrap.onpointermove = e => { if (dragging) { rotY += (e.clientX - lastX) * 0.012; lastX = e.clientX; } };
  wrap.onpointerup = wrap.onpointercancel = () => { dragging = false; wrap.style.cursor = 'grab'; };

  const requestModel = (id) => {
    if (RACE_CARS.isCarModelLoaded(id) || failedModels.has(id)) return;
    RACE_CARS.preloadCarModel(id).then(scene => {
      if (!scene) { failedModels.add(id); if (showroomState === state) syncCarUI(); return; }
      // Rebuild the turntable the moment the selected real car arrives, no
      // matter how many times the player cycled models in the meantime.
      if (showroomState === state) syncCarUI();
    });
  };

  const syncCarUI = () => {
    if (showroomState !== state) return;
    storage.set('tr_host_car', hostCarCfg);
    const kb = playerMgr.getAll().find(p => p.isKeyboard);
    if (kb) kb.gameData = { ...kb.gameData, carCfg: hostCarCfg };

    const m = RACE_CARS.getModel(hostCarCfg.model);
    const realCar = RACE_CARS.isCarModelLoaded(hostCarCfg.model);
    $('tr-car-name').textContent = m.name;
    $('tr-car-desc').textContent = m.desc;

    // Always show the real GLB car model on the turntable. If it is still
    // downloading, show a lightweight preview + clear loading state, then
    // swap in the real car automatically as soon as it is ready.
    if (realCar) {
      setLoadState('', 'REAL 3D CAR');
      requestAnimationFrame(() => { if (showroomState === state && loadTag) loadTag.style.display = 'none'; });
    } else if (failedModels.has(hostCarCfg.model)) {
      setLoadState('CAR MODEL UNAVAILABLE — SHOWING STUDIO PREVIEW', 'STUDIO PREVIEW');
    } else {
      setLoadState('LOADING REAL CAR MODEL…', 'LOADING REAL CAR');
    }

    $('tr-car-stats').innerHTML = [
      ['SPEED', m.stats.speed], ['ACCEL', m.stats.accel], ['HANDLING', m.stats.handling],
      ['NITRO', m.stats.nitro], ['OFF-ROAD', m.stats.offroad]
    ].map(([l, v]) => `<div class="tr-stat-row"><span>${l}</span><div class="tr-stat-bar"><i style="width:${v * 10}%"></i></div></div>`).join('');

    $('tr-car-paints').innerHTML = RACE_CARS.PAINTS.map(c =>
      `<div class="tr-sw ${hostCarCfg.paint === c ? 'on' : ''}" data-c="${c}" style="background:${c}"></div>`
    ).join('');
    $('tr-car-paints').querySelectorAll('.tr-sw').forEach(el => {
      el.onclick = () => { hostCarCfg.paint = el.dataset.c; syncCarUI(); };
    });

    $('tr-opt-finish').textContent = `FINISH: ${hostCarCfg.finish.toUpperCase()}`;
    $('tr-opt-stripe').textContent = `STRIPE: ${hostCarCfg.stripe.toUpperCase()}`;
    $('tr-opt-wheel').textContent = `WHEELS: ${hostCarCfg.wheel.toUpperCase()}`;
    $('tr-opt-spoiler').textContent = `SPOILER: ${hostCarCfg.spoiler.toUpperCase()}`;
    $('tr-opt-glow').textContent = `UNDERGLOW: ${hostCarCfg.glow === 'none' ? 'NONE' : 'ON'}`;
    $('tr-opt-glow').style.color = hostCarCfg.glow === 'none' ? '#fff' : hostCarCfg.glow;

    if (carMesh) sScene.remove(carMesh.g);
    carMesh = RACE_CARS.buildCarMesh(THREE, hostCarCfg, kb ? kb.color : '#22d3ee', false);
    carMesh.g.rotation.y = rotY;
    sScene.add(carMesh.g);
    state.modelId = hostCarCfg.model;
    requestModel(hostCarCfg.model);
  };

  const cycleOpt = (list, key) => {
    hostCarCfg[key] = list[(list.indexOf(hostCarCfg[key]) + 1) % list.length];
    syncCarUI();
  };
  $('tr-car-prev').onclick = () => {
    const idx = (RACE_CARS.MODELS.findIndex(m => m.id === hostCarCfg.model) + RACE_CARS.MODELS.length - 1) % RACE_CARS.MODELS.length;
    hostCarCfg.model = RACE_CARS.MODELS[idx].id;
    syncCarUI();
  };
  $('tr-car-next').onclick = () => {
    const idx = (RACE_CARS.MODELS.findIndex(m => m.id === hostCarCfg.model) + 1) % RACE_CARS.MODELS.length;
    hostCarCfg.model = RACE_CARS.MODELS[idx].id;
    syncCarUI();
  };
  $('tr-opt-finish').onclick = () => cycleOpt(RACE_CARS.FINISHES, 'finish');
  $('tr-opt-stripe').onclick = () => cycleOpt(RACE_CARS.STRIPES, 'stripe');
  $('tr-opt-wheel').onclick = () => cycleOpt(RACE_CARS.WHEELS, 'wheel');
  $('tr-opt-spoiler').onclick = () => cycleOpt(RACE_CARS.SPOILERS, 'spoiler');
  $('tr-opt-glow').onclick = () => cycleOpt(RACE_CARS.GLOWS, 'glow');

  syncCarUI();

  // Warm every real car in the background (selected car was requested first),
  // one at a time so slow phones stay responsive and the setup screen never
  // blocks. A late-arriving model refreshes the turntable if it is selected.
  const warmAllCars = () => {
    if (showroomState !== state) return;
    const queue = RACE_CARS.MODELS.map(m => m.id).filter(id => id !== hostCarCfg.model);
    const next = () => {
      if (showroomState !== state) return;
      const id = queue.shift();
      if (!id) return;
      if (RACE_CARS.isCarModelLoaded(id)) { next(); return; }
      RACE_CARS.preloadCarModel(id).then(() => {
        if (showroomState !== state) return;
        if (hostCarCfg.model === id) syncCarUI();
        setTimeout(next, 160);
      });
    };
    setTimeout(next, 320);
  };
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(warmAllCars, { timeout: 1200 });
  } else {
    setTimeout(warmAllCars, 500);
  }

  const animateShowroom = () => {
    if (showroomState !== state) return;
    state.raf = requestAnimationFrame(animateShowroom);
    const w = wrap.clientWidth || 320;
    const h = wrap.clientHeight || 175;
    sr.setSize(w, h, false);
    sCam.aspect = w / h;
    sCam.updateProjectionMatrix();
    const now = performance.now() * 0.001;
    if (!dragging) rotY += 0.01;
    if (carMesh) {
      carMesh.g.rotation.y = rotY;
      if (carMesh.underglow?.material) carMesh.underglow.material.opacity = 0.82 + Math.sin(now * 3.2) * 0.12;
      if (carMesh.glowSprites) {
        for (const sp of carMesh.glowSprites) {
          if (sp.material) sp.material.opacity = 0.62 + Math.sin(now * 4.5 + sp.position.x) * 0.12;
        }
      }
      for (const tl of carMesh.tailLights || []) {
        if (tl.material && 'emissiveIntensity' in tl.material) tl.material.emissiveIntensity = (tl.baseEmissive ?? 1.2) * (0.9 + Math.sin(now * 3) * 0.15);
      }
    }
    ringMat.opacity = 0.72 + Math.sin(now * 2.4) * 0.16;
    pedestalGlow.material.opacity = 0.12 + Math.sin(now * 1.7) * 0.04;
    sr.render(sScene, sCam);
  };
  state.raf = requestAnimationFrame(animateShowroom);

const _mapPreviewCache = new Map();
function getPreviewTrack(mDef) {
  if (!_mapPreviewCache.has(mDef.id)) {
    _mapPreviewCache.set(mDef.id, buildRaceTrack(THREE, mDef, 160));
  }
  return _mapPreviewCache.get(mDef.id);
}

  const renderMapCards = () => {
    const grid = $('tr-map-grid');
    grid.innerHTML = RACE_MAPS.map(m => `
      <div class="tr-mcard ${pendingSettings.mapId === m.id ? 'active' : ''}" data-map="${m.id}">
        <canvas class="tr-mprev" width="220" height="110" data-prev="${m.id}"></canvas>
        <div style="font-weight:700;font-size:13px;margin-bottom:3px">${m.name}</div>
        <div style="font-size:11px;color:#94a3b8;margin-bottom:6px;min-height:28px">${m.desc}</div>
        <span class="tr-diff ${m.difficulty.toLowerCase()}">${m.difficulty}</span>
      </div>
    `).join('');

    grid.querySelectorAll('.tr-mcard').forEach(card => {
      card.onclick = () => {
        const m = RACE_MAPS.find(x => x.id === card.dataset.map);
        if (!m) return;
        pendingSettings.mapId = m.id;
        pendingSettings.laps = m.defaultLaps;
        $('tr-laps-val').textContent = pendingSettings.laps;
        renderMapCards();
        broadcastPlatformState();
      };
    });

    grid.querySelectorAll('canvas[data-prev]').forEach(cv => {
      const mDef = RACE_MAPS.find(x => x.id === cv.dataset.prev);
      const td = getPreviewTrack(mDef);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#' + mDef.skyColor.toString(16).padStart(6, '0') + '33';
      ctx.fillRect(0, 0, cv.width, cv.height);
      const toXY = p => [
        cv.width / 2 + ((p.x - td.cx) * (cv.width * 0.78)) / td.span,
        cv.height / 2 + ((p.z - td.cz) * (cv.height * 0.76)) / td.span
      ];
      ctx.beginPath();
      td.PT.forEach((p, idx) => { const [x, y] = toXY(p); if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      ctx.closePath();
      ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 10; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.strokeStyle = mDef.id === pendingSettings.mapId ? '#22d3ee' : '#cbd5e1'; ctx.lineWidth = 5; ctx.stroke();
      const [sx, sy] = toXY(td.PT[0]);
      ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(sx, sy, 4.5, 0, Math.PI * 2); ctx.fill();
    });

    const cur = RACE_MAPS.find(x => x.id === pendingSettings.mapId) || RACE_MAPS[0];
    $('tr-map-summary').textContent = `${cur.name} • ${cur.difficulty} • ${pendingSettings.laps || 3} Laps`;
  };

  $('tr-laps-dec').onclick = () => { pendingSettings.laps = Math.max(1, (pendingSettings.laps || 3) - 1); $('tr-laps-val').textContent = pendingSettings.laps; renderMapCards(); broadcastPlatformState(); };
  $('tr-laps-inc').onclick = () => { pendingSettings.laps = Math.min(10, (pendingSettings.laps || 3) + 1); $('tr-laps-val').textContent = pendingSettings.laps; renderMapCards(); broadcastPlatformState(); };
  renderMapCards();
}

function renderSetupControls() {
  const box = $('setup-controls');
  if (!box) return;
  disposeShowroom();

  if (selectedGameId === 'turbo-race') {
    renderTurboRaceSetup(box);
  } else if (selectedGameId === 'taaj-ne-rakh-ghare') {
    const eligibleCount = playerMgr.getAll().filter(p => p.inviteStatus !== 'declined').length;
    const tp = Number(pendingSettings.totalPlayers) || 2;
    const fillBots = pendingSettings.fillBots ?? 'auto';
    const lookIdx = pendingSettings.playerLookIdx ?? 0;
    const lookOpts = [
      ['0', 'Blue (Blonde)'], ['1', 'Red Cap'], ['2', 'Green Cap'], ['3', 'Yellow'],
      ['4', 'Purple'], ['5', 'Orange Cap'], ['6', 'Cyan Cap'], ['7', 'Pink Cap']
    ];
    const calcSummary = () => {
      const fb = pendingSettings.fillBots ?? 'auto';
      const sizeReq = Number(pendingSettings.totalPlayers) || 2;
      const humans = playerMgr.getAll().filter(p => p.inviteStatus !== 'declined').length;
      const addBots = fb === true || (fb === 'auto' && humans <= 1);
      const mapSizeRaw = addBots ? Math.max(humans, sizeReq) : humans;
      const mapSize = mapSizeRaw <= 2 ? 2 : mapSizeRaw <= 4 ? 4 : mapSizeRaw <= 6 ? 6 : 8;
      const bots = addBots ? Math.max(0, mapSize - humans) : 0;
      const winFor = mapSize <= 2 ? 3 : mapSize <= 4 ? 5 : mapSize <= 6 ? 7 : 9;
      const who = bots > 0
        ? `${humans} Player${humans === 1 ? '' : 's'} + ${bots} Bot${bots === 1 ? '' : 's'}`
        : `${humans} Player${humans === 1 ? '' : 's'} Only (No Bots)`;
      return `${who} • ${mapSize}P Map • First to ${winFor}`;
    };
    box.innerHTML = `
      <div class="setup-box"><label>Match Size / Arena</label><select id="cfg-taaj-size">
        <option value="2" ${tp === 2 ? 'selected' : ''}>2 Players (First to 3)</option>
        <option value="4" ${tp === 4 ? 'selected' : ''}>4 Players (First to 5)</option>
        <option value="6" ${tp === 6 ? 'selected' : ''}>6 Players (First to 7)</option>
        <option value="8" ${tp === 8 ? 'selected' : ''}>8 Players (First to 9)</option>
      </select></div>
      <div class="setup-box"><label>AI Bots (${eligibleCount} Connected)</label><select id="cfg-taaj-fill">
        <option value="auto" ${fillBots === 'auto' ? 'selected' : ''}>Auto (Bots only if Solo)</option>
        <option value="on" ${fillBots === true ? 'selected' : ''}>Players + AI Bots (Fill Slots)</option>
        <option value="off" ${fillBots === false ? 'selected' : ''}>Connected Players Only (No Bots)</option>
      </select></div>
      <div class="setup-box"><label>Lineup &amp; Win Goal (Auto)</label><div id="cfg-taaj-win" style="padding:7px 10px;color:#fde047;font-weight:800">${calcSummary()}</div></div>
      <div class="setup-box"><label>Your Character &amp; Color</label><select id="cfg-taaj-look">${lookOpts.map(([v, label]) => `<option value="${v}" ${String(lookIdx) === v ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
      <div class="setup-box"><label>Match Mode</label><select id="cfg-mode"><option value="ffa" ${pendingSettings.mode === 'ffa' ? 'selected' : ''}>Free-For-All</option><option value="team" ${pendingSettings.mode === 'team' ? 'selected' : ''}>Team Battle</option></select></div>
      <div class="setup-box"><label>Bot Difficulty</label><select id="cfg-taaj-ai"><option value="easy" ${(pendingSettings.aiDifficulty || 'easy') === 'easy' ? 'selected' : ''}>Easy (Default)</option><option value="normal" ${pendingSettings.aiDifficulty === 'normal' ? 'selected' : ''}>Normal</option><option value="hard" ${pendingSettings.aiDifficulty === 'hard' ? 'selected' : ''}>Hard</option></select></div>
      <div class="setup-box"><label>Projectiles</label><select id="cfg-proj"><option value="1" ${pendingSettings.projectiles !== false ? 'selected' : ''}>Enabled</option><option value="0" ${pendingSettings.projectiles === false ? 'selected' : ''}>Disabled</option></select></div>
    `;
    const refreshSummary = () => { if ($('cfg-taaj-win')) $('cfg-taaj-win').textContent = calcSummary(); };
    $('cfg-taaj-size').onchange = e => {
      pendingSettings.totalPlayers = Number(e.target.value) || 2;
      refreshSummary();
      broadcastPlatformState();
    };
    $('cfg-taaj-fill').onchange = e => {
      pendingSettings.fillBots = e.target.value === 'on' ? true : e.target.value === 'off' ? false : 'auto';
      refreshSummary();
      broadcastPlatformState();
    };
    $('cfg-taaj-look').onchange = e => { pendingSettings.playerLookIdx = Number(e.target.value) || 0; broadcastPlatformState(); };
    $('cfg-mode').onchange = e => { pendingSettings.mode = e.target.value; broadcastPlatformState(); };
    $('cfg-taaj-ai').onchange = e => { pendingSettings.aiDifficulty = e.target.value; broadcastPlatformState(); };
    $('cfg-proj').onchange = e => { pendingSettings.projectiles = e.target.value === '1'; broadcastPlatformState(); };
  } else if (selectedGameId === 'raja-ni-rani') {
    box.innerHTML = `
      <div class="setup-box"><label>Opponent Mode</label><select id="cfg-chess-ai"><option value="0" ${!pendingSettings.aiOpponent ? 'selected' : ''}>Player vs Player</option><option value="1" ${pendingSettings.aiOpponent ? 'selected' : ''}>Player vs Royal AI</option></select></div>
      <div class="setup-box"><label>Time Control (Minutes)</label><input id="cfg-chess-time" type="number" min="3" max="60" value="${pendingSettings.timeControlMin || 10}"></div>
    `;
    $('cfg-chess-ai').onchange = e => { pendingSettings.aiOpponent = e.target.value === '1'; broadcastPlatformState(); };
    $('cfg-chess-time').onchange = e => { pendingSettings.timeControlMin = Math.max(3, Math.min(60, parseInt(e.target.value, 10) || 10)); broadcastPlatformState(); };
  } else if (selectedGameId === 'patang-baji') {
    box.innerHTML = `
      <div class="setup-box"><label>Match Duration (Sec)</label><input id="cfg-kite-dur" type="number" min="45" max="300" value="${pendingSettings.durationSec || 120}"></div>
      <div class="setup-box"><label>10 AI Kites Difficulty</label><select id="cfg-kite-ai"><option value="easy" ${pendingSettings.aiDifficulty === 'easy' ? 'selected' : ''}>Easy</option><option value="medium" ${pendingSettings.aiDifficulty === 'medium' ? 'selected' : ''}>Medium</option><option value="hard" ${pendingSettings.aiDifficulty === 'hard' ? 'selected' : ''}>Hard</option></select></div>
      <div class="setup-box"><label>Wind Strength</label><select id="cfg-kite-wind"><option value="calm" ${pendingSettings.windStrength === 'calm' ? 'selected' : ''}>Calm</option><option value="medium" ${pendingSettings.windStrength === 'medium' ? 'selected' : ''}>Breezy</option><option value="gusty" ${pendingSettings.windStrength === 'gusty' ? 'selected' : ''}>Gusty</option></select></div>
    `;
    $('cfg-kite-dur').onchange = e => { pendingSettings.durationSec = Math.max(45, Math.min(300, parseInt(e.target.value, 10) || 120)); broadcastPlatformState(); };
    $('cfg-kite-ai').onchange = e => { pendingSettings.aiDifficulty = e.target.value; broadcastPlatformState(); };
    $('cfg-kite-wind').onchange = e => { pendingSettings.windStrength = e.target.value; broadcastPlatformState(); };
  }
}

function renderSetupPlayers() {
  const el = $('setup-players');
  if (!el) return;
  const eligible = playerMgr.getAll().filter(p => p.inviteStatus !== 'declined');
  const readyCount = eligible.filter(p => p.ready).length;
  $('setup-ready-count').textContent = `${readyCount} / ${eligible.length} READY`;
  el.innerHTML = eligible.map(p => {
    const av = getAvatar(p.avatar);
    return `
      <div class="player-card" style="border-color:${p.color}">
        <div class="avatar-badge" style="background:${av.bg};border-color:${p.color}">${(p.name || 'P').slice(0, 1).toUpperCase()}</div>
        <div class="player-meta">
          <div class="player-name" style="color:${p.color}">${p.name}</div>
          <div class="player-sub" style="color:${p.ready ? '#4ade80' : '#facc15'}">${p.ready ? 'READY' : 'PREPARING...'}</div>
        </div>
      </div>
    `;
  }).join('');
}

let _isLaunching = false;
async function launchSelectedGame() {
  if (_isLaunching) return;
  const eligible = playerMgr.getAll().filter(p => p.inviteStatus !== 'declined');
  if (!eligible.length) {
    showToast('No eligible players to start!');
    return;
  }
  _isLaunching = true;
  const startBtn = $('btn-start-match');
  const rematchBtn = $('btn-rematch');
  const prevStartTxt = startBtn?.textContent;
  const prevRematchTxt = rematchBtn?.textContent;
  if (startBtn) { startBtn.disabled = true; startBtn.textContent = 'LOADING...'; }
  if (rematchBtn) { rematchBtn.disabled = true; rematchBtn.textContent = 'LOADING...'; }
  audioManager.ensure();
  // Show full-screen blurred loading overlay if loading takes > 180ms (prevents flash on instant loads)
  const manifest = getGameManifest(selectedGameId);
  const ovTimer = setTimeout(() => {
    showStatusOverlay({
      mode: 'loading',
      title: `LOADING ${(manifest?.name || 'GAME').toUpperCase()}...`,
      subtitle: 'Preparing 3D models, tracks, and graphics for smooth gameplay.'
    });
  }, 180);
  try {
    const loadOpts = { ...pendingSettings };
    if (selectedGameId === 'turbo-race') {
      loadOpts.preloadModels = [...new Set(eligible.map(p => RACE_CARS.sanitizeConfig(p.gameData?.carCfg, p.slot).model))];
    }
    await gameManager.loadGame(selectedGameId, loadOpts);
    gameManager.preparePlayers(eligible);
    setScreen('gameplay');
    gameManager.start();
  } catch (err) {
    console.error('[launchSelectedGame]', err);
    showToast('Failed to launch game: ' + err.message);
  } finally {
    clearTimeout(ovTimer);
    hideStatusOverlay();
    _isLaunching = false;
    if (startBtn) { startBtn.disabled = false; startBtn.textContent = prevStartTxt || 'START MATCH'; }
    if (rematchBtn) { rematchBtn.disabled = false; rematchBtn.textContent = prevRematchTxt || 'REMATCH'; }
  }
}

function renderResults() {
  const manifest = getGameManifest(selectedGameId);
  $('scr-results').dataset.game = selectedGameId;
  $('res-title').textContent = `${manifest ? manifest.name : 'Match'} — Results`;
  $('res-list').innerHTML = lastResults.map((r, i) => `
    <div class="res-row ${i === 0 ? 'top' : ''}">
      <span class="hud-num">${r.rank}${ord(r.rank)}</span>
      <div>
        <div style="color:${r.color || '#fff'};font-weight:700">${r.name}</div>
        <div style="font-size:12px;color:#94a3b8">${r.detail || ''}</div>
      </div>
      <span class="hud-num" style="font-weight:700">${r.score}</span>
    </div>
  `).join('');
}

// Connection & Player Events
connMgr.on('room-ready', ({ roomCode, controllerUrl }) => {
  isOfflineSolo = false;
  hideStatusOverlay();
  $('room-code').textContent = roomCode;
  $('ctrl-room-code').textContent = roomCode;
  $('room-url').href = controllerUrl;
  $('room-url').textContent = controllerUrl;
  $('ctrl-quick-url').textContent = controllerUrl;
  $('ctrl-open-tab').href = controllerUrl;
  connMgr.generateQR($('qr-box'), controllerUrl);
  connMgr.generateQR($('ctrl-qr-box'), controllerUrl);
  if (currentScreen === 'splash') setScreen('console');
  broadcastPlatformState();
});

connMgr.on('error', err => {
  const errType = String(err?.type || '').toLowerCase();
  const netIssue = !navigator.onLine || /network|server-error|socket|unavailable|missing-peerjs/.test(errType);
  if (currentScreen === 'splash') setScreen('console');
  if (netIssue && !isOfflineSolo) {
    showStatusOverlay({
      mode: 'offline',
      title: !navigator.onLine ? 'NO INTERNET CONNECTION' : 'CONNECTION ISSUE',
      subtitle: 'Online rooms are currently unavailable. Retry connecting or continue playing solo offline!'
    });
  } else if (!isOfflineSolo) {
    showToast('Connection notice: ' + (err.message || err.type));
  }
  syncOfflineChip();
});

if ($('btn-ov-retry')) {
  $('btn-ov-retry').onclick = () => {
    isOfflineSolo = false;
    showStatusOverlay({
      mode: 'loading',
      title: 'CONNECTING...',
      subtitle: 'Checking internet and starting online multiplayer room.'
    });
    clearTimeout(_retrySafetyTimer);
    connMgr.startHost();
    _retrySafetyTimer = setTimeout(() => {
      if (!$('status-overlay')?.classList.contains('hidden')) {
        showStatusOverlay({
          mode: 'offline',
          title: !navigator.onLine ? 'NO INTERNET CONNECTION' : 'SERVER UNREACHABLE',
          subtitle: 'Could not reconnect yet. You can try again or play solo offline anytime.'
        });
      }
    }, 3200);
  };
}

if ($('btn-ov-solo')) {
  $('btn-ov-solo').onclick = () => {
    isOfflineSolo = true;
    hideStatusOverlay();
    joinKeyboardPlayer();
    syncOfflineChip();
    if (currentScreen === 'splash') setScreen('console');
    setNav('games');
    showToast('Offline Solo Mode active — pick any game to play!');
  };
}

window.addEventListener('offline', () => {
  syncOfflineChip();
  if (currentScreen !== 'gameplay' || !playerMgr.getAll().every(p => p.isKeyboard)) {
    showStatusOverlay({
      mode: 'offline',
      title: 'NO INTERNET CONNECTION',
      subtitle: 'You appear to be offline. Online multiplayer is paused, but Solo play is available offline!'
    });
  }
});

window.addEventListener('online', () => {
  if (isOfflineSolo) {
    showToast('Internet restored — tap OFFLINE • SOLO in header to host online.');
    return;
  }
  showStatusOverlay({
    mode: 'loading',
    title: 'RECONNECTING...',
    subtitle: 'Internet restored. Restarting online multiplayer room.'
  });
  connMgr.startHost();
});

connMgr.on('client-connected', ({ id, conn, profile }) => {
  const res = playerMgr.addOrRestore({ id, conn, isKeyboard: false, profile });
  if (res.full) {
    connMgr.sendTo(id, { type: 'room_full' });
    return;
  }
  audioManager.playJoin();
  broadcastPlatformState();
});

connMgr.on('client-disconnected', ({ id }) => {
  playerMgr.markDisconnected(id);
  broadcastPlatformState();
});

connMgr.on('client-message', ({ id, data }) => {
  const player = playerMgr.getById(id);
  if (!player) return;
  player.lastSeen = Date.now();

  switch (data.type) {
    case 'profile_update':
      playerMgr.updateProfile(id, data.profile);
      broadcastPlatformState();
      break;
    case 'invite_response':
      player.inviteStatus = data.accepted ? 'accepted' : 'declined';
      if (currentScreen === 'confirm' && data.accepted && playerMgr.getAll().length === 1) {
        openSetupScreen();
        break;
      }
      broadcastPlatformState();
      break;
    case 'player_ready':
      player.ready = Boolean(data.ready);
      broadcastPlatformState();
      break;
    case 'game_config':
      player.gameData = { ...player.gameData, ...(data.config || {}) };
      if (gameManager.activeGame && typeof gameManager.activeGame.handleConfig === 'function') {
        gameManager.activeGame.handleConfig(id, data.config || {});
      }
      break;
    case 'game_input':
      gameManager.handleInput(id, data.input);
      break;
    case 'game_action':
      gameManager.handleAction(id, data.action);
      break;
    case 'pause_request':
      if (currentScreen === 'gameplay') {
        pausedFrom = 'gameplay';
        gameManager.pause();
        setScreen('pause');
      } else if (currentScreen === 'pause' && pausedFrom === 'gameplay') {
        gameManager.resume();
        setScreen('gameplay');
      }
      break;
    case 'leave_match':
      connMgr.sendTo(id, { type: 'kicked' });
      playerMgr.remove(id);
      audioManager.playLeave();
      broadcastPlatformState();
      break;
    case 'gm_command':
      if (!gmMgr.validateCommand(id, data.command)) {
        connMgr.sendTo(id, { type: 'error', message: 'Only Game Master can do that' });
        return;
      }
      if (data.command === 'select_game') selectGameAndInvite(data.gameId, { fromPlayerId: id });
      if (data.command === 'confirm_proceed') openSetupScreen();
      if (data.command === 'configure_game') {
        pendingSettings = { ...pendingSettings, ...(data.settings || {}) };
        renderSetupControls();
        broadcastPlatformState();
      }
      if (data.command === 'start_match' || data.command === 'rematch') launchSelectedGame();
      if (data.command === 'return_library') {
        gameManager.unloadCurrent();
        setScreen('console');
        setNav('games');
      }
      if (data.command === 'transfer_gm') {
        gmMgr.transfer(id, data.targetId);
        broadcastPlatformState();
      }
      if (data.command === 'kick_player') {
        connMgr.sendTo(data.targetId, { type: 'kicked' });
        playerMgr.remove(data.targetId);
        broadcastPlatformState();
      }
      break;
  }
});

// Top Header & Mobile Navigation
document.querySelectorAll('[data-nav]').forEach(btn => {
  btn.onclick = () => setNav(btn.dataset.nav);
});
$('brand-home-btn').onclick = () => setNav('home');
$('hdr-room-chip').onclick = () => {
  if (isOfflineSolo || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    showStatusOverlay({
      mode: 'offline',
      title: navigator.onLine === false ? 'NO INTERNET CONNECTION' : 'OFFLINE SOLO MODE',
      subtitle: 'Retry connecting to host an online multiplayer room, or stay in offline solo mode.'
    });
    return;
  }
  setNav('multiplayer');
  setMpSubTab('online');
};
$('hdr-profile-chip').onclick = () => setNav('controllers');

// Games Filter
document.querySelectorAll('[data-gfilter]').forEach(b => {
  b.onclick = () => {
    gamesFilter = b.dataset.gfilter;
    document.querySelectorAll('[data-gfilter]').forEach(x => x.classList.toggle('active', x === b));
    renderGamesLibrary();
  };
});

// Multiplayer Tabs & Controls
$('mp-tab-online').onclick = () => setMpSubTab('online');
$('mp-tab-local').onclick = () => setMpSubTab('local');
$('btn-local-to-ctrl').onclick = () => setNav('controllers');
$('btn-lobby-pick-game').onclick = () => setNav('games');
$('btn-local-start-game').onclick = () => setNav('games');
$('btn-local-add-kb').onclick = () => joinKeyboardPlayer();
$('btn-scan-gamepads').onclick = () => { renderMultiplayerHub(); renderControllersView(); };

const syncPrivacyUI = () => {
  $('btn-priv-private').classList.toggle('active', consolePrefs.roomPrivacy === 'PRIVATE');
  $('btn-priv-public').classList.toggle('active', consolePrefs.roomPrivacy === 'PUBLIC');
};
syncPrivacyUI();
$('btn-priv-private').onclick = () => { consolePrefs.roomPrivacy = 'PRIVATE'; storage.set('trp_console_prefs', consolePrefs); syncPrivacyUI(); };
$('btn-priv-public').onclick = () => { consolePrefs.roomPrivacy = 'PUBLIC'; storage.set('trp_console_prefs', consolePrefs); syncPrivacyUI(); };

$('btn-room-regen').onclick = () => {
  connMgr.startHost();
  showToast('Generated new room code');
};
$('btn-open-join-room').onclick = () => {
  const code = ($('join-room-code').value || '').trim();
  if (!/^\d{4}$/.test(code)) { showToast('Enter a valid 4-digit room code'); return; }
  window.open(`controller.html?room=${code}`, '_blank', 'noopener');
};

// Settings Tabs
document.querySelectorAll('[data-settab]').forEach(b => {
  b.onclick = () => {
    const t = b.dataset.settab;
    document.querySelectorAll('[data-settab]').forEach(x => x.classList.toggle('active', x === b));
    ['graphics', 'audio', 'controller'].forEach(p => {
      $('set-pane-' + p).classList.toggle('hidden', p !== t);
    });
  };
});

// Game Launch Dialog
$('btn-launch-x').onclick = () => setScreen('console');
$('scr-launch').onclick = e => { if (e.target === $('scr-launch')) setScreen('console'); };
$('btn-launch-solo').onclick = () => {
  if (playerMgr.getConnected().length === 0) joinKeyboardPlayer();
  openSetupScreen();
};
$('btn-launch-local').onclick = () => { setScreen('console'); setNav('multiplayer'); setMpSubTab('local'); };
$('btn-launch-online').onclick = () => selectGameAndInvite(selectedGameId);

// Confirm / Setup / Results / Pause
$('btn-confirm-cancel').onclick = () => { audioManager.playClick(); setScreen('console'); };
$('btn-confirm-proceed').onclick = () => { audioManager.playClick(); openSetupScreen(); };
$('btn-setup-back').onclick = () => { audioManager.playClick(); setScreen('console'); };
$('btn-start-match').onclick = () => launchSelectedGame();
$('btn-rematch').onclick = () => launchSelectedGame();
$('btn-res-library').onclick = () => { gameManager.unloadCurrent(); setScreen('console'); setNav('home'); };
$('btn-res-lobby').onclick = () => { gameManager.unloadCurrent(); setScreen('console'); setNav('multiplayer'); setMpSubTab('online'); };

// Audio & Fullscreen UI Sync
const syncAudioUI = () => {
  const muted = audioManager.isMuted();
  const label = muted ? 'Sound Off — Unmute' : 'Sound On — Mute';
  $('btn-mute').innerHTML = iconSvg(muted ? 'soundOff' : 'soundOn', 'g-ico', 20);
  $('btn-mute').setAttribute('aria-label', label);
  $('btn-mute').setAttribute('title', label);
  $('dash-btn-mute').innerHTML = iconSvg(muted ? 'soundOff' : 'soundOn', 'g-ico', 18);
  $('dash-btn-mute').setAttribute('aria-label', label);
  $('dash-btn-mute').setAttribute('title', label);
  $('dash-set-mute').textContent = muted ? 'MUTE: ON' : 'MUTE: OFF';
  const vol = Math.round(audioManager.getVolume() * 100);
  $('set-vol').value = vol;
  $('dash-vol').value = vol;
  $('dash-vol-lbl').textContent = `${vol}%`;
};
const syncFullscreenUI = () => {
  const isFull = Boolean(document.fullscreenElement);
  const ico = isFull ? 'minimize' : 'expand';
  const lbl = isFull ? 'Exit Fullscreen' : 'Enter Fullscreen';
  if ($('btn-fullscreen')) {
    $('btn-fullscreen').innerHTML = iconSvg(ico, 'g-ico', 20);
    $('btn-fullscreen').setAttribute('aria-label', lbl);
  }
  if ($('dash-btn-full')) {
    $('dash-btn-full').innerHTML = iconSvg(ico, 'g-ico', 18);
    $('dash-btn-full').setAttribute('aria-label', lbl);
  }
};
const toggleFullscreen = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {}
  syncFullscreenUI();
};
if ($('btn-fullscreen')) $('btn-fullscreen').onclick = toggleFullscreen;
if ($('dash-btn-full')) $('dash-btn-full').onclick = toggleFullscreen;
document.addEventListener('fullscreenchange', syncFullscreenUI);
const toggleMute = () => { audioManager.ensure(); audioManager.setMuted(!audioManager.isMuted()); syncAudioUI(); };
$('btn-mute').onclick = toggleMute;
$('dash-btn-mute').onclick = toggleMute;
$('dash-set-mute').onclick = toggleMute;
$('set-vol').oninput = e => { audioManager.setVolume(e.target.value / 100); syncAudioUI(); };
$('dash-vol').oninput = e => { audioManager.setVolume(e.target.value / 100); syncAudioUI(); };

$('set-haptics').textContent = `Haptics: ${consolePrefs.haptics ? 'ON' : 'OFF'}`;
$('set-haptics').onclick = () => {
  consolePrefs.haptics = !consolePrefs.haptics;
  storage.set('trp_console_prefs', consolePrefs);
  $('set-haptics').textContent = `Haptics: ${consolePrefs.haptics ? 'ON' : 'OFF'}`;
};

$('set-sens').value = consolePrefs.defaultSens;
$('set-sens-lbl').textContent = consolePrefs.defaultSens.toFixed(1);
$('set-sens').oninput = e => {
  consolePrefs.defaultSens = parseFloat(e.target.value);
  storage.set('trp_console_prefs', consolePrefs);
  $('set-sens-lbl').textContent = consolePrefs.defaultSens.toFixed(1);
};

$('set-overscan').textContent = `Padding: ${consolePrefs.overscan}px`;
$('set-overscan').onclick = () => {
  const opts = [0, 16, 28];
  consolePrefs.overscan = opts[(opts.indexOf(consolePrefs.overscan) + 1) % opts.length];
  storage.set('trp_console_prefs', consolePrefs);
  document.documentElement.style.setProperty('--safe-pad', `${consolePrefs.overscan}px`);
  $('set-overscan').textContent = `Padding: ${consolePrefs.overscan}px`;
};

$('btn-pause').onclick = () => {
  if (currentScreen === 'gameplay') {
    pausedFrom = 'gameplay';
    gameManager.pause();
    setScreen('pause');
  } else if (currentScreen === 'pause') {
    if (pausedFrom === 'gameplay') gameManager.resume();
    setScreen(pausedFrom);
  }
};
$('btn-resume').onclick = () => {
  if (pausedFrom === 'gameplay') gameManager.resume();
  setScreen(pausedFrom);
};
$('btn-return-library').onclick = () => { gameManager.unloadCurrent(); setScreen('console'); setNav('home'); };
$('btn-return-lobby').onclick = () => { gameManager.unloadCurrent(); setScreen('console'); setNav('multiplayer'); setMpSubTab('online'); };

document.querySelectorAll('[data-qual]').forEach(b => {
  b.onclick = () => {
    qualityKey = b.dataset.qual;
    storage.set('trp_qual', qualityKey);
    applyQuality();
  };
});

window.addEventListener('gamepadconnected', () => { if (currentNav === 'multiplayer') renderMultiplayerHub(); if (currentNav === 'controllers') renderControllersView(); });
window.addEventListener('gamepaddisconnected', () => { if (currentNav === 'multiplayer') renderMultiplayerHub(); if (currentNav === 'controllers') renderControllersView(); });

window.addEventListener('keydown', e => {
  if (e.code === 'Escape') {
    if (currentScreen === 'launch') setScreen('console');
    else if (currentScreen === 'gameplay' || currentScreen === 'pause') $('btn-pause').click();
    return;
  }
  gameManager.handleKeyDown(e);
});
window.addEventListener('keyup', e => gameManager.handleKeyUp(e));

setInterval(() => {
  const expired = playerMgr.pruneExpired();
  if (expired.length) broadcastPlatformState();
  else if (playerMgr.getAll().some(p => !p.connected)) renderPlayersGrid($('players-grid'));
}, 1000);

// Boot
onResize();
syncAudioUI();
renderHomeDashboard();
syncOfflineChip();
if (navigator.onLine === false) {
  setScreen('console');
  showStatusOverlay({
    mode: 'offline',
    title: 'NO INTERNET CONNECTION',
    subtitle: 'Online multiplayer requires internet. Retry connecting or jump straight into Solo offline play!'
  });
} else {
  connMgr.startHost();
  setTimeout(() => {
    if (currentScreen === 'splash') setScreen('console');
  }, 1400);
}

let prev = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - prev) / 1000);
  prev = now;

  // Catch browser zoom (Ctrl+/Ctrl-), DPI monitor drags, or deferred resize events immediately.
  if (
    window.innerWidth !== _lastViewW ||
    window.innerHeight !== _lastViewH ||
    (window.devicePixelRatio || 1) !== _lastViewDpr
  ) {
    onResize();
  }

  if (currentScreen === 'gameplay' && gameManager.activeGame) {
    gameManager.update(dt);
    gameManager.render(dt);
  } else {
    const t = now * 0.00035;
    ambGroup.rotation.y += dt * 0.18;
    ambientCam.position.set(Math.sin(t) * 26, 8, Math.cos(t) * 26);
    ambientCam.lookAt(0, 0, 0);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    renderer.clear();
    renderer.render(ambientScene, ambientCam);
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
