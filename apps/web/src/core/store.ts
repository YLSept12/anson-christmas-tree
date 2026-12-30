import {
  type CabinLetter,
  type DayNightState,
  EGG_TOTAL,
  ERROR_CODES,
  type FestivalPhase,
  GINGERBREAD_RESIDENT_LINES,
  GINGERBREAD_SCARF_META,
  type HolidayStampKey,
  MAX_PER_DEVICE,
  type MarshmallowStage,
  type OrnamentColor,
  type PublicOrnament,
  type StandardOrnamentType,
  type TimeOfDayMode,
  type TrainCooldownState,
  type VisitorMeResponse,
  type WeatherKind,
  type WeatherMode,
  createTrainCooldownState,
  getDayNightState,
  isValidTimeOfDayMode,
  pickMarshmallowEatLine,
  pickNextCookieFortune,
  resolveEffectiveHour,
  tryConsumeTrainSseNotify,
} from '@anson-tree/shared';
import { signal } from '@preact/signals';
import type { MusicEngine, TrackId } from '../audio/music.js';
import type {
  QualityTier,
  SceneFacade,
  SnowLevel,
  ThemeId,
  TreeLightMode,
} from '../scene/types.js';
import { applyThemeCss, themeById } from '../theme/themes.js';
import { ApiError, claimAnnualGift, fetchMe, fetchOrnaments } from './api.js';
import {
  clockSimActive,
  getAutoTimeHour,
  getEffectiveWeather,
  getFestivalClock,
  getNowMs,
  syncClockFromServer,
} from './clock.js';
import { EGG_KEYS, HINT_BROWSE, MASCOT_LINES, PHOTO_URL_RE } from './constants.js';
import {
  type HolidayStampMap,
  loadBoxUnlocked,
  loadFoundEggs,
  loadHolidayStamps,
  loadMetAnnualResidents,
  loadMilestoneCelebrated,
  loadSnowLevel,
  loadThemeId,
  loadTimeMode,
  loadXmasCardYear,
  saveBoxUnlocked,
  saveFoundEggs,
  saveHolidayStamps,
  saveMetAnnualResidents,
  saveMilestoneCelebrated,
  saveQualityPref,
  saveSnowLevel,
  saveThemeId,
  saveTimeMode,
  saveXmasCardYear,
  setAutoEnterFlag,
} from './storage.js';

export type SheetName =
  | 'arrange'
  | 'quiz'
  | 'decorate'
  | 'sign'
  | 'letter'
  | 'cabin'
  | 'cabinInside'
  | 'eggs'
  | 'card'
  | 'photoSave';

export type DecorateMode = 'ornament' | 'photo';

export interface OrnamentPlacement {
  readonly theta: number;
  readonly height: number;
  readonly radius: number;
}

export interface CardData {
  readonly icon: string;
  readonly text: string;
  readonly author: string;
  readonly badge?: string | undefined;
  readonly holidayBadge?: string | undefined;
  readonly meta?: string | undefined;
  readonly photoUrl?: string | undefined;
}

export interface EffectiveHolidayContext {
  readonly ready: boolean;
  readonly phase: FestivalPhase;
  readonly year: number;
  readonly isChristmasDay: boolean;
  readonly isPreview: boolean;
  readonly annualGiftClaimed: boolean;
}

export interface ToastData {
  readonly id: number;
  readonly text: string;
  readonly ms: number;
  readonly leadIcon: string;
}

// ---------- runtime handles (set once by main.tsx outside Preact) ----------
let activeScene: SceneFacade | null = null;
let activeMusic: MusicEngine | null = null;
let ornamentsEtag: string | null = null;
let lastKnownCount = 0;
let milestoneSeen = false;
let toastSeq = 0;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let hintTimer: ReturnType<typeof setTimeout> | null = null;
let hintSeq = 0;
let bubbleTimer: ReturnType<typeof setTimeout> | null = null;
let lastMascotIdx = -1;
let lastMascotAt = 0;
let lastCookieFortuneIdx: number | null = null;
let lastResidentLineIdx = -1;
let cabinOpenTimer: ReturnType<typeof setTimeout> | null = null;
let cabinFocusing = false;
let pushedPhotoHistory = false;
let autoResumeTimer: ReturnType<typeof setTimeout> | null = null;
let eggCelebrateTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribeMusicState: (() => void) | null = null;
let lastSyncedMoonDateKey: string | null = null;
let annualCardHandledThisSession = false;
let claimingAnnualGift = false;
let trainSseCooldown: TrainCooldownState = createTrainCooldownState();

const MASCOT_COOLDOWN_MS = 1200;

export function getEffectiveHolidayContext(): EffectiveHolidayContext {
  const me = visitorMe.value;
  if (!me) {
    const fallbackClock = getFestivalClock();
    return {
      ready: false,
      phase: 'off_season',
      year: fallbackClock.year,
      isChristmasDay: false,
      isPreview: false,
      annualGiftClaimed: false,
    };
  }
  if (clockSimActive.value) {
    const simClock = getFestivalClock();
    const isPreview = simClock.phase !== me.holiday.phase || simClock.year !== me.holiday.year;
    return {
      ready: true,
      phase: simClock.phase,
      year: simClock.year,
      isChristmasDay: simClock.phase === 'christmas_day',
      isPreview,
      annualGiftClaimed: isPreview ? previewGiftClaimed.value : me.holiday.annualGiftClaimed,
    };
  }
  return {
    ready: true,
    phase: me.holiday.phase,
    year: me.holiday.year,
    isChristmasDay: me.holiday.phase === 'christmas_day',
    isPreview: false,
    annualGiftClaimed: me.holiday.annualGiftClaimed,
  };
}

