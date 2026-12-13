import { describe, expect, test } from 'bun:test';
import { KEY_HUE, TOKEN_COLOUR } from './theme';
import { DEFAULT_SPEED, HOP_MS, isSpeed, keyColour, ONE_X_TICK_MS, SPEEDS, TICK_MS, waitProgress } from './tokens';

describe('tokens', () => {
  test('the speed tables', () => {
    expect([...SPEEDS]).toEqual(['0.5', '1', '4', 'max']);
    expect(TICK_MS).toEqual({ '0.5': 2000, '1': 1000, '4': 250, max: 50 });
    expect(HOP_MS).toEqual({ '0.5': 1200, '1': 600, '4': 150, max: 80 });
    expect(DEFAULT_SPEED).toBe('1');
    expect(ONE_X_TICK_MS).toBe(1000);
    for (const s of SPEEDS) expect(isSpeed(s)).toBe(true);
    expect(isSpeed('2')).toBe(false);
  });

  test('one colour per identity slot', () => {
    expect(keyColour(undefined)).toBe(TOKEN_COLOUR);
    expect(Object.values(KEY_HUE)).toContain(keyColour(0));
    expect(new Set([0, 1, 2, 3].map(keyColour)).size).toBe(4);
  });

  test('waitProgress', () => {
    expect(waitProgress(1, 4)).toBe(0.25);
    expect(waitProgress(2, 4)).toBe(0.5);
    expect(waitProgress(4, 4)).toBe(0.75);
    expect(waitProgress(0, 4)).toBe(0);
    expect(waitProgress(5, 1)).toBe(0);
  });
});
