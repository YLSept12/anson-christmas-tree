import { DAY_PERIOD_LABELS, type TimeOfDayMode } from '@anson-tree/shared';
import { TRACK_NAMES, type TrackId } from '../audio/music.js';
import {
  activeSheet,
  applyTheme,
  boxUnlocked,
  closeSheet,
  effectiveDayNight,
  enterPhotoMode,
  getMusic,
  musicMuted,
  musicTrack,
  quality,
  setSnowLevel,
  setTimeMode,
  showToast,
  snowLevel,
  switchQuality,
  syncMusicState,
  themeId,
  timeMode,
  uiTick,
} from '../core/store.js';
import type { QualityTier, SnowLevel } from '../scene/types.js';
import { THEMES } from '../theme/themes.js';
import { Icon } from '../ui/Icons.js';
import { Sheet } from '../ui/Sheet.js';

const QUALITY_OPTIONS: readonly { readonly val: QualityTier; readonly label: string }[] = [
  { val: 'saver', label: '流畅' },
  { val: 'balanced', label: '均衡' },
  { val: 'high', label: '高清' },
] as const;

const SNOW_OPTIONS: readonly { readonly val: SnowLevel; readonly label: string }[] = [
  { val: 0, label: '无' },
  { val: 1, label: '小雪' },
  { val: 2, label: '大雪' },
] as const;

const TIME_MODE_OPTIONS: readonly { readonly val: TimeOfDayMode; readonly label: string }[] = [
  { val: 'auto', label: '自动' },
  { val: 'day', label: '白天' },
  { val: 'dusk', label: '傍晚' },
  { val: 'night', label: '夜晚' },
] as const;

const TRACK_OPTIONS: readonly TrackId[] = ['snow', 'cocoa', 'box'] as const;

export function ArrangeDrawer() {
  if (activeSheet.value !== 'arrange') return null;

  const activeTheme = themeId.value;
  const activeTimeMode = timeMode.value;
  const currentPeriodLabel = DAY_PERIOD_LABELS[effectiveDayNight.value.period];
  const activeQuality = quality.value;
  const activeSnow = snowLevel.value;
  const currentTrack = musicTrack.value;
  const isBoxUnlocked = boxUnlocked.value;
  const isMuted = musicMuted.value;

  const handleSelectTrack = (track: TrackId) => {
    if (track === 'box' && !isBoxUnlocked) return;
    const music = getMusic();
    if (!music) return;

    music.switchTrack(track);
    if (!music.muted && (!music.playing || (music.ctx && music.ctx.state !== 'running'))) {
      void music.ensurePlaying().then(syncMusicState);
    }
    syncMusicState();
    uiTick(82, 0.08);
    showToast(
      music.muted ? `已选曲：${TRACK_NAMES[track]}（静音中）` : `BGM：${TRACK_NAMES[track]}`,
    );
  };

  return (
    <Sheet
      id="arrangePanel"
      scrimId="arrangeScrim"
      showScrim
      ariaLabel="布置"
      title="布置"
      titleIcon="sliders"
      className="arrange-sheet"
      onClose={closeSheet}
    >
      <div class="arrange-body">
        <section class="arrange-sec">
          <h3 class="arrange-title">主题</h3>
          <div id="themeGrid" class="theme-grid" aria-label="主题">
            {THEMES.map((theme) => {
              const active = theme.id === activeTheme;
              return (
                <button
                  key={theme.id}
                  type="button"
                  aria-pressed={active}
                  aria-label={`${theme.name}：${theme.sub}`}
                  class={active ? 'theme-card active' : 'theme-card'}
                  onClick={() => {
                    if (!active) applyTheme(theme.id);
                  }}
                >
                  <span class={`theme-thumb theme-thumb-${theme.id}`} />
                  <b>{theme.name}</b>
                  <span class="theme-sub">{theme.sub}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section class="arrange-sec">
          <div class="arrange-track-head">
            <span class="arrange-label">
              <Icon name="sun" />
              时段
            </span>
            {activeTimeMode === 'auto' ? (
              <span class="track-muted-tag">当前 · {currentPeriodLabel}</span>
            ) : null}
          </div>
          <div id="timeModeSeg" class="segmented time-seg" role="radiogroup" aria-label="时段">
            {TIME_MODE_OPTIONS.map((opt) => {
              const active = activeTimeMode === opt.val;
              return (
                <button
                  key={opt.val}
                  type="button"
                  data-time-mode={opt.val}
                  // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
                  role="radio"
                  class={active ? 'seg active' : 'seg'}
                  aria-checked={active}
                  onClick={() => {
                    if (!active) setTimeMode(opt.val);
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        <section class="arrange-sec arrange-row">
          <span class="arrange-label">
            <Icon name="monitor" />
            画质
          </span>
          <div id="qualitySeg" class="segmented" role="radiogroup" aria-label="画质">
            {QUALITY_OPTIONS.map((opt) => (
              <button
                key={opt.val}
                type="button"
                // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
                role="radio"
                class={activeQuality === opt.val ? 'seg active' : 'seg'}
                aria-checked={activeQuality === opt.val}
                onClick={() => switchQuality(opt.val)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        <section class="arrange-sec arrange-row">
          <span class="arrange-label">
            <Icon name="snowflake" />
            雪量
          </span>
          <div id="snowSeg" class="segmented" role="radiogroup" aria-label="雪量">
            {SNOW_OPTIONS.map((opt) => (
              <button
                key={opt.val}
                type="button"
                // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
                role="radio"
                class={activeSnow === opt.val ? 'seg active' : 'seg'}
                aria-checked={activeSnow === opt.val}
                onClick={() => {
                  setSnowLevel(opt.val);
                  uiTick(84, 0.08);
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        <section class="arrange-sec">
          <div class="arrange-track-head">
            <span class="arrange-label">
              <Icon name="music" />
              选曲
            </span>
            {isMuted ? <span class="track-muted-tag">静音中</span> : null}
          </div>
          <div id="trackSeg" class="segmented track-seg" role="radiogroup" aria-label="选曲">
            {TRACK_OPTIONS.map((track) => {
              const locked = track === 'box' && !isBoxUnlocked;
              const active = !locked && currentTrack === track;
              const label = locked ? '尚未发现' : TRACK_NAMES[track];
              return (
                <button
                  key={track}
                  type="button"
                  data-track={track}
                  // biome-ignore lint/a11y/useSemanticElements: segmented control button intentionally uses role="radio" for touch layout
                  role="radio"
                  class={locked ? 'seg seg-locked' : active ? 'seg active' : 'seg'}
                  aria-checked={active}
                  aria-label={label}
                  disabled={locked}
                  onClick={() => handleSelectTrack(track)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </section>

        <section class="arrange-actions">
          <button
            id="savePhotoBtn"
            class="btn btn-primary"
            type="button"
            onClick={() => enterPhotoMode()}
          >
            <Icon name="camera" />
            <span>拍照</span>
          </button>
        </section>
      </div>
    </Sheet>
  );
}
