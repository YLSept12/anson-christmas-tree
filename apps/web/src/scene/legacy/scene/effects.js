// One-shot visual effects: bursts, fireworks, golden rain, shooting star,
// Santa fly-by. Each one is self-cleaning.
import * as THREE from 'three';
import { launchSantaState } from '@anson-tree/shared';
import { glowSprite, dotTexture } from './textures.js';
import { createSantaRig } from './sleigh.js';
import { surfacePoint, TREE } from './tree.js';

export function burst(ctx, position, colors, count = 130, speed = 3.2, life = 1.7, size = 0.09, gravity = -2.4) {
    if (!ctx || ctx.disposed || !ctx.scene) return;
    // A non-finite origin would build a NaN geometry and spam the console.
    if (!Number.isFinite(position.x + position.y + position.z)) return;
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      pos.set([position.x, position.y, position.z], i * 3);
      const a = Math.random() * Math.PI * 2;
      const e = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.35 + Math.random() * 0.85);
      vel[i * 3] = Math.sin(e) * Math.cos(a) * s;
      vel[i * 3 + 1] = Math.cos(e) * s + speed * 0.25;
      vel[i * 3 + 2] = Math.sin(e) * Math.sin(a) * s;
      c.set(colors[(Math.random() * colors.length) | 0]);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({
      size, map: dotTexture(), vertexColors: true, transparent: true, opacity: 1,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const points = new THREE.Points(g, m);
    ctx.scene.add(points);
    ctx.effects.push({ points, vel, born: ctx.elapsed, life, gravity });
  }

export function fireworks(ctx) {
    if (!ctx || ctx.disposed) return;
    const palette = [0xffd98a, 0xff8fa3, 0x8fd0ff, 0xb8ffb0, 0xe3b34e, 0xff6b6b];
    for (let i = 0; i < 5; i++) {
      setTimeout(() => {
        if (ctx.disposed) return;
        const p = new THREE.Vector3(
          (Math.random() - 0.5) * 9, 7.6 + Math.random() * 3.4, -3 - Math.random() * 4);
        burst(ctx, p, palette, 170, 3.6, 2.1, 0.1, -2.1);
      }, i * 340);
    }
  }
export function goldenRain(ctx) {
    if (!ctx || ctx.disposed) return;
    for (let i = 0; i < 6; i++) {
      setTimeout(() => {
        if (ctx.disposed) return;
        const p = new THREE.Vector3((Math.random() - 0.5) * 7, 8.6, (Math.random() - 0.5) * 4);
        burst(ctx, p, [0xffd98a, 0xe3b34e, 0xfff3d6], 90, 1.1, 2.8, 0.075, -1.5);
      }, i * 260);
    }
  }
const SPARKLE_POOL = 8;
const SPARKLE_COUNT = 46;
export function sparkleAt(ctx, theta, height, radius) {
    const p = surfacePoint(theta, height, radius + 0.08);
    p.y -= 0.17;
    if (!Number.isFinite(p.x + p.y + p.z)) return;
    const colors = [0xffd98a, 0xffffff, 0xffe9a8];
    let pool = ctx._sparklePool;
    if (!pool) {
      pool = ctx._sparklePool = { items: [], idx: 0 };
      for (let k = 0; k < SPARKLE_POOL; k++) {
        const pos = new Float32Array(SPARKLE_COUNT * 3);
        const col = new Float32Array(SPARKLE_COUNT * 3);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        const m = new THREE.PointsMaterial({
          size: 0.06, vertexColors: true, transparent: true, opacity: 1,
          blending: THREE.AdditiveBlending, depthWrite: false,
        });
        const points = new THREE.Points(g, m);
        points.frustumCulled = false;
        points.visible = false;
        ctx.scene.add(points);
        pool.items.push({ points, pos, col, vel: new Float32Array(SPARKLE_COUNT * 3) });
      }
    }
    const item = pool.items[pool.idx];
    pool.idx = (pool.idx + 1) % pool.items.length;
    const c = new THREE.Color();
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      item.pos.set([p.x, p.y, p.z], i * 3);
      const a = Math.random() * Math.PI * 2;
      const e = Math.acos(2 * Math.random() - 1);
      const s = 1.15 * (0.35 + Math.random() * 0.85);
      item.vel[i * 3] = Math.sin(e) * Math.cos(a) * s;
      item.vel[i * 3 + 1] = Math.cos(e) * s + 1.15 * 0.25;
      item.vel[i * 3 + 2] = Math.sin(e) * Math.sin(a) * s;
      c.set(colors[(Math.random() * colors.length) | 0]);
      item.col.set([c.r, c.g, c.b], i * 3);
    }
    item.points.geometry.getAttribute('position').needsUpdate = true;
    item.points.geometry.getAttribute('color').needsUpdate = true;
    item.points.material.opacity = 1;
    item.points.visible = true;
    ctx.effects = ctx.effects.filter((f) => f.handle !== item);
    ctx.effects.push({ points: item.points, vel: item.vel, born: ctx.elapsed, life: 1.15, gravity: -0.7, pooled: true, handle: item });
}
export function snowAvalanche(ctx) {
    ctx.snowBoostUntil = ctx.elapsed + 4.5;
    const p = new THREE.Vector3(0, TREE.topY, 0);
    burst(ctx, p, [0xffffff, 0xdce8f7], 240, 2.6, 2.6, 0.085, -3.4);
  }
