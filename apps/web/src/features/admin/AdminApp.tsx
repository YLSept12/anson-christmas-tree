import type { AuthStatusResponse } from '@anson-tree/shared';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { fetchAuthStatus } from '../../core/admin-api.js';
import { Icon } from '../../ui/Icons.js';
import { AdminDashboard } from './AdminDashboard.js';
import { AdminLogin } from './AdminLogin.js';
import { SetupWizard } from './SetupWizard.js';

export function AdminApp() {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    try {
      const next = await fetchAuthStatus(signal);
      setStatus(next);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : '无法连接服务。');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refreshStatus(controller.signal);
    return () => controller.abort();
  }, [refreshStatus]);

  return (
    <main class="admin-wrap">
      <header class="admin-head">
        <p class="admin-kicker font-en-display">Anson's Christmas Tree</p>
        <h1>
          <Icon name="tree" className="ic-title" />
          Anson的圣诞树管理
        </h1>
      </header>

      {error ? (
        <p class="msg msg-err" role="alert">
          {error}
        </p>
      ) : null}

      {!status ? (
        error ? null : (
          <p class="msg msg-muted">正在检查登录状态…</p>
        )
      ) : !status.initialized ? (
        <SetupWizard onComplete={() => void refreshStatus()} />
      ) : !status.authenticated ? (
        <AdminLogin
          passkeyCount={status.passkeyCount}
          onAuthenticated={() => void refreshStatus()}
        />
      ) : (
        <AdminDashboard onLoggedOut={() => void refreshStatus()} />
      )}
    </main>
  );
}
