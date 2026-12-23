import { activeSheet, toastState } from '../core/store.js';
import { Icon } from './Icons.js';

export function Toast() {
  const data = toastState.value;
  if (!data) return null;

  const sheetOpen = activeSheet.value !== null;
  const cls = sheetOpen ? 'toast toast-top' : 'toast';

  return (
    <output id="toast" class={cls} aria-live="polite" key={data.id}>
      <Icon name={data.leadIcon} className="toast-ic" />
      <div class="toast-body">
        <span class="toast-text">{data.text}</span>
      </div>
    </output>
  );
}
