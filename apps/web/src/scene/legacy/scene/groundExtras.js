// Mid-ground dressing, kept sparse: a small snowman, three warm path lanterns
// leading from the cabin to the tree, and (T11/T14) a quiet right-side winter
// vignette (bench, Victorian streetlamp, steaming hot cocoa, perched robin,
// glassy parallax frozen pond with snow-bank rim & frosted reeds, outer rustic
// fence & low frosted pines).
import * as THREE from 'three';
import { glowSprite, glowTexture } from './textures.js';
import { LAYOUT } from './layout.js';
import { physical, standard, registerEnvMaterial } from './pbr.js';
import { loadGLB, disposeObjectGeometries } from './meshLoader.js';
import { ASSET_URLS } from '../../assets.js';

// Matches the terrain elevation in ground.js so outer props sit flush in snow.
function groundYAt(x, z) {
  const r = Math.hypot(x, z);
  const k = THREE.MathUtils.smoothstep(r, 9.5, 23);
  const hills = (Math.sin(x * 0.15 + 1.3) * Math.cos(z * 0.13) * 1.15 +
    Math.sin(x * 0.08 - z * 0.10 + 0.8) * 0.85 + Math.cos(x * 0.27 + z * 0.23) * 0.32) * k;
  const inner = 1 - THREE.MathUtils.smoothstep(r, 6.5, 11);
  const gentle = (Math.sin(x * 1.3 + 0.4) * Math.cos(z * 1.15) * 0.022 +
    Math.sin(x * 2.1 - z * 1.7) * 0.012) * inner;
  const bowl = Math.min(0.10, r * r * 0.0012) * (1 - k);
  return hills + gentle - 0.026 - bowl;
}

// Sculpted 4-tier frosted dwarf pine geometry (2 draw calls total via InstancedMesh).
function dwarfPineGeometries() {
  const makeTiered = (isSnow) => {
    const pos = [];
    const idx = [];
    const TIERS = 4;
    const SEG = 9;
    const push = (x, y, z) => { pos.push(x, y, z); return pos.length / 3 - 1; };
    for (let t = 0; t < TIERS; t++) {
      const f = t / (TIERS - 1);
      const yTop = (isSnow ? 0.34 : 0.30) + f * 0.62;
      const yBot = (isSnow ? 0.18 : 0.09) + f * 0.60;
      const rad = (isSnow ? 0.35 : 0.41) * Math.pow(1 - f * 0.72, 1.0) + 0.04;
      const apex = push(0, yTop + (1 - f) * 0.09, 0);
      const ring = [];
      for (let s = 0; s < SEG; s++) {
        const a = (s / SEG) * Math.PI * 2 + t * 0.55;
        const jag = s % 2 === 0 ? 1.0 : 0.78;
        const rr = rad * jag * (0.92 + 0.12 * Math.sin(s * 2.4 + t * 1.7));
        ring.push(push(Math.cos(a) * rr, yBot - (s % 2 ? 0.035 : 0), Math.sin(a) * rr));
      }
      for (let s = 0; s < SEG; s++) idx.push(apex, ring[s], ring[(s + 1) % SEG]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };
  return { bough: makeTiered(false), snow: makeTiered(true) };
}

const POND_RX = 1.54, POND_RZ = 1.04, POND_ROT_Y = -0.28;
function pondWobble(a) {
  return 1 + 0.085 * Math.sin(a * 2 + 0.45) + 0.055 * Math.cos(a * 3 - 0.72) + 0.028 * Math.sin(a * 5 + 1.15);
}
function pondLocalXZ(a, rScale) {
  const wob = pondWobble(a) * rScale;
  return [Math.cos(a) * POND_RX * wob, Math.sin(a) * POND_RZ * wob];
}
function pondLocalToWorld(px, pz, lx, lz) {
  const cy = Math.cos(POND_ROT_Y), sy = Math.sin(POND_ROT_Y);
  return [px + lx * cy + lz * sy, pz - lx * sy + lz * cy];
}

function appendIndexedBuffer(buf, geo, colFn) {
  const p = geo.attributes.position;
  const base = buf.pos.length / 3;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    buf.pos.push(v.x, v.y, v.z);
    const [r, g, b] = colFn(v, i);
    buf.col.push(r, g, b);
  }
  const idx = geo.index;
  if (idx) {
    for (let i = 0; i < idx.count; i++) buf.idx.push(base + idx.getX(i));
  } else {
    for (let i = 0; i < p.count; i++) buf.idx.push(base + i);
  }
}

function appendRiverStone(stoneBuf, snowBuf, cx, cy, cz, rx, ry, rz, yaw, seed) {
  const cYaw = Math.cos(yaw), sYaw = Math.sin(yaw);
  const deform = (geo, capMode) => {
    const p = geo.attributes.position;
    const nyList = [];
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = Math.sin(x * 3.1 + seed) * Math.cos(z * 2.7 - seed * 0.6) * 0.12
              + Math.sin(y * 4.2 + x * 2.1 + seed * 1.3) * 0.06;
      const rad = 1 + n;
      if (capMode) {
        const up = Math.max(0, y);
        const rim = Math.min(1, up * 2.2);
        const sx = x * rad * rx * 0.90;
        const sz = z * rad * rz * 0.90;
        const sy = (0.34 + up * 0.60) * rad * ry + 0.012 * rim;
        nyList.push(up);
        p.setXYZ(i, cx + sx * cYaw + sz * sYaw, cy + sy, cz - sx * sYaw + sz * cYaw);
      } else {
        const sx = x * rad * rx;
        const sz = z * rad * rz;
        const sy = y * (y > 0 ? 0.80 : 0.60) * rad * ry;
        nyList.push(THREE.MathUtils.clamp((y + 0.65) / 1.45, 0, 1));
        p.setXYZ(i, cx + sx * cYaw + sz * sYaw, cy + sy, cz - sx * sYaw + sz * cYaw);
      }
    }
    p.needsUpdate = true;
    geo.computeVertexNormals();
    return nyList;
  };
  const sGeo = new THREE.SphereGeometry(1, 16, 12);
  const sH = deform(sGeo, false);
  appendIndexedBuffer(stoneBuf, sGeo, (_, i) => {
    const k = 0.58 + 0.42 * sH[i];
    return [0.16 * k, 0.21 * k, 0.29 * k];
  });
  sGeo.dispose();

  const cGeo = new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.46);
  const cH = deform(cGeo, true);
  appendIndexedBuffer(snowBuf, cGeo, (_, i) => {
    const k = 0.72 + 0.28 * cH[i];
    return [0.70 * k, 0.78 * k, 0.90 * k];
  });
  cGeo.dispose();
}

function buildIndexedGeo(buf) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  geo.setIndex(buf.idx);
  geo.computeVertexNormals();
  return geo;
}

