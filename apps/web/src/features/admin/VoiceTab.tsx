import {
  type AdminVoiceCapsuleInfo,
  MAX_VOICE_BYTES,
  MAX_VOICE_DURATION_SEC,
  MAX_VOICE_TITLE_LEN,
  type VoiceTriggerMode,
} from '@anson-tree/shared';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { deleteAdminVoice, patchAdminVoice, uploadAdminVoice } from '../../core/admin-api.js';
import { Icon } from '../../ui/Icons.js';

interface VoiceTabProps {
  readonly capsule: AdminVoiceCapsuleInfo | null;
  readonly onChanged: (capsule: AdminVoiceCapsuleInfo | null) => void;
}

interface RecorderCapability {
  readonly supported: boolean;
  readonly mimeType: string;
  readonly ext: string;
  readonly reason?: string;
}

const PREFERRED_RECORD_MIMES: readonly { readonly mime: string; readonly ext: string }[] = [
  { mime: 'audio/webm;codecs=opus', ext: 'webm' },
  { mime: 'audio/webm', ext: 'webm' },
  { mime: 'audio/mp4', ext: 'm4a' },
  { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
];

export function detectVoiceRecorderSupport(): RecorderCapability {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      supported: false,
      mimeType: '',
      ext: '',
      reason: '当前环境不支持录音，请使用本地上传。',
    };
  }
  const ua = navigator.userAgent || '';
  if (/MicroMessenger/i.test(ua)) {
    return {
      supported: false,
      mimeType: '',
      ext: '',
      reason: '微信内置浏览器暂不支持网页录音，请直接上传手机里的音频文件。',
    };
  }
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      supported: false,
      mimeType: '',
      ext: '',
      reason: '当前浏览器不支持麦克风录制，请直接上传本地音频。',
    };
  }
  const isSupportedFn =
    typeof MediaRecorder.isTypeSupported === 'function'
      ? (m: string) => MediaRecorder.isTypeSupported(m)
      : () => true;

  for (const candidate of PREFERRED_RECORD_MIMES) {
    try {
      if (isSupportedFn(candidate.mime)) {
        return { supported: true, mimeType: candidate.mime, ext: candidate.ext };
      }
    } catch {
      // Try next codec
    }
  }
  return { supported: true, mimeType: '', ext: 'webm' };
}

const TRIGGER_OPTIONS: readonly { readonly mode: VoiceTriggerMode; readonly label: string }[] = [
  { mode: 'always', label: '全时段可听' },
  { mode: 'after_letter', label: '寄信后解锁' },
  { mode: 'christmas_only', label: '仅 12/24–25' },
];

