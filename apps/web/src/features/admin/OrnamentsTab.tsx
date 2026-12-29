import type { AdminOrnament } from '@anson-tree/shared';
import { useState } from 'preact/hooks';
import { PHOTO_URL_RE } from '../../core/constants.js';
import { Icon } from '../../ui/Icons.js';
import { formatAdminTime, ornamentColorLabel, ornamentTypeLabel } from './helpers.js';

interface OrnamentsTabProps {
  readonly items: readonly AdminOrnament[];
  readonly onDelete: (id: string) => Promise<void>;
}

export function OrnamentsTab({ items, onDelete }: OrnamentsTabProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (items.length === 0) {
    return <div class="empty-state">树上还没有装饰</div>;
  }

  const handleConfirmDelete = async (id: string) => {
    setBusyId(id);
    try {
      await onDelete(id);
      setConfirmId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div class="list" id="ornamentsList">
      {items.map((item) => {
        const who = item.system
          ? '圣诞老人'
          : item.anonymous || !item.name
            ? '匿名朋友'
            : item.name;
        const safePhoto =
          item.type === 'photo' && item.photoUrl && PHOTO_URL_RE.test(item.photoUrl)
            ? item.photoUrl
            : null;
        const isConfirming = confirmId === item.id;
        const isBusy = busyId === item.id;

        return (
          <article key={item.id} class="item-card" data-ornament-id={item.id}>
            <div class="item-meta">
              <Icon name={item.type === 'photo' ? 'photo' : item.type} />
              <span>{formatAdminTime(item.createdAt)}</span>
            </div>
            <div class="item-text">
              {ornamentColorLabel(item.color)}
              {ornamentTypeLabel(item.type)}
              {item.blessing ? ` · ${item.blessing}` : ''}
            </div>
            {safePhoto ? (
              <img class="orn-photo-thumb" src={safePhoto} alt="相片挂饰缩略图" />
            ) : null}
            <div class="item-foot">
              <div class="tags">
                <span
                  class={
                    item.system ? 'tag tag-gold' : item.anonymous ? 'tag tag-anon' : 'tag tag-gold'
                  }
                >
                  {who}
                </span>
                {typeof item.score === 'number' ? (
                  <span class="tag tag-gold">{item.score} 题</span>
                ) : null}
                {typeof item.holidayYear === 'number' ? (
                  <span class="tag tag-gold">✦ {item.holidayYear} 圣诞日</span>
                ) : null}
              </div>
              {isConfirming ? (
                <div class="row-actions">
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    disabled={isBusy}
                    onClick={() => setConfirmId(null)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    disabled={isBusy}
                    onClick={() => void handleConfirmDelete(item.id)}
                  >
                    <Icon name="trash" />
                    <span>{isBusy ? '删除中…' : '确认删除'}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  aria-label="删除装饰"
                  onClick={() => setConfirmId(item.id)}
                >
                  <Icon name="trash" />
                  <span>删除</span>
                </button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