function buildIcePond(ctx) {
  const [px, pz] = LAYOUT.pond;
  const SEG = 64, RINGS = 8;
  const icePos = [0, 0, 0], iceUv = [0, 0], iceIdx = [];
  for (let r = 1; r <= RINGS; r++) {
    const rf = r / RINGS;
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const [lx, lz] = pondLocalXZ(a, rf * 0.97);
      icePos.push(lx, 0, lz);
      iceUv.push(Math.cos(a) * rf, Math.sin(a) * rf);
    }
  }
  for (let i = 0; i < SEG; i++) iceIdx.push(0, 1 + ((i + 1) % SEG), 1 + i);
  for (let r = 1; r < RINGS; r++) {
    const prev = 1 + (r - 1) * SEG, cur = 1 + r * SEG;
    for (let i = 0; i < SEG; i++) {
      const next = (i + 1) % SEG;
      iceIdx.push(prev + i, prev + next, cur + i, prev + next, cur + next, cur + i);
    }
  }
  const iceGeo = new THREE.BufferGeometry();
  iceGeo.setAttribute('position', new THREE.Float32BufferAttribute(icePos, 3));
  iceGeo.setAttribute('uv', new THREE.Float32BufferAttribute(iceUv, 2));
  iceGeo.setIndex(iceIdx);
  iceGeo.computeVertexNormals();

  const [lx, lz] = LAYOUT.streetlamp;
  const lampRefWorld = ctx.streetlampLanternWorld
    ? ctx.streetlampLanternWorld.clone()
    : new THREE.Vector3(lx - 0.35, 2.48, lz + 0.30);

  const pondMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMoonDir: { value: new THREE.Vector3(-0.50, 0.72, -0.48).normalize() },
      uLampPos: { value: lampRefWorld },
      uTreePos: { value: new THREE.Vector3(0, 2.6, 0) },
      uTime: { value: 0 },
      uDaylight: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUnit;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      void main() {
        vUnit = uv;
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec2 vUnit;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      uniform vec3 uMoonDir, uLampPos, uTreePos;
      uniform float uTime, uDaylight;
      float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
      float vnoise(vec2 p){
        vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x), mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x), f.y);
      }
      float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<3;i++){ s+=a*vnoise(p); p=p*2.07+vec2(3.7,5.1); a*=0.5; } return s; }
      float crackLayer(vec2 p){
        vec2 q=p+vec2(fbm(p*1.4)-0.5,fbm(p*1.4+9.2)-0.5)*0.55;
        float w1=abs(sin(q.x*3.2+q.y*1.7+fbm(q*2.6)*2.4));
        float w2=abs(sin(q.x*1.9-q.y*3.4+fbm(q*3.1+4.0)*2.1));
        return (1.0-smoothstep(0.0,0.036,min(w1,w2)))*smoothstep(0.38,0.68,fbm(p*2.2+1.8));
      }
      void main() {
        float d = length(vUnit);
        float edge = smoothstep(1.01, 0.85, d);
        float rimFrost = smoothstep(0.76, 0.99, d);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec2 nGrad = vec2(
          sin(vLocalPos.x*4.2+vLocalPos.z*2.6)*0.02 + (vnoise(vLocalPos.xz*3.6)-0.5)*0.015,
          cos(vLocalPos.z*4.0-vLocalPos.x*2.4)*0.02 + (vnoise(vLocalPos.xz*3.6+7.3)-0.5)*0.015
        );
        vec3 N = normalize(vec3(nGrad.x, 1.0, nGrad.y));
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);

        vec2 par = V.xz / (abs(V.y) + 0.40);
        float deepSwirl = fbm(vLocalPos.xz * 1.7 - par * 0.24 + vec2(0.4, -0.2));
        float midCloud = fbm(vLocalPos.xz * 2.9 - par * 0.10 + 4.2);
        float bubA = smoothstep(0.77, 0.94, vnoise(vLocalPos.xz * 6.8 - par * 0.12)) * smoothstep(0.92, 0.35, d);
        float bubB = smoothstep(0.80, 0.96, vnoise(vLocalPos.xz * 8.6 - par * 0.26 + 12.1)) * smoothstep(0.88, 0.20, d);
        float cracks = crackLayer(vLocalPos.xz * 1.65) * smoothstep(0.95, 0.24, d);

        vec3 deepCol = mix(vec3(0.003, 0.010, 0.034), vec3(0.11, 0.24, 0.42), uDaylight);
        vec3 shallow = mix(vec3(0.018, 0.060, 0.148), vec3(0.32, 0.52, 0.70), uDaylight);
        vec3 frostCol = mix(vec3(0.18, 0.26, 0.38), vec3(0.62, 0.72, 0.82), uDaylight);
        vec3 col = mix(deepCol, shallow, clamp(smoothstep(0.24, 0.90, d)*0.62 + deepSwirl*0.26 + midCloud*0.14, 0.0, 1.0));
        col += vec3(0.12, 0.25, 0.44) * (bubA * 0.36 + bubB * 0.20);
        col += vec3(0.42, 0.64, 0.90) * cracks * 0.56;
        float frostNoise = smoothstep(0.28, 0.84, fbm(vLocalPos.xz*4.8+2.1)*0.55 + rimFrost*0.88);
        col = mix(col, frostCol, frostNoise * rimFrost * 0.78 + fresnel * 0.16);

        float moonSpec = pow(max(dot(N, normalize(uMoonDir + V)), 0.0), 96.0) * 1.15
                       + pow(max(dot(N, normalize(uMoonDir + V)), 0.0), 22.0) * 0.12;
        float glint = smoothstep(0.945, 0.996, vnoise(vLocalPos.xz * 15.0 + uTime * 0.14))
                    * (1.0 - rimFrost) * (0.55 + 0.45 * sin(uTime * 2.4 + vLocalPos.x * 9.0));
        float lampD = length(uLampPos - vWorldPos);
        float lampAtt = clamp(1.0 - (lampD - 1.6) / 7.0, 0.16, 1.0);
        vec3 HLamp = normalize(normalize(uLampPos - vWorldPos) + V);
        float lampSpec = (pow(max(dot(N, HLamp), 0.0), 62.0) * 1.05
                       + pow(max(dot(N, HLamp), 0.0), 18.0) * 0.09) * lampAtt;
        float treeSpec = pow(max(dot(N, normalize(normalize(uTreePos - vWorldPos) + V)), 0.0), 30.0) * 0.07;

        float nightLampMul = 1.0 - uDaylight * 0.72;
        col += vec3(0.72, 0.86, 1.0) * (moonSpec + glint * 0.45);
        col += vec3(1.0, 0.64, 0.24) * (lampSpec + treeSpec) * nightLampMul;

        gl_FragColor = vec4(col, edge * 0.985);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  ctx.pondUniforms = pondMat.uniforms;

  const pondY = groundYAt(px, pz) + 0.038;
  const pond = new THREE.Mesh(iceGeo, pondMat);
  pond.position.set(px, pondY, pz);
  pond.rotation.y = POND_ROT_Y;
  pond.renderOrder = 2;
  pond.name = 'ice-pond';
  ctx.scene.add(pond);

  // Soft-blended sculpted snow-bank rim melting seamlessly into snowfield
  const bankR = [0.89, 0.96, 1.05, 1.18, 1.36];
  const bankH = [-0.012, 0.022, 0.062, 0.028, -0.008];
  const bankA = [0.70, 0.98, 0.94, 0.56, 0.0];
  const bankPos = [], bankCol = [], bankAlpha = [], bankIdx = [];
  for (let ri = 0; ri < bankR.length; ri++) {
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const [lx0, lz0] = pondLocalXZ(a, bankR[ri]);
      const [wx, wz] = pondLocalToWorld(px, pz, lx0, lz0);
      const drift = (ri === 2 ? 0.026 : ri === 1 || ri === 3 ? 0.014 : 0.0)
        * (0.55 + 0.45 * Math.sin(a * 3.0 + 0.8) + 0.30 * Math.cos(a * 5.0 - 1.1));
      const gy = groundYAt(wx, wz);
      const y = ri === 0 ? pondY - 0.006 : gy + 0.032 + bankH[ri] + drift;
      bankPos.push(wx, y, wz);
      bankAlpha.push(bankA[ri]);
      if (ri === 0) bankCol.push(0.08, 0.14, 0.24);
      else if (ri === 1) bankCol.push(0.18, 0.24, 0.35);
      else if (ri === 2) bankCol.push(0.26, 0.33, 0.44);
      else bankCol.push(0.14, 0.20, 0.30);
    }
  }
  for (let ri = 0; ri < bankR.length - 1; ri++) {
    for (let i = 0; i < SEG; i++) {
      const n = (i + 1) % SEG, a = ri * SEG + i, b = ri * SEG + n, c = (ri + 1) * SEG + i, d = (ri + 1) * SEG + n;
      bankIdx.push(a, b, c, b, d, c);
    }
  }
  const bankGeo = new THREE.BufferGeometry();
  bankGeo.setAttribute('position', new THREE.Float32BufferAttribute(bankPos, 3));
  bankGeo.setAttribute('color', new THREE.Float32BufferAttribute(bankCol, 3));
  bankGeo.setAttribute('aAlpha', new THREE.Float32BufferAttribute(bankAlpha, 1));
  bankGeo.setIndex(bankIdx);
  bankGeo.computeVertexNormals();
  const bankMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    uniforms: {
      uLampPos: pondMat.uniforms.uLampPos,
      uMoonDir: pondMat.uniforms.uMoonDir,
    },
    vertexShader: /* glsl */`
      attribute float aAlpha;
      varying vec3 vColor, vNormal, vWorld;
      varying float vAlpha;
      void main(){
        vColor = color;
        vAlpha = aAlpha;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uLampPos, uMoonDir;
      varying vec3 vColor, vNormal, vWorld;
      varying float vAlpha;
      void main(){
        float moon = max(dot(vNormal, uMoonDir), 0.0) * 0.40 + 0.38;
        vec3 toLamp = uLampPos - vWorld;
        float ld = length(toLamp);
        float lamp = max(dot(vNormal, toLamp / max(ld, 0.001)), 0.0) * clamp(1.0 - ld / 6.0, 0.0, 1.0) * 0.35;
        vec3 col = vColor * moon + vec3(0.90, 0.62, 0.32) * lamp * 0.32;
        gl_FragColor = vec4(col, vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const bankMesh = new THREE.Mesh(bankGeo, bankMat);
  bankMesh.name = 'pond-bank';
  bankMesh.renderOrder = 1;
  bankMesh.frustumCulled = false;
  ctx.scene.add(bankMesh);

  // Smooth river stones + domed snow caps (2 merged draw calls)
  const stoneBuf = { pos: [], col: [], idx: [] };
  const snowBuf = { pos: [], col: [], idx: [] };
  const stoneSpecs = [
    [-1.42, -0.26, 0.27, 0.135, 0.21, 0.55, 1.1],
    [-1.20, -0.58, 0.18, 0.095, 0.15, 1.40, 2.3],
    [-1.10, -0.05, 0.13, 0.072, 0.11, 2.25, 3.7],
    [0.82, -0.90, 0.26, 0.13, 0.20, 0.35, 4.9],
    [1.14, -0.62, 0.19, 0.10, 0.15, 1.85, 6.2],
    [0.54, -1.02, 0.125, 0.068, 0.105, 2.90, 7.5],
    [1.46, -0.18, 0.22, 0.11, 0.17, 0.95, 8.8],
  ];
  for (const [ox, oz, rx, ry, rz, yaw, seed] of stoneSpecs) {
    const [wx, wz] = pondLocalToWorld(px, pz, ox, oz);
    const wy = Math.max(groundYAt(wx, wz) + 0.032, pondY + 0.002) + ry * 0.18;
    appendRiverStone(stoneBuf, snowBuf, wx, wy, wz, rx, ry, rz, yaw, seed);
  }
  const stoneMesh = new THREE.Mesh(
    buildIndexedGeo(stoneBuf),
    standard({ color: 0xffffff, roughness: 0.58, metalness: 0.06, envMapIntensity: 0.42, vertexColors: true }),
  );
  stoneMesh.name = 'pond-stones';
  stoneMesh.frustumCulled = false;
  ctx.scene.add(stoneMesh);

  const stoneSnowMesh = new THREE.Mesh(
    buildIndexedGeo(snowBuf),
    standard({ color: 0xffffff, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.22, vertexColors: true }),
  );
  stoneSnowMesh.name = 'pond-stone-snow';
  stoneSnowMesh.frustumCulled = false;
  ctx.scene.add(stoneSnowMesh);

  // Slender 3-sided reed stalks + velvet-brown frosted cattail plumes (1 draw call)
  const reedPos = [], reedCol = [], reedTip = [];
  const reedClusters = [
    { a: -2.42, r: 1.07, n: 6, hMin: 0.44, hMax: 0.72 },
    { a: -1.10, r: 1.08, n: 7, hMin: 0.48, hMax: 0.78 },
    { a: -0.35, r: 1.08, n: 5, hMin: 0.40, hMax: 0.66 },
  ];
  const pushTri = (p0, p1, p2, c0, c1, c2, t0, t1, t2) => {
    reedPos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    reedCol.push(c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]);
    reedTip.push(t0, t1, t2);
  };
  let rs = 1;
  const rnd = () => { rs = (rs * 16807) % 2147483647; return (rs - 1) / 2147483646; };
  const addCylSeg = (pA, rA, pB, rB, cA, cB, tA, tB, sides = 4) => {
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * Math.PI * 2, a1 = ((k + 1) / sides) * Math.PI * 2;
      const v0 = new THREE.Vector3(pA.x + Math.cos(a0) * rA, pA.y, pA.z + Math.sin(a0) * rA);
      const v1 = new THREE.Vector3(pA.x + Math.cos(a1) * rA, pA.y, pA.z + Math.sin(a1) * rA);
      const v2 = new THREE.Vector3(pB.x + Math.cos(a1) * rB, pB.y, pB.z + Math.sin(a1) * rB);
      const v3 = new THREE.Vector3(pB.x + Math.cos(a0) * rB, pB.y, pB.z + Math.sin(a0) * rB);
      pushTri(v0, v1, v2, cA, cA, cB, tA, tA, tB);
      pushTri(v0, v2, v3, cA, cB, cB, tA, tB, tB);
    }
  };
  for (const cl of reedClusters) {
    for (let i = 0; i < cl.n; i++) {
      const a = cl.a + (rnd() - 0.5) * 0.30;
      const rf = cl.r + (rnd() - 0.5) * 0.12;
      const [lx0, lz0] = pondLocalXZ(a, rf);
      const [wx, wz] = pondLocalToWorld(px, pz, lx0, lz0);
      const wy = Math.max(groundYAt(wx, wz) + 0.02, pondY - 0.005);
      const h = cl.hMin + rnd() * (cl.hMax - cl.hMin);
      const bendA = rnd() * Math.PI * 2;
      const bend = 0.06 + rnd() * 0.09;
      const dx = Math.cos(bendA), dz = Math.sin(bendA);
      const SEGS = 4;
      for (let s = 0; s < SEGS; s++) {
        const f0 = s / SEGS, f1 = (s + 1) / SEGS;
        const p0 = new THREE.Vector3(wx + dx * f0 * f0 * bend, wy + f0 * h, wz + dz * f0 * f0 * bend);
        const p1 = new THREE.Vector3(wx + dx * f1 * f1 * bend, wy + f1 * h, wz + dz * f1 * f1 * bend);
        const c0 = f0 < 0.5 ? [0.16, 0.12, 0.09] : [0.34, 0.28, 0.22];
        const c1 = f1 > 0.8 ? [0.46, 0.42, 0.38] : [0.36, 0.30, 0.24];
        addCylSeg(p0, 0.013 * (1 - f0 * 0.52), p1, 0.013 * (1 - f1 * 0.52), c0, c1, f0, f1, 3);
      }
      if (i % 2 === 0) {
        const fB = 0.78, fM = 0.94, fT = 0.99;
        const pB = new THREE.Vector3(wx + dx * fB * fB * bend, wy + h * fB, wz + dz * fB * fB * bend);
        const pM = new THREE.Vector3(wx + dx * fM * fM * bend, wy + h * fM, wz + dz * fM * fM * bend);
        const pT = new THREE.Vector3(wx + dx * fT * fT * bend, wy + h * fT, wz + dz * fT * fT * bend);
        addCylSeg(pB, 0.022, pM, 0.020, [0.22, 0.12, 0.07], [0.28, 0.16, 0.10], fB, fM, 5);
        addCylSeg(pM, 0.020, pT, 0.008, [0.34, 0.24, 0.18], [0.68, 0.76, 0.86], fM, fT, 5);
      }
    }
  }
  const reedGeo = new THREE.BufferGeometry();
  reedGeo.setAttribute('position', new THREE.Float32BufferAttribute(reedPos, 3));
  reedGeo.setAttribute('color', new THREE.Float32BufferAttribute(reedCol, 3));
  reedGeo.setAttribute('aTip', new THREE.Float32BufferAttribute(reedTip, 1));
  reedGeo.computeVertexNormals();
  const reedMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexColors: true,
    uniforms: {
      uTime: pondMat.uniforms.uTime,
      uWind: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: /* glsl */`
      attribute float aTip;
      uniform float uTime;
      uniform vec2 uWind;
      varying vec3 vColor;
      varying float vTip;
      void main(){
        vColor = color;
        vTip = aTip;
        vec3 p = position;
        float sway = sin(uTime * 1.45 + p.x * 2.2 + p.z * 1.7) * 0.036 + cos(uTime * 2.6 + p.z * 3.1) * 0.012;
        float bend = aTip * aTip;
        p.x += (sway + uWind.x * 0.085) * bend;
        p.z += (sway * 0.45 + uWind.y * 0.085) * bend;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      varying float vTip;
      void main(){
        gl_FragColor = vec4(vColor * (0.68 + 0.36 * vTip), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  ctx.reedUniforms = reedMat.uniforms;
  const reedMesh = new THREE.Mesh(reedGeo, reedMat);
  reedMesh.name = 'pond-reeds';
  reedMesh.frustumCulled = false;
  ctx.scene.add(reedMesh);
}

// Low rustic outer fence (5 segments) + 6 frosted dwarf pines framing back/right rim
function buildOuterFraming(ctx) {
  const dummy = new THREE.Object3D();
  const fenceSpecs = [
    { az: 1.48, r: 8.45 },
    { az: 1.745, r: 8.45 },
    { az: 2.01, r: 8.45 },
    { az: 2.275, r: 8.45 },
    { az: 2.54, r: 8.45 },
  ];
  const fenceWoodMat = standard({ color: 0x2c1e15, roughness: 0.90, envMapIntensity: 0.16 });
  const fenceSnowMat = standard({ color: 0xcbd8ea, roughness: 0.92, envMapIntensity: 0.22 });
  const fPosts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.78, 0.11), fenceWoodMat, fenceSpecs.length * 2);
  const fRails = new THREE.InstancedMesh(new THREE.BoxGeometry(2.38, 0.085, 0.052), fenceWoodMat, fenceSpecs.length * 2);
  fenceSpecs.forEach(({ az, r }, i) => {
    const fx = Math.sin(az) * r, fz = Math.cos(az) * r;
    const fy = groundYAt(fx, fz);
    const rotY = az;
    const tx = Math.cos(rotY), tz = -Math.sin(rotY);
    for (let s = 0; s < 2; s++) {
      const off = s === 0 ? -1.14 : 1.14;
      dummy.position.set(fx + tx * off, fy + 0.39, fz + tz * off);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      fPosts.setMatrixAt(i * 2 + s, dummy.matrix);
      dummy.position.set(fx, fy + (s === 0 ? 0.27 : 0.56), fz);
      dummy.updateMatrix();
      fRails.setMatrixAt(i * 2 + s, dummy.matrix);
    }
  });
  fPosts.instanceMatrix.needsUpdate = true;
  fRails.instanceMatrix.needsUpdate = true;
  const fallbackFence = [fPosts, fRails];
  fallbackFence.forEach((m) => ctx.scene.add(m));

  // Asynchronously swap outer fence to Blender FenceSegment via InstancedMesh
  loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
    if (!gltf || ctx.disposed) return;
    const master = gltf.scene.getObjectByName('FenceSegment');
    if (!master) return;
    const parts = [];
    master.traverse((o) => { if (o.isMesh && o.geometry && o.material) parts.push(o); });
    if (!parts.length) return;
    const instDummy = new THREE.Object3D();
    for (const part of parts) {
      const mat = part.material;
      mat.envMapIntensity = 0.20;
      mat.needsUpdate = true;
      registerEnvMaterial(mat);
      const im = new THREE.InstancedMesh(part.geometry, mat, fenceSpecs.length);
      im.castShadow = false;
      im.receiveShadow = false;
      im.frustumCulled = false;
      fenceSpecs.forEach(({ az, r }, i) => {
        const fx = Math.sin(az) * r, fz = Math.cos(az) * r;
        const fy = groundYAt(fx, fz);
        instDummy.position.set(fx, fy, fz);
        instDummy.rotation.set(0, az, 0);
        instDummy.scale.setScalar(1);
        instDummy.updateMatrix();
        im.setMatrixAt(i, instDummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      ctx.scene.add(im);
    }
    fallbackFence.forEach((m) => {
      ctx.scene.remove(m);
      if (m.geometry) m.geometry.dispose();
    });
    fenceWoodMat.dispose();
    fenceSnowMat.dispose();
    ctx.fenceAssetLoaded = true;
  });

  // Outer winter spruce grove: lightweight procedural dwarf pines act as a
  // transient fallback until winter-spruces.glb resolves, then swap seamlessly
  // to InstancedMesh SpruceFull & SpruceTall (4 draw calls total).
  // All coordinates stay strictly outside r <= 6.8m clearing, behind the outer
  // fence (r = 8.45m), clear of the cabin/streetlamp/pond, and out of the
  // default opening camera corridor (az = 0.5).
  const allSpruceSpecs = [
    { x: -9.2, z: -1.6, h: 3.55, rot: 0.7, variant: 'full', tiltX: 0.015, tiltZ: -0.012, shade: 0.98, core: true },
    { x: -11.4, z: -5.2, h: 4.65, rot: 2.1, variant: 'tall', tiltX: -0.014, tiltZ: 0.018, shade: 0.94, core: true },
    { x: -9.8, z: -8.4, h: 4.20, rot: 4.3, variant: 'full', tiltX: 0.012, tiltZ: 0.015, shade: 0.92, core: true },
    { x: -2.6, z: -9.2, h: 3.45, rot: 2.7, variant: 'tall', tiltX: -0.012, tiltZ: -0.014, shade: 0.96, core: true },
    { x: 3.4, z: -11.2, h: 3.95, rot: 1.4, variant: 'full', tiltX: 0.016, tiltZ: 0.010, shade: 0.93, core: false },
    { x: 5.2, z: -9.4, h: 3.90, rot: 1.1, variant: 'full', tiltX: -0.010, tiltZ: 0.016, shade: 1.02, core: true },
    { x: 7.8, z: -6.8, h: 4.10, rot: 1.9, variant: 'tall', tiltX: 0.014, tiltZ: -0.015, shade: 0.97, core: true },
    { x: 10.4, z: -3.2, h: 3.70, rot: 0.4, variant: 'full', tiltX: -0.015, tiltZ: 0.012, shade: 1.04, core: true },
    { x: 10.6, z: 1.1, h: 3.25, rot: 2.2, variant: 'tall', tiltX: 0.011, tiltZ: 0.014, shade: 0.99, core: true },
    { x: -8.8, z: 3.2, h: 3.30, rot: 3.6, variant: 'tall', tiltX: -0.016, tiltZ: -0.010, shade: 1.01, core: false },
    { x: 12.8, z: -7.8, h: 4.95, rot: 5.1, variant: 'full', tiltX: 0.012, tiltZ: -0.016, shade: 0.90, core: false },
    { x: -13.2, z: 1.4, h: 4.70, rot: 3.1, variant: 'full', tiltX: -0.012, tiltZ: 0.014, shade: 0.92, core: false },
  ];
  const activeSpruces =
    ctx.quality === 'saver' ? allSpruceSpecs.filter((s) => s.core) : allSpruceSpecs;

  const { bough, snow } = dwarfPineGeometries();
  const pineMat = standard({ color: 0x203b2c, roughness: 0.90, metalness: 0, envMapIntensity: 0.16 });
  const pineSnowMat = standard({ color: 0xc2d2e6, roughness: 0.92, metalness: 0, envMapIntensity: 0.22 });
  const pineBoughs = new THREE.InstancedMesh(bough, pineMat, activeSpruces.length);
  const pineSnow = new THREE.InstancedMesh(snow, pineSnowMat, activeSpruces.length);
  activeSpruces.forEach(({ x, z, h, rot }, i) => {
    const y = groundYAt(x, z);
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(h * 0.72, h * 0.75, h * 0.72);
    dummy.updateMatrix();
    pineBoughs.setMatrixAt(i, dummy.matrix);
    pineSnow.setMatrixAt(i, dummy.matrix);
  });
  pineBoughs.instanceMatrix.needsUpdate = true;
  pineSnow.instanceMatrix.needsUpdate = true;
  pineBoughs.name = 'outer-pines';
  pineSnow.name = 'outer-pines-snow';
  ctx.scene.add(pineBoughs, pineSnow);

  loadGLB(ASSET_URLS.winterSpruces).then((gltf) => {
    if (!gltf || ctx.disposed) return;
    const fullRoot = gltf.scene.getObjectByName('SpruceFull');
    const tallRoot = gltf.scene.getObjectByName('SpruceTall');
    if (!fullRoot || !tallRoot) return;

    const collectParts = (root) => {
      const list = [];
      root.traverse((o) => {
        if (o.isMesh && o.geometry && o.material) list.push(o);
      });
      return list;
    };
    const fullParts = collectParts(fullRoot);
    const tallParts = collectParts(tallRoot);
    if (!fullParts.length || !tallParts.length) return;

    const sharedMats = new Map();
    const prepareSpruceMat = (srcMat) => {
      const key = srcMat.name || srcMat.uuid;
      if (sharedMats.has(key)) return sharedMats.get(key);
      const mat = srcMat.clone();
      const isLeaf = key === 'Mat_SpruceLeaf' || mat.alphaTest > 0;
      mat.vertexColors = true;
      mat.metalness = 0.0;
      if (isLeaf) {
        mat.alphaTest = 0.28;
        mat.transparent = false;
        mat.depthWrite = true;
        mat.side = THREE.DoubleSide;
        mat.roughness = 0.88;
        mat.envMapIntensity = 0.24;
        // Keep double-sided conifer needle cards lit from above on both faces
        // so back-facing shoots never flip normals into dark ground bounce.
        mat.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <normal_fragment_begin>',
            THREE.ShaderChunk.normal_fragment_begin.replace(
              'gl_FrontFacing ? 1.0 : - 1.0',
              '1.0',
            ),
          );
        };
        mat.customProgramCacheKey = () => 'winter-spruce-leaf-v1';
      } else {
        mat.roughness = 0.92;
        mat.envMapIntensity = 0.18;
      }
      mat.needsUpdate = true;
      registerEnvMaterial(mat);
      sharedMats.set(key, mat);
      return mat;
    };

    const allowShadows = Boolean(ctx.renderer?.shadowMap?.enabled && ctx.quality === 'high');
    const instDummy = new THREE.Object3D();
    const instColor = new THREE.Color();
    const mountVariant = (parts, specs, tag) => {
      if (!specs.length) return;
      // Partition into 4 spatial quadrants so Three.js frustum culling skips off-camera spruces.
      const quadrants = [[], [], [], []];
      specs.forEach((sp, origIdx) => {
        const qIdx = (sp.x >= 0 ? 0 : 1) + (sp.z >= 0 ? 0 : 2);
        quadrants[qIdx].push({ ...sp, origIdx });
      });
      for (const part of parts) {
        if (!part.geometry.boundingSphere) part.geometry.computeBoundingSphere();
        const mat = prepareSpruceMat(part.material);
        const isLeaf = mat.name === 'Mat_SpruceLeaf' || mat.alphaTest > 0;
        const partKind = isLeaf ? 'leaf' : mat.name === 'Mat_SpruceCore' ? 'core' : 'bark';
        const depthMat =
          allowShadows && isLeaf && mat.map
            ? new THREE.MeshDepthMaterial({
                depthPacking: THREE.RGBADepthPacking,
                map: mat.map,
                alphaTest: 0.28,
              })
            : null;
        for (let qIdx = 0; qIdx < quadrants.length; qIdx++) {
          const qSpecs = quadrants[qIdx];
          if (!qSpecs.length) continue;
          const im = new THREE.InstancedMesh(part.geometry, mat, qSpecs.length);
          im.name = `outer-spruce-${tag}-q${qIdx}-${partKind}`;
          im.castShadow = allowShadows;
          im.receiveShadow = allowShadows;
          if (depthMat) im.customDepthMaterial = depthMat;
          qSpecs.forEach(({ x, z, h, rot, tiltX, tiltZ, shade, origIdx }, i) => {
            const y = groundYAt(x, z) - 0.03;
            instDummy.position.set(x, y, z);
            instDummy.rotation.set(tiltX, rot, tiltZ);
            const xzScale = h * (0.95 + (origIdx % 3) * 0.045);
            instDummy.scale.set(xzScale, h, xzScale);
            instDummy.updateMatrix();
            im.setMatrixAt(i, instDummy.matrix);
            const coolShift = origIdx % 2 === 0 ? 1.0 : 0.97;
            instColor.setRGB(shade * coolShift, shade, shade * (2 - coolShift));
            im.setColorAt(i, instColor);
          });
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
          im.computeBoundingSphere();
          im.frustumCulled = true;
          ctx.scene.add(im);
        }
      }
    };

    mountVariant(
      fullParts,
      activeSpruces.filter((s) => s.variant === 'full'),
      'full',
    );
    mountVariant(
      tallParts,
      activeSpruces.filter((s) => s.variant === 'tall'),
      'tall',
    );

    ctx.scene.remove(pineBoughs, pineSnow);
    bough.dispose();
    snow.dispose();
    pineMat.dispose();
    pineSnowMat.dispose();
    ctx.spruceAssetLoaded = true;
  });
}

