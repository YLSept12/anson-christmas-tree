import { EGG_TOTAL, SERVER_VERSION } from '@anson-tree/shared';
import { signal } from '@preact/signals';
import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import { fetchHealth } from './core/api';
import type { ThemeId } from './scene/types';
import './styles/app.css';

const activeTheme = signal<ThemeId>('emerald');
const healthLabel = signal<string>('connecting');

function App() {
  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal)
      .then((status) => {
        healthLabel.value = status.ok ? `db:${status.db}` : 'unavailable';
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          healthLabel.value = 'offline';
        }
      });
    return () => controller.abort();
  }, []);

  return (
    <main class="flex min-h-svh flex-col items-center justify-center px-6 text-center">
      <h1 class="text-2xl tracking-wide text-[var(--gold-300)]">Anson的圣诞树</h1>
      <p class="mt-2 text-sm text-[var(--color-slate)]">
        v{SERVER_VERSION} · {activeTheme.value} · eggs:{EGG_TOTAL} · {healthLabel.value}
      </p>
    </main>
  );
}

const root = document.getElementById('app');
if (root) {
  render(<App />, root);
}
