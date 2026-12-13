import { describe, expect, test } from 'bun:test';
import { explain, type HistoryGraph } from './history';
import { PRESETS, type PresetName } from './presets';
import { RULE_FNS, type RuleSelf } from './rules';
import { createState, onIds, type SimState, step } from './sim';
import { KEY_HUE, TOKEN_COLOUR } from './theme';
import {
  DEFAULT_SPEED,
  HOP_MS,
  hopsOf,
  isSpeed,
  keyColour,
  nextTickMs,
  ONE_X_TICK_MS,
  outcomeOf,
  replayMs,
  SPEEDS,
  TICK_MS,
  waitProgress,
} from './tokens';

/** A preset as the sim and the replay read it: link ids `l0, l1, ...` in preset link order. */
function graphOf(name: PresetName): HistoryGraph {
  const preset = PRESETS[name];
  return {
    things: preset.things.map((t) => ({ id: t.id, rule: t.rule, delay: t.delay })),
    links: preset.links.map((l, i) => ({
      id: `l${i}`,
      a: l.a,
      b: l.b,
      kind: l.kind,
      clear: l.clear,
      capacity: l.capacity,
    })),
  };
}

interface At {
  tick: number;
  on: string[];
  hops: string[];
  lightAt: Record<string, number>;
  mem: Record<string, number>;
}

/** Runs `n` steps; `presses[t]` lands in the step from tick t (so it shows at tick t + 1). */
function replay(graph: HistoryGraph, presses: Record<number, string[]>, n: number): At[] {
  let state: SimState = createState(graph);
  const out: At[] = [];
  for (let t = 0; t < n; t++) {
    const next = step(graph, state, new Set(presses[t] ?? []));
    const r = hopsOf(graph, explain(graph, state, next));
    out.push({
      tick: next.tick,
      on: onIds(graph, next),
      hops: r.hops.map((h) => `${h.a}>${h.b}@${h.slot}${h.parks ? ' parks' : ''}`),
      lightAt: r.lightAt,
      mem: Object.fromEntries(graph.things.map((th) => [th.id, next.things[th.id].mem])),
    });
    state = next;
  }
  return out;
}

const at = (r: At[], tick: number): At => r[tick - 1];
const off: RuleSelf = { on: false, mem: 0, prev: false };
const on: RuleSelf = { on: true, mem: 0, prev: false };

