import type { CabinLetter } from '@anson-tree/shared';
import { useState } from 'preact/hooks';
import { Icon } from '../../ui/Icons.js';
import { formatAdminTime } from './helpers.js';

interface LettersTabProps {
  readonly items: readonly CabinLetter[];
  readonly onDelete: (id: string) => Promise<void>;
}

export function LettersTab({ items, onDelete }: LettersTabProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (items.length === 0) {
    return <div class="empty-state">信箱里还没有信</div>;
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
    <div class="list" id="lettersList">
      {items.map((item) => {
        const who = item.anonymous || !item.name ? '匿名朋友' : item.name;
        const isConfirming = confirmId === item.id;
        const isBusy = busyId === item.id;

        return (
          <article key={item.id} class="item-card" data-letter-id={item.id}>
            <div class="item-meta">
              <Icon name="mail" />
              <span>{formatAdminTime(item.createdAt)}</span>
            </div>
            <div class="item-text">{item.text}</div>
            <div class="item-foot">
              <div class="tags">
                <span class={item.anonymous ? 'tag tag-anon' : 'tag tag-gold'}>{who}</span>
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
                  aria-label="删除信件"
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
