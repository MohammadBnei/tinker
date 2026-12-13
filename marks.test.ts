import { describe, expect, test } from 'bun:test';
import { type LoopGraph, loopsOf, waitHolds } from './marks';

describe('marks', () => {
  test('loopsOf finds each loop that holds a wait, in graph order', () => {
    const g: LoopGraph = {
      things: [
        { id: 'n', rule: 'wait' },
        { id: 'r', rule: 'relay' },
        { id: 'x', rule: 'relay' },
      ],
      links: [
        { a: 'n', b: 'r', kind: 'causes' },
        { a: 'r', b: 'n', kind: 'flows' },
        { a: 'r', b: 'x', kind: 'causes' },
      ],
    };
    expect(loopsOf(g)).toEqual([['n', 'r']]);
  });

  test('a loop with no wait is not a ring; a wait on itself is; related links carry nothing', () => {
    const relays: LoopGraph = {
      things: [
        { id: 'a', rule: 'relay' },
        { id: 'b', rule: 'relay' },
      ],
      links: [
        { a: 'a', b: 'b', kind: 'causes' },
        { a: 'b', b: 'a', kind: 'causes' },
      ],
    };
    expect(loopsOf(relays)).toEqual([]);

    const selfWait: LoopGraph = {
      things: [{ id: 'w', rule: 'wait' }],
      links: [{ a: 'w', b: 'w', kind: 'flows' }],
    };
    expect(loopsOf(selfWait)).toEqual([['w']]);

    const related: LoopGraph = {
      things: [
        { id: 'a', rule: 'wait' },
        { id: 'b', rule: 'relay' },
      ],
      links: [
        { a: 'a', b: 'b', kind: 'causes' },
        { a: 'b', b: 'a', kind: 'related' },
      ],
    };
    expect(loopsOf(related)).toEqual([]);
  });

  test('waitHolds reads the carrying, non-clear links into the wait', () => {
    const causes = [{ a: 'n', b: 'r', kind: 'causes' }];
    expect(waitHolds('r', causes, { on: new Set(['n']), rose: new Set() })).toBe(true);
    expect(waitHolds('r', causes, { on: new Set(), rose: new Set() })).toBe(false);
    expect(waitHolds('n', causes, { on: new Set(['n']), rose: new Set() })).toBe(false);

    const flows = [{ a: 'n', b: 'r', kind: 'flows' }];
    expect(waitHolds('r', flows, { on: new Set(['n']), rose: new Set() })).toBe(false);
    expect(waitHolds('r', flows, { on: new Set(['n']), rose: new Set(['n']) })).toBe(true);

    const clear = [{ a: 'n', b: 'r', kind: 'causes', clear: true }];
    expect(waitHolds('r', clear, { on: new Set(['n']), rose: new Set() })).toBe(false);

    const related = [{ a: 'n', b: 'r', kind: 'related' }];
    expect(waitHolds('r', related, { on: new Set(['n']), rose: new Set() })).toBe(false);
  });
});
