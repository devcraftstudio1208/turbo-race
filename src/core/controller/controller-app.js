import { storage } from '../storage/local-storage.js';
import { AVATARS, PLAYER_COLORS } from '../utils/helpers.js';
import { getGameManifest } from '../../games/registry/games.js';
import { iconSvg, hydrateGamingIcons } from '../ui/gaming-icons.js';

const $ = id => document.getElementById(id);
hydrateGamingIcons();
const vibe = p => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };

// Stable persistent player ID
let cid = storage.get('trp_cid', null);
if (!cid) {
  cid = 'p_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
  storage.set('trp_cid', cid);
}

const _savedProfile = storage.get('trp_profile', null);
let profile = Object.assign({
  name: 'Player',
  avatar: AVATARS[0].id,
  color: null // Let host assign a unique color per player slot until explicitly picked
}, _savedProfile || {});

let peer = null;
let conn = null;
let roomCode = '';
let wasOpen = false;
let retries = 0;
let retryTimer = null;

let currentPlayer = null;
let hostScreen = 'lobby';
let activeGameId = null;
let activeAdapter = null;
let mountedGameId = null;

function tx(payload) {
  if (conn && conn.open) {
    try { conn.send(payload); } catch {}
  }
}

// Wake lock
let wakeLock = null;
async function requestWake() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.onrelease = () => { wakeLock = null; };
    }
  } catch {}
}

function showView(viewId) {
  ['join', 'profile', 'invite', 'lobby'].forEach(v => {
    $('c-view-' + v).classList.toggle('hidden', v !== viewId);
  });
  $('c-game-mount').classList.toggle('hidden', viewId !== 'game');
}

function renderProfileEditor() {
  $('c-prof-name').value = profile.name || '';
  $('c-prof-avatars').innerHTML = AVATARS.map(a =>
    `<div class="av-item ${profile.avatar === a.id ? 'on' : ''}" data-av="${a.id}">${a.emoji}</div>`
  ).join('');
  $('c-prof-avatars').querySelectorAll('.av-item').forEach(el => {
    el.onclick = () => { profile.avatar = el.dataset.av; renderProfileEditor(); };
  });

  $('c-prof-colors').innerHTML = PLAYER_COLORS.map(c =>
    `<div class="col-dot ${profile.color === c ? 'on' : ''}" data-col="${c}" style="background:${c}"></div>`
  ).join('');
  $('c-prof-colors').querySelectorAll('.col-dot').forEach(el => {
    el.onclick = () => { profile.color = el.dataset.col; renderProfileEditor(); };
  });
}

async function mountGameController(gameId, settings) {
  if (mountedGameId === gameId && activeAdapter) return;
  unmountGameController();

  const manifest = getGameManifest(gameId);
  if (!manifest) return;
  const mod = await import(manifest.controllerEntry);
  const AdapterClass = mod.default;
  if (!AdapterClass) return;

  mountedGameId = gameId;
  activeAdapter = new AdapterClass({
    THREE: window.THREE,
    player: currentPlayer,
    screen: hostScreen,
    settings,
    vibrate: vibe,
    sendInput: input => tx({ type: 'game_input', input }),
    sendAction: action => tx({ type: 'game_action', action }),
    sendConfig: config => tx({ type: 'game_config', config }),
    setReady: ready => tx({ type: 'player_ready', ready })
  });
  activeAdapter.mount($('c-game-mount'));
  if (typeof activeAdapter.onScreenChange === 'function') {
    activeAdapter.onScreenChange(hostScreen);
  }
}

function unmountGameController() {
  if (activeAdapter) {
    try { activeAdapter.destroy(); } catch {}
    activeAdapter = null;
  }
  mountedGameId = null;
  $('c-game-mount').innerHTML = '';
}

