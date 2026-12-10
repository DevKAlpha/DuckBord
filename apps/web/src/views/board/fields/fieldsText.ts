/**
 * Custom fields in words (story 42): the suggested ones, built in the
 * person's language, and the chips a card shows. Pure: the translator comes
 * in, so it is tested without React.
 */
import {
  newId,
  type Card,
  type CustomField,
  type LabelColor,
  type ProfileFeatures,
} from '@devbord/shared';
import type { Translator } from '../../../i18n';

/** Suggested fields, the ones Trello offers. Their words come from i18n (Trello's are English only). */
export const SUGGESTED = {
  risk: [
    ['low', 'green'],
    ['medium', 'yellow'],
    ['high', 'red'],
  ],
  effort: [
    ['s', 'blue'],
    ['m', 'blue'],
    ['l', 'purple'],
    ['xl', 'purple'],
  ],
  status: [
    ['todo', 'gray'],
    ['doing', 'blue'],
    ['paused', 'yellow'],
    ['blocked', 'red'],
  ],
  priority: [
    ['low', 'green'],
    ['medium', 'yellow'],
    ['high', 'red'],
  ],
} as const satisfies Record<string, readonly (readonly [string, LabelColor])[]>;

export type SuggestedKey = keyof typeof SUGGESTED;

/** A suggested field, named in the language of whoever adds it. */
export function suggestedField(key: SuggestedKey, t: Translator): CustomField {
  return {
    id: newId(),
    name: t(`fields.suggest.${key}`),
    type: 'list',
    options: SUGGESTED[key].map(([option, color]) => ({
      id: newId(),
      // Typed by hand: TypeScript cannot join the two keys into one literal.
      name: t(`fields.suggest.${key}.${option}` as Parameters<Translator>[0]),
      color,
    })),
    showOnCard: true,
  };
}

/**
 * Suggestions still worth offering: not on the board yet (by name), and no
 * "Prioridad" where the profile already has a priority.
 */
export function availableSuggestions(
  fields: readonly CustomField[],
  features: ProfileFeatures,
  t: Translator,
): SuggestedKey[] {
  const taken = new Set(fields.map((f) => f.name.toLocaleLowerCase(t.locale)));
  return (Object.keys(SUGGESTED) as SuggestedKey[]).filter(
    (key) =>
      !(key === 'priority' && features.priority) &&
      !taken.has(t(`fields.suggest.${key}`).toLocaleLowerCase(t.locale)),
  );
}

/** A field value as text: the option's name, the day, the number, ✓ or the text. */
export function fieldValueText(
  field: CustomField,
  value: unknown,
  t: Translator,
  formatDay: (day: string) => string,
): string | null {
  if (value === undefined || value === null || value === '') return null;
  switch (field.type) {
    case 'checkbox':
      return value === true ? '✓' : null;
    case 'list':
      return field.options.find((o) => o.id === value)?.name ?? null;
    case 'date':
      return typeof value === 'string' ? formatDay(value) : null;
    case 'number':
      return typeof value === 'number' ? value.toLocaleString(t.locale) : null;
    case 'text':
      return typeof value === 'string' ? value : null;
  }
}

export interface FieldChip {
  id: string;
  text: string;
  /** List options keep their color. */
  color: LabelColor | null;
}

/** The chips a card shows: fields marked "show on the card" that have a value, at most `max`. */
export function fieldChips(
  card: Pick<Card, 'fieldValues'>,
  fields: readonly CustomField[],
  t: Translator,
  formatDay: (day: string) => string,
  max = 3,
): FieldChip[] {
  const chips: FieldChip[] = [];
  for (const field of fields) {
    if (!field.showOnCard || chips.length >= max) continue;
    const value = card.fieldValues[field.id];
    const text = fieldValueText(field, value, t, formatDay);
    if (text === null) continue;
    chips.push({
      id: field.id,
      text:
        field.type === 'checkbox'
          ? `✓ ${field.name}`
          : t('fields.chip', { name: field.name, value: text }),
      color:
        field.type === 'list' ? (field.options.find((o) => o.id === value)?.color ?? null) : null,
    });
  }
  return chips;
}
