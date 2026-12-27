// Consistent vector SVG icon family (Lucide / Bootstrap-Icons style, 24x24 grid)
// plus bespoke lightweight cockpit graphics for Dodav Gadi smartphone controls.
// Used ONLY for universally recognizable compact icon-only controls, compact mobile nav,
// and game-specific cockpit graphics. Explicit text actions stay clean text buttons.

const SVG_PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5"/>',
  games: '<rect x="2.5" y="6.5" width="19" height="11" rx="4.5"/><path d="M6.5 12h4M8.5 10v4"/><circle cx="15.5" cy="10.75" r="0.9" fill="currentColor" stroke="none"/><circle cx="17.75" cy="13" r="0.9" fill="currentColor" stroke="none"/>',
  multiplayer: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  controller: '<rect x="2.5" y="6" width="19" height="12" rx="5"/><path d="M6.5 12h4M8.5 10v4"/><circle cx="15.5" cy="10.5" r="1" fill="currentColor" stroke="none"/><circle cx="17.5" cy="13.5" r="1" fill="currentColor" stroke="none"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
  soundOn: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a9.5 9.5 0 0 1 0 14"/>',
  soundOff: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>',
  pause: '<rect x="6" y="4" width="4.5" height="16" rx="1.4" fill="currentColor" stroke="none"/><rect x="13.5" y="4" width="4.5" height="16" rx="1.4" fill="currentColor" stroke="none"/>',
  play: '<path d="M7 4.5v15l12-7.5L7 4.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  back: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
  exit: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  crown: '<path d="m2.5 18 2-10.5L9.2 11 12 5l2.8 6 4.7-3.5L21.5 18Z"/><path d="M4 20h16"/>',
  trophy: '<path d="M6 9H4a2 2 0 0 1-2-2V5h4"/><path d="M18 9h2a2 2 0 0 0 2-2V5h-4"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M8 16h8"/>',
  smartphone: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.8c0 1.6-2.4 2.1-2.4 3.4"/><circle cx="12" cy="17.2" r="0.8" fill="currentColor" stroke="none"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronUp: '<path d="m18 15-6-6-6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  arrowUp: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  arrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  crosshair: '<circle cx="12" cy="12" r="8"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88"/><path d="M14.47 14.48 20 20"/><path d="M8.12 8.12 12 12"/>',
  pull: '<path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>',
  wind: '<path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2"/><path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/>',
  horn: '<path d="M3 10v4a1 1 0 0 0 1 1h3l5 4V5L7 9H4a1 1 0 0 0-1 1Z"/><path d="M16.5 9.5a3.5 3.5 0 0 1 0 5"/><path d="M19.5 7a7 7 0 0 1 0 10"/>',
  bolt: '<path d="M13 2 4.5 13H11l-1 9L19.5 11H13l1-9Z" fill="currentColor" stroke="none"/>',
  shield: '<path d="M12 3 4.5 6.2V12c0 4.6 3.2 8.2 7.5 9 4.3-.8 7.5-4.4 7.5-9V6.2L12 3Z"/>',
  drift: '<path d="M4 17c4 0 5-9 10-9h6"/><path d="M8 20c3.5 0 5-6 9-6h3"/>',
  handbrake: '<rect x="3" y="16" width="18" height="3.5" rx="1.5"/><path d="m6 16 9-8.5 2.5 2.5-8.5 6"/><circle cx="6.5" cy="15.5" r="2"/>',
  flame: '<path d="M12 2.5c.8 3.2 5 5.4 5 10.2a5 5 0 0 1-10 0c0-2.1 1-3.8 2.2-5 .1 1.6 1 2.6 2 2.6-.3-2.5.4-5.4.8-7.8Z"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z"/><circle cx="12" cy="13" r="4"/>'
};

export function iconSvg(name, cls = 'g-ico', size = 20) {
  const body = SVG_PATHS[name] || SVG_PATHS.play;
  const s = Math.max(12, Number(size) || 20);
  return `<svg class="${cls}" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function steeringWheelSvg(prefix = 'sw') {
  const rimId = `${prefix}Rim`;
  const spokeId = `${prefix}Spoke`;
  const hubId = `${prefix}Hub`;
  return `<svg viewBox="0 0 220 220" width="100%" height="100%" aria-hidden="true">
    <defs>
      <radialGradient id="${rimId}" cx="38%" cy="30%" r="72%">
        <stop offset="0%" stop-color="#475569"/>
        <stop offset="45%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#050811"/>
      </radialGradient>
      <linearGradient id="${spokeId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#64748b"/>
        <stop offset="50%" stop-color="#334155"/>
        <stop offset="100%" stop-color="#0f172a"/>
      </linearGradient>
      <radialGradient id="${hubId}" cx="40%" cy="30%" r="70%">
        <stop offset="0%" stop-color="#334155"/>
        <stop offset="100%" stop-color="#090d1a"/>
      </radialGradient>
    </defs>
    <circle cx="110" cy="110" r="95" fill="none" stroke="url(#${rimId})" stroke-width="24"/>
    <circle cx="110" cy="110" r="106" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1.5"/>
    <circle cx="110" cy="110" r="83" fill="none" stroke="rgba(0,0,0,0.65)" stroke-width="2.5"/>
    <circle cx="110" cy="110" r="95" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="16" stroke-dasharray="2 5"/>
    <rect x="103" y="3" width="14" height="24" rx="4" fill="#ef4444" stroke="#fca5a5" stroke-width="1"/>
    <path d="M26 98 L82 103 L82 122 L28 126 Z" fill="url(#${spokeId})" stroke="#0f172a" stroke-width="2"/>
    <path d="M194 98 L138 103 L138 122 L192 126 Z" fill="url(#${spokeId})" stroke="#0f172a" stroke-width="2"/>
    <path d="M92 132 L128 132 L122 195 L98 195 Z" fill="url(#${spokeId})" stroke="#0f172a" stroke-width="2"/>
    <path d="M103 144 L117 144 L114 184 L106 184 Z" fill="#060913" stroke="rgba(34,211,238,0.28)" stroke-width="1"/>
    <circle cx="110" cy="110" r="38" fill="url(#${hubId})" stroke="#475569" stroke-width="2.5"/>
    <circle cx="110" cy="110" r="32" fill="none" stroke="rgba(34,211,238,0.22)" stroke-width="1.5"/>
  </svg>`;
}

export function hydrateGamingIcons(root = document) {
  root.querySelectorAll('[data-gicon]').forEach(el => {
    const name = el.dataset.gicon;
    const size = parseInt(el.dataset.gsize || '20', 10);
    el.innerHTML = iconSvg(name, 'g-ico', size);
  });
}
