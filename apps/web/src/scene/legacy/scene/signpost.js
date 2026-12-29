// Small painted wooden signpost in the snow: "Anson's Christmas Tree". Kept
// low-contrast and compact; the plank is still tappable (three taps swing it).
import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { GeoBucket, standard, physical, registerEnvMaterial } from './pbr.js';
import { loadGLB, disposeObjectGeometries } from './meshLoader.js';
import { ASSET_URLS } from '../../assets.js';

export function buildSignpost(sc) {
  const g = new THREE.Group();
  g.name = 'signpost';
  const wood = standard({ color: 0x5b3d26, roughness: 0.84, envMapIntensity: 0.24 });
  const woodDark = standard({ color: 0x362518, roughness: 0.88, envMapIntensity: 0.2 });
  const snowMat = standard({ color: 0xd7e1ee, roughness: 0.9, envMapIntensity: 0.24 });
  const hollyMat = standard({ color: 0x234b34, roughness: 0.82, envMapIntensity: 0.2 });
  const berryMat = physical({ color: 0x96222b, roughness: 0.28, clearcoat: 0.5, envMapIntensity: 0.9 });

  const b = new GeoBucket();
  b.add(wood, new THREE.CylinderGeometry(0.062, 0.082, 1.38, 10), { pos: [0, 0.64, 0] });
  b.add(woodDark, new THREE.SphereGeometry(0.065, 10, 8), { pos: [0, 1.34, 0], scale: [1, 0.7, 1] });
  b.add(snowMat, new THREE.IcosahedronGeometry(1, 1), { pos: [0.02, 0.04, 0.02], scale: [0.36, 0.11, 0.32] });
  const plankY = 1.06, plankZ = 0.075, tilt = -0.03;
  b.add(wood, new THREE.BoxGeometry(1.36, 0.48, 0.065), { pos: [0, plankY, plankZ], rot: [0, 0, tilt] });
  for (const sy of [-1, 1]) {
    b.add(woodDark, new THREE.BoxGeometry(1.44, 0.045, 0.08), { pos: [0, plankY + sy * 0.265, plankZ], rot: [0, 0, tilt] });
  }
  for (const sx of [-1, 1]) {
    b.add(woodDark, new THREE.BoxGeometry(0.05, 0.57, 0.085), { pos: [sx * 0.70, plankY, plankZ], rot: [0, 0, tilt] });
  }
  b.add(snowMat, new THREE.IcosahedronGeometry(1, 1), { pos: [-0.04, plankY + 0.35, plankZ + 0.01], scale: [0.72, 0.085, 0.15], rot: [0, 0, tilt] });
  for (let k = 0; k < 3; k++) {
    b.add(hollyMat, new THREE.IcosahedronGeometry(1, 1), {
      pos: [-0.44 + k * 0.09, plankY + 0.41, plankZ + 0.02], rot: [0.2, k * 0.7, 0.2],
      scale: [0.07, 0.026, 0.036],
    });
    b.add(berryMat, new THREE.SphereGeometry(0.021, 8, 6), { pos: [-0.4 + k * 0.05, plankY + 0.4, plankZ + 0.065] });
  }
  b.build(g, { castShadow: false, receiveShadow: false });

  // painted face
  const c = document.createElement('canvas'); c.width = 1024; c.height = 360;
  const ctx = c.getContext('2d');
  const bg = document.createElement('canvas'); bg.width = 1024; bg.height = 360;
  const bgCtx = bg.getContext('2d');
  const woodGrad = bgCtx.createLinearGradient(0, 0, 0, 360);
  woodGrad.addColorStop(0, '#3e2b1b'); woodGrad.addColorStop(0.5, '#332316'); woodGrad.addColorStop(1, '#3b2a1b');
  bgCtx.fillStyle = woodGrad; bgCtx.fillRect(0, 0, 1024, 360);
  for (let i = 0; i < 3; i++) {
    const y = i * 120;
    bgCtx.strokeStyle = 'rgba(14,8,4,0.55)'; bgCtx.lineWidth = 4;
    bgCtx.beginPath(); bgCtx.moveTo(0, y + 120); bgCtx.lineTo(1024, y + 120); bgCtx.stroke();
    for (let k = 0; k < 12; k++) {
      bgCtx.strokeStyle = `rgba(${32 + Math.random() * 26},${20 + Math.random() * 18},10,0.3)`;
      bgCtx.lineWidth = 1.5;
      const gy = y + 12 + Math.random() * 96;
      bgCtx.beginPath(); bgCtx.moveTo(0, gy);
      bgCtx.bezierCurveTo(300, gy + (Math.random() - 0.5) * 8, 700, gy + (Math.random() - 0.5) * 8, 1024, gy);
      bgCtx.stroke();
    }
  }
  bgCtx.strokeStyle = 'rgba(205,171,112,0.42)'; bgCtx.lineWidth = 4;
  bgCtx.strokeRect(16, 16, 992, 328);
  bgCtx.strokeStyle = 'rgba(205,171,112,0.18)'; bgCtx.lineWidth = 2;
  bgCtx.strokeRect(28, 28, 968, 304);

  const fonts = { display: false, serif: false };
  const paint = () => {
    ctx.clearRect(0, 0, 1024, 360);
    ctx.drawImage(bg, 0, 0);
    ctx.fillStyle = '#f2e2c2';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3;
    ctx.font = fonts.display
      ? '400 102px "Great Vibes", "Cormorant Garamond", cursive'
      : 'italic 400 102px Georgia, "Times New Roman", serif';
    ctx.fillText("Anson's", 512, 108);
    ctx.font = fonts.serif
      ? 'italic 600 86px "Cormorant Garamond", "Noto Serif SC", Georgia, "Times New Roman", serif'
      : 'italic 400 86px Georgia, "Times New Roman", serif';
    ctx.fillText('Christmas Tree', 512, 236);
  };
  paint();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (document.fonts && document.fonts.load) {
    Promise.all([
      document.fonts.load('400 102px "Great Vibes"', "Anson's"),
      document.fonts.load('italic 600 86px "Cormorant Garamond"', 'Christmas Tree'),
    ]).then(([a, b]) => {
      fonts.display = a.length > 0; fonts.serif = b.length > 0;
      if (!fonts.display && !fonts.serif) return;
      return document.fonts.ready.then(() => { paint(); tex.needsUpdate = true; });
    }).catch(() => {});
  }
  const faceMat = new THREE.MeshBasicMaterial({ map: tex, color: 0xb8ad99, toneMapped: true });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 0.45), faceMat);
  face.position.set(0, plankY, plankZ + 0.037);
  face.rotation.z = tilt;
  g.add(face);

  const hit = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.76, 0.42),
    new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(0, 0.99, 0.08);
  hit.name = 'sign-hit';
  g.add(hit);
  sc.signHit = hit;
  sc.signSwing = 0;
  g.position.set(LAYOUT.sign[0], 0, LAYOUT.sign[1]);
  g.rotation.y = Math.atan2(0.48 * 13 - LAYOUT.sign[0], 0.88 * 13 - LAYOUT.sign[1]);
  g.scale.setScalar(0.78);
  sc.signpost = g;
  sc.scene.add(g);

  // Asynchronously upgrade carved timber & wrought-iron signpost frame.
  loadGLB(ASSET_URLS.clearingProps).then((gltf) => {
    if (!gltf || sc.disposed || !sc.signpost) return;
    const src = gltf.scene.getObjectByName('SignpostFrame');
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
        o.material.envMapIntensity = o.material.metalness > 0.4 ? 0.55 : 0.22;
        o.material.needsUpdate = true;
        registerEnvMaterial(o.material);
      }
    });
    // Dispose old GeoBucket fallback meshes while keeping painted canvas face, hit box & perched owl
    const oldParts = g.children.filter((ch) => ch !== face && ch !== hit && ch.name !== 'owl');
    oldParts.forEach((ch) => {
      g.remove(ch);
      disposeObjectGeometries(ch);
    });
    g.add(clone);
    sc.signAssetLoaded = true;
  });
}
