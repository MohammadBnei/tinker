import { describe, expect, test } from 'bun:test';
import { PRESET_NAMES, PRESETS, type Preset } from './presets';
import { createState, findCycles, type SimGraph, step } from './sim';

function graphOf(preset: Preset): SimGraph {
  return {
    things: preset.things.map((t) => ({ id: t.id, rule: t.rule })),
    links: preset.links.map((l) => ({ a: l.a, b: l.b, kind: l.kind, clear: l.clear, capacity: l.capacity })),
  };
}

/** Runs `n` ticks; `presses` maps a step index (0-based) to the ids pressed in that step. */
function run(preset: Preset, n: number, presses: Record<number, string[]> = {}): Record<number, string[]> {
  const graph = graphOf(preset);
  let state = createState(graph);
  const at: Record<number, string[]> = {};
  for (let i = 0; i < n; i++) {
    state = step(graph, state, new Set(presses[i] ?? []));
    at[state.tick] = graph.things.filter((t) => state.things[t.id].on).map((t) => t.id);
  }
  return at;
}

/** The ticks in 1..40 a preset id is on. */
function ticksOn(at: Record<number, string[]>, id: string, upto = 40): number[] {
  const out: number[] = [];
  for (let tick = 1; tick <= upto; tick++) if (at[tick].includes(id)) out.push(tick);
  return out;
}

const range = (from: number, to: number): number[] => [...Array(to - from + 1)].map((_, i) => from + i);

