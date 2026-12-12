import { beforeEach, describe, expect, it } from 'vitest';
import { createBoard } from '@devbord/shared';
import { USER_TEMPLATES_MAX, loadUserTemplates } from '../models/userTemplates';
import { useTemplates } from './templatesController';

const board = createBoard({ name: 'Offsite', profile: 'simple', columnTitles: ['A'] });

describe('templatesController (story 45)', () => {
  beforeEach(() => {
    localStorage.clear();
    useTemplates.setState({ templates: [] });
  });

  it('saves on this device, newest first, and undoes', () => {
    const s = () => useTemplates.getState();
    const first = s().save(board, { name: 'Uno', description: '' });
    const second = s().save(board, { name: 'Dos', description: '' });
    expect(loadUserTemplates().map((t) => t.name)).toEqual(['Dos', 'Uno']);
    s().remove(second.id);
    expect(s().templates.map((t) => t.id)).toEqual([first.id]);
    expect(loadUserTemplates().map((t) => t.id)).toEqual([first.id]);
  });

  it('keeps at most USER_TEMPLATES_MAX', () => {
    for (let i = 0; i < USER_TEMPLATES_MAX; i++) {
      useTemplates.getState().save(board, { name: `T${i}`, description: '' });
    }
    expect(() => useTemplates.getState().save(board, { name: 'Otra', description: '' })).toThrow();
    expect(useTemplates.getState().templates).toHaveLength(USER_TEMPLATES_MAX);
  });

  it('skips damaged entries instead of failing', () => {
    localStorage.setItem('devbord:templates', JSON.stringify([{ id: 'x' }, 'nope']));
    expect(loadUserTemplates()).toEqual([]);
    localStorage.setItem('devbord:templates', '{broken');
    expect(loadUserTemplates()).toEqual([]);
  });
});
