import { describe, expect, test } from 'bun:test';
import { clampChange, MIN_CHANGE_MS, type Shown } from './channels';
import { loopsOf, queueBadge, waitHolds } from './marks';
import { PRESETS, type PresetName } from './presets';
import { createSandbox } from './sandbox';
import type { SimGraph } from './sim';
import { styleOf } from './style';

function graphOf(name: PresetName): SimGraph {
  const preset = PRESETS[name];
  return {
    things: preset.things.map((t) => ({ id: t.id, rule: t.rule })),
    links: preset.links.map((l) => ({ a: l.a, b: l.b, kind: l.kind, clear: l.clear, capacity: l.capacity })),
  };
}

describe('marks', () => {
  test('loopsOf finds each loop that holds a wait, in graph order', () => {
    expect(loopsOf(graphOf('blinker'))).toEqual([['n', 'r']]);
    expect(loopsOf(graphOf('deploy-pipeline'))).toEqual([['p17', 'p18', 'p20', 'p21']]);
    for (const name of ['relay-chain', 'two-key-door', 'counter', 'queue'] as const) {
      expect(loopsOf(graphOf(name))).toEqual([]);
    }
  });

  test('a loop with no wait is not a ring; a wait on itself is; related links carry nothing', () => {
    const relays: SimGraph = {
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

    const selfWait: SimGraph = {
      things: [{ id: 'w', rule: 'wait' }],
      links: [{ a: 'w', b: 'w', kind: 'flows' }],
    };
    expect(loopsOf(selfWait)).toEqual([['w']]);

    const related: SimGraph = {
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

  test('queueBadge', () => {
    expect(queueBadge(0, 1, 0)).toBe('0/1');
    expect(queueBadge(12, 20, 0)).toBe('12/20');
    expect(queueBadge(1, 1, 2)).toBe('1/1 +2');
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

  test("the blinker's drain arc changes at most 3 times a second", () => {
    const sb = createSandbox();
    const ids = (sb.loadPreset('blinker') as { ok: true; ids: string[] }).ids;
    const wait = ids[1];
    const wants: boolean[] = [];
    const changes: number[] = [];
    let shown: Shown<boolean> | undefined;
    for (let k = 0; k <= 12; k++) {
      sb.stepTicks(1);
      const want = waitHolds(wait, sb.buildModel.links, sb.simInfo());
      wants.push(want);
      const next = clampChange(shown, want, 250 * k);
      if (!shown || next.value !== shown.value) changes.push(next.at);
      shown = next;
    }
    for (let i = 1; i < wants.length; i++) expect(wants[i]).not.toBe(wants[i - 1]);
    for (let i = 1; i < changes.length; i++) {
      expect(changes[i] - changes[i - 1]).toBeGreaterThanOrEqual(MIN_CHANGE_MS);
    }
  });

  test('the queue preset fills its queue, holds the rest and shows the producer waiting', () => {
    const sb = createSandbox();
    const [btn, hold] = (sb.loadPreset('queue') as { ok: true; ids: string[] }).ids;
    for (let k = 0; k < 4; k++) {
      expect(sb.press(btn)).toEqual({ ok: true });
      sb.stepTicks(k < 3 ? 3 : 1);
    }
    expect(sb.tick()).toBe(10);
    const sim = sb.simInfo();
    const id = `${btn}>${hold}`;
    expect(queueBadge(sim.queues[id]?.length ?? 0, 1, sim.held[id]?.length ?? 0)).toBe('1/1 +2');
    expect([...sim.waiting]).toEqual([btn]);
    const t = sb.buildModel.thing(btn);
    expect(styleOf(t, { selected: null, mode: 'build', sim }).status).toBe('pending');
    expect(
      styleOf(t, {
        selected: null,
        mode: 'build',
        sim: { ...sim, queues: {}, held: {}, waiting: new Set() },
      }).status,
    ).toBeNull();
    const out = sb.buildModel.links.find((l) => l.a === btn);
    expect(out?.capacity).toBe(1);
    expect(sb.buildModel.links.filter((l) => l.clear === true)).toHaveLength(1);
  });
});
