// Quality tiers. `?quality=high|balanced|saver` overrides auto-detection
// (and, once the arrange panel has been used, a saved localStorage choice).
// The hero fir (23 whorls / 76 ornaments / 19 garlands /
// 13 bows / 1,146 lights) is kept complete on every tier — quality first.
// Tiers differ in DPR, shadows, bloom and the surrounding snow/sky density.
export function readSavedQuality() {
  try {
    const q = localStorage.getItem('xtree-quality');
    if (q === 'high' || q === 'balanced' || q === 'saver') return q;
  } catch { /* ignore */ }
  return null;
}

export function detectQuality() {
  try {
    const q = new URLSearchParams(location.search).get('quality');
    if (q === 'high' || q === 'balanced' || q === 'saver') return q;
  } catch { /* ignore */ }
  const saved = readSavedQuality();
  if (saved) return saved;
  const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  const smallScreen = Math.min(screen.width, screen.height) < 500;
  if (!coarse) return cores >= 6 ? 'high' : 'balanced';
  if (cores <= 4 || mem <= 3) return 'saver';
  if (smallScreen && cores <= 6) return 'balanced';
  return 'balanced';
}

export const QUALITY = {
  high: {
    name: 'high', label: '精致',
    dpr: 2, shadows: true, bloom: true,
    snowNear: 90, snowMid: 420, snowFar: 360,
    stars: 760, aurora: true, auroraLayers: 3,
  },
  balanced: {
    name: 'balanced', label: '均衡',
    dpr: 1.5, shadows: false, bloom: false,
    snowNear: 55, snowMid: 260, snowFar: 200,
    stars: 480, aurora: true, auroraLayers: 2,
  },
  saver: {
    name: 'saver', label: '省电',
    dpr: 1.15, shadows: false, bloom: false,
    snowNear: 28, snowMid: 140, snowFar: 90,
    stars: 280, aurora: true, auroraLayers: 1,
  },
};
