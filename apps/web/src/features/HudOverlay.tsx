import { EGG_TOTAL } from '@anson-tree/shared';
import { useEffect, useRef, useState } from 'preact/hooks';
import { XMAS_TIMESTAMP } from '../core/constants.js';
import {
  activeSheet,
  cleanMode,
  closeSheet,
  eggPillPop,
  entered,
  findEgg,
  foundEggs,
  getMusic,
  getScene,
  hintFaded,
  hintText,
  letterCount,
  mascotBubble,
  mascotHopping,
  musicAudible,
  openDecorateOrQuiz,
  openSheet,
  ornamentCount,
  setCleanMode,
  showToast,
  syncMusicState,
  triggerMascot,
  unlockMusicBox,
} from '../core/store.js';
import { Icon } from '../ui/Icons.js';

interface HudOverlayProps {
  readonly onShakeEgg: (msg: string) => void;
}

interface CountdownParts {
  readonly done: boolean;
  readonly d: number;
  readonly h: number;
  readonly m: number;
  readonly s: number;
}

function computeCountdown(): CountdownParts {
  const diff = XMAS_TIMESTAMP - Date.now();
  if (diff <= 0) {
    return { done: true, d: 0, h: 0, m: 0, s: 0 };
  }
  return {
    done: false,
    d: Math.floor(diff / 86400000),
    h: Math.floor(diff / 3600000) % 24,
    m: Math.floor(diff / 60000) % 60,
    s: Math.floor(diff / 1000) % 60,
  };
}

export function HudOverlay({ onShakeEgg }: HudOverlayProps) {
  const [countdown, setCountdown] = useState<CountdownParts>(computeCountdown);
  const titleTapsRef = useRef(0);
  const titleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cdTapsRef = useRef(0);
  const cdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const musicTapsRef = useRef(0);
  const musicTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setCountdown(computeCountdown()), 1000);
    return () => {
      clearInterval(timer);
      if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
      if (cdTimerRef.current) clearTimeout(cdTimerRef.current);
      if (musicTimerRef.current) clearTimeout(musicTimerRef.current);
    };
  }, []);

  if (!entered.value) return null;

  if (cleanMode.value) {
    return (
      <button
        id="cleanExit"
        type="button"
        aria-label="显示界面"
        onClick={() => setCleanMode(false)}
      >
        <Icon name="eye" />
        <span>显示界面</span>
      </button>
    );
  }

  const sheetOpen = activeSheet.value !== null;
  const audible = musicAudible.value;
  const popKey = eggPillPop.value;

  const handleTitleTap = () => {
    const scene = getScene();
    if (!scene) return;
    titleTapsRef.current += 1;
    if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
    titleTimerRef.current = setTimeout(() => {
      titleTapsRef.current = 0;
    }, 2400);
    if (titleTapsRef.current >= 5) {
      titleTapsRef.current = 0;
      scene.goldenRain();
      findEgg('merry', 'Merry Christmas！金币雨来啦');
      if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
    }
  };

  const handleCountdownTap = () => {
    cdTapsRef.current += 1;
    if (cdTimerRef.current) clearTimeout(cdTimerRef.current);
    cdTimerRef.current = setTimeout(() => {
      cdTapsRef.current = 0;
    }, 1800);
    if (cdTapsRef.current >= 3) {
      cdTapsRef.current = 0;
      onShakeEgg('雪崩啦！树上的雪都掉下来了');
    }
  };

  const handleMusicTap = () => {
    const music = getMusic();
    if (!music) return;

    musicTapsRef.current += 1;
    if (musicTimerRef.current) clearTimeout(musicTimerRef.current);
    musicTimerRef.current = setTimeout(() => {
      musicTapsRef.current = 0;
    }, 1600);

    if (musicTapsRef.current >= 5) {
      musicTapsRef.current = 0;
      unlockMusicBox();
      music.setMuted(false);
      music.switchTrack('box');
      void music.ensurePlaying().then(syncMusicState);
      syncMusicState();
      return;
    }

    if (!music.playing || (music.ctx && music.ctx.state !== 'running')) {
      music.setMuted(false);
      void music.ensurePlaying().then(() => {
        syncMusicState();
        if (!music.isAudible()) {
          showToast('点一下屏幕任意处，音乐就会响起来');
        }
      });
      syncMusicState();
      return;
    }

    music.setMuted(!music.muted);
    syncMusicState();
  };

  const handleArrangeTap = () => {
    if (activeSheet.value === 'arrange') {
      closeSheet();
      return;
    }
    openSheet('arrange');
  };

  return (
    <>
      <header id="topbar">
        <div class="title-block">
          <h1
            onClick={handleTitleTap}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') handleTitleTap();
            }}
          >
            Anson的圣诞树
          </h1>
        </div>
        <div class="top-actions">
          <button
            id="musicBtn"
            class={audible ? 'icon-btn' : 'icon-btn muted'}
            type="button"
            aria-label={audible ? '静音' : '打开音乐'}
            title={audible ? '音乐开着，点一下静音' : '点一下打开音乐'}
            onClick={handleMusicTap}
          >
            <Icon name={audible ? 'music' : 'music-off'} />
          </button>
          <button
            id="arrangeBtn"
            class="icon-btn wide"
            type="button"
            aria-label="布置"
            title="布置"
            onClick={handleArrangeTap}
          >
            <Icon name="sliders" />
            <span class="btn-txt">布置</span>
          </button>
        </div>
        <div
          id="countdown"
          class="countdown"
          onClick={handleCountdownTap}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') handleCountdownTap();
          }}
        >
          {countdown.done ? (
            <b>圣诞快乐！</b>
          ) : (
            <>
              距圣诞还有 <b>{countdown.d}</b> 天 <b>{countdown.h}</b> 时 <b>{countdown.m}</b> 分{' '}
              <b>{countdown.s}</b> 秒
            </>
          )}
        </div>
      </header>

      {!sheetOpen ? (
        <>
          <div id="hint" class={hintFaded.value ? 'is-faded' : ''}>
            {hintText.value}
          </div>

          <div id="statusbar">
            <span class="stat" title="树上的装饰">
              <Icon name="ball" />
              <b id="ornamentCount">{ornamentCount.value}</b>
              <span class="stat-label">装饰</span>
            </span>
            <span class="stat" title="信箱里的信">
              <Icon name="mail" />
              <b id="letterCount">{letterCount.value}</b>
              <span class="stat-label">信件</span>
            </span>
            <button
              key={popKey}
              id="eggPill"
              class={popKey > 0 ? 'stat stat-btn pop' : 'stat stat-btn'}
              type="button"
              title="彩蛋图鉴"
              aria-label="彩蛋图鉴"
              onClick={() => openSheet('eggs')}
            >
              <Icon name="sparkle" />
              <b id="eggCounter">
                {foundEggs.value.size}/{EGG_TOTAL}
              </b>
              <span class="stat-label">彩蛋</span>
            </button>
          </div>

          <button
            id="mascot"
            class={mascotHopping.value ? 'hop' : ''}
            type="button"
            aria-label="圣诞小人"
            onClick={triggerMascot}
          >
            <MascotSvg />
          </button>
          {mascotBubble.value ? (
            <output id="mascotBubble" class="bubble">
              {mascotBubble.value}
            </output>
          ) : null}

          <div id="actionBar">
            <button
              id="letterBtn"
              class="btn btn-ghost floating-btn"
              type="button"
              onClick={() => openSheet('letter')}
            >
              <Icon name="mail" />
              <span>写信</span>
            </button>
            <button
              id="cabinBtn"
              class="btn btn-ghost floating-btn"
              type="button"
              onClick={() => openSheet('cabin')}
            >
              <Icon name="home" />
              <span>进小屋</span>
            </button>
            <button
              id="decorateBtn"
              class="btn btn-primary floating-btn"
              type="button"
              onClick={openDecorateOrQuiz}
            >
              <Icon name="sparkle" />
              <span>挂装饰</span>
            </button>
          </div>
        </>
      ) : null}
    </>
  );
}