describe('tokens', () => {
  test('a relay chain: one hop per link, one slot apart', () => {
    const r = replay(graphOf('relay-chain'), { 0: ['a'] }, 3);
    expect(at(r, 1).hops).toEqual(['a>b@0', 'b>c@1', 'c>d@2', 'd>e@3']);
    expect(at(r, 1).lightAt).toEqual({ a: 0, b: 1, c: 2, d: 3, e: 4 });
    expect(at(r, 2).hops).toEqual([]);
  });

  test('the fleet loop: hops at ticks 1, 3, 7 and 14', () => {
    const r = replay(graphOf('fleet-loop'), { 0: ['sess'], 13: ['ok'] }, 15);
    expect(at(r, 1).hops).toEqual(['sess>draft@0', 'draft>doubt@1 parks']);
    expect(at(r, 3).hops).toEqual(['doubt>ready@0', 'ready>bridge@1', 'bridge>core@2', 'core>build@3 parks']);
    expect(at(r, 7).hops).toEqual(['build>pr@0', 'pr>ci@1 parks', 'pr>rev@1', 'rev>fix@2']);
    expect(at(r, 14).hops).toEqual(['ok>okh@0', 'okh>merge@1', 'merge>done@2']);
    expect(at(r, 14).lightAt).toEqual({ ok: 0, okh: 1, merge: 2, done: 3 });
  });

  test('replay length follows the largest slot', () => {
    const changes = [
      { tick: 1, id: 'a', key: '', kind: 'rose' as const, links: [] },
      { tick: 1, id: 'b', key: '', kind: 'rose' as const, links: ['l0'] },
    ];
    const { hops } = hopsOf(graphOf('relay-chain'), changes);
    expect(hops.map((h) => h.slot)).toEqual([0, 1]);
    expect(replayMs(hops, '1')).toBe(1200);
    expect(nextTickMs('1', hops)).toBe(1200);
    expect(nextTickMs('0.5', hops)).toBe(2400);
    expect(nextTickMs('4', hops)).toBe(300);
    expect(nextTickMs('max', hops)).toBe(160);
    expect(nextTickMs('1', [])).toBe(1000);
  });

  test('the speed tables', () => {
    expect([...SPEEDS]).toEqual(['0.5', '1', '4', 'max']);
    expect(TICK_MS).toEqual({ '0.5': 2000, '1': 1000, '4': 250, max: 50 });
    expect(HOP_MS).toEqual({ '0.5': 1200, '1': 600, '4': 150, max: 80 });
    expect(DEFAULT_SPEED).toBe('1');
    expect(ONE_X_TICK_MS).toBe(1000);
    for (const s of SPEEDS) expect(isSpeed(s)).toBe(true);
    expect(isSpeed('2')).toBe(false);
  });

  test('one colour per issue subject', () => {
    expect(keyColour('')).toBe(TOKEN_COLOUR);
    expect(keyColour('fleet-7@1')).toBe(keyColour('fleet-7@2'));
    expect(keyColour('fleet-7')).toBe(keyColour('fleet-7@3'));
    expect(Object.values(KEY_HUE)).toContain(keyColour('fleet-7'));
  });

  test('wait delay 1 is a one-tick delay', () => {
    expect(RULE_FNS.wait([true], off, false, 1)).toEqual({ on: true, mem: 0 });
    expect(RULE_FNS.wait([true], off, false, 1, { delay: 1 })).toEqual({ on: true, mem: 0 });
    expect(RULE_FNS.wait([false], on, false, 1)).toEqual({ on: false, mem: 0 });
  });

  test('wait delay 3 is a three-tick shift register', () => {
    expect(RULE_FNS.wait([true], off, false, 1, { delay: 3 })).toEqual({ on: false, mem: 1 });
    expect(RULE_FNS.wait([false], { on: false, mem: 1, prev: true }, false, 1, { delay: 3 })).toEqual({
      on: false,
      mem: 2,
    });
    expect(RULE_FNS.wait([false], { on: false, mem: 2, prev: false }, false, 1, { delay: 3 })).toEqual({
      on: true,
      mem: 0,
    });
  });

  test('the fleet loop ticks exactly', () => {
    const r = replay(graphOf('fleet-loop'), { 0: ['sess'] }, 10);
    const onAt = (id: string): number[] => r.filter((x) => x.on.includes(id)).map((x) => x.tick);
    expect(onAt('core')).toEqual([3]);
    expect(onAt('build')).toEqual([7]);
    expect(onAt('pr')).toEqual([7]);
    expect(onAt('ci')).toEqual([10]);
    expect(onAt('doubt')).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    expect([at(r, 4).mem.build, at(r, 5).mem.build, at(r, 6).mem.build]).toEqual([1, 2, 4]);
  });

  test('waitProgress', () => {
    expect(waitProgress(1, 4)).toBe(0.25);
    expect(waitProgress(2, 4)).toBe(0.5);
    expect(waitProgress(4, 4)).toBe(0.75);
    expect(waitProgress(0, 4)).toBe(0);
    expect(waitProgress(5, 1)).toBe(0);
  });

  test('outcomeOf: a fail beats a win', () => {
    const things = [
      { id: 'done', label: 'merged', outcome: 'win' as const },
      { id: 'stuck', label: 'stuck — the owner must look', outcome: 'fail' as const },
    ];
    expect(outcomeOf(things, new Set())).toBeNull();
    expect(outcomeOf(things, new Set(['done']))).toEqual({ outcome: 'win', id: 'done', label: 'merged' });
    expect(outcomeOf(things, new Set(['done', 'stuck']))).toEqual({
      outcome: 'fail',
      id: 'stuck',
      label: 'stuck — the owner must look',
    });
  });

  test('the fleet loop ends at merge, or after three fix rounds', () => {
    const g = graphOf('fleet-loop');
    const things = PRESETS['fleet-loop'].things.map((t) => ({ id: t.id, label: t.label, outcome: t.outcome }));
    const win = replay(g, { 0: ['sess'], 13: ['ok'] }, 15);
    expect(outcomeOf(things, new Set(at(win, 13).on))).toBeNull();
    expect(outcomeOf(things, new Set(at(win, 14).on))).toEqual({ outcome: 'win', id: 'done', label: 'merged' });

    const fail = replay(g, { 0: ['sess'], 7: ['fix'], 15: ['fix'], 23: ['fix'] }, 26);
    const first = fail.find((x) => outcomeOf(things, new Set(x.on))?.outcome === 'fail');
    expect(first?.tick).toBe(24);
  });
});
