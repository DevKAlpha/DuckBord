import { describe, expect, it } from 'vitest';
import { CustomFieldSchema, PROFILE_FEATURES, createCard, type CustomField } from '@devbord/shared';
import { makeTranslator, t } from '../../../i18n';
import { ko } from '../../../i18n/locales/ko';
import { availableSuggestions, fieldChips, suggestedField } from './fieldsText';

const day = (d: string) => d.slice(5);

describe('custom field words', () => {
  it('builds a suggested field in the language of whoever adds it', () => {
    const risk = suggestedField('risk', t);
    expect(CustomFieldSchema.parse(risk)).toBeTruthy();
    expect(risk.name).toBe('Riesgo');
    expect(risk.options.map((o) => o.name)).toEqual(['Bajo', 'Medio', 'Alto']);
    const tKo = makeTranslator('ko', ko);
    expect(suggestedField('risk', tKo).options.map((o) => o.name)).toEqual([
      '낮음',
      '보통',
      '높음',
    ]);
  });

  it('offers what is not on the board, and no priority where the profile has one', () => {
    const risk = suggestedField('risk', t);
    expect(availableSuggestions([risk], PROFILE_FEATURES.technical, t)).toEqual([
      'effort',
      'status',
    ]);
    expect(availableSuggestions([], PROFILE_FEATURES.simple, t)).toContain('priority');
  });

  it('shows up to 3 chips of fields with a value', () => {
    const risk = suggestedField('risk', t);
    const high = risk.options[2]!;
    const card = createCard('x', { fieldValues: { [risk.id]: high.id, ok: true } });
    const ok: CustomField = {
      id: 'ok',
      name: 'Revisado',
      type: 'checkbox',
      options: [],
      showOnCard: true,
    };
    expect(fieldChips(card, [risk, ok], t, day)).toEqual([
      { id: risk.id, text: 'Riesgo: Alto', color: 'red' },
      { id: 'ok', text: '✓ Revisado', color: null },
    ]);
    expect(fieldChips(card, [{ ...risk, showOnCard: false }], t, day)).toEqual([]);
  });
});
