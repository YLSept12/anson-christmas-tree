import { EGG_TOTAL, GINGERBREAD_SCARF_META, HOLIDAY_STAMPS } from '@anson-tree/shared';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import {
  BOOK_ASSET_URLS,
  BOOK_MAX_PAGE,
  DESKTOP_SPREAD_MIN_WIDTH,
  EGG_BOOK_ENTRIES,
  type EggBookEntry,
  MYSTERY_ROMAN_NUMERAL,
  canStepBookPage,
  eggIndexToTargetPage,
  formatBookPageLabel,
  pageToSpreadIndex,
  spreadToPages,
  stepBookPage,
} from '../core/egg-book.js';
import {
  activeSheet,
  closeSheet,
  foundEggs,
  holidayStamps,
  metAnnualResidents,
  playBookPageTurn,
  uiTick,
  visitorMe,
} from '../core/store.js';
import { Icon } from '../ui/Icons.js';

type TurnDirection = 'next' | 'prev' | 'none';

function readIsSpread(): boolean {
  return typeof window !== 'undefined' && window.innerWidth >= DESKTOP_SPREAD_MIN_WIDTH;
}

function BrassCorner({ pos }: { readonly pos: 'tl' | 'tr' | 'bl' | 'br' }) {
  return (
    <svg
      class={`book-brass-corner is-${pos}`}
      viewBox="0 0 36 36"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2 31V5a3 3 0 0 1 3-3h26" class="corner-outer" />
      <path d="M6 25V8.5A2.5 2.5 0 0 1 8.5 6H25" class="corner-inner" />
      <path d="M9.5 9.5c2.2 0 4.5-1 5.5-2.5 0 3.2-2.3 5.5-5.5 5.5" class="corner-inner" />
      <circle cx="8" cy="8" r="1.4" class="corner-rivet" />
      <circle cx="24" cy="5.5" r="1" class="corner-rivet" />
      <circle cx="5.5" cy="24" r="1" class="corner-rivet" />
    </svg>
  );
}

function BookFlourish({ compact = false }: { readonly compact?: boolean }) {
  return (
    <svg
      class={compact ? 'book-flourish is-compact' : 'book-flourish'}
      viewBox="0 0 180 18"
      aria-hidden="true"
      focusable="false"
    >
      <line x1="8" y1="9" x2="66" y2="9" class="fl-rule" />
      <line x1="114" y1="9" x2="172" y2="9" class="fl-rule" />
      <path
        d="M68 9c5-6 13-6 18 0-5 6-13 6-18 0zm44 0c-5-6-13-6-18 0 5 6 13 6 18 0z"
        class="fl-scroll"
      />
      <path d="M90 3l1.8 4.2L96 9l-4.2 1.8L90 15l-1.8-4.2L84 9l4.2-1.8z" class="fl-star" />
    </svg>
  );
}

function BookFooterOrnament() {
  return (
    <svg class="book-footer-ornament" viewBox="0 0 260 32" aria-hidden="true" focusable="false">
      <path d="M12 18c16 10 38 11 54-1 8-6 18-7 26-1 8 6 18 6 24 0" class="orn-scroll" />
      <path d="M248 18c-16 10-38 11-54-1-8-6-18-7-26-1-8 6-18 6-24 0" class="orn-scroll" />
      <path d="M36 22c6-9 18-10 24-2" class="orn-fine" />
      <path d="M224 22c-6-9-18-10-24-2" class="orn-fine" />
      <path d="M78 10a7 7 0 1 0 7 11.4A5.5 5.5 0 1 1 78 10z" class="orn-moon" />
      <path d="M182 10a7 7 0 1 1-7 11.4A5.5 5.5 0 1 0 182 10z" class="orn-moon" />
      <path d="M130 6l2 7.5 7.5 2-7.5 2-2 7.5-2-7.5-7.5-2 7.5-2z" class="orn-star" />
      <circle cx="106" cy="16" r="1.2" class="orn-dot" />
      <circle cx="154" cy="16" r="1.2" class="orn-dot" />
    </svg>
  );
}

