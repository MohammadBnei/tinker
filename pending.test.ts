import { describe, expect, test } from 'bun:test';
import { createPending } from './pending';

describe('pending', () => {
  test('resolves one call by reqId and drops it', () => {
    const pending = createPending();
    const seen: Record<string, unknown>[] = [];
    pending.add(1, (r) => seen.push(r));
    expect(pending.size()).toBe(1);
    expect(pending.resolve(1, { id: 't1' })).toBe(true);
    expect(seen).toEqual([{ id: 't1' }]);
    expect(pending.size()).toBe(0);
    // A late or duplicate result for the same id resolves nothing.
    expect(pending.resolve(1, { id: 't1' })).toBe(false);
  });

  test('a disconnect fails every waiting call and clears the map', () => {
    const pending = createPending();
    const seen: Record<string, unknown>[] = [];
    pending.add(1, (r) => seen.push(r));
    pending.add(2, (r) => seen.push(r));
    pending.rejectAll('disconnected');
    expect(seen).toEqual([{ error: 'disconnected' }, { error: 'disconnected' }]);
    expect(pending.size()).toBe(0);
    expect(pending.resolve(2, { ok: true })).toBe(false);
  });
});
