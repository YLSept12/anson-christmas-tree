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
  readonly scene: ThemeScenePalette;
}

// Single locked winter atmosphere: aurora ice-blue night.
export const AURORA_THEME: ThemeDefinition = {
  id: 'aurora',
  name: '极光冰蓝',
  sub: '冰蓝雪原 · 极光流转',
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
};

export const THEMES: readonly [ThemeDefinition] = [AURORA_THEME];

export const THEME_IDS: readonly ThemeId[] = ['aurora'];

export function themeById(_id?: string | null): ThemeDefinition {
  return AURORA_THEME;
}

export function applyThemeCss(theme: ThemeDefinition = AURORA_THEME): void {
  document.body.dataset.theme = theme.id;
}
