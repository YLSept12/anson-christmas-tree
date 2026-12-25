import { MIN_ADMIN_PASSWORD_LENGTH } from '@anson-tree/shared';
import { useState } from 'preact/hooks';
import { setupAdmin } from '../../core/admin-api.js';
import { Icon } from '../../ui/Icons.js';

interface SetupWizardProps {
  readonly onComplete: () => void;
}

export function SetupWizard({ onComplete }: SetupWizardProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
      setError(`主密码至少需要 ${MIN_ADMIN_PASSWORD_LENGTH} 位。`);
      return;
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致。');
      return;
    }

    setSubmitting(true);
    try {
      await setupAdmin(password);
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : '初始化失败，请重试。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section class="panel" id="setupPanel" aria-label="首次初始化">
      <div class="panel-head">
        <h2 class="panel-title">
          <Icon name="shield" />
          首次初始化
        </h2>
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

        <button
          id="setupSubmitBtn"
          type="submit"
          class="btn btn-primary btn-block"
          disabled={submitting}
        >
          {submitting ? '正在启用…' : '完成初始化'}
        </button>
      </form>

      {error ? (
        <p class="msg msg-err" role="alert" id="setupError">
          {error}
        </p>
      ) : null}
    </section>
  );
}
