// ChristmasScene — the 3D micro-world behind the page.
// This file owns the renderer, camera, lighting, the render loop and the
// public API used by app.js. Everything else lives in sibling modules:
//
//   quality.js   quality tiers (high / balanced / saver)
//   textures.js  procedural canvas textures + sprite helpers
//   sky.js       dome, stars, moon, aurora
//   ground.js    rolling snow, light pool, sparkles, mountains
//   village.js   distant houses
//   cabin.js     log cabin (clickable, opens the letter box)
//   groundExtras.js path lanterns, footprints, small snowman
//   character.js plush bear mascot
//   fir.js / treeTrim.js / treeLights.js / tree.js  hero fir + trims + lights + star
//   mailbox.js / signpost.js
//   snow.js      shader-driven snowfall
//   effects.js   bursts, fireworks, shooting star, Santa
//   post.js      bloom for the `high` tier
import * as THREE from 'three';
import { createOrnament, disposeOrnament, clearOrnamentCache } from '../ornaments.js';
import { detectQuality, QUALITY } from './quality.js';
import { glowSprite, clearSharedTextures } from './textures.js';
import { buildSky, placeMoon, updateMoonPhase, updateMoonTheme } from './sky.js';
import { LAYOUT } from './layout.js';
import { buildBackdrop, updateBackdropTheme } from './backdrop.js';
import { buildDecals } from './decals.js';
import { G } from './materials.js';
import { setQuality, setEnvironmentMap, clearEnvMaterials } from './pbr.js';
import { buildGround } from './ground.js';
import { buildVillage } from './village.js';
import { buildCabin, clearCabinTextures, updateIcicleDrips } from './cabin.js';
import { buildGroundExtras, animateAnnualGift, animateRobin } from './groundExtras.js';
import { buildCharacter, characterWave } from './character.js';
import { buildTree, animateTree, surfacePoint, clearStarTexture, TREE } from './tree.js';
import { clearFirTexture } from './fir.js';
import { clearAssetCaches, disposeMaterialTextures } from './meshLoader.js';
import { buildMailbox, mailboxCelebrate } from './mailbox.js';
import {
  buildVoiceCapsule,
  setVoiceCapsuleState,
  updateVoiceCapsule,
} from './voiceCapsule.js';
import { buildSignpost } from './signpost.js';
import { buildOwl, triggerOwlTap, updateOwl } from './owl.js';
import {
  buildTrain,
  setTrainPaused,
  triggerTrainCarBump,
  triggerTrainWhistle,
  updateTrain,
} from './train.js';
import {
  buildGingerbread,
  setAnnualGingerbread,
  triggerAnnualGingerbreadTap,
  triggerGingerbreadBakeryTap,
  triggerGingerbreadResidentTap,
  updateGingerbread,
} from './gingerbread.js';
import {
  buildCampfire,
  cancelRoastMarshmallow,
  eatMarshmallow,
  finishRoastHold,
  setCampfireHolidayCup,
  setRoastPointer,
  startRoastMarshmallow,
  updateCampfire,
} from './campfire.js';
import { buildSnow } from './snow.js';
import {
  burst, fireworks, goldenRain, sparkleAt, snowAvalanche,
  rainbowWave, shootingStar, updateShootingStar, launchSanta,
} from './effects.js';
import { updateSantaRig } from './sleigh.js';
import { BloomPipeline } from './post.js';
import { createEnvironment } from './env.js';
import { themeById } from '../../../theme/themes.js';
import {
  claimSantaBlessing,
  createSantaState,
  getDayNightState,
  getWeatherPreset,
  isSantaInteractivePhase,
  lerpWeatherParams,
  resolveSantaMode,
} from '@anson-tree/shared';

export { TREE, surfacePoint };

