// Quiet winter-night sky: deep indigo dome, restrained stars, a small soft
// moon and low-contrast aurora ribbons. Colours stay on the theme uniforms so
// the arrange drawer cross-fades every sky element together.
import * as THREE from 'three';
import { glowSprite } from './textures.js';

// ---------- astronomical lunar phase (Cold Supermoon epoch) ----------
export const FULL_MOON_EPOCH_MS = Date.UTC(2026, 11, 24, 1, 28, 0); // 2026-12-24 09:28 CST
export const SYNODIC_MONTH_DAYS = 29.530588853;
const MS_PER_DAY = 86400000;

function moonPhaseLabel(phase) {
  if (phase < 0.03 || phase > 0.97) return '新月';
  if (phase < 0.22) return '峨眉月';
  if (phase < 0.28) return '上弦月';
  if (phase < 0.47) return '盈凸月';
  if (phase < 0.53) return '满月';
  if (phase < 0.72) return '亏凸月';
  if (phase < 0.78) return '下弦月';
  return '残月';
}

/**
 * Pure astronomical lunar phase calculation for the Northern Hemisphere.
 * phase: 0 = new moon, 0.25 = first quarter, 0.5 = full moon, 0.75 = last quarter.
 * sunDir points toward the Sun in camera-facing moon local space (+Z toward viewer).
 */
export function computeMoonPhase(date = new Date()) {
  const parsed = date instanceof Date ? date.getTime() : new Date(date).getTime();
  const ms = Number.isFinite(parsed) ? parsed : Date.now();
  const daysFromFull = (ms - FULL_MOON_EPOCH_MS) / MS_PER_DAY;
  const phase = ((((daysFromFull / SYNODIC_MONTH_DAYS) + 0.5) % 1) + 1) % 1;
  const phaseAngle = phase * Math.PI * 2;
  const illumination = (1 - Math.cos(phaseAngle)) * 0.5;
  const waxing = phase < 0.5;
  // Gentle winter ecliptic roll so the terminator feels natural across the sky.
  const sxRaw = Math.sin(phaseAngle);
  const sz = -Math.cos(phaseAngle);
  const tilt = 0.14;
  const sunDir = new THREE.Vector3(
    sxRaw * Math.cos(tilt),
    sxRaw * Math.sin(tilt),
    sz,
  ).normalize();
  return {
    phase,
    phaseAngle,
    illumination,
    waxing,
    sunDir,
    label: moonPhaseLabel(phase),
    isoDate: new Date(ms).toISOString(),
  };
}

export function updateMoonPhase(ctx, date = new Date()) {
  const info = computeMoonPhase(date);
  ctx.moonPhaseInfo = info;
  if (ctx.moonUniforms) {
    ctx.moonUniforms.uSunDir.value.copy(info.sunDir);
    ctx.moonUniforms.uIllum.value = info.illumination;
  }
  // Serene ice-crystal halo scales gently with illuminated fraction.
  const haloScale = 0.35 + 0.65 * info.illumination;
  ctx.moonHaloBase = 0.135 * haloScale;
  ctx.moonHaloOuterBase = 0.042 * haloScale;
  if (ctx.moonHalo) ctx.moonHalo.material.opacity = ctx.moonHaloBase;
  if (ctx.moonHaloOuter) ctx.moonHaloOuter.material.opacity = ctx.moonHaloOuterBase;
  return info;
}

export function updateMoonTheme(ctx, rimColor, snowTopColor, duskWeight = 0) {
  if (!ctx.moonUniforms) return;
  const tint = ctx.moonUniforms.uTint.value;
  if (snowTopColor && rimColor) {
    tint.copy(snowTopColor).lerp(rimColor, 0.22).lerp(new THREE.Color(0xf4f0e6), 0.45);
  }
  if (duskWeight > 0.001) {
    tint.lerp(new THREE.Color(0xfcecd0), Math.min(1, duskWeight) * 0.45);
  }
  if (ctx.moonHalo && rimColor) {
    ctx.moonHalo.material.color.copy(rimColor).lerp(new THREE.Color(0xf5f2ea), 0.55);
  }
  if (ctx.moonHaloOuter && rimColor) {
    ctx.moonHaloOuter.material.color.copy(rimColor).lerp(new THREE.Color(0xc2d6fa), 0.45);
  }
}

