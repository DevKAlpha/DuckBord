/**
 * "Guardar como plantilla" (story 45): name and description, then a short
 * confirmation with "Deshacer", so a template saved by mistake goes away at once.
 */
import { useState } from 'react';
import type { Board } from '@devbord/shared';
import { Button, Field, Input, Modal, Textarea } from '../../design';
import { useTemplates } from '../../controllers/templatesController';
import { TEMPLATE_CARDS_MAX } from '../../templates/fromBoard';
import { useT } from '../../i18n';

export function SaveTemplateModal({
  board,
  open,
  onClose,
}: {
  board: Board;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Modal open={open} title={t('templates.saveTitle')} onClose={onClose}>
      {/* Mounted only while open, so every opening starts from the board's name. */}
      {open && <SaveTemplateForm board={board} onClose={onClose} />}
    </Modal>
  );
}

function SaveTemplateForm({ board, onClose }: { board: Board; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState(board.name);
  const [description, setDescription] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cards = board.columns.reduce((n, c) => n + c.cards.length, 0);

  if (savedId) {
    return (
      <div className="flex flex-col gap-4">
        <p role="status">{t('templates.saved')}</p>
        <div className="flex justify-end gap-2">
          <Button
            onClick={() => {
              useTemplates.getState().remove(savedId);
              onClose();
            }}
          >
            {t('templates.undo')}
          </Button>
          <Button variant="primary" data-autofocus onClick={onClose}>
            {t('templates.done')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        try {
          const saved = useTemplates.getState().save(board, {
            name,
            // Without a description, the picker says what it brings.
            description:
              description.trim() ||
              t('templates.summary', { columns: board.columns.length, cards }),
          });
          setSavedId(saved.id);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }}
    >
      <p className="text-sm text-muted">{t('templates.intro')}</p>
      <Field label={t('templates.name')} htmlFor="template-name">
        <Input
          id="template-name"
          data-autofocus
          required
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label={t('templates.description')} htmlFor="template-description">
        <Textarea
          id="template-description"
          rows={2}
          maxLength={200}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      {cards > TEMPLATE_CARDS_MAX && (
        <p className="text-sm text-muted">{t('templates.tooMany', { n: TEMPLATE_CARDS_MAX })}</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          {t('templates.saveButton')}
        </Button>
      </div>
    </form>
  );
}
