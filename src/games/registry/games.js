export const GAME_REGISTRY = [
  {
    id: 'turbo-race',
    name: 'Dodav Gadi',
    tagline: '3D Split-Screen Arcade Racing',
    description: 'High-speed 3D racing across 7 scenic circuits with customizable cars, drifting, nitro boosts, and split-screen action for up to 8 players.',
    minPlayers: 1,
    maxPlayers: 8,
    controllerType: 'racing',
    accent: '#22d3ee',
    badge: 'RACING',
    logo: 'public/branding/dodav-gadi.png',
    entryPoint: '../../games/turbo-race/game.js',
    controllerEntry: '../../games/turbo-race/controller.js',
    defaultSettings: {
      mapId: 'forest',
      laps: 3
    }
  },
  {
    id: 'taaj-ne-rakh-ghare',
    name: 'Taaj ne rakh Ghare',
    tagline: '2D Crown Capture Platform Arena',
    description: 'Side-view 2D platform battle! Grab the central golden crown, stomp or blast rivals, and return it to your home base.',
    minPlayers: 1,
    maxPlayers: 8,
    controllerType: 'arena',
    accent: '#facc15',
    badge: 'KING PIN 2D',
    logo: 'public/branding/taaj-ne-rakh-ghare.png',
    entryPoint: '../../games/taaj-ne-rakh-ghare/game.js',
    controllerEntry: '../../games/taaj-ne-rakh-ghare/controller.js',
    defaultSettings: {
      mode: 'ffa', // ffa | team
      totalPlayers: 2,
      fillBots: 'auto', // 'auto' (bots only when solo) | true (fill empty slots) | false (humans only)
      aiDifficulty: 'easy',
      projectiles: true
    }
  },
  {
    id: 'raja-ni-rani',
    name: 'Raja ki Rani',
    tagline: 'Royal 3D Strategy Chess',
    description: 'Classic 8x8 standard chess with sculpted 3D Staunton pieces, legal move highlights, castling, en passant, promotion, and synchronized smartphone board controls.',
    minPlayers: 1,
    maxPlayers: 2,
    controllerType: 'chess',
    accent: '#a855f7',
    badge: 'STRATEGY',
    logo: 'public/branding/raja-ki-rani.png',
    entryPoint: '../../games/raja-ni-rani/game.js',
    controllerEntry: '../../games/raja-ni-rani/controller.js',
    defaultSettings: {
      timeControlMin: 10,
      aiOpponent: false
    }
  },
  {
    id: 'patang-baji',
    name: 'Patang Baaji',
    tagline: 'Sky Kite String Battle',
    description: 'Soar above vibrant festival rooftops! Pilot your custom kite, pull and release your manjha string, and slice through rival and 10 AI kites before time runs out.',
    minPlayers: 1,
    maxPlayers: 8,
    controllerType: 'kite',
    accent: '#f97316',
    badge: 'SKY ACTION',
    logo: 'public/branding/patang-baji.png',
    entryPoint: '../../games/patang-baji/game.js',
    controllerEntry: '../../games/patang-baji/controller.js',
    defaultSettings: {
      durationSec: 120,
      aiDifficulty: 'medium',
      windStrength: 'medium'
    }
  }
];

export function getGameManifest(gameId) {
  return GAME_REGISTRY.find(g => g.id === gameId) || null;
}