export function syncSceneClockState(force = false): void {
  const clock = getFestivalClock();
  activeScene?.setSantaHolidayWindow(clock.isHolidayWindow);
  activeScene?.setCampfireHolidayCup(clock.isHolidayWindow);
  const holiday = getEffectiveHolidayContext();
  activeScene?.setChristmasDayActive(
    holiday.ready && holiday.isChristmasDay,
    holiday.annualGiftClaimed,
  );
  if (holiday.ready && holiday.isChristmasDay) {
    maybeShowAnnualChristmasCard();
  }
  if (!force && lastSyncedMoonDateKey === clock.dateKey) return;
  lastSyncedMoonDateKey = clock.dateKey;
  activeScene?.setMoonDate(getNowMs());
  applyWeather({ instant: force });
}

export function bindRuntime(scene: SceneFacade | null, music: MusicEngine): void {
  unsubscribeMusicState?.();
  activeScene = scene;
  activeMusic = music;
  lastSyncedMoonDateKey = null;
  unsubscribeMusicState = music.onStateChange(syncMusicState);
  syncMusicState();
  if (scene) {
    quality.value = scene.quality;
    treeLightMode.value = scene.treeLightMode;
  }
  applyTimeOfDay({ instant: true });
  applyWeather({ instant: true });
  syncSceneClockState(true);
  syncSceneVoiceCapsule();
  syncSceneAnnualGingerbread();
}

export function isCabinFocusing(): boolean {
  return cabinFocusing || cabinOpenTimer !== null;
}

export function getScene(): SceneFacade | null {
  return activeScene;
}

export function getMusic(): MusicEngine | null {
  return activeMusic;
}

// ---------- signals ----------
export const entered = signal<boolean>(false);
export const sceneReady = signal<boolean>(false);
export const webglFailed = signal<boolean>(false);

export const ornamentsMap = signal<Map<string, PublicOrnament>>(new Map());
export const ornamentsLoaded = signal<boolean>(false);
export const ornamentCount = signal<number>(0);
export const letterCount = signal<number>(0);
export const visitorMe = signal<VisitorMeResponse | null>(null);
export const holidayStamps = signal<HolidayStampMap>(loadHolidayStamps());
export const metAnnualResidents = signal<Set<number>>(loadMetAnnualResidents());
export const previewGiftClaimed = signal<boolean>(false);

const initialTimeModePref = loadTimeMode();
const initialWeatherState = getEffectiveWeather();
export const themeId = signal<ThemeId>(loadThemeId());
export const timeMode = signal<TimeOfDayMode>(initialTimeModePref);
export const weatherMode = signal<WeatherMode>(initialWeatherState.mode);
export const weatherKind = signal<WeatherKind>(initialWeatherState.kind);
export const effectiveDayNight = signal<DayNightState>(
  getDayNightState(resolveEffectiveHour(initialTimeModePref, getAutoTimeHour())),
);
export const snowLevel = signal<SnowLevel>(loadSnowLevel());
export const quality = signal<QualityTier>('balanced');
export const treeLightMode = signal<TreeLightMode>(0);

export const activeSheet = signal<SheetName | null>(null);
export const cleanMode = signal<boolean>(false);
export const photoMode = signal<boolean>(false);
export const roastStage = signal<MarshmallowStage>('idle');
export const roastDoneness = signal<number>(0);
export const roastSmoking = signal<boolean>(false);
export const voicePlayerOpen = signal<boolean>(false);
export const voicePlaying = signal<boolean>(false);
export const voicePauseSignal = signal<number>(0);
export const foundEggs = signal<Set<string>>(loadFoundEggs());
export const eggPillPop = signal<number>(0);
export const boxUnlocked = signal<boolean>(loadBoxUnlocked());
export const milestoneCelebrated = signal<boolean>(loadMilestoneCelebrated());

export const toastState = signal<ToastData | null>(null);
export const cardData = signal<CardData | null>(null);
export const photoSaveUrl = signal<string | null>(null);

export const musicMuted = signal<boolean>(false);
export const musicPlaying = signal<boolean>(false);
export const musicAudible = signal<boolean>(false);
export const musicTrack = signal<TrackId>('snow');

export const hintText = signal<string>(HINT_BROWSE);
export const hintFaded = signal<boolean>(false);

export const decorateMode = signal<DecorateMode>('ornament');
export const selType = signal<StandardOrnamentType>('ball');
export const selColor = signal<OrnamentColor>('red');
export const selPhotoPreviewUrl = signal<string | null>(null);
export const selPhotoBlob = signal<Blob | null>(null);
export const selPhotoBytes = signal<number>(0);
export const placement = signal<OrnamentPlacement | null>(null);

export const mascotBubble = signal<string | null>(null);

export const cabinLetters = signal<readonly CabinLetter[]>([]);
export const cabinError = signal<string | null>(null);
export const cabinLoading = signal<boolean>(false);

// ---------- DOM / UX helpers ----------
export function blurTyping(): void {
  const active = document.activeElement;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    active.blur();
  }
}

export function uiTick(midi = 81, vel = 0.1): void {
  const music = activeMusic;
  if (music?.ctx && !music.muted && music.ctx.state === 'running') {
    music.bell(midi, music.ctx.currentTime, vel, 0.55);
  }
}

export function playHangSound(): void {
  const music = activeMusic;
  if (music?.ctx && !music.muted && music.ctx.state === 'running') {
    const t = music.ctx.currentTime;
    [84, 88, 91].forEach((n, i) => music.bell(n, t + i * 0.07, 0.14, 1.1));
  }
}

export function playBookPageTurn(direction: 'next' | 'prev' = 'next'): void {
  activeMusic?.playPageTurn(direction);
}

