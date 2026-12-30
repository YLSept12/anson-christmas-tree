import type {
  MarshmallowDonenessTier,
  OrnamentColor,
  OrnamentType,
  PublicAnnualGingerbread,
  PublicOrnament,
  SantaMode,
  SantaPhase,
  TrainWhistleVariant,
} from '@anson-tree/shared';
import { ChristmasScene } from './legacy/scene/index.js';
import type {
  QualityTier,
  SceneCaptureOptions,
  SceneDebugSnapshot,
  SceneFacade,
  SceneMountOptions,
  ScenePickResult,
  ScenePreviewOptions,
  SceneSantaBlessingClaim,
  SceneSantaLaunchOptions,
  SceneTimeOfDayOptions,
  SceneWeatherOptions,
  SnowLevel,
  ThemeId,
  TreeLightMode,
} from './types.js';

function toLegacyOrnament(ornament: PublicOrnament) {
  return {
    id: ornament.id,
    type: ornament.type,
    color: ornament.color,
    theta: ornament.theta,
    height: ornament.height,
    radius: ornament.radius,
    ...(ornament.photoUrl ? { photoUrl: ornament.photoUrl } : {}),
    ...(typeof ornament.holidayYear === 'number' ? { holidayYear: ornament.holidayYear } : {}),
  };
}

interface LegacySceneExtras {
  candleMode?: boolean;
  shooting?: {
    start?: { y?: number };
    end?: { y?: number };
    headPos?: { y?: number };
  } | null;
  treeLightMode?: TreeLightMode;
  starAssetLoaded?: boolean;
  cabinSnowAssetLoaded?: boolean;
  spruceAssetLoaded?: boolean;
  santaRig?: {
    loaded?: boolean;
    loadedRig?: {
      deerEntries?: Array<{
        holder?: {
          traverse?: (
            fn: (o: {
              isMesh?: boolean;
              geometry?: {
                getAttribute?: (name: string) => { count?: number } | undefined;
              };
            }) => void,
          ) => void;
        };
      }>;
    } | null;
  } | null;
}

class ChristmasSceneFacade implements SceneFacade {
  private readonly inner: ChristmasScene;
  private currentOrnamentIds = new Set<string>();
  private _disposed = false;

  constructor(canvas: HTMLCanvasElement, options: SceneMountOptions = {}) {
    this.inner = new ChristmasScene(canvas);

    if (options.theme) {
      this.inner.setTheme(options.theme, { instant: true });
    }
    if (options.timeMode !== undefined || options.hour !== undefined) {
      this.inner.setTimeOfDay({
        ...(options.timeMode !== undefined ? { mode: options.timeMode } : {}),
        ...(options.hour !== undefined ? { hour: options.hour } : {}),
        instant: true,
      });
    }
    if (options.weatherMode !== undefined || options.weatherKind !== undefined) {
      this.inner.setWeather({
        ...(options.weatherMode !== undefined ? { mode: options.weatherMode } : {}),
        ...(options.weatherKind !== undefined ? { kind: options.weatherKind } : {}),
        instant: true,
      });
    }
    if (options.snowLevel !== undefined) {
      this.inner.setSnowLevel(options.snowLevel);
    }
    if (options.moonDateMs !== undefined) {
      this.inner.setMoonDate(options.moonDateMs);
    }
    if (options.isHolidayWindow !== undefined) {
      this.inner.setSantaHolidayWindow(options.isHolidayWindow);
    }
    if (options.onLowFps) {
      this.inner.onLowFps = options.onLowFps;
    }
    if (options.onSantaEvent) {
      this.inner.onSantaEvent = options.onSantaEvent;
    }
    if (options.onRoastProgress) {
      this.inner.onRoastProgress = options.onRoastProgress;
    }
    if (options.startEntryMode) {
      this.inner.startEntryMode();
    }

    this.inner.animate();
  }

  get ready(): boolean {
    return this.inner.ready;
  }

  get disposed(): boolean {
    return this._disposed || this.inner.disposed;
  }

  get themeId(): ThemeId {
    return this.inner.themeId;
  }

  get quality(): QualityTier {
    return this.inner.quality;
  }

  get snowLevel(): SnowLevel {
    return this.inner.snowLevel;
  }

  get treeLightMode(): TreeLightMode {
    const extras = this.inner as unknown as LegacySceneExtras;
    return extras.treeLightMode ?? 0;
  }

  get candleMode(): boolean {
    const extras = this.inner as unknown as LegacySceneExtras;
    return Boolean(extras.candleMode);
  }

