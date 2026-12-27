# Turbo Console — Multi-Game Wireless Party Platform

A modular, responsive multiplayer browser gaming console where a **TV, Desktop, or Laptop** acts as the **Main Game Screen** and **Smartphones** act as **Wireless Controllers** over WebRTC (PeerJS) + QR code pairing.

## Included Games
1. **Turbo Race** (1–8 Players): 3D split-screen arcade racing across 7 circuits with PBR car models, drifting, nitro, pit lane, and customizable vehicles.
2. **Taaj ne rakh Ghare** (1–8 Players): 3D crown-capture platform arena with home bases, moving platforms, stomp attacks, projectiles, and Free-For-All / Team modes.
3. **Raja ni Rani** (1–2 Players): Traditional 8x8 chess with sculpted 3D royal pieces, legal move highlights, castling, en passant, promotion, and AI or PvP play.
4. **Patang Baji** (1–8 Players + 10 AI Kites): 3D sky kite-flying & manjha string-cutting battle with wind physics, kite/thread customization, and live leaderboards.

## Running Locally
```bash
npm start
```
Then open `http://localhost:8080` on your TV/laptop/desktop and scan the QR code (or open `http://<YOUR-LAN-IP>:8080/controller.html`) on your smartphones.

## Running Automated Tests
```bash
npm test
```

## Architecture & Adding a 5th Game
1. Create `src/games/<your-game>/game.js` extending `BaseGame` (`src/games/shared/base-game.js`).
2. Create `src/games/<your-game>/controller.js` implementing `mount(container)`, `onServerMessage(msg)`, and `destroy()`.
3. Register the game metadata in `src/games/registry/games.js`.

## PeerJS / Production Notes
- By default (`config.js`), PeerJS uses the free public PeerJS cloud signaling server.
- For production or strict corporate/mobile NATs, configure `window.PEER_OPTS` in `config.js` with your own PeerServer host and TURN relay servers.