function formatClockSec(sec: number): string {
  const clamped = Math.max(0, Math.min(MAX_VOICE_DURATION_SEC, Math.floor(sec)));
  return `00:${String(clamped).padStart(2, '0')}`;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatMimeShort(mimeType: string): string {
  if (mimeType.includes('wav')) return 'WAV';
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'MP3';
  if (mimeType.includes('mp4') || mimeType.includes('m4a')) return 'M4A';
  if (mimeType.includes('ogg')) return 'OGG';
  if (mimeType.includes('webm')) return 'WebM';
  return 'AUDIO';
}

export function VoiceTab({ capsule, onChanged }: VoiceTabProps) {
  const capability = detectVoiceRecorderSupport();
  const [titleDraft, setTitleDraft] = useState(capsule?.title ?? '树主的冬夜留言');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Recording state (zero blob: URLs; local preview uses WebAudio decodeAudioData)
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedExt, setRecordedExt] = useState('webm');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [micFallbackNote, setMicFallbackNote] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startAtRef = useRef(0);
  const previewCtxRef = useRef<AudioContext | null>(null);
  const previewSrcRef = useRef<AudioBufferSourceNode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const capsuleTitle = capsule?.title;
  useEffect(() => {
    setTitleDraft(capsuleTitle ?? '树主的冬夜留言');
    setConfirmDelete(false);
  }, [capsuleTitle]);

  const stopPreviewAudio = useCallback(() => {
    if (previewSrcRef.current) {
      try {
        previewSrcRef.current.stop();
        previewSrcRef.current.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      previewSrcRef.current = null;
    }
    setPreviewPlaying(false);
  }, []);

  const cleanupRecorder = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupRecorder();
      stopPreviewAudio();
      if (previewCtxRef.current && previewCtxRef.current.state !== 'closed') {
        void previewCtxRef.current.close().catch(() => {});
      }
      previewCtxRef.current = null;
    };
  }, [cleanupRecorder, stopPreviewAudio]);

  const stopRecording = () => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        cleanupRecorder();
      }
    } else {
      cleanupRecorder();
    }
    setRecording(false);
  };

  const handleToggleRecord = async () => {
    if (recording) {
      stopRecording();
      return;
    }
    setErr(null);
    setMsg(null);
    setMicFallbackNote(null);
    stopPreviewAudio();
    setRecordedBlob(null);

    if (!capability.supported) {
      setMicFallbackNote(capability.reason ?? '请使用下方本地音频上传。');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const options = capability.mimeType ? { mimeType: capability.mimeType } : undefined;
      const recorder = new MediaRecorder(stream, options);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || capability.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        if (streamRef.current) {
          for (const track of streamRef.current.getTracks()) track.stop();
          streamRef.current = null;
        }
        recorderRef.current = null;
        setRecording(false);
        if (blob.size > 0) {
          const ext = mime.includes('mp4')
            ? 'm4a'
            : mime.includes('ogg')
              ? 'ogg'
              : capability.ext || 'webm';
          setRecordedExt(ext);
          setRecordedBlob(blob);
        }
      };

      recorder.start(250);
      startAtRef.current = Date.now();
      setRecordSec(0);
      setRecording(true);

      timerRef.current = setInterval(() => {
        const elapsedSec = (Date.now() - startAtRef.current) / 1000;
        setRecordSec(elapsedSec);
        if (elapsedSec >= MAX_VOICE_DURATION_SEC) {
          stopRecording();
        }
      }, 200);
    } catch {
      cleanupRecorder();
      setRecording(false);
      setMicFallbackNote('未获得麦克风权限或设备不可用，请直接使用下方上传本地音频。');
    }
  };

  const handleToggleLocalPreview = async () => {
    if (previewPlaying) {
      stopPreviewAudio();
      return;
    }
    if (!recordedBlob) return;
    setErr(null);
    try {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) {
        setErr('当前浏览器不支持本地解码试听，可直接保存后在下方试听。');
        return;
      }
      if (!previewCtxRef.current || previewCtxRef.current.state === 'closed') {
        previewCtxRef.current = new AC();
      }
      const ctx = previewCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const ab = await recordedBlob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(ab.slice(0));
      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.connect(ctx.destination);
      src.onended = () => {
        if (previewSrcRef.current === src) {
          previewSrcRef.current = null;
          setPreviewPlaying(false);
        }
      };
      previewSrcRef.current = src;
      setPreviewPlaying(true);
      src.start();
    } catch {
      setPreviewPlaying(false);
      setErr('录音本地解码失败，可直接点击保存后试听。');
    }
  };

  const performUpload = async (blob: Blob, filename: string) => {
    setErr(null);
    setMsg(null);
    if (blob.size > MAX_VOICE_BYTES) {
      setErr(`音频文件不能超过 ${Math.round(MAX_VOICE_BYTES / (1024 * 1024))} MB。`);
      return;
    }
    setBusy(true);
    try {
      const res = await uploadAdminVoice({
        audio: blob,
        filename,
        title: titleDraft.trim() || '树主的冬夜留言',
        enabled: capsule ? capsule.enabled : true,
        triggerMode: capsule ? capsule.triggerMode : 'after_letter',
      });
      onChanged(res.capsule);
      stopPreviewAudio();
      setRecordedBlob(null);
      setMsg('语音胶囊已保存并同步到场景。');
    } catch (uploadErr) {
      setErr(uploadErr instanceof Error ? uploadErr.message : '上传语音失败。');
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (ev: Event) => {
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await performUpload(file, file.name || 'voice.wav');
  };

  const handlePatch = async (
    patch: {
      readonly enabled?: boolean;
      readonly triggerMode?: VoiceTriggerMode;
      readonly title?: string;
    },
    successText: string,
  ) => {
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const res = await patchAdminVoice(patch);
      onChanged(res.capsule);
      setMsg(successText);
    } catch (patchErr) {
      setErr(patchErr instanceof Error ? patchErr.message : '更新语音设置失败。');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      await deleteAdminVoice();
      onChanged(null);
      setConfirmDelete(false);
      setMsg('语音胶囊已彻底删除。');
    } catch (delErr) {
      setErr(delErr instanceof Error ? delErr.message : '删除语音失败。');
    } finally {
      setBusy(false);
    }
  };

  const streamUrl = capsule
    ? `/api/admin/voice/stream?v=${encodeURIComponent(capsule.updatedAt)}`
    : null;

  return (
    <div id="voicePanel">
      <section class="panel" id="adminVoiceUploadCard">
        <div class="panel-head">
          <h2 class="panel-title">
            <Icon name="cassette" />
            <span>录制或上传语音</span>
          </h2>
          <span class="status-badge is-muted">最长 30 秒 · ≤ 2 MB</span>
        </div>

        <label class="field">
          <span class="field-label">磁带标题</span>
          <input
            id="adminVoiceTitleInput"
            type="text"
            maxLength={MAX_VOICE_TITLE_LEN}
            value={titleDraft}
            onInput={(e) => setTitleDraft((e.currentTarget as HTMLInputElement).value)}
            placeholder="树主的冬夜留言"
          />
        </label>

        {capability.supported ? (
          <div class="voice-record-box">
            <div class="voice-record-row">
              <button
                id="adminVoiceRecordBtn"
                type="button"
                class={recording ? 'btn btn-danger' : 'btn btn-primary'}
                disabled={busy}
                onClick={() => void handleToggleRecord()}
              >
                <Icon name={recording ? 'stop' : 'mic'} />
                <span>{recording ? '停止录制' : '录制语音（最长 30 秒）'}</span>
              </button>
              <span class="voice-timer" id="adminVoiceTimer">
                {formatClockSec(recordSec)} / 00:{MAX_VOICE_DURATION_SEC}
              </span>
            </div>

            {recordedBlob ? (
              <div class="voice-draft-actions">
                <button
                  id="adminVoiceLocalPreviewBtn"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => void handleToggleLocalPreview()}
                >
                  <Icon name={previewPlaying ? 'stop' : 'play'} />
                  <span>{previewPlaying ? '停止试听' : '试听录音'}</span>
                </button>
                <button
                  id="adminVoiceSaveRecordedBtn"
                  type="button"
                  class="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => void performUpload(recordedBlob, `recording.${recordedExt}`)}
                >
                  <Icon name="upload" />
                  <span>保存录音</span>
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => {
                    stopPreviewAudio();
                    setRecordedBlob(null);
                    setRecordSec(0);
                  }}
                >
                  <span>重录</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {!capability.supported || micFallbackNote ? (
          <p class="msg msg-muted">{micFallbackNote ?? capability.reason}</p>
        ) : null}

        <div class="voice-upload-row">
          <input
            ref={fileInputRef}
            id="adminVoiceFileInput"
            class="voice-file-input"
            type="file"
            accept=".webm,.m4a,.mp4,.ogg,.mp3,.wav,audio/*"
            disabled={busy || recording}
            onChange={(e) => void handleFileChange(e)}
          />
          <button
            id="adminVoicePickFileBtn"
            type="button"
            class="btn btn-ghost btn-block"
            disabled={busy || recording}
            onClick={() => fileInputRef.current?.click()}
          >
            <Icon name="upload" />
            <span>{busy ? '正在校验并保存…' : '上传本地音频（WAV / MP3 / M4A / OGG / WebM）'}</span>
          </button>
        </div>

        {msg ? (
          <output id="adminVoiceMsg" class="msg msg-ok">
            {msg}
          </output>
        ) : null}
        {err ? (
          <p id="adminVoiceErr" class="msg msg-err" role="alert">
            {err}
          </p>
        ) : null}
      </section>

      {capsule ? (
        <section class="panel" id="adminVoiceManageCard">
          <div class="panel-head">
            <h2 class="panel-title">
              <Icon name="volume" />
              <span>当前语音胶囊</span>
            </h2>
            <span class={capsule.enabled ? 'status-badge is-ok' : 'status-badge is-muted'}>
              {capsule.enabled ? '已启用' : '已停用'}
            </span>
          </div>

          <div class="tags voice-meta-tags">
            <span class="tag tag-gold">{(capsule.durationMs / 1000).toFixed(1)} 秒</span>
            <span class="tag tag-anon">{formatMimeShort(capsule.mimeType)}</span>
            <span class="tag tag-anon">{formatSize(capsule.sizeBytes)}</span>
          </div>

          {streamUrl ? (
            <div class="voice-audio-wrap">
              {/* biome-ignore lint/a11y/useMediaCaption: owner personal voice message preview */}
              <audio id="adminVoiceAudio" controls preload="metadata" src={streamUrl} />
            </div>
          ) : null}

          <div class="voice-control-row">
            <button
              id="adminVoiceSaveTitleBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              disabled={busy || !titleDraft.trim() || titleDraft.trim() === capsule.title}
              onClick={() => void handlePatch({ title: titleDraft.trim() }, '磁带标题已更新。')}
            >
              <span>保存标题</span>
            </button>
            <button
              id="adminVoiceEnabledToggle"
              type="button"
              role="switch"
              aria-checked={capsule.enabled}
              class={capsule.enabled ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'}
              disabled={busy}
              onClick={() =>
                void handlePatch(
                  { enabled: !capsule.enabled },
                  capsule.enabled ? '语音胶囊已停用。' : '语音胶囊已启用。',
                )
              }
            >
              <span>{capsule.enabled ? '启用中 · 点此停用' : '已停用 · 点此启用'}</span>
            </button>
          </div>

          <div class="field voice-trigger-field">
            <span class="field-label">解锁条件</span>
            <div
              id="adminVoiceTriggerSelect"
              class="voice-trigger-seg"
              role="radiogroup"
              aria-label="语音解锁条件"
              data-value={capsule.triggerMode}
            >
              {TRIGGER_OPTIONS.map((opt) => {
                const active = capsule.triggerMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    // biome-ignore lint/a11y/useSemanticElements: touch-friendly segmented trigger control
                    role="radio"
                    aria-checked={active}
                    data-trigger={opt.mode}
                    class={active ? 'voice-seg-btn active' : 'voice-seg-btn'}
                    disabled={busy}
                    onClick={() => {
                      if (!active) {
                        void handlePatch(
                          { triggerMode: opt.mode },
                          `解锁条件已切换为「${opt.label}」。`,
                        );
                      }
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div class="voice-danger-row">
            {confirmDelete ? (
              <>
                <button
                  id="adminVoiceConfirmDeleteBtn"
                  type="button"
                  class="btn btn-danger btn-sm"
                  disabled={busy}
                  onClick={() => void handleDelete()}
                >
                  <Icon name="trash" />
                  <span>确认彻底删除</span>
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                >
                  <span>取消</span>
                </button>
              </>
            ) : (
              <button
                id="adminVoiceDeleteBtn"
                type="button"
                class="btn btn-danger btn-sm"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Icon name="trash" />
                <span>删除语音</span>
              </button>
            )}
          </div>
        </section>
      ) : (
        <p class="empty-state">尚未上传语音胶囊，录制或上传后将自动出现在主场景信箱旁。</p>
      )}
    </div>
  );
}
