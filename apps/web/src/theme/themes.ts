import type { ThemeId } from '../scene/types.js';

export interface ThemeScenePalette {
  readonly skyTop: number;
  readonly skyMid: number;
  readonly skyLow: number;
  readonly warm: number;
  readonly cool: number;
  readonly fog: number;
  readonly fogDensity: number;
  readonly key: number;
  readonly sky: number;
  readonly ground: number;
  readonly rim: number;
  readonly glow: number;
  readonly snowTop: number;
  readonly snowShade: number;
  readonly foliage: number;
  readonly groundTint: number;
  readonly auroraA: number;
  readonly auroraB: number;
  readonly auroraC: number;
  readonly auroraMul: number;
  readonly exposure: number;
  readonly post: number;
}

export interface ThemeDefinition {
  readonly id: ThemeId;
  readonly name: string;
  readonly sub: string;
  readonly thumb: string;
  readonly ui: Readonly<Record<string, string>>;
  readonly scene: ThemeScenePalette;
}

// Four scene themes aligned 1:1 with v1 public/js/themes.js.
// Purely presentational: colours are lerped on shared shader uniforms and CSS variables.
export const THEMES: readonly ThemeDefinition[] = [
  {
    id: 'emerald',
    name: '雪夜翡翠',
    sub: '墨绿冷杉 · 暖金灯光',
    thumb: 'linear-gradient(150deg,#080e24 0%,#112a38 46%,#1d4a3f 78%,#f3d48b 100%)',
    ui: {
      '--gold-200': '#ffe9b8',
      '--gold-300': '#ffd98a',
      '--gold-400': '#f3d48b',
      '--gold-500': '#e3b34e',
      '--gold-600': '#b8862f',
      '--btn-hi': '#f6d893',
      '--btn-lo': '#dfae4e',
      '--btn-ink': '#3a2a08',
      '--glow-gold': '0 6px 24px rgba(227,179,78,.35)',
      '--accent-rgb': '243,212,139',
      '--berry': '#c42b37',
      '--night-900': '#060a1c',
      '--night-800': '#0b1026',
    },
    scene: {
      skyTop: 0x050a1c,
      skyMid: 0x0a1a36,
      skyLow: 0x143246,
      warm: 0x44283a,
      cool: 0x123c48,
      fog: 0x08162c,
      fogDensity: 0.0115,
      key: 0xffd9b0,
      sky: 0x4768b0,
      ground: 0x0d1628,
      rim: 0x8fa8d8,
      glow: 0xffb65e,
      snowTop: 0xe8eff7,
      snowShade: 0x6f84a8,
      foliage: 0xffffff,
      groundTint: 0x8798b2,
      auroraA: 0x36b592,
      auroraB: 0x4aa8cc,
      auroraC: 0x896ec2,
      auroraMul: 1.05,
      exposure: 1.0,
      post: 0.17,
    },
  },
  {
    id: 'aurora',
    name: '极光冰蓝',
    sub: '冰蓝雪原 · 极光流转',
    thumb: 'linear-gradient(150deg,#061628 0%,#0b3654 44%,#236a78 78%,#bfe3ff 100%)',
    ui: {
      '--gold-200': '#e8f6ff',
      '--gold-300': '#bfe4ff',
      '--gold-400': '#9fd2ff',
      '--gold-500': '#6fb6f5',
      '--gold-600': '#3f78c0',
      '--btn-hi': '#d9f1ff',
      '--btn-lo': '#7cbbf7',
      '--btn-ink': '#0b2540',
      '--glow-gold': '0 6px 24px rgba(111,182,245,.4)',
      '--accent-rgb': '159,210,255',
      '--berry': '#e0567a',
      '--night-900': '#05101f',
      '--night-800': '#081a33',
    },
    scene: {
      skyTop: 0x041324,
      skyMid: 0x082c4a,
      skyLow: 0x124658,
      warm: 0x26305e,
      cool: 0x175e72,
      fog: 0x0b2244,
      fogDensity: 0.014,
      key: 0xd4e5ff,
      sky: 0x4a80c4,
      ground: 0x0c1a2e,
      rim: 0xa4d4e8,
      glow: 0xffc68a,
      snowTop: 0xeef8ff,
      snowShade: 0x6c95bb,
      foliage: 0xe6f4ff,
      groundTint: 0x879db8,
      auroraA: 0x38d2a8,
      auroraB: 0x3cb2d8,
      auroraC: 0x9070d4,
      auroraMul: 1.45,
      exposure: 1.02,
      post: 0.17,
    },
  },
  {
    id: 'champagne',
    name: '香槟鎏金',
    sub: '暮色鎏金 · 壁炉暖光',
    thumb: 'linear-gradient(150deg,#170f28 0%,#3c2338 46%,#7a4636 78%,#ffe0a3 100%)',
    ui: {
      '--gold-200': '#fff3d6',
      '--gold-300': '#ffe2a6',
      '--gold-400': '#f6d08a',
      '--gold-500': '#e6b662',
      '--gold-600': '#a87a32',
      '--btn-hi': '#fbe3ad',
      '--btn-lo': '#e0ae5c',
      '--btn-ink': '#3a2608',
      '--glow-gold': '0 6px 24px rgba(230,182,98,.4)',
      '--accent-rgb': '246,208,138',
      '--berry': '#c9483a',
      '--night-900': '#0f0a1c',
      '--night-800': '#1a1228',
    },
    scene: {
      skyTop: 0x120c22,
      skyMid: 0x2c1b36,
      skyLow: 0x58363c,
      warm: 0x7a3d30,
      cool: 0x34325a,
      fog: 0x23172f,
      fogDensity: 0.0125,
      key: 0xffd7a4,
      sky: 0x6f63a4,
      ground: 0x1c141e,
      rim: 0xd4b48c,
      glow: 0xffb250,
      snowTop: 0xf3e7d5,
      snowShade: 0x8d7e82,
      foliage: 0xfff7e6,
      groundTint: 0xa89c98,
      auroraA: 0xb08a62,
      auroraB: 0x9e7682,
      auroraC: 0x8068b0,
      auroraMul: 0.72,
      exposure: 1.03,
      post: 0.18,
    },
  },
  {
    id: 'rose',
    name: '玫瑰星河',
    sub: '莓紫夜空 · 玫瑰雪光',
    thumb: 'linear-gradient(150deg,#160b2a 0%,#381a52 46%,#87406a 78%,#ffd0ea 100%)',
    ui: {
      '--gold-200': '#ffe6f2',
      '--gold-300': '#ffc6e0',
      '--gold-400': '#f9accf',
      '--gold-500': '#ea8cc0',
      '--gold-600': '#b0568e',
      '--btn-hi': '#ffe1ef',
      '--btn-lo': '#ec93c4',
      '--btn-ink': '#42102c',
      '--glow-gold': '0 6px 24px rgba(234,140,192,.4)',
      '--accent-rgb': '249,172,207',
      '--berry': '#ff6f9c',
      '--night-900': '#100620',
      '--night-800': '#1a0e30',
    },
    scene: {
      skyTop: 0x100a22,
      skyMid: 0x28143e,
      skyLow: 0x4d2b5a,
      warm: 0x6b2a4a,
      cool: 0x34347a,
      fog: 0x251540,
      fogDensity: 0.0125,
      key: 0xffdce6,
      sky: 0x7c5cae,
      ground: 0x1b1024,
      rim: 0xd8a0c8,
      glow: 0xffb08a,
      snowTop: 0xf1e6ee,
      snowShade: 0x8c7aa4,
      foliage: 0xfff0f4,
      groundTint: 0xa896b0,
      auroraA: 0xb2669c,
      auroraB: 0x8068c2,
      auroraC: 0x528cc0,
      auroraMul: 0.85,
      exposure: 1.0,
      post: 0.22,
    },
  },
] as const;

