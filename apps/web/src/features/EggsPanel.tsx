import { EGG_TOTAL, HOLIDAY_STAMPS } from '@anson-tree/shared';
import { EGG_DEFS } from '../core/constants.js';
import { activeSheet, closeSheet, foundEggs, holidayStamps } from '../core/store.js';
import { Icon } from '../ui/Icons.js';
import { Sheet } from '../ui/Sheet.js';

export function EggsPanel() {
  if (activeSheet.value !== 'eggs') return null;

  const found = foundEggs.value;
  const stamps = holidayStamps.value;
  const earnedStamps = HOLIDAY_STAMPS.filter((s) => typeof stamps[s.key] === 'number').length;

  return (
    <Sheet
      id="eggPanel"
      scrimId="eggScrim"
      showScrim
      ariaLabel="彩蛋图鉴"
      title="彩蛋图鉴"
      titleIcon="sparkle"
      onClose={closeSheet}
    >
      <p id="eggPanelSub" class="panel-sub">
        已发现 {found.size} / {EGG_TOTAL} 个彩蛋
      </p>
      <ul id="eggList" class="egg-list">
        {EGG_DEFS.map((def) => {
          const got = found.has(def.key);
          return (
            <li key={def.key} class={got ? 'egg-row got' : 'egg-row'}>
              <Icon name={got ? 'sparkle' : 'lock'} />
              <div>
                <b>{got ? def.name : '还没发现'}</b>
                <span>{def.hint}</span>
              </div>
            </li>
          );
        })}
      </ul>
      <section class="holiday-stamps-section" aria-label="圣诞限定印章">
        <div class="holiday-stamps-head">
          <h3 class="holiday-stamps-title">
            <Icon name="gift" />
            <span>圣诞限定印章</span>
          </h3>
          <span class="holiday-stamps-count">
            {earnedStamps} / {HOLIDAY_STAMPS.length}
          </span>
        </div>
        <ul id="holidayStampList" class="egg-list holiday-stamp-list">
          {HOLIDAY_STAMPS.map((stamp) => {
            const earnedYear = stamps[stamp.key];
            const got = typeof earnedYear === 'number';
            return (
              <li
                key={stamp.key}
                class={got ? 'stamp-row got' : 'stamp-row'}
                data-stamp-key={stamp.key}
              >
                <Icon name={got ? 'star' : 'lock'} />
                <div>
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
      </section>
    </Sheet>
  );
}
