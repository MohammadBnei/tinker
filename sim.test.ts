import { describe, expect, test } from 'bun:test';
import {
  cellOf,
  createState,
  findCycles,
  groupKey,
  isValidKey,
  onIds,
  onKeys,
  parseKey,
  plan,
  queueId,
  roseIds,
  type SimGraph,
  type SimLink,
  type SimState,
  type SimThing,
  step,
  waitingIds,
} from './sim';

function chain(n: number): SimGraph {
  const things: SimThing[] = [{ id: 'a', rule: 'button' }];
  for (let i = 1; i <= n; i++) things.push({ id: `r${i}`, rule: 'relay' });
  const links: SimLink[] = [];
  for (let i = 1; i <= n; i++) {
    links.push({ a: i === 1 ? 'a' : `r${i - 1}`, b: `r${i}`, kind: 'causes' });
  }
  return { things, links };
}

/** Runs `steps` steps; `presses[i]` is the press of step i. Returns each tick's state. */
function runAll(
  graph: SimGraph,
  steps: number,
  presses: Record<number, ReadonlySet<string> | ReadonlyMap<string, string>> = {},
): SimState[] {
  let state = createState(graph);
  const frames: SimState[] = [];
  for (let i = 0; i < steps; i++) {
    state = step(graph, state, presses[i] ?? new Set());
    frames.push(state);
  }
  return frames;
}

const reversed = (graph: SimGraph): SimGraph => ({
  things: [...graph.things].reverse(),
  links: [...graph.links].reverse(),
});

describe('sim', () => {
  test('step is pure: neither the graph nor the state is mutated', () => {
    const graph = chain(2);
    const state = createState(graph);
    const graphBefore = JSON.stringify(graph);
    const stateBefore = JSON.stringify(state);
    step(graph, state, new Set(['a']));
    expect(JSON.stringify(graph)).toBe(graphBefore);
    expect(JSON.stringify(state)).toBe(stateBefore);
  });

  test('plan is pure: it does not mutate the graph', () => {
    const graph = chain(3);
    const before = JSON.stringify(graph);
    plan(graph);
    expect(JSON.stringify(graph)).toBe(before);
  });

  test('evaluation order changes no result', () => {
    const graph = chain(3);
    const state = createState(graph);
    const forward = step(graph, state, new Set(['a']));
    const backward = step(reversed(graph), state, new Set(['a']));
    for (const t of graph.things) {
      expect(backward.things[t.id]).toEqual(forward.things[t.id]);
    }
  });

  test('a relay chain: a press reaches the whole chain in the same tick', () => {
    // A link takes no time: a press at step 0 puts a and every relay on at tick 1.
    const graph = chain(4);
    let state = createState(graph);
    const pressed = new Set(['a']);
    const at: Record<number, string[]> = {};
    for (let i = 0; i < 7; i++) {
      state = step(graph, state, i === 0 ? pressed : new Set());
      at[state.tick] = onIds(graph, state);
    }
    expect(at[1]).toEqual(['a', 'r1', 'r2', 'r3', 'r4']);
    expect(at[2]).toEqual(['a', 'r1', 'r2', 'r3', 'r4']);
    for (let tick = 3; tick <= 7; tick++) expect(at[tick]).toEqual([]);
  });

  test('a related link carries nothing', () => {
    const graph: SimGraph = {
      things: [
        { id: 'a', rule: 'button' },
        { id: 'b', rule: 'relay' },
      ],
      links: [{ a: 'a', b: 'b', kind: 'related' }],
    };
    let state = createState(graph);
    for (let i = 0; i < 5; i++) state = step(graph, state, i === 0 ? new Set(['a']) : new Set());
    expect(state.things.b.on).toBe(false);
  });

  test('a NOT wired to itself is an invalid graph and blinks every tick', () => {
    // A wait-less cycle keeps a one-tick delay on the links inside it, so it never hangs.
    const graph: SimGraph = {
      things: [{ id: 'n', rule: 'not' }],
      links: [{ a: 'n', b: 'n', kind: 'causes' }],
    };
    expect(findCycles(graph)).toEqual([['n']]);
    let state = createState(graph);
    const seen: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      state = step(graph, state, new Set());
      seen.push(state.things.n.on);
    }
    expect(seen).toEqual([true, false, true, false]);
  });

  test('a wait delays by exactly one tick', () => {
    // a (button) -> w (wait) -> r (relay). The link into w reads the old state, so w and r are one
    // tick behind a: a on at 1,2; w and r at 2,3; all off at 4.
    const graph: SimGraph = {
      things: [
        { id: 'a', rule: 'button' },
        { id: 'w', rule: 'wait' },
        { id: 'r', rule: 'relay' },
      ],
      links: [
        { a: 'a', b: 'w', kind: 'causes' },
        { a: 'w', b: 'r', kind: 'causes' },
      ],
    };
    const at: Record<number, string[]> = {};
    const frames = runAll(graph, 4, { 0: new Set(['a']) });
    for (const state of frames) at[state.tick] = onIds(graph, state);
    expect(at[1]).toEqual(['a']);
    expect(at[2]).toEqual(['a', 'w', 'r']);
    expect(at[3]).toEqual(['w', 'r']);
    expect(at[4]).toEqual([]);
  });

  test('a loop through a wait is valid and settles', () => {
    // n (NOT) -> w (wait) -> n: the wait breaks the cycle, so n is on at odd ticks, w at even ones.
    const graph: SimGraph = {
      things: [
        { id: 'n', rule: 'not' },
        { id: 'w', rule: 'wait' },
      ],
      links: [
        { a: 'n', b: 'w', kind: 'causes' },
        { a: 'w', b: 'n', kind: 'causes' },
      ],
    };
    expect(findCycles(graph)).toEqual([]);
    const at: Record<number, string[]> = {};
    for (const state of runAll(graph, 6)) at[state.tick] = onIds(graph, state);
    expect(at[1]).toEqual(['n']);
    expect(at[2]).toEqual(['w']);
    expect(at[3]).toEqual(['n']);
    expect(at[4]).toEqual(['w']);
    expect(at[5]).toEqual(['n']);
    expect(at[6]).toEqual(['w']);
  });

  test('roseIds reports the things that just turned on', () => {
    // With 0-step links, a and r1 both turn on in the first step; nothing rises in the second.
    const graph = chain(1);
    const state = createState(graph);
    const next = step(graph, state, new Set(['a']));
    expect(roseIds(graph, state, next)).toEqual(['a', 'r1']);
    const next2 = step(graph, next, new Set());
    expect(roseIds(graph, next, next2)).toEqual([]);
  });

  test('parseKey: the default key, a bare subject, and a versioned key', () => {
    expect(parseKey('')).toEqual({ subject: '', version: 0 });
    expect(parseKey('pr')).toEqual({ subject: 'pr', version: 0 });
    expect(parseKey('pr@3')).toEqual({ subject: 'pr', version: 3 });
  });
});

