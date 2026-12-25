import type { OrnamentColor, OrnamentType, PublicOrnament } from '@anson-tree/shared';

export type ThemeId = 'emerald' | 'aurora' | 'champagne' | 'rose';
export type QualityTier = 'high' | 'balanced' | 'saver';
export type SnowLevel = 0 | 1 | 2;
export type TreeLightMode = 0 | 1 | 2;

export type ScenePickKind =
  | 'ornament'
  | 'mailbox'
  | 'cabin'
  | 'star'
  | 'moon'
  | 'santa'
  | 'sign'
  | 'gift'
  | 'mascot'
  | 'snowman'
  | 'streetlamp'
  | 'cocoa'
  | 'robin'
  | 'chimney'
  | 'sky';

export type InternalPickKind = ScenePickKind | 'tree' | 'none';

export interface ScenePickResult {
  readonly kind: InternalPickKind;
  readonly id?: string;
  readonly index?: number;
  readonly theta?: number;
  readonly height?: number;
  readonly radius?: number;
}

export interface ScenePreviewOptions {
  readonly photoUrl?: string;
}

export interface SceneCaptureOptions {
  readonly title?: string;
  readonly subtitle?: string;
}

export interface SceneMountOptions {
  readonly theme?: ThemeId;
  readonly snowLevel?: SnowLevel;
  readonly startEntryMode?: boolean;
  readonly onLowFps?: (currentQuality: QualityTier) => void;
}

export interface SceneDebugSnapshot {
  readonly ready: boolean;
  readonly disposed: boolean;
  readonly entryMode: boolean;
  readonly themeId: ThemeId;
  readonly quality: QualityTier;
  readonly snowLevel: SnowLevel;
  readonly treeLightMode: TreeLightMode;
  readonly ornamentCount: number;
  readonly autoRotate: boolean;
  readonly orbit: {
    readonly azimuth: number;
    readonly polar: number;
    readonly dist: number;
    readonly tAz: number;
    readonly tPol: number;
    readonly tDist: number;
  };
  readonly starReady: boolean;
  readonly assetsReady: boolean;
  readonly sleighLoaded: boolean;
  readonly reindeerLegWeightCount: number;
  readonly shootingBounds: {
    readonly startY: number;
    readonly endY: number;
    readonly headY: number;
  } | null;
}

/**
 * Lifecycle contract for 3D scene subsystems.
 */
export interface SceneSubsystem {
  readonly name: string;
  build(): void | Promise<void>;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

/**
 * Narrow strongly-typed boundary between Preact UI/features and the imperative
 * Three.js scene. UI layers never manipulate Three.js objects directly.
 */
export interface SceneFacade {
  readonly ready: boolean;
  readonly disposed: boolean;
  readonly themeId: ThemeId;
  readonly quality: QualityTier;
  readonly snowLevel: SnowLevel;
  readonly treeLightMode: TreeLightMode;
  readonly candleMode: boolean;
  readonly isShooting: boolean;
  readonly orbitAzimuth: number;
  readonly orbitDist: number;
  readonly ornamentCount: number;

  // Ornaments & placement preview
  setOrnaments(ornaments: readonly PublicOrnament[]): void;
  addOrnament(ornament: PublicOrnament, options?: { animate?: boolean }): void;
  removeOrnament(id: string): void;
  setPreview(
    type: OrnamentType,
    color: OrnamentColor,
    theta: number,
    height: number,
    radius: number,
    options?: ScenePreviewOptions,
  ): void;
  movePreview(theta: number, height: number, radius: number): void;
  clearPreview(): void;

  // Atmosphere, theme & quality
  setTheme(id: ThemeId, options?: { instant?: boolean }): ThemeId;
  setSnowLevel(level: SnowLevel): SnowLevel;
  setQuality(tier: QualityTier): QualityTier;
  setCandleMode(on: boolean): void;
  setTreeLightMode(mode: TreeLightMode): TreeLightMode;
  setMoonDate(dateInput?: Date | number | string): unknown;

  // Entry & camera control
  startEntryMode(): void;
  endEntryMode(): void;
  setAutoRotate(on: boolean): void;
  addSpinVelocity(deltaAzVel: number, deltaPolVel?: number): void;
  rotateBy(deltaAz: number, deltaPol: number): void;
  zoomBy(factor: number): void;
  frameDecorate(): void;
  restoreDecorate(): void;
  focusCabin(): void;
  restoreOrbit(): void;
  resize(): void;

  // Picking (accepts normalized device coords in [-1, 1] or client viewport coords)
  pick(ndcX: number, ndcY: number): ScenePickResult;
  pickClient(clientX: number, clientY: number): ScenePickResult;

  // Effects & micro-interactions / easter eggs
  pulseLights(): void;
  fireworks(): void;
  goldenRain(): void;
  snowAvalanche(): void;
  rainbowWave(): void;
  sparkleAt(theta: number, height: number, radius: number): void;
  shootingStar(options?: Record<string, unknown>): void;
  launchSanta(): void;
  characterWave(): void;
  mailboxCelebrate(): void;
  spinSnowman(): boolean;
  hopGift(index: number): boolean;
  nudgeSign(): void;
  flareSky(): void;
  triggerStreetlampPulse(): boolean;
  triggerCocoaSteam(): boolean;
  triggerRobinHop(): boolean;
  triggerChimneyEmbers(): boolean;

  // Photo export & diagnostics
  capturePhoto(options?: SceneCaptureOptions): string;
  getDebugSnapshot(): SceneDebugSnapshot;
  dispose(): void;
}
