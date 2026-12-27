import { EventEmitter } from '../utils/helpers.js';

export class ConnectionManager extends EventEmitter {
  constructor() {
    super();
    this.peer = null;
    this.roomCode = '';
    this.connections = new Map(); // playerId -> { conn, heartbeatTimer }
  }

  startHost() {
    this.destroy();
    this.roomCode = String(1000 + Math.floor(Math.random() * 9000));
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.emit('error', { type: 'network', message: 'No internet connection' });
      return;
    }
    const PeerCtor = window.Peer;
    if (!PeerCtor) {
      this.emit('error', { type: 'missing-peerjs', message: 'PeerJS library not loaded' });
      return;
    }

    const peerId = `turborace-${this.roomCode}`;
    try {
      this.peer = new PeerCtor(peerId, window.PEER_OPTS || {});
    } catch (err) {
      this.emit('error', { type: 'network', message: err?.message || 'Unable to start online room' });
      return;
    }

    this.peer.on('open', () => {
      const controllerUrl = new URL(`controller.html?room=${this.roomCode}`, window.location.href).href;
      this.emit('room-ready', {
        roomCode: this.roomCode,
        controllerUrl
      });
    });

    this.peer.on('error', err => {
      if (err.type === 'unavailable-id') {
        this.startHost();
        return;
      }
      this.emit('error', err);
    });

    this.peer.on('disconnected', () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.emit('error', { type: 'network', message: 'No internet connection' });
        return;
      }
      if (this.peer && !this.peer.destroyed) {
        try { this.peer.reconnect(); } catch {}
      }
    });

    this.peer.on('connection', conn => {
      this._handleIncomingConnection(conn);
    });
  }

  _handleIncomingConnection(conn) {
    const cid = conn.metadata && conn.metadata.cid ? String(conn.metadata.cid) : `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const profile = (conn.metadata && conn.metadata.profile) || {};
    let closed = false;
    let lastSeen = Date.now();

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(iv);
      const entry = this.connections.get(cid);
      if (entry && entry.conn === conn) {
        this.connections.delete(cid);
        this.emit('client-disconnected', { id: cid, conn });
      }
    };

    const iv = setInterval(() => {
      if (Date.now() - lastSeen > 6500) {
        cleanup();
        try { conn.close(); } catch {}
      }
    }, 1500);

    conn.on('open', () => {
      lastSeen = Date.now();
      this.connections.set(cid, { conn, iv });
      this.emit('client-connected', { id: cid, conn, profile });
    });

    conn.on('data', data => {
      lastSeen = Date.now();
      if (!data || typeof data !== 'object') return;
      if (data.type === 'ping') {
        this.sendTo(cid, { type: 'pong', t: data.t });
        return;
      }
      this.emit('client-message', { id: cid, data, conn });
    });

    conn.on('close', cleanup);
    conn.on('error', cleanup);
  }

  sendTo(playerId, payload, volatile = false) {
    const entry = this.connections.get(playerId);
    if (entry && entry.conn && entry.conn.open) {
      if (volatile && entry.conn.dataChannel && entry.conn.dataChannel.bufferedAmount > 32768) {
        return false;
      }
      try {
        entry.conn.send(payload);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  broadcast(payload) {
    for (const [id, entry] of this.connections.entries()) {
      if (entry.conn && entry.conn.open) {
        try {
          entry.conn.send(payload);
        } catch {
          // ignore
        }
      }
    }
  }

  generateQR(containerEl, url) {
    if (!containerEl || !window.qrcode) return;
    const q = window.qrcode(0, 'M');
    q.addData(url);
    q.make();
    containerEl.innerHTML = q.createSvgTag({ scalable: true });
  }

  destroy() {
    for (const { conn, iv } of this.connections.values()) {
      clearInterval(iv);
      try { conn.close(); } catch {}
    }
    this.connections.clear();
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
  }
}
