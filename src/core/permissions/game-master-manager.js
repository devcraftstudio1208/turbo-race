import { EventEmitter } from '../utils/helpers.js';

export class GameMasterManager extends EventEmitter {
  constructor(playerManager) {
    super();
    this.players = playerManager;
    this.gameMasterId = null;

    this.players.on('joined', () => this.ensureGameMaster());
    this.players.on('left', (p) => {
      if (p.id === this.gameMasterId) {
        this.gameMasterId = null;
        this.ensureGameMaster();
      }
    });
    this.players.on('updated', () => this.ensureGameMaster());
  }

  getGameMasterId() {
    return this.gameMasterId;
  }

  isGameMaster(playerId) {
    return Boolean(playerId && playerId === this.gameMasterId);
  }

  ensureGameMaster() {
    const current = this.gameMasterId ? this.players.getById(this.gameMasterId) : null;
    if (current && current.connected) {
      // If current GM is keyboard-only and a phone player connected, promote phone player
      if (current.isKeyboard) {
        const phone = this.players.getConnected().find(p => !p.isKeyboard);
        if (phone) {
          this.gameMasterId = phone.id;
          this.emit('changed', this.gameMasterId);
        }
      }
      return this.gameMasterId;
    }

    // Prefer first connected smartphone player, fallback to any connected player
    const connected = this.players.getConnected();
    const next = connected.find(p => !p.isKeyboard) || connected[0] || null;
    const nextId = next ? next.id : null;

    if (nextId !== this.gameMasterId) {
      this.gameMasterId = nextId;
      this.emit('changed', this.gameMasterId);
    }
    return this.gameMasterId;
  }

  transfer(fromPlayerId, toPlayerId) {
    if (!this.isGameMaster(fromPlayerId)) return false;
    const target = this.players.getById(toPlayerId);
    if (!target || !target.connected || target.isKeyboard) return false;
    this.gameMasterId = target.id;
    this.emit('changed', this.gameMasterId);
    return true;
  }

  validateCommand(playerId, command) {
    const privileged = new Set([
      'select_game',
      'configure_game',
      'send_invites',
      'start_match',
      'kick_player',
      'transfer_gm',
      'return_library',
      'rematch'
    ]);
    if (privileged.has(command)) {
      return this.isGameMaster(playerId);
    }
    return Boolean(this.players.getById(playerId));
  }
}
