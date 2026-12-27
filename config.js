// Uses the free PeerJS signaling server with fast standard STUN servers
window.PEER_OPTS = window.PEER_OPTS || {
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' }
    ]
  }
};
