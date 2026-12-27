export function detectDevice() {
  const ua = navigator.userAgent || '';
  const w = window.innerWidth;
  const h = window.innerHeight;
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const isTV = /SmartTV|Tizen|Web0S|BRAVIA|AppleTV|Android TV|GoogleTV/i.test(ua) || (w >= 1920 && !isTouch);
  const isMobile = /Android|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || (isTouch && Math.min(w, h) < 600);
  const isTablet = !isMobile && isTouch && Math.min(w, h) >= 600;

  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;

  let recommendedQuality = 'medium';
  if (isMobile) {
    recommendedQuality = cores >= 6 && mem >= 4 ? 'medium' : 'low';
  } else if (isTV) {
    recommendedQuality = cores >= 4 ? 'high' : 'medium';
  } else if (cores >= 8 && mem >= 8) {
    recommendedQuality = 'ultra';
  } else if (cores >= 4 && mem >= 4) {
    recommendedQuality = 'high';
  }

  return {
    type: isTV ? 'tv' : isMobile ? 'phone' : isTablet ? 'tablet' : 'desktop',
    isTouch,
    isMobile,
    isTV,
    cores,
    mem,
    recommendedQuality
  };
}

export const QUALITY_PRESETS = {
  low: {
    label: 'LOW',
    pixelRatioCap: 0.75,
    shadows: false,
    shadowMapSize: 512,
    antialias: false,
    particleScale: 0.4
  },
  medium: {
    label: 'MEDIUM',
    pixelRatioCap: 1.0,
    shadows: true,
    shadowMapSize: 1024,
    antialias: true,
    particleScale: 0.75
  },
  high: {
    label: 'HIGH',
    pixelRatioCap: 1.5,
    shadows: true,
    shadowMapSize: 2048,
    antialias: true,
    particleScale: 1.0
  },
  ultra: {
    label: 'ULTRA',
    pixelRatioCap: 2.0,
    shadows: true,
    shadowMapSize: 2048,
    antialias: true,
    particleScale: 1.3
  }
};