  get isShooting(): boolean {
    const extras = this.inner as unknown as LegacySceneExtras;
    return Boolean(extras.shooting);
  }

  get orbitAzimuth(): number {
    return this.inner.orbit.azimuth;
  }

  get orbitDist(): number {
    return this.inner.orbit.tDist;
  }

  get ornamentCount(): number {
    return this.inner.ornaments.size;
  }

  get orbit() {
    return this.inner.orbit;
  }

  get autoRotate(): boolean {
    return this.inner.autoRotate;
  }

  set autoRotate(on: boolean) {
    this.inner.autoRotate = on;
  }

  get viewTargetY(): number {
    return this.inner.viewTargetY;
  }

  set viewTargetY(value: number) {
    this.inner.viewTargetY = value;
  }

  get tViewTargetY(): number {
    return this.inner.tViewTargetY;
  }

  set tViewTargetY(value: number) {
    this.inner.tViewTargetY = value;
  }

  get entryMode(): boolean {
    return this.inner.entryMode;
  }

  get entryProgress(): number {
    return this.inner.entryProgress;
  }

  set entryProgress(value: number) {
    this.inner.entryProgress = value;
  }

  get entryStar(): number {
    return this.inner.entryStar;
  }

  set entryStar(value: number) {
    this.inner.entryStar = value;
  }

  get treeLightUniforms() {
    return this.inner.treeLightUniforms;
  }

  setOrnaments(ornaments: readonly PublicOrnament[]): void {
    if (this.disposed) return;
    const nextIds = new Set<string>();
    for (const ornament of ornaments) {
      nextIds.add(ornament.id);
      if (!this.currentOrnamentIds.has(ornament.id)) {
        this.inner.addOrnament(toLegacyOrnament(ornament), { animate: false });
      }
    }
    for (const existingId of this.currentOrnamentIds) {
      if (!nextIds.has(existingId)) {
        this.inner.removeOrnament(existingId);
      }
    }
    this.currentOrnamentIds = nextIds;
  }

  addOrnament(ornament: PublicOrnament, options?: { animate?: boolean }): void {
    if (this.disposed) return;
    this.currentOrnamentIds.add(ornament.id);
    this.inner.addOrnament(toLegacyOrnament(ornament), options);
  }

  removeOrnament(id: string): void {
    if (this.disposed) return;
    this.currentOrnamentIds.delete(id);
    this.inner.removeOrnament(id);
  }

  setPreview(
    type: OrnamentType,
    color: OrnamentColor,
    theta: number,
    height: number,
    radius: number,
    options?: ScenePreviewOptions,
  ): void {
    if (this.disposed) return;
    this.inner.setPreview(type, color, theta, height, radius, options);
  }

  movePreview(theta: number, height: number, radius: number): void {
    if (this.disposed) return;
    this.inner.movePreview(theta, height, radius);
  }

  clearPreview(): void {
    if (this.disposed) return;
    this.inner.clearPreview();
  }

  setTheme(id: ThemeId, options?: { instant?: boolean }): ThemeId {
    if (this.disposed) return this.inner.themeId;
    return this.inner.setTheme(id, options);
  }

  setTimeOfDay(options: SceneTimeOfDayOptions): void {
    if (this.disposed) return;
    this.inner.setTimeOfDay({
      mode: options.mode,
      hour: options.hour,
      ...(options.instant !== undefined ? { instant: options.instant } : {}),
    });
  }

  setWeather(options: SceneWeatherOptions): void {
    if (this.disposed) return;
    this.inner.setWeather({
      mode: options.mode,
      kind: options.kind,
      ...(options.instant !== undefined ? { instant: options.instant } : {}),
    });
  }

  setPointerNdc(ndcX: number, ndcY: number): void {
    if (this.disposed) return;
    this.inner.setPointerNdc(ndcX, ndcY);
  }

  setSnowLevel(level: SnowLevel): SnowLevel {
    if (this.disposed) return this.inner.snowLevel;
    return this.inner.setSnowLevel(level) as SnowLevel;
  }

  setCandleMode(on: boolean): void {
    if (this.disposed) return;
    this.inner.setCandleMode(on);
  }

  setTreeLightMode(mode: TreeLightMode): TreeLightMode {
    if (this.disposed) return this.inner.treeLightMode;
    return this.inner.setTreeLightMode(mode) as TreeLightMode;
  }

  setMoonDate(dateInput?: Date | number | string): unknown {
    if (this.disposed) return null;
    return this.inner.setMoonDate(dateInput);
  }

  startEntryMode(): void {
    if (this.disposed) return;
    this.inner.startEntryMode();
  }

