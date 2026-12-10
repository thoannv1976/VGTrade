import { describe, expect, it } from 'vitest';
import { fmt, fromInput, toInput } from './money';

describe('money helpers', () => {
  it('round-trips decimal input without float errors', () => {
    expect(fromInput('12.5', 'USD')).toBe(1250);
    expect(fromInput('0.1', 'USD')! + fromInput('0.2', 'USD')!).toBe(30);
    expect(toInput(1250, 'USD')).toBe('12.50');
    expect(toInput(1500, 'JPY')).toBe('1500');
    expect(fromInput('abc', 'USD')).toBeNull();
    expect(fromInput('1.234', 'USD')).toBeNull();
  });

  it('formats for display', () => {
    expect(fmt(1250, 'USD')).toBe('$12.50');
  });
});