// Cozy right-clearing vignette: park bench + steaming hot cocoa + perched robin + Victorian streetlamp
function buildRightClearingVignette(ctx) {
  const [bx, bz] = LAYOUT.bench;
  const [lx, lz] = LAYOUT.streetlamp;
  const benchRotY = -0.45;
  const lampRotY = Math.atan2(bz - lz, -(bx - lx)); // leans -X bracket arm cleanly toward bench

  // Compute exact world center of the streetlamp hanging amber lantern (-0.48, 2.48, 0)
  const localLantern = new THREE.Vector3(-0.48, 2.48, 0);
  const lanternWorld = localLantern.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), lampRotY).add(new THREE.Vector3(lx, 0, lz));
  ctx.streetlampLanternPos = [lanternWorld.x, lanternWorld.z];
  ctx.streetlampLanternWorld = lanternWorld;
  ctx.streetlampPulseT = -10;

  // ---------------- Park bench group (holds cocoa & robin pivots) ----------------
  const benchGroup = new THREE.Group();
  benchGroup.name = 'park-bench';
  benchGroup.position.set(bx, -0.01, bz);
  benchGroup.rotation.y = benchRotY;
  ctx.scene.add(benchGroup);
  ctx.benchGroup = benchGroup;

  // Procedural fallback bench slats while GLB loads
  const woodFallback = standard({ color: 0x4c3120, roughness: 0.88, envMapIntensity: 0.18 });
  const ironFallback = standard({ color: 0x1b1f26, roughness: 0.62, metalness: 0.65, envMapIntensity: 0.45 });
  const benchFallback = new THREE.Group();
  const seatFB = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.05, 0.42), woodFallback);
  seatFB.position.set(0, 0.42, 0.02);
  const backFB = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.42, 0.05), woodFallback);
  backFB.position.set(0, 0.72, -0.28);
  benchFallback.add(seatFB, backFB);
  for (const sx of [-0.69, 0.69]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 0.44), ironFallback);
    leg.position.set(sx, 0.22, -0.02);
    benchFallback.add(leg);
  }
  benchGroup.add(benchFallback);

  // Hot cocoa mug pivot (left end of seat slat)
  const cocoaGroup = new THREE.Group();
  cocoaGroup.name = 'cocoa-mug';
  cocoaGroup.position.set(-0.42, 0.436, 0.03);
  cocoaGroup.scale.setScalar(1.12);
  const cocoaFallback = new THREE.Mesh(
    new THREE.CylinderGeometry(0.072, 0.064, 0.16, 10),
    standard({ color: 0x6f2328, roughness: 0.42 }),
  );
  cocoaFallback.position.y = 0.08;
  cocoaGroup.add(cocoaFallback);
  const cocoaHit = new THREE.Mesh(new THREE.SphereGeometry(0.30, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
  cocoaHit.position.set(0, 0.12, 0);
  cocoaHit.name = 'cocoa-hit';
  cocoaGroup.add(cocoaHit);
  benchGroup.add(cocoaGroup);
  ctx.cocoaGroup = cocoaGroup;
  ctx.cocoaHit = cocoaHit;
  ctx.cocoaBaseY = 0.436;
  ctx.cocoaHopT = -10;
  ctx.cocoaSteamBoostUntil = 0;

  // Lightweight rising warm-white cocoa steam sprites (saver tier halved)
  const steamCount = ctx.quality === 'high' ? 6 : ctx.quality === 'balanced' ? 4 : 3;
  ctx.cocoaSteam = [];
  const steamTex = glowTexture();
  for (let i = 0; i < steamCount; i++) {
    const mat = new THREE.SpriteMaterial({
      map: steamTex, color: 0xf4ebe0, transparent: true, opacity: 0,
      blending: THREE.NormalBlending, depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.renderOrder = 5;
    ctx.scene.add(sp);
    ctx.cocoaSteam.push({ sprite: sp, phase: i / steamCount });
  }

  // Perched red-breasted robin pivot (bare right backrest edge)
  const robinGroup = new THREE.Group();
  robinGroup.name = 'robin';
  robinGroup.position.set(0.46, 0.892, -0.320);
  robinGroup.rotation.y = -0.58;
  const robinFallback = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 8, 6),
    standard({ color: 0x7c4632, roughness: 0.86 }),
  );
  robinFallback.position.y = 0.14;
  robinGroup.add(robinFallback);
  const robinHit = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
  robinHit.position.set(0, 0.16, 0);
  robinHit.name = 'robin-hit';
  robinGroup.add(robinHit);
  benchGroup.add(robinGroup);
  ctx.robinGroup = robinGroup;
  ctx.robinHit = robinHit;
  ctx.robinBasePos = { x: 0.46, y: 0.892, z: -0.320 };
  ctx.robinAltPos = { x: -0.56, y: 0.922, z: -0.320 };
  // Safe outer campfire warming perch (>= 1.0m from fire center [4.05, -2.55])
  const cfWarmWorld = new THREE.Vector3(3.72, groundYAt(3.72, -1.58) + 0.04, -1.58);
  benchGroup.updateMatrixWorld(true);
  const cfWarmLocal = benchGroup.worldToLocal(cfWarmWorld.clone());
  ctx.robinCampfirePos = { x: cfWarmLocal.x, y: cfWarmLocal.y, z: cfWarmLocal.z };
  ctx.robinCampfireRotY = Math.atan2(LAYOUT.campfire[0] - 3.72, LAYOUT.campfire[1] - -1.58) - benchRotY;
  ctx.robinBaseY = 0.892;
  ctx.robinBaseRotY = -0.58;
  ctx.robinAltRotY = 0.65;
  ctx.robinPerch = 'default';
  ctx.robinFlight = { state: 'perched', mode: 'bench', startT: -10, stayUntil: -10 };
  ctx.robinHopT = -10;
  ctx.robinHead = null;
  ctx.robinWingL = null;
  ctx.robinWingR = null;

  // ---------------- Victorian streetlamp group (no PointLight!) ----------------
  const lampGroup = new THREE.Group();
  lampGroup.name = 'streetlamp';
  lampGroup.position.set(lx, -0.01, lz);
  lampGroup.rotation.y = lampRotY;
  ctx.scene.add(lampGroup);
  ctx.streetlampGroup = lampGroup;

  const lampFallback = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 2.75, 8), ironFallback);
  lampFallback.position.y = 1.375;
  lampGroup.add(lampFallback);

  const lampCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  lampCoreMat.userData.baseColor = [1.22, 0.84, 0.44];
  const lampCore = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), lampCoreMat);
  lampCore.position.copy(localLantern);
  lampGroup.add(lampCore);
  ctx.streetlampCoreMat = lampCoreMat;

  const lampHaloInner = glowSprite(0xffc978, 1.45, 0.36);
  lampHaloInner.position.copy(localLantern);
  const lampHaloOuter = glowSprite(0xffa44c, 3.0, 0.16);
  lampHaloOuter.position.copy(localLantern);
  lampGroup.add(lampHaloInner, lampHaloOuter);
  ctx.streetlampHaloInner = lampHaloInner;
  ctx.streetlampHaloOuter = lampHaloOuter;

  // Generous invisible tap target covering lantern cage & upper curved bracket
  const lampHit = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.85, 0.95), new THREE.MeshBasicMaterial({ visible: false }));
  lampHit.position.set(-0.32, 2.15, 0);
  lampHit.name = 'streetlamp-hit';
  lampGroup.add(lampHit);
  ctx.streetlampHit = lampHit;

  // ---------------- Async GLB upgrade for all T11 hero clearing props ----------------
  loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
    if (!gltf || ctx.disposed) return;
    const prep = (node) => {
      const c = node.clone(true);
      c.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = false;
        if (o.material) {
          o.material.envMapIntensity = o.material.metalness > 0.5 ? 0.82 : 0.24;
          if (o.material.name === 'Mat_LampAmber') {
            o.material.emissive = new THREE.Color(0xffb55a);
            o.material.emissiveIntensity = 1.45;
            ctx.streetlampGlassMat = o.material;
          }
          o.material.needsUpdate = true;
          registerEnvMaterial(o.material);
        }
      });
      return c;
    };

    const gBench = gltf.scene.getObjectByName('ParkBench');
    if (gBench) {
      const next = prep(gBench);
      next.position.set(0, 0, 0);
      next.rotation.set(0, 0, 0);
      benchGroup.remove(benchFallback);
      disposeObjectGeometries(benchFallback);
      benchGroup.add(next);
    }

    const gCocoa = gltf.scene.getObjectByName('CocoaMug');
    if (gCocoa) {
      const next = prep(gCocoa);
      next.position.set(0, 0, 0);
      next.rotation.set(0, 0.35, 0);
      cocoaGroup.remove(cocoaFallback);
      disposeObjectGeometries(cocoaFallback);
      cocoaGroup.add(next);
    }

    const gRobinBody = gltf.scene.getObjectByName('RobinBody');
    const gRobinHead = gltf.scene.getObjectByName('RobinHead');
    const gRobinWL = gltf.scene.getObjectByName('RobinWingL');
    const gRobinWR = gltf.scene.getObjectByName('RobinWingR');
    if (gRobinBody && gRobinHead && gRobinWL && gRobinWR) {
      robinGroup.remove(robinFallback);
      disposeObjectGeometries(robinFallback);
      const rBody = prep(gRobinBody);
      rBody.position.set(0, 0, 0);
      robinGroup.add(rBody);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, 0.215, 0.065);
      const rHead = prep(gRobinHead);
      rHead.position.set(0, 0, 0);
      headPivot.add(rHead);
      robinGroup.add(headPivot);
      ctx.robinHead = headPivot;

      const wLPivot = new THREE.Group();
      wLPivot.position.set(-0.072, 0.175, 0.015);
      const rWL = prep(gRobinWL);
      rWL.position.set(0, 0, 0);
      wLPivot.add(rWL);
      robinGroup.add(wLPivot);
      ctx.robinWingL = wLPivot;

      const wRPivot = new THREE.Group();
      wRPivot.position.set(0.072, 0.175, 0.015);
      const rWR = prep(gRobinWR);
      rWR.position.set(0, 0, 0);
      wRPivot.add(rWR);
      robinGroup.add(wRPivot);
      ctx.robinWingR = wRPivot;
      ctx.robinAssetLoaded = true;
    }

    const gLamp = gltf.scene.getObjectByName('StreetLamp');
    if (gLamp) {
      const next = prep(gLamp);
      next.position.set(0, 0, 0);
      next.rotation.set(0, 0, 0);
      lampGroup.remove(lampFallback);
      disposeObjectGeometries(lampFallback);
      lampGroup.add(next);
      ctx.streetlampAssetLoaded = true;
    }
    ctx.rightVignetteLoaded = true;
  });
}