export function syncMusicState(): void {
  const music = activeMusic;
  if (!music) return;
  musicMuted.value = music.muted;
  musicPlaying.value = music.playing;
  musicAudible.value = music.isAudible();
  musicTrack.value = music.current;
  if (music.muted && voicePlaying.value) {
    pauseVoicePlayer();
  }
}

export function syncSceneVoiceCapsule(): void {
  const vc = visitorMe.value?.voiceCapsule;
  const visible = Boolean(vc && (vc.available || vc.locked));
  const unlocked = Boolean(vc?.available);
  if (!unlocked && voicePlayerOpen.value) {
    closeVoicePlayer({ silent: true });
  }
  activeScene?.setVoiceCapsuleState({
    visible,
    unlocked,
    playing: unlocked && voicePlaying.value,
  });
}

export function syncSceneAnnualGingerbread(): void {
  activeScene?.setAnnualGingerbread(visitorMe.value?.annualGingerbread ?? null);
}

export function recordAnnualResidentMet(
  year: number,
  options: { readonly persist?: boolean } = {},
): void {
  const current = metAnnualResidents.value;
  if (current.has(year)) return;
  const next = new Set(current);
  next.add(year);
  metAnnualResidents.value = next;
  if (options.persist !== false) {
    saveMetAnnualResidents(next);
  }
}

export function triggerGingerbreadBakeryFortune(): string {
  const picked = pickNextCookieFortune(lastCookieFortuneIdx);
  lastCookieFortuneIdx = picked.index;
  activeMusic?.playGingerbreadChime();
  showToast(`今日饼干签 · ${picked.text}`, 3600);
  return picked.text;
}

export function triggerGingerbreadResidentGreet(): string {
  const total = GINGERBREAD_RESIDENT_LINES.length;
  let idx = Math.floor(Math.random() * total);
  if (total > 1 && idx === lastResidentLineIdx) {
    idx = (idx + 1) % total;
  }
  lastResidentLineIdx = idx;
  const line = GINGERBREAD_RESIDENT_LINES[idx] ?? '';
  activeMusic?.playGingerbreadChime();
  if (line) showToast(line, 2400);
  return line;
}

export function openAnnualGingerbreadCard(): boolean {
  const item = visitorMe.value?.annualGingerbread;
  if (!item) return false;
  const scarfMeta = GINGERBREAD_SCARF_META.find((m) => m.key === item.scarfColor);
  const scarfLabel = scarfMeta?.label ?? '冬夜';
  const holiday = getEffectiveHolidayContext();
  recordAnnualResidentMet(item.year, { persist: !holiday.isPreview });
  activeMusic?.playGingerbreadChime();
  showCard({
    icon: 'sparkle',
    holidayBadge: `✦ ${item.year} 年度姜饼人`,
    badge: `${item.name} · ${scarfLabel}围巾`,
    text: item.blessing,
    author: `— ${item.year} 年的树脚小住客`,
    meta: '已收录进《雪夜异闻录》年度姜饼人附页',
  });
  return true;
}

export function openVoicePlayer(): boolean {
  const vc = visitorMe.value?.voiceCapsule;
  if (!vc?.available) return false;
  if (roastStage.value !== 'idle') cancelRoast({ silent: true });
  if (photoMode.value) exitPhotoMode();
  if (cleanMode.value) {
    cleanMode.value = false;
    document.body.classList.remove('clean');
  }
  if (activeSheet.value !== null || isCabinFocusing()) {
    closeSheet();
  }
  clearMascotBubble();
  voicePlayerOpen.value = true;
  syncSceneVoiceCapsule();
  uiTick(84, 0.08);
  return true;
}

export function pauseVoicePlayer(): void {
  voicePauseSignal.value += 1;
  if (voicePlaying.value) {
    voicePlaying.value = false;
    if (activeSheet.value === null) {
      activeMusic?.duck(false);
    }
    syncSceneVoiceCapsule();
  }
}

export function setVoicePlayingState(playing: boolean): void {
  voicePlaying.value = playing;
  if (playing) {
    activeMusic?.duck(true);
  } else if (activeSheet.value === null) {
    activeMusic?.duck(false);
  }
  syncSceneVoiceCapsule();
}

export function closeVoicePlayer(options: { readonly silent?: boolean } = {}): void {
  const wasOpen = voicePlayerOpen.value || voicePlaying.value;
  voicePlayerOpen.value = false;
  voicePlaying.value = false;
  voicePauseSignal.value += 1;
  if (activeSheet.value === null) {
    activeMusic?.duck(false);
  }
  syncSceneVoiceCapsule();
  if (wasOpen && !options.silent) {
    uiTick(76, 0.08);
  }
}

function pickToastLeadIcon(text: string): string {
  if (/信箱|信/.test(text)) return 'mail';
  if (/小屋|回家/.test(text)) return 'home';
  if (/装饰|挂|相框/.test(text)) return 'tree';
  if (/照片/.test(text)) return 'camera';
  if (/BGM|八音盒|音乐/.test(text)) return 'music';
  if (/烛光/.test(text)) return 'candle';
  if (/雪崩|雪/.test(text)) return 'snowflake';
  if (/流星|月亮/.test(text)) return 'moon';
  if (/星星|树顶/.test(text)) return 'star';
  return 'sparkle';
}

export function showToast(text: string, ms = 2600): void {
  toastSeq += 1;
  toastState.value = {
    id: toastSeq,
    text,
    ms,
    leadIcon: pickToastLeadIcon(text),
  };
  document.body.classList.add('toasting');
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastState.value = null;
    document.body.classList.remove('toasting');
  }, ms);
}

