import { EGG_TOTAL } from '@anson-tree/shared';
import { useEffect, useRef, useState } from 'preact/hooks';
import { festivalClock } from '../core/clock.js';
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
  musicAudible,
  musicMuted,
  openDecorateOrQuiz,
  openSheet,
  ornamentCount,
  photoMode,
  roastStage,
  setCleanMode,
  showToast,
  syncMusicState,
  unlockMusicBox,
  voicePlayerOpen,
} from '../core/store.js';
import { Icon } from '../ui/Icons.js';

interface HudOverlayProps {
  readonly onShakeEgg: (msg: string) => void;
}

export function HudOverlay({ onShakeEgg }: HudOverlayProps) {
  const [offSeasonExpanded, setOffSeasonExpanded] = useState(false);
  const titleTapsRef = useRef(0);
  const titleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cdTapsRef = useRef(0);
  const cdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preBurstExpandedRef = useRef(false);
  const musicTapsRef = useRef(0);
  const musicTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clock = festivalClock.value;

  useEffect(() => {
    if (clock.phase !== 'off_season') {
      setOffSeasonExpanded(false);
    }
  }, [clock.phase]);

  useEffect(() => {
    return () => {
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
  const voiceOpen = voicePlayerOpen.value;
  const inPhoto = photoMode.value || roastStage.value !== 'idle';
  const isMuted = musicMuted.value || !musicAudible.value;
  const popKey = eggPillPop.value;
  const photoHiddenCls = inPhoto ? 'is-photo-hidden' : '';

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

  const isOffSeason = clock.phase === 'off_season';

  const handleCountdownTap = () => {
    if (cdTapsRef.current === 0) {
      preBurstExpandedRef.current = offSeasonExpanded;
    }
    cdTapsRef.current += 1;
    if (cdTimerRef.current) clearTimeout(cdTimerRef.current);
    cdTimerRef.current = setTimeout(() => {
      cdTapsRef.current = 0;
    }, 1200);
    if (cdTapsRef.current >= 3) {
      cdTapsRef.current = 0;
      if (isOffSeason) {
        setOffSeasonExpanded(preBurstExpandedRef.current);
      }
      onShakeEgg('雪崩啦！树上的雪都掉下来了');
      return;
    }
    if (isOffSeason) {
      setOffSeasonExpanded((prev) => !prev);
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

    if (music.muted || !music.playing || (music.ctx && music.ctx.state !== 'running')) {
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

    music.setMuted(true);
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
      <header id="topbar" class={photoHiddenCls || undefined}>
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
            class={isMuted ? 'icon-btn muted' : 'icon-btn'}
            type="button"
            aria-label={isMuted ? '打开音乐' : '静音'}
            aria-pressed={!isMuted}
            title={isMuted ? '点一下打开音乐' : '音乐开着，点一下静音'}
            onClick={handleMusicTap}
          >
            <Icon name={isMuted ? 'music-off' : 'music'} />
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
          class={
            isOffSeason
              ? offSeasonExpanded
                ? 'countdown is-expandable is-expanded'
                : 'countdown is-expandable'
              : 'countdown'
          }
          role={isOffSeason ? 'button' : undefined}
          tabIndex={isOffSeason ? 0 : undefined}
          aria-expanded={isOffSeason ? offSeasonExpanded : undefined}
          aria-label={
            isOffSeason ? (offSeasonExpanded ? '收起倒计时' : '展开完整倒计时') : undefined
          }
          data-phase={clock.phase}
          onClick={handleCountdownTap}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleCountdownTap();
            }
          }}
        >
          {clock.phase === 'christmas_day' ? (
            <b>圣诞快乐</b>
          ) : clock.phase === 'christmas_eve' ? (
            <>
              平安夜 · 距零点还有 <b>{clock.remaining.hours}</b> 时 <b>{clock.remaining.minutes}</b>{' '}
              分 <b>{clock.remaining.seconds}</b> 秒
            </>
          ) : clock.phase === 'december_countdown' ? (
            <>
              距圣诞还有 <b>{clock.remaining.days}</b> 天 <b>{clock.remaining.hours}</b> 时{' '}
              <b>{clock.remaining.minutes}</b> 分 <b>{clock.remaining.seconds}</b> 秒
            </>
          ) : offSeasonExpanded ? (
            <>
              距 <b>{clock.targetYear}</b> 圣诞还有 <b>{clock.remaining.days}</b> 天{' '}
              <b>{clock.remaining.hours}</b> 时 <b>{clock.remaining.minutes}</b> 分{' '}
              <b>{clock.remaining.seconds}</b> 秒
              <span class="countdown-caret" aria-hidden="true" />
            </>
          ) : (
            <>
              距下一次亮灯还有 <b>{clock.remaining.days}</b> 天
              <span class="countdown-caret" aria-hidden="true" />
            </>
          )}
        </div>
      </header>

      {!sheetOpen && !voiceOpen ? (
        <>
          <div
            id="hint"
            class={[
              hintFaded.value || Boolean(mascotBubble.value) ? 'is-faded' : '',
              photoHiddenCls,
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {hintText.value}
          </div>

          <div id="statusbar" class={photoHiddenCls || undefined}>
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

          {!inPhoto && mascotBubble.value ? (
            <output id="mascotBubble" class="bubble">
              {mascotBubble.value}
            </output>
          ) : null}

          <div id="actionBar" class={photoHiddenCls || undefined}>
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
