import { useEffect, useRef } from 'preact/hooks';
import { activeSheet, closeSheet, photoSaveUrl } from '../core/store.js';
import { animateSpringIn } from '../ui/motion.js';

export function PhotoSavePopup() {
  const url = photoSaveUrl.value;
  const open = activeSheet.value === 'photoSave' && Boolean(url);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    return animateSpringIn(cardRef.current, { y: 14, scale: 0.95 });
  }, [open]);

  if (!open || !url) return null;

  return (
    <dialog
      id="photoSavePopup"
      open
      class="popup photo-save-popup"
      aria-modal="true"
      aria-label="保存照片"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSheet();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') closeSheet();
      }}
    >
      <div ref={cardRef} class="card photo-save-card">
        <div class="photo-save-frame">
          <img id="photoSaveImg" src={url} alt="圣诞树留念照片" />
        </div>
        <p class="photo-save-tip">长按图片保存</p>
        <button id="photoSaveClose" class="btn btn-primary" type="button" onClick={closeSheet}>
          完成
        </button>
      </div>
    </dialog>
  );
}