export function buildGroundExtras(ctx) {
  const snowMat = standard({ color: 0xd4dfec, roughness: 0.9, metalness: 0, envMapIntensity: 0.24 });
  const woodDark = standard({ color: 0x3c2a1d, roughness: 0.88, envMapIntensity: 0.2 });
  const dummy = new THREE.Object3D();

  // ---------------- lantern path from cabin door to the tree ----------------
  const path = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-4.35, 0, -2.9), new THREE.Vector3(-3.75, 0, -0.15), new THREE.Vector3(-1.95, 0, 1.35));
  ctx.pathLanternMats = [];
  ctx.pathLanternGlows = [];
  ctx.pathLanternPos = [];
  {
    const N = 3;
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.032, 0.045, 0.78, 8), woodDark, N);
    const roofs = new THREE.InstancedMesh(new THREE.ConeGeometry(0.16, 0.13, 8), woodDark, N);
    const caps = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), snowMat, N);
    const cores = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff }), N);
    const coreMats = [];
    const lanternPositions = [];
    for (let i = 0; i < N; i++) {
      const t = 0.16 + i * 0.31;
      const p = path.getPoint(t);
      const tan = path.getTangent(t);
      const side = i % 2 ? 1 : -1;
      const lx = p.x - tan.z * side * 0.55, lz = p.z + tan.x * side * 0.55;
      lanternPositions.push([lx, lz]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.position.set(lx, 0.39, lz); dummy.updateMatrix(); posts.setMatrixAt(i, dummy.matrix);
      dummy.position.set(lx, 0.86, lz); dummy.updateMatrix(); roofs.setMatrixAt(i, dummy.matrix);
      dummy.position.set(lx, 0.93, lz); dummy.scale.set(0.17, 0.07, 0.17); dummy.updateMatrix(); caps.setMatrixAt(i, dummy.matrix);
      dummy.position.set(lx, 0.76, lz); dummy.scale.setScalar(1); dummy.updateMatrix(); cores.setMatrixAt(i, dummy.matrix);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      mat.userData.baseColor = [0.98, 0.62, 0.30];
      coreMats.push(mat);
      ctx.pathLanternMats.push(mat);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), mat);
      core.position.set(lx, 0.76, lz);
      ctx.scene.add(core);
      const glow = glowSprite(0xffbd72, 0.95, 0.22);
      glow.userData.baseOpacity = 0.22;
      glow.position.set(lx, 0.76, lz);
      ctx.scene.add(glow);
      ctx.pathLanternGlows.push(glow);
      ctx.pathLanternPos.push([lx, lz]);
    }
    const fallbackLanterns = [posts, roofs, caps];
    fallbackLanterns.forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      m.castShadow = false; m.receiveShadow = false;
      m.frustumCulled = false; ctx.scene.add(m);
    });
    cores.visible = false; // individual meshes above carry the animated material

    // Upgrade 3 path lanterns via InstancedMesh per material (3 draw calls total)
    loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
      if (!gltf || ctx.disposed) return;
      const master = gltf.scene.getObjectByName('PathLanternMaster');
      if (!master) return;
      const parts = [];
      master.traverse((o) => { if (o.isMesh && o.geometry && o.material) parts.push(o); });
      if (!parts.length) return;
      const instDummy = new THREE.Object3D();
      for (const part of parts) {
        const mat = part.material;
        mat.envMapIntensity = mat.metalness > 0.4 ? 0.55 : 0.22;
        mat.needsUpdate = true;
        registerEnvMaterial(mat);
        const im = new THREE.InstancedMesh(part.geometry, mat, N);
        im.castShadow = false;
        im.receiveShadow = false;
        im.frustumCulled = false;
        for (let i = 0; i < N; i++) {
          const [lx, lz] = lanternPositions[i];
          instDummy.position.set(lx, 0, lz);
          instDummy.rotation.set(0, i * 1.1, 0);
          instDummy.scale.setScalar(1);
          instDummy.updateMatrix();
          im.setMatrixAt(i, instDummy.matrix);
        }
        im.instanceMatrix.needsUpdate = true;
        ctx.scene.add(im);
      }
      fallbackLanterns.forEach((m) => {
        ctx.scene.remove(m);
        if (m.geometry) m.geometry.dispose();
      });
      ctx.pathLanternAssetLoaded = true;
    });
  }

  // ---------------- small matte snowman ----------------
  const snowman = new THREE.Group();
  snowman.name = 'snowman';
  const coalMat = standard({ color: 0x1b1a1d, roughness: 0.42, metalness: 0.2, envMapIntensity: 0.6 });
  [[0.42, 0.35], [0.30, 0.88], [0.215, 1.31]].forEach(([r, y]) => {
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), snowMat);
    ball.position.y = y;
    ball.scale.set(1.02, 0.98, 1.0);
    snowman.add(ball);
  });
  const eyes = [];
  for (const x of [-0.07, 0.07]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.027, 10, 8), coalMat);
    eye.position.set(x, 1.37, 0.19);
    snowman.add(eye);
    eyes.push(eye);
  }
  [-0.075, -0.037, 0, 0.037, 0.075].forEach((x, i) => {
    const a = (i - 2) / 2;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), coalMat);
    dot.position.set(x, 1.255 - a * a * 0.04, 0.2 - Math.abs(a) * 0.012);
    snowman.add(dot);
  });
  [1.05, 0.87, 0.68].forEach((y) => {
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), coalMat);
    btn.position.set(0, y, 0.3 - (1.05 - y) * 0.12);
    snowman.add(btn);
  });
  const carrot = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.27, 10),
    standard({ color: 0xa94f25, roughness: 0.72, envMapIntensity: 0.2 }));
  carrot.rotation.x = Math.PI / 2 + 0.1;
  carrot.position.set(0, 1.31, 0.3);
  snowman.add(carrot);
  const scarfMat = physical({
    color: 0x76262e, roughness: 0.85, sheen: 0.65, sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0xd98274), envMapIntensity: 0.3,
  });
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.065, 8, 20), scarfMat);
  scarf.rotation.x = Math.PI / 2 - 0.14;
  scarf.position.y = 1.15;
  snowman.add(scarf);
  const scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.31, 0.045), scarfMat);
  scarfTail.position.set(0.14, 0.96, 0.22);
  scarfTail.rotation.z = 0.16;
  snowman.add(scarfTail);
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.024, 0.62, 6), woodDark);
    arm.position.set(s * 0.4, 1.0, 0);
    arm.rotation.z = s * 1.12;
    snowman.add(arm);
  }
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.04, 20), woodDark);
  brim.position.y = 1.48;
  snowman.add(brim);
  const topHat = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.28, 20), woodDark);
  topHat.position.y = 1.63;
  snowman.add(topHat);
  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.163, 0.163, 0.07, 20), scarfMat);
  hatBand.position.y = 1.53;
  snowman.add(hatBand);
  const snowCap = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), snowMat);
  snowCap.scale.set(0.155, 0.035, 0.155);
  snowCap.position.set(0.01, 1.78, 0.01);
  snowman.add(snowCap);

  const smHit = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8),
    new THREE.MeshBasicMaterial({ visible: false }));
  smHit.position.set(0, 0.95, 0);
  smHit.name = 'snowman-hit';
  snowman.add(smHit);
  ctx.snowmanHit = smHit;
  snowman.position.set(LAYOUT.snowman[0], 0, LAYOUT.snowman[1]);
  const smRot = Math.atan2(Math.sin(0.5) * 13 - LAYOUT.snowman[0], Math.cos(0.5) * 13 - LAYOUT.snowman[1]) - 0.2;
  snowman.rotation.y = smRot;
  snowman.scale.setScalar(0.68);
  ctx.snowmanBaseRot = smRot;
  ctx.snowmanSpinT = -10;
  ctx.snowmanEyes = eyes;
  ctx.snowman = snowman;
  ctx.scene.add(snowman);

  // Asynchronously upgrade to the CC0 1.0 sculpted realistic snowman.
  loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
    if (!gltf || ctx.disposed || !ctx.snowman) return;
    const src = gltf.scene.getObjectByName('SnowmanBody');
    if (!src) return;
    const clone = src.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.setScalar(1);
    clone.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false;
      o.receiveShadow = false;
      if (o.material) {
        if (o.material.map) o.material.map.colorSpace = THREE.SRGBColorSpace;
        o.material.roughness = 0.90;
        o.material.metalness = 0.0;
        o.material.envMapIntensity = 0.26;
        o.material.needsUpdate = true;
        registerEnvMaterial(o.material);
      }
    });
    const oldParts = snowman.children.filter((ch) => ch !== smHit);
    oldParts.forEach((ch) => {
      snowman.remove(ch);
      disposeObjectGeometries(ch);
    });
    snowman.add(clone);
    // Disable eye-scale blink on baked sculpted coal eyes to prevent floating dots
    ctx.snowmanEyes = [];
    ctx.snowmanAssetLoaded = true;
  });

  // T11: right clearing cozy vignette, moonlit frosted pond & outer natural framing
  buildRightClearingVignette(ctx);
  buildIcePond(ctx);
  buildOuterFraming(ctx);
  // T5: Christmas Day (12/25) annual limited gift box at tree base (hidden on all other 364 days)
  buildAnnualGift(ctx);
}