export function showHint(text: string, ms = 12000): void {
  hintText.value = text;
  hintFaded.value = false;
  if (hintTimer !== null) clearTimeout(hintTimer);
  const seq = ++hintSeq;
  if (ms > 0) {
    requestAnimationFrame(() => {
      if (seq !== hintSeq) return;
      hintTimer = setTimeout(() => {
        if (seq === hintSeq) hintFaded.value = true;
      }, ms);
    });
  }
}

export function scheduleAutoRotateResume(): void {
  if (autoResumeTimer !== null) clearTimeout(autoResumeTimer);
  if (photoMode.value) return;
  autoResumeTimer = setTimeout(() => {
    if (activeScene && activeSheet.value === null && !photoMode.value) {
      activeScene.setAutoRotate(true);
    }
  }, 6000);
}

export function clearAutoRotateTimer(): void {
  if (autoResumeTimer !== null) {
    clearTimeout(autoResumeTimer);
    autoResumeTimer = null;
  }
}

// ---------- easter eggs ----------
export function findEgg(key: string, toastText?: string): void {
  if (!EGG_KEYS.has(key)) return;
  const current = foundEggs.value;
  if (!current.has(key)) {
    const next = new Set(current);
    next.add(key);
    foundEggs.value = next;
    saveFoundEggs(next);
    eggPillPop.value += 1;
    activeMusic?.playEggChime(true);
    if (navigator.vibrate) navigator.vibrate([18, 40, 18]);
    const tail = `新彩蛋 ${next.size}/${EGG_TOTAL}`;
    showToast(toastText ? `${toastText}（${tail}）` : tail, 3200);
    if (next.size === EGG_TOTAL) {
      if (eggCelebrateTimer !== null) clearTimeout(eggCelebrateTimer);
      eggCelebrateTimer = setTimeout(() => {
        eggCelebrateTimer = null;
        showToast('彩蛋全收集！圣诞老人说你今年很乖', 4200);
        if (activeScene) {
          activeScene.fireworks();
          activeScene.rainbowWave();
        }
        activeMusic?.playEggChime(true);
      }, 2400);
    }
  } else if (toastText) {
    showToast(toastText);
    activeMusic?.playEggChime(false);
  }
}

export function unlockMusicBox(): void {
  if (!boxUnlocked.value) {
    boxUnlocked.value = true;
    saveBoxUnlocked();
    findEgg('musicbox', '解锁隐藏BGM「八音盒」');
  } else {
    showToast('八音盒为你而响');
  }
}

export function unlockHolidayStamp(
  key: HolidayStampKey,
  year: number,
  options: { readonly persist?: boolean } = {},
): void {
  const current = holidayStamps.value;
  if (current[key] === year) return;
  const next: HolidayStampMap = { ...current, [key]: year };
  holidayStamps.value = next;
  if (options.persist !== false) {
    saveHolidayStamps(next);
  }
}

export function maybeShowAnnualChristmasCard(): void {
  if (!entered.value || annualCardHandledThisSession || !ornamentsLoaded.value) return;
  if (activeSheet.value !== null || photoMode.value || cleanMode.value || isCabinFocusing()) {
    return;
  }
  const holiday = getEffectiveHolidayContext();
  if (!holiday.ready || !holiday.isChristmasDay) return;

  if (!holiday.isPreview && loadXmasCardYear() === holiday.year) {
    annualCardHandledThisSession = true;
    return;
  }

  annualCardHandledThisSession = true;
  if (!holiday.isPreview) {
    saveXmasCardYear(holiday.year);
  }
  unlockHolidayStamp('xmas_card', holiday.year, { persist: !holiday.isPreview });

  showCard({
    icon: 'star',
    holidayBadge: holiday.isPreview
      ? `✦ ${holiday.year} 年度圣诞卡 · 预览`
      : `✦ ${holiday.year} 年度圣诞卡`,
    badge: `${holiday.year} 年圣诞快乐`,
    text: `这棵树上已经挂了 ${ornamentCount.value} 件大家的装饰。愿今晚的暖光与冬雪，陪你度过平安喜乐的圣诞夜。`,
    author: '— Anson的圣诞树',
    meta: '已点亮圣诞限定印章 · 年度圣诞卡',
  });
}

export async function claimAnnualGiftAction(): Promise<void> {
  if (claimingAnnualGift) return;
  const holiday = getEffectiveHolidayContext();
  if (!holiday.ready || !holiday.isChristmasDay) return;

  if (holiday.annualGiftClaimed) {
    showToast('今年已经拆过圣诞限定礼盒啦');
    return;
  }

  claimingAnnualGift = true;
  try {
    const res = await claimAnnualGift(holiday.isPreview ? { preview: true } : {});
    if (res.preview) {
      previewGiftClaimed.value = true;
    } else if (visitorMe.value) {
      visitorMe.value = {
        ...visitorMe.value,
        holiday: {
          ...visitorMe.value.holiday,
          annualGiftClaimed: true,
          claimedRewardId: res.rewardId,
        },
      };
    }

    activeScene?.openAnnualGift();
    activeMusic?.playGiftChime();
    if (res.effect === 'golden_rain') activeScene?.goldenRain();
    else if (res.effect === 'fireworks') activeScene?.fireworks();
    else if (res.effect === 'rainbow_wave') activeScene?.rainbowWave();
    else activeScene?.pulseLights();

    unlockHolidayStamp('xmas_gift', res.year, { persist: !res.preview });
    showCard({
      icon: 'gift',
      holidayBadge: res.preview
        ? `✦ ${res.year} 年度限定礼盒 · 预览`
        : `✦ ${res.year} 年度限定礼盒`,
      badge: res.title,
      text: res.text,
      author: '— 树下的年度礼盒',
      meta: '已点亮圣诞限定印章 · 年度限定礼盒',
    });
  } catch (err) {
    if (err instanceof ApiError) {
      if (err.status === 409 || err.code === ERROR_CODES.ALREADY_CLAIMED) {
        if (visitorMe.value) {
          visitorMe.value = {
            ...visitorMe.value,
            holiday: {
              ...visitorMe.value.holiday,
              annualGiftClaimed: true,
              claimedRewardId: err.rewardId ?? visitorMe.value.holiday.claimedRewardId,
            },
          };
        }
        activeScene?.setChristmasDayActive(true, true);
        showToast(err.message || '今年已经拆过圣诞限定礼盒啦');
        return;
      }
      showToast(err.message || '年度限定礼盒暂未开放');
      return;
    }
    showToast('礼盒暂时没打开，稍后再试');
  } finally {
    claimingAnnualGift = false;
  }
}