  endEntryMode(): void {
    if (this.disposed) return;
    this.inner.endEntryMode();
  }

  setAutoRotate(on: boolean): void {
    if (this.disposed) return;
    this.inner.autoRotate = on;
  }

  addSpinVelocity(deltaAzVel: number, deltaPolVel = 0): void {
    if (this.disposed) return;
    this.inner.spinVel += deltaAzVel;
    this.inner.polVel += deltaPolVel;
  }

  rotateBy(deltaAz: number, deltaPol: number): void {
    if (this.disposed) return;
    this.inner.rotateBy(deltaAz, deltaPol);
  }

  zoomBy(factor: number): void {
    if (this.disposed) return;
    this.inner.zoomBy(factor);
  }

  frameDecorate(): void {
    if (this.disposed) return;
    this.inner.frameDecorate();
  }

  restoreDecorate(): void {
    if (this.disposed) return;
    this.inner.restoreDecorate();
  }

  focusCabin(): void {
    if (this.disposed) return;
    this.inner.focusCabin();
  }

  restoreOrbit(): void {
    if (this.disposed) return;
    this.inner.restoreOrbit();
  }

  resize(): void {
    if (this.disposed) return;
    this.inner.resize();
  }

  pick(ndcX: number, ndcY: number): ScenePickResult {
    if (this.disposed) return { kind: 'none' };
    const hit = this.inner.pick(ndcX, ndcY);
    return {
      kind: hit.kind,
      ...(hit.id !== undefined ? { id: hit.id } : {}),
      ...(hit.index !== undefined ? { index: hit.index } : {}),
      ...(hit.theta !== undefined ? { theta: hit.theta } : {}),
      ...(hit.height !== undefined ? { height: hit.height } : {}),
      ...(hit.radius !== undefined ? { radius: hit.radius } : {}),
    };
  }

  pickClient(clientX: number, clientY: number): ScenePickResult {
    if (this.disposed) return { kind: 'none' };
    const rect = this.inner.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { kind: 'none' };
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    return this.pick(ndcX, ndcY);
  }

  pulseLights(): void {
    if (this.disposed) return;
    this.inner.pulseLights();
  }

  fireworks(): void {
    if (this.disposed) return;
    this.inner.fireworks();
  }

  goldenRain(): void {
    if (this.disposed) return;
    this.inner.goldenRain();
  }

  snowAvalanche(): void {
    if (this.disposed) return;
    this.inner.snowAvalanche();
  }

  rainbowWave(): void {
    if (this.disposed) return;
    this.inner.rainbowWave();
  }

  sparkleAt(theta: number, height: number, radius: number): void {
    if (this.disposed) return;
    this.inner.sparkleAt(theta, height, radius);
  }

  shootingStar(options?: Record<string, unknown>): void {
    if (this.disposed) return;
    this.inner.shootingStar(options);
  }

  launchSanta(options?: SceneSantaLaunchOptions): void {
    if (this.disposed) return;
    this.inner.launchSanta(options);
  }

  setSantaHolidayWindow(isHoliday: boolean): void {
    if (this.disposed) return;
    this.inner.setSantaHolidayWindow(isHoliday);
  }

  setSantaPaused(paused: boolean): void {
    if (this.disposed) return;
    this.inner.setSantaPaused(paused);
  }

  claimSantaBlessing(): SceneSantaBlessingClaim {
    if (this.disposed) {
      return {
        claimed: false,
        mode: 'regular',
        moonPhaseLabel: this.inner.moonPhaseInfo?.label ?? '满月',
      };
    }
    return this.inner.claimSantaBlessing();
  }

  characterWave(): void {
    if (this.disposed) return;
    this.inner.characterWave();
  }

  mailboxCelebrate(): void {
    if (this.disposed) return;
    this.inner.mailboxCelebrate();
  }

  spinSnowman(): boolean {
    if (this.disposed) return false;
    return this.inner.spinSnowman();
  }

  hopGift(index: number): boolean {
    if (this.disposed) return false;
    return this.inner.hopGift(index);
  }

  setChristmasDayActive(active: boolean, claimed?: boolean): void {
    if (this.disposed) return;
    this.inner.setChristmasDayActive(active, claimed);
  }

  openAnnualGift(): void {
    if (this.disposed) return;
    this.inner.openAnnualGift();
  }

  nudgeSign(): void {
    if (this.disposed) return;
    this.inner.nudgeSign();
  }

  flareSky(): void {
    if (this.disposed) return;
    this.inner.flareSky();
  }