function syncUI(msg) {
  currentPlayer = msg.player;
  hostScreen = msg.screen;
  activeGameId = msg.gameId;
  if (currentPlayer?.color) profile.color = currentPlayer.color;

  const isGm = Boolean(currentPlayer?.isGameMaster);
  $('c-shell').dataset.game = activeGameId || '';
  $('c-badge').textContent = `${currentPlayer.name}${isGm ? ' [GM]' : ''}`;
  $('c-shell').style.setProperty('--pc', currentPlayer.color || '#22d3ee');
  $('c-btn-pause').classList.toggle('hidden', hostScreen !== 'gameplay' && hostScreen !== 'pause');

  // GM Bar: show select-game row ONLY in lobby (before a game is selected).
  // Once a game is selected, hide the select-game row; keep HOME beside PROFILE in topbar.
  const showSelectRow = isGm && hostScreen === 'lobby';
  const showProceed = isGm && hostScreen === 'confirm';
  const showStart = isGm && (hostScreen === 'setup' || hostScreen === 'results');
  const showGmBar = showSelectRow || showProceed || showStart;
  $('c-gm-bar').classList.toggle('hidden', !showGmBar);
  $('c-gm-select-row')?.classList.toggle('hidden', !showSelectRow);
  $('c-gm-proceed').classList.toggle('hidden', !showProceed);
  $('c-gm-start').classList.toggle('hidden', !showStart);
  $('c-gm-start').textContent = hostScreen === 'results' ? 'REMATCH' : 'START GAME';
  $('c-gm-lib').classList.toggle('hidden', !isGm || hostScreen === 'lobby');

  if (hostScreen === 'confirm' && currentPlayer.inviteStatus === 'pending') {
    const m = getGameManifest(activeGameId);
    $('c-inv-name').textContent = m ? m.name : activeGameId;
    $('c-inv-tag').textContent = m ? m.tagline : '';
    showView('invite');
    return;
  }

  if (hostScreen === 'setup' || hostScreen === 'gameplay' || hostScreen === 'pause') {
    showView('game');
    if (mountedGameId === activeGameId && activeAdapter) {
      if (typeof activeAdapter.onScreenChange === 'function') {
        activeAdapter.onScreenChange(hostScreen, msg);
      }
    } else {
      mountGameController(activeGameId, msg.settings || {});
    }
  } else {
    unmountGameController();
    showView('lobby');
    $('c-lobby-msg').textContent = isGm
      ? (hostScreen === 'confirm'
        ? 'Tap SETUP above to open game setup.'
        : hostScreen === 'results'
          ? 'Tap REMATCH above or HOME to pick another game.'
          : 'Use the bar above or the TV screen to select a game.')
      : 'Waiting for the Game Master to select a game...';
  }
}

let lastPongAt = Date.now();

function scheduleRetry() {
  clearTimeout(retryTimer);
  const delays = [400, 800, 1500, 2000];
  const delay = delays[Math.min(retries, delays.length - 1)];
  retries++;
  $('c-badge').textContent = 'RECONNECTING...';
  retryTimer = setTimeout(() => connect(roomCode, true), delay);
}

