import { resolveEffectiveHour } from '@anson-tree/shared';
import { render } from 'preact';
import { MusicEngine } from './audio/music.js';
import {
  type ClockSnapshot,
  getAutoTimeHour,
  getClockSnapshot,
  getEffectiveWeather,
  getFestivalClock,
  getNowMs,
  startClockSync,
} from './core/clock.js';
import { HINT_BROWSE } from './core/constants.js';
import { attachSceneInteractions } from './core/interactions.js';
import { startRealtimeSync } from './core/sse.js';
import { consumeAutoEnterFlag, loadSnowLevel, loadThemeId, loadTimeMode } from './core/storage.js';
import {
  activeSheet,
  applyTimeOfDay,
  bindRuntime,
  cleanMode,
  entered,
  handleSseOrnamentCreated,
  handleSseOrnamentDeleted,
  letterCount,
  maybeShowAnnualChristmasCard,
  photoMode,
  refreshOrnaments,
  refreshVisitorMe,
  resetAllTimers,
  sceneReady,
  showHint,
  switchQuality,
  syncMusicState,
  syncRoastProgress,
  syncSceneClockState,
  themeId,
  timeMode,
  webglFailed,
} from './core/store.js';
import { App } from './features/App.js';
import { mountScene } from './scene/facade.js';
import type { QualityTier, SceneFacade, ThemeId } from './scene/types.js';
import { THEME_IDS, applyThemeCss, themeById } from './theme/themes.js';
import './styles/app.css';

declare global {
  interface Window {
    __xtree?: {
      readonly scene: SceneFacade | null;
      readonly music: MusicEngine;
      readonly THEMES: readonly ThemeId[];
      readonly theme: ThemeId;
      readonly getClockSnapshot: () => ClockSnapshot;
    };
  }
}

const lifecycleAbort = new AbortController();
const initialTheme = loadThemeId();
const initialSnow = loadSnowLevel();
const initialTimeMode = loadTimeMode();
const initialHour = resolveEffectiveHour(initialTimeMode, getAutoTimeHour());
const initialWeather = getEffectiveWeather();
applyThemeCss(themeById(initialTheme));

const music = new MusicEngine();
const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
let scene: SceneFacade | null = null;

// Deferred quality step-down: never reload mid-interaction while panels/clean view are open.
const handleLowFps = (cur: QualityTier): void => {
  const order: readonly QualityTier[] = ['high', 'balanced', 'saver'];
  const i = order.indexOf(cur);
  if (i < 0 || i >= order.length - 1) return;
  const next = order[i + 1];
  if (!next) return;
  const attempt = (): void => {
    if (lifecycleAbort.signal.aborted) return;
    if (activeSheet.value !== null || cleanMode.value || photoMode.value) {
      setTimeout(attempt, 1500);
      return;
    }
    switchQuality(next, { force: true });
  };
  attempt();
};

if (canvas) {
  try {
    scene = mountScene(canvas, {
      theme: initialTheme,
      snowLevel: initialSnow,
      timeMode: initialTimeMode,
      hour: initialHour,
      weatherMode: initialWeather.mode,
      weatherKind: initialWeather.kind,
      moonDateMs: getNowMs(),
      isHolidayWindow: getFestivalClock().isHolidayWindow,
      startEntryMode: true,
      onLowFps: handleLowFps,
      onRoastProgress: syncRoastProgress,
      onSantaEvent: (ev) => {
        if (ev.type === 'herald') {
          music.playSleighBells(ev.mode === 'holiday' ? 0.8 : 0.65, 'herald');
        } else if (ev.type === 'pass' || ev.type === 'treetop-pulse') {
          music.playSleighBells(ev.mode === 'holiday' ? 1.0 : 0.85, 'pass');
        } else if (ev.type === 'depart') {
          music.playSleighBells(0.55, 'depart');
        }
      },
    });
  } catch (err) {
    console.error('WebGL init failed', err);
    webglFailed.value = true;
  }
}

