import { act, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Label } from '@devbord/shared';
import {
  EMPTY_FILTER,
  filterFromParams,
  filterToParams,
  useFilterInAddress,
  useFilters,
} from './filterController';

const labels: Label[] = [
  { id: 'l1', name: 'Becas', color: 'green' },
  { id: 'l2', name: 'Urgente', color: 'red' },
];

describe('the filter in the address (story 51)', () => {
  it('writes and reads the same filter, labels by name', () => {
    const filter = {
      ...EMPTY_FILTER,
      text: 'beca',
      labelIds: ['l2'],
      types: ['bug' as const],
      due: 'week' as const,
      mine: true,
    };
    const params = filterToParams(filter, labels);
    expect(params.toString()).toBe('q=beca&label=Urgente&type=bug&due=week&mine=1');
    expect(filterFromParams(params, labels)).toEqual(filter);
  });

  it('leaves out what does not fit, and reads no filter from a plain address', () => {
    const asked = filterFromParams(
      new URLSearchParams('label=urgente&label=Marte&type=epic&priority=high&due=ayer'),
      labels,
    );
    expect(asked).toMatchObject({ labelIds: ['l2'], types: [], priorities: ['high'], due: 'any' });
    expect(filterFromParams(new URLSearchParams('other=1'), labels)).toBeNull();
  });

  it('Gherkin: an address filtered by "beca" opens with the filter applied, and changes rewrite it', () => {
    let location = '';
    function Board() {
      useFilterInAddress('b1', labels);
      location = useLocation().search;
      return null;
    }
    render(
      <MemoryRouter initialEntries={['/b/b1?q=beca']}>
        <Routes>
          <Route path="/b/:id" element={<Board />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(useFilters.getState().byBoard.b1?.text).toBe('beca');

    act(() => useFilters.getState().update('b1', { labelIds: ['l1'] }));
    expect(location).toBe('?q=beca&label=Becas');
    act(() => useFilters.getState().clear('b1'));
    expect(location).toBe('');
  });
});
