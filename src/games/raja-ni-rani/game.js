import { BaseGame } from '../shared/base-game.js';
import { Chess } from '../../../vendor/chess/chess.js';
import { disposeObject, createProceduralTexture } from '../../core/utils/three-helpers.js';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const CHESS_GLB_PATH = 'public/models/chess/travel-chess-set.glb';
const CHESS_GLB_SCALE = 1.25 / 0.032; // Exact 0.032m square grid -> 1.25 world units (39.0625)
const CHESS_GLB_PIECES = {
  wp: 'White_Pawn_1', wr: 'White_Rook_1', wn: 'White_Knight_1',
  wb: 'White_Bishop_1', wq: 'White_Queen', wk: 'White_King',
  bp: 'Black_Pawn_1', br: 'Black_Rook_1', bn: 'Black_Knight_1',
  bb: 'Black_Bishop_1', bq: 'Black_Queen', bk: 'Black_King'
};

export default class RajaNiRaniGame extends BaseGame {
  constructor(manifest) {
    super(manifest);
    this.chess = new Chess();
    this.scene = null;
    this.camera = null;
    this.boardGroup = null;
    this.procBoardGroup = null;
    this.glbBoardBase = null;
    this.hitGroup = null;
    this.glbPieces = new Map();
    this.tableMesh = null;
    this.piecesGroup = null;
    this.highlightsGroup = null;
    this.whiteId = null;
    this.blackId = null;
    this.whiteTime = 600;
    this.blackTime = 600;
    this.lastMove = null;
    this.selectedSq = null;
    this.legalTargets = [];
    this.boardTargetRotY = 0;
    this.moveAnim = null;
    this.aiTimer = null;
    this._syncIv = null;
    this._onPointerDown = null;
  }

  async initialize(context) {
    await super.initialize(context);
    const { THREE } = context;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1020);
    this.scene.add(new THREE.HemisphereLight(0xfffbeb, 0x1e293b, 1.4));

    const sun = new THREE.DirectionalLight(0xfff7ed, 1.9);
    sun.position.set(12, 24, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.72);
    rim.position.set(-14, 12, -14);
    this.scene.add(rim);

