import { ORNAMENT_COLOR_META, ORNAMENT_TYPE_META } from '../../core/constants.js';

export function isWeChatBrowser(): boolean {
  return /MicroMessenger/i.test(navigator.userAgent || '');
}

export function supportsPasskeys(): boolean {
  return typeof window.PublicKeyCredential === 'function' && !isWeChatBrowser();
}

export function formatAdminTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return parts.replace(/\//g, '-');
}

export function ornamentTypeLabel(type: string): string {
  if (type === 'photo') return '相框';
  return ORNAMENT_TYPE_META.find((t) => t.key === type)?.label ?? type;
}

export function ornamentColorLabel(color: string): string {
  return ORNAMENT_COLOR_META.find((c) => c.key === color)?.label ?? color;
}
