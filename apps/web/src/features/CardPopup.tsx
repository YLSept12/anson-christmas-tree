import { PHOTO_URL_RE } from '../core/constants.js';
import { activeSheet, cardData, closeSheet } from '../core/store.js';
import { Icon } from '../ui/Icons.js';

export function CardPopup() {
  const data = cardData.value;
  if (activeSheet.value !== 'card' || !data) return null;

  const safePhoto = data.photoUrl && PHOTO_URL_RE.test(data.photoUrl) ? data.photoUrl : null;

  return (
    <dialog
      id="cardPopup"
      open
      class="popup"
      aria-modal="true"
      aria-label="装饰卡"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSheet();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') closeSheet();
      }}
    >
      <div class={safePhoto ? 'card card-photo-mode' : 'card'}>
        {safePhoto ? (
          <div class="card-photo-wrap" id="cardPhotoWrap">
            <img id="cardPhoto" src={safePhoto} alt="圣诞树相片" />
          </div>
        ) : (
          <div class="card-ornament" id="cardOrnament" aria-hidden="true">
            <Icon name={data.icon} />
          </div>
        )}
        {data.holidayBadge ? (
          <p id="cardHolidayBadge" class="card-holiday-badge">
            {data.holidayBadge}
          </p>
        ) : null}
        <p id="cardText" class="card-text">
          {data.text}
        </p>
        {data.badge ? (
          <p id="cardBadge" class="card-badge">
            {data.badge}
          </p>
        ) : null}
        <p id="cardAuthor" class="card-author">
          {data.author}
        </p>
        {data.meta ? (
          <p id="cardMeta" class="card-meta">
            {data.meta}
          </p>
        ) : null}
        <button id="cardClose" class="btn btn-primary" type="button" onClick={closeSheet}>
          收下祝福
        </button>
      </div>
    </dialog>
  );
}
