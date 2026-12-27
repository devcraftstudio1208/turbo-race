export class EventEmitter {
  constructor() {
    this._listeners = new Map();
  }

  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this.off(event, fn);
  }

  off(event, fn) {
    const set = this._listeners.get(event);
    if (set) set.delete(fn);
  }

  emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[EventEmitter:${event}]`, err);
      }
    }
  }

  clear() {
    this._listeners.clear();
  }
}

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function ord(r) {
  if (r === 1) return 'ST';
  if (r === 2) return 'ND';
  if (r === 3) return 'RD';
  return 'TH';
}

export function fmtTime(s) {
  if (!Number.isFinite(s) || s <= 0) return '--.-';
  const m = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return m > 0 ? `${m}:${rem}` : `${rem}s`;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}

export const PLAYER_COLORS = [
  '#ef4444', // Red
  '#3b82f6', // Blue
  '#facc15', // Yellow
  '#22c55e', // Green
  '#a855f7', // Purple
  '#f97316', // Orange
  '#06b6d4', // Cyan
  '#ec4899'  // Pink
];

export const AVATARS = [
  { id: 'racer', label: 'Racer', emoji: '🏎️', bg: '#1e3a8a' },
  { id: 'crown', label: 'Royal', emoji: '👑', bg: '#78350f' },
  { id: 'ninja', label: 'Ninja', emoji: '🥷', bg: '#312e81' },
  { id: 'tiger', label: 'Tiger', emoji: '🐯', bg: '#7c2d12' },
  { id: 'astro', label: 'Astro', emoji: '🧑‍🚀', bg: '#1e293b' },
  { id: 'robot', label: 'Bot', emoji: '🤖', bg: '#064e3b' },
  { id: 'dragon', label: 'Dragon', emoji: '🐉', bg: '#7f1d1d' },
  { id: 'falcon', label: 'Falcon', emoji: '🦅', bg: '#0f172a' }
];

export function getAvatar(id) {
  return AVATARS.find(a => a.id === id) || AVATARS[0];
}
