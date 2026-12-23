import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from '../design';
import { useColorblind } from './colorblindController';

describe('colorblind mode (story 49)', () => {
  it('is switched on <html> and remembered on this device', () => {
    expect(useColorblind.getState().on).toBe(false);
    useColorblind.getState().toggle();
    expect(document.documentElement.dataset.colorblind).toBe('');
    expect(localStorage.getItem('devbord:colorblind')).toBe('1');
    useColorblind.getState().toggle();
    expect(document.documentElement.dataset.colorblind).toBeUndefined();
    expect(localStorage.getItem('devbord:colorblind')).toBeNull();
  });

  it('Gherkin: each label color carries its pattern next to the name', () => {
    const { container } = render(<Badge color="red">Urgente</Badge>);
    const swatch = container.querySelector('.cb-swatch');
    expect(swatch).toHaveAttribute('data-color', 'red');
    expect(swatch).toHaveAttribute('aria-hidden', 'true');
    expect(container).toHaveTextContent('Urgente');
  });
});
