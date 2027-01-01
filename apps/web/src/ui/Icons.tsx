export type IconName =
  | 'tree'
  | 'ornament'
  | 'star'
  | 'sparkle'
  | 'egg'
  | 'mail'
  | 'home'
  | 'cabin'
  | 'door'
  | 'fire'
  | 'music'
  | 'music-off'
  | 'bell'
  | 'snowflake'
  | 'gift'
  | 'candy'
  | 'ball'
  | 'medal'
  | 'tap'
  | 'check'
  | 'candle'
  | 'sun'
  | 'moon'
  | 'santa'
  | 'book'
  | 'close'
  | 'lock'
  | 'back'
  | 'eye'
  | 'eye-off'
  | 'camera'
  | 'shutter'
  | 'photo'
  | 'volume'
  | 'monitor'
  | 'refresh'
  | 'download'
  | 'logout'
  | 'trash'
  | 'plus'
  | 'key'
  | 'copy'
  | 'shield'
  | 'mic'
  | 'play'
  | 'pause'
  | 'stop'
  | 'upload'
  | 'voice'
  | 'cassette';

// Hand-drawn ink icons served from /assets/icons/<asset>.webp via CSS mask-image
const INK_ICON_MAP: Readonly<Record<string, string>> = {
  music: 'music',
  'music-off': 'music-off',
  camera: 'camera',
  shutter: 'shutter',
  mail: 'mail',
  ornament: 'ornament',
  tree: 'ornament',
  egg: 'egg',
  sparkle: 'egg',
  close: 'close',
  cabin: 'cabin',
  home: 'cabin',
  gift: 'gift',
  voice: 'voice',
  cassette: 'voice',
  play: 'play',
  pause: 'pause',
  ball: 'ball',
  snowflake: 'snowflake',
  lock: 'lock',
};

interface IconProps {
  readonly name: IconName | string;
  readonly className?: string;
}

export function Icon({ name, className = '' }: IconProps) {
  const inkKey = INK_ICON_MAP[name];
  if (inkKey) {
    const cls = className
      ? `ic ic-ink ic-ink-${inkKey} ${className}`
      : `ic ic-ink ic-ink-${inkKey}`;
    return <span class={cls} aria-hidden="true" />;
  }

  const cls = className ? `ic ${className}` : 'ic';
  return (
    <svg class={cls} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {renderFallbackGlyph(name)}
    </svg>
  );
}