describe('findCycles', () => {
  test('two relays wired both ways are a wait-less cycle', () => {
    const graph: SimGraph = {
      things: [
        { id: 'x', rule: 'relay' },
        { id: 'y', rule: 'relay' },
      ],
      links: [
        { a: 'x', b: 'y', kind: 'causes' },
        { a: 'y', b: 'x', kind: 'causes' },
      ],
    };
    expect(findCycles(graph)).toEqual([['x', 'y']]);
  });

  test('the same loop with a wait at one end is valid', () => {
    const graph: SimGraph = {
      things: [
        { id: 'x', rule: 'relay' },
        { id: 'y', rule: 'wait' },
      ],
      links: [
        { a: 'x', b: 'y', kind: 'causes' },
        { a: 'y', b: 'x', kind: 'causes' },
      ],
    };
    expect(findCycles(graph)).toEqual([]);
  });

  test('a related link never makes a cycle', () => {
    const graph: SimGraph = {
      things: [
        { id: 'x', rule: 'relay' },
        { id: 'y', rule: 'relay' },
      ],
      links: [
        { a: 'x', b: 'y', kind: 'related' },
        { a: 'y', b: 'x', kind: 'related' },
      ],
    };
    expect(findCycles(graph)).toEqual([]);
  });
});

/** A keyed press: `id` pressed with `key` this step. */
function press(id: string, key: string): Map<string, string> {
  return new Map([[id, key]]);
}

const anyOn = (state: SimState, id: string): boolean => (state.things[id]?.on ?? false) || onKeys(state, id).length > 0;

