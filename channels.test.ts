import { describe, expect, test } from 'bun:test';
import {
  AFTER_MARK_MS,
  afterMarkVisible,
  CHANNELS,
  type Channel,
  type ChannelRow,
  clampChange,
  type Meaning,
  MIN_CHANGE_MS,
  type Shown,
} from './channels';

describe('channels', () => {
  test('no channel carries two meanings', () => {
    const seen = new Map<Channel, Meaning>();
    let total = 0;
    for (const [meaning, row] of Object.entries(CHANNELS) as [Meaning, ChannelRow][]) {
      for (const channel of row.channels) {
        total++;
        expect(seen.has(channel)).toBe(false);
        seen.set(channel, meaning);
      }
    }
    expect(seen.size).toBe(23);
    expect(total).toBe(23);
  });

  test('hue never stands alone', () => {
    const hueRows = Object.entries(CHANNELS).filter(([, row]) => row.channels.includes('hue'));
    expect(hueRows.map(([meaning]) => meaning)).toEqual(['status']);
    expect(CHANNELS.status.channels).toContain('glyph');
  });

  test('drawn rows', () => {
    const drawn = Object.entries(CHANNELS)
      .filter(([, row]) => row.drawn)
      .map(([meaning]) => meaning);
    expect(drawn).toEqual([
      'structure',
      'role',
      'status',
      'held',
      'magnitude',
      'quantity',
      'selection',
      'duration',
      'loop',
      'event',
      'recentEvent',
      'linkKind',
      'direction',
      'pinned',
    ]);
  });

  test('the 3 Hz clamp on a 1-tick blinker', () => {
    let prev: Shown<boolean> | undefined;
    const shown: boolean[] = [];
    const changes: number[] = [];
    for (let k = 0; k <= 12; k++) {
      const want = k % 2 === 0;
      const next = clampChange(prev, want, 250 * k);
      if (!prev || next.value !== prev.value) changes.push(next.at);
      shown.push(next.value);
      prev = next;
    }
    expect(shown).toEqual([true, true, true, false, false, false, true, true, true, false, false, false, true]);
    expect(changes).toEqual([0, 750, 1500, 2250, 3000]);
    for (let i = 1; i < changes.length; i++) expect(changes[i] - changes[i - 1]).toBeGreaterThanOrEqual(MIN_CHANGE_MS);
  });

  test('the clamp boundary', () => {
    const base = { value: false, at: 0 };
    expect(clampChange(base, true, 333)).toEqual({ value: false, at: 0 });
    expect(clampChange(base, true, 334)).toEqual({ value: true, at: 334 });
    expect(clampChange(base, false, 100)).toBe(base);
  });

  test('after-mark', () => {
    expect(afterMarkVisible(0, 0)).toBe(true);
    expect(afterMarkVisible(0, 999)).toBe(true);
    expect(afterMarkVisible(0, 1000)).toBe(false);
    expect(afterMarkVisible(undefined, 5)).toBe(false);
    expect(AFTER_MARK_MS).toBe(1000);
  });
});