export const THEME_IDS: readonly ThemeId[] = THEMES.map((t) => t.id);

export const DEFAULT_THEME: ThemeDefinition = {
  id: 'emerald',
  name: '雪夜翡翠',
  sub: '墨绿冷杉 · 暖金灯光',
  thumb: 'linear-gradient(150deg,#080e24 0%,#112a38 46%,#1d4a3f 78%,#f3d48b 100%)',
  ui: {
    '--gold-200': '#ffe9b8',
    '--gold-300': '#ffd98a',
    '--gold-400': '#f3d48b',
    '--gold-500': '#e3b34e',
    '--gold-600': '#b8862f',
    '--btn-hi': '#f6d893',
    '--btn-lo': '#dfae4e',
    '--btn-ink': '#3a2a08',
    '--glow-gold': '0 6px 24px rgba(227,179,78,.35)',
    '--accent-rgb': '243,212,139',
    '--berry': '#c42b37',
    '--night-900': '#060a1c',
    '--night-800': '#0b1026',
  },
  scene: {
    skyTop: 0x050a1c,
    skyMid: 0x0a1a36,
    skyLow: 0x143246,
    warm: 0x44283a,
    cool: 0x123c48,
    fog: 0x08162c,
    fogDensity: 0.0115,
    key: 0xffd9b0,
    sky: 0x4768b0,
    ground: 0x0d1628,
    rim: 0x8fa8d8,
    glow: 0xffb65e,
    snowTop: 0xe8eff7,
    snowShade: 0x6f84a8,
    foliage: 0xffffff,
    groundTint: 0x8798b2,
    auroraA: 0x36b592,
    auroraB: 0x4aa8cc,
    auroraC: 0x896ec2,
    auroraMul: 1.05,
    exposure: 1.0,
    post: 0.17,
  },
};

export function themeById(id: string | null | undefined): ThemeDefinition {
  return THEMES.find((t) => t.id === id) ?? THEMES[0] ?? DEFAULT_THEME;
}

export function applyThemeCss(theme: ThemeDefinition): void {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.ui)) {
    root.style.setProperty(key, value);
  }
  document.body.dataset.theme = theme.id;
}