function checkMilestone(count: number, initial: boolean): void {
  if (
    count >= 25 &&
    !milestoneCelebrated.value &&
    entered.value &&
    (lastKnownCount < 25 || initial || !milestoneSeen)
  ) {
    milestoneSeen = true;
    milestoneCelebrated.value = true;
    saveMilestoneCelebrated();
    if (activeScene) {
      activeScene.fireworks();
      activeScene.rainbowWave();
    }
    findEgg('milestone25', '第25个装饰达成！整棵树为你们庆祝');
  }
}

// ---------- theme / snow / quality / clean ----------
export function applyTheme(
  id: ThemeId,
  options: { instant?: boolean; silent?: boolean } = {},
): ThemeId {
  const theme = themeById(id);
  themeId.value = theme.id;
  saveThemeId(theme.id);
  applyThemeCss(theme);
  activeScene?.setTheme(theme.id, options.instant ? { instant: true } : undefined);
  if (!options.silent) uiTick(83, 0.12);
  return theme.id;
}

const TIME_MODE_LABELS: Readonly<Record<TimeOfDayMode, string>> = {
  auto: '自动',
  day: '白天',
  dusk: '傍晚',
  night: '夜晚',
};

export function applyTimeOfDay(options: { instant?: boolean } = {}): DayNightState {
  const mode = timeMode.value;
  const hour = resolveEffectiveHour(mode, getAutoTimeHour());
  const state = getDayNightState(hour);
  effectiveDayNight.value = state;
  activeScene?.setTimeOfDay({
    mode,
    hour,
    ...(options.instant !== undefined ? { instant: options.instant } : {}),
  });
  activeMusic?.setAmbientMultiplier(1 - state.calmFactor * 0.22);
  return state;
}

export function applyWeather(options: { instant?: boolean } = {}): WeatherKind {
  const next = getEffectiveWeather();
  weatherMode.value = next.mode;
  weatherKind.value = next.kind;
  activeScene?.setWeather({
    mode: next.mode,
    kind: next.kind,
    ...(options.instant !== undefined ? { instant: options.instant } : {}),
  });
  return next.kind;
}

export function setTimeMode(next: TimeOfDayMode): TimeOfDayMode {
  const safeMode: TimeOfDayMode = isValidTimeOfDayMode(next) ? next : 'auto';
  timeMode.value = safeMode;
  saveTimeMode(safeMode);
  applyTimeOfDay({ instant: false });
  uiTick(82, 0.08);
  showToast(`时段：${TIME_MODE_LABELS[safeMode]}`);
  return safeMode;
}

export function setSnowLevel(level: SnowLevel): SnowLevel {
  snowLevel.value = level;
  saveSnowLevel(level);
  activeScene?.setSnowLevel(level);
  return level;
}

export function switchQuality(next: QualityTier, options: { force?: boolean } = {}): void {
  if (!options.force && quality.value === next) return;
  saveQualityPref(next);
  setAutoEnterFlag();
  uiTick(79, 0.12);
  const url = new URL(location.href);
  url.searchParams.delete('quality');
  setTimeout(() => {
    location.href = url.toString();
  }, 180);
}

export function clearMascotBubble(): void {
  if (bubbleTimer !== null) {
    clearTimeout(bubbleTimer);
    bubbleTimer = null;
  }
  mascotBubble.value = null;
}

export function setCleanMode(on: boolean): void {
  if (on) {
    if (!entered.value) return;
    if (voicePlayerOpen.value) closeVoicePlayer({ silent: true });
    if (roastStage.value !== 'idle') cancelRoast({ silent: true });
    if (photoMode.value) exitPhotoMode();
    if (activeSheet.value !== null || isCabinFocusing()) closeSheet();
    clearMascotBubble();
    cleanMode.value = true;
    document.body.classList.add('clean');
    uiTick(84, 0.08);
  } else {
    if (!cleanMode.value) return;
    cleanMode.value = false;
    document.body.classList.remove('clean');
    uiTick(76, 0.08);
  }
}

// ---------- campfire marshmallow roasting (zero backend / zero persistence) ----------
export function syncRoastProgress(doneness: number, smoking: boolean): void {
  roastDoneness.value = doneness;
  roastSmoking.value = smoking;
}

export function startRoast(options: { readonly keepDoneness?: boolean } = {}): boolean {
  if (!entered.value || photoMode.value) return false;
  if (activeSheet.value !== null || isCabinFocusing()) return false;
  if (voicePlayerOpen.value) closeVoicePlayer({ silent: true });
  if (cleanMode.value) {
    cleanMode.value = false;
    document.body.classList.remove('clean');
  }
  clearMascotBubble();
  clearAutoRotateTimer();
  const ok = activeScene?.startRoastMarshmallow(options) ?? false;
  if (!ok) return false;
  roastStage.value = 'roasting';
  if (!options.keepDoneness) {
    roastDoneness.value = 0;
    roastSmoking.value = false;
  }
  document.body.classList.add('roasting');
  activeMusic?.playCampfireCrackle(false);
  uiTick(82, 0.08);
  return true;
}

