import type {
  DayNightState,
  MarshmallowDonenessTier,
  MarshmallowStage,
  OrnamentColor,
  OrnamentType,
  PublicAnnualGingerbread,
  SantaMachineState,
  SantaMode,
  TimeOfDayMode,
  TrainWhistleVariant,
  WeatherKind,
  WeatherMode,
  WeatherParams,
} from '@anson-tree/shared';
import type {
  GingerbreadAnnualState,
  InternalPickKind,
  OwlState,
  QualityTier,
  RobinPerch,
  SceneCaptureOptions,
  SceneSantaBlessingClaim,
  SceneSantaEvent,
  SceneSantaLaunchOptions,
  SnowLevel,
  ThemeId,
  TreeLightMode,
} from '../../types.js';

export interface LegacyOrnamentData {
  id: string;
  type: OrnamentType;
  color: OrnamentColor;
  theta: number;
  height: number;
  radius: number;
  photoUrl?: string | undefined;
  holidayYear?: number | null | undefined;
}

export interface LegacyPickResult {
  kind: InternalPickKind;
  id?: string | undefined;
  index?: number | undefined;
  theta?: number | undefined;
  height?: number | undefined;
  radius?: number | undefined;
}

export interface LegacyOrbit {
  azimuth: number;
  polar: number;
  dist: number;
  tAz: number;
  tPol: number;
  tDist: number;
}

export interface LegacyQualityConfig {
  name: QualityTier;
  label: string;
  dpr: number;
  shadows: boolean;
  bloom: boolean;
  snowNear: number;
  snowMid: number;
  snowFar: number;
  stars: number;
  aurora: boolean;
  auroraLayers: number;
}

export const TREE: { baseY: number; topY: number; baseR: number };

export class ChristmasScene {
  constructor(canvas: HTMLCanvasElement);
  canvas: HTMLCanvasElement;
  ready: boolean;
  disposed: boolean;
  assetsReady: boolean;
  starReady: boolean;
  spruceAssetLoaded: boolean;
  entryMode: boolean;
  entryProgress: number;
  entryStar: number;
  themeId: ThemeId;
  timeMode: TimeOfDayMode;
  _dayNightState: DayNightState;
  quality: QualityTier;
  q: LegacyQualityConfig;
  snowLevel: SnowLevel;
  treeLightMode: TreeLightMode;
  autoRotate: boolean;
  spinVel: number;
  polVel: number;
  orbit: LegacyOrbit;
  viewTargetY: number;
  tViewTargetY: number;
  ornaments: Map<string, unknown>;
  renderer: {
    setPixelRatio(value: number): void;
    getPixelRatio(): number;
    dispose(): void;
  };
  post: {
    enabled: boolean;
    strength: number;
    threshold: number;
    vignette: number;
    grain: number;
    setSize(w: number, h: number): void;
  } | null;
  isMobile: boolean;
  treeLightUniforms?: { uIgnite: { value: number } };
  onLowFps?: (currentQuality: QualityTier) => void;
  onSantaEvent?: (event: SceneSantaEvent) => void;
  onRoastProgress?: ((doneness: number, smoking: boolean) => void) | null;
  santaMachine: SantaMachineState;
  santaHolidayWindow: boolean;
  santaPaused: boolean;
  moonPhaseInfo?: { readonly label: string } | null;
  _moonVisibility: number;
  annualGiftActive: boolean;
  annualGiftClaimed: boolean;
  annualGiftGroup?: { visible: boolean } | null;
  weatherMode: WeatherMode;
  weatherKind: WeatherKind;
  _weatherState: WeatherParams;
  wind: {
    x: number;
    z: number;
    strength: number;
    gust: number;
    phase: number;
    angle: number;
  };
  scene: { fog: { density: number } };
  starUniforms?: { uOpacity?: { value: number } };
  snowUniforms?: Array<{ uWeatherOpacity?: { value: number } }>;
  owlLoaded: boolean;
  owlState: OwlState;
  robinPerch: RobinPerch;
  trainLoaded: boolean;
  trainProgress: number;
  trainWhistleCount: number;
  trainCarBumpCount: number;
  trainConeVisible: boolean;
  campfireBuilt: boolean;
  campfireHeatDistortionVisible: boolean;
  campfireHolidayCupVisible: boolean;
  roastStage: MarshmallowStage;
  roastDoneness: number;
  roastSmoking: boolean;
  voiceCapsuleState?: {
    visible: boolean;
    unlocked: boolean;
    playing: boolean;
  };
  gingerbreadBuilt: boolean;
  gingerbreadAssetLoaded: boolean;
  gingerbreadResidentCount: number;
  gingerbreadRidingTrain: boolean;
  gingerbreadAnnualState: GingerbreadAnnualState;
  gingerbreadAnnualYear: number | null;

