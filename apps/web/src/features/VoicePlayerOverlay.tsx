import { useEffect, useRef, useState } from 'preact/hooks';
import {
  cleanMode,
  closeVoicePlayer,
  entered,
  getMusic,
  musicMuted,
  photoMode,
  refreshVisitorMe,
  setVoicePlayingState,
  showToast,
  visitorMe,
  voicePauseSignal,
  voicePlayerOpen,
  voicePlaying,
} from '../core/store.js';
import { Icon } from '../ui/Icons.js';

function formatSec(sec: number): string {
  const safe = Number.isFinite(sec) && sec > 0 ? sec : 0;
  const total = Math.floor(safe);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function VoicePlayerOverlay() {
  const vc = visitorMe.value?.voiceCapsule ?? null;
  const isOpen =
    entered.value &&
    !photoMode.value &&
    !cleanMode.value &&
    voicePlayerOpen.value &&
    Boolean(vc?.available && vc.version);

  const version = isOpen && vc?.version ? vc.version : null;
  const title = vc?.title ?? '树主的冬夜留言';
  const fallbackDuration = vc?.durationSec ?? 0;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(fallbackDuration);

  useEffect(() => {
    setDuration(fallbackDuration);
  }, [fallbackDuration]);

  // Synchronize external pause triggers (e.g. top-left #musicBtn mute)
  const pauseTick = voicePauseSignal.value;
  useEffect(() => {
    if (pauseTick === 0) return;
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
  }, [pauseTick]);

  // Mount/unmount audio stream & listeners strictly when open with an available version
  useEffect(() => {
    if (!isOpen || !version) {
      setCurrentTime(0);
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;

    const ac = new AbortController();
    const { signal } = ac;
    const streamUrl = `/api/voice/stream?v=${encodeURIComponent(version)}`;

    setCurrentTime(0);
    setDuration(fallbackDuration);

    audio.addEventListener(
      'loadedmetadata',
      () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setDuration(audio.duration);
        }
      },
      { signal },
    );

    audio.addEventListener(
      'timeupdate',
      () => {
        setCurrentTime(audio.currentTime || 0);
      },
      { signal },
    );

    audio.addEventListener(
      'play',
      () => {
        if (getMusic()?.muted || musicMuted.value) {
          audio.pause();
          setVoicePlayingState(false);
          showToast('当前已静音，请先点左上角开启声音');
          return;
        }
        setVoicePlayingState(true);
      },
      { signal },
    );

    audio.addEventListener(
      'pause',
      () => {
        setVoicePlayingState(false);
      },
      { signal },
    );

    audio.addEventListener(
      'ended',
      () => {
        setCurrentTime(0);
        setVoicePlayingState(false);
      },
      { signal },
    );

    audio.addEventListener(
      'error',
      () => {
        if (!audio.getAttribute('src')) return;
        setVoicePlayingState(false);
        void refreshVisitorMe();
      },
      { signal },
    );

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') {
        if (!audio.paused) {
          audio.pause();
        }
        setVoicePlayingState(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility, { signal });

    audio.src = streamUrl;
    audio.preload = 'metadata';

    if (getMusic()?.muted || musicMuted.value) {
      setVoicePlayingState(false);
      showToast('当前已静音，请先点左上角开启声音');
    } else {
      void audio.play().catch(() => {
        if (!signal.aborted) {
          setVoicePlayingState(false);
        }
      });
    }

    return () => {
      ac.abort();
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      setVoicePlayingState(false);
    };
  }, [isOpen, version, fallbackDuration]);

  if (!isOpen) return null;

  const isPlaying = voicePlaying.value;
  const totalSec = duration > 0 ? duration : fallbackDuration;
  const pct = totalSec > 0 ? Math.min(100, Math.max(0, (currentTime / totalSec) * 100)) : 0;

  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!audio.paused) {
      audio.pause();
      return;
    }

    if (getMusic()?.muted || musicMuted.value) {
      showToast('当前已静音，请先点左上角开启声音');
      return;
    }

    if (audio.ended || (totalSec > 0 && audio.currentTime >= totalSec - 0.05)) {
      audio.currentTime = 0;
    }
    void audio.play().catch(() => {
      setVoicePlayingState(false);
    });
  };

  return (
    <section id="voicePlayer" class="voice-player-wrap" aria-label="树主的语音留言">
      {/* biome-ignore lint/a11y/useMediaCaption: personal voice message capsule */}
      <audio ref={audioRef} class="voice-hidden-audio" preload="none" />
      <div class="voice-player-pill">
        <button
          id="voicePlayToggleBtn"
          type="button"
          class={isPlaying ? 'voice-play-btn is-playing' : 'voice-play-btn'}
          aria-label={isPlaying ? '暂停语音' : '播放语音'}
          aria-pressed={isPlaying}
          onClick={handleTogglePlay}
        >
          <Icon name={isPlaying ? 'pause' : 'play'} />
        </button>

        <div class="voice-player-body">
          <div class="voice-player-head">
            <span class="voice-player-title" id="voicePlayerTitle">
              {title}
            </span>
            <span class="voice-player-time" id="voicePlayerTime">
              {formatSec(currentTime)} / {formatSec(totalSec)}
            </span>
          </div>
          <div class="voice-progress" aria-hidden="true">
            <span class="voice-progress-fill" style={{ width: `${pct.toFixed(1)}%` }} />
          </div>
        </div>

        <button
          id="voiceCloseBtn"
          type="button"
          class="voice-close-btn"
          aria-label="关闭语音播放器"
          onClick={() => closeVoicePlayer()}
        >
          <Icon name="close" />
        </button>
      </div>
    </section>
  );
}