// Restrained luxury winter-night annual gift box (deep wine-red velvet + champagne-gold
// satin ribbons + hinged lid pivot + warm inner glow + breathing starburst halo).
function buildAnnualGift(ctx) {
  const gx = -1.25;
  const gz = 1.98;
  const gy = groundYAt(gx, gz) + 0.025;

  const root = new THREE.Group();
  root.name = 'annual-gift';
  root.position.set(gx, gy, gz);
  root.rotation.y = 0.56;
  root.visible = false;

  const velvetMat = physical({
    color: 0x6b1420,
    roughness: 0.76,
    metalness: 0.04,
    sheen: 1.0,
    sheenRoughness: 0.52,
    sheenColor: new THREE.Color(0xc85a68),
    envMapIntensity: 0.55,
    emissive: 0x2c070c,
    emissiveIntensity: 0.16,
  });

  const goldRibbonMat = physical({
    color: 0xebc068,
    roughness: 0.28,
    metalness: 0.56,
    clearcoat: 0.25,
    clearcoatRoughness: 0.2,
    envMapIntensity: 1.25,
    emissive: 0xd49b36,
    emissiveIntensity: 0.22,
  });

  const goldTrimMat = physical({
    color: 0xf4d284,
    roughness: 0.22,
    metalness: 0.72,
    envMapIntensity: 1.4,
    emissive: 0xe6ad44,
    emissiveIntensity: 0.32,
  });

  const w = 0.44;
  const h = 0.34;
  const d = 0.44;

  // Main box body (sits on y = 0 .. h)
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), velvetMat);
  bodyMesh.position.y = h * 0.5;
  root.add(bodyMesh);

  // Subtle champagne-gold base plinth & upper lip trim
  const baseTrim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.022, 0.024, d + 0.022), goldTrimMat);
  baseTrim.position.y = 0.012;
  root.add(baseTrim);

  // Crossing satin ribbons around box body
  const ribW = 0.068;
  const bodyRibX = new THREE.Mesh(new THREE.BoxGeometry(w + 0.012, h + 0.004, ribW), goldRibbonMat);
  bodyRibX.position.y = h * 0.5;
  const bodyRibZ = new THREE.Mesh(new THREE.BoxGeometry(ribW, h + 0.004, d + 0.012), goldRibbonMat);
  bodyRibZ.position.y = h * 0.5;
  root.add(bodyRibX, bodyRibZ);

  // Small gold faceted star seal on front face
  const seal = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), goldTrimMat);
  seal.position.set(0, h * 0.52, d * 0.5 + 0.016);
  seal.scale.set(1, 1, 0.45);
  root.add(seal);

  // Warm golden inner glow plane (illuminates cleanly when lid opens)
  const innerGlowMat = new THREE.MeshBasicMaterial({
    color: 0xffe4a0,
    transparent: true,
    opacity: 0.0,
    toneMapped: false,
  });
  const innerGlow = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.84, d * 0.84), innerGlowMat);
  innerGlow.rotation.x = -Math.PI / 2;
  innerGlow.position.y = h + 0.002;
  root.add(innerGlow);

  // Hinged lid pivot at rear top edge so lid can lift & tilt open cleanly
  const lidPivot = new THREE.Group();
  lidPivot.name = 'annual-gift-lid';
  lidPivot.position.set(0, h, -d * 0.5);
  root.add(lidPivot);

  const lidH = 0.088;
  const lidW = w + 0.036;
  const lidD = d + 0.036;
  const lidBody = new THREE.Mesh(new THREE.BoxGeometry(lidW, lidH, lidD), velvetMat);
  lidBody.position.set(0, lidH * 0.5, d * 0.5);
  lidPivot.add(lidBody);

  const lidRim = new THREE.Mesh(new THREE.BoxGeometry(lidW + 0.01, 0.016, lidD + 0.01), goldTrimMat);
  lidRim.position.set(0, 0.008, d * 0.5);
  lidPivot.add(lidRim);

  const lidRibX = new THREE.Mesh(new THREE.BoxGeometry(lidW + 0.012, lidH + 0.008, ribW), goldRibbonMat);
  lidRibX.position.set(0, lidH * 0.5, d * 0.5);
  const lidRibZ = new THREE.Mesh(new THREE.BoxGeometry(ribW, lidH + 0.008, lidD + 0.012), goldRibbonMat);
  lidRibZ.position.set(0, lidH * 0.5, d * 0.5);
  lidPivot.add(lidRibX, lidRibZ);

  // Sculpted champagne-gold double ribbon bow on lid top
  const bowY = lidH + 0.025;
  const bowZ = d * 0.5;
  for (const s of [-1, 1]) {
    const loopOuter = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.018, 8, 20), goldRibbonMat);
    loopOuter.position.set(s * 0.072, bowY + 0.022, bowZ);
    loopOuter.rotation.set(0.32, s * 0.45, s * 0.62);
    loopOuter.scale.set(1.12, 0.72, 1);
    lidPivot.add(loopOuter);

    const loopCross = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.014, 7, 16), goldRibbonMat);
    loopCross.position.set(0, bowY + 0.018, bowZ + s * 0.062);
    loopCross.rotation.set(s * 0.52, Math.PI / 2, 0.25);
    loopCross.scale.set(1.05, 0.7, 1);
    lidPivot.add(loopCross);
  }
  const bowKnot = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), goldTrimMat);
  bowKnot.position.set(0, bowY + 0.014, bowZ);
  lidPivot.add(bowKnot);

  // Breathing warm-gold starburst halos
  const haloInner = glowSprite(0xffe092, 1.05, 0.24);
  haloInner.position.set(0, h + 0.14, 0);
  haloInner.renderOrder = 3;
  const haloOuter = glowSprite(0xffbe5c, 1.85, 0.11);
  haloOuter.position.set(0, h + 0.12, 0);
  haloOuter.renderOrder = 2;
  root.add(haloInner, haloOuter);

  // Enlarged invisible tap target for effortless mobile picking without touching regular gifts
  const hit = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 10, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hit.position.set(0, 0.24, 0);
  hit.name = 'annual-gift-hit';
  root.add(hit);

  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });

  ctx.scene.add(root);
  ctx.annualGiftGroup = root;
  ctx.annualGiftLidPivot = lidPivot;
  ctx.annualGiftInnerGlowMat = innerGlowMat;
  ctx.annualGiftHaloInner = haloInner;
  ctx.annualGiftHaloOuter = haloOuter;
  ctx.annualGiftHit = hit;
  ctx.annualGiftBaseY = gy;
  ctx.annualGiftBaseRotY = 0.56;
  ctx.annualGiftActive = false;
  ctx.annualGiftClaimed = false;
  ctx.annualGiftOpenT = -10;
}

