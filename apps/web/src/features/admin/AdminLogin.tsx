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

type FallbackMode = 'totp' | 'recovery';

export function AdminLogin({ passkeyCount, onAuthenticated }: AdminLoginProps) {
  const canUsePasskey = supportsPasskeys() && passkeyCount > 0;
  const [mode, setMode] = useState<FallbackMode>('totp');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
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
        setError(err instanceof Error ? err.message : '通行密钥验证未完成，请使用密码登录。');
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

    const payload =
      mode === 'totp'
        ? { password, totpCode: totpCode.replace(/\D/g, '') }
        : { password, recoveryCode: recoveryCode.trim() };

    if (mode === 'totp' && payload.totpCode?.length !== 6) {
      setError('请输入 6 位动态验证码。');
      return;
    }
    if (mode === 'recovery' && !payload.recoveryCode) {
      setError('请输入一次性恢复码。');
      return;
    }

    setBusy(true);
    try {
      await loginAdmin(payload);
      onAuthenticated();
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        setError('失败次数过多，账户已暂时限流，请稍后再试。');
      } else {
        setError(err instanceof Error ? err.message : '密码或验证码不正确。');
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
          <div class="auth-divider">或使用密码兜底</div>
        </>
      ) : null}

      <div class="segmented" aria-label="验证方式">
        <button
          id="modeTotpBtn"
          type="button"
          class={mode === 'totp' ? 'seg active' : 'seg'}
          aria-pressed={mode === 'totp'}
          onClick={() => {
            setMode('totp');
            setError(null);
          }}
        >
          6 位动态码
        </button>
        <button
          id="modeRecoveryBtn"
          type="button"
          class={mode === 'recovery' ? 'seg active' : 'seg'}
          aria-pressed={mode === 'recovery'}
          onClick={() => {
            setMode('recovery');
            setError(null);
          }}
        >
          一次性恢复码
        </button>
      </div>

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

        {mode === 'totp' ? (
          <label class="field" key="totp">
            <span class="field-label">6 位动态码</span>
            <input
              id="loginTotp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              autoComplete="one-time-code"
              value={totpCode}
              onInput={(e) =>
                setTotpCode(
                  (e.currentTarget as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6),
                )
              }
              placeholder="验证器 App 上的 6 位数字"
            />
          </label>
        ) : (
          <label class="field" key="recovery">
            <span class="field-label">一次性恢复码</span>
            <input
              id="loginRecovery"
              type="text"
              autoComplete="off"
              value={recoveryCode}
              onInput={(e) => setRecoveryCode((e.currentTarget as HTMLInputElement).value)}
              placeholder="输入未使用的恢复码"
            />
          </label>
        )}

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