function renderFallbackGlyph(name: string) {
  switch (name) {
    case 'star':
      return <path d="m12 3.6 2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8z" />;
    case 'door':
      return (
        <>
          <path d="M6.5 20.5v-16h11v16" />
          <path d="M4.5 20.5h15" />
          <path d="M14.2 12v1.6" />
        </>
      );
    case 'fire':
      return (
        <path d="M12 3.5c.9 2.8 3.9 4.2 3.9 8a3.9 3.9 0 0 1-7.8 0c0-1.8.9-2.8 1.4-3.7.4 1.3.9 1.8 1.4 2.2.4-2.3.2-4.4 1.1-6.5z" />
      );
    case 'bell':
      return (
        <>
          <path d="M6.5 16.5v-5a5.5 5.5 0 0 1 11 0v5l1.6 2.2H4.9z" />
          <path d="M10 20.6a2.1 2.1 0 0 0 4 0" />
        </>
      );
    case 'candy':
      return (
        <>
          <path d="M8.5 20.5V9a3.7 3.7 0 0 1 7.4 0v1.2" />
          <path d="m8.5 14.5 2.8-1.4M8.5 18l2.8-1.4M13.4 9.6l2.5 1.3" />
        </>
      );
    case 'medal':
      return (
        <>
          <circle cx="12" cy="14.6" r="4.9" />
          <path d="M8.8 10.2 6.8 3.8h10.4l-2 6.4" />
        </>
      );
    case 'tap':
      return (
        <>
          <circle cx="12" cy="12" r="7.5" />
          <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
        </>
      );
    case 'check':
      return <path d="m5 12.6 4.6 4.6L19 7.6" />;
    case 'candle':
      return (
        <>
          <path d="M12 3.2c1.4 1.4 1.4 2.9 0 4.3-1.4-1.4-1.4-2.9 0-4.3z" />
          <path d="M9.2 10h5.6v9.5H9.2z" />
          <path d="M7 19.5h10" />
        </>
      );
    case 'sun':
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2.3M12 19.2v2.3M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.3M19.2 12h2.3M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
        </>
      );
    case 'moon':
      return <path d="M19.8 14.4A8 8 0 0 1 9.6 4.2a6.6 6.6 0 1 0 10.2 10.2z" />;
    case 'santa':
      return (
        <>
          <path d="M4.5 19h15" />
          <path d="M6.2 19c0-5.6 2.4-9.6 5.8-10.6 2.2 2.6 4 5.8 4 10.6" />
          <circle cx="18.6" cy="9.5" r="1.9" />
        </>
      );
    case 'book':
      return (
        <>
          <path d="M4.2 5.6a2.4 2.4 0 0 1 2.4-2.4h13.2v14.6H6.6a2.4 2.4 0 0 0-2.4 2.4z" />
          <path d="M4.2 20.2a2.4 2.4 0 0 1 2.4-2.4h13.2V21H6.6a2.4 2.4 0 0 1-2.4-2.4z" />
        </>
      );
    case 'back':
      return (
        <>
          <path d="M9.4 6.2 4.2 12l5.2 5.8H20V6.2z" />
          <path d="m12.4 9.6 4.4 4.8M16.8 9.6l-4.4 4.8" />
        </>
      );
    case 'eye':
      return (
        <>
          <path d="M2.8 12S6.4 5.8 12 5.8 21.2 12 21.2 12 17.6 18.2 12 18.2 2.8 12 2.8 12z" />
          <circle cx="12" cy="12" r="2.8" />
        </>
      );
    case 'eye-off':
      return (
        <>
          <path d="M3.4 3.4l17.2 17.2" />
          <path d="M10.6 6.1c.5-.1 1-.1 1.4-.1 5.6 0 9.2 6.2 9.2 6.2s-1 1.8-2.7 3.4M6.3 7.7C4 9.5 2.8 12.2 2.8 12.2S6.4 18.4 12 18.4c1.5 0 2.9-.4 4.1-1" />
          <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
        </>
      );
    case 'photo':
      return (
        <>
          <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
          <circle cx="9" cy="10" r="1.8" />
          <path d="m4.5 17 4.8-4.5 3.6 3.2 2.8-2.4 3.8 3.7" />
        </>
      );
    case 'volume':
      return (
        <>
          <path d="M4.5 9.5h3.2L12 6v12l-4.3-3.5H4.5z" />
          <path d="M15.4 9.2a4 4 0 0 1 0 5.6M18 6.8a7.4 7.4 0 0 1 0 10.4" />
        </>
      );
    case 'monitor':
      return (
        <>
          <rect x="3.5" y="4.5" width="17" height="11.5" rx="2" />
          <path d="M8.5 20h7M12 16v4" />
        </>
      );
    case 'refresh':
      return (
        <>
          <path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.2" />
          <path d="M19.6 4.2v3.6H16" />
        </>
      );
    case 'download':
      return <path d="M12 4.2v10.6M7.8 10.8 12 15l4.2-4.2M5 19.6h14" />;
    case 'logout':
      return (
        <>
          <path d="M14.4 4.4H7.2a2 2 0 0 0-2 2v11.2a2 2 0 0 0 2 2h7.2" />
          <path d="m16.6 8.4 3.6 3.6-3.6 3.6M20.2 12H10" />
        </>
      );
    case 'trash':
      return <path d="M4.6 7h14.8M9.4 7V4.6h5.2V7M6.8 7l.9 12.6h8.6L17.2 7" />;
    case 'plus':
      return <path d="M12 5v14M5 12h14" />;
    case 'key':
      return (
        <>
          <circle cx="8" cy="14" r="4" />
          <path d="M11 11l8-8M16 6l2.5 2.5M14 8l2 2" />
        </>
      );
    case 'copy':
      return (
        <>
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </>
      );
    case 'shield':
      return <path d="M12 3l7.5 3v6c0 4.5-3.2 7.8-7.5 9-4.3-1.2-7.5-4.5-7.5-9V6L12 3z" />;
    case 'mic':
      return (
        <>
          <rect x="9" y="3.5" width="6" height="10.5" rx="3" />
          <path d="M6 11a6 6 0 0 0 12 0M12 17v3.5M8.8 20.5h6.4" />
        </>
      );
    case 'stop':
      return (
        <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" />
      );
    case 'upload':
      return <path d="M12 15.2V4.6M7.8 8.8 12 4.6l4.2 4.2M5 19.6h14" />;
    default:
      return (
        <>
          <path d="m11 3.5 1.7 5.3 5.3 1.7-5.3 1.7L11 17.5 9.3 12.2 4 10.5l5.3-1.7z" />
          <path d="m18 15.5.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
        </>
      );
  }
}
