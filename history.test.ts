import { describe, expect, test } from 'bun:test';
import { explain, type HistoryChange, type HistoryGraph } from './history';
import { PRESETS } from './presets';
import { createState, type SimState, step } from './sim';

/** Steps `graph` `n` times from tick 0, pressing `presses[t]` in the step from tick t; all changes. */
function run(
  graph: HistoryGraph,
  presses: Record<number, ReadonlySet<string> | ReadonlyMap<string, string>>,
  n: number,
): HistoryChange[] {
  let state: SimState = createState(graph);
  const out: HistoryChange[] = [];
  for (let t = 0; t < n; t++) {
    const next = step(graph, state, presses[t] ?? new Set<string>());
    out.push(...explain(graph, state, next));
    state = next;
  }
  return out;
}

const rose = (tick: number, id: string, links: string[], key = ''): HistoryChange => ({
  tick,
  id,
  key,
  kind: 'rose',
  links,
});
const fell = (tick: number, id: string, links: string[] = [], key = ''): HistoryChange => ({
  tick,
  id,
  key,
  kind: 'fell',
  links,
});

// Two buttons into one relay: t0 -l0-> t2, t1 -l1-> t2.
const TWO: HistoryGraph = {
  things: [
    { id: 't0', rule: 'button' },
    { id: 't1', rule: 'button' },
    { id: 't2', rule: 'relay' },
  ],
  links: [
    { id: 'l0', a: 't0', b: 't2', kind: 'causes' },
    { id: 'l1', a: 't1', b: 't2', kind: 'causes' },
  ],
};

describe('history: explain', () => {
  test('a thing with two live inputs names the link that fired it', () => {
    expect(run(TWO, { 0: new Set(['t0']), 1: new Set(['t1']) }, 5)).toEqual([
      rose(1, 't0', []),
      rose(1, 't2', ['l0']),
      rose(2, 't1', []),
      fell(3, 't0'),
      fell(4, 't1'),
      fell(4, 't2'),
    ]);
  });

  test('two inputs on in the same tick: both are named, sorted', () => {
    expect(run(TWO, { 0: new Set(['t0', 't1']) }, 3)).toEqual([
      rose(1, 't0', []),
      rose(1, 't1', []),
      rose(1, 't2', ['l0', 'l1']),
      fell(3, 't0'),
      fell(3, 't1'),
      fell(3, 't2'),
    ]);
  });

  test('the key is named, and the second input fires its own key', () => {
    const presses = { 0: new Map([['t0', 'pr@1']]), 3: new Map([['t1', 'pr@2']]) };
    expect(run(TWO, presses, 6)).toEqual([
      rose(1, 't0', [], 'pr@1'),
      rose(1, 't2', ['l0'], 'pr@1'),
      fell(3, 't0', [], 'pr@1'),
      fell(3, 't2', [], 'pr@1'),
      rose(4, 't1', [], 'pr@2'),
      rose(4, 't2', ['l1'], 'pr@2'),
      fell(6, 't1', [], 'pr@2'),
      fell(6, 't2', [], 'pr@2'),
    ]);
  });

  test('a newer version revokes a held claim', () => {
    const graph: HistoryGraph = {
      things: [
        { id: 't0', rule: 'button' },
        { id: 'h', rule: 'hold' },
      ],
      links: [{ id: 'l0', a: 't0', b: 'h', kind: 'causes' }],
    };
    const presses = { 0: new Map([['t0', 'pr@1']]), 3: new Map([['t0', 'pr@2']]) };
    expect(run(graph, presses, 5)).toEqual([
      rose(1, 't0', [], 'pr@1'),
      rose(1, 'h', ['l0'], 'pr@1'),
      fell(3, 't0', [], 'pr@1'),
      rose(4, 't0', [], 'pr@2'),
      { tick: 4, id: 'h', key: 'pr@1', kind: 'revoked', links: [] },
      rose(4, 'h', ['l0'], 'pr@2'),
    ]);
  });

  test('a link into a wait is read from the old state', () => {
    const graph: HistoryGraph = {
      things: [
        { id: 'c', rule: 'clock' },
        { id: 'w', rule: 'wait' },
      ],
      links: [{ id: 'l0', a: 'c', b: 'w', kind: 'causes' }],
    };
    // The clock is on at tick 4 only; the wait rises at tick 5, when the clock is already off.
    expect(run(graph, {}, 6)).toEqual([rose(4, 'c', []), fell(5, 'c'), rose(5, 'w', ['l0']), fell(6, 'w')]);
  });

  test('a clear link is named on the fall, never on the rise', () => {
    const graph: HistoryGraph = {
      things: [
        { id: 'set', rule: 'button' },
        { id: 'clr', rule: 'button' },
        { id: 'h', rule: 'hold' },
      ],
      links: [
        { id: 'l0', a: 'set', b: 'h', kind: 'causes' },
        { id: 'l1', a: 'clr', b: 'h', kind: 'causes', clear: true },
      ],
    };
    expect(run(graph, { 0: new Set(['set']), 4: new Set(['clr']) }, 6)).toEqual([
      rose(1, 'set', []),
      rose(1, 'h', ['l0']),
      fell(3, 'set'),
      rose(5, 'clr', []),
      fell(5, 'h', ['l1']),
    ]);
  });

  test('a flow link fires on the rise of its source only', () => {
    const graph: HistoryGraph = {
      things: [
        { id: 'b', rule: 'button' },
        { id: 'r', rule: 'relay' },
      ],
      links: [{ id: 'l0', a: 'b', b: 'r', kind: 'flows' }],
    };
    expect(run(graph, { 0: new Set(['b']) }, 3)).toEqual([
      rose(1, 'b', []),
      rose(1, 'r', ['l0']),
      fell(2, 'r'),
      fell(3, 'b'),
    ]);
  });

  test('a wait longer than one tick names its delayed carrying link on the rise', () => {
    // The worker builds with delay 4: at tick 7 it rises because core was on at tick 3. Its cause
    // is the core -> build link (l5, the sixth link of the preset), read from the old state.
    const preset = PRESETS['fleet-loop'];
    const graph: HistoryGraph = {
      things: preset.things.map((t) => ({ id: t.id, rule: t.rule, delay: t.delay })),
      links: preset.links.map((l, i) => ({ id: `l${i}`, a: l.a, b: l.b, kind: l.kind })),
    };
    const build = run(graph, { 0: new Set(['sess']) }, 8).filter((c) => c.tick === 7 && c.id === 'build');
    expect(build).toEqual([rose(7, 'build', ['l5'])]);
  });
});
