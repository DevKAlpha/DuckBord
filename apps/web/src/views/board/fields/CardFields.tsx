/**
 * The card detail's custom fields (story 42): one control per field of the
 * board, edited in the detail's draft and saved with it. Every card shows
 * every field; an empty one is simply not set.
 */
import type { CustomField, FieldValue } from '@devbord/shared';
import { Field, Input, Select } from '../../../design';
import { useT } from '../../../i18n';

export interface CardFieldsProps {
  cardId: string;
  fields: CustomField[];
  values: Record<string, FieldValue>;
  onChange: (fieldId: string, value: FieldValue | null) => void;
  /** Opens the board's fields panel (add, change or delete fields). */
  onManage: () => void;
}

export function CardFields({ cardId, fields, values, onChange, onManage }: CardFieldsProps) {
  const t = useT();
  const id = (fieldId: string) => `field-${cardId}-${fieldId}`;
  const manage = (
    <button
      type="button"
      className="text-xs font-medium tracking-normal text-accent normal-case hover:underline"
      onClick={onManage}
    >
      {fields.length ? t('fields.manage') : t('fields.add')}
    </button>
  );

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1.5 flex w-full items-center justify-between text-xs font-semibold tracking-wide text-muted uppercase">
        {t('fields.title')}
        {manage}
      </legend>
      {fields.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((field) => {
            const value = values[field.id];
            if (field.type === 'checkbox') {
              return (
                <label key={field.id} className="flex items-center gap-2 self-end text-sm sm:h-10">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--accent)]"
                    checked={value === true}
                    onChange={(e) => onChange(field.id, e.target.checked || null)}
                  />
                  {field.name}
                </label>
              );
            }
            return (
              <Field key={field.id} label={field.name} htmlFor={id(field.id)}>
                {field.type === 'list' ? (
                  <Select
                    id={id(field.id)}
                    value={typeof value === 'string' ? value : ''}
                    onChange={(e) => onChange(field.id, e.target.value || null)}
                  >
                    <option value="">{t('fields.unset')}</option>
                    {field.options.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    id={id(field.id)}
                    type={
                      field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'
                    }
                    step={field.type === 'number' ? 'any' : undefined}
                    maxLength={field.type === 'text' ? 300 : undefined}
                    value={value === undefined || typeof value === 'boolean' ? '' : String(value)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') return onChange(field.id, null);
                      onChange(field.id, field.type === 'number' ? Number(raw) : raw);
                    }}
                  />
                )}
              </Field>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}
