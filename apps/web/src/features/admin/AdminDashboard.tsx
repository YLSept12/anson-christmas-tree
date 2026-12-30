import type {
  AdminAnnualGingerbread,
  AdminOrnament,
  AdminPasskeyInfo,
  AdminVoiceCapsuleInfo,
  CabinLetter,
  QuizConfig,
} from '@anson-tree/shared';
import { useCallback, useEffect, useState } from 'preact/hooks';
import {
  deleteAdminLetter,
  deleteAdminOrnament,
  downloadAdminExport,
  fetchAdminCabin,
  fetchAdminGingerbread,
  fetchAdminLetters,
  fetchAdminOrnaments,
  fetchAdminQuiz,
  fetchAdminVoice,
  fetchPasskeys,
  logoutAdmin,
} from '../../core/admin-api.js';
import { ApiError } from '../../core/api.js';
import { Icon } from '../../ui/Icons.js';
import { LettersTab } from './LettersTab.js';
import { OrnamentsTab } from './OrnamentsTab.js';
import { SettingsTab } from './SettingsTab.js';
import { VoiceTab } from './VoiceTab.js';

type TabKey = 'ornaments' | 'letters' | 'voice' | 'settings';

interface AdminDashboardProps {
  readonly onLoggedOut: () => void;
}

export function AdminDashboard({ onLoggedOut }: AdminDashboardProps) {
  const [tab, setTab] = useState<TabKey>('ornaments');
  const [ornaments, setOrnaments] = useState<readonly AdminOrnament[]>([]);
  const [letters, setLetters] = useState<readonly CabinLetter[]>([]);
  const [passkeys, setPasskeys] = useState<readonly AdminPasskeyInfo[]>([]);
  const [cabinConfigured, setCabinConfigured] = useState(false);
  const [quiz, setQuiz] = useState<QuizConfig | null>(null);
  const [voiceCapsule, setVoiceCapsule] = useState<AdminVoiceCapsuleInfo | null>(null);
  const [gingerbreadItems, setGingerbreadItems] = useState<readonly AdminAnnualGingerbread[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const [ornRes, letRes, pkRes, cabinRes, quizRes, voiceRes, gbRes] = await Promise.all([
          fetchAdminOrnaments(signal),
          fetchAdminLetters(signal),
          fetchPasskeys(signal),
          fetchAdminCabin(signal),
          fetchAdminQuiz(signal),
          fetchAdminVoice(signal),
          fetchAdminGingerbread(signal),
        ]);
        setOrnaments(ornRes.ornaments);
        setLetters(letRes.letters);
        setPasskeys(pkRes);
        setCabinConfigured(cabinRes.configured);
        setQuiz({ passScore: quizRes.passScore, questions: quizRes.questions });
        setVoiceCapsule(voiceRes.capsule);
        setGingerbreadItems(gbRes.items);
      } catch (err) {
        if (signal?.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          onLoggedOut();
          return;
        }
        setError(err instanceof Error ? err.message : '加载管理数据失败。');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [onLoggedOut],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const handleDeleteOrnament = async (id: string) => {
    setError(null);
    try {
      await deleteAdminOrnament(id);
      setOrnaments((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除装饰失败。');
    }
  };

  const handleDeleteLetter = async (id: string) => {
    setError(null);
    try {
      await deleteAdminLetter(id);
      setLetters((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除信件失败。');
    }
  };

  const handleExport = async (format: 'json' | 'csv') => {
    setError(null);
    try {
      await downloadAdminExport(format);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出失败。');
    }
  };

  const handleLogout = async () => {
    try {
      await logoutAdmin();
    } finally {
      onLoggedOut();
    }
  };

  const refreshPasskeysOnly = async () => {
    const list = await fetchPasskeys();
    setPasskeys(list);
  };

  return (
    <div id="adminDashboard">
      <div class="toolbar">
        <div class="toolbar-group">
          <button
            id="adminRefreshBtn"
            type="button"
            class="btn btn-ghost btn-sm"
            aria-label="刷新"
            onClick={() => void loadAll()}
          >
            <Icon name="refresh" />
            <span class="btn-label">刷新</span>
          </button>
          <a href="/" class="btn btn-ghost btn-sm" aria-label="返回圣诞树">
            <Icon name="tree" />
            <span class="btn-label">圣诞树</span>
          </a>
          <button
            id="adminExportJsonBtn"
            type="button"
            class="btn btn-ghost btn-sm"
            aria-label="导出 JSON"
            onClick={() => void handleExport('json')}
          >
            <Icon name="download" />
            <span class="btn-label">JSON</span>
          </button>
          <button
            id="adminExportCsvBtn"
            type="button"
            class="btn btn-ghost btn-sm"
            aria-label="导出 CSV"
            onClick={() => void handleExport('csv')}
          >
            <Icon name="download" />
            <span class="btn-label">CSV</span>
          </button>
          <button
            id="adminLogoutBtn"
            type="button"
            class="btn btn-ghost btn-sm"
            aria-label="退出登录"
            onClick={() => void handleLogout()}
          >
            <Icon name="logout" />
            <span class="btn-label">退出</span>
          </button>
        </div>
      </div>

      <div class="tabs" role="tablist" aria-label="管理分类">
        <button
          id="tabOrnaments"
          type="button"
          role="tab"
          aria-selected={tab === 'ornaments'}
          class={tab === 'ornaments' ? 'tab active' : 'tab'}
          onClick={() => setTab('ornaments')}
        >
          <Icon name="ball" />
          <span>装饰 {ornaments.length}</span>
        </button>
        <button
          id="tabLetters"
          type="button"
          role="tab"
          aria-selected={tab === 'letters'}
          class={tab === 'letters' ? 'tab active' : 'tab'}
          onClick={() => setTab('letters')}
        >
          <Icon name="mail" />
          <span>信件 {letters.length}</span>
        </button>
        <button
          id="tabVoice"
          type="button"
          role="tab"
          aria-selected={tab === 'voice'}
          class={tab === 'voice' ? 'tab active' : 'tab'}
          onClick={() => setTab('voice')}
        >
          <Icon name="cassette" />
          <span>语音</span>
        </button>
        <button
          id="tabSettings"
          type="button"
          role="tab"
          aria-selected={tab === 'settings'}
          class={tab === 'settings' ? 'tab active' : 'tab'}
          onClick={() => setTab('settings')}
        >
          <Icon name="sliders" />
          <span>设置</span>
        </button>
      </div>

      {error ? (
        <p class="msg msg-err" role="alert">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p class="msg msg-muted">正在加载…</p>
      ) : tab === 'ornaments' ? (
        <OrnamentsTab items={ornaments} onDelete={handleDeleteOrnament} />
      ) : tab === 'letters' ? (
        <LettersTab items={letters} onDelete={handleDeleteLetter} />
      ) : tab === 'voice' ? (
        <VoiceTab capsule={voiceCapsule} onChanged={setVoiceCapsule} />
      ) : quiz ? (
        <SettingsTab
          passkeys={passkeys}
          cabinConfigured={cabinConfigured}
          quiz={quiz}
          gingerbreadItems={gingerbreadItems}
          onPasskeysChanged={refreshPasskeysOnly}
          onCabinChanged={setCabinConfigured}
          onQuizChanged={setQuiz}
          onGingerbreadChanged={setGingerbreadItems}
        />
      ) : null}
    </div>
  );
}