export function rainbowWave(ctx) { ctx.rainbowUntil = ctx.elapsed + 6; }

const METEOR_SEGS = 24;
const METEOR_DUR = 2.4;

function horizontalSkyBasis(camera) {
  const fwd = new THREE.Vector3();
  camera.getWorldDirection(fwd);
  fwd.y = 0;
  if (fwd.lengthSq() < 1e-6) {
    fwd.set(0, 0, -1);
  } else {
    fwd.normalize();
  }
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const aspect = camera.aspect || 1;
  return { fwd, right, tanH, aspect };
}

function meteorTailGeometry() {
  const count = (METEOR_SEGS + 1) * 2;
  const pos = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const idx = [];
  for (let i = 0; i <= METEOR_SEGS; i++) {
    const u = i / METEOR_SEGS;
    uv[i * 4] = u; uv[i * 4 + 1] = 0;
    uv[i * 4 + 2] = u; uv[i * 4 + 3] = 1;
    if (i < METEOR_SEGS) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function spawnMeteorEmbers(ctx, origin, dir, count) {
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const palette = [0xffffff, 0xcff2ff, 0xffe9b8, 0x9fd8ff];
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    pos.set([
      origin.x + (Math.random() - 0.5) * 0.25,
      origin.y + (Math.random() - 0.5) * 0.25,
      origin.z + (Math.random() - 0.5) * 0.15,
    ], i * 3);
    const drift = 0.7 + Math.random() * 1.4;
    vel[i * 3] = -dir.x * drift + (Math.random() - 0.5) * 0.9;
    const rawVy = -dir.y * drift + (Math.random() - 0.5) * 0.7;
    vel[i * 3 + 1] = origin.y < 10.2 ? Math.max(0, rawVy) : rawVy;
    vel[i * 3 + 2] = -dir.z * drift + (Math.random() - 0.5) * 0.4;
    c.set(palette[(Math.random() * palette.length) | 0]);
    col.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({
    size: 0.28, map: dotTexture(), vertexColors: true, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });
  const points = new THREE.Points(g, m);
  points.frustumCulled = false;
  points.renderOrder = 2;
  ctx.scene.add(points);
  ctx.effects.push({ points, vel, born: ctx.elapsed, life: 0.65 + Math.random() * 0.25, gravity: -0.35 });
}

export function shootingStar(ctx, opts = {}) {
  if (ctx.shooting) return;
  const { fwd, right, tanH, aspect } = horizontalSkyBasis(ctx.camera);
  // Independent of camera pitch/polar: place the meteor in the far high sky
  // facing the viewer horizontally, strictly above mountain ridges (~7.4 m) and TREE.topY (~5.7 m).
  const dist = opts.dist
    ? THREE.MathUtils.clamp(opts.dist, 34, 42)
    : (36.5 + Math.random() * 3.5);
  const camHorizDist = Math.hypot(ctx.camera.position.x, ctx.camera.position.z);
  const viewDist = camHorizDist + dist;
  const visibleHalfW = viewDist * tanH * aspect;
  const spanX = aspect > 1.0 ? visibleHalfW * 0.64 : visibleHalfW * 0.78;
  const minStartY = opts.fromMoon ? 13.0 : 13.5;
  const minEndY = 9.5;
  const jitter = (Math.random() - 0.5) * (opts.fromMoon ? 0.4 : 0.8);

  let startX = spanX;
  let endX = -spanX;
  let startY = Math.max(minStartY, 13.8 + jitter);
  let endY = Math.max(minEndY, Math.min(startY - 2.6, 9.8 + jitter * 0.4));

  if (opts.fromMoon && ctx.moonGroup) {
    const toMoon = ctx.moonGroup.position.clone();
    toMoon.y = 0;
    if (toMoon.lengthSq() > 1e-4) {
      const moonDirH = toMoon.normalize();
      if (moonDirH.dot(fwd) > 0.2) {
        const moonX = moonDirH.dot(right) * dist;
        const clampedMoonX = THREE.MathUtils.clamp(moonX, -spanX * 0.9, spanX * 0.9);
        if (clampedMoonX < 0) {
          startX = clampedMoonX + spanX * 0.12;
          endX = Math.max(startX + spanX * 1.1, spanX * 0.88);
        } else {
          startX = clampedMoonX - spanX * 0.12;
          endX = Math.min(startX - spanX * 1.1, -spanX * 0.88);
        }
        startY = Math.max(minStartY, 13.2 + jitter * 0.5);
        endY = Math.max(minEndY, Math.min(startY - 2.4, 9.7 + jitter * 0.3));
      }
    }
  }

  const start = new THREE.Vector3()
    .addScaledVector(fwd, dist)
    .addScaledVector(right, startX);
  start.y = startY;
  const end = new THREE.Vector3()
    .addScaledVector(fwd, dist)
    .addScaledVector(right, endX);
  end.y = endY;

  const delta = end.clone().sub(start);
  const dir = delta.clone().normalize();
  const tailLen = Math.min(11.0, Math.max(6.5, spanX * 0.92));

  const group = new THREE.Group();
  group.name = 'shooting-star';
  group.renderOrder = 2;

  const tailGeo = meteorTailGeometry();
  const tailMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec2 vUv;
      uniform float uAlpha; uniform float uTime;
      void main(){
        float u = vUv.x;
        float v = abs(vUv.y - 0.5) * 2.0;
        float coreLine = exp(-v * v * 32.0);
        float glowBand = exp(-v * v * 4.8);
        float lenFade = pow(max(0.0, 1.0 - u), 1.55);
        float shimmer = 0.88 + 0.12 * sin(u * 42.0 - uTime * 20.0);
        vec3 cHead = vec3(1.0, 0.99, 0.95);
        vec3 cMid = vec3(0.62, 0.92, 1.0);
        vec3 cTail = vec3(0.84, 0.90, 1.0);
        vec3 col = mix(cHead, cMid, smoothstep(0.0, 0.42, u));
        col = mix(col, cTail, smoothstep(0.38, 0.94, u));
        col = mix(col, vec3(1.0, 1.0, 0.97), coreLine * (1.0 - u * 0.65) * 0.6);
        float a = (coreLine * 0.98 + glowBand * 0.58) * lenFade * shimmer * uAlpha;
        gl_FragColor = vec4(col, a);
      }`,
  });
  const tailMesh = new THREE.Mesh(tailGeo, tailMat);
  tailMesh.frustumCulled = false;
  tailMesh.renderOrder = 2;
  group.add(tailMesh);

  const headGroup = new THREE.Group();
  headGroup.position.copy(start);
  const core = glowSprite(0xffffff, 1.25, 1.0);
  const aura = glowSprite(0x9ee8ff, 3.0, 0.65);
  const flareH = glowSprite(0xfff5e0, 1.0, 0.68);
  flareH.scale.set(2.9, 0.2, 1);
  const flareV = glowSprite(0xdcf5ff, 1.0, 0.54);
  flareV.scale.set(0.2, 2.2, 1);
  const sprites = [core, aura, flareH, flareV];
  sprites.forEach((sp) => {
    sp.material.fog = false;
    sp.renderOrder = 3;
    headGroup.add(sp);
  });
  group.add(headGroup);
  ctx.scene.add(group);

  ctx.shooting = {
    group, headGroup, head: core, sprites, tailMesh, tailMat, tailGeo,
    born: ctx.elapsed, dur: METEOR_DUR, start, end, headPos: start.clone(), dir,
    travelDist: delta.length(), tailLen, nextEmberAt: ctx.elapsed,
  };
}

export function updateShootingStar(ctx, t) {
  const s = ctx.shooting;
  if (!s) return;
  const age = t - s.born;
  if (age > s.dur) {
    ctx.scene.remove(s.group);
    s.tailGeo.dispose();
    s.tailMat.dispose();
    s.sprites.forEach((sp) => sp.material.dispose());
    ctx.shooting = null;
    return;
  }
  const u = Math.min(1, age / s.dur);
  // Slight smooth acceleration early, graceful glide across the sky
  const eased = u * (1.12 - 0.12 * u);
  const headPos = s.start.clone().lerp(s.end, eased);
  s.headPos.copy(headPos);
  const fadeIn = THREE.MathUtils.smoothstep(age, 0.0, 0.16);
  const fadeOut = 1 - Math.pow(Math.max(0, (u - 0.62) / 0.38), 1.7);
  const alpha = fadeIn * fadeOut;

  s.headGroup.position.copy(headPos);
  const pulse = 0.92 + 0.12 * Math.sin(t * 28.0);
  s.sprites[0].scale.setScalar((1.15 + 0.28 * fadeIn) * pulse);
  s.sprites[0].material.opacity = Math.min(1, alpha * 1.05);
  s.sprites[1].scale.setScalar((2.8 + 0.45 * fadeIn) * (0.95 + 0.08 * Math.sin(t * 17.0)));
  s.sprites[1].material.opacity = alpha * 0.65;
  s.sprites[2].scale.set(2.9 * (0.85 + 0.25 * fadeIn), 0.2, 1);
  s.sprites[2].material.opacity = alpha * 0.68;
  s.sprites[3].scale.set(0.2, 2.15 * (0.85 + 0.25 * fadeIn), 1);
  s.sprites[3].material.opacity = alpha * 0.52;

  // Rebuild billboarded ribbon vertices facing the live camera
  const toCam = ctx.camera.position.clone().sub(headPos).normalize();
  const side = new THREE.Vector3().crossVectors(s.dir, toCam).normalize();
  const activeTail = Math.min(s.tailLen, Math.max(0.45, s.travelDist * eased + 0.55));
  const posAttr = s.tailGeo.getAttribute('position');
  const arr = posAttr.array;
  for (let i = 0; i <= METEOR_SEGS; i++) {
    const f = i / METEOR_SEGS;
    const distBack = f * activeTail;
    const halfW = (0.44 * (1 - f * 0.88) + 0.03) * (0.9 + 0.15 * fadeIn);
    const cx = headPos.x - s.dir.x * distBack;
    const cy = headPos.y - s.dir.y * distBack;
    const cz = headPos.z - s.dir.z * distBack;
    const k = i * 6;
    arr[k] = cx - side.x * halfW;
    arr[k + 1] = cy - side.y * halfW;
    arr[k + 2] = cz - side.z * halfW;
    arr[k + 3] = cx + side.x * halfW;
    arr[k + 4] = cy + side.y * halfW;
    arr[k + 5] = cz + side.z * halfW;
  }
  posAttr.needsUpdate = true;
  s.tailMat.uniforms.uAlpha.value = alpha;
  s.tailMat.uniforms.uTime.value = t;

  if (t >= s.nextEmberAt && alpha > 0.15) {
    s.nextEmberAt = t + (ctx.quality === 'saver' ? 0.08 : 0.045);
    const count = ctx.quality === 'saver' ? 3 : 6;
    spawnMeteorEmbers(ctx, headPos, s.dir, count);
  }
}

export function launchSanta(ctx, opts = {}) {
  if (!ctx || ctx.disposed || !ctx.santaMachine) return;
  const launchOpts = {
    isHolidayWindow: Boolean(ctx.santaHolidayWindow),
    ...(opts && opts.holiday !== undefined ? { holiday: Boolean(opts.holiday) } : {}),
  };
  const res = launchSantaState(ctx.santaMachine, launchOpts);
  ctx.santaMachine = res.state;
  if (res.events.enteredHerald) {
    createSantaRig(ctx);
    if (typeof ctx.onSantaEvent === 'function') {
      ctx.onSantaEvent({ type: 'herald', mode: res.state.mode });
    }
  }
}