export function animateAnnualGift(ctx, t) {
  if (!ctx.annualGiftGroup || !ctx.annualGiftActive || !ctx.annualGiftGroup.visible) return;
  const lid = ctx.annualGiftLidPivot;
  const openAge = t - (ctx.annualGiftOpenT == null ? -10 : ctx.annualGiftOpenT);
  const opening = openAge >= 0 && openAge < 1.15;

  if (opening) {
    const u = openAge / 1.15;
    const hop = Math.sin(Math.min(1, u * 1.45) * Math.PI) * 0.14 * (1 - u * 0.45);
    ctx.annualGiftGroup.position.y = ctx.annualGiftBaseY + hop;
    ctx.annualGiftGroup.rotation.y = ctx.annualGiftBaseRotY + Math.sin(u * Math.PI) * 0.18;
    const ease = 1 - Math.pow(1 - u, 3);
    const overshoot = Math.sin(u * Math.PI) * 0.16;
    if (lid) {
      lid.rotation.x = -(ease * 0.34 + overshoot);
      lid.position.y = 0.34 + Math.sin(u * Math.PI) * 0.035;
    }
    if (ctx.annualGiftInnerGlowMat) {
      ctx.annualGiftInnerGlowMat.opacity = Math.min(0.95, ease * 0.88 + Math.sin(u * Math.PI) * 0.22);
    }
    if (ctx.annualGiftHaloInner) {
      ctx.annualGiftHaloInner.material.opacity = 0.36 + Math.sin(u * Math.PI) * 0.24;
      ctx.annualGiftHaloInner.scale.setScalar(1.22 + Math.sin(u * Math.PI) * 0.42);
    }
    if (ctx.annualGiftHaloOuter) {
      ctx.annualGiftHaloOuter.material.opacity = 0.16 + Math.sin(u * Math.PI) * 0.12;
      ctx.annualGiftHaloOuter.scale.setScalar(2.05 + Math.sin(u * Math.PI) * 0.45);
    }
    return;
  }

  ctx.annualGiftGroup.position.y = ctx.annualGiftBaseY;
  ctx.annualGiftGroup.rotation.y = ctx.annualGiftBaseRotY;

  if (ctx.annualGiftClaimed) {
    // Claimed resting state: lid gently ajar with steady warm golden glow inside
    if (lid) {
      lid.rotation.x = -0.32 + Math.sin(t * 1.45) * 0.018;
      lid.position.y = 0.34;
    }
    if (ctx.annualGiftInnerGlowMat) {
      ctx.annualGiftInnerGlowMat.opacity = 0.62 + Math.sin(t * 1.9) * 0.08;
    }
    if (ctx.annualGiftHaloInner) {
      ctx.annualGiftHaloInner.material.opacity = 0.22 + Math.sin(t * 1.8) * 0.04;
      ctx.annualGiftHaloInner.scale.setScalar(1.12);
    }
    if (ctx.annualGiftHaloOuter) {
      ctx.annualGiftHaloOuter.material.opacity = 0.09 + Math.sin(t * 1.4) * 0.02;
      ctx.annualGiftHaloOuter.scale.setScalar(1.75);
    }
  } else {
    // Unclaimed Christmas Day state: inviting warm breathing glow + gentle occasional lid wiggle
    const breath = 0.5 + 0.5 * Math.sin(t * 2.2);
    const wiggleWin = t % 4.6;
    const wiggle =
      wiggleWin > 3.9 ? Math.sin(((wiggleWin - 3.9) / 0.7) * Math.PI * 3) * 0.045 : 0;
    if (lid) {
      lid.rotation.x = -Math.abs(wiggle) * 0.55;
      lid.position.y = 0.34 + Math.abs(wiggle) * 0.12;
    }
    if (ctx.annualGiftInnerGlowMat) {
      ctx.annualGiftInnerGlowMat.opacity = 0;
    }
    if (ctx.annualGiftHaloInner) {
      ctx.annualGiftHaloInner.material.opacity = 0.24 + breath * 0.14;
      ctx.annualGiftHaloInner.scale.setScalar(1.06 + breath * 0.16);
    }
    if (ctx.annualGiftHaloOuter) {
      ctx.annualGiftHaloOuter.material.opacity = 0.1 + breath * 0.07;
      ctx.annualGiftHaloOuter.scale.setScalar(1.8 + breath * 0.24);
    }
  }
}

