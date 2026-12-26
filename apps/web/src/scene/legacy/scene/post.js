// Restrained bloom for the `high` tier, written against three's own tone
// mapping so the colour pipeline matches the non-post path exactly.
//
//   scene -> HalfFloat MSAA target -> bright pass -> 3 blurred mips
//         -> composite (scene + bloom) -> ACES + sRGB via three's chunks
//
// If float render targets are unavailable we silently fall back to a plain
// render, so this module can never break the scene.
import * as THREE from 'three';

const FS_VERT = `
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

function quadMaterial(fragmentShader, uniforms) {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: FS_VERT, fragmentShader,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
}

export class BloomPipeline {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = false;
    this.strength = 0.24;
    this.threshold = 2.40;
    this.vignette = 0.30;
    this.grain = 0.03;
    try {
      const gl = renderer.getContext();
      const ok = renderer.capabilities.isWebGL2 &&
        !!gl.getExtension('EXT_color_buffer_float');
      this.enabled = ok;
    } catch { this.enabled = false; }
    if (!this.enabled) return;

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.sceneQuad = new THREE.Scene();
    this.sceneQuad.add(this.quad);

    this.bright = quadMaterial(`
      uniform sampler2D tMap; uniform float uThreshold; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tMap, vUv).rgb;
        float l = max(c.r, max(c.g, c.b));
        // soft knee so bright snow/glass rolls into bloom instead of clipping
        float k = smoothstep(uThreshold, uThreshold * 1.45, l) * max(0.0, l - uThreshold * 0.55) / max(l, 1e-4);
        gl_FragColor = vec4(c * k, 1.0);
      }`, { tMap: { value: null }, uThreshold: { value: this.threshold } });

    this.blur = quadMaterial(`
      uniform sampler2D tMap; uniform vec2 uDir; varying vec2 vUv;
      void main(){
        vec3 s = texture2D(tMap, vUv).rgb * 0.227027;
        s += texture2D(tMap, vUv + uDir * 1.3846).rgb * 0.316216;
        s += texture2D(tMap, vUv - uDir * 1.3846).rgb * 0.316216;
        s += texture2D(tMap, vUv + uDir * 3.2308).rgb * 0.070270;
        s += texture2D(tMap, vUv - uDir * 3.2308).rgb * 0.070270;
        gl_FragColor = vec4(s, 1.0);
      }`, { tMap: { value: null }, uDir: { value: new THREE.Vector2() } });

    this.copy = quadMaterial(`
      uniform sampler2D tMap; varying vec2 vUv;
      void main(){ gl_FragColor = vec4(texture2D(tMap, vUv).rgb, 1.0); }`,
    { tMap: { value: null } });

    // tone mapping + output colour space come from three's own chunks, so the
    // composite matches a direct render pixel for pixel.
    this.composite = quadMaterial(`
      uniform sampler2D tScene; uniform sampler2D tA; uniform sampler2D tB; uniform sampler2D tC;
      uniform float uStrength; uniform float uTime; uniform float uVignette; uniform float uGrain;
      uniform vec2 uTexel;
      varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
      void main(){
        // compact FXAA (the post target is single-sampled; antialias in the composite)
        vec3 rgbM = texture2D(tScene, vUv).rgb;
        vec3 rgbNW = texture2D(tScene, vUv + vec2(-1.0, -1.0) * uTexel).rgb;
        vec3 rgbNE = texture2D(tScene, vUv + vec2(1.0, -1.0) * uTexel).rgb;
        vec3 rgbSW = texture2D(tScene, vUv + vec2(-1.0, 1.0) * uTexel).rgb;
        vec3 rgbSE = texture2D(tScene, vUv + vec2(1.0, 1.0) * uTexel).rgb;
        float lM = luma(rgbM), lNW = luma(rgbNW), lNE = luma(rgbNE), lSW = luma(rgbSW), lSE = luma(rgbSE);
        float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
        float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
        vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
        float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
        float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
        dir = clamp(dir * rcp, vec2(-8.0), vec2(8.0)) * uTexel;
        vec3 rgbA = 0.5 * (texture2D(tScene, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
                           texture2D(tScene, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
        vec3 rgbB = rgbA * 0.5 + 0.25 * (texture2D(tScene, vUv + dir * -0.5).rgb +
                                         texture2D(tScene, vUv + dir * 0.5).rgb);
        float lB = luma(rgbB);
        vec3 c = (lB < lMin || lB > lMax) ? rgbA : rgbB;
        vec3 bloom = texture2D(tA, vUv).rgb * 0.48
                   + texture2D(tB, vUv).rgb * 0.32
                   + texture2D(tC, vUv).rgb * 0.14;
        c += bloom * uStrength;
        // gentle saturation lift + warm highlights / cool shadows grade
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(lum), c, 1.08);
        c *= mix(vec3(0.97, 0.99, 1.05), vec3(1.04, 1.01, 0.95), smoothstep(0.15, 0.85, lum));
        // cinematic vignette keeps the eye on the tree
        vec2 q = (vUv - 0.5) * vec2(1.06, 1.0);
        float vig = smoothstep(0.86, 0.28, length(q));
        c *= mix(1.0 - uVignette, 1.0, vig);
        // very fine animated grain (also breaks up dark-sky banding)
        float g = hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5;
        c += g * uGrain * (0.35 + 0.65 * (1.0 - lum));
        gl_FragColor = vec4(max(c, 0.0), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`, {
      tScene: { value: null }, tA: { value: null }, tB: { value: null }, tC: { value: null },
      uStrength: { value: this.strength }, uTime: { value: 0 }, uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
      uVignette: { value: 0.30 }, uGrain: { value: 0.03 },
    });
    // the composite must go through the renderer's tone mapping
    this.composite.toneMapped = true;
    this.targets = null;
  }

  setSize(w, h) {
    if (!this.enabled) return;
    const pr = this.renderer.getPixelRatio();
    const W = Math.max(2, Math.floor(w * pr)), H = Math.max(2, Math.floor(h * pr));
    if (this.targets) {
      for (const t of Object.values(this.targets)) t.dispose();
    }
    const mk = (tw, th, opts = {}) => new THREE.WebGLRenderTarget(
      Math.max(2, Math.floor(tw)), Math.max(2, Math.floor(th)),
      Object.assign({
        type: THREE.HalfFloatType, depthBuffer: false,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      }, opts));
    this.targets = {
      scene: mk(W, H, { depthBuffer: true, samples: 0 }),
      a1: mk(W / 2, H / 2), a2: mk(W / 2, H / 2),
      b1: mk(W / 4, H / 4), b2: mk(W / 4, H / 4),
      c1: mk(W / 8, H / 8), c2: mk(W / 8, H / 8),
    };
  }

  _pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.sceneQuad, this.cam);
  }

  _blur(src, tmp, dst) {
    this.blur.uniforms.tMap.value = src.texture;
    this.blur.uniforms.uDir.value.set(1 / src.width, 0);
    this._pass(this.blur, tmp);
    this.blur.uniforms.tMap.value = tmp.texture;
    this.blur.uniforms.uDir.value.set(0, 1 / src.height);
    this._pass(this.blur, dst);
  }

  render(scene, camera) {
    if (!this.enabled || !this.targets) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(scene, camera);
      return;
    }
    const t = this.targets;
    const r = this.renderer;
    r.setRenderTarget(t.scene);
    r.render(scene, camera);

    this.bright.uniforms.tMap.value = t.scene.texture;
    this.bright.uniforms.uThreshold.value = this.threshold;
    this._pass(this.bright, t.a1);
    this._blur(t.a1, t.a2, t.a1);

    this.copy.uniforms.tMap.value = t.a1.texture;
    this._pass(this.copy, t.b1);
    this._blur(t.b1, t.b2, t.b1);

    this.copy.uniforms.tMap.value = t.b1.texture;
    this._pass(this.copy, t.c1);
    this._blur(t.c1, t.c2, t.c1);

    const u = this.composite.uniforms;
    u.tScene.value = t.scene.texture;
    u.tA.value = t.a1.texture;
    u.tB.value = t.b1.texture;
    u.tC.value = t.c1.texture;
    u.uStrength.value = this.strength;
    u.uVignette.value = this.vignette;
    u.uGrain.value = this.grain;
    u.uTime.value = performance.now() * 0.001;
    u.uTexel.value.set(1 / t.scene.width, 1 / t.scene.height);
    this._pass(this.composite, null);
  }

  dispose() {
    if (this.targets) {
      for (const rt of Object.values(this.targets)) {
        if (rt && typeof rt.dispose === 'function') rt.dispose();
      }
      this.targets = null;
    }
    if (this.quad && this.quad.geometry) {
      this.quad.geometry.dispose();
      this.quad = null;
    }
    for (const mat of [this.bright, this.blur, this.copy, this.composite]) {
      if (mat && typeof mat.dispose === 'function') mat.dispose();
    }
    this.bright = null;
    this.blur = null;
    this.copy = null;
    this.composite = null;
    this.enabled = false;
  }
}

