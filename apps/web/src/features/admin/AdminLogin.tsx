import { startAuthentication } from '@simplewebauthn/browser';
import { useState } from 'preact/hooks';
import { beginPasskeyLogin, loginAdmin, verifyPasskeyLogin } from '../../core/admin-api.js';
import { ApiError } from '../../core/api.js';
import { Icon } from '../../ui/Icons.js';
import { supportsPasskeys } from './helpers.js';

interface AdminLoginProps {
  readonly passkeyCount: number;
  readonly onAuthenticated: () => void;
}

export function AdminLogin({ passkeyCount, onAuthenticated }: AdminLoginProps) {
  const canUsePasskey = supportsPasskeys() && passkeyCount > 0;
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePasskeyLogin = async () => {
    setError(null);
    setBusy(true);
    try {
      const { challengeId, options } = await beginPasskeyLogin();
      const response = await startAuthentication({ optionsJSON: options });
      await verifyPasskeyLogin({ challengeId, response });
      onAuthenticated();
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError('登录尝试次数过多，请稍后再试。');
      } else {
        setError(err instanceof Error ? err.message : '通行密钥验证未完成，请使用主密码登录。');
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordLogin = async (e: Event) => {
    e.preventDefault();
    setError(null);
    if (!password) {
      setError('请输入主密码。');
      return;
    }

    setBusy(true);
    try {
      await loginAdmin(password);
      onAuthenticated();
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError('失败次数过多，账户已暂时限流，请稍后再试。');
      } else {
        setError(err instanceof Error ? err.message : '主密码不正确。');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="panel" id="loginPanel" aria-label="管理员登录">
      <div class="panel-head">
        <h2 class="panel-title">
          <Icon name="lock" />
          管理员登录
        </h2>
      </div>

      {canUsePasskey ? (
        <>
          <button
            id="passkeyLoginBtn"
            type="button"
            class="btn btn-primary btn-block"
            disabled={busy}
            onClick={() => void handlePasskeyLogin()}
          >
            <Icon name="key" />
            <span>使用通行密钥一键登录</span>
          </button>
          <div class="auth-divider">或使用主密码登录</div>
        </>
      ) : null}

      <form onSubmit={(e) => void handlePasswordLogin(e)}>
        <label class="field">
          <span class="field-label">主密码</span>
          <input
            id="loginPassword"
            type="password"
            autoComplete="current-password"
            value={password}
            onInput={(e) => setPassword((e.currentTarget as HTMLInputElement).value)}
            placeholder="输入管理员主密码"
          />
        </label>

        <button
          id="loginSubmitBtn"
          type="submit"
          class={canUsePasskey ? 'btn btn-ghost btn-block' : 'btn btn-primary btn-block'}
          disabled={busy}
        >
          {busy ? '正在验证…' : '登录管理台'}
        </button>
      </form>

      {error ? (
        <p class="msg msg-err" role="alert" id="loginError">
          {error}
        </p>
      ) : null}
    </section>
  );
}