  triggerStreetlampPulse(): boolean {
    if (this.disposed) return false;
    return this.inner.triggerStreetlampPulse();
  }

  triggerCocoaSteam(): boolean {
    if (this.disposed) return false;
    return this.inner.triggerCocoaSteam();
  }

  triggerRobinHop(): boolean {
    if (this.disposed) return false;
    return this.inner.triggerRobinHop();
  }

  triggerOwlTap(): boolean {
    if (this.disposed) return false;
    return this.inner.triggerOwlTap();
  }

  triggerTrainWhistle(variant: TrainWhistleVariant = 'near'): boolean {
    if (this.disposed) return false;
    return this.inner.triggerTrainWhistle(variant);
  }

  triggerTrainCarBump(carIndex = 1): boolean {
    if (this.disposed) return false;
    return this.inner.triggerTrainCarBump(carIndex);
  }

  setTrainPaused(paused: boolean): void {
    if (this.disposed) return;
    this.inner.setTrainPaused(paused);
  }

  startRoastMarshmallow(options?: { readonly keepDoneness?: boolean }): boolean {
    if (this.disposed) return false;
    return this.inner.startRoastMarshmallow(options);
  }

  setRoastPointer(ndcX: number, ndcY: number, dragging: boolean): void {
    if (this.disposed) return;
    this.inner.setRoastPointer(ndcX, ndcY, dragging);
  }

  finishRoastHold(): boolean {
    if (this.disposed) return false;
    return this.inner.finishRoastHold();
  }

  eatMarshmallow(): { readonly doneness: number; readonly stage: MarshmallowDonenessTier } {
    if (this.disposed) return { doneness: 0, stage: 'raw' };
    return this.inner.eatMarshmallow();
  }

  cancelRoastMarshmallow(): boolean {
    if (this.disposed) return false;
    return this.inner.cancelRoastMarshmallow();
  }

  setCampfireHolidayCup(visible: boolean): void {
    if (this.disposed) return;
    this.inner.setCampfireHolidayCup(visible);
  }

  setVoiceCapsuleState(state: {
    readonly visible: boolean;
    readonly unlocked: boolean;
    readonly playing: boolean;
  }): void {
    if (this.disposed) return;
    this.inner.setVoiceCapsuleState(state);
  }

  setAnnualGingerbread(data: PublicAnnualGingerbread | null): void {
    if (this.disposed) return;
    this.inner.setAnnualGingerbread(data);
  }

  triggerGingerbreadBakeryTap(): boolean {
    if (this.disposed) return false;
    return this.inner.triggerGingerbreadBakeryTap();
  }

  triggerGingerbreadResidentTap(index = 0): boolean {
    if (this.disposed) return false;
    return this.inner.triggerGingerbreadResidentTap(index);
  }

  triggerAnnualGingerbreadTap(): boolean {
    if (this.disposed) return false;
    return this.inner.triggerAnnualGingerbreadTap();
  }

  triggerChimneyEmbers(): boolean {
    if (this.disposed) return false;
    return this.inner.triggerChimneyEmbers();
  }

  triggerCabinDoorFeedback(): void {
    if (this.disposed) return;
    this.inner.triggerCabinDoorFeedback();
  }

  triggerCabinWindowFeedback(): void {
    if (this.disposed) return;
    this.inner.triggerCabinWindowFeedback();
  }

  capturePhoto(options?: SceneCaptureOptions): string {
    if (this.disposed) return '';
    return this.inner.capturePhoto(options);
  }

