/**
 * A board's custom fields (story 42): the fields it has, the suggested ones
 * (one click each, in the person's language) and the editor for a new or
 * changed field. Opened from the card detail, on top of it.
 */
import { useId, useState } from 'react';
import {
  CUSTOM_FIELDS_SIZE,
  CustomFieldSchema,
  FIELD_OPTIONS_SIZE,
  FieldTypeSchema,
  LabelColorSchema,
  PROFILE_FEATURES,
  newId,
  type Board,
  type CustomField,
  type FieldType,
  type LabelColor,
} from '@devbord/shared';
import {
  Badge,
  Button,
  Field,
  IconButton,
  Input,
  Modal,
  PixelIcon,
  Select,
  confirm,
} from '../../../design';
import { useBoardController } from '../../../controllers/boardController';
import { useFieldsPanel } from '../../../controllers/fieldsController';
import { useT } from '../../../i18n';
import { availableSuggestions, suggestedField } from './fieldsText';

export function FieldsModal({ board }: { board: Board }) {
  const t = useT();
  const open = useFieldsPanel((s) => s.boardId === board.id);
  const close = useFieldsPanel((s) => s.close);
  return (
    <Modal open={open} title={t('fields.panel')} onClose={close}>
      {open && <FieldsPanel board={board} />}
    </Modal>
  );
}

function FieldsPanel({ board }: { board: Board }) {
  const t = useT();
  const { saveField, removeField } = useBoardController.getState();
  const [editing, setEditing] = useState<CustomField | 'new' | null>(null);
  const full = board.fields.length >= CUSTOM_FIELDS_SIZE;
  const suggestions = availableSuggestions(board.fields, PROFILE_FEATURES[board.profile], t);

  if (editing) {
    return (
      <FieldEditor
        field={editing === 'new' ? undefined : editing}
        onCancel={() => setEditing(null)}
        onSave={(field) => {
          saveField(board.id, field);
          setEditing(null);
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">{t('fields.intro')}</p>
      {board.fields.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-4 text-center text-sm text-muted">
          {t('fields.empty')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {board.fields.map((field) => (
            <li
              key={field.id}
              className="flex items-start gap-3 rounded-lg border border-line-soft bg-card p-2.5"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-sm font-semibold break-words">
                  {field.name}
                  <span className="ml-2 text-xs font-normal text-muted">
                    {t(`fields.type.${field.type}`)}
                  </span>
                </p>
                {field.options.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {field.options.map((o) => (
                      <Badge key={o.id} color={o.color}>
                        {o.name}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
              <IconButton icon="edit" label={t('fields.edit')} onClick={() => setEditing(field)} />
              <IconButton
                icon="trash"
                label={t('fields.remove')}
                onClick={() =>
                  void confirm(t('fields.removeConfirm', { name: field.name }), {
                    confirmLabel: t('common.delete'),
                    danger: true,
                  }).then((ok) => ok && removeField(board.id, field.id))
                }
              />
            </li>
          ))}
        </ul>
      )}

      {/* One click each (story 42): the Gherkin's "añadir Riesgo desde los sugeridos". */}
      {suggestions.length > 0 && !full && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">
            {t('fields.suggested')}
          </h3>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((key) => (
              <Button
                key={key}
                size="sm"
                onClick={() => saveField(board.id, suggestedField(key, t))}
              >
                <PixelIcon name="plus" />
                {t(`fields.suggest.${key}`)}
              </Button>
            ))}
          </div>
        </section>
      )}

      <footer className="flex items-center justify-between gap-2 border-t border-line-soft pt-3">
        <p className="text-xs text-faint">
          {full ? t('fields.full', { n: CUSTOM_FIELDS_SIZE }) : ''}
        </p>
        <Button variant="primary" disabled={full} onClick={() => setEditing('new')}>
          <PixelIcon name="plus" />
          {t('fields.new')}
        </Button>
      </footer>
    </div>
  );
}

/** Name, type, options (lists) and whether the card shows it. Checked with the shared schema. */
function FieldEditor({
  field,
  onSave,
  onCancel,
}: {
  field?: CustomField;
  onSave: (field: CustomField) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const id = useId();
  const [draft, setDraft] = useState<CustomField>(
    field ?? { id: newId(), name: '', type: 'list', options: [], showOnCard: true },
  );
  const set = (patch: Partial<CustomField>) => setDraft((d) => ({ ...d, ...patch }));
  const list = draft.type === 'list';
  // A list needs something to pick; other types keep no options.
  const out = { ...draft, options: list ? draft.options : [] };
  const valid = CustomFieldSchema.safeParse(out).success && (!list || out.options.length > 0);
  const setOption = (i: number, patch: { name?: string; color?: LabelColor }) =>
    set({ options: draft.options.map((o, j) => (j === i ? { ...o, ...patch } : o)) });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave(CustomFieldSchema.parse(out));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('fields.name')} htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            data-autofocus
            value={draft.name}
            maxLength={30}
            onChange={(e) => set({ name: e.target.value })}
          />
        </Field>
        <Field label={t('fields.type')} htmlFor={`${id}-type`}>
          <Select
            id={`${id}-type`}
            value={draft.type}
            onChange={(e) => set({ type: e.target.value as FieldType })}
          >
            {FieldTypeSchema.options.map((type) => (
              <option key={type} value={type}>
                {t(`fields.type.${type}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {list && (
        <fieldset className="flex flex-col gap-2 rounded-lg border border-line-soft bg-card p-3">
          <legend className="px-1 text-xs font-semibold tracking-wide text-muted uppercase">
            {t('fields.options')}
          </legend>
          {draft.options.map((option, i) => (
            <div key={option.id} className="flex items-center gap-2">
              <Input
                aria-label={t('fields.option')}
                value={option.name}
                maxLength={30}
                onChange={(e) => setOption(i, { name: e.target.value })}
              />
              <Select
                aria-label={t('fields.optionColor')}
                className="w-auto!"
                value={option.color}
                onChange={(e) => setOption(i, { color: e.target.value as LabelColor })}
              >
                {LabelColorSchema.options.map((color) => (
                  <option key={color} value={color}>
                    {t(`labelColor.${color}`)}
                  </option>
                ))}
              </Select>
              <IconButton
                icon="close"
                label={t('fields.removeOption')}
                onClick={() => set({ options: draft.options.filter((_, j) => j !== i) })}
              />
            </div>
          ))}
          {draft.options.length < FIELD_OPTIONS_SIZE && (
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              onClick={() =>
                set({ options: [...draft.options, { id: newId(), name: '', color: 'gray' }] })
              }
            >
              <PixelIcon name="plus" />
              {t('fields.addOption')}
            </Button>
          )}
        </fieldset>
      )}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-[var(--accent)]"
          checked={draft.showOnCard}
          onChange={(e) => set({ showOnCard: e.target.checked })}
        />
        {t('fields.showOnCard')}
      </label>

      {!valid && <p className="text-sm text-muted">{t('fields.invalid')}</p>}
      <footer className="flex justify-end gap-2">
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" disabled={!valid}>
          {t('fields.save')}
        </Button>
      </footer>
    </form>
  );
}
