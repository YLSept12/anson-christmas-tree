import type { MusicEngine } from '../audio/music.js';
import type { SceneFacade, ScenePickResult, TreeLightMode } from '../scene/types.js';
import { getFestivalClock } from './clock.js';
import {
  KEYWORD_EGGS,
  ORNAMENT_COLOR_META,
  ORNAMENT_TYPE_META,
  TIER_LABELS_BY_SCORE,
} from './constants.js';
import { attachCanvasGestures } from './gestures.js';
import {
  activeSheet,
  cancelRoast,
  claimAnnualGiftAction,
  cleanMode,
  clearAutoRotateTimer,
  closeSheet,
  closeVoicePlayer,
  eggPreviewKey,
  entered,
  exitPhotoMode,
  findEgg,
  finishRoast,
  getEffectiveHolidayContext,
  isCabinFocusing,
  openAnnualGingerbreadCard,
  openSheet,
  openVoicePlayer,
  ornamentsMap,
  photoMode,
  placement,
  refreshScenePreview,
  roastStage,
  scheduleAutoRotateResume,
  setCleanMode,
  showCard,
  showToast,
  startRoast,
  treeLightMode,
  triggerGingerbreadBakeryFortune,
  triggerGingerbreadResidentGreet,
  triggerMascot,
  uiTick,
  unlockHolidayStamp,
  updateRoastPointer,
  visitorMe,
  voicePlayerOpen,
} from './store.js';

export function formatBeijingTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return parts.replace(/\//g, '月').replace(' ', '日 ');
}

export function openOrnamentCard(id: string): void {
  const ornament = ornamentsMap.value.get(id);
  if (!ornament) return;

  const who = ornament.anonymous || !ornament.name ? '一位神秘朋友' : ornament.name;
  const isPhoto = ornament.type === 'photo';
  const typeLabel = isPhoto
    ? '相框'
    : (ORNAMENT_TYPE_META.find((t) => t.key === ornament.type)?.label ?? '装饰');
  const colorLabel = ORNAMENT_COLOR_META.find((c) => c.key === ornament.color)?.label ?? '';
  const when = formatBeijingTime(ornament.createdAt);
  const meta = `${colorLabel}${typeLabel}${when ? ` · ${when} 挂上` : ''}`;
  const typeIcon = isPhoto ? 'photo' : ornament.type;
  const photoUrl = isPhoto ? ornament.photoUrl : undefined;
  const holidayBadge =
    typeof ornament.holidayYear === 'number' ? `✦ ${ornament.holidayYear} 圣诞日` : undefined;

  if (ornament.system) {
    showCard({
      icon: typeIcon,
      text: ornament.blessing ?? '圣诞快乐！',
      author: '— 圣诞老人',
      badge: '圣诞老人挂的',
      meta,
      ...(holidayBadge ? { holidayBadge } : {}),
      ...(photoUrl ? { photoUrl } : {}),
    });
  } else if (typeof ornament.score === 'number') {
    showCard({
      icon: typeIcon,
      text: isPhoto ? `这张相片是 ${who} 挂的` : `这个装饰是 ${who} 挂的`,
      author: `挂在${TIER_LABELS_BY_SCORE[ornament.score] ?? '树上'} · 想说的话在信箱里`,
      badge: `${who} · 答对 ${ornament.score} 题`,
      meta,
      ...(holidayBadge ? { holidayBadge } : {}),
      ...(photoUrl ? { photoUrl } : {}),
    });
  } else {
    showCard({
      icon: typeIcon,
      text: isPhoto ? `这张相片是 ${who} 挂的` : `这个装饰是 ${who} 挂的`,
      author: '圣诞快乐！',
      badge: `${who} 挂的`,
      meta,
      ...(holidayBadge ? { holidayBadge } : {}),
      ...(photoUrl ? { photoUrl } : {}),
    });
  }
  uiTick(86, 0.12);
}

export function triggerKeywordEgg(text: string, scene: SceneFacade | null): void {
  if (!scene) return;
  const lower = text.toLowerCase();
  const rule = KEYWORD_EGGS.find((entry) => entry.words.some((w) => lower.includes(w)));
  if (!rule) return;
  setTimeout(() => {
    if (scene.disposed) return;
    if (rule.fx === 'gold') scene.goldenRain();
    else if (rule.fx === 'fire') scene.fireworks();
    else scene.snowAvalanche();
    findEgg('keyword', rule.msg);
  }, 650);
}