  animate(): void;
  resize(): void;
  addOrnament(data: LegacyOrnamentData, options?: { animate?: boolean }): unknown;
  removeOrnament(id: string): void;
  setPreview(
    type: OrnamentType,
    color: OrnamentColor,
    theta: number,
    height: number,
    radius: number,
    opts?: { photoUrl?: string | undefined },
  ): void;
  movePreview(theta: number, height: number, radius: number): void;
  clearPreview(): void;
  pick(ndcX: number, ndcY: number): LegacyPickResult;
  pulseLights(): void;
  setTreeLightMode(mode: number): number;
  spinSnowman(): boolean;
  hopGift(index: number): boolean;
  setChristmasDayActive(active: boolean, claimed?: boolean): void;
  openAnnualGift(): void;
  triggerStreetlampPulse(): boolean;
  triggerCocoaSteam(): boolean;
  triggerRobinHop(): boolean;
  triggerOwlTap(): boolean;
  triggerTrainWhistle(variant?: TrainWhistleVariant): boolean;
  triggerTrainCarBump(carIndex?: number): boolean;
  setTrainPaused(paused: boolean): void;
  startRoastMarshmallow(opts?: { keepDoneness?: boolean }): boolean;
  setRoastPointer(ndcX: number, ndcY: number, dragging?: boolean): void;
  finishRoastHold(): boolean;
  eatMarshmallow(): { doneness: number; stage: MarshmallowDonenessTier };
  cancelRoastMarshmallow(): boolean;
  setCampfireHolidayCup(visible: boolean): void;
  setVoiceCapsuleState(next: {
    visible?: boolean;
    unlocked?: boolean;
    playing?: boolean;
  }): void;
  setAnnualGingerbread(data: PublicAnnualGingerbread | null): void;
  triggerGingerbreadBakeryTap(): boolean;
  triggerGingerbreadResidentTap(index?: number): boolean;
  triggerAnnualGingerbreadTap(): boolean;
  triggerChimneyEmbers(): boolean;
  triggerCabinDoorFeedback(): void;
  triggerCabinWindowFeedback(): void;
  nudgeSign(): void;
  flareSky(): void;
  fireworks(): void;
  goldenRain(): void;
  snowAvalanche(): void;
  rainbowWave(): void;
  sparkleAt(theta: number, height: number, radius: number): void;
  shootingStar(opts?: Record<string, unknown>): void;
  launchSanta(opts?: SceneSantaLaunchOptions): void;
  setSantaHolidayWindow(isHoliday: boolean): void;
  setSantaPaused(paused: boolean): void;
  claimSantaBlessing(): SceneSantaBlessingClaim;
  characterWave(): void;
  mailboxCelebrate(): void;
  setCandleMode(on: boolean): void;
  rotateBy(dAz: number, dPol: number): void;
  zoomBy(factor: number): void;
  frameDecorate(): void;
  restoreDecorate(): void;
  focusCabin(): void;
  restoreOrbit(): void;
  setTheme(id: ThemeId, options?: { instant?: boolean }): ThemeId;
  setTimeOfDay(options?: {
    mode?: TimeOfDayMode;
    hour?: number;
    instant?: boolean;
  }): DayNightState;
  setWeather(options?: {
    mode?: WeatherMode;
    kind?: WeatherKind;
    instant?: boolean;
  }): WeatherParams;
  setPointerNdc(ndcX: number, ndcY: number): void;
  setSnowLevel(level: number): number;
  setMoonDate(dateInput?: Date | number | string): unknown;
  startEntryMode(): void;
  endEntryMode(): void;
  capturePhoto(opts?: SceneCaptureOptions): string;
  dispose(): void;
}
