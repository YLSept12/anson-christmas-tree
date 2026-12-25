import { EGG_TOTAL } from '@anson-tree/shared';
import { TRACK_NAMES, type TrackId } from '../audio/music.js';
import {
  activeSheet,
  applyTheme,
  boxUnlocked,
  closeSheet,
  foundEggs,
  getMusic,
  musicAudible,
  musicTrack,
  openSheet,
  quality,
  savePhoto,
  setCleanMode,
  setSnowLevel,
  showToast,
  snowLevel,
  switchQuality,
  syncMusicState,
  themeId,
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

export function ArrangeDrawer() {
  if (activeSheet.value !== 'arrange') return null;

  const activeTheme = themeId.value;
  const activeQuality = quality.value;
  const activeSnow = snowLevel.value;
  const audible = musicAudible.value;
  const currentTrack = musicTrack.value;

  const handleMusicToggle = () => {
    const music = getMusic();
    if (!music) return;
    if (!music.playing || (music.ctx && music.ctx.state !== 'running')) {
      music.setMuted(false);
      void music.ensurePlaying().then(syncMusicState);
      syncMusicState();
      return;
    }
    music.setMuted(!music.muted);
    syncMusicState();
    uiTick(76, 0.1);
  };

  const handleTrackCycle = () => {
    const music = getMusic();
    if (!music) return;
    const order: readonly TrackId[] = boxUnlocked.value
      ? ['snow', 'cocoa', 'box']
      : ['snow', 'cocoa'];
    const idx = order.indexOf(currentTrack);
    const next = order[(idx + 1) % order.length] ?? 'snow';
    music.setMuted(false);
    music.switchTrack(next);
    void music.ensurePlaying().then(syncMusicState);
    syncMusicState();
    showToast(`BGM：${TRACK_NAMES[next]}`);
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

        <section class="arrange-sec arrange-row">
          <span class="arrange-label">
            <Icon name="volume" />
            音乐
          </span>
          <div class="music-row">
            <button
              id="musicToggle"
              class="btn btn-ghost btn-sm"
              type="button"
              aria-pressed={audible}
              onClick={handleMusicToggle}
            >
              {audible ? '音乐开' : '已静音'}
            </button>
            <button
              id="trackBtn"
              class="btn btn-ghost btn-sm"
              type="button"
              aria-label="切换BGM"
              title="切换BGM"
              onClick={handleTrackCycle}
            >
              {TRACK_NAMES[currentTrack]}
            </button>
          </div>
        </section>

        <section class="arrange-actions">
          <button
            id="cleanBtn"
            class="btn btn-ghost"
            type="button"
            onClick={() => setCleanMode(true)}
          >
            <Icon name="eye-off" />
            <span>净屏</span>
          </button>
          <button
            id="arrangeEggsBtn"
            class="btn btn-ghost"
            type="button"
            onClick={() => openSheet('eggs')}
          >
            <Icon name="sparkle" />
            <span>
              {foundEggs.value.size}/{EGG_TOTAL}
            </span>
          </button>
          <button
            id="savePhotoBtn"
            class="btn btn-primary"
            type="button"
            onClick={() => savePhoto()}
          >
            <Icon name="camera" />
            <span>拍照</span>
          </button>
        </section>
      </div>
    </Sheet>
  );
}
