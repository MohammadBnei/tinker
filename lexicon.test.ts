import { describe, expect, test } from 'bun:test';
import { SIGNS, signNames } from './lexicon';

describe('lexicon', () => {
  test('there are 30 signs with unique names', () => {
    expect(SIGNS.length).toBe(30);
    expect(new Set(SIGNS.map((sign) => sign.name)).size).toBe(30);
  });

  test('the forms are exactly Thing, Store and When; Gate and Signal are not signs', () => {
    expect(signNames('form')).toEqual(['Thing', 'Store', 'When']);
    expect(SIGNS.some((sign) => sign.name === 'Gate')).toBe(false);
    expect(SIGNS.some((sign) => sign.name === 'Signal')).toBe(false);
  });

  test('hue means status only', () => {
    expect(SIGNS.filter((sign) => sign.hue).map((sign) => sign.name)).toEqual(['ok', 'pending', 'failed', 'expired']);
    expect(SIGNS.filter((sign) => sign.kind === 'status').every((sign) => sign.hue)).toBe(true);
  });

  test('the moving signs are exactly the links, event and loop', () => {
    expect(SIGNS.filter((sign) => sign.motion).map((sign) => sign.name)).toEqual([
      'cause',
      'flow',
      'wish',
      'event',
      'loop',
    ]);
  });

  test('every sign has a meaning', () => {
    expect(SIGNS.every((sign) => sign.meaning.length > 0)).toBe(true);
  });
});
