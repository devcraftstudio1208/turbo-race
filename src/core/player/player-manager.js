import { EventEmitter, PLAYER_COLORS, AVATARS } from '../utils/helpers.js';

export const MAX_PLAYERS = 8;
export const RECONNECT_GRACE_MS = 20000;

export class PlayerManager extends EventEmitter {
  constructor() {
    super();
    this.slots = Array(MAX_PLAYERS).fill(null);
  }

  getAll() {
    return this.slots.filter(Boolean);
  }

  getConnected() {
    return this.slots.filter(p => p && p.connected);
  }

  getById(id) {
    return this.slots.find(p => p && p.id === id) || null;
  }

  getBySlot(slot) {
    return this.slots[slot] || null;
  }

  count() {
    return this.getAll().length;
  }

  _pickUniqueColor(preferredColor, ignoreId = null) {
    const used = new Set(
      this.slots
        .filter(p => p && p.id !== ignoreId && p.color)
        .map(p => String(p.color).toLowerCase())
    );
    const pref = typeof preferredColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(preferredColor)
      ? preferredColor
      : null;
    if (pref && !used.has(pref.toLowerCase())) return pref;
    const free = PLAYER_COLORS.find(c => !used.has(c.toLowerCase()));
    return free || pref || PLAYER_COLORS[0];
  }

  addOrRestore({ id, conn = null, isKeyboard = false, profile = {} }) {
    // 1. Check existing player by stable cid for reconnection / duplicate prevention
    const existing = id ? this.getById(id) : null;
    if (existing) {
      if (existing.conn && existing.conn !== conn) {
        try { existing.conn.close(); } catch {}
      }
      existing.conn = conn;
      existing.connected = true;
      existing.disconnectedAt = 0;
      existing.lastSeen = Date.now();
      if (profile.name) existing.name = this._sanitizeName(profile.name, existing.slot);
      if (profile.avatar) existing.avatar = profile.avatar;
      if (profile.color) existing.color = this._pickUniqueColor(profile.color, existing.id);
      this.emit('updated', existing);
      this.emit('changed', this.getAll());
      return { player: existing, restored: true };
    }

    // 2. Find open slot with guaranteed unique player color
    const slot = this.slots.findIndex(s => !s);
    if (slot < 0) return { player: null, full: true };

    const defaultColor = PLAYER_COLORS[slot % PLAYER_COLORS.length];
    const defaultAvatar = AVATARS[slot % AVATARS.length].id;
    const uniqueColor = this._pickUniqueColor(profile.color || defaultColor, null);

    const player = {
      id: id || `kb_${slot}`,
      slot,
      conn,
      isKeyboard: Boolean(isKeyboard),
      connected: true,
      disconnectedAt: 0,
      lastSeen: Date.now(),
      name: this._sanitizeName(profile.name, slot),
      avatar: profile.avatar || defaultAvatar,
      color: uniqueColor,
      ready: Boolean(isKeyboard),
      inviteStatus: 'none', // none | pending | accepted | declined
      team: slot % 2 === 0 ? 'A' : 'B',
      gameData: {}
    };

    this.slots[slot] = player;
    this.emit('joined', player);
    this.emit('changed', this.getAll());
    return { player, restored: false };
  }

  updateProfile(id, profile = {}) {
    const p = this.getById(id);
    if (!p) return null;
    if (typeof profile.name === 'string') p.name = this._sanitizeName(profile.name, p.slot);
    if (typeof profile.avatar === 'string' && AVATARS.some(a => a.id === profile.avatar)) {
      p.avatar = profile.avatar;
    }
    if (typeof profile.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(profile.color)) {
      p.color = this._pickUniqueColor(profile.color, p.id);
    }
    this.emit('updated', p);
    this.emit('changed', this.getAll());
    return p;
  }

  markDisconnected(id) {
    const p = this.getById(id);
    if (!p) return;
    p.conn = null;
    p.connected = false;
    p.disconnectedAt = Date.now();
    this.emit('disconnected', p);
    this.emit('changed', this.getAll());
  }

  remove(id) {
    const p = this.getById(id);
    if (!p) return null;
    if (p.conn) {
      try { p.conn.close(); } catch {}
    }
    this.slots[p.slot] = null;
    this.emit('left', p);
    this.emit('changed', this.getAll());
    return p;
  }

  pruneExpired(now = Date.now()) {
    const expired = [];
    for (const p of this.slots) {
      if (p && !p.connected && p.disconnectedAt && now - p.disconnectedAt >= RECONNECT_GRACE_MS) {
        expired.push(p.id);
      }
    }
    for (const id of expired) {
      this.remove(id);
    }
    return expired;
  }

  resetInvites() {
    for (const p of this.slots) {
      if (p) p.inviteStatus = 'none';
    }
    this.emit('changed', this.getAll());
  }

  resetReady() {
    for (const p of this.slots) {
      if (p) p.ready = p.isKeyboard;
    }
    this.emit('changed', this.getAll());
  }

  serializeList(gameMasterId) {
    return this.getAll().map(p => ({
      id: p.id,
      slot: p.slot,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      isKeyboard: p.isKeyboard,
      connected: p.connected,
      disconnectedAt: p.disconnectedAt,
      ready: p.ready,
      inviteStatus: p.inviteStatus,
      team: p.team,
      isGameMaster: p.id === gameMasterId
    }));
  }

  _sanitizeName(raw, slot) {
    const clean = String(raw || '').replace(/[^\w\s-]/g, '').trim().slice(0, 14);
    return clean || `Player ${slot + 1}`;
  }
}
