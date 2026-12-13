import { describe, expect, test } from 'bun:test';
import { HISTORY_MAX } from './history';
import { createSandbox, type Sandbox } from './sandbox';
import { createToolTable, runTool } from './tools';

type Look = ReturnType<Sandbox['look']>;
type Call = (name: string, input?: Record<string, unknown>) => Record<string, unknown>;

function setup(): { sandbox: Sandbox; table: ReturnType<typeof createToolTable>; call: Call; look: () => Look } {
  const sandbox = createSandbox({ mode: 'build' });
  const table = createToolTable(sandbox);
  const call: Call = (name, input = {}) => runTool(table, sandbox, name, input);
  const look = () => call('sandbox.look') as unknown as Look;
  return { sandbox, table, call, look };
}

function findThing(look: Look, label: string) {
  return look.things.find((t) => t.label === label);
}

describe('tools', () => {
  test('the table has every tool', () => {
    const { table } = setup();
    expect(Object.keys(table).sort()).toEqual(
      [
        'sandbox.clear',
        'sandbox.history',
        'sandbox.link',
        'sandbox.load_preset',
        'sandbox.look',
        'sandbox.move',
        'sandbox.pause',
        'sandbox.place',
        'sandbox.play',
        'sandbox.press',
        'sandbox.remove',
        'sandbox.set_label',
        'sandbox.set_mode',
        'sandbox.set_rule',
        'sandbox.step',
        'sandbox.unlink',
      ].sort(),
    );
  });

  test('history names the firing link, filters by since, and empties on reset, load and clear', () => {
    const { call, sandbox } = setup();
    call('sandbox.place', { form: 'orb', x: 0, z: 0, rule: 'button' }); // t0
    call('sandbox.place', { form: 'orb', x: 4, z: 0, rule: 'button' }); // t1
    call('sandbox.place', { form: 'cube', x: 2, z: 4, rule: 'relay' }); // t2
    call('sandbox.link', { a: 't0', b: 't2' }); // l0
    call('sandbox.link', { a: 't1', b: 't2' }); // l1
    expect(call('sandbox.history')).toEqual({ seq: 0, entries: [] });

    call('sandbox.press', { id: 't0' });
    call('sandbox.step', { n: 1 });
    call('sandbox.press', { id: 't1' });
    call('sandbox.step', { n: 3 });
    const all = [
      { seq: 1, tick: 1, id: 't0', key: '', kind: 'rose', links: [] },
      { seq: 2, tick: 1, id: 't2', key: '', kind: 'rose', links: ['l0'] },
      { seq: 3, tick: 2, id: 't1', key: '', kind: 'rose', links: [] },
      { seq: 4, tick: 3, id: 't0', key: '', kind: 'fell', links: [] },
      { seq: 5, tick: 4, id: 't1', key: '', kind: 'fell', links: [] },
      { seq: 6, tick: 4, id: 't2', key: '', kind: 'fell', links: [] },
    ];
    expect(call('sandbox.history')).toEqual({ seq: 6, entries: all });
    expect(call('sandbox.history', { since: 3 })).toEqual({ seq: 6, entries: all.slice(3) });
    expect(call('sandbox.history', { since: 6 })).toEqual({ seq: 6, entries: [] });
    for (const since of [-1, 1.5, '2']) {
      expect(call('sandbox.history', { since })).toEqual({ error: 'since must be a non-negative integer' });
    }

    // Read-only: history does not switch the mode.
    call('sandbox.set_mode', { mode: 'explore' });
    expect(call('sandbox.history', { since: 5 })).toEqual({ seq: 6, entries: all.slice(5) });
    expect(sandbox.mode()).toBe('explore');

    // A reset empties the buffer; seq goes on.
    sandbox.resetState();
    expect(call('sandbox.history')).toEqual({ seq: 6, entries: [] });

    const loaded = call('sandbox.load_preset', { name: 'relay-chain' }) as { ids: string[] };
    expect(loaded.ids).toEqual(['t3', 't4', 't5', 't6', 't7']);
    expect(call('sandbox.history')).toEqual({ seq: 6, entries: [] });
    call('sandbox.press', { id: 't3' });
    call('sandbox.step', { n: 1 });
    // A 0-step chain: every relay rises in tick 1, each naming the link from the one before.
    expect(call('sandbox.history')).toEqual({
      seq: 11,
      entries: [
        { seq: 7, tick: 1, id: 't3', key: '', kind: 'rose', links: [] },
        { seq: 8, tick: 1, id: 't4', key: '', kind: 'rose', links: ['l2'] },
        { seq: 9, tick: 1, id: 't5', key: '', kind: 'rose', links: ['l3'] },
        { seq: 10, tick: 1, id: 't6', key: '', kind: 'rose', links: ['l4'] },
        { seq: 11, tick: 1, id: 't7', key: '', kind: 'rose', links: ['l5'] },
      ],
    });

    call('sandbox.clear');
    expect(call('sandbox.history')).toEqual({ seq: 11, entries: [] });
  });

  test('history keeps the last HISTORY_MAX entries', () => {
    const { call } = setup();
    call('sandbox.place', { form: 'orb', x: 0, z: 0, rule: 'clock' }); // t0: one rise and one fall per 4 ticks
    for (let i = 0; i < 26; i++) call('sandbox.step', { n: 40 }); // 1040 ticks: 260 rises (ticks 4..1040), 259 falls (5..1037)
    const h = call('sandbox.history') as { seq: number; entries: { seq: number }[] };
    expect(h.seq).toBe(519);
    expect(h.entries).toHaveLength(HISTORY_MAX);
    expect(h.entries[0].seq).toBe(20);
    expect(h.entries[HISTORY_MAX - 1].seq).toBe(519);
  });

  test('a bad call returns an error and never throws', () => {
    const { call } = setup();
    expect(call('sandbox.nope')).toEqual({ error: 'unknown tool sandbox.nope' });
    expect(call('sandbox.place', { form: 'blob', x: 0, z: 0 }).error).toBeDefined();
    expect(call('sandbox.place', { form: 'orb', x: 'no', z: 0 }).error).toBeDefined();
    expect(call('sandbox.link', { a: 't0', b: 't0' }).error).toBeDefined();
    expect(call('sandbox.set_rule', { id: 't0', rule: 'nope' }).error).toBeDefined();
  });

  test('place, link and look build a thing and a link', () => {
    const { call, look } = setup();
    const a = call('sandbox.place', { form: 'orb', x: 0, z: 0 }) as { id: string };
    const b = call('sandbox.place', { form: 'cube', x: 4, z: 0 }) as { id: string };
    expect(a.id).toBe('t0');
    expect(b.id).toBe('t1');
    const link = call('sandbox.link', { a: a.id, b: b.id }) as { id: string };
    expect(link.id).toBe('l0');
    const world = look();
    expect(world.mode).toBe('build');
    expect(world.things).toHaveLength(2);
    expect(world.links).toEqual([{ id: 'l0', a: 't0', b: 't1', kind: 'causes' }]);
  });

  test('every tool switches to Build first, except look and set_mode', () => {
    const { sandbox, call, look } = setup();
    call('sandbox.set_mode', { mode: 'explore' });
    expect(look().mode).toBe('explore');
    call('sandbox.clear');
    expect(look().mode).toBe('build');
    call('sandbox.set_mode', { mode: 'explore' });
    call('sandbox.place', { form: 'orb', x: 0, z: 0 });
    expect(sandbox.mode()).toBe('build');
  });

  test('the two-key door, built by hand through the tools', () => {
    const { call, look } = setup();
    const a = (call('sandbox.place', { form: 'orb', rule: 'button', label: 'key A', x: -6, z: -4 }) as { id: string })
      .id;
    const b = (call('sandbox.place', { form: 'orb', rule: 'button', label: 'key B', x: 6, z: -4 }) as { id: string })
      .id;
    const la = (call('sandbox.place', { form: 'slab', rule: 'latch', label: 'latch A', x: -4, z: 0 }) as { id: string })
      .id;
    const lb = (call('sandbox.place', { form: 'slab', rule: 'latch', label: 'latch B', x: 4, z: 0 }) as { id: string })
      .id;
    const and = (call('sandbox.place', { form: 'cube', rule: 'and', label: 'AND', x: 0, z: 2 }) as { id: string }).id;
    const door = (call('sandbox.place', { form: 'cube', rule: 'relay', label: 'door', x: 0, z: 6 }) as { id: string })
      .id;
    for (const [x, y] of [
      [a, la],
      [b, lb],
      [la, and],
      [lb, and],
      [and, door],
    ] as const) {
      expect(call('sandbox.link', { a: x, b: y }).error).toBeUndefined();
    }

    // Press A at step 0: latch A is on from tick 1, the door is not.
    expect(call('sandbox.press', { id: a })).toEqual({ ok: true });
    call('sandbox.step', { n: 2 });
    expect(findThing(look(), 'latch A')?.on).toBe(true);
    expect(findThing(look(), 'door')?.on).toBe(false);

    // Run to tick 10, press B, then step to the door at 14. At tick 11 LB, AND and door are all
    // on: a link takes no time, so the press settles the whole path in that one step.
    call('sandbox.step', { n: 8 });
    expect(call('sandbox.press', { id: b })).toEqual({ ok: true });
    call('sandbox.step', { n: 1 }); // 11
    expect(findThing(look(), 'latch B')?.on).toBe(true);
    expect(findThing(look(), 'AND')?.on).toBe(true);
    expect(findThing(look(), 'door')?.on).toBe(true);
    call('sandbox.step', { n: 1 }); // 12
    call('sandbox.step', { n: 1 }); // 13
    call('sandbox.step', { n: 1 }); // 14: door on
    const world = look();
    expect(world.tick).toBe(14);
    expect(world.things.find((t) => t.id === door)?.on).toBe(true);
  });

  test('a link that would make a wait-less loop is rejected, unless a wait breaks it', () => {
    const { call, look } = setup();
    const x = (call('sandbox.place', { form: 'orb', rule: 'relay', x: 0, z: 0 }) as { id: string }).id;
    const y = (call('sandbox.place', { form: 'orb', rule: 'relay', x: 4, z: 0 }) as { id: string }).id;
    expect((call('sandbox.link', { a: x, b: y }) as { error?: string }).error).toBeUndefined();

    // y → x would close a wait-less loop: rejected, and no link id is used up.
    const linksBefore = look().links.length;
    const bad = call('sandbox.link', { a: y, b: x }) as { error?: string };
    expect(bad.error).toContain('a loop needs a wait');
    expect(look().links.length).toBe(linksBefore);

    // A wait breaks the loop, so the same link now succeeds.
    expect(call('sandbox.set_rule', { id: y, rule: 'wait' })).toEqual({ ok: true });
    expect((call('sandbox.link', { a: y, b: x }) as { error?: string }).error).toBeUndefined();

    // Removing the wait would make a wait-less loop again: rejected, and y stays a wait.
    const back = call('sandbox.set_rule', { id: y, rule: 'relay' }) as { error?: string };
    expect(back.error).toContain('a loop needs a wait');
    expect(look().things.find((t) => t.id === y)?.rule).toBe('wait');
  });

  test('each preset loads through the tool and runs', () => {
    const { sandbox, call, look } = setup();
    const loaded = call('sandbox.load_preset', { name: 'relay-chain' }) as { ok: boolean; ids: string[] };
    expect(loaded.ok).toBe(true);
    expect(loaded.ids).toHaveLength(5);
    call('sandbox.press', { id: loaded.ids[0] });
    // At tick 2 the button is still on and the whole chain follows in the same tick.
    call('sandbox.step', { n: 2 });
    const on = look()
      .things.filter((t) => t.on)
      .map((t) => t.id);
    expect(on).toEqual(loaded.ids);

    for (const name of ['two-key-door', 'blinker', 'counter'] as const) {
      const r = call('sandbox.load_preset', { name }) as { ok: boolean; ids: string[] };
      expect(r.ok).toBe(true);
      expect(r.ids.length).toBeGreaterThan(0);
    }
    expect((call('sandbox.load_preset', { name: 'nope' }) as { error?: string }).error).toBeDefined();
    expect(sandbox.look().things.length).toBe(3); // the counter preset
  });

  test('resetState turns everything off and keeps the build', () => {
    const { sandbox, call } = setup();
    call('sandbox.load_preset', { name: 'counter' });
    call('sandbox.step', { n: 12 });
    expect(sandbox.look().things.some((t) => t.on)).toBe(true);
    const before = sandbox.look().things.length;
    sandbox.resetState();
    expect(sandbox.tick()).toBe(0);
    expect(sandbox.look().things.every((t) => !t.on && t.mem === 0)).toBe(true);
    expect(sandbox.look().things.length).toBe(before);
  });

  test('press rejects a thing that is not a button', () => {
    const { call } = setup();
    const id = (call('sandbox.place', { form: 'orb', rule: 'relay', x: 0, z: 0 }) as { id: string }).id;
    expect((call('sandbox.press', { id }) as { error?: string }).error).toBeDefined();
  });

  test('press carries a key and look shows the keys a thing is on for', () => {
    const { call, look } = setup();
    const id = (call('sandbox.place', { form: 'orb', rule: 'button', x: 0, z: 0 }) as { id: string }).id;
    expect(call('sandbox.press', { id, key: 'pr@2' })).toEqual({ ok: true });
    call('sandbox.step', { n: 1 });
    const thing = look().things.find((t) => t.id === id);
    expect(thing?.on).toBe(true);
    expect(thing?.keys).toContain('pr@2');
    expect((call('sandbox.press', { id, key: 5 }) as { error?: string }).error).toBeDefined();
  });
});