const ROBIN_FLY_OUT_DUR = 0.95;
const ROBIN_STAY_ALT_DUR = 6.0;
const ROBIN_FLY_BACK_DUR = 1.05;

/**
 * Startles the perched bench robin (called when the signpost owl hoots):
 * the robin flutters in a smooth arc to the opposite end of the bench backrest,
 * pauses for a few seconds, then gracefully glides back to its original spot.
 */
export function startleRobin(ctx) {
  if (!ctx.robinGroup || !ctx.robinFlight) return false;
  const now = ctx.elapsed;
  const fl = ctx.robinFlight;
  if (fl.state === 'perched' || fl.state === 'flying_back') {
    fl.state = 'flying_to_alt';
    fl.mode = 'bench';
    fl.startT = now;
    fl.stayUntil = now + ROBIN_FLY_OUT_DUR + ROBIN_STAY_ALT_DUR;
    ctx.robinPerch = 'alt';
    return true;
  }
  if (fl.state === 'perched_alt') {
    fl.stayUntil = Math.max(fl.stayUntil, now + 4.5);
    ctx.robinHopT = now;
    return true;
  }
  return false;
}

/**
 * Invites the bench robin to flutter down to a safe snow edge >= 1.0m outside the
 * campfire ring to warm up briefly during marshmallow roasting, then return home.
 */