  getDebugSnapshot(): SceneDebugSnapshot {
    const o = this.inner.orbit;
    const extras = this.inner as unknown as LegacySceneExtras;
    let reindeerLegWeightCount = 0;
    const firstDeer = extras.santaRig?.loadedRig?.deerEntries?.[0];
    firstDeer?.holder?.traverse?.((obj) => {
      if (obj.isMesh && obj.geometry?.getAttribute) {
        const attr = obj.geometry.getAttribute('aLegW');
        if (attr && typeof attr.count === 'number') {
          reindeerLegWeightCount = attr.count;
        }
      }
    });
    const sh = extras.shooting;
    const shootingBounds =
      sh &&
      typeof sh.start?.y === 'number' &&
      typeof sh.end?.y === 'number' &&
      typeof sh.headPos?.y === 'number'
        ? { startY: sh.start.y, endY: sh.end.y, headY: sh.headPos.y }
        : null;
    const dn = this.inner._dayNightState;
    return {
      ready: this.inner.ready,
      disposed: this.disposed,
      entryMode: this.inner.entryMode,
      themeId: this.inner.themeId,
      timeMode: this.inner.timeMode,
      dayPeriod: dn.period,
      dayHour: dn.hour,
      daylight: dn.daylight,
      duskGlow: dn.duskGlow,
      nightFactor: dn.nightFactor,
      calmFactor: dn.calmFactor,
      quality: this.inner.quality,
      snowLevel: this.inner.snowLevel,
      treeLightMode: this.inner.treeLightMode,
      ornamentCount: this.inner.ornaments.size,
      autoRotate: this.inner.autoRotate,
      orbit: {
        azimuth: o.azimuth,
        polar: o.polar,
        dist: o.dist,
        tAz: o.tAz,
        tPol: o.tPol,
        tDist: o.tDist,
      },
      starReady: this.inner.starReady,
      assetsReady: this.inner.assetsReady,
      starAssetLoaded: Boolean(extras.starAssetLoaded),
      cabinSnowAssetLoaded: Boolean(extras.cabinSnowAssetLoaded),
      spruceAssetLoaded: Boolean(extras.spruceAssetLoaded),
      sleighLoaded: Boolean(extras.santaRig?.loaded),
      reindeerLegWeightCount,
      santaPhase: (this.inner.santaMachine?.phase ?? 'idle') as SantaPhase,
      santaMode: (this.inner.santaMachine?.mode ?? 'regular') as SantaMode,
      santaInteractive: this.inner.santaMachine?.phase === 'interactive',
      santaFlightCount: this.inner.santaMachine?.flightCount ?? 0,
      moonPhaseLabel: this.inner.moonPhaseInfo?.label ?? '',
      moonVisibility: this.inner._moonVisibility ?? 1,
      annualGiftVisible: Boolean(
        this.inner.annualGiftActive && this.inner.annualGiftGroup?.visible,
      ),
      annualGiftClaimed: Boolean(this.inner.annualGiftClaimed),
      weatherMode: this.inner.weatherMode,
      weatherKind: this.inner.weatherKind,
      windStrength: this.inner.wind?.strength ?? 0,
      windAngleRad: this.inner.wind?.angle ?? 0,
      fogDensity: this.inner.scene?.fog?.density ?? 0,
      starOpacity: this.inner.starUniforms?.uOpacity?.value ?? 0,
      snowWeatherOpacity: this.inner.snowUniforms?.[0]?.uWeatherOpacity?.value ?? 1,
      owlLoaded: Boolean(this.inner.owlLoaded),
      owlState: this.inner.owlState ?? 'idle',
      robinPerch: this.inner.robinPerch ?? 'default',
      trainLoaded: Boolean(this.inner.trainLoaded),
      trainProgress: this.inner.trainProgress ?? 0,
      trainWhistleCount: this.inner.trainWhistleCount ?? 0,
      trainCarBumpCount: this.inner.trainCarBumpCount ?? 0,
      trainConeVisible: Boolean(this.inner.trainConeVisible),
      campfireBuilt: Boolean(this.inner.campfireBuilt),
      campfireHeatDistortionVisible: Boolean(this.inner.campfireHeatDistortionVisible),
      campfireHolidayCupVisible: Boolean(this.inner.campfireHolidayCupVisible),
      roastStage: this.inner.roastStage ?? 'idle',
      roastDoneness: this.inner.roastDoneness ?? 0,
      roastSmoking: Boolean(this.inner.roastSmoking),
      voiceCapsuleVisible: Boolean(this.inner.voiceCapsuleState?.visible),
      voiceCapsuleUnlocked: Boolean(this.inner.voiceCapsuleState?.unlocked),
      voiceCapsulePlaying: Boolean(this.inner.voiceCapsuleState?.playing),
      gingerbreadBuilt: Boolean(this.inner.gingerbreadBuilt),
      gingerbreadAssetLoaded: Boolean(this.inner.gingerbreadAssetLoaded),
      gingerbreadResidentCount: this.inner.gingerbreadResidentCount ?? 0,
      gingerbreadRidingTrain: Boolean(this.inner.gingerbreadRidingTrain),
      gingerbreadAnnualState: this.inner.gingerbreadAnnualState ?? 'hidden',
      gingerbreadAnnualYear: this.inner.gingerbreadAnnualYear ?? null,
      shootingBounds,
    };
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.currentOrnamentIds.clear();
    this.inner.dispose();
  }
}

export function mountScene(canvas: HTMLCanvasElement, options?: SceneMountOptions): SceneFacade {
  return new ChristmasSceneFacade(canvas, options);
}
