import type { PublicOrnament } from '@anson-tree/shared';

export type ThemeId = 'emerald' | 'aurora' | 'champagne' | 'rose';
export type QualityTier = 'high' | 'balanced' | 'saver';

export type ScenePickKind =
  | 'ornament'
  | 'mailbox'
  | 'cabin'
  | 'star'
  | 'moon'
  | 'santa'
  | 'sign'
  | 'lamp'
  | 'cocoa'
  | 'robin'
  | 'sky';

export interface ScenePickResult {
  readonly kind: ScenePickKind;
  readonly ornamentId?: string;
}

/**
 * Lifecycle contract implemented by every 3D subsystem once migrated in Phase 3.
 */
export interface SceneSubsystem {
  build(): void | Promise<void>;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

/**
 * Narrow boundary between Preact UI/features and the imperative Three.js scene.
 * UI layers never access Three.js objects directly.
 */
export interface SceneFacade {
  readonly ready: boolean;
  mount(canvas: HTMLCanvasElement): void;
  setTheme(id: ThemeId, options?: { instant?: boolean }): void;
  setSnowLevel(level: 0 | 1 | 2): void;
  setQuality(tier: QualityTier): void;
  setOrnaments(ornaments: readonly PublicOrnament[]): void;
  pick(clientX: number, clientY: number): ScenePickResult | null;
  capturePhoto(): Promise<string>;
  dispose(): void;
}
