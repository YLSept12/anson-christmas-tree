import { SERVER_VERSION } from '@anson-tree/shared';
import { signal } from '@preact/signals';
import { render } from 'preact';
import './styles/app.css';

const statusText = signal<string>('ready');

function AdminApp() {
  return (
    <main class="flex min-h-svh flex-col items-center justify-center px-6 text-center">
      <h1 class="text-xl tracking-wide text-[var(--gold-300)]">管理台</h1>
      <p class="mt-2 text-sm text-[var(--color-slate)]">
        v{SERVER_VERSION} · {statusText.value}
      </p>
    </main>
  );
}

const root = document.getElementById('admin-app');
if (root) {
  render(<AdminApp />, root);
}
