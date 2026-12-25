import { activeSheet, exitPhotoMode, photoMode, savePhoto } from '../core/store.js';
import { Icon } from '../ui/Icons.js';

export function PhotoModeOverlay() {
  if (!photoMode.value || activeSheet.value === 'photoSave') return null;

  return (
    <div id="photoModeBar" aria-label="拍照模式">
      <button
        id="photoExitBtn"
        class="btn btn-ghost photo-mode-btn"
        type="button"
        aria-label="退出拍照模式"
        onClick={() => exitPhotoMode()}
      >
        <Icon name="close" />
        <span>退出</span>
      </button>
      <button
        id="photoShutterBtn"
        class="btn btn-primary photo-mode-btn"
        type="button"
        aria-label="快门拍照"
        onClick={() => savePhoto()}
      >
        <Icon name="camera" />
        <span>快门</span>
      </button>
    </div>
  );
}
