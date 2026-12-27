import { Chess } from '../../../vendor/chess/chess.js';

const UNICODE = {
  wp: '♙', wr: '♖', wn: '♘', wb: '♗', wq: '♕', wk: '♔',
  bp: '♟', br: '♜', bn: '♞', bb: '♝', bq: '♛', bk: '♚'
};
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

export default class RajaNiRaniController {
  constructor(api) {
    this.api = api;
    this.root = null;
    this.chess = new Chess();
    this.selected = null;
    this.legalTargets = [];
    this.myColor = 'w';
    this.isSoloSamePlayer = false;
    this.lastMove = null;
    this.pendingPromo = null;
    this.inCheck = false;
    this.ready = Boolean(api.player?.ready);
  }

  _canActNow() {
    return this.isSoloSamePlayer || this.chess.turn() === this.myColor;
  }

  mount(container) {
    this.root = container;
    container.innerHTML = `
      <div class="chess-ctrl-wrap">
        <div class="trc-subbar" style="width:100%">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span id="ch-side" class="chess-side-pill white">♔ YOU: WHITE</span>
            <span id="ch-status" style="color:#facc15">White to move</span>
          </div>
          <button type="button" class="c-pill ${this.ready ? 'on' : ''}" id="ch-ready">${this.ready ? 'READY' : 'TAP READY'}</button>
        </div>
        <div id="ch-board" class="chess-mini-board"></div>
        <div id="ch-promo" class="hidden" style="display:flex;gap:8px;background:#0f172a;padding:8px 12px;border-radius:10px;border:2px solid #facc15">
          <span style="font-size:12px;font-weight:800;align-self:center">PROMOTE:</span>
          <button type="button" class="c-pill on" data-pro="q">♕ Q</button>
          <button type="button" class="c-pill on" data-pro="r">♖ R</button>
          <button type="button" class="c-pill on" data-pro="b">♗ B</button>
          <button type="button" class="c-pill on" data-pro="n">♘ N</button>
        </div>
      </div>
    `;

    const rBtn = container.querySelector('#ch-ready');
    rBtn.onclick = () => {
      this.ready = !this.ready;
      this.api.setReady(this.ready);
      rBtn.classList.toggle('on', this.ready);
      rBtn.textContent = this.ready ? 'READY' : 'TAP READY';
    };

    container.querySelectorAll('[data-pro]').forEach(b => {
      b.onclick = () => {
        if (!this.pendingPromo || !this._canActNow()) return;
        this.api.sendAction({
          type: 'move',
          from: this.pendingPromo.from,
          to: this.pendingPromo.to,
          promotion: b.dataset.pro
        });
        this.pendingPromo = null;
        container.querySelector('#ch-promo').classList.add('hidden');
      };
    });

    this._renderHeader();
    this._renderBoard();
  }

  _renderHeader() {
    const sideEl = this.root?.querySelector('#ch-side');
    if (sideEl) {
      const isBlack = this.myColor === 'b' && !this.isSoloSamePlayer;
      sideEl.classList.toggle('white', !isBlack);
      sideEl.classList.toggle('black', isBlack);
      sideEl.textContent = this.isSoloSamePlayer
        ? '♔♚ BOTH SIDES (SOLO)'
        : isBlack ? '♚ YOU: BLACK' : '♔ YOU: WHITE';
    }
    const st = this.root?.querySelector('#ch-status');
    if (st) {
      const turnName = this.chess.turn() === 'w' ? 'White' : 'Black';
      const myTurn = this._canActNow();
      st.style.color = this.inCheck ? '#ef4444' : myTurn ? '#4ade80' : '#94a3b8';
      st.textContent = `${turnName}'s turn${myTurn ? ' • YOUR TURN' : ' • WAIT'}${this.inCheck ? ' • CHECK!' : ''}`;
    }
  }