export class ChristmasScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.quality = detectQuality();
    this.q = QUALITY[this.quality];
    setQuality(this.quality);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const ua = navigator.userAgent || '';
    this.isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || Math.min(screen.width, screen.height) <= 600;
    this._dprCap = Math.min(window.devicePixelRatio || 1, this.q.dpr, this.isMobile ? 1.75 : 4);
    this.renderer.setPixelRatio(this._dprCap);
    // Real shadow maps on the high tier; balanced/saver keep the fast painted decals.
    this.renderer.shadowMap.enabled = !!this.q.shadows && !this.isMobile;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0a1836);
    this.scene.fog = new THREE.FogExp2(0x0a1836, 0.0115);

    this.camera = new THREE.PerspectiveCamera(46, 1, 0.1, 120);
    this.orbit = { azimuth: 0.5, polar: 1.34, dist: 11.5, tAz: 0.5, tPol: 1.34, tDist: 11.5 };
    this.viewTargetY = 3.0;
    this.tViewTargetY = 3.0;
    this.tFov = 46;
    this._decorateFramed = false;
    this._savedDecorate = null;
    this.autoRotate = true;
    this.spinVel = 0;
    this.polVel = 0;
    this.candleMode = false;
    this.treeLightMode = 0;
    this.rainbowUntil = 0;
    this.snowBoostUntil = 0;
    this.auroraBoost = 0;
    this.signSwing = 0;
    this.ornaments = new Map();
    this.preview = null;
    this.effects = [];
    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.santa = null;
    this.santaHit = null;
    this.santaRig = null;
    this.santaHolidayWindow = false;
    this.santaPaused = false;
    this.santaMachine = createSantaState({ isHolidayWindow: false, random: Math.random });
    this.onSantaEvent = null;
    this._moonVisibility = 1;
    this.shooting = null;
    this.pxPerUnit = 1500;
    this.snowFall = 0;
    this.snowLevel = 2; this.snowMul = 1;
    this.entryMode = false; this.entryProgress = 1; this.entryStar = 1; this.entryT0 = 0;
    this.themeId = 'emerald'; this._themeT = 1; this._themeTo = null;
    this._themeExposure = 1.0; this._themePost = this.q.bloom ? 0.24 : 0; this._auroraMul = 1.05;
    this.timeMode = 'auto';
    this._targetHour = 21.0;
    this._dayNightState = getDayNightState(21.0);
    this._dayNightFrom = null;
    this._dayNightTo = null;
    this._dayNightT = 1;
    this._dayNightDur = 1.6;
    this._lampGlowMul = 1.0;
    this._treeLightBoost = 1.0;
    this._moonHaloMul = 1.0;
    this._motionMul = 1.0;
    this._dayNightAuroraMul = 1.0;
    this._daylight = 0.0;
    this._targetTreeGlowIntensity = 36 * 0.96;
    this._themeBase = null;
    this.weatherMode = 'auto';
    this.weatherKind = 'snow';
    this._weatherState = { ...getWeatherPreset('snow') };
    this._weatherFrom = null;
    this._weatherTo = null;
    this._weatherT = 1;
    this._weatherDur = 2.2;
    this._weatherCabinGlowMul = 1.0;
    this.wind = {
      x: Math.cos(this._weatherState.windAngleRad) * this._weatherState.windStrength,
      z: Math.sin(this._weatherState.windAngleRad) * this._weatherState.windStrength,
      strength: this._weatherState.windStrength,
      gust: 0,
      phase: 0,
      angle: this._weatherState.windAngleRad,
    };
    this.snowWindOffset = { x: 0, z: 0 };
    this.pointerNdc = { x: 0, y: 0, active: false, lastAt: -10 };
    this._smokeOrigin = new THREE.Vector3();
    this._steamOrigin = new THREE.Vector3();
    this.owlLoaded = false;
    this.owlState = 'idle';
    this.robinPerch = 'default';
    this.trainLoaded = false;
    this.trainProgress = 0;
    this.trainWhistleCount = 0;
    this.trainCarBumpCount = 0;
    this.trainConeVisible = false;
    this._trainUserPaused = false;
    this.campfireBuilt = false;
    this.campfireHeatDistortionVisible = false;
    this.campfireHolidayCupVisible = false;
    this.roastStage = 'idle';
    this.roastDoneness = 0;
    this.roastSmoking = false;
    this.onRoastProgress = null;
    this.voiceCapsuleState = { visible: false, unlocked: false, playing: false };
    this.gingerbreadBuilt = false;
    this.gingerbreadAssetLoaded = false;
    this.gingerbreadResidentCount = 0;
    this.gingerbreadRidingTrain = false;
    this.gingerbreadAnnualState = 'hidden';
    this.gingerbreadAnnualYear = null;
    this.nextShootAt = 9 + Math.random() * 7;
    this._baseColors = {
      key: G.uKeyColor.value.clone(), sky: G.uSkyColor.value.clone(),
      ground: G.uGroundColor.value.clone(), rim: G.uRimColor.value.clone(),
    };
    this.env = createEnvironment(this.renderer);
    try {
      const envTex = this.env.get(this.themeId);
      if (envTex) setEnvironmentMap(envTex);
    } catch { /* lights-only fallback */ }

    this.assetsReady = true;
    this.starReady = false;
    this.spruceAssetLoaded = false;
    this.disposed = false;
    this._rafId = null;
    this._abort = new AbortController();
    this.charWave = { rest: 0.42, up: 2.4 };
    this.charRestArm = { angle: -0.92, sway: 0.05 };
    this.charEyeOpenScale = 0.72;
    this.charMistY = 1.2; this.charMistZ = 0.56;

    this._buildLights();
    buildSky(this);
    buildGround(this);
    buildBackdrop(this);
    buildVillage(this);
    buildCabin(this);
    buildGroundExtras(this);
    buildCharacter(this);
    buildTree(this);
    buildMailbox(this);
    buildVoiceCapsule(this);
    buildSignpost(this);
    buildOwl(this);
    buildDecals(this);
    buildTrain(this);
    buildCampfire(this);
    buildGingerbread(this);
    buildSnow(this);
    // gift boxes are pickable (they hop when tapped)
    this.giftHits = [];
    if (this.giftGroup) this.giftGroup.traverse((o) => { if (o.name === 'gift-hit') this.giftHits.push(o); });
    this.ready = false;

    this.post = new BloomPipeline(this.renderer);
    if (this.q.bloom && this.post.enabled) this.post.strength = 0.17;
    else this.post.enabled = false;
    this._themeBase = this._themeSnapshot();
    this._applyAtmosphere();

    this.resize();
    window.addEventListener('resize', () => this.resize(), { signal: this._abort.signal });
    if (typeof document !== 'undefined') {
      document.addEventListener(
        'visibilitychange',
        () => {
          const hidden = document.visibilityState !== 'visible';
          this.setSantaPaused(hidden);
          setTrainPaused(this, hidden || this._trainUserPaused);
          if (!hidden && this.clock) {
            this.clock.getDelta();
          }
        },
        { signal: this._abort.signal },
      );
    }
    // pre-compile every shader before the loading line fades, so the first
    // frames never hitch while programs compile on the fly
    try { this.renderer.compile(this.scene, this.camera); } catch { /* older drivers */ }
  }

  // ---------- lighting: cool moon/sky fill + warm lantern/key + tree glow ----------
  _buildLights() {
    const hi = this.q.name === 'high';
    // sky fill: cool blue overhead, deep indigo snow bounce below
    this.hemi = new THREE.HemisphereLight(0x5c78b8, 0x0f1729, hi ? 0.28 : 0.32);
    this.scene.add(this.hemi);
    // moon: cool key from behind-left, casts real soft shadows on high tier
    this.moonLight = new THREE.DirectionalLight(0xa9c0ee, hi ? 1.05 : 0.86);
    this.moonLight.position.set(-10, 15, -9);
    this.moonLight.target.position.set(0, 1.5, 0);
    if (this.renderer.shadowMap.enabled) {
      this.moonLight.castShadow = true;
      const sz = 1024;
      this.moonLight.shadow.mapSize.set(sz, sz);
      const sc = this.moonLight.shadow.camera;
      sc.left = -10.5; sc.right = 10.5; sc.top = 10.5; sc.bottom = -8.5; sc.near = 1; sc.far = 42;
      this.moonLight.shadow.bias = -0.0006;
      this.moonLight.shadow.normalBias = 0.035;
      this.moonLight.shadow.radius = 2.2;
    }
    this.scene.add(this.moonLight, this.moonLight.target);
    // warm key from the front-right, like a held-up lantern
    this.keyLight = new THREE.DirectionalLight(0xffd3a0, hi ? 0.54 : 0.46);
    this.keyLight.position.set(6.5, 8.5, 10.5);
    this.keyLight.target.position.set(0, 1.6, 0);
    this.scene.add(this.keyLight, this.keyLight.target);
    // soft warm back fill so the rear of the fir glows as warmly as the front
    this.backKeyLight = new THREE.DirectionalLight(0xffe0b6, hi ? 0.50 : 0.44);
    this.backKeyLight.position.set(-6.2, 7.6, -10.2);
    this.backKeyLight.target.position.set(0, 1.8, 0);
    this.scene.add(this.backKeyLight, this.backKeyLight.target);
    // centered warm point light bathes all 360° of the crown and snow skirt evenly
    this.treeGlow = new THREE.PointLight(0xffb057, 36, 13, 2.0);
    this.treeGlow.position.set(0.0, 2.35, 0.0);
    this.scene.add(this.treeGlow);
    this._baseLight = {
      hemi: this.hemi.intensity, moon: this.moonLight.intensity,
      key: this.keyLight.intensity, backKey: this.backKeyLight.intensity,
      tree: this.treeGlow.intensity,
    };
    this._moonBasePos = this.moonLight.position.clone();
    this._keyBasePos = this.keyLight.position.clone();
    this._backKeyBasePos = this.backKeyLight.position.clone();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.orbit.tDist = THREE.MathUtils.clamp(this.orbit.tDist, 7.5, 19);
    if (!this._decorateFramed && !this.entryMode && this.camera.aspect < 1.0 && this.orbit.dist < 12.5) {
      // portrait phones: the bottom fifth is UI, so stand back and look a touch
      // lower so the whole tree, skirt and gifts sit above the action bar
      const d = this.camera.aspect < 0.7 ? 16.0 : 13.2;
      this.orbit.tDist = d; this.orbit.dist = d;
      this.tViewTargetY = this.camera.aspect < 0.7 ? 2.42 : 2.7;
      this.viewTargetY = this.tViewTargetY;
    }
    this.camera.updateProjectionMatrix();
    if (this.post) this.post.setSize(w, h);
    placeMoon(this);
    if (this._decorateFramed) this._applyDecorateFraming();
  }

  // ---------- ornaments ----------
  _ornamentAnisotropy() {
    try { return Math.min(4, this.renderer.capabilities.getMaxAnisotropy() || 1); }
    catch { return 1; }
  }
  addOrnament(data, { animate = false } = {}) {
    if (this.ornaments.has(data.id)) return this.ornaments.get(data.id);
    const group = createOrnament(data.type, data.color, {
      photoUrl: data.photoUrl,
      anisotropy: this._ornamentAnisotropy(),
      holidayYear: data.holidayYear,
    });
    const isPhoto = data.type === 'photo';
    const p = surfacePoint(data.theta, data.height, data.radius * (isPhoto ? 1.07 : 1.05));
    group.position.copy(p);
    group.lookAt(p.x * 2, p.y, p.z * 2); // face outward (+Z radial)
    group.userData = Object.assign(group.userData || {}, {
      id: data.id,
      type: data.type,
      ornamentTheta: data.theta,
      ornamentHeight: data.height,
      trainSway: 0,
      swayPhase: Math.random() * Math.PI * 2,
      baseRotX: group.rotation.x,
      born: animate ? this.elapsed : -10,
    });
    const hit = new THREE.Mesh(new THREE.SphereGeometry(isPhoto ? 0.34 : 0.3, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.set(0, isPhoto ? -0.20 : -0.17, isPhoto ? 0.08 : 0);
    hit.name = 'ornament-hit';
    hit.userData.ornamentId = data.id;
    group.add(hit);
    group.userData.baseScale = isPhoto ? 1.18 : 1.22;
    group.scale.setScalar(animate ? 0.01 : group.userData.baseScale);
    this.treeGroup.add(group);
    this.ornaments.set(data.id, group);
    return group;
  }
  removeOrnament(id) {
    const g = this.ornaments.get(id);
    if (g) {
      this.treeGroup.remove(g);
      disposeOrnament(g);
      this.ornaments.delete(id);
    }
  }
  setPreview(type, color, theta, height, radius, opts = {}) {
    this.clearPreview();
    const group = createOrnament(type, color, {
      photoUrl: opts.photoUrl,
      anisotropy: this._ornamentAnisotropy(),
    });
    const isPhoto = type === 'photo';
    const p = surfacePoint(theta, height, radius * (isPhoto ? 1.04 : 1));
    group.position.copy(p);
    group.lookAt(p.x * 2, p.y, p.z * 2);
    group.userData = Object.assign(group.userData || {}, { type });
    group.scale.setScalar(isPhoto ? 1.32 : 1.45);
    const halo = glowSprite(0xffd98a, isPhoto ? 0.86 : 0.85, isPhoto ? 0.40 : 0.75);
    halo.position.set(0, isPhoto ? -0.20 : -0.17, isPhoto ? 0.06 : 0);
    group.add(halo);
    this.preview = group;
    this.treeGroup.add(group);
  }
  movePreview(theta, height, radius) {
    if (!this.preview) return;
    const isPhoto = this.preview.userData && this.preview.userData.type === 'photo';
    const p = surfacePoint(theta, height, radius * (isPhoto ? 1.04 : 1));
    this.preview.position.copy(p);
    this.preview.lookAt(p.x * 2, p.y, p.z * 2);
  }
  clearPreview() {
    if (this.preview) {
      this.treeGroup.remove(this.preview);
      disposeOrnament(this.preview);
      this.preview = null;
    }
  }

  // ---------- picking ----------
  pick(ndcX, ndcY) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    if (
      this.santa &&
      this.santa.visible &&
      isSantaInteractivePhase(this.santaMachine && this.santaMachine.phase)
    ) {
      const target = this.santaHit || this.santa;
      const hit = ray.intersectObject(target, !this.santaHit);
      if (hit.length) return { kind: 'santa' };
    }
    const moonPickable =
      this.moonMesh &&
      this.moonGroup &&
      this.moonGroup.visible &&
      (this._moonVisibility == null ? 1 : this._moonVisibility) > 0.01
        ? this.moonMesh
        : null;
    const targets = [this.starMesh, this.starPick, moonPickable, this.snowmanHit].filter(Boolean);
    if (
      this.annualGiftActive &&
      this.annualGiftGroup &&
      this.annualGiftGroup.visible &&
      this.annualGiftHit
    ) {
      targets.push(this.annualGiftHit);
    }
    if (this.giftHits) for (const g of this.giftHits) targets.push(g);
    if (this.mailboxHit) targets.push(this.mailboxHit);
    if (
      this.voiceCapsuleHit &&
      this.voiceCapsuleGroup &&
      this.voiceCapsuleGroup.visible &&
      this.voiceCapsuleState &&
      this.voiceCapsuleState.visible
    ) {
      targets.push(this.voiceCapsuleHit);
    }
    if (this.mascotHit) targets.push(this.mascotHit);
    if (this.chimneyHit) targets.push(this.chimneyHit);
    if (this.cabinDoorHit) targets.push(this.cabinDoorHit);
    if (this.cabinWindowHits) for (const w of this.cabinWindowHits) targets.push(w);
    if (this.cabinHit) targets.push(this.cabinHit);
    if (this.owlHit) targets.push(this.owlHit);
    if (this.signHit) targets.push(this.signHit);
    if (this.streetlampHit) targets.push(this.streetlampHit);
    if (this.cocoaHit) targets.push(this.cocoaHit);
    if (this.robinHit) targets.push(this.robinHit);
    if (this.trainLocoHit) targets.push(this.trainLocoHit);
    if (this.trainCarHits) for (const c of this.trainCarHits) targets.push(c);
    if (this.marshmallowHit) targets.push(this.marshmallowHit);
    if (this.gingerbreadBakeryHit) targets.push(this.gingerbreadBakeryHit);
    if (this.gingerbreadResidentHits) {
      for (const r of this.gingerbreadResidentHits) targets.push(r);
    }
    if (
      this.gingerbreadAnnualHit &&
      this.gingerbreadAnnualState &&
      this.gingerbreadAnnualState !== 'hidden'
    ) {
      targets.push(this.gingerbreadAnnualHit);
    }
    this.ornaments.forEach((g) => g.traverse((o) => {
      if (o.name === 'ornament-hit') targets.push(o);
    }));
    const hits = ray.intersectObjects(targets, false);
    const treeHits = ray.intersectObject(this.proxy, false);
    // Props and ornaments win when they are in front of (or on) the tree;
    // the tree wins when a prop sits behind it, so tapping the middle of the
    // fir never reports the cabin standing further back.
    const prop = hits.length ? hits[0] : null;
    const treeFirst = treeHits.length && (!prop || treeHits[0].distance + 0.35 < prop.distance);
    if (treeFirst) {
      const p = treeHits[0].point;
      const h = THREE.MathUtils.clamp((p.y - TREE.baseY) / (TREE.topY - TREE.baseY), 0.03, 0.97);
      let theta = Math.atan2(p.z, p.x);
      if (theta < 0) theta += Math.PI * 2;
      return { kind: 'tree', theta, height: h, radius: 1.06, point: p };
    }
    if (prop) {
      const o = prop.object;
      const isCabinHit = (obj) =>
        obj === this.chimneyHit ||
        obj === this.cabinDoorHit ||
        obj === this.cabinHit ||
        (Array.isArray(this.cabinWindowHits) && this.cabinWindowHits.includes(obj));
      if (isCabinHit(o)) {
        // Chimney top sits inside cabinHit's bounding box: keep chimney top priority intact.
        if (this.chimneyHit && hits.some((h) => h.object === this.chimneyHit)) {
          return { kind: 'chimney' };
        }
        // Check only near-face hits so tapping the back wall does not falsely trigger the front door.
        const nearCabinHits = hits.filter(
          (h) => isCabinHit(h.object) && h.distance <= prop.distance + 0.55,
        );
        if (this.cabinDoorHit && nearCabinHits.some((h) => h.object === this.cabinDoorHit)) {
          return { kind: 'cabin-door' };
        }
        if (
          Array.isArray(this.cabinWindowHits) &&
          nearCabinHits.some((h) => this.cabinWindowHits.includes(h.object))
        ) {
          return { kind: 'cabin-window' };
        }
        return { kind: 'cabin' };
      }
      if (o.name === 'ornament-hit') return { kind: 'ornament', id: o.userData.ornamentId };
      if (o.name === 'voice-capsule-hit') return { kind: 'voice-capsule' };
      if (o.name === 'mailbox-hit') {
        if (
          this.voiceCapsuleHit &&
          this.voiceCapsuleGroup &&
          this.voiceCapsuleGroup.visible &&
          hits.some(
            (h) => h.object === this.voiceCapsuleHit && h.distance <= prop.distance + 0.55,
          )
        ) {
          return { kind: 'voice-capsule' };
        }
        return { kind: 'mailbox' };
      }
      if (o.name === 'mascot-hit') return { kind: 'mascot' };
      if (o.name === 'owl-hit') return { kind: 'owl' };
      if (o.name === 'sign-hit') return { kind: 'sign' };
      if (o.name === 'streetlamp-hit') return { kind: 'streetlamp' };
      if (o.name === 'cocoa-hit') return { kind: 'cocoa' };
      if (o.name === 'robin-hit') return { kind: 'robin' };
      if (o.name === 'train-loco-hit') return { kind: 'train-loco' };
      if (o.name === 'train-car-hit') {
        if (
          this.gingerbreadAnnualHit &&
          this.gingerbreadAnnualState === 'riding' &&
          hits.some(
            (h) => h.object === this.gingerbreadAnnualHit && h.distance <= prop.distance + 0.55,
          )
        ) {
          return { kind: 'gingerbread-annual' };
        }
        const nearResident = hits.find(
          (h) =>
            h.object.name === 'gingerbread-resident-hit' &&
            h.distance <= prop.distance + 0.55,
        );
        if (nearResident) {
          return {
            kind: 'gingerbread-resident',
            index: nearResident.object.userData.residentIndex || 0,
          };
        }
        return { kind: 'train-car', index: o.userData.trainCarIndex || 1 };
      }
      if (o.name === 'gingerbread-annual-hit') return { kind: 'gingerbread-annual' };
      if (o.name === 'gingerbread-resident-hit') {
        return { kind: 'gingerbread-resident', index: o.userData.residentIndex || 0 };
      }
      if (o.name === 'gingerbread-bakery-hit') {
        if (
          this.gingerbreadAnnualHit &&
          this.gingerbreadAnnualState === 'arrived' &&
          hits.some(
            (h) => h.object === this.gingerbreadAnnualHit && h.distance <= prop.distance + 0.65,
          )
        ) {
          return { kind: 'gingerbread-annual' };
        }
        return { kind: 'gingerbread-bakery' };
      }
      if (o.name === 'marshmallow-hit') return { kind: 'marshmallow' };
      if (o.name === 'star' || o.name === 'star-pick') return { kind: 'star' };
      if (o.name === 'moon') return { kind: 'moon' };
      if (o.name === 'snowman-hit') return { kind: 'snowman' };
      if (o.name === 'annual-gift-hit') return { kind: 'annual-gift' };
      if (o.name === 'gift-hit') return { kind: 'gift', index: o.userData.giftIndex };
    }
    return { kind: 'none' };
  }

  // ---------- effects ----------
  burst(...a) { return burst(this, ...a); }
  fireworks() { return fireworks(this); }
  goldenRain() { return goldenRain(this); }
  sparkleAt(t, h, r) { return sparkleAt(this, t, h, r); }
  snowAvalanche() { return snowAvalanche(this); }
  rainbowWave() { return rainbowWave(this); }
  shootingStar(opts) { return shootingStar(this, opts); }
  launchSanta(opts) { return launchSanta(this, opts); }
  setSantaHolidayWindow(isHoliday) {
    this.santaHolidayWindow = Boolean(isHoliday);
    setCampfireHolidayCup(this, this.santaHolidayWindow);
    if (this.santaMachine && this.santaMachine.phase === 'idle') {
      this.santaMachine = {
        ...this.santaMachine,
        mode: resolveSantaMode(this.santaHolidayWindow),
      };
    }
  }
  setSantaPaused(paused) {
    this.santaPaused = Boolean(paused);
  }
  claimSantaBlessing() {
    if (!this.santaMachine) {
      return { claimed: false, mode: 'regular', moonPhaseLabel: this.moonPhaseInfo?.label ?? '' };
    }
    const res = claimSantaBlessing(this.santaMachine);
    this.santaMachine = res.state;
    return {
      claimed: res.claimed,
      mode: res.state.mode,
      moonPhaseLabel: this.moonPhaseInfo?.label ?? '',
    };
  }
  characterWave() { return characterWave(this); }
  mailboxCelebrate() { return mailboxCelebrate(this); }
  /** Run a wave of light up the fairy-light string (bottom -> top). */
  pulseLights() {
    this.lightWaveStart = this.elapsed;
    this._lightPulse = 1.35;
  }
  /** Switch the tree light mode: 0 warm gold, 1 golden wave, 2 vintage multicolor. */
  setTreeLightMode(mode) {
    this.treeLightMode = ((Number(mode) || 0) % 3 + 3) % 3;
    this.rainbowUntil = 0;
    return this.treeLightMode;
  }
  /** Tap the snowman: one cheerful pirouette + little hop. */
  spinSnowman() {
    this.snowmanSpinT = this.elapsed;
    this._glowBoost = Math.max(this._glowBoost || 1, 1.18);
    return true;
  }
  /** Tap a gift: squash, hop and land back on the skirt. */
  hopGift(index) {
    const g = this.gifts && this.gifts[index];
    if (!g) return false;
    g.hopT = this.elapsed;
    this._glowBoost = Math.max(this._glowBoost || 1, 1.25);
    return true;
  }
  /** Toggle visibility and claimed visual state of the Christmas Day (12/25) annual limited gift. */
  setChristmasDayActive(active, claimed) {
    const nextActive = Boolean(active);
    this.annualGiftActive = nextActive;
    if (claimed !== undefined) {
      this.annualGiftClaimed = Boolean(claimed);
    }
    if (this.annualGiftGroup) {
      this.annualGiftGroup.visible = nextActive;
      if (!nextActive && this.annualGiftLidPivot) {
        this.annualGiftLidPivot.rotation.x = 0;
        this.annualGiftLidPivot.position.y = 0.34;
        if (this.annualGiftInnerGlowMat) this.annualGiftInnerGlowMat.opacity = 0;
      }
    }
  }
  /** Play lid-open hop animation and warm golden stardust burst on the annual limited gift. */
  openAnnualGift() {
    this.annualGiftClaimed = true;
    this.annualGiftOpenT = this.elapsed;
    this._glowBoost = Math.max(this._glowBoost || 1, 1.38);
    if (this.annualGiftGroup && this.annualGiftGroup.visible) {
      const origin = new THREE.Vector3(0, 0.42, 0);
      this.annualGiftGroup.localToWorld(origin);
      const n = this.quality === 'saver' ? 18 : 42;
      burst(this, origin, [0xffe7a8, 0xffc65c, 0xfff8e2, 0xf2a84c], n, 1.85, 1.65, 0.08, -1.25);
    }
  }

  // T11 ambient clearing micro-interactions ----------------------------
  /** Tap Victorian streetlamp: warm glow pulse + golden stardust puff. */
  triggerStreetlampPulse() {
    this.streetlampPulseT = this.elapsed;
    this._lightPulse = Math.max(this._lightPulse || 0, 0.85);
    if (this.streetlampLanternWorld) {
      const n = this.quality === 'saver' ? 18 : 34;
      burst(this, this.streetlampLanternWorld, [0xffdfa0, 0xffb85c, 0xfff5dc], n, 1.25, 1.35, 0.065, -0.55);
    }
    return true;
  }
  /** Tap hot cocoa mug: gentle hop + lush warm steam surge. */
  triggerCocoaSteam() {
    this.cocoaHopT = this.elapsed;
    this.cocoaSteamBoostUntil = this.elapsed + 2.6;
    if (this.cocoaGroup) {
      const p = new THREE.Vector3();
      this.cocoaGroup.getWorldPosition(p);
      p.y += 0.22;
      const n = this.quality === 'saver' ? 10 : 20;
      burst(this, p, [0xfff6ea, 0xffdfad, 0xe8dfd5], n, 0.65, 1.45, 0.055, 0.35);
    }
    return true;
  }
  /** Tap perched robin: cheerful hop + rapid wing flutter + snow shake. */
  triggerRobinHop() {
    this.robinHopT = this.elapsed;
    if (this.robinGroup) {
      const p = new THREE.Vector3();
      this.robinGroup.getWorldPosition(p);
      p.y += 0.08;
      const n = this.quality === 'saver' ? 14 : 28;
      burst(this, p, [0xffffff, 0xdbe8f8, 0xc3d8f0], n, 1.1, 1.25, 0.05, -2.1);
    }
    return true;
  }
  /** Tap signpost winter owl: soft hoot, wing flutter, and startled bench robin. */
  triggerOwlTap() {
    return triggerOwlTap(this);
  }
  /** Trigger toy steam train whistle, headlamp flash & chimney steam puff (with 2.2s cooldown). */
  triggerTrainWhistle(variant = 'near') {
    return triggerTrainWhistle(this, variant);
  }
  /** Trigger gentle bump & window glow on the tender (1) or caboose (2) car. */
  triggerTrainCarBump(carIndex = 1) {
    return triggerTrainCarBump(this, carIndex);
  }
  /** Pause or resume train motion along the narrow-gauge loop. */
  setTrainPaused(paused) {
    this._trainUserPaused = Boolean(paused);
    const hidden = typeof document !== 'undefined' && document.visibilityState !== 'visible';
    setTrainPaused(this, this._trainUserPaused || hidden);
  }
  /** Begin interactive marshmallow roasting near the snowy clearing campfire. */
  startRoastMarshmallow(opts) {
    if (this.campfire) this.campfire.onRoastProgress = this.onRoastProgress;
    return startRoastMarshmallow(this, opts);
  }
  /** Update roasting skewer target position from normalized device coords. */
  setRoastPointer(ndcX, ndcY, dragging = true) {
    setRoastPointer(this, ndcX, ndcY, dragging);
  }
  /** Release skewer drag and move marshmallow into foreground showcase ready state. */
  finishRoastHold() {
    return finishRoastHold(this);
  }
  /** Eat the roasted marshmallow with a warm sparkle burst and restore camera orbit. */
  eatMarshmallow() {
    return eatMarshmallow(this);
  }
  /** Exit marshmallow roasting cleanly and restore camera orbit. */
  cancelRoastMarshmallow() {
    return cancelRoastMarshmallow(this);
  }
  /** Toggle visibility of the holiday-only fireside miniature Christmas cocoa cup. */
  setCampfireHolidayCup(visible) {
    setCampfireHolidayCup(this, visible);
  }
  /** Update visibility, unlock glow, and playing tape animation of the mailbox-side cassette deck. */
  setVoiceCapsuleState(next) {
    setVoiceCapsuleState(this, next);
  }
  /** Sync optional 12/24–25 annual gingerbread resident (null hides cleanly). */
  setAnnualGingerbread(data) {
    setAnnualGingerbread(this, data);
  }
  /** Tap the miniature gingerbread bakery beside the cabin. */
  triggerGingerbreadBakeryTap() {
    return triggerGingerbreadBakeryTap(this);
  }
  /** Tap one of the permanent gingerbread residents (0 or 1). */
  triggerGingerbreadResidentTap(index = 0) {
    return triggerGingerbreadResidentTap(this, index);
  }
  /** Tap the holiday annual gingerbread resident. */
  triggerAnnualGingerbreadTap() {
    return triggerAnnualGingerbreadTap(this);
  }
  /** Feed throttled normalized pointer coords for gentle angle-clamped owl gaze tracking. */
  setPointerNdc(ndcX, ndcY) {
    if (!Number.isFinite(ndcX) || !Number.isFinite(ndcY)) return;
    this.pointerNdc.x = THREE.MathUtils.clamp(ndcX, -1, 1);
    this.pointerNdc.y = THREE.MathUtils.clamp(ndcY, -1, 1);
    this.pointerNdc.active = true;
    this.pointerNdc.lastAt = this.elapsed;
  }
  /** Orthogonal daily winter weather control with 2.2s smooth transitions. */
  setWeather({ mode = 'auto', kind = 'snow', instant = false } = {}) {
    this.weatherMode = mode;
    this.weatherKind = kind;
    const next = getWeatherPreset(kind);
    if (instant || !this._weatherState) {
      this._weatherState = { ...next };
      this._weatherFrom = null;
      this._weatherTo = null;
      this._weatherT = 1;
      this.wind.strength = next.windStrength;
      this.wind.angle = next.windAngleRad;
      this.wind.x = Math.cos(next.windAngleRad) * next.windStrength;
      this.wind.z = Math.sin(next.windAngleRad) * next.windStrength;
      this._applyAtmosphere();
      return this._weatherState;
    }
    if (this._weatherT < 1 && this._weatherTo && this._weatherTo.kind === next.kind) {
      return this._weatherTo;
    }
    if (this._weatherState.kind === next.kind && this._weatherT >= 1) {
      return this._weatherState;
    }
    this._weatherFrom = { ...this._weatherState };
    this._weatherTo = { ...next };
    this._weatherT = 0;
    this._weatherDur = 2.2;
    return next;
  }
  /** Tap cabin chimney flue: stoke fireplace embers + warmer fuller smoke. */
  triggerChimneyEmbers() {
    this.chimneyEmberUntil = this.elapsed + 3.0;
    if (this.cabin && this.chimneyLocal) {
      const origin = this.cabin.localToWorld(this.chimneyLocal.clone());
      const n = this.quality === 'saver' ? 16 : 30;
      burst(this, origin, [0xffa94a, 0xff6e2b, 0xffe29c], n, 1.55, 1.65, 0.06, 0.42);
    }
    return true;
  }
  /** Subtle porch-lantern flash & sway feedback when tapping the cabin door. */
  triggerCabinDoorFeedback() {
    this.cabinDoorFlashUntil = this.elapsed + 0.78;
  }
  /** Subtle warm window glow feedback when tapping a cabin window. */
  triggerCabinWindowFeedback() {
    this.cabinWindowFlashUntil = this.elapsed + 0.85;
  }

  // Easter-egg helpers -------------------------------------------------
  /** Signpost wobble: the plank swings on its post for a moment. */
  nudgeSign() { this.signSwing = 1.4; }
  /** Sky answer to a double tap: aurora flares, plus camera-relative high sparkles. */
  flareSky() {
    this.auroraBoost = 2.6;
    const camPos = this.camera.position.clone();
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const aspect = this.camera.aspect || 1;
    const n = this.quality === 'saver' ? 42 : 76;
    for (let i = 0; i < 3; i++) {
      const dist = 26 + Math.random() * 5;
      const halfH = dist * tanH;
      const halfW = halfH * aspect;
      const nx = (Math.random() - 0.5) * (aspect > 1 ? 1.25 : 1.5);
      const ny = 0.42 + Math.random() * 0.40;
      const p = camPos.clone()
        .addScaledVector(fwd, dist)
        .addScaledVector(right, nx * halfW)
        .addScaledVector(up, ny * halfH);
      setTimeout(() => {
        if (this.disposed) return;
        burst(this, p, [0x7fffd4, 0x9fd8ff, 0xd8c8ff, 0xffffff], n, 1.85, 2.6, 0.28, -0.35);
      }, i * 220);
    }
  }

  setCandleMode(on) {
    this.candleMode = Boolean(on);
    this._glowBoost = Math.max(this._glowBoost || 1, this.candleMode ? 1.35 : 1);
    this._applyAtmosphere();
  }

  /** Orthogonal time-of-day control composed on top of active theme and candleMode. */
  setTimeOfDay({ mode = 'auto', hour = 21.0, instant = false } = {}) {
    const prevMode = this.timeMode;
    this.timeMode = mode;
    const h = Number.isFinite(hour) ? hour : 21.0;
    this._targetHour = h;
    const next = getDayNightState(h);
    if (instant || !this._dayNightState) {
      this._dayNightState = next;
      this._dayNightFrom = null;
      this._dayNightTo = null;
      this._dayNightT = 1;
      this._applyAtmosphere();
      return this._dayNightState;
    }
    const maxWeightDelta = (a, b) => Math.max(
      Math.abs(a.weights.dawn - b.weights.dawn),
      Math.abs(a.weights.day - b.weights.day),
      Math.abs(a.weights.dusk - b.weights.dusk),
      Math.abs(a.weights.night - b.weights.night),
      Math.abs(a.weights.lateNight - b.weights.lateNight),
    );
    // Avoid restarting a 1.6s transition on steady 1s auto-clock ticks.
    if (this._dayNightT < 1 && this._dayNightTo && mode === prevMode && maxWeightDelta(this._dayNightTo, next) < 0.02) {
      return this._dayNightTo;
    }
    const dw = maxWeightDelta(this._dayNightState, next);
    if (mode === prevMode && dw < 0.02) {
      this._dayNightState = next;
      if (dw > 0.0001) this._applyAtmosphere();
      return this._dayNightState;
    }
    this._dayNightFrom = {
      ...this._dayNightState,
      weights: { ...this._dayNightState.weights },
    };
    this._dayNightTo = next;
    this._dayNightT = 0;
    this._dayNightDur = 1.6;
    return next;
  }

  _lerpDayNight(from, to, k) {
    const l = (a, b) => a + (b - a) * k;
    const fw = from.weights;
    const tw = to.weights;
    const weights = {
      dawn: l(fw.dawn, tw.dawn),
      day: l(fw.day, tw.day),
      dusk: l(fw.dusk, tw.dusk),
      night: l(fw.night, tw.night),
      lateNight: l(fw.lateNight, tw.lateNight),
    };
    return {
      hour: k < 0.5 ? from.hour : to.hour,
      period: k < 0.5 ? from.period : to.period,
      weights,
      daylight: l(from.daylight, to.daylight),
      duskGlow: l(from.duskGlow, to.duskGlow),
      nightFactor: l(from.nightFactor, to.nightFactor),
      calmFactor: l(from.calmFactor, to.calmFactor),
      sunElevation: l(from.sunElevation, to.sunElevation),
      sunAzimuth: l(from.sunAzimuth, to.sunAzimuth),
    };
  }

  // ---------- camera ----------
  rotateBy(dAz, dPol) {
    this.orbit.tAz += dAz;
    this.orbit.tPol = THREE.MathUtils.clamp(this.orbit.tPol + dPol, 0.62, 1.52);
  }
  zoomBy(factor) {
    this.orbit.tDist = THREE.MathUtils.clamp(this.orbit.tDist * factor, 7.2, 19);
  }
  frameDecorate() {
    if (this._decorateFramed) return;
    this._decorateFramed = true;
    this._savedDecorate = {
      tPol: this.orbit.tPol, tDist: this.orbit.tDist,
      tFov: this.tFov, tViewTargetY: this.tViewTargetY,
    };
    this.autoRotate = false;
    this.spinVel = 0;
    this.polVel = 0;
    this._applyDecorateFraming();
  }
  _applyDecorateFraming() {
    const aspect = this.camera.aspect || 1;
    if (aspect < 0.8) {           // portrait phone: sheet covers the lower half
      // Keep the whole topper star clear of the top bar and the tier-5 band
      // (height 0.30) visible above the sheet even on a 360x640 screen.
      this.orbit.tPol = 1.30;
      this.tFov = 50;
      if (window.innerHeight <= 700) {
        // 360x640: keep the full topper below the top bar and the h<=0.30
        // hang band above the decorate sheet.
        this.orbit.tDist = 21.5;
        this.tViewTargetY = 0.0;
      } else {
        this.orbit.tDist = 13.8;
        this.tViewTargetY = 2.49;
      }
    } else if (aspect < 1.25) {   // tablet / squarish
      this.orbit.tDist = Math.max(this.orbit.tDist, 15.2);
      this.orbit.tPol = 1.22;
      this.tFov = 54;
      this.tViewTargetY = 1.6;
    } else {                      // desktop: the sheet is a side panel
      this.orbit.tDist = Math.max(this.orbit.tDist, 13.4);
      this.orbit.tPol = 1.2;
      this.tFov = 50;
      this.tViewTargetY = 1.9;
    }
  }
  restoreDecorate() {
    if (!this._decorateFramed) return;
    this._decorateFramed = false;
    const s = this._savedDecorate;
    if (s) {
      this.orbit.tPol = s.tPol; this.orbit.tDist = s.tDist;
      this.tFov = s.tFov; this.tViewTargetY = s.tViewTargetY;
    }
    this._savedDecorate = null;
  }
  focusCabin() {
    if (!this._savedOrbit) {
      this._savedOrbit = { tAz: this.orbit.tAz, tPol: this.orbit.tPol, tDist: this.orbit.tDist };
    }
    this.autoRotate = false;
    this.spinVel = 0;
    this.polVel = 0;
    // camera sits opposite the cabin so it looks back at the tree
    this.orbit.tAz = Math.atan2(-LAYOUT.cabin[0], -LAYOUT.cabin[1]) + 0.22;
    this.orbit.tPol = 1.3;
    this.orbit.tDist = 15.5;
  }
  restoreOrbit() {
    const s = this._savedOrbit;
    if (!s) return;
    this.orbit.tAz = s.tAz; this.orbit.tPol = s.tPol; this.orbit.tDist = s.tDist;
    this._savedOrbit = null;
    this.autoRotate = true;
  }

  // ---------- themes (purely visual, lerped on shared uniforms) ----------
  _liveColors() {
    const g = G;
    return {
      key: g.uKeyColor.value, sky: g.uSkyColor.value, ground: g.uGroundColor.value, rim: g.uRimColor.value,
      glow: g.uGlowColor.value, fog: g.uFogColor.value, snowTop: g.uSnowTop.value, snowShade: g.uSnowShade.value,
      foliage: g.uFoliageTint.value, fogScene: this.scene.fog.color,
      skyTop: this.skyUniforms.uTop.value, skyMid: this.skyUniforms.uMid.value, skyLow: this.skyUniforms.uLow.value,
      warm: this.skyUniforms.uWarm.value, cool: this.skyUniforms.uCool.value,
      auroraA: this.auroraPalette.uColA.value, auroraB: this.auroraPalette.uColB.value, auroraC: this.auroraPalette.uColC.value,
      groundTint: this._groundTint || (this._groundTint = new THREE.Color(0xa9bde3)),
    };
  }
  _themeSnapshot() {
    const live = this._liveColors();
    const c = {};
    for (const k in live) c[k] = live[k].clone();
    return {
      c,
      n: {
        fogDensity: this.scene.fog.density,
        auroraMul: this._auroraMul == null ? 1 : this._auroraMul,
        exposure: this._themeExposure == null ? 1.0 : this._themeExposure,
        post: this._themePost == null ? 0.24 : this._themePost,
      },
    };
  }
  _applyThemeMix(from, to, k) {
    const base = this._themeBase || (this._themeBase = this._themeSnapshot());
    for (const key in to.c) {
      if (!base.c[key]) base.c[key] = to.c[key].clone();
      base.c[key].copy(from.c[key]).lerp(to.c[key], k);
    }
    const l = (a, b) => a + (b - a) * k;
    base.n.fogDensity = l(from.n.fogDensity, to.n.fogDensity);
    base.n.auroraMul = l(from.n.auroraMul, to.n.auroraMul);
    base.n.exposure = l(from.n.exposure, to.n.exposure);
    base.n.post = l(from.n.post, to.n.post);
    this._auroraMul = base.n.auroraMul;
    this._themeExposure = base.n.exposure;
    this._themePost = base.n.post;
    this._applyAtmosphere();
  }

  /**
   * Orthogonal atmosphere composer: combines pure theme snapshot (_themeBase),
   * live day-night weights (_dayNightState), and candleMode without overwriting any source.
   * When weights.night === 1 (and others 0), output is bit-for-bit aligned with v2.1 night.
   */
  _applyAtmosphere() {
    if (!this._themeBase || !this._dayNightState) return;
    const tc = this._themeBase.c;
    const tn = this._themeBase.n;
    const dn = this._dayNightState;
    const w = dn.weights;
    const baseLight = this._baseLight || { hemi: 0.3, moon: 1.0, key: 0.54, backKey: 0.50, tree: 36 };
    const on = this.candleMode;

    // Temporary scratch colors to stay allocation-free inside render loops.
    const tmp = this._atmoTmp || (this._atmoTmp = {
      skyTop: new THREE.Color(),
      skyMid: new THREE.Color(),
      skyLow: new THREE.Color(),
      warm: new THREE.Color(),
      cool: new THREE.Color(),
      fog: new THREE.Color(),
      key: new THREE.Color(),
      sky: new THREE.Color(),
      ground: new THREE.Color(),
      rim: new THREE.Color(),
      glow: new THREE.Color(),
      groundTint: new THREE.Color(),
      foliage: new THREE.Color(),
      snowEmissive: new THREE.Color(),
      backKeyCol: new THREE.Color(),
      sunDir: new THREE.Vector3(),
      moonPos: new THREE.Vector3(),
      keyPos: new THREE.Vector3(),
      pColor: new THREE.Color(),
      work: new THREE.Color(),
      dawnTop: new THREE.Color(0x162752),
      dawnMid: new THREE.Color(0x466b9f),
      dawnLow: new THREE.Color(0xd8adb0),
      dawnWarm: new THREE.Color(0xf5a97c),
      dawnCool: new THREE.Color(0x5a84ba),
      dawnFog: new THREE.Color(0x7c8aa6),
      dawnHemiSky: new THREE.Color(0x7a9fd0),
      dawnHemiGnd: new THREE.Color(0x34435d),
      dawnMoonCol: new THREE.Color(0xffd2b2),
      dawnKeyCol: new THREE.Color(0xffc99e),
      dawnBackCol: new THREE.Color(0xb0c2e0),
      dawnGroundTint: new THREE.Color(0xc2cbd9),
      dawnEmissive: new THREE.Color(0x21293c),
      dayTop: new THREE.Color(0x4688cf),
      dayMid: new THREE.Color(0x81b6e4),
      dayLow: new THREE.Color(0xdcebfa),
      dayWarm: new THREE.Color(0xf0f4f8),
      dayCool: new THREE.Color(0x9bc4e6),
      dayFog: new THREE.Color(0xc7dcf0),
      dayHemiSky: new THREE.Color(0xb4d7f7),
      dayHemiGnd: new THREE.Color(0x617694),
      dayMoonCol: new THREE.Color(0xfff2de),
      dayKeyCol: new THREE.Color(0xfff5e8),
      dayBackCol: new THREE.Color(0xc0d8f2),
      dayGroundTint: new THREE.Color(0xd4dfec),
      dayEmissive: new THREE.Color(0x384c66),
      duskTop: new THREE.Color(0x1d234d),
      duskMid: new THREE.Color(0x584372),
      duskLow: new THREE.Color(0xcf7f72),
      duskWarm: new THREE.Color(0xffab6c),
      duskCool: new THREE.Color(0x5264a0),
      duskFog: new THREE.Color(0x5c4660),
      duskHemiSky: new THREE.Color(0x8c79a8),
      duskHemiGnd: new THREE.Color(0x302235),
      duskMoonCol: new THREE.Color(0xffac7c),
      duskKeyCol: new THREE.Color(0xffc896),
      duskBackCol: new THREE.Color(0xb086a8),
      duskGroundTint: new THREE.Color(0xbca3b0),
      duskEmissive: new THREE.Color(0x2a1d2f),
      nightEmissive: new THREE.Color(0x050b18),
      warmFill: new THREE.Color(0xffe0b6),
      candleKey: new THREE.Color(0x9c6a3c),
      candleRim: new THREE.Color(0x6476b8),
      dawnSunDir: new THREE.Vector3(0.74, 0.14, -0.66).normalize(),
      daySunDir: new THREE.Vector3(0.58, 0.42, -0.70).normalize(),
      duskSunDir: new THREE.Vector3(-0.56, 0.08, -0.82).normalize(),
      nightSunDir: new THREE.Vector3(-0.56, 0.08, -0.82).normalize(),
      dawnMoonPos: new THREE.Vector3(11.0, 6.5, -6.0),
      dayMoonPos: new THREE.Vector3(10.0, 11.5, 9.0),
      duskMoonPos: new THREE.Vector3(-11.0, 5.2, -9.0),
      dawnKeyPos: new THREE.Vector3(8.5, 6.2, 8.5),
      dayKeyPos: new THREE.Vector3(6.5, 8.5, 10.5),
      duskKeyPos: new THREE.Vector3(7.0, 6.0, 9.5),
    });

    const addScaledColor = (out, col, weight) => {
      out.r += col.r * weight;
      out.g += col.g * weight;
      out.b += col.b * weight;
    };

    const blendColor = (out, themeCol, dawnC, dawnMix, dayC, dayMix, duskC, duskMix, lateMul) => {
      out.setRGB(0, 0, 0);
      if (w.night > 0) addScaledColor(out, themeCol, w.night);
      if (w.lateNight > 0) {
        tmp.work.copy(themeCol).multiplyScalar(lateMul);
        addScaledColor(out, tmp.work, w.lateNight);
      }
      if (w.dawn > 0) {
        tmp.work.copy(themeCol).lerp(dawnC, dawnMix);
        addScaledColor(out, tmp.work, w.dawn);
      }
      if (w.day > 0) {
        tmp.work.copy(themeCol).lerp(dayC, dayMix);
        addScaledColor(out, tmp.work, w.day);
      }
      if (w.dusk > 0) {
        tmp.work.copy(themeCol).lerp(duskC, duskMix);
        addScaledColor(out, tmp.work, w.dusk);
      }
    };

    const blendNum = (nVal, dawnVal, dayVal, duskVal, lateVal) =>
      nVal * w.night + dawnVal * w.dawn + dayVal * w.day + duskVal * w.dusk + lateVal * w.lateNight;

    // 1. Sky dome & fog palette (theme-tinted across all periods)
    blendColor(tmp.skyTop, tc.skyTop, tmp.dawnTop, 0.80, tmp.dayTop, 0.86, tmp.duskTop, 0.78, 0.72);
    blendColor(tmp.skyMid, tc.skyMid, tmp.dawnMid, 0.80, tmp.dayMid, 0.88, tmp.duskMid, 0.80, 0.76);
    blendColor(tmp.skyLow, tc.skyLow, tmp.dawnLow, 0.88, tmp.dayLow, 0.90, tmp.duskLow, 0.84, 0.78);
    blendColor(tmp.warm, tc.warm, tmp.dawnWarm, 0.90, tmp.dayWarm, 0.82, tmp.duskWarm, 0.86, 0.65);
    blendColor(tmp.cool, tc.cool, tmp.dawnCool, 0.78, tmp.dayCool, 0.84, tmp.duskCool, 0.78, 0.78);
    blendColor(tmp.fog, tc.fog, tmp.dawnFog, 0.80, tmp.dayFog, 0.86, tmp.duskFog, 0.80, 0.78);

    // 2. Scene lights palette (theme-tinted)
    blendColor(tmp.sky, tc.sky, tmp.dawnHemiSky, 0.75, tmp.dayHemiSky, 0.78, tmp.duskHemiSky, 0.74, 0.85);
    blendColor(tmp.ground, tc.ground, tmp.dawnHemiGnd, 0.78, tmp.dayHemiGnd, 0.82, tmp.duskHemiGnd, 0.76, 0.82);
    blendColor(tmp.rim, tc.rim, tmp.dawnMoonCol, 0.78, tmp.dayMoonCol, 0.80, tmp.duskMoonCol, 0.78, 0.88);
    blendColor(tmp.key, tc.key, tmp.dawnKeyCol, 0.72, tmp.dayKeyCol, 0.76, tmp.duskKeyCol, 0.74, 0.86);
    tmp.glow.copy(tc.glow);
    blendColor(tmp.groundTint, tc.groundTint, tmp.dawnGroundTint, 0.72, tmp.dayGroundTint, 0.78, tmp.duskGroundTint, 0.72, 0.84);

    // Preserve clear theme identity (emerald / aurora / champagne / rose) in bright periods
    // by lifting the theme's own skyLow + warm chroma into daylight/twilight sky & snow.
    // Night & late_night stay completely untouched for v2.1 baseline identity.
    const chromaWeight = w.day * 0.24 + w.dusk * 0.22 + w.dawn * 0.14;
    if (chromaWeight > 0.001) {
      tmp.work.copy(tc.skyLow).add(tc.warm).multiplyScalar(0.5);
      const peak = Math.max(tmp.work.r, tmp.work.g, tmp.work.b, 0.001);
      tmp.work.multiplyScalar(0.92 / peak);
      tmp.skyTop.lerp(tmp.work, chromaWeight * 0.65);
      tmp.skyMid.lerp(tmp.work, chromaWeight * 0.85);
      tmp.skyLow.lerp(tmp.work, chromaWeight);
      tmp.fog.lerp(tmp.work, chromaWeight * 0.78);
      tmp.groundTint.lerp(tmp.work, chromaWeight * 0.55);
    }
    tmp.foliage.copy(tc.foliage).multiplyScalar(blendNum(1.0, 1.08, 1.18, 1.05, 0.94));
    tmp.snowEmissive.setRGB(0, 0, 0);
    addScaledColor(tmp.snowEmissive, tmp.nightEmissive, w.night + w.lateNight * 0.75);
    addScaledColor(tmp.snowEmissive, tmp.dawnEmissive, w.dawn);
    addScaledColor(tmp.snowEmissive, tmp.dayEmissive, w.day);
    addScaledColor(tmp.snowEmissive, tmp.duskEmissive, w.dusk);

    // Pure candleMode offset applied orthogonally on top of (theme × dayNight)
    if (on) {
      tmp.key.copy(tmp.candleKey);
      tmp.sky.multiplyScalar(0.42);
      tmp.ground.multiplyScalar(0.6);
      tmp.rim.copy(tmp.candleRim);
    }

    // Write shared live uniforms
    const live = this._liveColors();
    live.key.copy(tmp.key);
    live.sky.copy(tmp.sky);
    live.ground.copy(tmp.ground);
    live.rim.copy(tmp.rim);
    live.glow.copy(tmp.glow);
    live.fog.copy(tmp.fog);
    live.fogScene.copy(tmp.fog);
    live.snowTop.copy(tc.snowTop);
    live.snowShade.copy(tc.snowShade);
    live.foliage.copy(tmp.foliage);
    live.skyTop.copy(tmp.skyTop);
    live.skyMid.copy(tmp.skyMid);
    live.skyLow.copy(tmp.skyLow);
    live.warm.copy(tmp.warm);
    live.cool.copy(tmp.cool);
    live.auroraA.copy(tc.auroraA);
    live.auroraB.copy(tc.auroraB);
    live.auroraC.copy(tc.auroraC);
    live.groundTint.copy(tmp.groundTint);

    const ws = this._weatherState || getWeatherPreset('snow');
    this.scene.background.copy(tmp.fog);
    const fogDensity = blendNum(tn.fogDensity, 0.0145, 0.0095, 0.0128, tn.fogDensity * 1.08) * ws.fogMul;
    this.scene.fog.density = fogDensity;
    G.uFogDensity.value = fogDensity;

    // 3. Sky dome sun / dusk / cloud / milky-way uniforms
    tmp.sunDir.set(0, 0, 0)
      .addScaledVector(tmp.dawnSunDir, w.dawn)
      .addScaledVector(tmp.daySunDir, w.day)
      .addScaledVector(tmp.duskSunDir, w.dusk)
      .addScaledVector(tmp.nightSunDir, w.night + w.lateNight);
    if (tmp.sunDir.lengthSq() > 0.0001) tmp.sunDir.normalize();
    if (this.skyUniforms) {
      this.skyUniforms.uSunDir.value.copy(tmp.sunDir);
      this.skyUniforms.uSunGlow.value = blendNum(0.0, 0.48, 0.62, 0.85, 0.0);
      this.skyUniforms.uDuskGlow.value = blendNum(0.0, 0.62, 0.0, 1.0, 0.0);
      this.skyUniforms.uDaylight.value = blendNum(0.0, 0.28, 1.0, 0.34, 0.0);
      this.skyUniforms.uMilkyWay.value = blendNum(1.0, 0.14, 0.0, 0.22, 1.08) * Math.min(1.25, ws.starMul);
      this.skyUniforms.uCloudLight.value = blendNum(0.0, 0.48, 1.0, 0.72, 0.0);
    }

    // 4. Stars, aurora, moon, pond, snow sparkles & weather snow opacity
    this._dayNightAuroraMul = blendNum(1.0, 0.04, 0.0, 0.10, 0.78);
    if (this.auroraUniforms) {
      const aMul = tn.auroraMul * this._dayNightAuroraMul;
      this.auroraUniforms.forEach((u) => {
        if (u.uBase0) u.uBase.value = u.uBase0.value * aMul;
      });
    }
    if (this.starUniforms && this.starUniforms.uOpacity) {
      this.starUniforms.uOpacity.value = blendNum(1.0, 0.28, 0.0, 0.32, 1.05) * ws.starMul;
    }
    if (this.snowUniforms) {
      this.snowUniforms.forEach((u) => {
        if (u.uWeatherOpacity) u.uWeatherOpacity.value = ws.snowOpacityMul;
      });
    }
    this._weatherCabinGlowMul = ws.cabinGlowMul;
    const moonVis = blendNum(1.0, 0.38, 0.0, 0.68, 1.0);
    this._moonVisibility = moonVis;
    if (this.moonUniforms && this.moonUniforms.uVisibility) {
      this.moonUniforms.uVisibility.value = moonVis;
    }
    if (this.moonUniforms && this.moonUniforms.uDaylight) {
      this.moonUniforms.uDaylight.value = dn.daylight;
    }
    if (this.moonGroup) {
      this.moonGroup.visible = moonVis > 0.01;
      placeMoon(this);
    }
    if (this.pondUniforms && this.pondUniforms.uDaylight) {
      this.pondUniforms.uDaylight.value = blendNum(0.0, 0.38, 1.0, 0.26, 0.0);
    }
    if (this.sparkleUniforms && this.sparkleUniforms.uOpacity) {
      this.sparkleUniforms.uOpacity.value = blendNum(1.0, 0.78, 0.42, 0.85, 0.92);
    }

    this._moonHaloMul = blendNum(1.0, 0.14, 0.0, 0.28, 0.92);
    this._lampGlowMul = blendNum(1.0, 0.66, 0.08, 0.92, 0.86);
    this._treeLightBoost = blendNum(1.0, 0.80, 0.46, 0.92, 0.90);
    this._motionMul = blendNum(1.0, 0.96, 1.0, 0.98, 0.72);
    this._daylight = dn.daylight;

    // 5. Distant ridges & forest backdrop
    const backdropBright = blendNum(1.0, 1.18, 1.62, 1.18, 0.84);
    const backdropFogLift = blendNum(0.0, 0.30, 0.52, 0.28, 0.0);
    updateBackdropTheme(this, live.skyLow, live.fog, backdropBright, backdropFogLift);
    updateMoonTheme(this, live.rim, live.snowTop, w.dusk);

    // 6. Ground snow & tree foliage
    if (this.ground && this.ground.material && this.ground.material.color) {
      const groundMul = blendNum(0.92, 0.90, 0.98, 0.96, 0.92);
      this.ground.material.color.copy(live.groundTint).multiplyScalar(groundMul);
      this.ground.material.emissive.copy(tmp.snowEmissive);
      this.ground.material.emissiveIntensity = blendNum(0.35, 0.34, 0.28, 0.36, 0.28);
    }
    if (this.treeFoliageMat) this.treeFoliageMat.color.copy(live.foliage);

    // 7. Directional / hemi / tree point lights
    if (this.hemi) {
      const moonBase = this._moonBasePos || new THREE.Vector3(-10, 15, -9);
      const keyBase = this._keyBasePos || new THREE.Vector3(6.5, 8.5, 10.5);
      tmp.moonPos.set(0, 0, 0)
        .addScaledVector(moonBase, w.night + w.lateNight)
        .addScaledVector(tmp.dawnMoonPos, w.dawn)
        .addScaledVector(tmp.dayMoonPos, w.day)
        .addScaledVector(tmp.duskMoonPos, w.dusk);
      tmp.keyPos.set(0, 0, 0)
        .addScaledVector(keyBase, w.night + w.lateNight)
        .addScaledVector(tmp.dawnKeyPos, w.dawn)
        .addScaledVector(tmp.dayKeyPos, w.day)
        .addScaledVector(tmp.duskKeyPos, w.dusk);
      this.moonLight.position.copy(tmp.moonPos);
      this.keyLight.position.copy(tmp.keyPos);

      this.hemi.color.copy(live.sky);
      this.hemi.groundColor.copy(live.ground);
      this.moonLight.color.copy(live.rim);
      this.keyLight.color.copy(live.key);
      if (this.backKeyLight) {
        tmp.backKeyCol.copy(live.key).lerp(tmp.warmFill, 0.45);
        blendColor(tmp.backKeyCol, tmp.backKeyCol, tmp.dawnBackCol, 0.72, tmp.dayBackCol, 0.78, tmp.duskBackCol, 0.70, 0.85);
        this.backKeyLight.color.copy(tmp.backKeyCol);
      }
      if (this.treeGlow) this.treeGlow.color.copy(live.glow);

      const hemiI = blendNum(baseLight.hemi, 0.64, 1.12, 0.62, baseLight.hemi * 0.80);
      const moonI = blendNum(baseLight.moon, 0.96, 1.52, 1.12, baseLight.moon * 0.88);
      const keyI = blendNum(baseLight.key, 0.72, 0.72, 0.76, baseLight.key * 0.82);
      const backI = blendNum(baseLight.backKey, 0.50, 0.58, 0.52, baseLight.backKey * 0.82);
      const treeI = blendNum(baseLight.tree, 30.0, 11.0, 32.0, baseLight.tree * 0.86);

      this.hemi.intensity = on ? hemiI * 0.40 : hemiI;
      this.moonLight.intensity = on ? moonI * 0.55 : moonI;
      this.keyLight.intensity = on ? keyI * 0.52 : keyI;
      if (this.backKeyLight) this.backKeyLight.intensity = on ? backI * 0.50 : backI;
      this._targetTreeGlowIntensity = on ? Math.max(treeI * 1.45, baseLight.tree * 1.45 * 0.5) : treeI * blendNum(0.96, 1.0, 1.0, 1.0, 1.0);
      if (this.treeGlow) this.treeGlow.intensity = this._targetTreeGlowIntensity;
      if (this.scene) {
        const envI = blendNum(1.0, 0.94, 0.88, 0.96, 0.92);
        this.scene.environmentIntensity = on ? envI * 0.55 : envI;
      }
    }

    // 8. Exposure & BloomPipeline
    const expMul = blendNum(1.0, 0.90, 0.90, 0.98, 0.94);
    this.renderer.toneMappingExposure = tn.exposure * expMul * (on ? 0.94 : 1.0);
    if (this.post && this.q.bloom) {
      const postStr = blendNum(tn.post, 0.10, 0.04, 0.18, tn.post * 0.94);
      this.post.strength = postStr + (on ? 0.09 : 0);
      this.post.threshold = blendNum(2.40, 2.65, 3.40, 2.35, 2.45);
      this.post.vignette = blendNum(0.30, 0.20, 0.14, 0.24, 0.34);
      this.post.grain = blendNum(0.03, 0.022, 0.015, 0.025, 0.032);
    }
  }

  _syncLights(live) {
    void live;
    this._applyAtmosphere();
  }
  setTheme(id, { instant = false } = {}) {
    const theme = typeof id === 'string' ? themeById(id) : id;
    const s = theme.scene;
    const C = (v) => new THREE.Color(v);
    const targets = {
      c: {
        key: C(s.key), sky: C(s.sky), ground: C(s.ground), rim: C(s.rim), glow: C(s.glow),
        fog: C(s.fog), snowTop: C(s.snowTop), snowShade: C(s.snowShade), foliage: C(s.foliage),
        fogScene: C(s.fog), skyTop: C(s.skyTop), skyMid: C(s.skyMid), skyLow: C(s.skyLow),
        warm: C(s.warm), cool: C(s.cool), auroraA: C(s.auroraA), auroraB: C(s.auroraB),
        auroraC: C(s.auroraC), groundTint: C(s.groundTint),
      },
      n: { fogDensity: s.fogDensity, auroraMul: s.auroraMul, exposure: s.exposure, post: s.post },
    };
    this.themeId = theme.id;
    try {
      const envTex = this.env && this.env.get(theme.id);
      if (envTex) setEnvironmentMap(envTex);
    } catch { /* lights-only fallback */ }
    const from = this._themeBase
      ? {
          c: Object.fromEntries(Object.entries(this._themeBase.c).map(([k, v]) => [k, v.clone()])),
          n: { ...this._themeBase.n },
        }
      : this._themeSnapshot();
    if (instant) {
      this._applyThemeMix(from, targets, 1);
      this._themeT = 1; this._themeFrom = from; this._themeTo = targets;
    } else {
      this._themeFrom = from; this._themeTo = targets; this._themeT = 0; this._themeDur = 2.4;
    }
    this._baseColors = {
      key: targets.c.key.clone(), sky: targets.c.sky.clone(),
      ground: targets.c.ground.clone(), rim: targets.c.rim.clone(),
    };
    return this.themeId;
  }

  // ---------- entry screen: live tree, lights rising bottom -> top ----------
  startEntryMode() {
    if (this.entryMode) return;
    this.entryMode = true;
    this._entryFinishing = false;
    this.entryT0 = this.elapsed;
    this.autoRotate = false;
    this.orbit.tPol = 1.33; this.orbit.tDist = 17.4; this.orbit.dist = 17.4;
    this.tViewTargetY = 2.55; this.viewTargetY = 2.55;
    this.tFov = 46;
    this.entryProgress = 0;
    this.entryStar = 0;
    if (this.treeLightUniforms) this.treeLightUniforms.uIgnite.value = 0;
  }
  endEntryMode() {
    if (!this.entryMode) return;
    this.entryMode = false;
    if (this.entryProgress < 0.999 || this.entryStar < 0.999) {
      this._entryFinishing = true;
    } else {
      this._entryFinishing = false;
      this.entryProgress = 1;
      this.entryStar = 1;
      if (this.treeLightUniforms) this.treeLightUniforms.uIgnite.value = 1;
    }
    const a = this.camera.aspect || 1;
    if (a < 0.7) { this.orbit.tDist = 16.0; this.tViewTargetY = 2.42; }
    else if (a < 1.0) { this.orbit.tDist = 13.2; this.tViewTargetY = 2.7; }
    else { this.orbit.tDist = 11.5; this.tViewTargetY = 3.0; }
    this.orbit.tPol = 1.34; this.tFov = 46;
    // Snap to the settled opening pose: the entry push-in leaves the camera
    // slightly off-target, and a slow damping glide after tapping “enter” would
    // drift pick targets under the visitor's finger on slow devices.
    this.orbit.tAz = 0.5; this.orbit.azimuth = 0.5;
    this.orbit.polar = this.orbit.tPol;
    this.orbit.dist = this.orbit.tDist;
    this.viewTargetY = this.tViewTargetY;
    this.camera.fov = this.tFov;
    this.camera.updateProjectionMatrix();
    this.autoRotate = true;
  }

  /** Preview or sync the astronomical lunar phase for a given date/timestamp. */
  setMoonDate(dateInput) {
    return updateMoonPhase(this, dateInput);
  }

  // ---------- snowfall amount (0 off / 1 light / 2 normal) ----------
  setSnowLevel(level) {
    const lv = THREE.MathUtils.clamp(level | 0, 0, 2);
    this.snowLevel = lv;
    this.snowMul = [0, 0.55, 1][lv];
    if (this.snowUniforms) {
      this.snowUniforms.forEach((u) => {
        u.uOpacity.value = (u.uBaseOpacity ? u.uBaseOpacity.value : 0.8) * this.snowMul;
      });
    }
    return lv;
  }

  // ---------- export a keepsake photo: live 3D frame + title ----------
  capturePhoto({ title = 'Anson的圣诞树', subtitle = '' } = {}) {
    if (this.post && this.post.enabled) this.post.render(this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    const W = 1080, H = Math.round(W * (src.height / src.width)) || 1350;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const sr = src.width / src.height, dr = W / H;
    let sw = src.width, sh = src.height, sx = 0, sy = 0;
    if (sr > dr) { sw = src.height * dr; sx = (src.width - sw) / 2; }
    else { sh = src.width / dr; sy = (src.height - sh) / 2; }
    g.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
    const dl = this._daylight || 0;
    const vg = g.createRadialGradient(W / 2, H * 0.45, H * 0.3, W / 2, H * 0.5, H * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(4,8,24,${(0.5 * (1 - dl * 0.64)).toFixed(3)})`);
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
    const bg = g.createLinearGradient(0, H * 0.82, 0, H);
    bg.addColorStop(0, 'rgba(6,10,28,0)');
    bg.addColorStop(1, `rgba(6,10,28,${(0.85 * (1 - dl * 0.34)).toFixed(3)})`);
    g.fillStyle = bg; g.fillRect(0, H * 0.8, W, H * 0.2);
    g.strokeStyle = dl > 0.5 ? 'rgba(255,250,235,0.68)' : 'rgba(243,212,139,0.55)'; g.lineWidth = 3;
    g.strokeRect(28, 28, W - 56, H - 56);
    g.textAlign = 'center';
    g.fillStyle = '#fdf6e7';
    g.shadowColor = 'rgba(0,0,0,0.65)'; g.shadowBlur = 12;
    g.font = '600 44px "Noto Serif SC", "Songti SC", serif';
    g.fillText(title, W / 2, 98);
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(243,212,139,0.95)';
    g.font = '400 28px "Cormorant Garamond", Georgia, serif';
    g.fillText('Merry Christmas', W / 2, H - 70);
    if (subtitle) {
      g.fillStyle = 'rgba(253,246,231,0.88)';
      g.font = '300 24px "Noto Serif SC", serif';
      g.fillText(subtitle, W / 2, H - 112);
    }
    return c.toDataURL('image/png');
  }
  // ---------- render loop ----------
  animate() {
    if (this.disposed) return;
    this._rafId = requestAnimationFrame(() => this.animate());
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;
    this._autoDegrade(rawDt);
    const t = this.elapsed;

    // theme cross-fade (2.4s, smoothstep) & day-night cross-fade (1.6s, smoothstep)
    const fadeDt = Math.min(rawDt, 0.25);
    let dirtyAtmo = false;
    if (this._themeT < 1 && this._themeTo) {
      this._themeT = Math.min(1, this._themeT + fadeDt / (this._themeDur || 2.4));
      const tk = this._themeT * this._themeT * (3 - 2 * this._themeT);
      const base = this._themeBase || (this._themeBase = this._themeSnapshot());
      for (const key in this._themeTo.c) {
        if (!base.c[key]) base.c[key] = this._themeTo.c[key].clone();
        base.c[key].copy(this._themeFrom.c[key]).lerp(this._themeTo.c[key], tk);
      }
      const l = (a, b) => a + (b - a) * tk;
      base.n.fogDensity = l(this._themeFrom.n.fogDensity, this._themeTo.n.fogDensity);
      base.n.auroraMul = l(this._themeFrom.n.auroraMul, this._themeTo.n.auroraMul);
      base.n.exposure = l(this._themeFrom.n.exposure, this._themeTo.n.exposure);
      base.n.post = l(this._themeFrom.n.post, this._themeTo.n.post);
      this._auroraMul = base.n.auroraMul;
      this._themeExposure = base.n.exposure;
      this._themePost = base.n.post;
      dirtyAtmo = true;
    }
    if (this._dayNightT < 1 && this._dayNightFrom && this._dayNightTo) {
      this._dayNightT = Math.min(1, this._dayNightT + fadeDt / (this._dayNightDur || 1.6));
      const dk = this._dayNightT * this._dayNightT * (3 - 2 * this._dayNightT);
      this._dayNightState = this._lerpDayNight(this._dayNightFrom, this._dayNightTo, dk);
      if (this._dayNightT >= 1) {
        this._dayNightState = this._dayNightTo;
        this._dayNightFrom = null;
        this._dayNightTo = null;
      }
      dirtyAtmo = true;
    }
    if (this._weatherT < 1 && this._weatherFrom && this._weatherTo) {
      this._weatherT = Math.min(1, this._weatherT + fadeDt / (this._weatherDur || 2.2));
      const wk = this._weatherT * this._weatherT * (3 - 2 * this._weatherT);
      this._weatherState = lerpWeatherParams(this._weatherFrom, this._weatherTo, wk);
      if (this._weatherT >= 1) {
        this._weatherState = { ...this._weatherTo };
        this._weatherFrom = null;
        this._weatherTo = null;
      }
      dirtyAtmo = true;
    }
    if (dirtyAtmo) {
      this._applyAtmosphere();
    }
    // entry screen: slow push-in + lights rising layer by layer + star ignition
    if (this.entryMode) {
      const age = t - this.entryT0;
      const e = THREE.MathUtils.clamp(age / 3.4, 0, 1);
      const es = e * e * (3 - 2 * e);
      this.entryProgress = es;
      if (this.treeLightUniforms) this.treeLightUniforms.uIgnite.value = es;
      this.entryStar = THREE.MathUtils.smoothstep(age, 2.75, 4.15);
      const u = (age % 16) / 16;
      const push = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      const d = 17.4 - 3.3 * push;
      this.orbit.tDist = d; this.orbit.dist = d;
      this.orbit.tAz += dt * 0.028;
    } else if (this._entryFinishing) {
      const step = dt / 0.45;
      this.entryProgress = Math.min(1, this.entryProgress + step);
      this.entryStar = Math.min(1, this.entryStar + step);
      if (this.treeLightUniforms) this.treeLightUniforms.uIgnite.value = this.entryProgress;
      if (this.entryProgress >= 1 && this.entryStar >= 1) this._entryFinishing = false;
    }

    // camera damping + auto rotate + spin inertia
    const motionMul = this._motionMul == null ? 1 : this._motionMul;

    // Unified shared winter wind field (consumed by snow, smoke, steam, ornaments, owl, reeds, future T7/T8)
    const ws = this._weatherState || getWeatherPreset('snow');
    const gustWave = Math.sin(t * 0.42) * 0.16 + Math.sin(t * 0.97 + 1.3) * 0.09;
    const effWindStrength = Math.max(0, ws.windStrength * (1 + gustWave) * motionMul);
    const effWindAngle = ws.windAngleRad + Math.sin(t * 0.28 + 0.6) * 0.07;
    this.wind.strength = effWindStrength;
    this.wind.gust = gustWave;
    this.wind.phase = t;
    this.wind.angle = effWindAngle;
    this.wind.x = Math.cos(effWindAngle) * effWindStrength;
    this.wind.z = Math.sin(effWindAngle) * effWindStrength;
    if (this.reedUniforms && this.reedUniforms.uWind) {
      this.reedUniforms.uWind.value.set(this.wind.x, this.wind.z);
    }

    if (this.autoRotate) this.orbit.tAz += dt * 0.07 * motionMul;
    if (Math.abs(this.spinVel) > 0.001) {
      this.orbit.tAz += this.spinVel * dt;
      this.spinVel *= Math.pow(0.12, dt);
    }
    if (Math.abs(this.polVel) > 0.001) {
      this.orbit.tPol = THREE.MathUtils.clamp(this.orbit.tPol + this.polVel * dt, 0.62, 1.52);
      this.polVel *= Math.pow(0.08, dt);
    }
    const k = 1 - Math.pow(0.0015, Math.min(rawDt, 0.25));
    this.orbit.azimuth += (this.orbit.tAz - this.orbit.azimuth) * k;
    this.orbit.polar += (this.orbit.tPol - this.orbit.polar) * k;
    this.orbit.dist += (this.orbit.tDist - this.orbit.dist) * k;
    this.viewTargetY += (this.tViewTargetY - this.viewTargetY) * k;
    if (Math.abs(this.camera.fov - this.tFov) > 0.01) {
      this.camera.fov += (this.tFov - this.camera.fov) * k;
      this.camera.updateProjectionMatrix();
    }
    const { azimuth, polar, dist } = this.orbit;
    this.camera.position.set(
      Math.sin(polar) * Math.sin(azimuth) * dist,
      Math.cos(polar) * dist + this.viewTargetY - 0.05,
      Math.sin(polar) * Math.cos(azimuth) * dist,
    );
    this.camera.lookAt(0, this.viewTargetY, 0);
    if (this.campfire) this.campfire.onRoastProgress = this.onRoastProgress;
    updateCampfire(this, t, dt, fadeDt);
    this.moonGroup.lookAt(this.camera.position);

    // point sprites are sized in world units: keep the scale in sync
    this.pxPerUnit = (window.innerHeight * this.renderer.getPixelRatio()) /
      (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));

    // mailbox flag
    if (this.mailboxFlag) {
      const excited = t < this.mailboxFlagUntil;
      this.mailboxFlag.rotation.x = -0.12 +
        Math.sin(t * (excited ? 11 : 1.6)) * (excited ? 0.38 : 0.045);
      if (this.mailboxGlow) {
        this.mailboxGlow.material.opacity = excited
          ? 0.5 + Math.sin(t * 9) * 0.18
          : 0.32 + Math.sin(t * 2.1) * 0.05;
      }
    }

    // sky
    if (this.auroraBoost > 0) this.auroraBoost = Math.max(0, this.auroraBoost - dt * 0.34);
    if (this.auroraUniforms) {
      this.auroraUniforms.forEach((u) => {
        u.uTime.value = t;
        if (u.uBase) u.uStrength.value = u.uBase.value * (1 + this.auroraBoost);
      });
    }
    if (this.skyUniforms && this.skyUniforms.uTime) this.skyUniforms.uTime.value = t;
    if (this.starUniforms) this.starUniforms.uTime.value = t;
    if (this.moonHalo) {
      const hb = this.moonHaloBase == null ? 0.12 : this.moonHaloBase;
      this.moonHalo.material.opacity = (hb + Math.sin(t * 0.55) * (hb * 0.14)) * this._moonHaloMul;
    }
    if (this.moonHaloOuter) {
      const hob = this.moonHaloOuterBase == null ? 0.035 : this.moonHaloOuterBase;
      this.moonHaloOuter.material.opacity = (hob + Math.sin(t * 0.4 + 1.2) * (hob * 0.18)) * this._moonHaloMul;
    }
    G.uTime.value = t;
    if (this.sparkleUniforms) {
      this.sparkleUniforms.uTime.value = t;
      this.sparkleUniforms.uPxPerUnit.value = this.pxPerUnit;
    }

    // cabin + path lanterns + distant village glow (scaled cleanly by time-of-day & weather)
    const lampMul = this._lampGlowMul == null ? 1 : this._lampGlowMul;
    const cabinWeatherMul = this._weatherCabinGlowMul == null ? 1 : this._weatherCabinGlowMul;
    const cabinWinWeatherMul = 1 + (cabinWeatherMul - 1) * 0.65;
    const doorRem = (this.cabinDoorFlashUntil || 0) - t;
    const doorBoost = doorRem > 0 ? Math.sin((doorRem / 0.78) * Math.PI) : 0;
    const winRem = (this.cabinWindowFlashUntil || 0) - t;
    const winBoost = winRem > 0 ? Math.sin((winRem / 0.85) * Math.PI) : 0;
    if (this.cabinWindowMats) {
      this.cabinWindowMats.forEach((m, i) => {
        const isLamp = m === this.porchLampCoreMat;
        const boost = isLamp ? doorBoost * 0.65 : winBoost * 0.42;
        const dayDim = lampMul + (1 - lampMul) * (isLamp ? 0.25 : 0.36);
        const f = ((0.95 + Math.sin(t * 5.3 + i * 2.1) * 0.03 + Math.sin(t * 11.7 + i) * 0.018) * dayDim + boost) * cabinWinWeatherMul;
        if (m.userData && m.userData.flicker) {
          m.emissiveIntensity = m.userData.baseEmissive * f;
        } else if (m.userData && m.userData.baseColor) {
          const b = m.userData.baseColor;
          m.color.setRGB(b[0] * f, b[1] * f, b[2] * f);
        } else m.color.setRGB(0.86 * f, 0.8 * f, 0.72 * f);
      });
    }
    if (this.cabinGlows) {
      this.cabinGlows.forEach((sp) => {
        const baseOp = sp.userData.baseOpacity == null ? 0.13 : sp.userData.baseOpacity;
        sp.material.opacity = baseOp * (lampMul + winBoost * 0.5) * cabinWeatherMul;
      });
    }
    if (this.porchLampGlow) {
      this.porchLampGlow.material.opacity = (0.3 + doorBoost * 0.32) * (lampMul + doorBoost * 0.6) * cabinWeatherMul;
      this.porchLampGlow.scale.setScalar(1.15 + doorBoost * 0.45);
    }
    if (this.pathLanternMats) {
      this.pathLanternMats.forEach((m, i) => {
        const f = (0.92 + Math.sin(t * 5.1 + i * 1.7) * 0.07) * (0.28 + 0.72 * lampMul);
        const b = (m.userData && m.userData.baseColor) || [0.98, 0.62, 0.30];
        m.color.setRGB(b[0] * f, b[1] * f, b[2] * f);
      });
    }
    if (this.pathLanternGlows) {
      this.pathLanternGlows.forEach((sp) => {
        const baseOp = sp.userData.baseOpacity == null ? 0.22 : sp.userData.baseOpacity;
        sp.material.opacity = baseOp * lampMul;
      });
    }
    if (this.villageWindowMats) {
      this.villageWindowMats.forEach((m) => {
        const b = m.userData.baseColor || [0.92, 0.56, 0.25];
        const f = 0.26 + 0.74 * lampMul;
        m.color.setRGB(b[0] * f, b[1] * f, b[2] * f);
      });
    }
    if (this.villageGlows) {
      this.villageGlows.forEach((sp) => {
        const baseOp = sp.userData.baseOpacity == null ? 0.07 : sp.userData.baseOpacity;
        sp.material.opacity = baseOp * lampMul;
      });
    }
    if (this.porchLantern) {
      const windSway = this.wind.strength * 0.065;
      this.porchLantern.rotation.z =
        windSway + Math.sin(t * (1.3 + this.wind.strength * 0.7)) * (0.065 + windSway * 0.6) +
        (doorBoost > 0 ? Math.sin(t * 18) * 0.14 * doorBoost : 0);
    }
    if (this.signpost) {
      if (this.signSwing > 0) {
        this.signSwing = Math.max(0, this.signSwing - dt);
        const k = this.signSwing / 1.4;
        this.signpost.rotation.z = Math.sin(t * 13) * 0.085 * k * k;
      } else if (this.signpost.rotation.z !== 0) {
        this.signpost.rotation.z = 0;
      }
    }
    updateOwl(this, t, dt);
    updateIcicleDrips(this, dt, ws.icicleDripRate);

    if (this.smoke && this.cabin) {
      this._smokeOrigin.copy(this.chimneyLocal);
      this.cabin.localToWorld(this._smokeOrigin);
      const origin = this._smokeOrigin;
      const stoked = t < (this.chimneyEmberUntil || 0);
      const wx = this.wind.x;
      const wz = this.wind.z;
      const dirX = Math.cos(this.wind.angle);
      const dirZ = Math.sin(this.wind.angle);
      const liftMul = 1 - Math.min(0.24, this.wind.strength * 0.22);
      this.smoke.forEach(({ sprite, phase }) => {
        const life = (t * (stoked ? 0.14 : 0.09) * motionMul + phase) % 1;
        const windPush = life * life * (stoked ? 4.8 : 4.2);
        const gentleBase = life * life * 0.65;
        sprite.position.set(
          origin.x + Math.sin(life * 5.2 + phase * 9) * 0.20 * life + wx * windPush + dirX * gentleBase,
          origin.y + life * (stoked ? 3.85 : 3.4) * liftMul,
          origin.z + Math.cos(life * 4.1 + phase * 7) * 0.16 * life + wz * windPush + dirZ * gentleBase,
        );
        const s = (stoked ? 0.54 : 0.42) + life * (stoked ? 2.05 : 1.65);
        sprite.scale.set(s, s * 0.82, 1);
        sprite.material.opacity = Math.sin(Math.min(1, life * 1.15) * Math.PI) * (stoked ? 0.21 : 0.12);
        sprite.material.color.setHex(stoked && life < 0.28 ? 0xdca984 : 0x8fa0bc);
      });
    }

    // T11: Victorian streetlamp pulse, steaming cocoa mug, perched robin & ice pond shimmer
    if (this.pondUniforms && this.pondUniforms.uTime) this.pondUniforms.uTime.value = t;
    if (this.streetlampCoreMat) {
      const age = t - (this.streetlampPulseT == null ? -10 : this.streetlampPulseT);
      const pulse = age >= 0 && age < 0.9 ? Math.sin((age / 0.9) * Math.PI) : 0;
      const lampDim = 0.25 + 0.75 * lampMul;
      const f = (0.95 + Math.sin(t * 3.8) * 0.045 + Math.sin(t * 9.1) * 0.02) * lampDim + pulse * 0.85;
      const b = this.streetlampCoreMat.userData.baseColor || [1.22, 0.84, 0.44];
      this.streetlampCoreMat.color.setRGB(b[0] * f, b[1] * f, b[2] * f);
      if (this.streetlampGlassMat) this.streetlampGlassMat.emissiveIntensity = 1.45 * f;
      if (this.streetlampHaloInner) {
        this.streetlampHaloInner.material.opacity = (0.36 + Math.sin(t * 3.2) * 0.04) * lampMul + pulse * 0.34;
        this.streetlampHaloInner.scale.setScalar(1.45 + pulse * 0.65);
      }
      if (this.streetlampHaloOuter) {
        this.streetlampHaloOuter.material.opacity = (0.16 + Math.sin(t * 2.4) * 0.02) * lampMul + pulse * 0.18;
        this.streetlampHaloOuter.scale.setScalar(3.0 + pulse * 0.95);
      }
    }
    if (this.cocoaGroup) {
      const cage = t - (this.cocoaHopT == null ? -10 : this.cocoaHopT);
      if (cage >= 0 && cage < 0.58) {
        const u = cage / 0.58;
        this.cocoaGroup.position.y = this.cocoaBaseY + Math.sin(u * Math.PI) * 0.085;
        this.cocoaGroup.rotation.z = Math.sin(u * Math.PI * 3) * 0.11 * (1 - u);
      } else {
        this.cocoaGroup.position.y = this.cocoaBaseY;
        this.cocoaGroup.rotation.z = 0;
      }
    }
    if (this.cocoaSteam && this.cocoaGroup) {
      this.cocoaGroup.getWorldPosition(this._steamOrigin);
      const steamOrigin = this._steamOrigin;
      const boostOn = t < (this.cocoaSteamBoostUntil || 0);
      const wx = this.wind.x;
      const wz = this.wind.z;
      this.cocoaSteam.forEach(({ sprite, phase }) => {
        const speed = boostOn ? 0.42 : 0.24;
        const life = (t * speed + phase) % 1;
        const windDrift = life * life * (boostOn ? 0.65 : 0.52);
        sprite.position.set(
          steamOrigin.x + Math.sin(life * 6.5 + phase * 8.0) * (boostOn ? 0.09 : 0.055) + wx * windDrift,
          steamOrigin.y + 0.19 + life * (boostOn ? 0.78 : 0.50),
          steamOrigin.z + Math.cos(life * 5.2 + phase * 6.0) * 0.04 + wz * windDrift,
        );
        const s = (boostOn ? 0.18 : 0.12) + life * (boostOn ? 0.34 : 0.22);
        sprite.scale.set(s, s * 1.15, 1);
        sprite.material.opacity = Math.sin(Math.min(1, life * 1.1) * Math.PI) * (boostOn ? 0.42 : 0.22);
      });
    }
    animateRobin(this, t);

    // character: slow weight shift, breathing, blinking, cold breath puffs
    if (this.charInner) {
      const bob = Math.abs(Math.sin(t * 1.9));
      const shift = Math.sin(t * 0.62);
      this.charInner.position.y = bob * 0.035 + Math.sin(t * 0.9) * 0.012;
      this.charInner.position.x = shift * 0.035;                 // weight rocks side to side
      this.charInner.rotation.z = shift * 0.04 + Math.sin(t * 0.45) * 0.008;
      if (this.charHead) this.charHead.rotation.z = -shift * 0.05 + Math.sin(t * 0.8 + 0.4) * 0.03;
      if (this.charHat) this.charHat.rotation.z = 0.08 + Math.sin(t * 1.9 - 0.5) * 0.045;
      const blink = (t % 4.3) > 4.14;
      const open = this.charEyeOpenScale == null ? 0.72 : this.charEyeOpenScale;
      this.charEyes.forEach((e) => { e.scale.y = blink ? 0.12 * open : open; });
      const waving = (t % 8) < 1.8 || t < this.charWaveUntil;
      const cw = this.charWave || { rest: 0.42, up: 2.4 };
      const target = waving ? cw.up + Math.sin(t * 10.5) * 0.36 : cw.rest + Math.sin(t * 1.7) * 0.07;
      this.charArmL.rotation.z += (target - this.charArmL.rotation.z) * Math.min(1, dt * (waving ? 13 : 5));
      const cr = this.charRestArm || { angle: -0.92, sway: 0.05 };
      this.charArmR.rotation.z = cr.angle + Math.sin(t * 2.6) * cr.sway;
      if (this.gingerbread) {
        const gb = this.gingerbreadBase || { y: 0, rz: 0 };
        this.gingerbread.position.y = gb.y + Math.abs(Math.sin(t * 2.6 + 0.6)) * 0.06;
        this.gingerbread.rotation.z = gb.rz + Math.sin(t * 2.6) * 0.05;
      }
      if (this.gbArmR) this.gbArmR.rotation.z = -0.95 + Math.sin(t * 5.2) * 0.18;
      if (this.charMist) {
        const cycle = (t * 0.32) % 1;
        const my = this.charMistY, mz = this.charMistZ;
        this.charMist.forEach(({ sprite, phase }) => {
          const life = (cycle + phase) % 1;
          sprite.position.set(0.02 * Math.sin(life * 7 + phase * 9), my + life * 0.30, mz + life * 0.62);
          const s = 0.14 + life * 0.42;
          sprite.scale.set(s, s * 0.85, 1);
          sprite.material.opacity = Math.sin(Math.min(1, life * 1.1) * Math.PI) * 0.22;
        });
      }
    }

    // snowman: blinks, and pirouettes when tapped
    if (this.snowman) {
      const sBlink = (t % 4.9 + 1.1) % 4.9 > 4.76;
      if (this.snowmanEyes) this.snowmanEyes.forEach((e) => { e.scale.y = sBlink ? 0.14 : 1; });
      const sp = t - this.snowmanSpinT;
      if (sp >= 0 && sp < 1.15) {
        const u = sp / 1.15;
        const e = 1 - Math.pow(1 - u, 3);
        this.snowman.rotation.y = this.snowmanBaseRot + e * Math.PI * 2;
        this.snowman.position.y = Math.sin(u * Math.PI) * 0.22;
        this.snowman.rotation.z = Math.sin(u * Math.PI * 2) * 0.06 * (1 - u);
      } else if (this.snowmanSpinT > 0) {
        this.snowman.rotation.y = this.snowmanBaseRot;
        this.snowman.position.y = 0;
        this.snowman.rotation.z = 0;
        this.snowmanSpinT = -10;
      }
    }

    // occasional shooting star (never more than one at a time; paused in bright daylight)
    if (t > this.nextShootAt && !this.shooting && (this._daylight || 0) <= 0.65) {
      this.shootingStar();
      this.nextShootAt = t + 10 + Math.random() * 9;
    }

    // tree: topper breathing + rays, gift pop-in / hop / twirl, circling steam train
    animateTree(this, t, dt);
    animateAnnualGift(this, t);
    updateTrain(this, t, dt);
    updateGingerbread(this, t, dt, fadeDt);
    updateVoiceCapsule(this, t, dt);
    if (this.treeGlow) {
      const targetTree = this._targetTreeGlowIntensity == null
        ? (this._baseLight ? this._baseLight.tree : 36) * (this.candleMode ? 1.45 : 0.96)
        : this._targetTreeGlowIntensity;
      this.treeGlow.intensity = targetTree + Math.sin(t * 3.1) * (1.0 * lampMul);
    }

    // tree lights: per-point twinkle + mode, pulse starburst and ignition
    const lu = this.treeLightUniforms;
    if (lu) {
      lu.uTime.value = t;
      lu.uScreenHeight.value = window.innerHeight * this.renderer.getPixelRatio();
      lu.uMode.value = t < this.rainbowUntil ? 2 : (this.treeLightMode || 0);
      this._lightPulse = Math.max(0, (this._lightPulse || 0) - dt * 1.25);
      lu.uStarburst.value = this._lightPulse;
      const targetBoost = (this.candleMode ? 1.28 : 1) * (this._treeLightBoost == null ? 1 : this._treeLightBoost);
      const gb = this._glowBoost || 1;
      this._glowBoost = gb + (1 - gb) * Math.min(1, dt * 3.2);
      lu.uBoost.value = targetBoost * this._glowBoost;
    }

    // ornaments sway + unified wind bias + pop-in
    const windAmp = this.wind.strength * 0.06;
    const swayAmp = (0.055 + windAmp + Math.min(0.16, Math.abs(this.spinVel) * 0.05)) * (0.72 + 0.28 * motionMul);
    const swayFreq = 1.35 + this.wind.strength * 0.65;
    this.ornaments.forEach((g) => {
      const ph = g.userData.swayPhase;
      const isPhoto = g.userData.type === 'photo';
      const amp = isPhoto ? swayAmp * 0.65 : swayAmp;
      // Project unified wind onto ornament's local radial/tangential frame
      const ry = g.rotation.y;
      const radialW = this.wind.x * Math.sin(ry) + this.wind.z * Math.cos(ry);
      const tangW = this.wind.x * Math.cos(ry) - this.wind.z * Math.sin(ry);
      const biasScale = isPhoto ? 0.045 : 0.075;
      const trainBreeze = g.userData.trainSway || 0;
      g.rotation.x = g.userData.baseRotX + radialW * biasScale + Math.sin(t * swayFreq + ph) * amp;
      g.rotation.z = -tangW * biasScale + Math.cos(t * (swayFreq * 0.83) + ph) * amp * 0.8 + Math.sin(t * 5.2 + ph) * trainBreeze;
      const age = t - g.userData.born;
      const base = g.userData.baseScale || 1;
      if (age < 0.55) {
        const s = 1 + Math.sin((age / 0.55) * Math.PI) * 0.35;
        g.scale.setScalar(Math.max(0.01, (age / 0.55)) * s * base);
      } else if (g.scale.x !== base) g.scale.setScalar(base);
    });
    if (this.preview) {
      const isPhoto = this.preview.userData && this.preview.userData.type === 'photo';
      const pBase = isPhoto ? 1.32 : 1.45;
      this.preview.rotation.z = Math.sin(t * 2.2) * (isPhoto ? 0.05 : 0.09);
      this.preview.scale.setScalar(pBase + Math.sin(t * 3) * 0.05);
    }

    // snowfall (shader driven; advance fall & unified wind advection)
    const boost = (t < this.snowBoostUntil ? 3.4 : 1) * (this.snowMul == null ? 1 : this.snowMul) * ws.snowSpeedMul * motionMul;
    this.snowFall += dt * boost;
    this.snowWindOffset.x += dt * this.wind.x * 2.65;
    this.snowWindOffset.z += dt * this.wind.z * 2.65;
    this.snowUniforms.forEach((u) => {
      u.uTime.value = t;
      u.uFall.value = this.snowFall;
      u.uPxPerUnit.value = this.pxPerUnit;
      if (u.uWind) u.uWind.value.set(this.wind.x, this.wind.z);
      if (u.uWindOffset) u.uWindOffset.value.set(this.snowWindOffset.x, this.snowWindOffset.z);
      if (u.uWeatherOpacity) u.uWeatherOpacity.value = ws.snowOpacityMul;
    });

    // one-shot effects
    this.effects = this.effects.filter((fx) => {
      const age = t - fx.born;
      if (age > fx.life) {
        if (fx.pooled) {
          fx.points.visible = false; // pooled sparkle: keep geometry, just park it
        } else {
          this.scene.remove(fx.points);
          fx.points.geometry.dispose(); fx.points.material.dispose();
        }
        return false;
      }
      const p = fx.points.geometry.getAttribute('position');
      const a = p.array;
      for (let i = 0; i < a.length / 3; i++) {
        fx.vel[i * 3 + 1] += fx.gravity * dt;
        fx.vel[i * 3] *= (1 - 0.55 * dt);
        fx.vel[i * 3 + 2] *= (1 - 0.55 * dt);
        a[i * 3] += fx.vel[i * 3] * dt;
        a[i * 3 + 1] += fx.vel[i * 3 + 1] * dt;
        a[i * 3 + 2] += fx.vel[i * 3 + 2] * dt;
      }
      p.needsUpdate = true;
      fx.points.material.opacity = 1 - Math.pow(age / fx.life, 2.2);
      return true;
    });

    updateShootingStar(this, t);
    updateSantaRig(this, t, dt, fadeDt);

    this.post.render(this.scene, this.camera);
    if (!this.ready && this.assetsReady && this.starReady) this.ready = true;
  }

  // Step down cost when the device cannot hold ~30fps (low-end phones / WeChat):
  // 1) drop bloom, 2) lower the pixel ratio, 3) ask the app for a lower quality tier.
  _autoDegrade(rawDt) {
    if (this.entryMode) return; // the entry ambience may run slowly on a cold GPU; judge the game loop only
    this._frameAcc = (this._frameAcc || 0) + rawDt;
    this._frameN = (this._frameN || 0) + 1;
    if (this._frameN < 110) return;
    const avg = this._frameAcc / this._frameN;
    this._frameAcc = 0; this._frameN = 0;
    if (avg <= 0.034) return;
    if (this.post && this.post.enabled && !this._bloomDropped) {
      this._bloomDropped = true;
      this.post.enabled = false;
      this.post.setSize(window.innerWidth, window.innerHeight);
      return;
    }
    const dpr = this.renderer.getPixelRatio();
    if (avg > 0.036 && dpr > 1.05 && (this._degrades || 0) < 4) {
      this._degrades = (this._degrades || 0) + 1;
      this.renderer.setPixelRatio(Math.max(1, dpr - 0.35));
      this.resize();
      return;
    }
    if (avg > 0.044 && this.q.name !== 'saver' && !this._tierDropped && typeof this.onLowFps === 'function') {
      this._tierDropped = true;
      this.onLowFps(this.q.name);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this._abort) {
      this._abort.abort();
      this._abort = null;
    }
    const disposedTextures = new Set();
    this.clearPreview();
    for (const group of this.ornaments.values()) {
      if (this.treeGroup) this.treeGroup.remove(group);
      disposeOrnament(group);
    }
    this.ornaments.clear();
    if (this.effects) {
      for (const fx of this.effects) {
        if (fx.points) {
          this.scene.remove(fx.points);
          if (fx.points.geometry) fx.points.geometry.dispose();
          if (fx.points.material) {
            disposeMaterialTextures(fx.points.material, disposedTextures);
            fx.points.material.dispose();
          }
        }
      }
      this.effects = [];
    }
    this._sparklePool = null;
    if (this.shooting) {
      const sh = this.shooting;
      if (sh.group && this.scene) this.scene.remove(sh.group);
      if (sh.tailGeo) sh.tailGeo.dispose();
      if (sh.tailMat) {
        disposeMaterialTextures(sh.tailMat, disposedTextures);
        sh.tailMat.dispose();
      }
      if (Array.isArray(sh.sprites)) {
        for (const sp of sh.sprites) {
          if (sp && sp.material) {
            disposeMaterialTextures(sp.material, disposedTextures);
            sp.material.dispose();
          }
        }
      }
      this.shooting = null;
    }
    if (this.santaRig) {
      if (this.santaRig.loadedRig && Array.isArray(this.santaRig.loadedRig.mixers)) {
        for (const mixer of this.santaRig.loadedRig.mixers) {
          if (mixer && typeof mixer.stopAllAction === 'function') mixer.stopAllAction();
        }
      }
      if (this.santaRig.herald) {
        const h = this.santaRig.herald;
        if (h.group && this.scene) this.scene.remove(h.group);
        if (Array.isArray(h.sprites)) {
          for (const sp of h.sprites) {
            if (sp && sp.material) {
              disposeMaterialTextures(sp.material, disposedTextures);
              sp.material.dispose();
            }
          }
        }
        this.santaRig.herald = null;
      }
      if (this.santaRig.trail) {
        const tr = this.santaRig.trail;
        if (tr.points && this.scene) this.scene.remove(tr.points);
        if (tr.geo) tr.geo.dispose();
        if (tr.mat) {
          disposeMaterialTextures(tr.mat, disposedTextures);
          tr.mat.dispose();
        }
        this.santaRig.trail = null;
      }
      this.santaRig = null;
      this.santaMachine = null;
      this.onSantaEvent = null;
    }
    if (this.scene) {
      this.scene.traverse((obj) => {
        if (obj.geometry && typeof obj.geometry.dispose === 'function') {
          obj.geometry.dispose();
        }
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            disposeMaterialTextures(mat, disposedTextures);
            if (typeof mat.dispose === 'function') mat.dispose();
          }
        }
        if (obj.customDepthMaterial && typeof obj.customDepthMaterial.dispose === 'function') {
          disposeMaterialTextures(obj.customDepthMaterial, disposedTextures);
          obj.customDepthMaterial.dispose();
        }
      });
    }
    this.train = null;
    this.trainCabooseAnchor = null;
    this.trainLocoHit = null;
    this.trainCarHits = null;
    this.campfire = null;
    this.marshmallowHit = null;
    this.onRoastProgress = null;
    this.voiceCapsuleGroup = null;
    this.voiceCapsuleHit = null;
    this.voiceCapsuleRig = null;
    this.voiceCapsuleState = { visible: false, unlocked: false, playing: false };
    this.gingerbreadSystem = null;
    this.gingerbreadBakeryHit = null;
    this.gingerbreadResidentHits = null;
    this.gingerbreadAnnualHit = null;
    this.gingerbreadBuilt = false;
    this.gingerbreadAssetLoaded = false;
    this.gingerbreadResidentCount = 0;
    this.gingerbreadRidingTrain = false;
    this.gingerbreadAnnualState = 'hidden';
    this.gingerbreadAnnualYear = null;
    clearEnvMaterials();
    clearOrnamentCache();
    clearSharedTextures();
    clearFirTexture();
    clearStarTexture();
    clearCabinTextures();
    clearAssetCaches(disposedTextures);
    if (this.env && typeof this.env.dispose === 'function') this.env.dispose();
    if (this.post && typeof this.post.dispose === 'function') this.post.dispose();
    if (this.renderer && typeof this.renderer.dispose === 'function') this.renderer.dispose();
  }
}











