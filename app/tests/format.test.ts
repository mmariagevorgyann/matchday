import { describe, expect, it } from 'vitest';
import { credits, dayLabel, odds, parseCredits, pickLabel } from '../src/lib/format';

describe('format', () => {
  it('formats credits and odds', () => {
    expect(credits(123456)).toBe('1,234.56');
    expect(credits(-505)).toBe('-5.05');
    expect(credits(0)).toBe('0.00');
    expect(odds(185)).toBe('1.85');
    expect(odds(1000)).toBe('10.00');
  });
  it('parses typed stakes into cents', () => {
    expect(parseCredits('10')).toBe(1000);
    expect(parseCredits('2.5')).toBe(250);
    expect(parseCredits('2,75')).toBe(275);
    expect(parseCredits('0.05')).toBe(5);
    expect(parseCredits('')).toBeNull();
    expect(parseCredits('1.234')).toBeNull();
    expect(parseCredits('-3')).toBeNull();
    expect(parseCredits('abc')).toBeNull();
  });
  it('labels days relative to today', () => {
    const now = new Date(2026, 11, 2, 15, 0);
    expect(dayLabel(new Date(2026, 11, 2, 21, 0).toISOString(), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 11, 3, 0, 30).toISOString(), now)).toBe('Tomorrow');
    expect(dayLabel(new Date(2026, 11, 1, 9, 0).toISOString(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 11, 5, 9, 0).toISOString(), now)).toBe('Sat 5 Dec');
  });
  it('names the pick', () => {
    expect(pickLabel('home', 'A', 'B')).toBe('A');
    expect(pickLabel('draw', 'A', 'B')).toBe('Draw');
  });
});
