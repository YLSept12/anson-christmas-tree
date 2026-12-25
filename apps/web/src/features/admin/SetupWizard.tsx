import { type AdminSetupBeginResponse, MIN_ADMIN_PASSWORD_LENGTH } from '@anson-tree/shared';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { beginAdminSetup, completeAdminSetup } from '../../core/admin-api.js';
import { Icon } from '../../ui/Icons.js';
import { QrCanvas } from './QrCanvas.js';
import { copyToClipboard } from './helpers.js';

interface SetupWizardProps {
  readonly onComplete: () => void;
}

export function SetupWizard({ onComplete }: SetupWizardProps) {
  const [setup, setSetup] = useState<AdminSetupBeginResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const [recoveryCodes, setRecoveryCodes] = useState<readonly string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const [savedChecked, setSavedChecked] = useState(false);
  const setupAbortRef = useRef<AbortController | null>(null);

  const loadSetup = useCallback(async () => {
    setupAbortRef.current?.abort();
    const controller = new AbortController();
    setupAbortRef.current = controller;
    setLoading(true);
    setError(null);
    setSetup(null);
    setTotpCode('');
    setCopiedSecret(false);
    try {
      const data = await beginAdminSetup(controller.signal);
      if (controller.signal.aborted) return;
      setSetup(data);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : '初始化失败');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadSetup();
    return () => setupAbortRef.current?.abort();
  }, [loadSetup]);

  const handleCopySecret = async () => {
    if (!setup) return;
    if (await copyToClipboard(setup.totpSecret)) {
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 1800);
    }
  };

  const handleCopyRecoveryCodes = async () => {
    if (!recoveryCodes) return;
    if (await copyToClipboard(recoveryCodes.join('\n'))) {
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 1800);
    }
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (!setup) return;
    setError(null);
    if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
      setError(`主密码至少需要 ${MIN_ADMIN_PASSWORD_LENGTH} 位。`);
      return;
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致。');
      return;
    }
    const cleanCode = totpCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('请输入验证器 App 显示的 6 位数字验证码。');
      return;
    }

    setSubmitting(true);
    try {
      const res = await completeAdminSetup({
        setupToken: setup.setupToken,
        password,
        totpCode: cleanCode,
      });
      setRecoveryCodes(res.recoveryCodes);
    } catch (err) {
      setError(err instanceof Error ? err.message : '初始化失败，请重试。');
    } finally {
      setSubmitting(false);
    }
  };

  if (recoveryCodes) {
    return (
      <section class="panel" id="recoveryPanel" aria-label="恢复码确认">
        <div class="panel-head">
          <h2 class="panel-title">
            <Icon name="shield" />
            保存一次性恢复码
          </h2>
          <span class="status-badge is-warn">仅显示一次</span>
        </div>
        <p class="msg msg-muted">
          手机丢失或无法使用验证器时，可用主密码加以下任一恢复码登录（每个仅限一次）。
        </p>
        <div class="recovery-grid" id="recoveryCodes">
          {recoveryCodes.map((code) => (
            <div key={code} class="recovery-code">
              {code}
            </div>
          ))}
        </div>
        <button
          id="copyRecoveryBtn"
          type="button"
          class="btn btn-ghost btn-block"
          onClick={() => void handleCopyRecoveryCodes()}
        >
          <Icon name={copiedCodes ? 'check' : 'copy'} />
          <span>{copiedCodes ? '已复制全部 8 个恢复码' : '复制全部恢复码'}</span>
        </button>
        <label class="check-row">
          <input
            id="recoverySavedCheck"
            type="checkbox"
            checked={savedChecked}
            onChange={(e) => setSavedChecked((e.currentTarget as HTMLInputElement).checked)}
          />
          <span>我已妥善保存恢复码，进入管理台</span>
        </label>
        <button
          id="enterDashboardBtn"
          type="button"
          class="btn btn-primary btn-block"
          disabled={!savedChecked}
          onClick={onComplete}
        >
          进入管理台
        </button>
      </section>
    );
  }

  return (
    <section class="panel" id="setupPanel" aria-label="首次初始化">
      <div class="panel-head">
        <h2 class="panel-title">
          <Icon name="shield" />
          首次初始化
        </h2>
        <span class="status-badge is-warn">步骤 1 / 2</span>
      </div>

      {loading ? (
        <p class="msg msg-muted">正在生成动态口令密钥…</p>
      ) : setup ? (
        <>
          <div class="qr-wrap">
            <QrCanvas value={setup.otpauthUri} label="管理员验证器二维码" />
            <div class="secret-row">
              <span class="secret-code" id="setupSecret">
                {setup.totpSecret}
              </span>
              <button
                id="copySecretBtn"
                type="button"
                class="btn btn-ghost btn-sm"
                aria-label="复制密钥"
                onClick={() => void handleCopySecret()}
              >
                <Icon name={copiedSecret ? 'check' : 'copy'} />
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)}>
            <label class="field">
              <span class="field-label">主密码（至少 {MIN_ADMIN_PASSWORD_LENGTH} 位）</span>
              <input
                id="setupPassword"
                type="password"
                autoComplete="new-password"
                value={password}
                onInput={(e) => setPassword((e.currentTarget as HTMLInputElement).value)}
                placeholder="设置管理员主密码"
              />
            </label>

            <label class="field">
              <span class="field-label">确认主密码</span>
              <input
                id="setupConfirmPassword"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onInput={(e) => setConfirmPassword((e.currentTarget as HTMLInputElement).value)}
                placeholder="再次输入主密码"
              />
            </label>

            <label class="field">
              <span class="field-label">6 位动态验证码</span>
              <input
                id="setupTotp"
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

            <button
              id="setupSubmitBtn"
              type="submit"
              class="btn btn-primary btn-block"
              disabled={submitting}
            >
              {submitting ? '正在启用…' : '完成初始化'}
            </button>
          </form>
        </>
      ) : null}

      {error ? (
        <p class="msg msg-err" role="alert" id="setupError">
          {error}
        </p>
      ) : null}

      {!loading && (!setup || (error && /过期|重新开始/.test(error))) ? (
        <button
          id="setupRetryBtn"
          type="button"
          class="btn btn-ghost btn-block"
          onClick={() => void loadSetup()}
        >
          重新生成二维码
        </button>
      ) : null}
    </section>
  );
}