export function visitCampfireRobin(ctx) {
  if (!ctx.robinGroup || !ctx.robinFlight || !ctx.robinCampfirePos) return false;
  const now = ctx.elapsed;
  const fl = ctx.robinFlight;
  if (fl.state === 'perched') {
    fl.state = 'flying_to_alt';
    fl.mode = 'campfire';
    fl.startT = now;
    fl.stayUntil = now + ROBIN_FLY_OUT_DUR + 6.5;
    ctx.robinPerch = 'alt';
    return true;
  }
  return false;
}

export function animateRobin(ctx, t) {
  if (!ctx.robinGroup) return;
  const fl = ctx.robinFlight || { state: 'perched', mode: 'bench', startT: -10, stayUntil: -10 };
  const basePos = ctx.robinBasePos || { x: 0.46, y: 0.892, z: -0.32 };
  const isFireMode = fl.mode === 'campfire' && ctx.robinCampfirePos;
  const altPos = isFireMode
    ? ctx.robinCampfirePos
    : (ctx.robinAltPos || { x: -0.56, y: 0.922, z: -0.32 });
  const baseRot = ctx.robinBaseRotY == null ? -0.58 : ctx.robinBaseRotY;
  const altRot = isFireMode
    ? (ctx.robinCampfireRotY == null ? 2.4 : ctx.robinCampfireRotY)
    : (ctx.robinAltRotY == null ? 0.65 : ctx.robinAltRotY);

  if (fl.state === 'flying_to_alt') {
    const u = Math.min(1, Math.max(0, (t - fl.startT) / ROBIN_FLY_OUT_DUR));
    const ease = u * u * (3 - 2 * u);
    const arc = Math.sin(u * Math.PI) * 0.52;
    ctx.robinGroup.position.set(
      basePos.x + (altPos.x - basePos.x) * ease,
      basePos.y + (altPos.y - basePos.y) * ease + arc,
      basePos.z + (altPos.z - basePos.z) * ease + Math.sin(u * Math.PI) * 0.14,
    );
    ctx.robinGroup.rotation.y = -Math.PI * 0.52 * (1 - ease * 0.35) + altRot * (ease * 0.35);
    ctx.robinGroup.rotation.x = Math.sin(u * Math.PI) * 0.22;
    const flap = Math.sin(u * Math.PI * 14) * 0.95 + 0.55;
    if (ctx.robinWingL) ctx.robinWingL.rotation.z = flap;
    if (ctx.robinWingR) ctx.robinWingR.rotation.z = -flap;
    if (u >= 1) {
      fl.state = 'perched_alt';
      fl.stayUntil = t + ROBIN_STAY_ALT_DUR;
      ctx.robinPerch = 'alt';
      ctx.robinGroup.rotation.x = 0;
    }
    return;
  }

  if (fl.state === 'flying_back') {
    const u = Math.min(1, Math.max(0, (t - fl.startT) / ROBIN_FLY_BACK_DUR));
    const ease = u * u * (3 - 2 * u);
    const arc = Math.sin(u * Math.PI) * 0.48;
    ctx.robinGroup.position.set(
      altPos.x + (basePos.x - altPos.x) * ease,
      altPos.y + (basePos.y - altPos.y) * ease + arc,
      altPos.z + (basePos.z - altPos.z) * ease + Math.sin(u * Math.PI) * 0.12,
    );
    ctx.robinGroup.rotation.y = Math.PI * 0.48 * (1 - ease * 0.4) + baseRot * (ease * 0.4);
    ctx.robinGroup.rotation.x = Math.sin(u * Math.PI) * 0.18;
    const flap = Math.sin(u * Math.PI * 14) * 0.9 + 0.5;
    if (ctx.robinWingL) ctx.robinWingL.rotation.z = flap;
    if (ctx.robinWingR) ctx.robinWingR.rotation.z = -flap;
    if (u >= 1) {
      fl.state = 'perched';
      ctx.robinPerch = 'default';
      ctx.robinGroup.rotation.x = 0;
    }
    return;
  }

  if (fl.state === 'perched_alt' && t >= fl.stayUntil) {
    fl.state = 'flying_back';
    fl.startT = t;
    return;
  }

  const isAlt = fl.state === 'perched_alt';
  const anchor = isAlt ? altPos : basePos;
  const rotAnchor = isAlt ? altRot : baseRot;
  const rage = t - (ctx.robinHopT == null ? -10 : ctx.robinHopT);

  ctx.robinGroup.rotation.x = 0;
  if (rage >= 0 && rage < 0.85) {
    const u = rage / 0.85;
    ctx.robinGroup.position.set(
      anchor.x,
      anchor.y + Math.abs(Math.sin(u * Math.PI * 2)) * 0.16 * (1 - u * 0.35),
      anchor.z,
    );
    ctx.robinGroup.rotation.y = rotAnchor + Math.sin(u * Math.PI * 2) * 0.32;
    const flap = Math.sin(u * Math.PI * 10) * 0.85 + 0.55;
    if (ctx.robinWingL) ctx.robinWingL.rotation.z = flap;
    if (ctx.robinWingR) ctx.robinWingR.rotation.z = -flap;
    if (ctx.robinHead) ctx.robinHead.rotation.z = Math.sin(u * Math.PI * 4) * 0.18;
  } else {
    ctx.robinGroup.position.set(anchor.x, anchor.y, anchor.z);
    ctx.robinGroup.rotation.y = rotAnchor;
    if (ctx.robinWingL) ctx.robinWingL.rotation.z = 0;
    if (ctx.robinWingR) ctx.robinWingR.rotation.z = 0;
    if (ctx.robinHead) {
      const tiltWin = t % 5.4;
      const tilt = tiltWin > 4.2 ? Math.sin(((tiltWin - 4.2) / 1.2) * Math.PI) * 0.22 : 0;
      ctx.robinHead.rotation.z = tilt;
      ctx.robinHead.rotation.y = Math.sin(t * 0.7) * 0.16;
    }
  }
}
