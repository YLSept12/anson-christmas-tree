import { activeSheet, exitPhotoMode, photoMode, savePhoto } from '../core/store.js';
import { Icon } from '../ui/Icons.js';
import { animateSpringTap } from '../ui/motion.js';

export function PhotoModeOverlay() {
  if (!photoMode.value || activeSheet.value === 'photoSave') return null;

  return (
    <div id="photoModeBar" aria-label="拍照模式">
      <button
        id="photoExitBtn"
        class="photo-icon-btn photo-exit-btn glass-orb"
        type="button"
        aria-label="退出拍照模式"
        title="退出拍照模式"
        onClick={(e) => {
          animateSpringTap(e.currentTarget);
          exitPhotoMode();
        }}
      >
        <Icon name="close" />
      </button>
      <button
        id="photoShutterBtn"
        class="photo-icon-btn photo-shutter-btn glass-orb"
        type="button"
        aria-label="快门拍照"
        title="拍照"
        onClick={(e) => {
          animateSpringTap(e.currentTarget);
          savePhoto();
        }}
      >
        <Icon name="shutter" />
      </button>
    </div>
  );
}