export function EggsPanel() {
  const isOpen = activeSheet.value === 'eggs';
  const [page, setPage] = useState(0);
  const [turnDir, setTurnDir] = useState<TurnDirection>('none');
  const [turnSeq, setTurnSeq] = useState(0);
  const [isSpread, setIsSpread] = useState(readIsSpread);
  const [mysteryGlint, setMysteryGlint] = useState(false);

  const swipeRef = useRef<{
    id: number;
    startX: number;
    startY: number;
  } | null>(null);
  const glintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pageRef = useRef(page);
  const isSpreadRef = useRef(isSpread);
  pageRef.current = page;
  isSpreadRef.current = isSpread;

  useEffect(() => {
    if (!isOpen) return;
    setPage(0);
    setTurnDir('none');
    setIsSpread(readIsSpread());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const ac = new AbortController();
    const onResize = () => setIsSpread(readIsSpread());
    window.addEventListener('resize', onResize, { signal: ac.signal });
    return () => ac.abort();
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (glintTimerRef.current !== null) {
        clearTimeout(glintTimerRef.current);
        glintTimerRef.current = null;
      }
    };
  }, []);

  const navigateTo = useCallback((nextPage: number, dir: TurnDirection) => {
    if (nextPage === pageRef.current) return;
    pageRef.current = nextPage;
    setPage(nextPage);
    setTurnDir(dir);
    setTurnSeq((seq) => seq + 1);
    if (dir !== 'none') {
      playBookPageTurn(dir);
    }
  }, []);

  const handleStep = useCallback(
    (delta: -1 | 1) => {
      const curPage = pageRef.current;
      const spreadMode = isSpreadRef.current;
      if (!canStepBookPage(curPage, delta, spreadMode)) return;
      const target = stepBookPage(curPage, delta, spreadMode);
      navigateTo(target, delta > 0 ? 'next' : 'prev');
    },
    [navigateTo],
  );

  const handleJumpIndex = useCallback(() => {
    if (pageRef.current === 0) return;
    navigateTo(0, 'prev');
  }, [navigateTo]);

  const handleJumpEgg = useCallback(
    (eggIndex: number) => {
      const target = eggIndexToTargetPage(eggIndex);
      navigateTo(target, 'next');
    },
    [navigateTo],
  );

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const ac = new AbortController();
    window.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (activeSheet.value !== 'eggs') return;
        const activeEl = document.activeElement;
        if (activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement) return;
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleStep(1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handleStep(-1);
        } else if (e.key === 'Home') {
          e.preventDefault();
          handleJumpIndex();
        }
      },
      { signal: ac.signal },
    );
    return () => ac.abort();
  }, [handleJumpIndex, handleStep, isOpen]);

  if (!isOpen) return null;

  const found = foundEggs.value;
  const stamps = holidayStamps.value;
  const earnedStamps = HOLIDAY_STAMPS.filter((s) => typeof stamps[s.key] === 'number').length;
  const annualArchive = visitorMe.value?.annualGingerbreadArchive ?? [];
  const metYears = metAnnualResidents.value;

  const canPrev = canStepBookPage(page, -1, isSpread);
  const canNext = canStepBookPage(page, 1, isSpread);
  const pageLabel = formatBookPageLabel(page, isSpread);

  const handlePointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    swipeRef.current = { id: e.pointerId, startX: e.clientX, startY: e.clientY };
  };

  const handlePointerUp = (e: PointerEvent) => {
    const start = swipeRef.current;
    swipeRef.current = null;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.startX;
    const dy = e.clientY - start.startY;
    if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      handleStep(dx < 0 ? 1 : -1);
    }
  };

  const handlePointerCancel = () => {
    swipeRef.current = null;
  };

  const handleMysteryTap = () => {
    setMysteryGlint(true);
    uiTick(91, 0.12);
    if (glintTimerRef.current !== null) clearTimeout(glintTimerRef.current);
    glintTimerRef.current = setTimeout(() => {
      glintTimerRef.current = null;
      setMysteryGlint(false);
    }, 760);
  };

  const renderIndexList = () => (
    <ul id="eggList" class="egg-list book-index-list">
      {EGG_BOOK_ENTRIES.map((entry) => {
        const got = found.has(entry.key);
        return (
          <li key={entry.key} class={got ? 'egg-row got' : 'egg-row'} data-egg-key={entry.key}>
            <button type="button" class="egg-row-btn" onClick={() => handleJumpEgg(entry.index)}>
              <div class="egg-row-top">
                <span class="book-index-num">{entry.roman}</span>
                <b class="egg-row-name">{got ? entry.name : '未见其详'}</b>
                <span class="book-index-dots" aria-hidden="true" />
                <span class={got ? 'book-index-mark is-got' : 'book-index-mark'} aria-hidden="true">
                  {got ? '✦' : '·'}
                </span>
              </div>
              <span class="egg-row-hint">{entry.hint}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  const renderStampsSection = () => (
    <section class="holiday-stamps-section" aria-label="岁时藏书印">
      <div class="holiday-stamps-head">
        <h3 class="holiday-stamps-title">
          <span class="book-fleuron" aria-hidden="true">
            ✦
          </span>
          <span>岁时藏书印</span>
        </h3>
        <span class="holiday-stamps-count">
          {earnedStamps} / {HOLIDAY_STAMPS.length}
        </span>
      </div>
      <ul id="holidayStampList" class="holiday-stamp-list">
        {HOLIDAY_STAMPS.map((stamp) => {
          const earnedYear = stamps[stamp.key];
          const got = typeof earnedYear === 'number';
          return (
            <li
              key={stamp.key}
              class={got ? 'stamp-row got' : 'stamp-row'}
              data-stamp-key={stamp.key}
            >
              <span class="stamp-wax" aria-hidden="true">
                {got ? (
                  <img
                    class="stamp-wax-img"
                    src={BOOK_ASSET_URLS.waxSeal}
                    alt=""
                    width={36}
                    height={36}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <Icon name="lock" />
                )}
              </span>
              <div class="stamp-copy">
                <b class="stamp-row-head">
                  <span>{stamp.name}</span>
                  <em class="stamp-date">{got ? `${earnedYear} 年` : stamp.dateLabel}</em>
                </b>
                <span>{stamp.hint}</span>
              </div>
            </li>
          );
        })}
      </ul>
      <div class="book-appendix-slot" data-appendix-slot="annual-residents">
        <div class="annual-residents-head">
          <h4 class="annual-residents-title">
            <span class="book-fleuron" aria-hidden="true">
              ✦
            </span>
            <span>年度姜饼人</span>
          </h4>
          {annualArchive.length > 0 ? (
            <span class="holiday-stamps-count">{annualArchive.length} 位</span>
          ) : null}
        </div>
        {annualArchive.length === 0 ? (
          <p class="annual-residents-empty">圣诞将至时由小火车送来</p>
        ) : (
          <ul id="annualResidentList" class="annual-resident-list">
            {annualArchive.map((resident) => {
              const met = metYears.has(resident.year);
              const scarfMeta = GINGERBREAD_SCARF_META.find((m) => m.key === resident.scarfColor);
              return (
                <li
                  key={resident.year}
                  class={met ? 'annual-resident-row got' : 'annual-resident-row'}
                  data-resident-year={resident.year}
                >
                  <span class="stamp-wax annual-resident-seal" aria-hidden="true">
                    {met ? (
                      <img
                        class="stamp-wax-img"
                        src={BOOK_ASSET_URLS.waxSeal}
                        alt=""
                        width={32}
                        height={32}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <span
                        class="annual-scarf-dot"
                        style={{ backgroundColor: scarfMeta?.hex ?? '#8e242c' }}
                      />
                    )}
                  </span>
                  <div class="stamp-copy">
                    <b class="stamp-row-head">
                      <span>{resident.name}</span>
                      <em class="stamp-date">{resident.year} 年</em>
                    </b>
                    <span>{resident.blessing}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );

  const renderEntryLeaf = (entry: EggBookEntry, side: 'single' | 'left' | 'right') => {
    const got = found.has(entry.key);
    const focused = isSpread && page === entry.page;
    return (
      <article
        class={`book-leaf book-entry-leaf is-${side}${got ? ' is-got' : ''}${focused ? ' is-focused' : ''}`}
        data-book-page={entry.page}
        data-egg-page={entry.key}
      >
        <div class="book-roman-header">
          <span class="book-roman-line" aria-hidden="true" />
          <span class="book-roman-star" aria-hidden="true">
            ✦
          </span>
          <span class="book-roman-num">{entry.roman}</span>
          <span class="book-roman-star" aria-hidden="true">
            ✦
          </span>
          <span class="book-roman-line" aria-hidden="true" />
        </div>

        <div class="book-plate-frame">
          <img
            class={got ? 'book-illo book-plate-img is-got' : 'book-illo book-plate-img is-locked'}
            src={got ? entry.imageUrl : BOOK_ASSET_URLS.lockedPlate}
            alt={got ? entry.name : '未见其详'}
            width={600}
            height={450}
            loading="lazy"
            decoding="async"
          />
          {got ? (
            <img
              class="book-wax-seal"
              src={BOOK_ASSET_URLS.waxSeal}
              alt=""
              aria-hidden="true"
              width={128}
              height={128}
              loading="lazy"
              decoding="async"
            />
          ) : null}
        </div>

        <div class="book-entry-copy">
          <BookFlourish compact />

          <h3 class={got ? 'book-entry-title' : 'book-entry-title is-undiscovered'}>
            {got ? entry.name : '未见其详'}
          </h3>

          {!got ? <p class="book-locked-caption">— 尚未解锁 —</p> : null}

          <p class="book-entry-hint">{entry.hint}</p>
        </div>

        <BookFooterOrnament />
      </article>
    );
  };

  const renderMysteryLeaf = (side: 'single' | 'right') => (
    <article
      class={`book-leaf book-mystery-leaf is-${side}`}
      data-book-page={BOOK_MAX_PAGE}
      data-mystery-page="true"
    >
      <div class="book-roman-header">
        <span class="book-roman-line" aria-hidden="true" />
        <span class="book-roman-star" aria-hidden="true">
          ✦
        </span>
        <span class="book-roman-num">{MYSTERY_ROMAN_NUMERAL}</span>
        <span class="book-roman-star" aria-hidden="true">
          ✦
        </span>
        <span class="book-roman-line" aria-hidden="true" />
      </div>

      <div class="book-plate-frame">
        <button
          id="eggBookMysteryStar"
          type="button"
          class="book-mystery-star-btn"
          aria-label="轻触留白星印"
          onClick={handleMysteryTap}
        >
          <img
            class={
              mysteryGlint
                ? 'book-illo book-plate-img is-mystery is-glint'
                : 'book-illo book-plate-img is-mystery'
            }
            src={BOOK_ASSET_URLS.mysteryPlate}
            alt="XIV · 留白星图"
            width={600}
            height={450}
            loading="lazy"
            decoding="async"
          />
        </button>
      </div>

      <div class="book-entry-copy">
        <BookFlourish compact />
        <h3 class="book-entry-title book-mystery-q">？</h3>
      </div>

      <BookFooterOrnament />
    </article>
  );

  const renderPageByNumber = (pageNum: number, side: 'single' | 'left' | 'right') => {
    if (pageNum === BOOK_MAX_PAGE) {
      return renderMysteryLeaf(side === 'left' ? 'single' : side);
    }
    const entry = EGG_BOOK_ENTRIES[pageNum - 1];
    if (!entry) return null;
    return renderEntryLeaf(entry, side);
  };

  const spreadPages = isSpread ? spreadToPages(pageToSpreadIndex(page)) : null;
  const stageTurnClass =
    turnDir === 'next' ? 'is-turn-next' : turnDir === 'prev' ? 'is-turn-prev' : '';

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
        id="eggPanel"
        open
        aria-modal="true"
        aria-label="雪夜异闻录 · 彩蛋图鉴"
        class={`antique-book${isSpread ? ' is-spread' : ' is-single'}`}
        data-layout={isSpread ? 'spread' : 'single'}
        data-page={page}
      >
        <div class="book-cover">
          <BrassCorner pos="tl" />
          <BrassCorner pos="tr" />
          <BrassCorner pos="bl" />
          <BrassCorner pos="br" />

          <button
            id="eggPanelClose"
            class="book-close-btn"
            type="button"
            aria-label="关闭"
            onClick={closeSheet}
          >
            <span class="book-close-medallion" aria-hidden="true">
              <Icon name="close" />
            </span>
          </button>

          <div class="book-pages-block">
            <span class="book-ribbon" aria-hidden="true" />
            {isSpread ? <span class="book-ribbon-tail" aria-hidden="true" /> : null}

            <div
              class="book-viewport"
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
            >
              <div key={turnSeq} class={`book-stage ${stageTurnClass}`.trim()}>
                {isSpread ? (
                  spreadPages === 'index' ? (
                    <>
                      <div class="book-leaf book-index-leaf is-left" data-book-page={0}>
                        <div class="book-index-header">
                          <h2 class="book-index-title">雪夜异闻录 · 总目</h2>
                          <span id="eggPanelSub" class="book-tally">
                            已录 {found.size} / {EGG_TOTAL}
                          </span>
                        </div>
                        {renderIndexList()}
                      </div>
                      <div class="book-spine" aria-hidden="true" />
                      <div class="book-leaf book-appendix-leaf is-right" data-book-page="appendix">
                        <div class="book-titleplate">
                          <p class="book-titleplate-kicker">WINTER NIGHT CHRONICLE</p>
                          <h3>雪夜异闻录</h3>
                          <BookFlourish compact />
                        </div>
                        {renderStampsSection()}
                        <div class="book-open-cta">
                          <button
                            id="eggBookStartBtn"
                            type="button"
                            class="book-open-btn"
                            onClick={() => navigateTo(1, 'next')}
                          >
                            <span>翻阅正文 →</span>
                          </button>
                        </div>
                      </div>
                    </>
                  ) : spreadPages ? (
                    <>
                      {renderPageByNumber(spreadPages[0], 'left')}
                      <div class="book-spine" aria-hidden="true" />
                      {renderPageByNumber(spreadPages[1], 'right')}
                    </>
                  ) : null
                ) : page === 0 ? (
                  <div class="book-leaf book-index-leaf is-single" data-book-page={0}>
                    <div class="book-index-header">
                      <h2 class="book-index-title">雪夜异闻录 · 总目</h2>
                      <span id="eggPanelSub" class="book-tally">
                        已录 {found.size} / {EGG_TOTAL}
                      </span>
                    </div>
                    {renderIndexList()}
                    {renderStampsSection()}
                  </div>
                ) : (
                  renderPageByNumber(page, 'single')
                )}
              </div>

              {page > 0 && canPrev ? (
                <button
                  type="button"
                  class="book-corner-btn is-prev"
                  aria-label="翻回上一页"
                  onClick={() => handleStep(-1)}
                />
              ) : null}
              {page > 0 && canNext ? (
                <button
                  type="button"
                  class="book-corner-btn is-next"
                  aria-label="翻到下一页"
                  onClick={() => handleStep(1)}
                />
              ) : null}

              <nav class="book-nav" aria-label="图鉴翻页">
                <button
                  id="eggBookPrevBtn"
                  type="button"
                  class="book-nav-btn"
                  disabled={!canPrev}
                  aria-label="上一页"
                  onClick={() => handleStep(-1)}
                >
                  ← 上一页
                </button>
                <button
                  id="eggBookIndexBtn"
                  type="button"
                  class={page === 0 ? 'book-nav-btn is-index is-active' : 'book-nav-btn is-index'}
                  aria-label="返回总目"
                  onClick={handleJumpIndex}
                >
                  总目
                </button>
                <span id="eggBookPageLabel" class="book-page-label">
                  {pageLabel}
                </span>
                <button
                  id="eggBookNextBtn"
                  type="button"
                  class="book-nav-btn"
                  disabled={!canNext}
                  aria-label="下一页"
                  onClick={() => handleStep(1)}
                >
                  下一页 →
                </button>
              </nav>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
