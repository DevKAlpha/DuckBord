/**
 * A card's checklist (story 30): subtasks to tick, with the progress on top.
 * Edits the card draft, like CardLinks: nothing is saved until the card is.
 */
import { useState } from 'react';
import { CHECKLIST_SIZE, checklistProgress, newId, type ChecklistItem } from '@devbord/shared';
import { Button, IconButton, Input, cx } from '../../design';
import { useT } from '../../i18n';

/** Longest subtask text (ChecklistItemSchema). */
const ITEM_MAX = 300;

/**
 * Progress bar of a checklist, shared by the card and the detail. Green once
 * everything is done, like a finished task.
 */
export function ChecklistBar({
  percent,
  label,
  className,
}: {
  percent: number;
  /** Spoken text, e.g. "3 de 5 subtareas hechas". */
  label: string;
  className?: string;
}) {
  return (
    <span
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-label={label}
      className={cx('block h-1.5 overflow-hidden rounded-[2px] bg-surface-3', className)}
    >
      <span
        className="block h-full"
        style={{
          width: `${percent}%`,
          background: percent === 100 ? 'var(--label-green-ink)' : 'var(--accent)',
        }}
      />
    </span>
  );
}

export function CardChecklist({
  items,
  onChange,
}: {
  items: ChecklistItem[];
  onChange: (items: ChecklistItem[]) => void;
}) {
  const t = useT();
  const [text, setText] = useState('');
  // Only a view choice: hiding checked subtasks never changes the card.
  const [hideDone, setHideDone] = useState(false);
  const { done, total, percent } = checklistProgress({ checklist: items });
  const full = items.length >= CHECKLIST_SIZE;
  const shown = hideDone ? items.filter((i) => !i.done) : items;

  const update = (id: string, patch: Partial<ChecklistItem>) =>
    onChange(items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const remove = (id: string) => onChange(items.filter((i) => i.id !== id));

  const add = () => {
    const clean = text.trim();
    if (!clean || full) return;
    onChange([...items, { id: newId(), text: clean, done: false }]);
    setText('');
  };

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 flex w-full items-center gap-2 text-xs font-semibold tracking-wide text-muted uppercase">
        {t('checklist.title')}
        {total > 0 && (
          <span className="normal-case tabular-nums">
            {done}/{total} · {percent}%
          </span>
        )}
      </legend>
      {total > 0 && (
        <div className="flex items-center gap-2">
          <ChecklistBar
            percent={percent}
            label={t('checklist.progress', { done, total })}
            className="flex-1"
          />
          {done > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setHideDone((h) => !h)}>
              {hideDone ? t('checklist.showDone', { n: done }) : t('checklist.hideDone')}
            </Button>
          )}
        </div>
      )}
      {shown.length > 0 && (
        <ul className="flex flex-col gap-1">
          {shown.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-[var(--accent)]"
                aria-label={item.text || t('checklist.item')}
                checked={item.done}
                onChange={(e) => update(item.id, { done: e.target.checked })}
              />
              <Input
                aria-label={t('checklist.item')}
                maxLength={ITEM_MAX}
                className={cx('flex-1', item.done && 'text-muted line-through')}
                value={item.text}
                onChange={(e) => update(item.id, { text: e.target.value })}
                // Emptying a subtask removes it (an empty one cannot be saved).
                onBlur={() => !item.text.trim() && remove(item.id)}
                // Enter would submit (and close) the whole card form.
                onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
              />
              <IconButton
                icon="close"
                label={t('checklist.remove', { text: item.text })}
                onClick={() => remove(item.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="text-xs text-muted">{t('checklist.full', { max: CHECKLIST_SIZE })}</p>
      ) : (
        <div className="flex gap-2">
          <Input
            aria-label={t('checklist.placeholder')}
            placeholder={t('checklist.placeholder')}
            maxLength={ITEM_MAX}
            className="min-w-0 flex-1"
            value={text}
            onChange={(e) => setText(e.target.value)}
            // Enter adds and keeps the focus here, to type subtasks one after another.
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              add();
            }}
          />
          <Button onClick={add} disabled={!text.trim()}>
            {t('checklist.add')}
          </Button>
        </div>
      )}
    </fieldset>
  );
}