    // Royal tabletop backdrop plane beneath board
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85, metalness: 0.1 })
    );
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.98;
    table.receiveShadow = true;
    this.tableMesh = table;
    this.scene.add(table);

    this.camera = new THREE.PerspectiveCamera(40, context.width / context.height, 0.5, 120);
    this.camera.position.set(0, 15.2, 12.6);
    this.camera.lookAt(0, 0, 0);

    this._buildBoard();
    this._bindPointer();
  }

  async loadAssets() {
    if (typeof window === 'undefined' || !this.ctx?.THREE || !this.boardGroup) return;
    if (this.glbBoardBase) return;
    try {
      const { THREE } = this.ctx;
      const { GLTFLoader } = await import('../../../vendor/three/GLTFLoader.js');
      const loader = new GLTFLoader();
      const gltf = await new Promise((resolve, reject) => {
        loader.load(CHESS_GLB_PATH, resolve, undefined, reject);
      });
      const root = gltf.scene;

      // Extract unique multi-primitive piece prototypes (clonable for promotions/captures)
      for (const [key, nodeName] of Object.entries(CHESS_GLB_PIECES)) {
        const node = root.getObjectByName(nodeName);
        if (!node) continue;
        const proto = node.clone(true);
        proto.position.set(0, 0, 0);
        proto.rotation.set(0, 0, 0);
        proto.traverse(c => {
          if (c.isMesh) {
            c.castShadow = true;
            c.receiveShadow = true;
          }
        });
        this.glbPieces.set(key, proto);
      }

      // Build folding wooden board base from Half_Left + Half_Right (keeping all 5 primitives, stripping child piece nodes)
      const base = new THREE.Group();
      base.scale.setScalar(CHESS_GLB_SCALE);
      base.position.y = 0.08; // Local Y=0 of both halves is the exact playing surface
      for (const halfName of ['Half_Left', 'Half_Right']) {
        const half = root.getObjectByName(halfName);
        if (!half) continue;
        const halfGroup = new THREE.Group();
        halfGroup.position.set(half.position.x, 0, half.position.z);
        for (const child of half.children) {
          if (/^(White|Black)_/.test(child.name || '')) continue;
          const part = child.clone(true);
          part.traverse(c => {
            if (c.isMesh) {
              c.castShadow = true;
              c.receiveShadow = true;
            }
          });
          halfGroup.add(part);
        }
        if (half.isMesh) {
          const ownMesh = new THREE.Mesh(half.geometry, half.material);
          ownMesh.receiveShadow = true;
          ownMesh.castShadow = true;
          halfGroup.add(ownMesh);
        }
        base.add(halfGroup);
      }

      if (base.children.length > 0 && this.glbPieces.size === 12) {
        this.glbBoardBase = base;
        this.boardGroup.add(base);
        if (this.procBoardGroup) this.procBoardGroup.visible = false;
        this._syncPieces3D();
      }
    } catch (err) {
      console.warn('[raja-ni-rani] Could not load travel-chess-set.glb, keeping procedural board:', err);
    }
  }

  _bindPointer() {
    const { THREE } = this.ctx;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const glCanvas = this.ctx.renderer?.domElement;
    if (!glCanvas || typeof window === 'undefined') return;

    this._onPointerDown = e => {
      if (!this.running || this.paused || this.chess.isGameOver()) return;
      if (e.target !== glCanvas) return;
      const turn = this.chess.turn();
      if (turn === 'b' && this.blackId === 'ai_black') return;

      const rect = glCanvas.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, this.camera);

      const hits = raycaster.intersectObjects(this.boardGroup.children, true);
      const sqHit = hits.find(h => h.object?.userData?.sq);
      if (!sqHit) return;
      this._handleSquareClick(sqHit.object.userData.sq);
    };
    window.addEventListener('pointerdown', this._onPointerDown);
  }

  _handleSquareClick(sq) {
    const turn = this.chess.turn();
    const activeId = turn === 'w' ? this.whiteId : this.blackId;

    if (this.selectedSq && this.legalTargets.includes(sq)) {
      const from = this.selectedSq;
      this.selectedSq = null;
      this.legalTargets = [];
      this.handleAction(activeId, { type: 'move', from, to: sq, promotion: 'q' });
      return;
    }

    const piece = this.chess.get(sq);
    if (piece && piece.color === turn) {
      this.selectedSq = sq;
      this.legalTargets = this.chess.moves({ square: sq, verbose: true }).map(m => m.to);
    } else {
      this.selectedSq = null;
      this.legalTargets = [];
    }
    this._syncPieces3D();
  }

  _buildBoard() {
    const { THREE } = this.ctx;
    this.boardGroup = new THREE.Group();

    // Procedural fallback board (hidden automatically once travel-chess-set.glb loads)
    this.procBoardGroup = new THREE.Group();
    const woodTex = createProceduralTexture(THREE, 'wood', { repeat: [2, 2] });
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(11.8, 0.72, 11.8),
      new THREE.MeshStandardMaterial({ map: woodTex, color: 0x7c4a24, roughness: 0.42, metalness: 0.08 })
    );
    frame.position.y = -0.4;
    frame.receiveShadow = true;
    frame.castShadow = true;
    this.procBoardGroup.add(frame);

    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: 0.85, roughness: 0.25 });
    for (const [bw, bd, bx, bz] of [
      [10.28, 0.14, 0, -5.08], [10.28, 0.14, 0, 5.08],
      [0.14, 10.28, -5.08, 0], [0.14, 10.28, 5.08, 0]
    ]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.18, bd), brassMat);
      strip.position.set(bx, 0.0, bz);
      this.procBoardGroup.add(strip);
    }

    const lightTex = createProceduralTexture(THREE, 'marble', { base: '#f8fafc' });
    const darkTex = createProceduralTexture(THREE, 'marble', { base: '#273449' });
    const sqGeo = new THREE.BoxGeometry(1.25, 0.16, 1.25);

    // Always-present invisible raycast hit squares matching a1..h8 on the exact playing plane
    this.hitGroup = new THREE.Group();
    const hitGeo = new THREE.PlaneGeometry(1.25, 1.25);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const isLight = (r + c) % 2 === 0;
        const sqName = FILES[c] + (8 - r);
        const px = (c - 3.5) * 1.25;
        const pz = (r - 3.5) * 1.25;

        const sq = new THREE.Mesh(
          sqGeo,
          new THREE.MeshStandardMaterial({
            map: isLight ? lightTex : darkTex,
            roughness: 0.3,
            metalness: 0.06
          })
        );
        sq.position.set(px, 0, pz);
        sq.userData.sq = sqName;
        sq.receiveShadow = true;
        this.procBoardGroup.add(sq);

        const hit = new THREE.Mesh(hitGeo, hitMat);
        hit.rotation.x = -Math.PI / 2;
        hit.position.set(px, 0.085, pz);
        hit.userData.sq = sqName;
        this.hitGroup.add(hit);
      }
    }

    this.highlightsGroup = new THREE.Group();
    this.piecesGroup = new THREE.Group();
    this.boardGroup.add(this.procBoardGroup, this.hitGroup, this.highlightsGroup, this.piecesGroup);
    this.scene.add(this.boardGroup);
  }

  _sqToXZ(sq) {
    const c = FILES.indexOf(sq[0]);
    const r = 8 - parseInt(sq[1], 10);
    return [(c - 3.5) * 1.25, (r - 3.5) * 1.25];
  }

  _lathe(pts) {
    const { THREE } = this.ctx;
    const v2 = pts.map(([r, y]) => new THREE.Vector2(r, y));
    return new THREE.LatheGeometry(v2, 28);
  }

  _buildStauntonPiece(type, color) {
    const { THREE } = this.ctx;
    const g = new THREE.Group();
    const isWhite = color === 'w';
    const mat = new THREE.MeshStandardMaterial({
      color: isWhite ? 0xf8f4e8 : 0x1e293b,
      roughness: isWhite ? 0.2 : 0.24,
      metalness: isWhite ? 0.04 : 0.22
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: isWhite ? 0xd4af37 : 0x94a3b8,
      roughness: 0.22,
      metalness: 0.78
    });

    const addMesh = (geo, m = mat, y = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.y = y;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };

    if (type === 'p') {
      addMesh(this._lathe([
        [0, 0], [0.40, 0], [0.40, 0.12], [0.32, 0.20], [0.22, 0.32],
        [0.14, 0.65], [0.24, 0.72], [0.14, 0.78], [0, 0.78]
      ]));
      addMesh(new THREE.SphereGeometry(0.22, 18, 14), mat, 0.94);
    } else if (type === 'r') {
      addMesh(this._lathe([
        [0, 0], [0.43, 0], [0.43, 0.14], [0.34, 0.24], [0.25, 0.36],
        [0.22, 0.86], [0.32, 0.96], [0.32, 1.12], [0.22, 1.12], [0.22, 1.0], [0, 1.0]
      ]));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.14), mat);
        merlon.position.set(Math.cos(a) * 0.26, 1.18, Math.sin(a) * 0.26);
        merlon.rotation.y = -a;
        merlon.castShadow = true;
        g.add(merlon);
      }
    } else if (type === 'n') {
      // Staunton turned base + sculpted horse head profile
      addMesh(this._lathe([[0, 0], [0.43, 0], [0.43, 0.14], [0.34, 0.26], [0.28, 0.34], [0, 0.34]]));
      const shape = new THREE.Shape();
      shape.moveTo(-0.22, 0.32);
      shape.lineTo(0.24, 0.32);
      shape.lineTo(0.26, 0.65);
      shape.lineTo(0.16, 0.92);
      shape.lineTo(0.36, 1.02);
      shape.lineTo(0.32, 1.18);
      shape.lineTo(0.10, 1.28);
      shape.lineTo(0.06, 1.42);
      shape.lineTo(-0.06, 1.32);
      shape.lineTo(-0.22, 1.16);
      shape.lineTo(-0.28, 0.80);
      shape.closePath();
      const headGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.24, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2
      });
      headGeo.translate(0, 0, -0.12);
      headGeo.rotateY(Math.PI / 2);
      addMesh(headGeo);
    } else if (type === 'b') {
      addMesh(this._lathe([
        [0, 0], [0.43, 0], [0.43, 0.14], [0.34, 0.24], [0.22, 0.36],
        [0.14, 0.88], [0.25, 0.95], [0.15, 1.02], [0.24, 1.22],
        [0.16, 1.40], [0.05, 1.48], [0, 1.48]
      ]));
      addMesh(new THREE.SphereGeometry(0.08, 12, 10), trimMat, 1.54);
    } else if (type === 'q') {
      addMesh(this._lathe([
        [0, 0], [0.46, 0], [0.46, 0.15], [0.36, 0.26], [0.24, 0.40],
        [0.16, 1.05], [0.29, 1.16], [0.18, 1.24], [0.30, 1.48], [0.18, 1.48], [0, 1.38]
      ]));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), trimMat);
        tip.position.set(Math.cos(a) * 0.26, 1.52, Math.sin(a) * 0.26);
        g.add(tip);
      }
      addMesh(new THREE.SphereGeometry(0.11, 12, 10), trimMat, 1.58);
    } else if (type === 'k') {
      addMesh(this._lathe([
        [0, 0], [0.47, 0], [0.47, 0.16], [0.37, 0.28], [0.25, 0.42],
        [0.17, 1.16], [0.30, 1.28], [0.20, 1.36], [0.28, 1.58], [0, 1.58]
      ]));
      addMesh(new THREE.BoxGeometry(0.10, 0.34, 0.10), trimMat, 1.74);
      addMesh(new THREE.BoxGeometry(0.26, 0.10, 0.10), trimMat, 1.78);
    }

    return g;
  }

  _syncPieces3D() {
    const { THREE } = this.ctx;
    disposeObject(this.piecesGroup);
    this.piecesGroup.clear();
    disposeObject(this.highlightsGroup);
    this.highlightsGroup.clear();

    // Last move highlight
    if (this.lastMove) {
      for (const sq of [this.lastMove.from, this.lastMove.to]) {
        const [x, z] = this._sqToXZ(sq);
        const hl = new THREE.Mesh(
          new THREE.PlaneGeometry(1.18, 1.18),
          new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.35 })
        );
        hl.rotation.x = -Math.PI / 2;
        hl.position.set(x, 0.09, z);
        this.highlightsGroup.add(hl);
      }
    }

    // Selected square & legal move indicators
    if (this.selectedSq) {
      const [sx, sz] = this._sqToXZ(this.selectedSq);
      const selHl = new THREE.Mesh(
        new THREE.PlaneGeometry(1.18, 1.18),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.48 })
      );
      selHl.rotation.x = -Math.PI / 2;
      selHl.position.set(sx, 0.095, sz);
      this.highlightsGroup.add(selHl);

      for (const lsq of this.legalTargets) {
        const [lx, lz] = this._sqToXZ(lsq);
        const occ = this.chess.get(lsq);
        const ind = occ
          ? new THREE.Mesh(
              new THREE.RingGeometry(0.42, 0.56, 20),
              new THREE.MeshBasicMaterial({ color: 0xf97316, side: THREE.DoubleSide })
            )
          : new THREE.Mesh(
              new THREE.CircleGeometry(0.22, 18),
              new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.88 })
            );
        ind.rotation.x = -Math.PI / 2;
        ind.position.set(lx, 0.1, lz);
        this.highlightsGroup.add(ind);
      }
    }

    const board = this.chess.board();
    const inCheck = this.chess.inCheck();
    const turn = this.chess.turn();

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece) continue;
        const glbProto = this.glbPieces.get(piece.color + piece.type);
        let mesh;
        if (glbProto) {
          mesh = glbProto.clone(true);
          mesh.scale.setScalar(CHESS_GLB_SCALE);
          // GLB White pieces face Black via 180deg Y rotation; Black pieces face White at 0deg
          mesh.rotation.y = piece.color === 'w' ? Math.PI : 0;
        } else {
          mesh = this._buildStauntonPiece(piece.type, piece.color);
          if (piece.color === 'b') mesh.rotation.y = Math.PI;
        }
        const px = (c - 3.5) * 1.25;
        const pz = (r - 3.5) * 1.25;
        const sqName = FILES[c] + (8 - r);
        mesh.position.set(px, 0.08, pz);
        mesh.traverse(o => { o.userData.sq = sqName; });
        mesh.userData.sq = sqName;
        this.piecesGroup.add(mesh);

        if (this.moveAnim && this.moveAnim.to === sqName) {
          this.moveAnim.mesh = mesh;
        }

        if (inCheck && piece.type === 'k' && piece.color === turn) {
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.42, 0.58, 24),
            new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(px, 0.1, pz);
          this.highlightsGroup.add(ring);
        }
      }
    }
  }

  preparePlayers(players = []) {
    super.preparePlayers(players);
    this.whiteId = players[0]?.id || null;
    this.blackId = players[1]?.id || (this.settings.aiOpponent ? 'ai_black' : this.whiteId);
  }

  start() {
    super.start();
    this.chess.reset();
    this.lastMove = null;
    this.selectedSq = null;
    this.legalTargets = [];
    this.boardTargetRotY = 0;
    if (this.boardGroup) this.boardGroup.rotation.y = 0;
    const mins = this.settings.timeControlMin || 10;
    this.whiteTime = mins * 60;
    this.blackTime = mins * 60;
    this._syncPieces3D();
    this._broadcastState();
    clearInterval(this._syncIv);
    this._syncIv = setInterval(() => this._broadcastState(), 1500);
  }

  _broadcastState() {
    const turn = this.chess.turn();
    this.ctx.broadcast({
      type: 'chess_state',
      fen: this.chess.fen(),
      turn,
      whiteId: this.whiteId,
      blackId: this.blackId,
      inCheck: this.chess.inCheck(),
      lastMove: this.lastMove,
      history: this.chess.history().slice(-8)
    });
  }

  handleAction(playerId, action) {
    if (!action || action.type !== 'move') return;
    const turn = this.chess.turn();
    const expectedId = turn === 'w' ? this.whiteId : this.blackId;
    if (expectedId !== playerId && !(this.whiteId === this.blackId && playerId === this.whiteId)) {
      return;
    }

    try {
      const move = this.chess.move({
        from: action.from,
        to: action.to,
        promotion: action.promotion || 'q'
      });
      if (!move) return;
      this.lastMove = { from: move.from, to: move.to };
      const [fx, fz] = this._sqToXZ(move.from);
      const [tx, tz] = this._sqToXZ(move.to);
      this.moveAnim = { to: move.to, fx, fz, tx, tz, t: 0, dur: 0.28, mesh: null };
      this.selectedSq = null;
      this.legalTargets = [];
      this.boardTargetRotY = (this.chess.turn() === 'b' && this.blackId !== 'ai_black') ? Math.PI : 0;
      this.ctx.audio.playClick();
      this._syncPieces3D();
      this._broadcastState();

      if (this.chess.isGameOver()) {
        this._concludeChess();
      } else if (this.chess.turn() === 'b' && this.blackId === 'ai_black') {
        clearTimeout(this.aiTimer);
        this.aiTimer = setTimeout(() => this._makeAIMove(), 450);
      }
    } catch {
      // Illegal move ignored
    }
  }

  _makeAIMove() {
    if (!this.running || this.chess.isGameOver()) return;
    const moves = this.chess.moves({ verbose: true });
    if (!moves.length) return;
    const captures = moves.filter(m => m.captured);
    const pick = captures.length
      ? captures[Math.floor(Math.random() * captures.length)]
      : moves[Math.floor(Math.random() * moves.length)];
    const m = this.chess.move(pick);
    if (m) {
      this.lastMove = { from: m.from, to: m.to };
      const [fx, fz] = this._sqToXZ(m.from);
      const [tx, tz] = this._sqToXZ(m.to);
      this.moveAnim = { to: m.to, fx, fz, tx, tz, t: 0, dur: 0.28, mesh: null };
    }
    this.ctx.audio.playClick();
    this._syncPieces3D();
    this._broadcastState();
    if (this.chess.isGameOver()) this._concludeChess();
  }

  _concludeChess() {
    clearInterval(this._syncIv);
    let winnerColor = null;
    let reason = 'Draw';
    if (this.chess.isCheckmate()) {
      winnerColor = this.chess.turn() === 'w' ? 'b' : 'w';
      reason = 'Checkmate!';
    } else if (this.chess.isStalemate()) {
      reason = 'Stalemate';
    } else if (this.chess.isThreefoldRepetition()) {
      reason = 'Threefold Repetition';
    } else if (this.chess.isInsufficientMaterial()) {
      reason = 'Insufficient Material';
    }

    const wPlayer = this.players.find(p => p.id === this.whiteId) || { name: 'White', color: '#f8fafc' };
    const bPlayer = this.players.find(p => p.id === this.blackId) || { name: this.blackId === 'ai_black' ? 'Royal AI' : 'Black', color: '#94a3b8' };

    this.ctx.audio.playFinish();
    if (winnerColor === 'w') {
      this.finish([
        { rank: 1, name: wPlayer.name, color: wPlayer.color, detail: reason, score: 'WIN (White)' },
        { rank: 2, name: bPlayer.name, color: bPlayer.color, detail: reason, score: 'LOSS (Black)' }
      ]);
    } else if (winnerColor === 'b') {
      this.finish([
        { rank: 1, name: bPlayer.name, color: bPlayer.color, detail: reason, score: 'WIN (Black)' },
        { rank: 2, name: wPlayer.name, color: wPlayer.color, detail: reason, score: 'LOSS (White)' }
      ]);
    } else {
      this.finish([
        { rank: 1, name: wPlayer.name, color: wPlayer.color, detail: reason, score: 'DRAW' },
        { rank: 1, name: bPlayer.name, color: bPlayer.color, detail: reason, score: 'DRAW' }
      ]);
    }
  }

  update(dt) {
    if (this.moveAnim && this.moveAnim.mesh) {
      this.moveAnim.t = Math.min(this.moveAnim.dur, this.moveAnim.t + dt);
      const k = this.moveAnim.t / this.moveAnim.dur;
      const ease = 1 - Math.pow(1 - k, 3);
      const x = this.moveAnim.fx + (this.moveAnim.tx - this.moveAnim.fx) * ease;
      const z = this.moveAnim.fz + (this.moveAnim.tz - this.moveAnim.fz) * ease;
      const y = 0.08 + Math.sin(k * Math.PI) * 0.9;
      this.moveAnim.mesh.position.set(x, y, z);
      if (k >= 1) this.moveAnim = null;
    }
    if (this.boardGroup && Math.abs(this.boardTargetRotY - this.boardGroup.rotation.y) > 0.002) {
      this.boardGroup.rotation.y += (this.boardTargetRotY - this.boardGroup.rotation.y) * Math.min(1, 6 * dt);
    }
    if (this.chess.isGameOver()) return;
    if (this.chess.turn() === 'w') this.whiteTime = Math.max(0, this.whiteTime - dt);
    else this.blackTime = Math.max(0, this.blackTime - dt);

    if (this.whiteTime <= 0 || this.blackTime <= 0) {
      const winner = this.whiteTime <= 0 ? 'Black' : 'White';
      this.finish([{ rank: 1, name: winner, detail: 'Time Expired', score: 'WIN' }]);
    }
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
    if (this.camera) {
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
    }
  }

  render() {
    const { renderer: R, hudCtx: g } = this.ctx;
    const W = this.width || this.ctx.width || window.innerWidth;
    const H = this.height || this.ctx.height || window.innerHeight;
    R.setScissorTest(false);
    R.setViewport(0, 0, W, H);
    R.clear();
    R.render(this.scene, this.camera);

    g.clearRect(0, 0, W, H);

    // Ceremonial title in Cinzel; functional status, timers and history in Rajdhani.
    // Phones left-align the title/status so the top-right action buttons stay clear.
    const narrowHud = W < 560;
    const hx = narrowHud ? 16 : W / 2;
    const titleSize = Math.max(13, Math.min(19, W / 42));
    g.font = `700 ${titleSize}px "Cinzel", "Times New Roman", Georgia, serif`;
    g.textAlign = narrowHud ? 'left' : 'center';
    g.fillStyle = this.chess.inCheck() ? '#ef4444' : '#facc15';
    g.fillText('RAJA KI RANI', hx, 30);

    const turnStr = this.chess.turn() === 'w' ? 'WHITE TO MOVE' : 'BLACK TO MOVE';
    const checkStr = this.chess.inCheck() ? '  •  CHECK!' : '';
    g.font = '600 14px "Rajdhani", "Segoe UI", system-ui, sans-serif';
    g.fillStyle = this.chess.inCheck() ? '#ef4444' : '#e2e8f0';
    g.fillText(`${turnStr}${checkStr}`, hx, 50);

    const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    g.font = '700 16px "Rajdhani", "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'left';
    g.fillStyle = '#f8fafc';
    g.fillText(`WHITE  ${fmt(this.whiteTime)}`, 24, 76);
    g.textAlign = 'right';
    g.fillStyle = '#cbd5e1';
    g.fillText(`BLACK  ${fmt(this.blackTime)}`, W - 24, 76);

    const hist = this.chess.history().slice(-6);
    if (hist.length) {
      g.textAlign = 'left';
      g.font = '600 13px "Rajdhani", "Segoe UI", system-ui, sans-serif';
      g.fillStyle = '#cbd5e1';
      let histLine = 'Recent: ' + hist.join('  ');
      while (hist.length > 1 && g.measureText(histLine).width > W - 48) {
        hist.shift();
        histLine = 'Recent: ' + hist.join('  ');
      }
      if (g.measureText(histLine).width > W - 48) histLine = 'Recent: ' + hist[hist.length - 1];
      g.fillText(histLine, 24, H - 20);
    }
  }

  destroy() {
    super.destroy();
    clearTimeout(this.aiTimer);
    clearInterval(this._syncIv);
    if (this._onPointerDown && typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this._onPointerDown);
      this._onPointerDown = null;
    }
    if (this.boardGroup && this.scene) {
      this.scene.remove(this.boardGroup);
      disposeObject(this.boardGroup);
    }
  }
}