export function updateRoastPointer(ndcX: number, ndcY: number, dragging: boolean): void {
  if (roastStage.value !== 'roasting') return;
  activeScene?.setRoastPointer(ndcX, ndcY, dragging);
}

export function finishRoast(): void {
  if (roastStage.value !== 'roasting') return;
  activeScene?.finishRoastHold();
  const snap = activeScene?.getDebugSnapshot();
  if (snap) {
    roastDoneness.value = snap.roastDoneness;
    roastSmoking.value = snap.roastSmoking;
  }
  roastStage.value = 'ready';
  uiTick(84, 0.08);
}

export function eatRoast(): void {
  if (roastStage.value === 'idle') return;
  const res = activeScene?.eatMarshmallow() ?? {
    doneness: roastDoneness.value,
    stage: 'raw',
  };
  roastStage.value = 'idle';
  roastDoneness.value = 0;
  roastSmoking.value = false;
  voicePlayerOpen.value = false;
  voicePlaying.value = false;
  document.body.classList.remove('roasting');
  activeMusic?.playMarshmallowEat();
  showToast(pickMarshmallowEatLine(res.doneness), 3000);
  scheduleAutoRotateResume();
}

export function cancelRoast(options: { readonly silent?: boolean } = {}): void {
  if (roastStage.value === 'idle') return;
  activeScene?.cancelRoastMarshmallow();
  roastStage.value = 'idle';
  roastDoneness.value = 0;
  roastSmoking.value = false;
  voicePlayerOpen.value = false;
  voicePlaying.value = false;
  document.body.classList.remove('roasting');
  if (!options.silent) {
    uiTick(76, 0.08);
    scheduleAutoRotateResume();
  }
}

function clearPhotoHistory(): void {
  if (!pushedPhotoHistory) return;
  pushedPhotoHistory = false;
  try {
    const state = history.state as { xtreePhotoMode?: boolean } | null;
    if (state?.xtreePhotoMode) {
      history.back();
    }
  } catch {
    // Ignore history API failures in restricted webviews
  }
}

export function enterPhotoMode(): void {
  if (!entered.value || photoMode.value) return;
  if (voicePlayerOpen.value) {
    closeVoicePlayer({ silent: true });
  }
  if (roastStage.value !== 'idle') {
    cancelRoast({ silent: true });
  }
  if (cleanMode.value) {
    cleanMode.value = false;
    document.body.classList.remove('clean');
  }
  clearMascotBubble();
  if (activeSheet.value !== null || isCabinFocusing()) {
    closeSheet();
  }
  clearAutoRotateTimer();
  activeScene?.setAutoRotate(false);
  photoMode.value = true;
  document.body.classList.add('photo-mode');
  if (!pushedPhotoHistory) {
    try {
      history.pushState({ xtreePhotoMode: true }, '', location.href);
      pushedPhotoHistory = true;
    } catch {
      // Ignore history API failures in restricted webviews
    }
  }
  uiTick(84, 0.08);
}

export function exitPhotoMode(options: { fromPopState?: boolean } = {}): void {
  const wasActive = photoMode.value;
  photoMode.value = false;
  document.body.classList.remove('photo-mode');

  if (activeSheet.value === 'photoSave' || photoSaveUrl.value !== null) {
    photoSaveUrl.value = null;
    if (activeSheet.value === 'photoSave') {
      activeSheet.value = null;
    }
  }

  if (options.fromPopState) {
    pushedPhotoHistory = false;
  } else {
    clearPhotoHistory();
  }

  if (!wasActive) return;

  activeMusic?.setDucked(false);
  showHint(HINT_BROWSE);
  scheduleAutoRotateResume();
  uiTick(76, 0.08);
}

// ---------- sheet lifecycle (single active sheet) ----------
export function openSheet(name: SheetName): void {
  blurTyping();
  clearMascotBubble();

  if (voicePlayerOpen.value) {
    closeVoicePlayer({ silent: true });
  }
  if (roastStage.value !== 'idle') {
    cancelRoast({ silent: true });
  }

  if (photoMode.value && name !== 'photoSave') {
    exitPhotoMode();
  }

  const wasCabinFocusing = isCabinFocusing();
  if (cabinOpenTimer !== null) {
    clearTimeout(cabinOpenTimer);
    cabinOpenTimer = null;
  }
  cabinFocusing = false;
  if (wasCabinFocusing && name !== 'cabin' && name !== 'cabinInside') {
    activeScene?.restoreOrbit();
  }

  const prev = activeSheet.value;
  if (prev === 'decorate' && name !== 'decorate' && name !== 'sign') {
    activeScene?.clearPreview();
    activeScene?.restoreDecorate();
    document.body.classList.remove('decorating');
  }
  if ((prev === 'cabin' || prev === 'cabinInside') && name !== 'cabin' && name !== 'cabinInside') {
    activeScene?.restoreOrbit();
  }

  if (name === 'decorate') {
    document.body.classList.add('decorating');
    activeScene?.setAutoRotate(false);
    activeScene?.frameDecorate();
    activeMusic?.setDucked(false);
    if (!placement.value) {
      placement.value = preselectSpot();
    }
    refreshScenePreview();
  } else if (name === 'sign' || name === 'quiz' || name === 'letter') {
    activeMusic?.setDucked(true);
  } else if (name === 'cabin') {
    cabinError.value = null;
    cabinFocusing = true;
    activeMusic?.setDucked(true);
    activeScene?.focusCabin();
    activeSheet.value = null;
    cabinOpenTimer = setTimeout(() => {
      cabinOpenTimer = null;
      cabinFocusing = false;
      activeSheet.value = 'cabin';
    }, 360);
    return;
  } else if (name === 'cabinInside') {
    activeMusic?.setDucked(true);
  } else if (name === 'eggs') {
    uiTick(79, 0.1);
  } else if (name === 'arrange') {
    syncMusicState();
    uiTick(81, 0.1);
  }

  activeSheet.value = name;
}