describe('presets', () => {
  test('the seven presets are present, in order', () => {
    expect([...PRESET_NAMES]).toEqual([
      'relay-chain',
      'two-key-door',
      'blinker',
      'counter',
      'deploy-pipeline',
      'queue',
      'fleet-loop',
    ]);
    for (const name of PRESET_NAMES) expect(PRESETS[name].name).toBe(name);
  });

  test('every preset is a valid graph: no wait-less loop', () => {
    for (const name of PRESET_NAMES) expect(findCycles(graphOf(PRESETS[name]))).toEqual([]);
  });

  test('relay chain: a press reaches the whole chain in the same tick', () => {
    // A link takes no time: the button at step 0 is on at tick 1 and every relay follows in it.
    const at = run(PRESETS['relay-chain'], 7, { 0: ['a'] });
    expect(at[1]).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(at[2]).toEqual(['a', 'b', 'c', 'd', 'e']);
    for (let tick = 3; tick <= 7; tick++) expect(at[tick]).toEqual([]);
  });

  test('two-key door: both keys open it, one key does not', () => {
    // a at step 0 -> tick 1; la rises in the same step. b at step 10 -> tick 11; lb, and and door
    // all settle in that one step (links take no time).
    const at = run(PRESETS['two-key-door'], 16, { 0: ['a'], 10: ['b'] });
    expect(at[1]).toEqual(['a', 'la']);
    expect(at[2]).toEqual(['a', 'la']);
    for (let tick = 3; tick <= 10; tick++) expect(at[tick]).toEqual(['la']);
    expect(at[11]).toEqual(['b', 'la', 'lb', 'and', 'door']);
    expect(at[12]).toEqual(['b', 'la', 'lb', 'and', 'door']);
    for (let tick = 13; tick <= 16; tick++) expect(at[tick]).toEqual(['la', 'lb', 'and', 'door']);

    const onlyA = run(PRESETS['two-key-door'], 40, { 0: ['a'] });
    for (let tick = 1; tick <= 40; tick++) expect(onlyA[tick]).not.toContain('door');
  });

  test('blinker: NOT and a wait blink every tick', () => {
    // The wait is the loop's one-tick delay: n (NOT) is on odd ticks, r (wait) on even ones.
    const at = run(PRESETS.blinker, 7);
    expect(at[1]).toEqual(['n']);
    expect(at[2]).toEqual(['r']);
    expect(at[3]).toEqual(['n']);
    expect(at[4]).toEqual(['r']);
    expect(at[5]).toEqual(['n']);
    expect(at[6]).toEqual(['r']);
    expect(at[7]).toEqual(['n']);
  });

  test('counter: the relay lights on the 3rd clock pulse, in the same tick', () => {
    const at = run(PRESETS.counter, 40);
    expect(ticksOn(at, 'clk')).toEqual([4, 8, 12, 16, 20, 24, 28, 32, 36, 40]);
    expect(ticksOn(at, 'cnt')).toEqual([12, 24, 36]);
    expect(ticksOn(at, 'out')).toEqual([12, 24, 36]);
  });

  test('deploy-pipeline: the agent circuit runs from PR to probe', () => {
    const at = run(PRESETS['deploy-pipeline'], 40, { 0: ['p0'], 10: ['p7'] });

    // Every tick below is one `step` of `sim.ts` with a press of p0 at step 0 (tick 1) and p7 at
    // step 10 (tick 11). A link takes no time: a relay follows its source in the same tick, a
    // hold is set by any input on and then stays on, an `and` needs all its inputs on that tick, a
    // `clock` is on when tick % 4 === 0, and a `wait` is on one tick after its input. A `causes`
    // link carries its source's level; a `flows` link carries one object per rise of its source.
    //
    // p0 is a button: on at ticks 1–2, and p1…p6 (relays) follow it in that same tick. Their
    // holds (p8…p10) are set at 1 and stay to 40. p7 (button) is on at 11–12; p11 (revue OK)
    // is set at 11, and p12 (`and` of p8…p11) is on from 11.
    expect(ticksOn(at, 'p0')).toEqual([1, 2]);
    for (const id of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']) expect(ticksOn(at, id)).toEqual([1, 2]);
    for (const id of ['p8', 'p9', 'p10']) expect(ticksOn(at, id)).toEqual(range(1, 40));
    expect(ticksOn(at, 'p7')).toEqual([11, 12]);
    for (const id of ['p11', 'p12', 'p15']) expect(ticksOn(at, id)).toEqual(range(11, 40));
    // p12 -> p13 -> p14 are flows: p12 rises once (at 11), so one object passes p13 and p14 at 11.
    // p14 -> p15 is a flow into a hold, which keeps it: p15 is on from 11.
    for (const id of ['p13', 'p14']) expect(ticksOn(at, id)).toEqual([11]);

    // The ArgoCD clock p16 is on when tick % 4 === 0. The loop p17 → p18 → p20 → p21 → p17 holds
    // p21 (wait): p21 is on one tick after p20. p20 (`désynchronisé ?`, a NOT of p18) is on while
    // p18 is off, so p20 is on at 1–11 and p21 at 2–12. p17 (`sync`, an `and` of p16, p15 and
    // p21) can only hold at 12: p16 is on there (12 % 4 === 0), p15 is on, and p21 is on.
    expect(ticksOn(at, 'p16')).toEqual([4, 8, 12, 16, 20, 24, 28, 32, 36, 40]);
    expect(ticksOn(at, 'p20')).toEqual(range(1, 11));
    expect(ticksOn(at, 'p21')).toEqual(range(2, 12));
    expect(ticksOn(at, 'p17')).toEqual([12]);
    // p17 -> p18 is a flow: p17 rises at 12, so p18 (`en ligne`, a hold) is set at 12 and stays;
    // p19 (`sonde`) is a relay of p18, on in the same tick.
    expect(ticksOn(at, 'p18')).toEqual(range(12, 40));
    expect(ticksOn(at, 'p19')).toEqual(range(12, 40));
    expect(at[40]).toContain('p19');
  });

  test('deploy-pipeline: a second PR press keeps "lint vert" on', () => {
    // p0 at step 0 and again at step 5 (on 1-2 and 6-7). p8 (lint vert) is a hold: the second rise
    // of p1 sets it again, so it never goes off. A toggle latch here went off at 6.
    const at = run(PRESETS['deploy-pipeline'], 40, { 0: ['p0'], 5: ['p0'], 10: ['p7'] });
    expect(PRESETS['deploy-pipeline'].things.find((t) => t.id === 'p8')?.label).toBe('lint vert');
    expect(ticksOn(at, 'p0')).toEqual([1, 2, 6, 7]);
    for (const id of ['p8', 'p9', 'p10']) expect(ticksOn(at, id)).toEqual(range(1, 40));
    for (const id of ['p11', 'p12', 'p15']) expect(ticksOn(at, id)).toEqual(range(11, 40));
    expect(ticksOn(at, 'p18')).toEqual(range(12, 40));
  });
});