describe('keyed claims', () => {
  test('newest wins: a newer press revokes an older key in the same step', () => {
    const graph: SimGraph = {
      things: [
        { id: 'check', rule: 'button' },
        { id: 'green', rule: 'latch' },
        { id: 'other', rule: 'button' },
      ],
      links: [{ a: 'check', b: 'green', kind: 'causes' }],
    };
    let state = createState(graph);
    state = step(graph, state, press('check', 'pr@1'));
    // green (a latch) rises in the same step: on for pr@1 from tick 1.
    expect(cellOf(state, 'green', 'pr@1').on).toBe(true);
    state = step(graph, state, new Map());
    state = step(graph, state, new Map());
    expect(state.tick).toBe(3);
    expect(cellOf(state, 'green', 'pr@1').on).toBe(true);

    // Step index 3 (producing tick 4): the pr@2 press revokes pr@1 at once.
    state = step(graph, state, press('other', 'pr@2'));
    expect(state.tick).toBe(4);
    expect(state.keyed.green?.['pr@1']).toBeUndefined();
    expect(state.latest.pr).toBe(2);
  });

  test('a stale green never merges a newer PR', () => {
    const graph: SimGraph = {
      things: [
        { id: 'chk', rule: 'button' },
        { id: 'G', rule: 'latch' },
        { id: 'rev', rule: 'button' },
        { id: 'R', rule: 'latch' },
        { id: 'and', rule: 'and' },
        { id: 'merge', rule: 'relay' },
      ],
      links: [
        { a: 'chk', b: 'G', kind: 'causes' },
        { a: 'rev', b: 'R', kind: 'causes' },
        { a: 'G', b: 'and', kind: 'causes' },
        { a: 'R', b: 'and', kind: 'causes' },
        { a: 'and', b: 'merge', kind: 'causes' },
      ],
    };
    const presses: Record<number, Map<string, string>> = { 0: press('chk', 'pr@1'), 5: press('rev', 'pr@2') };

    let state = createState(graph);
    for (let i = 0; i < 15; i++) {
      state = step(graph, state, presses[i] ?? new Map());
      const t = state.tick;
      // G rises in the step of the chk pr@1 press: on for pr@1 at ticks 1..5, revoked at 6.
      if (t >= 1 && t <= 5) expect(cellOf(state, 'G', 'pr@1').on).toBe(true);
      if (t === 6) expect(state.keyed.G?.['pr@1']).toBeUndefined();
      // R rises in the step of the rev pr@2 press (tick 6): on for pr@2 from 6.
      if (t >= 6) expect(cellOf(state, 'R', 'pr@2').on).toBe(true);
      // The stale green never opens the AND, so merge is off for every key.
      expect(anyOn(state, 'and')).toBe(false);
      expect(anyOn(state, 'merge')).toBe(false);
    }
    expect(state.tick).toBe(15);

    // chk pr@2 at step 15: the whole path settles in one step, at tick 16.
    state = step(graph, state, press('chk', 'pr@2'));
    expect(state.tick).toBe(16);
    expect(cellOf(state, 'chk', 'pr@2').on).toBe(true);
    expect(cellOf(state, 'G', 'pr@2').on).toBe(true);
    expect(cellOf(state, 'and', 'pr@2').on).toBe(true);
    expect(cellOf(state, 'merge', 'pr@2').on).toBe(true);
  });

  test('an unkeyed clock broadcasts to a keyed latch', () => {
    const graph: SimGraph = {
      things: [
        { id: 'clock', rule: 'clock' },
        { id: 'pin', rule: 'button' },
        { id: 'P', rule: 'latch' },
        { id: 'and', rule: 'and' },
        { id: 'sync', rule: 'relay' },
      ],
      links: [
        { a: 'pin', b: 'P', kind: 'causes' },
        { a: 'clock', b: 'and', kind: 'causes' },
        { a: 'P', b: 'and', kind: 'causes' },
        { a: 'and', b: 'sync', kind: 'causes' },
      ],
    };
    let state = createState(graph);
    const clockOn: number[] = [];
    const pinOn: number[] = [];
    const pOn: number[] = [];
    const andOn: number[] = [];
    const syncOn: number[] = [];
    for (let i = 0; i < 8; i++) {
      state = step(graph, state, i === 0 ? press('pin', 'main@7') : new Map());
      const t = state.tick;
      if (state.things.clock.on) clockOn.push(t);
      if (cellOf(state, 'pin', 'main@7').on) pinOn.push(t);
      if (cellOf(state, 'P', 'main@7').on) pOn.push(t);
      if (cellOf(state, 'and', 'main@7').on) andOn.push(t);
      if (cellOf(state, 'sync', 'main@7').on) syncOn.push(t);
      // sync is never on for the unkeyed key.
      expect(state.things.sync.on).toBe(false);
    }
    expect(clockOn).toEqual([4, 8]);
    expect(pinOn).toEqual([1, 2]);
    expect(pOn).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // The unkeyed clock (on at 4 and 8) broadcasts to main@7, so and and sync follow in that tick.
    expect(andOn).toEqual([4, 8]);
    expect(syncOn).toEqual([4, 8]);
  });

  test('a keyed cell is garbage-collected when it goes quiet', () => {
    const graph: SimGraph = {
      things: [
        { id: 'check', rule: 'button' },
        { id: 'green', rule: 'latch' },
      ],
      links: [{ a: 'check', b: 'green', kind: 'causes' }],
    };
    let state = createState(graph);
    state = step(graph, state, press('check', 'pr@1'));
    expect(state.keyed.check?.['pr@1']).toBeDefined();
    for (let i = 0; i < 4; i++) state = step(graph, state, new Map());
    expect(state.keyed.check?.['pr@1']).toBeUndefined();
  });

  test('step does not mutate a keyed input state', () => {
    const graph: SimGraph = {
      things: [
        { id: 'check', rule: 'button' },
        { id: 'green', rule: 'latch' },
      ],
      links: [{ a: 'check', b: 'green', kind: 'causes' }],
    };
    const state = step(graph, createState(graph), press('check', 'pr@1'));
    const before = JSON.stringify(state);
    step(graph, state, press('check', 'pr@2'));
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('evaluation order independence', () => {
  const pipeline = (): SimGraph => ({
    things: [
      { id: 'p0', rule: 'button' },
      { id: 'p1', rule: 'relay' },
      { id: 'p2', rule: 'relay' },
      { id: 'p3', rule: 'relay' },
      { id: 'p4', rule: 'relay' },
      { id: 'p5', rule: 'relay' },
      { id: 'p6', rule: 'relay' },
      { id: 'p7', rule: 'button' },
      { id: 'p8', rule: 'latch' },
      { id: 'p9', rule: 'latch' },
      { id: 'p10', rule: 'latch' },
      { id: 'p11', rule: 'latch' },
      { id: 'p12', rule: 'and' },
      { id: 'p13', rule: 'relay' },
      { id: 'p14', rule: 'relay' },
      { id: 'p15', rule: 'latch' },
      { id: 'p16', rule: 'clock' },
      { id: 'p17', rule: 'and' },
      { id: 'p18', rule: 'latch' },
      { id: 'p19', rule: 'relay' },
      { id: 'p20', rule: 'not' },
      { id: 'p21', rule: 'wait' },
    ],
    links: [
      { a: 'p0', b: 'p1', kind: 'causes' },
      { a: 'p0', b: 'p2', kind: 'causes' },
      { a: 'p2', b: 'p3', kind: 'causes' },
      { a: 'p0', b: 'p4', kind: 'causes' },
      { a: 'p4', b: 'p5', kind: 'causes' },
      { a: 'p5', b: 'p6', kind: 'causes' },
      { a: 'p1', b: 'p8', kind: 'causes' },
      { a: 'p3', b: 'p9', kind: 'causes' },
      { a: 'p6', b: 'p10', kind: 'causes' },
      { a: 'p7', b: 'p11', kind: 'causes' },
      { a: 'p8', b: 'p12', kind: 'causes' },
      { a: 'p9', b: 'p12', kind: 'causes' },
      { a: 'p10', b: 'p12', kind: 'causes' },
      { a: 'p11', b: 'p12', kind: 'causes' },
      { a: 'p12', b: 'p13', kind: 'flows' },
      { a: 'p13', b: 'p14', kind: 'flows' },
      { a: 'p14', b: 'p15', kind: 'flows' },
      { a: 'p16', b: 'p17', kind: 'causes' },
      { a: 'p15', b: 'p17', kind: 'causes' },
      { a: 'p17', b: 'p18', kind: 'flows' },
      { a: 'p18', b: 'p19', kind: 'causes' },
      { a: 'p18', b: 'p20', kind: 'causes' },
      { a: 'p20', b: 'p21', kind: 'causes' },
      { a: 'p21', b: 'p17', kind: 'causes' },
    ],
  });

  test('the deploy-pipeline graph gives the same result in graph order and reversed', () => {
    const graph = pipeline();
    const presses = { 0: new Set(['p0']), 10: new Set(['p7']) };
    const forward = runAll(graph, 40, presses);
    const backward = runAll(reversed(graph), 40, presses);
    for (let i = 0; i < 40; i++) {
      expect(backward[i].things).toEqual(forward[i].things);
      expect(backward[i].keyed).toEqual(forward[i].keyed);
    }
  });

  test('the stale-green graph gives the same result in graph order and reversed', () => {
    const graph: SimGraph = {
      things: [
        { id: 'chk', rule: 'button' },
        { id: 'G', rule: 'latch' },
        { id: 'rev', rule: 'button' },
        { id: 'R', rule: 'latch' },
        { id: 'and', rule: 'and' },
        { id: 'merge', rule: 'relay' },
      ],
      links: [
        { a: 'chk', b: 'G', kind: 'causes' },
        { a: 'rev', b: 'R', kind: 'causes' },
        { a: 'G', b: 'and', kind: 'causes' },
        { a: 'R', b: 'and', kind: 'causes' },
        { a: 'and', b: 'merge', kind: 'causes' },
      ],
    };
    const presses = { 0: press('chk', 'pr@1'), 5: press('rev', 'pr@2'), 15: press('chk', 'pr@2') };
    const forward = runAll(graph, 16, presses);
    const backward = runAll(reversed(graph), 16, presses);
    for (let i = 0; i < 16; i++) {
      expect(backward[i].things).toEqual(forward[i].things);
      expect(backward[i].keyed).toEqual(forward[i].keyed);
    }
  });
});

describe('key validation', () => {
  test('parseKey only accepts subject@N with a canonical version', () => {
    expect(parseKey('a@b@3')).toEqual({ subject: 'a@b@3', version: 0 }); // invalid: treated as an unversioned subject
    expect(isValidKey('a@b@3')).toBe(false); // the subject may not hold an @
    for (const bad of ['x@-1', 'pr@', 'pr@1e2', 'pr@ 2', 'pr@01', '@3']) {
      expect(isValidKey(bad)).toBe(false);
      expect(parseKey(bad).version).toBe(0);
    }
    expect(isValidKey('pr@0')).toBe(true);
    expect(isValidKey('pr@12')).toBe(true);
  });
  test('latest never holds the empty subject', () => {
    const graph: SimGraph = { things: [{ id: 'b', rule: 'button' }], links: [] };
    const next = step(graph, createState(graph), new Map([['b', '@3']]));
    expect('' in next.latest).toBe(false);
  });
});

/** The ticks (1..steps) at which `id`'s unkeyed cell is on. */
function ticksOn(
  graph: SimGraph,
  steps: number,
  presses: Record<number, ReadonlySet<string> | ReadonlyMap<string, string>>,
  id: string,
): number[] {
  return runAll(graph, steps, presses)
    .filter((s) => s.things[id].on)
    .map((s) => s.tick);
}

describe('WS1b: held claims, clock period and phase, cause and flow', () => {
  // s sets the hold h, c clears it (a "clears when" link), r is a relay derived from h.
  const held = (): SimGraph => ({
    things: [
      { id: 's', rule: 'button' },
      { id: 'c', rule: 'button' },
      { id: 'h', rule: 'hold' },
      { id: 'r', rule: 'relay' },
    ],
    links: [
      { a: 's', b: 'h', kind: 'causes' },
      { a: 'c', b: 'h', kind: 'causes', clear: true },
      { a: 'h', b: 'r', kind: 'causes' },
    ],
  });

  test('a hold is set by one cause and cleared by another, in the same tick', () => {
    // s at step 0 (on 1-2) sets h at 1. c at step 4 (on 5-6) clears h at 5, and r with it (links take
    // 0 steps). s at step 8 (on 9-10) sets h at 9. s and c both at step 12 (on 13-14): clear wins.
    const presses = { 0: new Set(['s']), 4: new Set(['c']), 8: new Set(['s']), 12: new Set(['s', 'c']) };
    expect(findCycles(held())).toEqual([]);
    expect(ticksOn(held(), 16, presses, 's')).toEqual([1, 2, 9, 10, 13, 14]);
    expect(ticksOn(held(), 16, presses, 'c')).toEqual([5, 6, 13, 14]);
    expect(ticksOn(held(), 16, presses, 'h')).toEqual([1, 2, 3, 4, 9, 10, 11, 12]);
    expect(ticksOn(held(), 16, presses, 'r')).toEqual([1, 2, 3, 4, 9, 10, 11, 12]);
    expect(ticksOn(reversed(held()), 16, presses, 'h')).toEqual([1, 2, 3, 4, 9, 10, 11, 12]);
  });

  test('a second press of the setter keeps a hold on (a toggle latch would go off)', () => {
    // s at step 0 and step 5: h is set at 1 and stays on; the latch in its place goes off at 6.
    const presses = { 0: new Set(['s']), 5: new Set(['s']) };
    expect(ticksOn(held(), 10, presses, 'h')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const latch: SimGraph = {
      ...held(),
      things: held().things.map((t) => (t.id === 'h' ? { ...t, rule: 'latch' } : t)),
    };
    expect(ticksOn(latch, 10, presses, 'h')).toEqual([1, 2, 3, 4, 5]);
  });

  test('a keyed clear clears only its key; an unkeyed clear clears every key', () => {
    // s for key a at step 0 and for key b at step 1; c for key a at step 3; c unkeyed at step 6.
    const presses: Record<number, Map<string, string>> = {
      0: press('s', 'a'),
      1: press('s', 'b'),
      3: press('c', 'a'),
      6: press('c', ''),
    };
    const keys = runAll(held(), 9, presses).map((s) => onKeys(s, 'h'));
    expect(keys).toEqual([['a'], ['a', 'b'], ['a', 'b'], ['b'], ['b'], ['b'], [], [], []]);
    const frames = runAll(held(), 9, presses);
    // A cleared keyed cell goes quiet and is garbage-collected in the same tick.
    expect(frames[3].keyed.h?.a).toBeUndefined();
    expect(frames[6].keyed.h).toBeUndefined();
    for (const f of frames) expect(f.things.h.on).toBe(false);
  });

  test('newest wins still revokes a held claim', () => {
    const graph: SimGraph = {
      things: [
        { id: 'chk', rule: 'button' },
        { id: 'G', rule: 'hold' },
        { id: 'other', rule: 'button' },
      ],
      links: [{ a: 'chk', b: 'G', kind: 'causes' }],
    };
    // chk pr@1 at step 0 sets G for pr@1 at 1; other pr@2 at step 3 revokes it at 4 and after.
    const frames = runAll(graph, 6, { 0: press('chk', 'pr@1'), 3: press('other', 'pr@2') });
    expect(frames.map((s) => onKeys(s, 'G'))).toEqual([['pr@1'], ['pr@1'], ['pr@1'], [], [], []]);
    for (const f of frames.slice(3)) expect(f.keyed.G?.['pr@1']).toBeUndefined();
  });

  test('two clocks with different phases fire on different ticks', () => {
    const graph: SimGraph = {
      things: [
        { id: 'c0', rule: 'clock', period: 4, phase: 0 },
        { id: 'c1', rule: 'clock', period: 4, phase: 1 },
        { id: 'c2', rule: 'clock' },
        { id: 'c3', rule: 'clock', period: 3, phase: 2 },
      ],
      links: [],
    };
    expect(ticksOn(graph, 12, {}, 'c0')).toEqual([4, 8, 12]);
    expect(ticksOn(graph, 12, {}, 'c1')).toEqual([1, 5, 9]);
    expect(ticksOn(graph, 12, {}, 'c2')).toEqual([4, 8, 12]); // no params: today's tick % 4
    expect(ticksOn(graph, 12, {}, 'c3')).toEqual([2, 5, 8, 11]);
  });

  test('a flow and a cause with the same input give different results', () => {
    // a is a button: on at 1-2 after a press at step 0, so it rises once, at 1.
    // A cause carries a's level; a flow carries one object per rise of a.
    const fan = (kind: 'causes' | 'flows'): SimGraph => ({
      things: [
        { id: 'a', rule: 'button' },
        { id: 'r', rule: 'relay' },
        { id: 'w', rule: 'wait' },
        { id: 'h', rule: 'hold' },
      ],
      links: [
        { a: 'a', b: 'r', kind },
        { a: 'a', b: 'w', kind },
        { a: 'a', b: 'h', kind },
      ],
    });
    const p = { 0: new Set(['a']) };
    expect(ticksOn(fan('causes'), 6, p, 'r')).toEqual([1, 2]);
    expect(ticksOn(fan('flows'), 6, p, 'r')).toEqual([1]);
    // into a wait (a delayed link): one tick later
    expect(ticksOn(fan('causes'), 6, p, 'w')).toEqual([2, 3]);
    expect(ticksOn(fan('flows'), 6, p, 'w')).toEqual([2]);
    // into a hold the object stays at the target, either way
    expect(ticksOn(fan('causes'), 6, p, 'h')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(ticksOn(fan('flows'), 6, p, 'h')).toEqual([1, 2, 3, 4, 5, 6]);
  });

  test('a flow from a lasting source carries one object, a cause carries the level', () => {
    // a sets the hold h at 1 and h stays on; h -> r and h -> w are the link under test.
    const fromHold = (kind: 'causes' | 'flows'): SimGraph => ({
      things: [
        { id: 'a', rule: 'button' },
        { id: 'h', rule: 'hold' },
        { id: 'r', rule: 'relay' },
        { id: 'w', rule: 'wait' },
      ],
      links: [
        { a: 'a', b: 'h', kind: 'causes' },
        { a: 'h', b: 'r', kind },
        { a: 'h', b: 'w', kind },
      ],
    });
    const p = { 0: new Set(['a']) };
    expect(ticksOn(fromHold('causes'), 6, p, 'r')).toEqual([1, 2, 3, 4, 5, 6]);
    expect(ticksOn(fromHold('flows'), 6, p, 'r')).toEqual([1]);
    expect(ticksOn(fromHold('causes'), 6, p, 'w')).toEqual([2, 3, 4, 5, 6]);
    expect(ticksOn(fromHold('flows'), 6, p, 'w')).toEqual([2]);
  });
});

/** A seeded Fisher-Yates shuffle (mulberry32), so every run shuffles the same way. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let a = seed;
  const rand = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

describe('PR 3: a bounded flow queue with backpressure', () => {
  // p (a button) flows into h (a hold) through a queue of capacity 1. The clock d clears h at
  // ticks 3, 9, 15, 21 (period 6, phase 3), so h is busy most of the time and the queue fills.
  const busy = (): SimGraph => ({
    things: [
      { id: 'p', rule: 'button' },
      { id: 'h', rule: 'hold' },
      { id: 'd', rule: 'clock', period: 6, phase: 3 },
    ],
    links: [
      { a: 'p', b: 'h', kind: 'flows', capacity: 1 },
      { a: 'd', b: 'h', kind: 'causes', clear: true },
    ],
  });
  // p pressed at steps 0, 3, 6, 9, 12: it rises at ticks 1, 4, 7, 10, 13.
  const busyPresses = {
    0: new Set(['p']),
    3: new Set(['p']),
    6: new Set(['p']),
    9: new Set(['p']),
    12: new Set(['p']),
  };

  // Three buttons set three shas on main at once; main flows into build through a queue of capacity 1.
  const burst = (): SimGraph => ({
    things: [
      { id: 'b1', rule: 'button' },
      { id: 'b2', rule: 'button' },
      { id: 'b3', rule: 'button' },
      { id: 'main', rule: 'relay' },
      { id: 'build', rule: 'relay' },
    ],
    links: [
      { a: 'b1', b: 'main', kind: 'causes' },
      { a: 'b2', b: 'main', kind: 'causes' },
      { a: 'b3', b: 'main', kind: 'causes' },
      { a: 'main', b: 'build', kind: 'flows', capacity: 1 },
    ],
  });
  const burstPresses = {
    0: new Map([
      ['b1', 'sha-c'],
      ['b2', 'sha-a'],
      ['b3', 'sha-b'],
    ]),
  };

  const queueLen = (s: SimState, id: string): number => s.queues[id]?.length ?? 0;
  const heldLen = (s: SimState, id: string): number => s.held[id]?.length ?? 0;

  test('a full queue blocks its source, shown as waiting', () => {
    const graph = busy();
    const frames = runAll(graph, 26, busyPresses);
    expect(frames.filter((s) => s.things.p.rose).map((s) => s.tick)).toEqual([1, 4, 7, 10, 13]);
    expect(frames.filter((s) => s.things.h.rose).map((s) => s.tick)).toEqual([1, 4, 10, 16, 22]);
    expect(ticksOn(graph, 26, busyPresses, 'h')).toEqual([
      1, 2, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 22, 23, 24, 25, 26,
    ]);
    // The queue never holds more than its capacity (the badge never reads 2/1); the extra item is
    // held at p.
    expect(frames.map((s) => queueLen(s, 'p>h'))).toEqual([
      0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0,
    ]);
    expect(frames.map((s) => heldLen(s, 'p>h'))).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
    expect(frames.filter((s) => waitingIds(graph, s).length > 0).map((s) => s.tick)).toEqual([13, 14, 15]);
    expect(waitingIds(graph, frames[12])).toEqual(['p']);
    expect(queueId(graph.links[0])).toBe('p>h');
    // An empty queue or held list is not stored.
    expect(frames[25].queues).toEqual({});
    expect(frames[25].held).toEqual({});
    // step stays pure with a non-empty queue.
    const before = JSON.stringify(frames[12]);
    step(graph, frames[12], new Set());
    expect(JSON.stringify(frames[12])).toBe(before);
  });

  test('a keyed burst leaves in key order, one item each time the target is idle', () => {
    const graph = burst();
    const frames = runAll(graph, 8, burstPresses);
    expect(frames.map((s) => onKeys(s, 'main'))).toEqual([
      ['sha-a', 'sha-b', 'sha-c'],
      ['sha-a', 'sha-b', 'sha-c'],
      [],
      [],
      [],
      [],
      [],
      [],
    ]);
    expect(frames.map((s) => onKeys(s, 'build'))).toEqual([['sha-a'], [], ['sha-b'], [], ['sha-c'], [], [], []]);
    expect(frames.map((s) => s.queues['main>build'] ?? [])).toEqual([
      ['sha-b'],
      ['sha-b'],
      ['sha-c'],
      ['sha-c'],
      [],
      [],
      [],
      [],
    ]);
    expect(frames.map((s) => s.held['main>build'] ?? [])).toEqual([['sha-c'], ['sha-c'], [], [], [], [], [], []]);
    expect(frames.map((s) => waitingIds(graph, s))).toEqual([['main'], ['main'], [], [], [], [], [], []]);
  });

  test('n in = n out: every pushed item is popped, and none is lost on the way', () => {
    const frames = runAll(busy(), 26, busyPresses);
    let pushed = 0;
    let popped = 0;
    for (const s of frames) {
      if (s.things.p.rose) pushed++;
      if (s.things.h.rose) popped++;
      expect(pushed).toBe(popped + queueLen(s, 'p>h') + heldLen(s, 'p>h'));
    }
    expect([pushed, popped]).toEqual([5, 5]);

    // Keyed: 3 shas rise at main, and build takes each once.
    const keyed = runAll(burst(), 8, burstPresses);
    const took = keyed.flatMap((s) => onKeys(s, 'build'));
    expect(took).toEqual(['sha-a', 'sha-b', 'sha-c']);
    expect(keyed[7].queues).toEqual({});
    expect(keyed[7].held).toEqual({});
  });

  test('a hold that is cleared this tick takes nothing, so the item is not lost', () => {
    // p rises at 3, the tick the clock d clears h (period 6, phase 3). h was off at 2, but the item
    // stays queued through the clear and h takes it at 4.
    const graph = busy();
    const frames = runAll(graph, 8, { 2: new Set(['p']) });
    expect(frames.map((s) => queueLen(s, 'p>h'))).toEqual([0, 0, 1, 0, 0, 0, 0, 0]);
    expect(frames.filter((s) => s.things.h.rose).map((s) => s.tick)).toEqual([4]);
  });

  test('the result is the same under shuffled order', () => {
    // busy and burst side by side, plus h -> w, a queue into a wait (a delayed link).
    const graph: SimGraph = {
      things: [...busy().things, ...burst().things, { id: 'w', rule: 'wait' }],
      links: [...busy().links, ...burst().links, { a: 'h', b: 'w', kind: 'flows', capacity: 2 }],
    };
    const presses: Record<number, ReadonlySet<string> | ReadonlyMap<string, string>> = {
      ...busyPresses,
      0: new Map([
        ['p', ''],
        ['b1', 'sha-c'],
        ['b2', 'sha-a'],
        ['b3', 'sha-b'],
      ]),
    };
    const forward = runAll(graph, 26, presses);
    const orders = [reversed(graph)];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      orders.push({ things: shuffled(graph.things, seed), links: shuffled(graph.links, seed + 100) });
    }
    for (const g of orders) {
      const frames = runAll(g, 26, presses);
      for (let i = 0; i < 26; i++) {
        expect(frames[i].things).toEqual(forward[i].things);
        expect(frames[i].keyed).toEqual(forward[i].keyed);
        expect(frames[i].queues).toEqual(forward[i].queues);
        expect(frames[i].held).toEqual(forward[i].held);
        expect([...waitingIds(g, frames[i])].sort()).toEqual([...waitingIds(graph, forward[i])].sort());
      }
    }
  });

  test('no capacity, or a capacity on a cause, means no queue', () => {
    const fan = (capacity?: number): SimGraph => ({
      things: [
        { id: 'a', rule: 'button' },
        { id: 'r', rule: 'relay' },
        { id: 'f', rule: 'relay' },
      ],
      links: [
        { a: 'a', b: 'r', kind: 'causes', capacity },
        { a: 'a', b: 'f', kind: 'flows' },
      ],
    });
    const p = { 0: new Set(['a']), 3: new Set(['a']) };
    const plain = runAll(fan(), 8, p);
    const capped = runAll(fan(3), 8, p);
    for (let i = 0; i < 8; i++) {
      expect(capped[i]).toEqual(plain[i]);
      expect(plain[i].queues).toEqual({});
      expect(plain[i].held).toEqual({});
    }
    expect(ticksOn(fan(3), 8, p, 'r')).toEqual([1, 2, 4, 5]);
    expect(ticksOn(fan(3), 8, p, 'f')).toEqual([1, 4]);
  });

  test('a queue is not a wait: a loop through it alone is still a wait-less cycle', () => {
    const graph: SimGraph = {
      things: [
        { id: 'x', rule: 'relay' },
        { id: 'y', rule: 'relay' },
      ],
      links: [
        { a: 'x', b: 'y', kind: 'flows', capacity: 1 },
        { a: 'y', b: 'x', kind: 'causes' },
      ],
    };
    expect(findCycles(graph)).toEqual([['x', 'y']]);
  });
});

describe('PR 4: a keyed Store with a group fold', () => {
  const EU = '{alertname=InstanceDown,cluster=eu}';
  const US = '{alertname=InstanceDown,cluster=us}';
  // Five alerts: a1, a2 and a4 in cluster eu, a3 and a5 in cluster us. `instance` is not grouped on.
  const labels = {
    'alert/a1': { alertname: 'InstanceDown', cluster: 'eu', instance: 'n1' },
    'alert/a2': { alertname: 'InstanceDown', cluster: 'eu', instance: 'n2' },
    'alert/a3': { alertname: 'InstanceDown', cluster: 'us', instance: 'n3' },
    'alert/a4': { alertname: 'InstanceDown', cluster: 'eu', instance: 'n4' },
    'alert/a5': { alertname: 'InstanceDown', cluster: 'us', instance: 'n5' },
  };
  // The corpus sentence (corpus/alertmanager.json): firing alerts queue into the `groups` Store
  // (capacity 50), which folds them by alertname and cluster; each group goes through group_wait
  // (a wait) to notify. `fire` and `resolve` are buttons pressed with an alert key.
  const am = (): SimGraph => ({
    things: [
      { id: 'fire', rule: 'button' },
      { id: 'resolve', rule: 'button' },
      { id: 'firing', rule: 'hold' },
      { id: 'groups', rule: 'hold', groupBy: ['alertname', 'cluster'] },
      { id: 'group-wait', rule: 'wait' },
      { id: 'notify', rule: 'relay' },
    ],
    links: [
      { a: 'fire', b: 'firing', kind: 'causes' },
      { a: 'resolve', b: 'firing', kind: 'causes', clear: true },
      { a: 'firing', b: 'groups', kind: 'flows', capacity: 50 },
      { a: 'resolve', b: 'groups', kind: 'causes', clear: true },
      { a: 'groups', b: 'group-wait', kind: 'flows' },
      { a: 'group-wait', b: 'notify', kind: 'flows' },
    ],
    labels,
  });
  // The same, but five buttons fire all five alerts in the same step.
  const burst = (): SimGraph => {
    const g = am();
    const buttons = [1, 2, 3, 4, 5].map((i) => ({ id: `f${i}`, rule: 'button' as const }));
    return {
      things: [...buttons, ...g.things],
      links: [...buttons.map((b) => ({ a: b.id, b: 'firing', kind: 'causes' as const })), ...g.links],
      labels,
    };
  };
  const burstPresses = {
    0: new Map([
      ['f1', 'alert/a5'],
      ['f2', 'alert/a3'],
      ['f3', 'alert/a1'],
      ['f4', 'alert/a4'],
      ['f5', 'alert/a2'],
    ]),
  };
  /** Every (tick, group) where notify rose, in tick order. */
  const notifies = (frames: SimState[]): string[] =>
    frames.flatMap((s) =>
      Object.keys(s.keyed.notify ?? {})
        .filter((k) => s.keyed.notify[k].rose)
        .sort()
        .map((k) => `${s.tick} ${k}`),
    );
  const count = (s: SimState): number => s.items.groups?.length ?? 0;

  test('groupKey reads the groupBy labels in order; a missing label is empty', () => {
    expect(groupKey(['alertname', 'cluster'], labels['alert/a3'])).toBe(US);
    expect(groupKey(['cluster', 'team'], labels['alert/a1'])).toBe('{cluster=eu,team=}');
    expect(groupKey(['alertname'])).toBe('{alertname=}');
    expect(groupKey([])).toBe('{}');
  });

  test('5 alerts in 2 groups give 2 notifies', () => {
    const presses = {
      0: press('fire', 'alert/a1'),
      1: press('fire', 'alert/a2'),
      2: press('fire', 'alert/a3'),
      3: press('fire', 'alert/a4'),
      4: press('fire', 'alert/a5'),
    };
    const frames = runAll(am(), 10, presses);
    expect(notifies(frames)).toEqual([`2 ${EU}`, `4 ${US}`]);
    // The count badge: the number of items the Store holds.
    expect(frames.map(count)).toEqual([1, 2, 3, 4, 5, 5, 5, 5, 5, 5]);
    expect(frames[9].items.groups).toEqual(['alert/a1', 'alert/a2', 'alert/a3', 'alert/a4', 'alert/a5']);
    // The Store's keyed cells are its groups, not its items; its unkeyed cell stays off.
    expect(frames.map((s) => onKeys(s, 'groups'))).toEqual([
      [EU],
      [EU],
      [EU, US],
      [EU, US],
      [EU, US],
      [EU, US],
      [EU, US],
      [EU, US],
      [EU, US],
      [EU, US],
    ]);
    expect(frames.every((s) => !s.things.groups.on)).toBe(true);
    expect(frames.filter((s) => onKeys(s, 'group-wait').length > 0).map((s) => s.tick)).toEqual([2, 4]);
    // A thing without groupBy holds no items.
    expect(Object.keys(frames[9].items)).toEqual(['groups']);
  });

  test('a burst through the queue: one item a tick, still one notify per group', () => {
    const frames = runAll(burst(), 8, burstPresses);
    expect(notifies(frames)).toEqual([`2 ${EU}`, `4 ${US}`]);
    expect(frames.map((s) => s.queues['firing>groups']?.length ?? 0)).toEqual([4, 3, 2, 1, 0, 0, 0, 0]);
    expect(frames.map(count)).toEqual([1, 2, 3, 4, 5, 5, 5, 5]);
    expect(frames.map((s) => s.items.groups)).toEqual([
      ['alert/a1'],
      ['alert/a1', 'alert/a2'],
      ['alert/a1', 'alert/a2', 'alert/a3'],
      ['alert/a1', 'alert/a2', 'alert/a3', 'alert/a4'],
      ['alert/a1', 'alert/a2', 'alert/a3', 'alert/a4', 'alert/a5'],
      ['alert/a1', 'alert/a2', 'alert/a3', 'alert/a4', 'alert/a5'],
      ['alert/a1', 'alert/a2', 'alert/a3', 'alert/a4', 'alert/a5'],
      ['alert/a1', 'alert/a2', 'alert/a3', 'alert/a4', 'alert/a5'],
    ]);
  });

  test('the newest key wins per subject inside a Store', () => {
    // a1@1 fires, then a1@2 replaces it in the same step it arrives; a late a1@1 is ignored.
    const presses = {
      0: press('fire', 'alert/a1@1'),
      2: press('fire', 'alert/a1@2'),
      4: press('fire', 'alert/a1@1'),
    };
    const frames = runAll(am(), 8, presses);
    expect(frames.map((s) => s.items.groups)).toEqual([
      ['alert/a1@1'],
      ['alert/a1@1'],
      ['alert/a1@2'],
      ['alert/a1@2'],
      ['alert/a1@2'],
      ['alert/a1@2'],
      ['alert/a1@2'],
      ['alert/a1@2'],
    ]);
    // Same group all along, so it never rises again: one notify.
    expect(notifies(frames)).toEqual([`2 ${EU}`]);
  });

  test('a clear removes items; an emptied group falls and its next alert notifies again', () => {
    const presses = {
      0: press('fire', 'alert/a1'),
      1: press('fire', 'alert/a2'),
      3: press('resolve', 'alert/a1'),
      5: press('resolve', 'alert/a2'),
      7: press('fire', 'alert/a4'),
    };
    const frames = runAll(am(), 10, presses);
    expect(frames.map(count)).toEqual([1, 2, 2, 1, 1, 0, 0, 1, 1, 1]);
    expect(frames.map((s) => onKeys(s, 'groups').length)).toEqual([1, 1, 1, 1, 1, 0, 0, 1, 1, 1]);
    expect(notifies(frames)).toEqual([`2 ${EU}`, `9 ${EU}`]);
    // An empty Store is not stored.
    expect(frames[5].items).toEqual({});
    expect(frames[5].keyed.groups).toBeUndefined();
  });

  test('the Store result is the same under shuffled order', () => {
    const graph = burst();
    const presses = { ...burstPresses, 3: press('resolve', 'alert/a1'), 6: press('f1', 'alert/a5@2') };
    const forward = runAll(graph, 12, presses);
    const orders = [{ ...reversed(graph), labels }];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      orders.push({ things: shuffled(graph.things, seed), links: shuffled(graph.links, seed + 100), labels });
    }
    for (const g of orders) {
      const frames = runAll(g, 12, presses);
      for (let i = 0; i < 12; i++) {
        expect(frames[i].things).toEqual(forward[i].things);
        expect(frames[i].keyed).toEqual(forward[i].keyed);
        expect(frames[i].queues).toEqual(forward[i].queues);
        expect(frames[i].items).toEqual(forward[i].items);
      }
    }
    expect(notifies(forward)).toEqual([`2 ${EU}`, `4 ${US}`]);
  });
});