export function closeSheet(): void {
  blurTyping();
  const wasCabinFocusing = isCabinFocusing();
  if (cabinOpenTimer !== null) {
    clearTimeout(cabinOpenTimer);
    cabinOpenTimer = null;
  }
  cabinFocusing = false;

  const prev = activeSheet.value;
  if (prev === null) {
    if (wasCabinFocusing) {
      activeScene?.restoreOrbit();
      activeMusic?.setDucked(false);
      if (!photoMode.value && !cleanMode.value) {
        showHint(HINT_BROWSE);
        scheduleAutoRotateResume();
      }
    } else if (!photoMode.value) {
      activeScene?.restoreOrbit();
    }
    return;
  }

  if (prev === 'decorate' || prev === 'sign') {
    document.body.classList.remove('decorating');
    placement.value = null;
    activeScene?.clearPreview();
    activeScene?.restoreDecorate();
  }
  if (prev === 'cabin' || prev === 'cabinInside') {
    activeScene?.restoreOrbit();
    cabinError.value = null;
  }
  if (prev === 'card') {
    cardData.value = null;
  }
  if (prev === 'photoSave') {
    photoSaveUrl.value = null;
  }

  activeSheet.value = null;
  activeMusic?.setDucked(false);
  if (!photoMode.value) {
    showHint(HINT_BROWSE);
    scheduleAutoRotateResume();
  }
  uiTick(76, 0.08);
}

// ---------- decorate helpers ----------
export function refreshScenePreview(): void {
  const scene = activeScene;
  const spot = placement.value;
  if (!scene || !spot) return;
  if (decorateMode.value === 'photo') {
    const preview = selPhotoPreviewUrl.value;
    scene.setPreview('photo', selColor.value, spot.theta, spot.height, spot.radius, {
      ...(preview ? { photoUrl: preview } : {}),
    });
  } else {
    scene.setPreview(selType.value, selColor.value, spot.theta, spot.height, spot.radius);
  }
}

