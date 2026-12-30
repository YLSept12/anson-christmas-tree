import type {
  DayPeriod,
  MarshmallowDonenessTier,
  MarshmallowStage,
  OrnamentColor,
  OrnamentType,
  PublicAnnualGingerbread,
  PublicOrnament,
  SantaMode,
  SantaPhase,
  TimeOfDayMode,
  TrainWhistleVariant,
  WeatherKind,
  WeatherMode,
} from '@anson-tree/shared';

export type OwlState = 'idle' | 'dozing' | 'active' | 'hoot';
export type RobinPerch = 'default' | 'alt';
export type GingerbreadAnnualState = 'hidden' | 'riding' | 'arrived';

export type ThemeId = 'emerald' | 'aurora' | 'champagne' | 'rose';
export type QualityTier = 'high' | 'balanced' | 'saver';
export type SnowLevel = 0 | 1 | 2;
export type TreeLightMode = 0 | 1 | 2;

export type ScenePickKind =
  | 'ornament'
  | 'mailbox'
  | 'voice-capsule'
  | 'cabin'
  | 'cabin-door'
  | 'cabin-window'
  | 'star'
  | 'moon'
  | 'santa'
  | 'sign'
  | 'gift'
  | 'annual-gift'
  | 'mascot'
  | 'snowman'
  | 'streetlamp'
  | 'cocoa'
  | 'robin'
  | 'owl'
  | 'train-loco'
  | 'train-car'
  | 'marshmallow'
  | 'gingerbread-bakery'
  | 'gingerbread-resident'
  | 'gingerbread-annual'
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

export interface SceneSantaEvent {
  readonly type: 'herald' | 'pass' | 'depart' | 'treetop-pulse';
  readonly mode: SantaMode;
}

export interface SceneSantaLaunchOptions {
  readonly holiday?: boolean;
}

export interface SceneSantaBlessingClaim {
  readonly claimed: boolean;
  readonly mode: SantaMode;
  readonly moonPhaseLabel: string;
}

export interface SceneMountOptions {
  readonly theme?: ThemeId;
  readonly snowLevel?: SnowLevel;
  readonly timeMode?: TimeOfDayMode;
  readonly hour?: number;
  readonly weatherMode?: WeatherMode;
  readonly weatherKind?: WeatherKind;
  readonly moonDateMs?: number;
  readonly isHolidayWindow?: boolean;
  readonly startEntryMode?: boolean;
  readonly onLowFps?: (currentQuality: QualityTier) => void;
  readonly onSantaEvent?: (event: SceneSantaEvent) => void;
  readonly onRoastProgress?: (doneness: number, smoking: boolean) => void;
}

export interface SceneWeatherOptions {
  readonly mode: WeatherMode;
  readonly kind: WeatherKind;
  readonly instant?: boolean;
}

export interface SceneTimeOfDayOptions {
  readonly mode: TimeOfDayMode;
  readonly hour: number;
  readonly instant?: boolean;
}