bindRuntime(scene, music);
startClockSync(lifecycleAbort.signal, () => {
  syncSceneClockState(false);
  if (timeMode.value === 'auto') {
    applyTimeOfDay({ instant: false });
  }
});

let triggerShakeEgg: (msg: string) => void = () => {};

if (canvas && scene) {
  const hooks = attachSceneInteractions(canvas, scene, music, lifecycleAbort.signal);
  triggerShakeEgg = hooks.triggerShakeEgg;
}

// Poll scene.ready once shaders compile & first frame paints
if (scene) {
  const activeScene = scene;
  const waitReady = (): void => {
    if (lifecycleAbort.signal.aborted || activeScene.disposed) return;
    if (activeScene.ready) {
      sceneReady.value = true;
      return;
    }
    requestAnimationFrame(waitReady);
  };
  requestAnimationFrame(waitReady);
}

const doEnter = (): void => {
  if (entered.value) return;
  entered.value = true;

  // Request iOS DeviceMotion permission synchronously inside tap gesture
  const dm = DeviceMotionEvent as unknown as {
    requestPermission?: () => Promise<PermissionState>;
  };
  if (typeof dm?.requestPermission === 'function') {
    void dm.requestPermission().catch(() => {});
  }

  scene?.endEntryMode();
  showHint(HINT_BROWSE);
  void music.start('snow').then(syncMusicState);
  syncMusicState();
  maybeShowAnnualChristmasCard();
};

// Skip entry screen after a quality-tier reload
if (consumeAutoEnterFlag()) {
  doEnter();
}

// Resume audio on subsequent user touches if iOS/WeChat suspended AudioContext
for (const evt of ['pointerdown', 'touchend'] as const) {
  window.addEventListener(
    evt,
    () => {
      if (
        !entered.value ||
        document.visibilityState !== 'visible' ||
        music.muted ||
        music.isAudible()
      ) {
        return;
      }
      void music.ensurePlaying().then(syncMusicState);
    },
    { passive: true, signal: lifecycleAbort.signal },
  );
}

window.__xtree = {
  get scene() {
    return scene;
  },
  music,
  THEMES: THEME_IDS,
  get theme() {
    return themeId.value;
  },
  getClockSnapshot,
};

// Initial snapshot + visitor capability flags (cookie-backed)
void refreshOrnaments(true, lifecycleAbort.signal);
void refreshVisitorMe(lifecycleAbort.signal);

// SSE real-time incremental sync with visibilitychange ETag refresh & 15s polling fallback
startRealtimeSync(
  {
    onSnapshot: () => refreshOrnaments(false, lifecycleAbort.signal),
    onEvent: (payload) => {
      if (payload.type === 'ornament:created') {
        handleSseOrnamentCreated(payload.ornament, payload.count);
      } else if (payload.type === 'ornament:deleted') {
        handleSseOrnamentDeleted(payload.id, payload.count);
      } else if (payload.type === 'letter:created' || payload.type === 'letter:deleted') {
        letterCount.value = payload.count;
      } else if (payload.type === 'voice:updated' || payload.type === 'gingerbread:updated') {
        void refreshVisitorMe(lifecycleAbort.signal);
      }
    },
  },
  lifecycleAbort.signal,
);

const cleanup = (): void => {
  lifecycleAbort.abort();
  resetAllTimers();
  scene?.dispose();
  music.dispose();
};

const handlePageHide = (e: PageTransitionEvent): void => {
  if (e.persisted) return;
  cleanup();
};

const handlePageShow = (e: PageTransitionEvent): void => {
  if (e.persisted) {
    scene?.resize();
  }
};

window.addEventListener('pagehide', handlePageHide, { signal: lifecycleAbort.signal });
window.addEventListener('pageshow', handlePageShow, { signal: lifecycleAbort.signal });
window.addEventListener('beforeunload', cleanup, { once: true, signal: lifecycleAbort.signal });

const appRoot = document.getElementById('app');
if (appRoot) {
  render(<App onEnter={doEnter} onShakeEgg={(msg) => triggerShakeEgg(msg)} />, appRoot);
}