export function preselectSpot(): OrnamentPlacement {
  const tierMax = visitorMe.value?.maxTier?.maxHeight ?? 0.3;
  const maxH = Math.min(0.95, tierMax);
  const az = activeScene?.orbitAzimuth ?? 0.5;
  const facing = (((Math.PI / 2 - az) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const taken = [...ornamentsMap.value.values()];
  const portrait = window.innerWidth < 760 && window.innerHeight > window.innerWidth;
  const lo = portrait ? Math.min(0.3, Math.max(0.14, maxH - 0.01)) : 0.14;

  let fallback: OrnamentPlacement = { theta: facing, height: Math.min(maxH, lo), radius: 1.06 };
  for (let i = 0; i < 16; i++) {
    const theta = (facing + (Math.random() - 0.5) * 1.5 + Math.PI * 2) % (Math.PI * 2);
    const height = Math.max(lo, Math.min(maxH, lo + Math.random() * Math.max(0.01, maxH - lo)));
    const spot: OrnamentPlacement = { theta, height, radius: 1.06 };
    if (i === 0) fallback = spot;
    const crowded = taken.some((o) => {
      const dTheta = Math.abs(((o.theta - theta + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      return dTheta * 1.1 + Math.abs(o.height - height) * 3.2 < 0.3;
    });
    if (!crowded) return spot;
  }
  return fallback;
}

export function resetPhotoSelection(): void {
  selPhotoPreviewUrl.value = null;
  selPhotoBlob.value = null;
  selPhotoBytes.value = 0;
}

// ---------- ornaments & visitor state ----------
export function applyOrnamentsSnapshot(
  list: readonly PublicOrnament[],
  count: number,
  letters: number,
  initial: boolean,
): void {
  const next = new Map<string, PublicOrnament>();
  const scene = activeScene;
  const prevMap = ornamentsMap.value;
  for (const item of list) {
    next.set(item.id, item);
    if (scene && !prevMap.has(item.id)) {
      scene.addOrnament(item, { animate: !initial });
    }
  }
  if (scene) {
    for (const oldId of prevMap.keys()) {
      if (!next.has(oldId)) {
        scene.removeOrnament(oldId);
      }
    }
  }
  ornamentsMap.value = next;
  ornamentCount.value = count;
  letterCount.value = letters;
  checkMilestone(count, initial);
  lastKnownCount = count;
}

export function notifyTrainNewOrnament(): boolean {
  const res = tryConsumeTrainSseNotify(trainSseCooldown, Date.now());
  trainSseCooldown = res.state;
  if (!res.allowed) return false;

  const triggered = activeScene?.triggerTrainWhistle('distant') ?? false;
  if (triggered) {
    activeMusic?.playTrainWhistle('distant');
  }
  return triggered;
}

export function handleSseOrnamentCreated(ornament: PublicOrnament, count: number): void {
  const next = new Map(ornamentsMap.value);
  const isNew = !next.has(ornament.id);
  next.set(ornament.id, ornament);
  ornamentsMap.value = next;
  ornamentCount.value = count;
  if (isNew && activeScene) {
    activeScene.addOrnament(ornament, { animate: true });
    notifyTrainNewOrnament();
  }
  checkMilestone(count, false);
  lastKnownCount = count;
}

export function handleSseOrnamentDeleted(id: string, count: number): void {
  const next = new Map(ornamentsMap.value);
  next.delete(id);
  ornamentsMap.value = next;
  ornamentCount.value = count;
  activeScene?.removeOrnament(id);
  lastKnownCount = count;
}

export async function refreshOrnaments(initial = false, signal?: AbortSignal): Promise<void> {
  try {
    const result = await fetchOrnaments(initial ? null : ornamentsEtag, signal);
    ornamentsEtag = result.etag;
    if (result.notModified) return;
    applyOrnamentsSnapshot(
      result.data.ornaments,
      result.data.count,
      result.data.letterCount,
      initial,
    );
    ornamentsLoaded.value = true;
    maybeShowAnnualChristmasCard();
  } catch {
    // Keep last known snapshot when offline or aborted
  }
}

export async function refreshVisitorMe(signal?: AbortSignal): Promise<VisitorMeResponse | null> {
  try {
    const me = await fetchMe(signal);
    visitorMe.value = me;
    const sync = syncClockFromServer(me.serverNowMs, me.allowSimTime);
    if (sync.simChanged || timeMode.value === 'auto') {
      applyTimeOfDay({ instant: sync.simActivated || sync.simChanged });
    }
    if (sync.weatherChanged || sync.simChanged) {
      applyWeather({ instant: sync.simActivated || sync.weatherChanged });
    }
    syncSceneClockState(true);
    syncSceneVoiceCapsule();
    syncSceneAnnualGingerbread();
    return me;
  } catch {
    return null;
  }
}

const FULL_QUOTA_TOAST = `每个人最多挂 ${MAX_PER_DEVICE} 个装饰，你的已经挂满啦`;

export function openDecorateOrQuiz(): void {
  uiTick(84, 0.1);
  const handle = (me: VisitorMeResponse | null): void => {
    if (me && me.remainingQuota.ornaments <= 0) {
      showToast(FULL_QUOTA_TOAST);
      return;
    }
    if (!me?.canDecorate) {
      openSheet('quiz');
      void refreshVisitorMe().then((fresh) => {
        if (fresh && fresh.remainingQuota.ornaments <= 0 && activeSheet.value === 'quiz') {
          closeSheet();
          showToast(FULL_QUOTA_TOAST);
        }
      });
      return;
    }
    openSheet('decorate');
  };

  const cached = visitorMe.value;
  if (!cached) {
    void refreshVisitorMe().then(handle);
    return;
  }
  handle(cached);
}

// ---------- card & mascot ----------
export function showCard(data: CardData): void {
  const safePhoto = data.photoUrl && PHOTO_URL_RE.test(data.photoUrl) ? data.photoUrl : undefined;
  cardData.value = {
    ...data,
    ...(safePhoto ? { photoUrl: safePhoto } : {}),
  };
  openSheet('card');
}

export function triggerMascot(): boolean {
  const now = Date.now();
  if (now - lastMascotAt < MASCOT_COOLDOWN_MS) return false;
  lastMascotAt = now;

  const len = MASCOT_LINES.length;
  if (len === 0) return false;
  let idx = Math.floor(Math.random() * len);
  if (len > 1 && idx === lastMascotIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (len - 1))) % len;
  }
  lastMascotIdx = idx;
  const line = MASCOT_LINES[idx] ?? '';
  mascotBubble.value = line;
  if (bubbleTimer !== null) clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(() => {
    mascotBubble.value = null;
    bubbleTimer = null;
  }, 3200);
  uiTick(88, 0.16);
  return true;
}

// ---------- photo export ----------
export function photoSubtitle(): string {
  const clock = getFestivalClock();
  const bits: string[] = [];
  if (clock.phase === 'christmas_day') {
    bits.push('圣诞快乐');
  } else {
    bits.push(`距圣诞还有 ${clock.remaining.days} 天`);
  }
  bits.push(`${ornamentCount.value} 个装饰`);
  return bits.join(' · ');
}

export function needsPhotoSavePopup(): boolean {
  const ua = navigator.userAgent || '';
  const isWeChat = /MicroMessenger/i.test(ua);
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  return isWeChat || isIOS;
}

export function savePhoto(): string | null {
  const scene = activeScene;
  if (!scene) return null;
  const theme = themeById(themeId.value);
  const url = scene.capturePhoto({ title: 'Anson的圣诞树', subtitle: photoSubtitle() });
  if (!url) return null;

  if (needsPhotoSavePopup()) {
    photoSaveUrl.value = url;
    openSheet('photoSave');
    showToast('长按图片即可保存', 2600);
    uiTick(88, 0.14);
    return url;
  }

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Anson的圣诞树-${theme.name}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  showToast('照片已保存', 2400);
  uiTick(88, 0.14);
  return url;
}

export function resetAllTimers(): void {
  if (toastTimer !== null) clearTimeout(toastTimer);
  if (hintTimer !== null) clearTimeout(hintTimer);
  if (bubbleTimer !== null) clearTimeout(bubbleTimer);
  if (cabinOpenTimer !== null) clearTimeout(cabinOpenTimer);
  if (autoResumeTimer !== null) clearTimeout(autoResumeTimer);
  if (eggCelebrateTimer !== null) clearTimeout(eggCelebrateTimer);
  unsubscribeMusicState?.();
  unsubscribeMusicState = null;
  toastTimer = null;
  hintTimer = null;
  bubbleTimer = null;
  cabinOpenTimer = null;
  cabinFocusing = false;
  pushedPhotoHistory = false;
  autoResumeTimer = null;
  eggCelebrateTimer = null;
  annualCardHandledThisSession = false;
  claimingAnnualGift = false;
  trainSseCooldown = createTrainCooldownState();
  roastStage.value = 'idle';
  roastDoneness.value = 0;
  roastSmoking.value = false;
  voicePlayerOpen.value = false;
  voicePlaying.value = false;
  if (typeof document !== 'undefined') {
    document.body.classList.remove('roasting');
  }
}
