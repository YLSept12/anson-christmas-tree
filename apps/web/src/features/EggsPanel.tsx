import { EGG_TOTAL } from '@anson-tree/shared';
import { EGG_DEFS } from '../core/constants.js';
import { activeSheet, closeSheet, foundEggs } from '../core/store.js';
import { Icon } from '../ui/Icons.js';
import { Sheet } from '../ui/Sheet.js';

export function EggsPanel() {
  if (activeSheet.value !== 'eggs') return null;

  const found = foundEggs.value;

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
    </Sheet>
  );
}