export function attachSceneInteractions(
  canvas: HTMLCanvasElement,
  scene: SceneFacade,
  music: MusicEngine,
  signal: AbortSignal,
): { triggerShakeEgg: (msg: string) => void } {
  let starTaps = 0;
  let starTapTimer: ReturnType<typeof setTimeout> | null = null;
  let moonTapAt = 0;
  let signTaps = 0;
  let signTapTimer: ReturnType<typeof setTimeout> | null = null;
  let owlRobinTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSkyTapAt = 0;
  let keyBuffer = '';
  let lastShake = 0;
  let lastAccel: { x: number; y: number; z: number } | null = null;

  const clearLocalTimers = (): void => {
    if (starTapTimer !== null) clearTimeout(starTapTimer);
    if (signTapTimer !== null) clearTimeout(signTapTimer);
    if (owlRobinTimer !== null) clearTimeout(owlRobinTimer);
    starTapTimer = null;
    signTapTimer = null;
    owlRobinTimer = null;
  };
  signal.addEventListener('abort', clearLocalTimers, { once: true });

  const triggerShakeEgg = (msg: string): void => {
    const now = Date.now();
    if (now - lastShake <= 3200) return;
    lastShake = now;
    scene.snowAvalanche();
    findEgg('shake', msg);
    if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
  };

  const handleTap = (
    hit: ScenePickResult,
    _clientX: number,
    _clientY: number,
    ndcY: number,
  ): void => {
    if (photoMode.value || roastStage.value !== 'idle') return;
    const sheet = activeSheet.value;

    if (sheet === 'decorate') {
      if (hit.kind === 'tree' && hit.theta !== undefined && hit.height !== undefined) {
        const tier = visitorMe.value?.maxTier;
        if (tier && hit.height > tier.maxHeight + 0.001) {
          showToast(
            `你答对了 ${tier.score} 题，可以挂到${tier.label}。想挂更高，再答一次冲高分吧！`,
            3400,
          );
          return;
        }
        placement.value = {
          theta: hit.theta,
          height: hit.height,
          radius: hit.radius ?? 1.06,
        };
        refreshScenePreview();
        uiTick(84, 0.12);
      } else if (hit.kind === 'ornament') {
        showToast('那里已经有装饰啦，换个位置试试');
      } else if (hit.kind === 'mailbox') {
        showToast('这是信箱，先把装饰挂好，再来写信吧');
      } else if (hit.kind === 'cabin' || hit.kind === 'cabin-door' || hit.kind === 'cabin-window') {
        showToast('这是Anson的小屋，先把装饰挂好吧');
      }
      return;
    }

    if (sheet !== null || isCabinFocusing()) return;

    switch (hit.kind) {
      case 'ornament':
        if (hit.id) openOrnamentCard(hit.id);
        break;
      case 'mailbox':
        scene.mailboxCelebrate();
        openSheet('letter');
        break;
      case 'voice-capsule': {
        const vc = visitorMe.value?.voiceCapsule;
        if (!vc || (!vc.available && !vc.locked)) break;
        if (vc.locked) {
          if (vc.triggerMode === 'after_letter') {
            showToast('往信箱投一封信后，磁带机就会为你轻轻转起', 3200);
          } else if (vc.triggerMode === 'christmas_only') {
            showToast('这盘冬夜磁带将在 12 月 24–25 日自动解锁', 3200);
          }
          uiTick(76, 0.08);
          break;
        }
        openVoicePlayer();
        break;
      }
      case 'cabin-door':
        scene.triggerCabinDoorFeedback();
        music.playDoorKnock();
        openSheet('cabin');
        break;
      case 'cabin-window':
        scene.triggerCabinWindowFeedback();
        music.playWindowChime();
        openSheet('cabin');
        break;
      case 'cabin':
        openSheet('cabin');
        break;
      case 'star': {
        starTaps += 1;
        if (starTapTimer !== null) clearTimeout(starTapTimer);
        starTapTimer = setTimeout(() => {
          starTaps = 0;
        }, 2200);
        scene.sparkleAt(0, 1.02, 0.3);
        if (music.ctx && !music.muted) {
          music.bell(79 + starTaps * 2, music.ctx.currentTime, 0.18, 1.3);
        }
        if (starTaps >= 5) {
          starTaps = 0;
          scene.sparkleAt(0, 1.02, 0.3);
          scene.fireworks();
          scene.rainbowWave();
          scene.pulseLights();
          findEgg('star5', '树顶星星被你点亮啦！');
        }
        break;
      }
      case 'moon': {
        const now = Date.now();
        if (scene.isShooting && now - moonTapAt < 2600) {
          showCard({
            icon: 'santa',
            text: '愿你许下的愿望，都在圣诞夜悄悄实现。',
            author: '— 圣诞老人',
          });
          findEgg('moon', '流星听见你的愿望啦');
        } else {
          scene.shootingStar({ fromMoon: true });
          if (music.ctx && !music.muted) {
            const t = music.ctx.currentTime;
            [96, 91, 88, 84].forEach((n, i) => music.bell(n, t + i * 0.065, 0.14, 1.35));
          }
          findEgg('moon', '有流星！再点一下月亮试试');
        }
        moonTapAt = now;
        break;
      }
      case 'santa': {
        const claim = scene.claimSantaBlessing();
        if (!claim.claimed) break;
        if (claim.mode === 'holiday') {
          const clock = getFestivalClock();
          const holiday = getEffectiveHolidayContext();
          const moonName = claim.moonPhaseLabel || '冬夜明月';
          const isEve = (holiday.ready ? holiday.phase : clock.phase) === 'christmas_eve';
          if (isEve) {
            unlockHolidayStamp('eve_santa', holiday.ready ? holiday.year : clock.year, {
              persist: !holiday.isPreview,
            });
          }
          showCard({
            icon: 'santa',
            ...(isEve ? { holidayBadge: `✦ ${clock.targetYear} 平安夜` } : {}),
            badge: `${clock.targetYear} 年 · ${moonName}之夜`,
            text: `${clock.targetYear} 年的${moonName}之夜，被你抓到啦！今晚的圣诞礼物已悄悄放进树下，圣诞快乐！`,
            author: '— 圣诞老人',
            ...(isEve ? { meta: '已点亮圣诞限定印章 · 平安夜雪橇' } : {}),
          });
        } else {
          showCard({
            icon: 'santa',
            text: '被你抓到啦！今晚的礼物有你一份，圣诞快乐！',
            author: '— 赶路的圣诞老人',
          });
        }
        music.playSleighBells(0.95, 'pass');
        scene.goldenRain();
        findEgg('santa', '抓到圣诞老人啦！');
        break;
      }
      case 'mascot':
        if (triggerMascot()) {
          scene.characterWave();
        }
        break;
      case 'snowman':
        scene.spinSnowman();
        uiTick(76, 0.12);
        break;
      case 'gift':
        if (hit.index !== undefined) scene.hopGift(hit.index);
        uiTick(81, 0.12);
        break;
      case 'annual-gift':
        void claimAnnualGiftAction();
        break;
      case 'streetlamp': {
        const labels = ['灯效 · 暖金星芒', '灯效 · 金色流光', '灯效 · 复古彩灯'] as const;
        const nextMode = (((scene.treeLightMode || 0) + 1) % 3) as TreeLightMode;
        const applied = scene.setTreeLightMode(nextMode);
        treeLightMode.value = applied;
        scene.triggerStreetlampPulse();
        music.playLampSwitch(applied);
        showToast(labels[applied] ?? labels[0], 2000);
        break;
      }
      case 'cocoa':
        scene.triggerCocoaSteam();
        music.playCocoaWarm();
        showToast('热可可还是温的', 2000);
        break;
      case 'robin':
        scene.triggerRobinHop();
        music.playRobinChirp();
        break;
      case 'owl': {
        const hooted = scene.triggerOwlTap();
        if (hooted) {
          music.playOwlHoot();
          if (owlRobinTimer !== null) clearTimeout(owlRobinTimer);
          owlRobinTimer = setTimeout(() => {
            owlRobinTimer = null;
            if (!signal.aborted && !scene.disposed) {
              music.playRobinChirp();
            }
          }, 150);
        }
        break;
      }
      case 'train-loco':
        if (scene.triggerTrainWhistle('near')) {
          music.playTrainWhistle('near');
        }
        break;
      case 'train-car':
        if (scene.triggerTrainCarBump(hit.index ?? 1)) {
          music.playTrainCarClack();
        }
        break;
      case 'marshmallow':
        startRoast();
        break;
      case 'gingerbread-bakery':
        if (cleanMode.value) break;
        if (scene.triggerGingerbreadBakeryTap()) {
          triggerGingerbreadBakeryFortune();
        }
        break;
      case 'gingerbread-resident':
        if (cleanMode.value) break;
        if (scene.triggerGingerbreadResidentTap(hit.index ?? 0)) {
          triggerGingerbreadResidentGreet();
        }
        break;
      case 'gingerbread-annual':
        if (cleanMode.value) break;
        scene.triggerAnnualGingerbreadTap();
        openAnnualGingerbreadCard();
        break;
      case 'chimney':
        scene.triggerChimneyEmbers();
        music.playHearthCrackle();
        break;
      case 'sign': {
        signTaps += 1;
        if (signTapTimer !== null) clearTimeout(signTapTimer);
        signTapTimer = setTimeout(() => {
          signTaps = 0;
        }, 2400);
        scene.nudgeSign();
        if (music.ctx && !music.muted) {
          music.bell(67 + signTaps * 3, music.ctx.currentTime, 0.16, 1.1);
        }
        if (signTaps >= 3) {
          signTaps = 0;
          showCard({
            icon: 'sparkle',
            text: '愿你每次路过这里，都有人为你留一盏灯。',
            author: '— 木牌',
          });
          findEgg('sign', '木牌替你捎了句话');
        }
        break;
      }
      case 'sky':
      case 'none': {
        const now = Date.now();
        if (ndcY > -0.1 && now - lastSkyTapAt < 420) {
          lastSkyTapAt = 0;
          scene.flareSky();
          findEgg('aurora', '极光为你亮起');
        } else {
          lastSkyTapAt = now;
        }
        break;
      }
      case 'tree':
        if (hit.theta !== undefined && hit.height !== undefined) {
          scene.sparkleAt(hit.theta, hit.height, hit.radius ?? 1.06);
        }
        break;
      default:
        break;
    }
  };

  attachCanvasGestures(
    canvas,
    scene,
    {
      isActive: () => entered.value,
      isBrowseMode: () =>
        activeSheet.value === null &&
        !photoMode.value &&
        !isCabinFocusing() &&
        roastStage.value === 'idle',
      isRoasting: () => roastStage.value !== 'idle',
      onRoastPointer: updateRoastPointer,
      onRoastRelease: finishRoast,
      onInteractionStart: clearAutoRotateTimer,
      onInteractionEnd: scheduleAutoRotateResume,
      onLongPress: () => {
        if (photoMode.value) return;
        const next = !scene.candleMode;
        scene.setCandleMode(next);
        findEgg('candle', next ? '烛光模式，晚安雪夜' : '灯光恢复啦');
        if (navigator.vibrate) navigator.vibrate(30);
      },
      onFastSpin: () => {
        if (photoMode.value) return;
        scene.snowAvalanche();
        findEgg('fastspin', '转太快啦，雪都飞起来了！');
      },
      onZoom: (targetDist) => {
        if (entered.value && activeSheet.value === null && !photoMode.value && targetDist <= 7.3) {
          findEgg('zoom', '凑近看，星星在对你眨眼睛');
        }
      },
      onTap: handleTap,
    },
    signal,
  );

  // Global keyboard shortcuts & easter eggs
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (!entered.value) return;
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement) return;
      if (activeSheet.value === 'cabin') return;

      const k = e.key.toLowerCase();
      if (photoMode.value) {
        if (k === 'escape') {
          e.preventDefault();
          if (activeSheet.value === 'photoSave') {
            closeSheet();
          } else {
            exitPhotoMode();
          }
        }
        return;
      }
      if (k === 'escape' && roastStage.value !== 'idle') {
        e.preventDefault();
        cancelRoast();
        return;
      }
      if (k === 'escape' && voicePlayerOpen.value) {
        e.preventDefault();
        closeVoicePlayer();
        return;
      }
      if (k === 'escape' && eggPreviewKey.value !== null) {
        e.preventDefault();
        eggPreviewKey.value = null;
        return;
      }
      if (k === 'escape' && (activeSheet.value !== null || isCabinFocusing())) {
        e.preventDefault();
        closeSheet();
        return;
      }
      if (k === 'h') {
        setCleanMode(!cleanMode.value);
        return;
      }
      if (k === 's') {
        scene.snowAvalanche();
        findEgg('shake', '雪崩啦！树上的雪都掉下来了');
        return;
      }
      keyBuffer = (keyBuffer + k).slice(-5);
      if (keyBuffer === 'merry') {
        keyBuffer = '';
        scene.goldenRain();
        findEgg('merry', 'Merry Christmas！金币雨来啦');
      }
    },
    { signal },
  );

  // Browser back button closes photo mode cleanly without leaving stale overlays
  window.addEventListener(
    'popstate',
    () => {
      if (photoMode.value) {
        exitPhotoMode({ fromPopState: true });
      }
    },
    { signal },
  );

  // DeviceMotion shake easter egg
  window.addEventListener(
    'devicemotion',
    (e: DeviceMotionEvent) => {
      if (!entered.value || photoMode.value) return;
      const a = e.accelerationIncludingGravity;
      if (!a) return;
      const ax = a.x ?? 0;
      const ay = a.y ?? 0;
      const az = a.z ?? 0;
      const mag = Math.abs(ax) + Math.abs(ay) + Math.abs(az);
      const delta = lastAccel
        ? Math.abs(ax - lastAccel.x) + Math.abs(ay - lastAccel.y) + Math.abs(az - lastAccel.z)
        : 0;
      lastAccel = { x: ax, y: ay, z: az };
      if (mag > 26 || delta > 16) {
        triggerShakeEgg('摇出雪崩啦！');
      }
    },
    { signal },
  );

  return { triggerShakeEgg };
}
