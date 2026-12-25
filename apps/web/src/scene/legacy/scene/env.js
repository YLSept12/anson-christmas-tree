// Local procedural environment maps (PMREM) for physically based materials.
// No external HDRI: each theme builds a tiny emissive "studio sky" — cool
// zenith, warm horizon glow (tree / cabin lanterns), a moon disc, an aurora
// ribbon and a bright snow floor — and Three pre-filters it for reflections
// on glass, brass, enamel, ice and snow. Cached per theme.
import * as THREE from 'three';
import { themeById } from '../../../theme/themes.js';

function hdr(hex, mul) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(mul);
  return c;
}

export function createEnvironment(renderer) {
  let pmrem = null;
  try {
    pmrem = new THREE.PMREMGenerator(renderer);
  } catch { pmrem = null; }
  const cache = new Map();
  let failed = false;
  let disposed = false;

  function build(theme) {
    if (!pmrem) return null;
    const s = theme.scene;
    const sc = new THREE.Scene();
    const disposables = [];
    const track = (obj) => { disposables.push(obj); return obj; };

    // ---- sky dome: vertex-coloured gradient (bottom snow bounce, horizon, zenith) ----
    {
      const geo = new THREE.SphereGeometry(12, 32, 20);
      const pos = geo.getAttribute('position');
      const col = new Float32Array(pos.count * 3);
      const cTop = new THREE.Color(s.skyTop);
      const cMid = new THREE.Color(s.skyMid);
      const cLow = new THREE.Color(s.skyLow);
      const cGround = new THREE.Color(0x4a5f86).multiplyScalar(0.9);
      const tmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) / 12;
        if (y >= 0) {
          const k = Math.pow(Math.min(1, y / 0.85), 0.72);
          tmp.copy(cLow).lerp(cMid, Math.min(1, k * 1.7)).lerp(cTop, Math.max(0, k * k));
          tmp.multiplyScalar(0.85 + 1.25 * Math.exp(-y * 5.5));
        } else {
          tmp.copy(cLow).lerp(cGround, Math.min(1, -y * 2.4));
          tmp.multiplyScalar(0.75 + 0.55 * Math.exp(y * 6.0));
        }
        col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false });
      const dome = new THREE.Mesh(geo, mat);
      sc.add(dome);
      track(geo); track(mat);
    }

    // ---- snow floor bounce (bright, slightly cool) ----
    {
      const geo = new THREE.SphereGeometry(10, 24, 10, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.38);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(s.snowTop).multiplyScalar(0.85), side: THREE.BackSide, fog: false,
      });
      const floor = new THREE.Mesh(geo, mat);
      sc.add(floor);
      track(geo); track(mat);
    }

    // ---- emissive light cards ----
    const card = (w, h, color, mul, pos, lookAt = [0, 0, 0]) => {
      const geo = new THREE.PlaneGeometry(w, h);
      const mat = new THREE.MeshBasicMaterial({ color, fog: false, side: THREE.DoubleSide });
      mat.color.multiplyScalar(mul);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...pos);
      m.lookAt(...lookAt);
      sc.add(m);
      track(geo); track(mat);
      return m;
    };
    // symmetric warm tree/lantern glow front & back (360° gold reflections on brass/glass)
    card(7.5, 3.2, s.glow, 4.2, [0.8, 2.6, 9.5]);
    card(2.4, 2.0, 0xffb45e, 3.6, [5.5, 2.0, 7.0]);
    card(2.2, 2.2, 0xffc37a, 3.0, [-7.0, 2.2, 5.5]);
    card(7.5, 3.2, s.glow, 4.0, [0.0, 2.5, -9.5]);
    card(2.4, 2.0, 0xffb45e, 3.4, [-5.5, 2.0, -7.0]);
    card(2.2, 2.2, 0xffc37a, 2.9, [6.5, 2.2, -5.5]);
    // cool moon / sky kicker high behind
    card(2.0, 2.0, s.rim, 5.0, [-5.5, 7.0, -5.0]);
    card(8.0, 1.4, 0x6fb8ff, 1.6, [2.0, 6.0, -9.0]);
    // aurora ribbons overhead (green -> teal -> violet)
    card(12.0, 1.7, s.auroraA, 2.4, [-1.5, 8.6, -3.5], [0, 3.2, 0]);
    card(10.0, 1.3, s.auroraB, 1.8, [2.8, 9.2, 1.0], [0, 3.4, 0]);
    card(9.0, 1.2, s.auroraC, 1.3, [0.0, 8.8, 4.5], [0, 3.0, 0]);

    // a few golden sparkle bars to give glass ornaments crisp pin highlights
    const rnd = (() => { let x = 977; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); })();
    for (let i = 0; i < 7; i++) {
      const a = rnd() * Math.PI * 2;
      const el = 0.25 + rnd() * 0.55;
      const r = 8.5;
      card(0.22 + rnd() * 0.22, 0.22 + rnd() * 0.22,
        i % 2 ? 0xffe2a8 : 0xbfe0ff, 7.0,
        [Math.cos(a) * Math.cos(el) * r, 1.0 + Math.sin(el) * r, Math.sin(a) * Math.cos(el) * r]);
    }

    const rt = pmrem.fromScene(sc, 0.025, 0.1, 60);
    for (const d of disposables) { try { d.dispose(); } catch { /* ignore */ } }
    return rt.texture;
  }

  return {
    get(id) {
      const theme = typeof id === 'string' ? themeById(id) : id;
      const key = theme.id;
      if (cache.has(key)) return cache.get(key);
      if (failed || !pmrem) return null;
      try {
        const tex = build(theme);
        cache.set(key, tex);
        if (tex) {
          // warm the remaining themes in the background so switches have no hitch
          const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 80));
          idle(() => {
            if (disposed || !pmrem) return;
            for (const t of ['emerald', 'aurora', 'champagne', 'rose']) {
              if (disposed || !pmrem || cache.has(t) || failed) continue;
              try { cache.set(t, build(themeById(t))); } catch { failed = true; break; }
            }
          });
        }
        return tex;
      } catch (e) {
        failed = true;
        console.warn('Environment map unavailable, falling back to lights only', e);
        return null;
      }
    },
    dispose() {
      disposed = true;
      for (const t of cache.values()) { try { t.dispose(); } catch { /* ignore */ } }
      cache.clear();
      if (pmrem) { try { pmrem.dispose(); } catch { /* ignore */ } pmrem = null; }
    },
  };
}