function connect(code, isRetry = false) {
  clearTimeout(retryTimer);
  if (!isRetry) { retries = 0; wasOpen = false; }
  roomCode = code;
  if (peer) try { peer.destroy(); } catch {}

  $('c-badge').textContent = isRetry ? 'RETRYING...' : 'CONNECTING...';
  peer = new window.Peer(window.PEER_OPTS || {});

  peer.on('open', () => {
    conn = peer.connect(`turborace-${code}`, { metadata: { cid, profile }, reliable: true });
    conn.on('open', () => {
      wasOpen = true;
      retries = 0;
      lastPongAt = Date.now();
      requestWake();
      tx({ type: 'profile_update', profile });
    });

    conn.on('data', d => {
      if (!d || typeof d !== 'object') return;
      if (d.type === 'pong') {
        lastPongAt = Date.now();
        return;
      }
      if (d.type === 'room_full') {
        wasOpen = false;
        $('c-gm-bar').classList.add('hidden');
        $('c-gm-lib').classList.add('hidden');
        $('c-badge').textContent = 'ROOM FULL';
        showView('join');
      } else if (d.type === 'kicked') {
        wasOpen = false;
        unmountGameController();
        $('c-gm-bar').classList.add('hidden');
        $('c-gm-lib').classList.add('hidden');
        $('c-badge').textContent = 'DISCONNECTED';
        showView('join');
      } else if (d.type === 'platform_state') {
        syncUI(d);
      } else if (d.type === 'game_invite') {
        vibe([30, 30, 60]);
      } else if (activeAdapter && activeAdapter.onServerMessage) {
        activeAdapter.onServerMessage(d);
      }
    });

    conn.on('close', () => {
      if (wasOpen && retries < 8) {
        scheduleRetry();
      } else {
        $('c-badge').textContent = 'DISCONNECTED';
        showView('join');
      }
    });
  });

  peer.on('error', e => {
    if (wasOpen && retries < 8) {
      scheduleRetry();
    } else {
      $('c-badge').textContent = e.type === 'peer-unavailable' ? 'NO ROOM' : 'ERROR';
      showView('join');
    }
  });
}

// Bindings
$('c-btn-join').onclick = () => {
  const code = $('c-room-input').value.trim();
  if (!/^\d{4}$/.test(code)) { $('c-badge').textContent = '4-DIGIT CODE'; return; }
  connect(code, false);
};

$('c-btn-edit-prof-pre').onclick = () => { renderProfileEditor(); showView('profile'); };
$('c-btn-profile').onclick = () => { renderProfileEditor(); showView('profile'); };
$('c-btn-save-prof').onclick = () => {
  profile.name = ($('c-prof-name').value || '').trim().slice(0, 14) || 'Player';
  storage.set('trp_profile', profile);
  tx({ type: 'profile_update', profile });
  if (conn && conn.open) showView(hostScreen === 'gameplay' || hostScreen === 'setup' || hostScreen === 'pause' ? 'game' : 'lobby');
  else showView('join');
};

$('c-inv-accept').onclick = () => { vibe(20); tx({ type: 'invite_response', accepted: true }); showView('lobby'); };
$('c-inv-decline').onclick = () => { tx({ type: 'invite_response', accepted: false }); showView('lobby'); };

$('c-btn-pause').onclick = () => tx({ type: 'pause_request' });
$('c-btn-leave').onclick = () => { tx({ type: 'leave_match' }); showView('join'); };
$('c-btn-full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {}
  $('c-btn-full').innerHTML = iconSvg(document.fullscreenElement ? 'minimize' : 'expand', 'g-ico', 15);
};

$('c-gm-invite').onclick = () => tx({ type: 'gm_command', command: 'select_game', gameId: $('c-gm-game').value });
$('c-gm-proceed').onclick = () => tx({ type: 'gm_command', command: 'confirm_proceed' });
$('c-gm-start').onclick = () => tx({ type: 'gm_command', command: 'start_match' });
$('c-gm-lib').onclick = () => tx({ type: 'gm_command', command: 'return_library' });

// Heartbeat + fast tab-resume recovery
setInterval(() => {
  if (conn && conn.open) {
    tx({ type: 'ping', t: Date.now() });
  } else if (wasOpen && roomCode && retries < 8 && !retryTimer) {
    scheduleRetry();
  }
}, 2000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  requestWake();
  if (conn && conn.open) {
    tx({ type: 'ping', t: Date.now() });
    if (Date.now() - lastPongAt > 6000 && roomCode) connect(roomCode, true);
  } else if (wasOpen && roomCode) {
    connect(roomCode, true);
  }
});

// Auto-join from URL ?room=XXXX
const qRoom = new URLSearchParams(location.search).get('room');
if (qRoom) {
  $('c-room-input').value = qRoom;
  connect(qRoom, false);
}