export interface SceneDebugSnapshot {
  readonly ready: boolean;
  readonly disposed: boolean;
  readonly entryMode: boolean;
  readonly themeId: ThemeId;
  readonly timeMode: TimeOfDayMode;
  readonly dayPeriod: DayPeriod;
  readonly dayHour: number;
  readonly daylight: number;
  readonly duskGlow: number;
  readonly nightFactor: number;
  readonly calmFactor: number;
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
  readonly starAssetLoaded: boolean;
  readonly cabinSnowAssetLoaded: boolean;
  readonly spruceAssetLoaded: boolean;
  readonly sleighLoaded: boolean;
  readonly reindeerLegWeightCount: number;
  readonly santaPhase: SantaPhase;
  readonly santaMode: SantaMode;
  readonly santaInteractive: boolean;
  readonly santaFlightCount: number;
  readonly moonPhaseLabel: string;
  readonly moonVisibility: number;
  readonly annualGiftVisible: boolean;
  readonly annualGiftClaimed: boolean;
  readonly weatherMode: WeatherMode;
  readonly weatherKind: WeatherKind;
  readonly windStrength: number;
  readonly windAngleRad: number;
  readonly fogDensity: number;
  readonly starOpacity: number;
  readonly snowWeatherOpacity: number;
  readonly owlLoaded: boolean;
  readonly owlState: OwlState;
  readonly robinPerch: RobinPerch;
  readonly trainLoaded: boolean;
  readonly trainProgress: number;
  readonly trainWhistleCount: number;
  readonly trainCarBumpCount: number;
  readonly trainConeVisible: boolean;
  readonly campfireBuilt: boolean;
  readonly campfireHeatDistortionVisible: boolean;
  readonly campfireHolidayCupVisible: boolean;
  readonly roastStage: MarshmallowStage;
  readonly roastDoneness: number;
  readonly roastSmoking: boolean;
  readonly voiceCapsuleVisible: boolean;
  readonly voiceCapsuleUnlocked: boolean;
  readonly voiceCapsulePlaying: boolean;
  readonly gingerbreadBuilt: boolean;
  readonly gingerbreadAssetLoaded: boolean;
  readonly gingerbreadResidentCount: number;
  readonly gingerbreadRidingTrain: boolean;
  readonly gingerbreadAnnualState: GingerbreadAnnualState;
  readonly gingerbreadAnnualYear: number | null;
  readonly shootingBounds: {
    readonly startY: number;
    readonly endY: number;
    readonly headY: number;
  } | null;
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
  setTimeOfDay(options: SceneTimeOfDayOptions): void;
  setWeather(options: SceneWeatherOptions): void;
  setPointerNdc(ndcX: number, ndcY: number): void;
  setSnowLevel(level: SnowLevel): SnowLevel;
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
  launchSanta(options?: SceneSantaLaunchOptions): void;
  setSantaHolidayWindow(isHoliday: boolean): void;
  setSantaPaused(paused: boolean): void;
  claimSantaBlessing(): SceneSantaBlessingClaim;
  characterWave(): void;
  mailboxCelebrate(): void;
  spinSnowman(): boolean;
  hopGift(index: number): boolean;
  setChristmasDayActive(active: boolean, claimed?: boolean): void;
  openAnnualGift(): void;
  nudgeSign(): void;
  flareSky(): void;
  triggerStreetlampPulse(): boolean;
  triggerCocoaSteam(): boolean;
  triggerRobinHop(): boolean;
  triggerOwlTap(): boolean;
  triggerTrainWhistle(variant?: TrainWhistleVariant): boolean;
  triggerTrainCarBump(carIndex?: number): boolean;
  setTrainPaused(paused: boolean): void;
  startRoastMarshmallow(options?: { readonly keepDoneness?: boolean }): boolean;
  setRoastPointer(ndcX: number, ndcY: number, dragging: boolean): void;
  finishRoastHold(): boolean;
  eatMarshmallow(): { readonly doneness: number; readonly stage: MarshmallowDonenessTier };
  cancelRoastMarshmallow(): boolean;
  setCampfireHolidayCup(visible: boolean): void;
  setVoiceCapsuleState(state: {
    readonly visible: boolean;
    readonly unlocked: boolean;
    readonly playing: boolean;
  }): void;
  setAnnualGingerbread(data: PublicAnnualGingerbread | null): void;
  triggerGingerbreadBakeryTap(): boolean;
  triggerGingerbreadResidentTap(index?: number): boolean;
  triggerAnnualGingerbreadTap(): boolean;
  triggerChimneyEmbers(): boolean;
  triggerCabinDoorFeedback(): void;
  triggerCabinWindowFeedback(): void;

  // Photo export & diagnostics
  capturePhoto(options?: SceneCaptureOptions): string;
  getDebugSnapshot(): SceneDebugSnapshot;
  dispose(): void;
}
