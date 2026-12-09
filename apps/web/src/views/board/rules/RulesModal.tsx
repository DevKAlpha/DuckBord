/**
 * A board's automations (story 36): the list of rules, each said in words
 * with a switch, edit and delete, and the editor for a new or changed one.
 * Opened from the header ("Automatizar") or from a column's menu, which
 * starts a new rule on that column.
 */
import { useState } from 'react';
import { RULES_SIZE, ruleIsBroken, type Board, type Rule } from '@devbord/shared';
import { Button, IconButton, Modal, PixelIcon, confirm } from '../../../design';
import { useBoardController } from '../../../controllers/boardController';
import { useRulesPanel } from '../../../controllers/rulesController';
import { useT } from '../../../i18n';
import { describeRule } from './describeRule';
import { RuleEditor } from './RuleEditor';

export function RulesModal({ board }: { board: Board }) {
  const t = useT();
  const open = useRulesPanel((s) => s.boardId === board.id);
  const start = useRulesPanel((s) => s.start);
  const close = useRulesPanel((s) => s.close);
  return (
    <Modal open={open} title={t('rules.title')} onClose={close}>
      {/* `key`: opening again (or from another column) starts clean. */}
      {open && <RulesPanel key={JSON.stringify(start)} board={board} start={start} />}
    </Modal>
  );
}

function RulesPanel({
  board,
  start,
}: {
  board: Board;
  start: ReturnType<typeof useRulesPanel.getState>['start'];
}) {
  const t = useT();
  const { saveRule, removeRule, toggleRule } = useBoardController.getState();
  /** The rule in the editor: an existing one, "new", or none (the list). */
  const [editing, setEditing] = useState<Rule | 'new' | null>(start ? 'new' : null);
  const full = board.rules.length >= RULES_SIZE;

  if (editing) {
    return (
      <RuleEditor
        board={board}
        rule={editing === 'new' ? undefined : editing}
        start={editing === 'new' ? start : null}
        onCancel={() => setEditing(null)}
        onSave={(rule) => {
          saveRule(board.id, rule);
          setEditing(null);
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">{t('rules.intro')}</p>
      {board.rules.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-4 text-center text-sm text-muted">
          {t('rules.empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {board.rules.map((rule) => {
            const { when, then } = describeRule(rule, board, t);
            const broken = ruleIsBroken(rule, board);
            return (
              <li
                key={rule.id}
                className="flex items-start gap-3 rounded-lg border border-line-soft bg-card p-2.5"
                data-off={rule.enabled ? undefined : ''}
              >
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={t('rules.toggle')}
                  title={t('rules.toggle')}
                  checked={rule.enabled}
                  onChange={(e) => toggleRule(board.id, rule.id, e.target.checked)}
                  className="mt-1 size-4 shrink-0 accent-[var(--accent)]"
                />
                <div
                  className={`flex min-w-0 flex-1 flex-col gap-0.5 ${rule.enabled ? '' : 'opacity-60'}`}
                >
                  <p className="text-sm font-semibold break-words">{when}</p>
                  <p className="text-sm break-words text-muted">
                    <PixelIcon name="robot" size={12} className="mr-1 inline align-[-1px]" />
                    {then}
                  </p>
                  {broken && <p className="text-xs text-danger">{t('rules.broken')}</p>}
                </div>
                <IconButton icon="edit" label={t('rules.edit')} onClick={() => setEditing(rule)} />
                <IconButton
                  icon="trash"
                  label={t('rules.remove')}
                  onClick={() =>
                    void confirm(t('rules.removeConfirm'), {
                      confirmLabel: t('common.delete'),
                      danger: true,
                    }).then((ok) => ok && removeRule(board.id, rule.id))
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      <footer className="flex items-center justify-between gap-2 border-t border-line-soft pt-3">
        <p className="text-xs text-faint">{full ? t('rules.full', { n: RULES_SIZE }) : ''}</p>
        <Button variant="primary" disabled={full} onClick={() => setEditing('new')}>
          <PixelIcon name="plus" />
          {t('rules.new')}
        </Button>
      </footer>
    </div>
  );
}