function MascotSvg() {
  return (
    <svg class="mascot-svg" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <radialGradient id="mFace" cx="38%" cy="32%" r="70%">
          <stop offset="0" stop-color="#fff0a8" />
          <stop offset="0.6" stop-color="#f8cd4e" />
          <stop offset="1" stop-color="#e2a92e" />
        </radialGradient>
        <linearGradient id="mHat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#e2474f" />
          <stop offset="1" stop-color="#b3202c" />
        </linearGradient>
      </defs>
      <path d="M13 27C15 14 24 6 34 6c5 0 8 2 10 5-6-1-10 1-13 5-3 3-4 7-4 11z" fill="url(#mHat)" />
      <path
        d="M42 12c5 0 8 3 8 7s-3 5-6 5"
        fill="none"
        stroke="#c62c38"
        stroke-width="6"
        stroke-linecap="round"
      />
      <circle cx="49" cy="24" r="5.2" fill="#fff" />
      <rect x="10" y="24" width="44" height="10" rx="5" fill="#fff" />
      <ellipse cx="32" cy="43" rx="19.5" ry="17.5" fill="url(#mFace)" />
      <ellipse cx="25" cy="41" rx="2.7" ry="3.5" fill="#3a2a0a" />
      <ellipse cx="39" cy="41" rx="2.7" ry="3.5" fill="#3a2a0a" />
      <circle cx="26" cy="39.8" r="0.9" fill="#fff" />
      <circle cx="40" cy="39.8" r="0.9" fill="#fff" />
      <path
        d="M25.5 49.5q6.5 5.5 13 0"
        fill="none"
        stroke="#8a5a12"
        stroke-width="2.4"
        stroke-linecap="round"
      />
      <ellipse cx="19.5" cy="47.5" rx="4" ry="2.6" fill="#ff8f8f" opacity=".6" />
      <ellipse cx="44.5" cy="47.5" rx="4" ry="2.6" fill="#ff8f8f" opacity=".6" />
      <path d="M14.5 55.5q17.5 6 35 0v4.5q-17.5 6-35 0z" fill="#c42b37" />
    </svg>
  );
}
