import { publicOrnamentsResponseSchema } from '@anson-tree/shared';
import { render } from 'preact';
import { MusicEngine } from './audio/music.js';
import { mountScene } from './scene/facade.js';
import type { SceneFacade, SnowLevel, ThemeId } from './scene/types.js';
import { DEFAULT_THEME, THEME_IDS, applyThemeCss, themeById } from './theme/themes.js';
import './styles/app.css';

declare global {
  interface Window {
    __xtree?: {
      readonly scene: SceneFacade | null;
      readonly music: MusicEngine;
      readonly theme: ThemeId;
    };
  }
}

function loadSavedTheme(): ThemeId {
  try {
    const raw = localStorage.getItem('xtree-theme');
    if (raw && THEME_IDS.includes(raw as ThemeId)) {
      return raw as ThemeId;
    }
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_THEME.id;
}

function loadSavedSnowLevel(): SnowLevel {
  try {
    const raw = Number.parseInt(localStorage.getItem('xtree-snow') ?? '', 10);
    if (raw === 0 || raw === 1 || raw === 2) {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return 2;
}

const lifecycleAbort = new AbortController();
const initialTheme = loadSavedTheme();
const initialSnow = loadSavedSnowLevel();
applyThemeCss(themeById(initialTheme));

const music = new MusicEngine();
const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
let scene: SceneFacade | null = null;

if (canvas) {
  try {
    scene = mountScene(canvas, {
      theme: initialTheme,
      snowLevel: initialSnow,
    });
  } catch (err) {
    console.error('WebGL init failed', err);
  }
}

window.__xtree = {
  get scene() {
    return scene;
  },
  music,
  get theme() {
    return scene?.themeId ?? initialTheme;
  },
};

if (scene) {
  const activeScene = scene;
  void fetch('/api/ornaments', {
    credentials: 'same-origin',
    signal: lifecycleAbort.signal,
  })
    .then(async (res) => {
      if (!res.ok) return;
      const json: unknown = await res.json();
      const parsed = publicOrnamentsResponseSchema.safeParse(json);
      if (parsed.success && !activeScene.disposed) {
        activeScene.setOrnaments(
          parsed.data.ornaments.map((item) => ({
            id: item.id,
            type: item.type,
            color: item.color,
            theta: item.theta,
            height: item.height,
            radius: item.radius,
            anonymous: item.anonymous,
            name: item.name,
            score: item.score,
            system: item.system,
            createdAt: item.createdAt,
            ...(item.blessing !== undefined ? { blessing: item.blessing } : {}),
            ...(item.photoUrl !== undefined ? { photoUrl: item.photoUrl } : {}),
          })),
        );
      }
    })
    .catch(() => {
      // Ignore abort / transient offline fetch on initial boot
    });
}

function cleanup(): void {
  lifecycleAbort.abort();
  scene?.dispose();
  music.dispose();
}

window.addEventListener('pagehide', cleanup, { once: true, signal: lifecycleAbort.signal });
window.addEventListener('beforeunload', cleanup, { once: true, signal: lifecycleAbort.signal });

// Minimal Preact shell kept strictly outside #scene-host (full UI arrives in V2-P3b).
const appRoot = document.getElementById('app');
if (appRoot) {
  render(null, appRoot);
}
