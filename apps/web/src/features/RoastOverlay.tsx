import { sampleMarshmallowColor } from '@anson-tree/shared';
import {
  cancelRoast,
  eatRoast,
  entered,
  photoMode,
  roastDoneness,
  roastSmoking,
  roastStage,
  startRoast,
} from '../core/store.js';
import { Icon } from '../ui/Icons.js';

export function RoastOverlay() {
  if (!entered.value || photoMode.value) return null;
  const stage = roastStage.value;
  if (stage === 'idle') return null;

  const doneness = roastDoneness.value;
  const sample = sampleMarshmallowColor(doneness);
  const pct = Math.round(doneness * 100);

  return (
    <section
      id="roastOverlay"
      class={`roast-overlay ${stage === 'ready' ? 'is-ready' : 'is-roasting'}`}
      aria-label="烤棉花糖"
    >
      {stage === 'roasting' ? (
        <div class="roast-pill">
          <span
            class={`roast-swatch ${roastSmoking.value ? 'is-smoking' : ''}`}
            style={{ backgroundColor: sample.hex }}
            aria-hidden="true"
          />
          <div class="roast-meter" aria-hidden="true">
            <span class="roast-meter-fill" style={{ width: `${Math.max(8, pct)}%` }} />
          </div>
          <button
            id="roastExitBtn"
            type="button"
            class="roast-close-btn"
            aria-label="放下烤签"
            onClick={() => cancelRoast()}
          >
            <Icon name="close" />
          </button>
        </div>
      ) : (
        <div class="roast-ready-bar">
          <span
            class={`roast-swatch ${roastSmoking.value ? 'is-smoking' : ''}`}
            style={{ backgroundColor: sample.hex }}
            aria-hidden="true"
          />
          <button
            id="roastEatBtn"
            type="button"
            class="roast-btn roast-btn-primary"
            onClick={() => eatRoast()}
          >
            吃掉
          </button>
          <button
            id="roastMoreBtn"
            type="button"
            class="roast-btn roast-btn-secondary"
            onClick={() => startRoast({ keepDoneness: true })}
          >
            再烤一会儿
          </button>
          <button
            id="roastCancelBtn"
            type="button"
            class="roast-btn roast-btn-ghost"
            onClick={() => cancelRoast()}
          >
            放下
          </button>
        </div>
      )}
    </section>
  );
}
