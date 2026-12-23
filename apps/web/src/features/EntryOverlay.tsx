import { entered, sceneReady, webglFailed } from '../core/store.js';
import { Icon } from '../ui/Icons.js';

interface EntryOverlayProps {
  readonly onEnter: () => void;
}

export function EntryOverlay({ onEnter }: EntryOverlayProps) {
  if (webglFailed.value) {
    return (
      <div id="webglFallback" class="overlay">
        <div class="entry-card">
          <h1>换个浏览器试试</h1>
          <p>你的浏览器暂时不支持 3D 显示，换个浏览器打开，或者更新一下微信。</p>
        </div>
      </div>
    );
  }

  if (entered.value) return null;

  const ready = sceneReady.value;

  return (
    <div id="entry" class="overlay">
      <div class="entry-card">
        <p class="entry-kicker font-en-display">Merry Christmas</p>
        <h1>Anson的圣诞树</h1>
        <button id="enterBtn" class="btn btn-primary btn-lg" type="button" onClick={onEnter}>
          <Icon name="sparkle" />
          <span>进入圣诞树</span>
        </button>
        {/* Fixed-height slot prevents any button shift when loading indicator fades */}
        <div class="entry-status">
          <div
            id="entryLoading"
            class={ready ? 'entry-loading done' : 'entry-loading'}
            aria-live="polite"
          >
            <span class="entry-loading-bar" />
            <span>{ready ? '已就绪' : '正在点亮雪夜…'}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
