import { EGG_TOTAL, GINGERBREAD_SCARF_META, HOLIDAY_STAMPS } from '@anson-tree/shared';
import { useEffect, useRef } from 'preact/hooks';
import {
  EGG_GALLERY_ENTRIES,
  type EggGalleryEntry,
  GALLERY_ASSET_URLS,
  getEggGalleryEntry,
} from '../core/egg-gallery.js';
import {
  activeSheet,
  closeSheet,
  eggPreviewKey,
  foundEggs,
  holidayStamps,
  metAnnualResidents,
  uiTick,
  visitorMe,
} from '../core/store.js';
import { Icon } from '../ui/Icons.js';
import { NumberFlow } from '../ui/NumberFlow.js';
import {
  animateSpringIn,
  animateSpringTap,
  animateStaggerCards,
  bindCardSpotlight,
} from '../ui/motion.js';

export function EggsPanel() {
  const isOpen = activeSheet.value === 'eggs';
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const gridRef = useRef<HTMLUListElement | null>(null);
  const lightboxCardRef = useRef<HTMLDivElement | null>(null);

  const previewKey = eggPreviewKey.value;
  const found = foundEggs.value;
  const previewEntry =
    isOpen && previewKey && found.has(previewKey) ? getEggGalleryEntry(previewKey) : null;

  useEffect(() => {
    if (!isOpen) return;
    const stopDialog = animateSpringIn(dialogRef.current, { y: 16, scale: 0.97 });
    const stopCards = animateStaggerCards(gridRef.current, '.gallery-card');
    const stopSpot = bindCardSpotlight(gridRef.current, '.gallery-card');
    return () => {
      stopDialog?.();
      stopCards?.();
      stopSpot();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!previewEntry) return;
    return animateSpringIn(lightboxCardRef.current, { y: 12, scale: 0.95 });
  }, [previewEntry]);

  if (!isOpen) return null;

  const stamps = holidayStamps.value;
  const earnedStamps = HOLIDAY_STAMPS.filter((s) => typeof stamps[s.key] === 'number').length;
  const annualArchive = visitorMe.value?.annualGingerbreadArchive ?? [];
  const metYears = metAnnualResidents.value;

  const handleOpenPreview = (entry: EggGalleryEntry, btn: HTMLButtonElement) => {
    if (!found.has(entry.key)) return;
    animateSpringTap(btn);
    uiTick(86, 0.08);
    eggPreviewKey.value = entry.key;
  };

  const handleClosePreview = () => {
    eggPreviewKey.value = null;
  };

  return (
    <>
      <button
        id="eggScrim"
        type="button"
        class="scrim"
        aria-label="关闭图鉴"
        onClick={closeSheet}
      />
      <dialog
        ref={dialogRef}
        id="eggPanel"
        open
        aria-modal="true"
        aria-label="彩蛋图鉴"
        class="egg-gallery"
      >
        <header class="gallery-head">
          <div class="gallery-title-group">
            <h2 class="gallery-title">彩蛋图鉴</h2>
            <span id="eggPanelSub" class="gallery-tally font-en-serif">
              <NumberFlow value={found.size} /> / {EGG_TOTAL}
            </span>
          </div>
          <button
            id="eggPanelClose"
            class="gallery-close-btn"
            type="button"
            aria-label="关闭"
            onClick={(e) => {
              animateSpringTap(e.currentTarget);
              closeSheet();
            }}
          >
            <Icon name="close" />
          </button>
        </header>

        <div class="gallery-scroll">
          <ul ref={gridRef} id="eggList" class="gallery-grid">
            {EGG_GALLERY_ENTRIES.map((entry) => {
              const got = found.has(entry.key);
              const cardBody = (
                <>
                  <div class="gallery-card-top">
                    <span class="gallery-roman font-en-serif">{entry.roman}</span>
                    {got ? (
                      <span class="gallery-mark" aria-hidden="true">
                        <Icon name="egg" />
                      </span>
                    ) : null}
                  </div>
                  <div class="gallery-art-box">
                    <img
                      class={got ? 'gallery-art is-got' : 'gallery-art is-locked'}
                      src={got ? entry.imageUrl : GALLERY_ASSET_URLS.locked}
                      alt={got ? entry.name : '未发现'}
                      width={400}
                      height={300}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                  <div class="gallery-card-copy">
                    <b class={got ? 'gallery-card-name' : 'gallery-card-name is-locked'}>
                      {got ? entry.name : '未发现'}
                    </b>
                    <span class="gallery-card-hint">{entry.hint}</span>
                  </div>
                </>
              );

              return (
                <li
                  key={entry.key}
                  class={got ? 'egg-row got gallery-card' : 'egg-row gallery-card'}
                  data-egg-key={entry.key}
                >
                  {got ? (
                    <button
                      type="button"
                      class="gallery-card-btn"
                      aria-label={`查看 ${entry.name} 大图`}
                      onClick={(e) => handleOpenPreview(entry, e.currentTarget)}
                    >
                      {cardBody}
                    </button>
                  ) : (
                    <div class="gallery-card-inner">{cardBody}</div>
                  )}
                </li>
              );
            })}
          </ul>

          <section class="gallery-section" aria-label="岁时限定">
            <div class="gallery-section-head">
              <h3 class="gallery-section-title">岁时限定</h3>
              <span class="gallery-section-count font-en-serif">
                {earnedStamps} / {HOLIDAY_STAMPS.length}
              </span>
            </div>
            <ul id="holidayStampList" class="gallery-stamp-list">
              {HOLIDAY_STAMPS.map((stamp) => {
                const earnedYear = stamps[stamp.key];
                const got = typeof earnedYear === 'number';
                return (
                  <li
                    key={stamp.key}
                    class={got ? 'stamp-row got gallery-mini-card' : 'stamp-row gallery-mini-card'}
                    data-stamp-key={stamp.key}
                  >
                    <span class="gallery-mini-badge" aria-hidden="true">
                      {got ? (
                        <img
                          class="gallery-mini-img"
                          src={GALLERY_ASSET_URLS.stampSeal}
                          alt=""
                          width={48}
                          height={36}
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <Icon name="lock" />
                      )}
                    </span>
                    <div class="gallery-mini-copy">
                      <b class="gallery-mini-head">
                        <span>{stamp.name}</span>
                        <em class="gallery-mini-date">
                          {got ? `${earnedYear} 年` : stamp.dateLabel}
                        </em>
                      </b>
                      <span class="gallery-mini-hint">{stamp.hint}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section
            class="gallery-section"
            aria-label="年度姜饼人"
            data-appendix-slot="annual-residents"
          >
            <div class="gallery-section-head">
              <h4 class="gallery-section-title">年度姜饼人</h4>
              {annualArchive.length > 0 ? (
                <span class="gallery-section-count">{annualArchive.length} 位</span>
              ) : null}
            </div>
            {annualArchive.length === 0 ? (
              <p class="gallery-empty-note">圣诞将至时由小火车送来</p>
            ) : (
              <ul id="annualResidentList" class="gallery-resident-list">
                {annualArchive.map((resident) => {
                  const met = metYears.has(resident.year);
                  const scarfMeta = GINGERBREAD_SCARF_META.find(
                    (m) => m.key === resident.scarfColor,
                  );
                  return (
                    <li
                      key={resident.year}
                      class={
                        met
                          ? 'annual-resident-row got gallery-mini-card'
                          : 'annual-resident-row gallery-mini-card'
                      }
                      data-resident-year={resident.year}
                    >
                      <span class="gallery-mini-badge" aria-hidden="true">
                        <img
                          class={met ? 'gallery-mini-img' : 'gallery-mini-img is-muted'}
                          src={GALLERY_ASSET_URLS.gingerbreadBadge}
                          alt=""
                          width={48}
                          height={36}
                          loading="lazy"
                          decoding="async"
                        />
                        <span
                          class="annual-scarf-dot"
                          style={{ backgroundColor: scarfMeta?.hex ?? '#8e242c' }}
                        />
                      </span>
                      <div class="gallery-mini-copy">
                        <b class="gallery-mini-head">
                          <span>{resident.name}</span>
                          <em class="gallery-mini-date">{resident.year} 年</em>
                        </b>
                        <span class="gallery-mini-hint">{resident.blessing}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </dialog>

      {previewEntry ? (
        <dialog
          id="eggPreviewLightbox"
          open
          class="gallery-lightbox"
          aria-modal="true"
          aria-label={previewEntry.name}
          onClick={(e) => {
            if (e.target === e.currentTarget) handleClosePreview();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              handleClosePreview();
            }
          }}
        >
          <div ref={lightboxCardRef} class="gallery-lightbox-card">
            <div class="gallery-lightbox-top">
              <span class="gallery-roman font-en-serif">{previewEntry.roman}</span>
              <button
                id="eggPreviewClose"
                type="button"
                class="gallery-close-btn"
                aria-label="关闭大图"
                onClick={handleClosePreview}
              >
                <Icon name="close" />
              </button>
            </div>
            <img
              class="gallery-lightbox-img"
              src={previewEntry.imageUrl}
              alt={previewEntry.name}
              width={400}
              height={300}
            />
            <h3 class="gallery-lightbox-title">{previewEntry.name}</h3>
            <p class="gallery-lightbox-hint">{previewEntry.hint}</p>
          </div>
        </dialog>
      ) : null}
    </>
  );
}
