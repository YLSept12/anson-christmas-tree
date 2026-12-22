// Shared light/theme colour state read by the scene's theme mixer. The
// original storybook shaders were retired with T5's full PBR pass; these
// uniforms remain the single in-place store for live theme colours, candle
// mode offsets and fog density so theme cross-fades stay zero-allocation.
import * as THREE from '/vendor/three.module.min.js';

export const G = {
  uTime: { value: 0 },
  uKeyDir: { value: new THREE.Vector3(0.42, 0.68, 0.60).normalize() },
  uKeyColor: { value: new THREE.Color(0xffe4c4) },
  uSkyColor: { value: new THREE.Color(0x5f86dc) },
  uGroundColor: { value: new THREE.Color(0x101a31) },
  uRimDir: { value: new THREE.Vector3(-0.52, 0.40, -0.75).normalize() },
  uRimColor: { value: new THREE.Color(0xa9c8ff) },
  uGlowColor: { value: new THREE.Color(0xffb45e) },
  uGlowPos: { value: new THREE.Vector3(0, 2.3, 0) },
  uGlowStrength: { value: 0.95 },
  uFogColor: { value: new THREE.Color(0x0b1838) },
  uFogDensity: { value: 0.0135 },
  uSnowTop: { value: new THREE.Color(0xf2f7ff) },
  uSnowShade: { value: new THREE.Color(0x8fa6d6) },
  uFoliageTint: { value: new THREE.Color(1, 1, 1) },
};