export function buildSky(ctx) {
  const { q, quality } = ctx;
  const scene = new THREE.Group();
  ctx.skyRig = scene;
  ctx.scene.add(scene);

  // ---------- gradient dome ----------
  ctx.skyUniforms = {
    uTop: { value: new THREE.Color(0x040a22) },
    uMid: { value: new THREE.Color(0x0a1e4c) },
    uLow: { value: new THREE.Color(0x1a4a7a) },
    uWarm: { value: new THREE.Color(0x6b2b4a) },
    uCool: { value: new THREE.Color(0x0f5672) },
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.56, 0.08, -0.82).normalize() },
    uSunGlow: { value: 0 },
    uDuskGlow: { value: 0 },
    uDaylight: { value: 0 },
    uMilkyWay: { value: 1 },
    uCloudLight: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: ctx.skyUniforms,
    vertexShader: `varying vec3 vDir;
      void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vDir;
      uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uLow; uniform vec3 uWarm; uniform vec3 uCool;
      uniform float uTime;
      uniform vec3 uSunDir; uniform float uSunGlow; uniform float uDuskGlow;
      uniform float uDaylight; uniform float uMilkyWay; uniform float uCloudLight;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float vnoise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
                   mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
      }
      float fbm(vec2 p){
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 3; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(7.1, 3.7); a *= 0.5; }
        return s;
      }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 c = mix(uLow, uMid, smoothstep(-0.04, 0.11, h));
        c = mix(c, uTop, smoothstep(0.05, 0.46, h));
        // soft horizon temperature split, kept low-contrast
        float hz = exp(-max(h + 0.03, 0.0) * 6.8);
        float side = clamp(d.x * 0.5 + 0.5, 0.0, 1.0);
        c += uWarm * hz * side * 0.20;
        c += uCool * hz * (1.0 - side) * 0.16;
        // dusk & dawn rose-gold horizon ribbon + winter solar scatter
        vec3 sunD = normalize(uSunDir);
        float sunDot = max(dot(d, sunD), 0.0);
        float wideHz = exp(-max(h + 0.02, 0.0) * 4.2);
        if (uDuskGlow > 0.001) {
          float towardSun = 0.42 + 0.58 * pow(max(sunDot, 0.0), 1.6);
          vec3 sunsetBand = mix(vec3(0.68, 0.30, 0.34), vec3(0.95, 0.62, 0.38), pow(sunDot, 2.2));
          c += sunsetBand * wideHz * towardSun * uDuskGlow * 0.30;
        }
        if (uSunGlow > 0.001) {
          float sunHalo = pow(sunDot, 10.0) * 0.20 + pow(sunDot, 72.0) * 0.42;
          vec3 sunCol = mix(vec3(1.0, 0.72, 0.46), vec3(1.0, 0.96, 0.88), clamp(uDaylight * 1.15, 0.0, 1.0));
          float aboveHz = smoothstep(-0.05, 0.06, h);
          c += sunCol * sunHalo * uSunGlow * aboveHz;
        }
        // slow cloud haze near the horizon (softly sunlit in dawn/day/dusk)
        vec2 cp = d.xz / max(0.20, d.y + 0.34);
        float cl = fbm(cp * 1.55 + vec2(uTime * 0.004, 0.0));
        cl = smoothstep(0.50, 0.86, cl) * smoothstep(0.01, 0.22, h) * (1.0 - smoothstep(0.50, 0.86, h));
        vec3 cloudCol = mix(uMid * 0.85 + uCool * 0.4, vec3(0.86, 0.90, 0.95) * (0.72 + 0.28 * pow(sunDot, 2.0)), clamp(uCloudLight * 0.65, 0.0, 0.72));
        cloudCol = mix(cloudCol, vec3(0.98, 0.74, 0.64), clamp(uDuskGlow * 0.45 * (0.4 + 0.6 * sunDot), 0.0, 0.55));
        c += cloudCol * cl * (0.16 + 0.14 * uCloudLight);
        // faint diagonal milky-way dust (fades cleanly to 0 in daylight)
        if (uMilkyWay > 0.001) {
          float band = d.x * 0.52 + d.y * 0.74 + d.z * 0.43;
          float mw = exp(-pow((band - 0.20) * 3.4, 2.0)) * smoothstep(0.02, 0.28, h);
          float dust = fbm(d.xz * 5.5 + d.y * 3.1) * 0.65 + 0.35;
          c += vec3(0.008, 0.011, 0.022) * mw * dust * 1.2 * uMilkyWay;
        }
        c += uLow * exp(-max(h, 0.0) * 12.0) * (0.10 + 0.05 * uDaylight);
        c *= 1.04;
        c += (hash(gl_FragCoord.xy + fract(uTime) * 17.0) - 0.5) * 0.0024;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(58, 36, 22), skyMat));

  // ---------- aurora: graceful curtains sweeping across the hero sky ----------
  ctx.auroraUniforms = [];
  ctx.auroraPalette = {
    uColA: { value: new THREE.Color(0x36b592) },
    uColB: { value: new THREE.Color(0x4aa8cc) },
    uColC: { value: new THREE.Color(0x896ec2) },
  };
  const auroraLayer = (radius, y, height, strength, speed, hueShift, rotY, arc) => {
    const uniforms = Object.assign({
      uTime: { value: 0 }, uStrength: { value: strength }, uBase: { value: strength }, uBase0: { value: strength },
      uSpeed: { value: speed }, uHue: { value: hueShift },
    }, ctx.auroraPalette);
    ctx.auroraUniforms.push(uniforms);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, fog: false, uniforms,
      vertexShader: `varying vec2 vUv;
        void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vUv;
        uniform float uTime; uniform float uStrength; uniform float uSpeed; uniform float uHue;
        uniform vec3 uColA; uniform vec3 uColB; uniform vec3 uColC;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float vnoise(vec2 p){
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1,0)), f.x),
                     mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
        }
        float wave(float x, float t){
          return sin(x * 8.5 + t * 0.34 + sin(x * 21.0 - t * 0.22) * 1.45) * 0.48
               + sin(x * 16.0 - t * 0.27) * 0.28 + sin(x * 3.6 + t * 0.12) * 0.42;
        }
        void main(){
          float t = uTime * uSpeed;
          float w = wave(vUv.x, t);
          float y = vUv.y + w * 0.19;
          float lowerHem = smoothstep(0.06, 0.28, y);
          float upperFade = pow(max(0.0, 1.0 - y), 1.55);
          float body = lowerHem * upperFade;
          float hemGlow = exp(-pow((y - 0.26) * 6.0, 2.0)) * 0.48;
          // Distinct vertical curtain pleats + silky drifting light shafts
          float pleat = 0.58 + 0.42 * sin(vUv.x * 48.0 + w * 2.2 + t * 0.24);
          float rays = 0.48 + 0.52 * pow(0.5 + 0.5 * sin(vUv.x * 172.0 + sin(vUv.x * 29.0 + t * 0.72) * 2.6 + t * 0.48), 1.85);
          float fine = 0.84 + 0.16 * vnoise(vec2(vUv.x * 78.0, y * 6.5 - t * 0.55));
          float ends = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
          // Guard the raw cylinder bottom/top edges so undulating hems never clip straight.
          float edgeY = smoothstep(0.02, 0.18, vUv.y) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
          // Stratify emerald base -> ice cyan mid -> soft nebula violet crown
          vec3 c = mix(uColA, uColB, smoothstep(0.16, 0.58, y + uHue * 0.34));
          c = mix(c, uColC, smoothstep(0.46, 0.90, y) * 0.82);
          float intensity = (body * 1.22 + hemGlow) * pleat * rays * fine * ends * edgeY * uStrength;
          gl_FragColor = vec4(c * (1.0 + hemGlow * 0.55), min(0.95, intensity * 0.92));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const seg = quality === 'saver' ? 40 : 72;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, seg, 1, true, 0, Math.PI * arc), mat);
    mesh.position.y = y;
    mesh.rotation.y = rotY;
    mesh.renderOrder = -1;
    scene.add(mesh);
  };
  const layers = q.auroraLayers || 2;
  // Primary curtain elevated cleanly above the distant pines & horizon (~1.16π).
  auroraLayer(47, 12.2, 10.6, 0.62, 0.72, 0.0, Math.PI * 0.54, 1.24);
  // Secondary higher veil widening behind the moon and upper sky.
  auroraLayer(51, 13.8, 11.4, 0.40, 0.48, 0.30, Math.PI * 0.48, 1.36);
  if (layers >= 3) auroraLayer(49, 11.4, 9.6, 0.28, 0.62, 0.54, Math.PI * 0.60, 1.12);
  // Opposite sky wrap centered around the 180° view so rotating around reveals seamless aurora.
  auroraLayer(50, 12.6, 10.6, 0.38, 0.56, 0.18, Math.PI * 1.56, 1.20);

  // ---------- stars: quiet field with a soft milky-way lift ----------
  const n = q.stars;
  const pos = new Float32Array(n * 3);
  const phase = new Float32Array(n);
  const size = new Float32Array(n);
  const tint = new Float32Array(n * 3);
  const starCols = [new THREE.Color(0xf4f1e8), new THREE.Color(0xcbd9ef), new THREE.Color(0xf3e3c8),
    new THREE.Color(0xdfd4e6), new THREE.Color(0xb8c9e4)];
  const rnd = (() => { let s = 0x51a7; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); })();
  for (let i = 0; i < n; i++) {
    let a, e;
    if (i % 5 === 0) {
      const t = rnd() * Math.PI * 2;
      const spread = (rnd() - 0.5) * 0.42;
      const x0 = Math.cos(t) * Math.cos(spread), y0 = Math.sin(spread), z0 = Math.sin(t) * Math.cos(spread);
      const ax = 0.58, ay = -0.35;
      let y1 = y0 * Math.cos(ax) - z0 * Math.sin(ax), z1 = y0 * Math.sin(ax) + z0 * Math.cos(ax);
      let x1 = x0 * Math.cos(ay) + z1 * Math.sin(ay); z1 = -x0 * Math.sin(ay) + z1 * Math.cos(ay);
      if (y1 < 0.06) y1 = Math.abs(y1) + 0.08;
      const r = 54;
      pos[i * 3] = x1 * r; pos[i * 3 + 1] = y1 * r; pos[i * 3 + 2] = z1 * r;
    } else {
      a = rnd() * Math.PI * 2;
      e = Math.asin(rnd() * 0.94 + 0.06);
      const r = 52 + rnd() * 4;
      pos[i * 3] = Math.cos(a) * Math.cos(e) * r;
      pos[i * 3 + 1] = Math.sin(e) * r;
      pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    phase[i] = rnd() * Math.PI * 2;
    const big = rnd() < 0.04;
    size[i] = big ? 2.0 + rnd() * 1.0 : 0.42 + Math.pow(rnd(), 2.6) * 1.35;
    const c = starCols[(rnd() * starCols.length) | 0];
    tint.set([c.r, c.g, c.b], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(tint, 3));
  ctx.starUniforms = { uTime: { value: 0 }, uOpacity: { value: 1 } };
  scene.add(new THREE.Points(starGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: ctx.starUniforms,
    vertexShader: `attribute float aPhase; attribute float aSize; attribute vec3 aColor;
      varying vec3 vC; varying float vTw; varying float vEdge;
      uniform float uTime;
      void main(){
        vC = aColor;
        vTw = 0.58 + 0.42 * sin(uTime * (0.35 + fract(aPhase * 0.37) * 0.55) + aPhase * 7.0);
        vec3 d = normalize(position);
        vEdge = smoothstep(0.015, 0.16, d.y);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (0.9 + vTw * 0.7) * 32.0 / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec3 vC; varying float vTw; varying float vEdge;
      uniform float uOpacity;
      void main(){
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv) * 2.0;
        float a = pow(max(0.0, 1.0 - d), 2.4) * (0.28 + 0.58 * vTw);
        gl_FragColor = vec4(vC * (0.72 + 0.34 * vTw), a * vEdge * uOpacity);
      }`,
  })));

  // ---------- moon: elevated Cold Supermoon with real phase shader ----------
  ctx.moonGroup = new THREE.Group();
  const moonTex = moonTexture();
  const initialPhase = computeMoonPhase(new Date());
  ctx.moonPhaseInfo = initialPhase;
  ctx.moonUniforms = {
    uMap: { value: moonTex },
    uSunDir: { value: initialPhase.sunDir.clone() },
    uTint: { value: new THREE.Color(0xf0ece2) },
    uEarthshine: { value: new THREE.Color(0x1f3660) },
    uIllum: { value: initialPhase.illumination },
    uVisibility: { value: 1 },
    uDaylight: { value: 0 },
  };
  const moonMat = new THREE.ShaderMaterial({
    uniforms: ctx.moonUniforms,
    fog: false,
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec3 vLocalN;
      void main() {
        vLocalN = normalize(normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec3 vLocalN;
      uniform sampler2D uMap;
      uniform vec3 uSunDir;
      uniform vec3 uTint;
      uniform vec3 uEarthshine;
      uniform float uIllum;
      uniform float uVisibility;
      uniform float uDaylight;
      void main() {
        if (uVisibility <= 0.005) discard;
        vec3 n = normalize(vLocalN);
        // Planar camera-facing disk projection eliminates polar pinching and seams.
        vec2 diskUv = clamp(n.xy * 0.495 + 0.5, 0.0, 1.0);
        vec3 albedo = texture2D(uMap, diskUv).rgb;
        // Estimate subtle micro-relief normal nudge along the terminator from albedo.
        float e = 0.004;
        float hL = texture2D(uMap, clamp(diskUv - vec2(e, 0.0), 0.0, 1.0)).g;
        float hR = texture2D(uMap, clamp(diskUv + vec2(e, 0.0), 0.0, 1.0)).g;
        float hD = texture2D(uMap, clamp(diskUv - vec2(0.0, e), 0.0, 1.0)).g;
        float hU = texture2D(uMap, clamp(diskUv + vec2(0.0, e), 0.0, 1.0)).g;
        vec3 nb = normalize(n + vec3((hL - hR) * 0.9, (hD - hU) * 0.9, 0.0));

        float ndl = dot(nb, normalize(uSunDir));
        float ndlSmooth = dot(n, normalize(uSunDir));
        float ndv = max(n.z, 0.0);

        // Lommel-Seeliger inspired lunar photometry: flat full-moon disc, crisp terminator relief.
        float litMask = smoothstep(-0.045, 0.14, ndl);
        float ls = max(ndl, 0.0) / max(0.28, max(ndl, 0.0) + ndv * 0.72);
        float fullBlend = smoothstep(0.68, 0.98, uIllum);
        float diffuse = mix(ls * 1.18, smoothstep(-0.08, 0.55, ndlSmooth) * 0.95 + 0.10, fullBlend * 0.45);
        // Subtle limb darkening and crisp cool-silver rim on sunlit edge.
        float limb = pow(ndv, 0.20) * (0.86 + 0.14 * ndv);
        float rimTerm = smoothstep(-0.06, 0.25, ndlSmooth) * (1.0 - smoothstep(0.25, 0.85, ndlSmooth));
        vec3 litColor = albedo * uTint * (0.76 + 0.34 * diffuse) * limb * (1.08 - 0.14 * rimTerm);
        // Quiet blue earthshine lets the dark limb rest gently inside the night sky.
        // Under twilight/daylight (uDaylight > 0), fade the unlit face completely transparent
        // so the sky never shows a darker grey-blue smudge.
        float dayFade = smoothstep(0.02, 0.26, uDaylight);
        vec3 darkColor = uEarthshine * (0.65 + 0.55 * albedo) * (0.70 + 0.30 * ndv);
        vec3 col = mix(mix(darkColor, litColor, dayFade), litColor, litMask);
        float nightDarkAlpha = mix(0.04, 0.28, uVisibility) * (1.0 - dayFade);
        float limbAlpha = mix(nightDarkAlpha, 1.0, litMask);
        float alpha = smoothstep(0.0, 0.09, ndv) * limbAlpha * uVisibility;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(1.08, 44, 32),
    moonMat,
  );
  moon.name = 'moon-visual';
  ctx.moonVisual = moon;
  ctx.moonGroup.add(moon);

  const halo = glowSprite(0xf2efe6, 5.0, 0.13);
  halo.position.z = -2.0;
  ctx.moonGroup.add(halo);
  ctx.moonHalo = halo;
  const haloOuter = glowSprite(0xbcd4ff, 10.6, 0.04);
  haloOuter.position.z = -3.0;
  ctx.moonGroup.add(haloOuter);
  ctx.moonHaloOuter = haloOuter;
  updateMoonPhase(ctx, new Date());

  // Roomy invisible pick sphere so the shooting-star easter egg stays effortless to tap.
  const moonPick = new THREE.Mesh(
    new THREE.SphereGeometry(2.25, 10, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  moonPick.name = 'moon';
  ctx.moonMesh = moonPick;
  ctx.moonGroup.add(moonPick);
  scene.add(ctx.moonGroup);
  placeMoon(ctx);
}

export function placeMoon(ctx) {
  const aspect = ctx.camera.aspect || 1;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
  const az = 0.5, pol = ctx.orbit.tPol, dist = ctx.orbit.tDist, ty = ctx.tViewTargetY;
  const cam = new THREE.Vector3(
    Math.sin(pol) * Math.sin(az) * dist,
    Math.cos(pol) * dist + ty - 0.05,
    Math.sin(pol) * Math.cos(az) * dist);
  const fwd = new THREE.Vector3(0, ty, 0).sub(cam).normalize();
  const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  const tanH = Math.tan(THREE.MathUtils.degToRad(ctx.camera.fov) / 2);
  // High open sky placement: clear of both horizon treeline and #topbar text,
  // and well inside the E2E moon scan region (y in [40, 0.42 * H]).
  let ndcX, ndcY;
  if (aspect < 0.8) {
    if (vh <= 700) {
      ndcX = -0.58;
      ndcY = 0.70;
    } else {
      ndcX = -0.60;
      ndcY = 0.74;
    }
  } else {
    ndcX = -0.54;
    ndcY = 0.80;
  }
  const w = ctx._dayNightState && ctx._dayNightState.weights;
  if (w) {
    // Dawn: gently lower setting moon; Dusk: slightly lower & outward rising moon;
    // Night / late_night: zero offset (100% v2.1 baseline identity).
    ndcX += 0.04 * w.dawn - 0.08 * w.dusk;
    ndcY -= 0.12 * w.dawn + 0.14 * w.dusk;
  }
  const a = ndcX * tanH * aspect;
  const b = ndcY * tanH;
  const dir = fwd.clone().addScaledVector(right, a).addScaledVector(up, b).normalize();
  ctx.moonGroup.position.copy(cam).addScaledVector(dir, 60);
}

function moonTexture() {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  // Highland regolith base: crisp silver-ivory with very slight warm pearl balance.
  const base = g.createRadialGradient(S * 0.46, S * 0.44, S * 0.06, S * 0.5, S * 0.5, S * 0.54);
  base.addColorStop(0, '#f4f0e6');
  base.addColorStop(0.55, '#e2ddd1');
  base.addColorStop(0.88, '#c8c5bc');
  base.addColorStop(1, '#a9a9a8');
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);

  let s = 20261224;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

  // Subtle regolith mottling across the highlands.
  for (let i = 0; i < 420; i++) {
    const x = rnd() * S, y = rnd() * S;
    const r = (0.012 + rnd() * 0.045) * S;
    const bright = rnd() > 0.48;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, bright ? 'rgba(255,252,246,0.08)' : 'rgba(128,132,144,0.07)');
    grad.addColorStop(1, 'rgba(200,200,200,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }

  // Major lunar maria shaped to evoke the familiar near-side face.
  const maria = [
    // Oceanus Procellarum
    [0.24, 0.36, 0.16, 0.24, -0.18, 0.32],
    [0.28, 0.52, 0.12, 0.16, 0.10, 0.28],
    // Mare Imbrium
    [0.39, 0.31, 0.15, 0.13, -0.2, 0.36],
    // Mare Serenitatis
    [0.57, 0.31, 0.10, 0.095, 0.15, 0.34],
    // Mare Tranquillitatis
    [0.64, 0.47, 0.12, 0.105, -0.35, 0.33],
    // Mare Fecunditatis & Nectaris
    [0.74, 0.56, 0.085, 0.095, 0.2, 0.26],
    [0.65, 0.61, 0.06, 0.055, 0.0, 0.24],
    // Mare Crisium
    [0.80, 0.38, 0.062, 0.050, 0.2, 0.35],
    // Mare Nubium & Humorum
    [0.42, 0.63, 0.11, 0.085, 0.25, 0.25],
    [0.29, 0.66, 0.068, 0.060, -0.15, 0.26],
    // Mare Vaporum & Frigoris
    [0.48, 0.43, 0.07, 0.055, 0.0, 0.24],
    [0.48, 0.16, 0.19, 0.042, 0.05, 0.22],
  ];
  for (const [bx, by, rx, ry, rot, alpha] of maria) {
    g.save();
    g.translate(bx * S, by * S);
    g.rotate(rot);
    g.scale(rx * S, ry * S);
    const grad = g.createRadialGradient(-0.1, -0.1, 0.05, 0, 0, 1.0);
    grad.addColorStop(0, `rgba(92,98,116,${alpha})`);
    grad.addColorStop(0.58, `rgba(112,118,136,${alpha * 0.68})`);
    grad.addColorStop(0.86, `rgba(130,136,154,${alpha * 0.22})`);
    grad.addColorStop(1, 'rgba(130,136,154,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(0, 0, 1.0, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  // Tycho southern ray system: delicate bright ejecta rays across the lower hemisphere.
  const tx = 0.44 * S, ty = 0.78 * S;
  g.save();
  g.translate(tx, ty);
  for (let i = 0; i < 18; i++) {
    const a = -Math.PI + (i / 18) * Math.PI * 2 + (rnd() - 0.5) * 0.12;
    const len = (0.14 + rnd() * 0.34) * S;
    const grad = g.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    grad.addColorStop(0, 'rgba(255,252,244,0.34)');
    grad.addColorStop(0.45, 'rgba(244,240,232,0.11)');
    grad.addColorStop(1, 'rgba(244,240,232,0)');
    g.strokeStyle = grad;
    g.lineWidth = 1.6 + rnd() * 3.4;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * len, Math.sin(a) * len); g.stroke();
  }
  g.restore();

  // Named bright ray craters (Tycho, Copernicus, Kepler) + layered random craters.
  const drawCrater = (cx, cy, r, strength = 1.0, rays = false) => {
    const grad = g.createRadialGradient(cx - r * 0.18, cy - r * 0.18, r * 0.1, cx, cy, r * 1.35);
    grad.addColorStop(0, `rgba(96,102,118,${0.32 * strength})`);
    grad.addColorStop(0.54, `rgba(130,136,152,${0.12 * strength})`);
    grad.addColorStop(0.74, `rgba(246,243,234,${0.30 * strength})`);
    grad.addColorStop(1, 'rgba(246,243,234,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(cx, cy, r * 1.35, 0, Math.PI * 2); g.fill();
    if (rays) {
      const rHalo = g.createRadialGradient(cx, cy, r * 0.5, cx, cy, r * 3.2);
      rHalo.addColorStop(0, `rgba(255,252,242,${0.22 * strength})`);
      rHalo.addColorStop(1, 'rgba(255,252,242,0)');
      g.fillStyle = rHalo;
      g.beginPath(); g.arc(cx, cy, r * 3.2, 0, Math.PI * 2); g.fill();
    }
  };
  drawCrater(tx, ty, 0.022 * S, 1.25, true);
  drawCrater(0.35 * S, 0.45 * S, 0.019 * S, 1.05, true); // Copernicus
  drawCrater(0.26 * S, 0.47 * S, 0.012 * S, 0.85, true); // Kepler

  for (let i = 0; i < 88; i++) {
    const x = (0.08 + rnd() * 0.84) * S, y = (0.08 + rnd() * 0.84) * S;
    const dx = x / S - 0.5, dy = y / S - 0.5;
    if (dx * dx + dy * dy > 0.22) continue;
    const r = (0.004 + Math.pow(rnd(), 2.4) * 0.026) * S;
    drawCrater(x, y, r, 0.45 + rnd() * 0.55, false);
  }

  // Subtle highland fine grain so close-up crops look crisp and natural.
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() - 0.5) * 9;
    d[i] = Math.min(255, Math.max(0, d[i] + n));
    d[i + 1] = Math.min(255, Math.max(0, d[i + 1] + n));
    d[i + 2] = Math.min(255, Math.max(0, d[i + 2] + n));
  }
  g.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
