// Snow field: physically-lit rolling snow with procedural albedo + normal maps,
// soft drifts around the clearing, a trodden path from cabin to tree and fine
// ice sparkles. Contact shadows and warm pools are painted in decals.js.
import * as THREE from 'three';
import { snowGroundTextures, dotTexture } from './textures.js';

export function buildGround(ctx) {
  const { scene, q } = ctx;
  const { map, normalMap } = snowGroundTextures();
  map.repeat.set(18, 18);
  normalMap.repeat.set(18, 18);

  // ---------- rolling snow (inner clearing stays flat for props/decals) ----------
  const SIZE = 96, SEG = 112;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const k = THREE.MathUtils.smoothstep(r, 9.5, 23);
    const hills = (Math.sin(x * 0.15 + 1.3) * Math.cos(z * 0.13) * 1.15 +
      Math.sin(x * 0.08 - z * 0.10 + 0.8) * 0.85 + Math.cos(x * 0.27 + z * 0.23) * 0.32) * k;
    // tiny wind-packed variation inside the clearing, kept under the decal plane
    const inner = 1 - THREE.MathUtils.smoothstep(r, 6.5, 11);
    const gentle = (Math.sin(x * 1.3 + 0.4) * Math.cos(z * 1.15) * 0.022 +
      Math.sin(x * 2.1 - z * 1.7) * 0.012) * inner;
    // slight bowl so the foreground reads as a snow clearing
    const bowl = Math.min(0.10, r * r * 0.0012) * (1 - k);
    pos.setY(i, hills + gentle - 0.026 - bowl);
  }
  geo.computeVertexNormals();

  // Lambert keeps the huge snow plane cheap under software GL; the surface
  // is matte anyway and still takes the theme colour + scene lights.
  const groundMat = new THREE.MeshLambertMaterial({
    color: 0xbccadf, map, normalMap, normalScale: new THREE.Vector2(0.5, 0.5),
    emissive: 0x050b18, emissiveIntensity: 0.35,
  });
  const ground = new THREE.Mesh(geo, groundMat);
  ground.name = 'snow-ground';
  ground.receiveShadow = true;
  scene.add(ground);
  ctx.ground = ground;

  // ---------- trodden path from the cabin door to the tree ----------
  const pathCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-4.75, 0, -2.35),
    new THREE.Vector3(-4.35, 0, -0.9),
    new THREE.Vector3(-3.45, 0, 0.55),
    new THREE.Vector3(-2.15, 0, 1.55),
    new THREE.Vector3(-0.6, 0, 2.25),
  ]);
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const pg = c.getContext('2d');
  const grad = pg.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(0.22, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.9)'); grad.addColorStop(0.78, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  // rotate gradient by drawing vertical bands instead (u across width = x)
  pg.clearRect(0, 0, 64, 256);
  const g2 = pg.createLinearGradient(0, 0, 64, 0);
  g2.addColorStop(0, 'rgba(255,255,255,0)'); g2.addColorStop(0.28, 'rgba(255,255,255,0.5)');
  g2.addColorStop(0.5, 'rgba(255,255,255,0.88)'); g2.addColorStop(0.72, 'rgba(255,255,255,0.5)');
  g2.addColorStop(1, 'rgba(255,255,255,0)');
  pg.fillStyle = g2; pg.fillRect(0, 0, 64, 256);
  // soft streaks / boot scuffs along the length
  let ss = 7;
  const srnd = () => { ss = (ss * 1664525 + 1013904223) >>> 0; return ss / 4294967296; };
  for (let i = 0; i < 90; i++) {
    pg.fillStyle = `rgba(255,255,255,${0.04 + srnd() * 0.10})`;
    pg.beginPath();
    pg.ellipse(10 + srnd() * 44, srnd() * 256, 2 + srnd() * 5, 8 + srnd() * 24, srnd() * 0.6 - 0.3, 0, Math.PI * 2);
    pg.fill();
  }
  const pathTex = new THREE.CanvasTexture(c);
  pathTex.wrapT = THREE.RepeatWrapping;
  pathTex.colorSpace = THREE.SRGBColorSpace;
  const PSEG = 70, ppos = [], puv = [], pidx = [];
  for (let i = 0; i <= PSEG; i++) {
    const t = i / PSEG;
    const p = pathCurve.getPoint(t);
    const tan = pathCurve.getTangent(t);
    const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    const width = 0.42 + 0.16 * Math.sin(t * 9.0) + 0.10 * Math.sin(t * 21.0 + 1.0);
    for (const s of [-1, 1]) {
      const q2 = p.clone().addScaledVector(side, s * width);
      ppos.push(q2.x, 0.012, q2.z);
      puv.push(s * 0.5 + 0.5, t * 5.0);
    }
    if (i < PSEG) {
      const a = i * 2;
      pidx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.Float32BufferAttribute(ppos, 3));
  pgeo.setAttribute('uv', new THREE.Float32BufferAttribute(puv, 2));
  pgeo.setIndex(pidx);
  pgeo.computeVertexNormals();
  const pathMat = new THREE.MeshStandardMaterial({
    map: pathTex, color: 0xaebdd2, roughness: 0.9, metalness: 0.0,
    transparent: true, opacity: 0.52, depthWrite: false, envMapIntensity: 0.2,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const path = new THREE.Mesh(pgeo, pathMat);
  path.rotation.x = 0; // already built flat in XZ
  path.renderOrder = 1;
  path.receiveShadow = true;
  path.name = 'cabin-path';
  scene.add(path);

  // ---------- fine ice sparkles skittering over the snow ----------
  const n = q.stars > 500 ? 360 : 160;
  const sp = new Float32Array(n * 3);
  const ph = new Float32Array(n);
  const sz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, r = 1.4 + Math.pow(Math.random(), 0.75) * 16;
    sp[i * 3] = Math.cos(a) * r;
    sp[i * 3 + 1] = 0.04;
    sp[i * 3 + 2] = Math.sin(a) * r;
    ph[i] = Math.random() * Math.PI * 2;
    sz[i] = 0.035 + Math.pow(Math.random(), 2) * 0.08;
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sg.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  sg.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
  ctx.sparkleUniforms = { uTime: { value: 0 }, uPxPerUnit: { value: 1500 }, uOpacity: { value: 1 } };
  scene.add(new THREE.Points(sg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: ctx.sparkleUniforms,
    vertexShader: `attribute float aPhase; attribute float aSize; varying float vTw; uniform float uTime; uniform float uPxPerUnit;
      void main(){
        float wave = sin(uTime * 0.8 + aPhase * 5.0);
        vTw = pow(max(0.0, wave), 10.0) + 0.10 * pow(max(0.0, sin(uTime * 1.3 + aPhase * 9.0)), 6.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = uPxPerUnit * aSize * (0.25 + vTw) / max(0.5, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying float vTw;
      uniform float uOpacity;
      void main(){
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv) * 2.0;
        float cross = pow(max(0.0, 1.0 - abs(uv.x) * 14.0), 2.0) * pow(max(0.0, 1.0 - abs(uv.y) * 2.6), 2.0)
                    + pow(max(0.0, 1.0 - abs(uv.y) * 14.0), 2.0) * pow(max(0.0, 1.0 - abs(uv.x) * 2.6), 2.0);
        float a = (pow(max(0.0, 1.0 - d), 2.4) + cross * 0.7) * vTw;
        gl_FragColor = vec4(vec3(0.78, 0.86, 0.96), a * 0.62 * uOpacity);
      }`,
  })));
}

export { dotTexture };