  _renderBoard() {
    const boardEl = this.root?.querySelector('#ch-board');
    if (!boardEl) return;
    const myTurn = this._canActNow();
    boardEl.classList.toggle('my-turn', myTurn);
    boardEl.classList.toggle('opp-turn', !myTurn);

    const b = this.chess.board();
    const flip = this.myColor === 'b' && !this.isSoloSamePlayer;
    let html = '';
    for (let ri = 0; ri < 8; ri++) {
      const r = flip ? 7 - ri : ri;
      for (let ci = 0; ci < 8; ci++) {
        const c = flip ? 7 - ci : ci;
        const sq = FILES[c] + (8 - r);
        const piece = b[r][c];
        const isLight = (r + c) % 2 === 0;
        const isSel = this.selected === sq;
        const isLegal = this.legalTargets.includes(sq);
        const isLegalCap = isLegal && Boolean(piece);
        const isLast = this.lastMove && (this.lastMove.from === sq || this.lastMove.to === sq);
        const sym = piece ? UNICODE[piece.color + piece.type] : '';
        const pCls = piece ? (piece.color === 'w' ? 'p-white' : 'p-black') : '';
        const ownPiece = piece && (this.isSoloSamePlayer ? piece.color === this.chess.turn() : piece.color === this.myColor);
        const locked = (!myTurn || (!isLegal && !ownPiece)) ? 'locked' : '';
        const label = `${sq}${piece ? ' ' + (piece.color === 'w' ? 'white' : 'black') + ' ' + piece.type : ''}`;
        html += `<button type="button" class="c-sq ${isLight ? 'light' : 'dark'} ${pCls} ${isSel ? 'sel' : ''} ${isLast && !isSel ? 'last' : ''} ${isLegal ? 'legal' : ''} ${isLegalCap ? 'legal-cap' : ''} ${locked}" data-sq="${sq}" aria-label="${label}">${sym}</button>`;
      }
    }
    boardEl.innerHTML = html;

    boardEl.querySelectorAll('.c-sq').forEach(el => {
      el.onclick = () => this._onSquareTap(el.dataset.sq);
    });
  }

  _onSquareTap(sq) {
    // Strict turn & side lock: White can ONLY click/move White pieces on White's turn,
    // and Black can ONLY click/move Black pieces on Black's turn (unless solo same-player).
    if (!this._canActNow()) {
      this.selected = null;
      this.legalTargets = [];
      return;
    }

    if (this.selected && this.legalTargets.includes(sq)) {
      const moves = this.chess.moves({ square: this.selected, verbose: true }).filter(m => m.to === sq);
      const isPromo = moves.some(m => m.flags.includes('p'));
      if (isPromo) {
        this.pendingPromo = { from: this.selected, to: sq };
        this.root?.querySelector('#ch-promo')?.classList.remove('hidden');
        return;
      }
      this.api.vibrate(15);
      this.api.sendAction({ type: 'move', from: this.selected, to: sq, promotion: 'q' });
      this.selected = null;
      this.legalTargets = [];
      this._renderBoard();
      return;
    }

    const piece = this.chess.get(sq);
    const turn = this.chess.turn();
    const isMyPiece = piece && piece.color === turn && (this.isSoloSamePlayer || piece.color === this.myColor);
    if (isMyPiece) {
      this.selected = sq;
      this.legalTargets = this.chess.moves({ square: sq, verbose: true }).map(m => m.to);
    } else {
      this.selected = null;
      this.legalTargets = [];
    }
    this._renderBoard();
  }

  onServerMessage(msg) {
    if (msg.type === 'chess_state') {
      const prevFen = this.chess.fen();
      const prevColor = this.myColor;
      const prevSolo = this.isSoloSamePlayer;
      const myId = this.api.player?.id;
      const nextSolo = Boolean(msg.whiteId && msg.whiteId === msg.blackId);
      const nextColor = (!nextSolo && msg.blackId === myId && msg.whiteId !== myId) ? 'b' : 'w';
      const changed = msg.fen !== prevFen || nextColor !== prevColor || nextSolo !== prevSolo || Boolean(msg.inCheck) !== this.inCheck;

      this.myColor = nextColor;
      this.isSoloSamePlayer = nextSolo;
      this.inCheck = Boolean(msg.inCheck);

      if (changed) {
        try { this.chess.load(msg.fen); } catch {}
        this.lastMove = msg.lastMove || null;
        this.selected = null;
        this.legalTargets = [];
        this._renderHeader();
        this._renderBoard();
      } else {
        this._renderHeader();
      }
    }
  }

  destroy() {
    if (this.root) this.root.innerHTML = '';
  }
}
