// Library state: the claim walk (claimChain, a cascade's leaf roots, whyCard on a claim), the view model's change
// flag, the card's "can never leave" (room now and room ever), incarnation (`spawned again`), Theme glosses and a
// state that starts on (R4b). Then
// the property tests: seeded random wish logs over every preset show that step is deterministic, that a world stored
// as JSON between steps replays the same run, and that the reads never change a world.

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkTheme, claimChain, play, present, type Scenario, type WhyStep, whyCard } from './present';
import { SANDBOX_THEME } from './theme';
import {
  BEHAVIOURS,
  baseline,
  blockers,
  DELAY_MAX,
  eventLine,
  keyOf,
  OWNER,
  parkedOrder,
  parseWorld,
  rose,
  step,
  switchable,
  told,
  type Wish,
  type WorldEvent,
  type WorldShape,
} from './world';
import { CLUSTER, FLEET_LOOP, QUEUE, SERVICES, WORLD_PRESETS } from './worlds';

const dir = join(import.meta.dir, 'scenarios');
const story = (f: string): Scenario => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Scenario;

/** A world from plain JSON, parsed (it must parse). */
function world(w: Partial<WorldShape> & Pick<WorldShape, 'nodes' | 'links'>): WorldShape {
  const r = parseWorld({ v: 5, tick: 0, tickSeconds: 1, items: [], claims: [], fell: [], mem: {}, seq: 0, ...w });
  if ('errors' in r) throw new Error(r.errors.join('; '));
  return r.world;
}
/** Steps `w` with `wishes[t]` at tick t, `ticks` times, keeping the log. */
function run(w: WorldShape, ticks: number, wishes: Record<number, Wish[]> = {}) {
  const log: WorldEvent[] = [];
  for (let t = 0; t < ticks; t++) {
    const r = step(w, wishes[w.tick] ?? []);
    log.push(...r.events);
    w = r.world;
  }
  return { world: w, log };
}
const deepFreeze = <T>(x: T): T => {
  if (typeof x === 'object' && x !== null) {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
};
const node = (id: string, form: string, behaviour?: string, more: object = {}) => ({
  id,
  form,
  ...(behaviour && { behaviour }),
  label: id,
  x: 0,
  z: 0,
  ...more,
});

describe('claimChain: a cascade from the cause links that exist', () => {
  // Two forges feed `harmed` (any): a world-scope cascade, no item.
  const forges = world({
    nodes: [
      node('forge1', 'Thing', 'state'),
      node('forge2', 'Thing', 'state'),
      node('harmed', 'When', 'any'),
    ] as WorldShape['nodes'],
    links: [
      { id: 'forge1~harmed', kind: 'cause', a: 'forge1', b: 'harmed' },
      { id: 'forge2~harmed', kind: 'cause', a: 'forge2', b: 'harmed' },
    ],
  });
  const down: Wish[] = [
    { target: 'forge1', actor: OWNER, set: true },
    { target: 'forge2', actor: OWNER, set: true },
  ];
  /** The roots: the leaf set, steps whose `by` names no told node. */
  const leaves = (w: WorldShape, steps: WhyStep[]): string[] =>
    steps
      .filter((s) => !s.by.some((b) => w.nodes.some((n) => n.id === b.node && told(n))))
      .map((s) => s.node)
      .sort();

  test('two forges down into an `any`: both are roots, never one first root', () => {
    const r = run(forges, 3, { 0: down });
    const steps = claimChain(r.world, r.log, { node: 'harmed' });
    expect(steps.map((s) => s.line)).toEqual([
      'harmed on at 2 by forge1, forge2',
      'forge1 on at 1 by owner',
      'forge2 on at 1 by owner',
    ]);
    expect(leaves(r.world, steps)).toEqual(['forge1', 'forge2']);
  });

  test('a world node read with an item key finds the world claim (the key is dropped)', () => {
    const r = run(forges, 3, { 0: down });
    expect(claimChain(r.world, r.log, { node: 'harmed', key: 'x@1' })).toEqual(
      claimChain(r.world, r.log, { node: 'harmed' }),
    );
  });

  test('why B is NOT harmed: the never-on branch, its inputs off', () => {
    const r = run(forges, 2);
    const steps = claimChain(r.world, r.log, { node: 'harmed' });
    expect(steps.map((s) => s.line)).toEqual([
      'harmed never on: forge1, forge2 off',
      'forge1 never on',
      'forge2 never on',
    ]);
    expect(leaves(r.world, steps)).toEqual(['forge1', 'forge2']);
  });

  test('whyCard takes a claim entry, so a host writes no cascade renderer of its own', () => {
    const r = run(forges, 3, { 0: down });
    expect(whyCard(r.world, r.log, { node: 'harmed' }, { forge1: 'the north forge' })).toEqual({
      lines: [
        'harmed went on at tick 2, because of the north forge and forge2',
        'the north forge went on at tick 1: you switched it',
        'forge2 went on at tick 1: you switched it',
      ],
      links: ['forge1~harmed', 'forge2~harmed'],
    });
    expect(whyCard(r.world, r.log, { node: 'nowhere' })).toEqual({ lines: [], links: [] });
  });
});

describe('the view model change flag (R18)', () => {
  test('true when the step that made the tick changed something; refusals alone and the first world are not', () => {
    const r = play(story('fleet-loop/01-press-101.json'));
    const at = (t: number) => present(r.worlds[t], r.logs.slice(0, t).flat(), { frac: 0 }).change;
    expect([at(0), at(1), at(2), at(3)]).toEqual([false, true, true, false]);
    const refused = step(WORLD_PRESETS['fleet-loop'], [{ target: 'merge', actor: 'you' }]);
    expect(refused.events.map((e) => e.t)).toEqual(['refused']);
    expect(present(refused.world, refused.events, { frac: 0 }).change).toBe(false);
  });
});

describe('the card: can never leave (R17, room now and room ever)', () => {
  const never = (w: WorldShape, log: WorldEvent[], subject: string): boolean =>
    whyCard(w, log, subject).lines[0].endsWith('; it can never leave');

  test('an item behind its own latched `!d` can never leave once its timer ran', () => {
    // you press src; an item goes src -> a (delay 2) -> out when its `!d` is off; `d` is the item's latch, set at a.
    const latch = world({
      nodes: [
        node('you', 'Thing'),
        node('src', 'Thing', 'press'),
        node('a', 'Thing', undefined, { params: { delay: 2 } }),
        node('d', 'Thing', 'state'),
        node('out', 'Thing', undefined, { outcome: 'win' }),
      ] as WorldShape['nodes'],
      links: [
        { id: 'you!src', kind: 'wish', a: 'you', b: 'src' },
        { id: 'src>a', kind: 'flow', a: 'src', b: 'a' },
        { id: 'a~d', kind: 'cause', a: 'a', b: 'd' },
        { id: 'a>out', kind: 'flow', a: 'a', b: 'out', when: ['!d'] },
      ],
    });
    const w = run(latch, 2, { 0: [{ target: 'src', actor: 'you', key: 'x' }] });
    expect(never(w.world, w.log, 'x')).toBe(false); // its timer runs
    const stuck = run(w.world, 3);
    expect(stuck.world.claims).toEqual([{ node: 'd', key: 'x@1', since: 3 }]);
    expect(whyCard(stuck.world, [...w.log, ...stuck.log], 'x').lines[0]).toBe(
      '#x waits at a since tick 2, until d stops; it can never leave',
    );
  });

  /** p fills b (capacity 1); q waits at src for room in b. `drain`: b's out-flow, guarded by `guard`. */
  const full = (drain: boolean, guard: string) => {
    const w = world({
      nodes: [
        node('you', 'Thing'),
        node('src', 'Thing', 'press'),
        node('b', 'Store', 'queue', { params: { capacity: 1 } }),
        node('c', 'Thing', undefined, { outcome: 'win' }),
        node('g', 'Thing', 'state'),
        node('dead', 'When', 'any'),
      ] as WorldShape['nodes'],
      links: [
        { id: 'you!src', kind: 'wish', a: 'you', b: 'src' },
        { id: 'src>b', kind: 'flow', a: 'src', b: 'b' },
        ...(drain ? [{ id: 'b>c', kind: 'flow' as const, a: 'b', b: 'c', when: [guard] }] : []),
      ],
    });
    const press = (key: string): Wish[] => [{ target: 'src', actor: 'you', key }];
    return run(w, 3, { 0: press('p'), 1: press('q') });
  };

  test('room now: q waits for room in b; blockers name it', () => {
    const r = full(true, 'g');
    const q = r.world.items.find((i) => i.subject === 'q');
    expect(q && blockers(r.world, q)).toEqual([{ t: 'room', node: 'b' }]);
  });

  test('room ever: a full place that never drains, or drains only through a guard that can never open', () => {
    expect(never(full(false, '').world, full(false, '').log, 'q')).toBe(true);
    // b drains through `dead` (an any with no input: it can never go on). An out-flow is not a drain on its own.
    const dead = full(true, 'dead');
    expect(never(dead.world, dead.log, 'q')).toBe(true);
    expect(never(dead.world, dead.log, 'p')).toBe(true);
    // b drains through `g`, a world state the owner may switch: it could open, so q and p could leave.
    const open = full(true, 'g');
    expect(never(open.world, open.log, 'q')).toBe(false);
    expect(never(open.world, open.log, 'p')).toBe(false);
  });

  test('the presets: an owner switch or a reachable press can always open a way', () => {
    const svc = play(story('services/01-database-down-alert-waits.json'));
    const w = svc.worlds[14];
    const alert = w.items.find((i) => i.at === 'sent');
    expect(alert && switchable(w, 'pg-up')).toBe(true);
    expect(never(w, svc.logs.slice(0, 14).flat(), alert?.subject as string)).toBe(false);
    const fl = play(story('fleet-loop/01-press-101.json'));
    expect(never(fl.worlds[12], fl.logs.slice(0, 12).flat(), '101')).toBe(false);
  });

  test('reach has a branch for every behaviour a told node can take', () => {
    const src = readFileSync(join(import.meta.dir, 'present.ts'), 'utf8');
    const body = src.slice(src.indexOf('function reach('), src.indexOf('type ReachSets'));
    // A queue is a Store's: a place, never told. Every other behaviour needs its own case.
    for (const b of BEHAVIOURS.filter((b) => b !== 'queue')) expect(body).toContain(`case '${b}':`);
  });
});

describe('what a gate holds up (blocking is a host read, written inline)', () => {
  const holds = (w: WorldShape, id: string): string[] =>
    parkedOrder(w)
      .filter((i) => blockers(w, i).some((b) => (b.t === 'term' || b.t === 'room') && b.node === id))
      .map((i) => i.subject);
  test('a gate and a full place', () => {
    expect(holds(CLUSTER, 'evict-n1')).toEqual(['game', 'grafana', 'prometheus-0']);
    expect(holds(CLUSTER, 'quorum')).toEqual([]);
    const job = (key: string): Wish[] => [{ target: 'src', actor: 'you', key }];
    const q = run(QUEUE, 4, { 0: job('j1'), 1: job('j2'), 2: job('j3') }).world;
    expect(holds(q, 'q')).toEqual(['j3']);
  });
});

describe('incarnation (R10a) and the clock bound', () => {
  test('the two stories where an ended item rises again say `spawned again`; no other story does', () => {
    const again = readdirSync(dir)
      .sort()
      .flatMap((p) => readdirSync(join(dir, p)).map((f) => [`${p}/${f}`, story(`${p}/${f}`)] as const))
      .flatMap(([f, s]) => (s.events ?? []).filter((l) => l.includes(' spawned again ')).map((l) => `${f}: ${l}`));
    expect(again).toEqual([
      'fleet-loop/13-reopen.json: 20 101@2 spawned again at issue by session',
      'services/04-held-rule-spawns-once.json: 27 auth-down@2 spawned again at src-page by ac-rule',
    ]);
  });

  test('a clock period is at most DELAY_MAX', () => {
    const clock = (period: number) => [node('c', 'When', 'clock', { params: { period, phase: 0 } })];
    expect(world({ nodes: clock(DELAY_MAX) as WorldShape['nodes'], links: [] }).nodes).toHaveLength(1);
    expect(parseWorld({ ...CLUSTER, nodes: clock(DELAY_MAX + 1), links: [], items: [], claims: [] })).toEqual({
      ok: false,
      errors: [`node c: a clock needs period 1..${DELAY_MAX} and 0 <= phase < period`],
    });
  });
});

describe('glosses live in the Theme words (R20)', () => {
  // Node ids may hold dots: `x` and `x.gloss` are both nodes, and their glosses never clash with their labels.
  const dotted = world({ nodes: [node('x', 'Thing'), node('x.gloss', 'Thing')] as WorldShape['nodes'], links: [] });
  const words = { x: 'ex', 'x.gloss': 'a node named x.gloss', 'gloss/x': 'plain x', 'gloss/x.gloss': 'plain x.gloss' };

  test('NodeView.gloss is words[`gloss/<id>`]; a label key is never read as a gloss', () => {
    const vm = present(dotted, [], { frac: 0, words });
    expect(vm.nodes.map((n) => [n.id, n.label, n.gloss])).toEqual([
      ['x', 'ex', 'plain x'],
      ['x.gloss', 'a node named x.gloss', 'plain x.gloss'],
    ]);
    expect(present(dotted, [], { frac: 0 }).nodes.map((n) => n.gloss)).toEqual([undefined, undefined]);
  });

  test('checkTheme takes `gloss/<node id>` and refuses one for no node', () => {
    expect(checkTheme({ ...SANDBOX_THEME, words }, dotted)).toEqual([]);
    expect(checkTheme({ ...SANDBOX_THEME, words: { 'gloss/nowhere': 'x', 'gloss/x': 'y' } }, dotted)).toEqual([
      'words.gloss/nowhere: not an id or a name',
    ]);
  });
});

describe('a state may start on (R4b)', () => {
  // `up` is a healthy fact, on from the start. `down` reads it through a NOT, `slow` waits 2 ticks on it, `ups`
  // counts its rises, and its rise feeds the source `src`. `fix` (off at the start) is a set input of `up`.
  const nodes = [
    node('up', 'Thing', 'state', { start: 'on' }),
    node('fix', 'Thing', 'state'),
    node('down', 'When', 'any'),
    node('slow', 'When', 'wait', { params: { delay: 2 } }),
    node('ups', 'When', 'count', { params: { n: 1 } }),
    node('src', 'Thing', 'press', { subject: 'alert' }),
  ] as WorldShape['nodes'];
  const links: WorldShape['links'] = [
    { id: 'fix~up', kind: 'cause', a: 'fix', b: 'up' },
    { id: 'up~down', kind: 'cause', a: 'up', b: 'down', not: true },
    { id: 'up~slow', kind: 'cause', a: 'up', b: 'slow' },
    { id: 'up~ups', kind: 'cause', a: 'up', b: 'ups' },
    { id: 'up~src', kind: 'cause', a: 'up', b: 'src' },
  ];
  const healthy = world({ nodes, links, claims: baseline({ nodes, links }) });
  const lines = (w: WorldShape, ticks: number, wishes: Record<number, Wish[]> = {}) =>
    run(w, ticks, wishes).log.map(eventLine);
  const errors = (w: unknown): string[] => {
    const r = parseWorld(w);
    return 'errors' in r ? r.errors : [];
  };

  test('parseWorld: `start: on`, on a world state Thing only', () => {
    expect(healthy.nodes[0].start).toBe('on');
    expect(parseWorld(JSON.parse(JSON.stringify(healthy)))).toEqual({ ok: true, world: healthy });
    const edit = (id: string, start: unknown) => ({
      ...healthy,
      nodes: healthy.nodes.map((n) => (n.id === id ? { ...n, start } : n)),
    });
    expect(errors(edit('down', 'on'))).toEqual(['node down: start is on, on a state Thing']);
    expect(errors(edit('fix', 'off'))).toEqual(['node fix: start is on, on a state Thing']);
    expect(errors(edit('fix', true))).toEqual(['node fix: start is on, on a state Thing']);
    // An item's state has no claim before its item exists (and Revoke drops an item's claims): it cannot start on.
    const cig = { ...FLEET_LOOP, nodes: FLEET_LOOP.nodes.map((n) => (n.id === 'cig' ? { ...n, start: 'on' } : n)) };
    expect(errors(cig)).toEqual(["node cig: an item's state cannot start on"]);
  });

  test('the baseline: it holds since 0 and what reads it settles; nothing rises at the start', () => {
    // A wait on it holds from the first world; a NOT of it does not; a count has seen no rise.
    expect(healthy.claims).toEqual([
      { node: 'up', key: '', since: 0 },
      { node: 'slow', key: '', since: 0 },
    ]);
    expect(rose(healthy, 'up', '')).toBe(false);
    // No rise at tick 0: the source spawns nothing, the count stays at 0, and nothing else moves.
    expect(lines(healthy, 5)).toEqual([]);
  });

  test('the latch: the owner turns it off, and the owner or a set input turns it on again', () => {
    expect(
      lines(healthy, 10, {
        0: [{ target: 'up', actor: OWNER, set: true }], // already on: a no-op logs nothing
        1: [{ target: 'up', actor: OWNER, set: false }],
        3: [{ target: 'up', actor: OWNER, set: true }],
        5: [{ target: 'fix', actor: OWNER, set: true }],
        7: [{ target: 'up', actor: OWNER, set: false }],
      }),
    ).toEqual([
      '2 up off by owner',
      '3 down on by up',
      '3 slow off by up',
      '4 up on by owner',
      '5 alert@1 spawned at src by up',
      '5 down off by up',
      '5 ups on by up',
      '6 fix on by owner',
      '6 slow on by up@4',
      '8 up off by owner',
      '9 up on by fix',
      '9 down on by up',
      '9 slow off by up',
      '10 alert@2 spawned at src by up',
      '10 down off by up',
      '10 revoked alert@1: no claims',
    ]);
  });

  test('why: a start-on fact is a leaf, on from the start', () => {
    expect(claimChain(healthy, [], { node: 'down' }).map((s) => s.line)).toEqual([
      'down never on: up on',
      'up on at 0',
    ]);
    expect(whyCard(healthy, [], { node: 'down' }).lines).toEqual([
      'down never went on: up is on',
      'up is on from the start',
    ]);
    // The presets: a healthy node's switch, and the database.
    expect(whyCard(CLUSTER, [], { node: 'notready-n1' }).lines).toEqual([
      'node-1 NotReady (50 s) never went on: node-1 online is on',
      'node-1 online is on from the start',
    ]);
    expect(whyCard(SERVICES, [], { node: 'pg-up' }).lines).toEqual(['database up is on from the start']);
    // A wait reads a first-world fact as held for any delay: the walk names only the input that is off.
    const both = [
      node('a', 'Thing', 'state', { start: 'on' }),
      node('b', 'Thing', 'state'),
      node('w', 'When', 'wait', { params: { delay: 5 } }),
    ] as WorldShape['nodes'];
    const ins: WorldShape['links'] = [
      { id: 'a~w', kind: 'cause', a: 'a', b: 'w' },
      { id: 'b~w', kind: 'cause', a: 'b', b: 'w' },
    ];
    const r = run(world({ nodes: both, links: ins, claims: baseline({ nodes: both, links: ins }) }), 2);
    expect(claimChain(r.world, r.log, { node: 'w' }).map((s) => s.line)).toEqual(['w never on: b off', 'b never on']);
  });
});

describe('a NOT input into a wait (R8): held from the tick its node fell', () => {
  // `up` is on from the start; `w` holds once `up` has been off 3 ticks. `never` has never held.
  const nodes = [
    node('up', 'Thing', 'state', { start: 'on' }),
    node('never', 'Thing', 'state'),
    node('w', 'When', 'wait', { params: { delay: 3 } }),
    node('z', 'When', 'wait', { params: { delay: 3 } }),
  ] as WorldShape['nodes'];
  const links: WorldShape['links'] = [
    { id: 'up~w', kind: 'cause', a: 'up', b: 'w', not: true },
    { id: 'never~z', kind: 'cause', a: 'never', b: 'z', not: true },
  ];
  const w0 = world({ nodes, links, claims: baseline({ nodes, links }) });
  const sw = (on: boolean): Wish[] => [{ target: 'up', actor: OWNER, set: on }];

  test('never on counts as off since 0: the wait holds from the first world and nothing moves', () => {
    expect(w0.claims).toEqual([
      { node: 'up', key: '', since: 0 },
      { node: 'z', key: '', since: 0 },
    ]);
    expect(run(w0, 5).log).toEqual([]);
  });

  test('it fires after exactly N ticks off, by the node at the tick it fell; mem keeps that tick', () => {
    const r = run(w0, 6, { 0: sw(false) });
    expect(r.log.map(eventLine)).toEqual(['1 up off by owner', '4 w on by up@1']);
    expect(r.world.mem).toEqual({ 'off/up': 1 });
    // Back on: the wait drops at once, and the fall is forgotten.
    const b = run(r.world, 2, { 6: sw(true) });
    expect(b.log.map(eventLine)).toEqual(['7 up on by owner', '8 w off by up']);
    expect(b.world.mem).toEqual({});
  });

  test('a flap resets it: the count starts again from the last fall', () => {
    const r = run(w0, 8, { 0: sw(false), 1: sw(true), 2: sw(false) });
    expect(r.log.map(eventLine)).toEqual([
      '1 up off by owner',
      '2 up on by owner',
      '3 up off by owner',
      '6 w on by up@3',
    ]);
  });

  test('the why walk reads it the same way: off too briefly, in words, with the count the label shows', () => {
    const r = run(w0, 2, { 0: sw(false) });
    expect(claimChain(r.world, r.log, { node: 'w' }).map((s) => s.line)).toEqual([
      'w never on: not up held 2 of 3',
      'up off at 1 by owner',
    ]);
    expect(whyCard(r.world, r.log, { node: 'w' }).lines[0]).toBe('w never went on: up off only 2 of 3 ticks');
    expect(present(r.world, r.log, { frac: 0 }).nodes.find((n) => n.id === 'w')?.count).toBe('2/3');
    // Once the input switched again, the count is the one the wait read then.
    const back = run(r.world, 1, { 2: sw(true) });
    expect(claimChain(back.world, [...r.log, ...back.log], { node: 'w', tick: 2 })[0].line).toBe(
      'w never on: not up held 1 of 3',
    );
  });

  test("a walk into the past keeps the count of its own time; now, the label's", () => {
    const off = (at: number, target: string) => ({ at, target, actor: OWNER, set: false });
    const r = play({ preset: 'cluster', ticks: 5, presses: [off(0, 'up-n2')] });
    const log = r.logs.flat();
    expect(claimChain(r.worlds[5], log, { node: 'notready-n2', tick: 3 })[0].line).toBe(
      'notready-n2 never on: not up-n2 held 2 of 5',
    );
    expect(claimChain(r.worlds[5], log, { node: 'notready-n2' })[0].line).toBe(
      'notready-n2 never on: not up-n2 held 5 of 5',
    );
    expect(present(r.worlds[5], log, { frac: 0 }).nodes.find((n) => n.id === 'notready-n2')?.count).toBe('5/5');
  });

  test('a wait over several inputs names what blocks it: an input not lit, else the one lit the shortest', () => {
    const off = (at: number, target: string) => ({ at, target, actor: OWNER, set: false });
    // node-3 off, then quorum falls before node-3's count is up: quorum is the blocker, not node-3's short count.
    const q = play({ preset: 'cluster', ticks: 4, presses: [off(0, 'up-n3'), off(1, 'up-n2')] });
    expect(claimChain(q.worlds[4], q.logs.flat(), { node: 'notready-n3' })[0]).toMatchObject({
      line: 'notready-n3 never on: quorum off',
      missing: [{ ref: { node: 'quorum' }, not: false }],
    });
    // Every input lit: the one lit the shortest (quorum holds from the first world, for any delay).
    const s = play({ preset: 'cluster', ticks: 3, presses: [off(0, 'up-n3')] });
    expect(claimChain(s.worlds[3], s.logs.flat(), { node: 'notready-n3' })[0].line).toBe(
      'notready-n3 never on: not up-n3 held 3 of 5',
    );
  });

  test('determinism: any wish order and a JSON round trip between steps give the same run', () => {
    for (const seed of SEEDS) {
      const next = rng(seed);
      let a = w0;
      let b = w0;
      for (let t = 0; t < TICKS; t++) {
        const wishes = next() < 0.3 ? sw(next() < 0.5) : [];
        const r = step(deepFreeze(a), wishes);
        expect(step(a, [...wishes].reverse())).toEqual(r);
        const parsed = parseWorld(JSON.parse(JSON.stringify(b)));
        if ('errors' in parsed) throw new Error(parsed.errors.join('; '));
        const s = step(parsed.world, wishes);
        expect(s.events).toEqual(r.events);
        a = r.world;
        b = s.world;
      }
      expect(JSON.parse(JSON.stringify(b))).toEqual(JSON.parse(JSON.stringify(a)));
    }
  });
});

// Property tests: seeded random wish logs over every preset.

/** mulberry32: a small seeded PRNG, so every run of these tests draws the same logs. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The wishes a tick may make on `w`: every wish link (with and without a key), every owner switch, a bad one. */
function candidates(w: WorldShape): Wish[] {
  const keys = ['1', '2', 'x', ...w.items.map((i) => i.subject), ...w.items.map(keyOf)];
  const out: Wish[] = [{ target: 'nowhere', actor: 'you' }];
  for (const l of w.links.filter((l) => l.kind === 'wish')) {
    out.push({ target: l.b, actor: l.a });
    for (const key of keys) out.push({ target: l.b, actor: l.a, key });
  }
  for (const n of w.nodes)
    if (switchable(w, n.id))
      out.push({ target: n.id, actor: OWNER, set: true }, { target: n.id, actor: OWNER, set: false });
  return out;
}

/** A random run: per tick 0 to 2 wishes drawn from `candidates`. */
function randomLog(preset: string, seed: number, ticks: number): Wish[][] {
  const next = rng(seed);
  let w = WORLD_PRESETS[preset];
  const log: Wish[][] = [];
  for (let t = 0; t < ticks; t++) {
    const c = candidates(w);
    const n = Math.floor(next() * 3);
    const wishes = Array.from({ length: n }, () => c[Math.floor(next() * c.length)]);
    log.push(wishes);
    w = step(w, wishes).world;
  }
  return log;
}

const TICKS = 60;
const SEEDS = [1, 2, 3];

describe('properties: determinism and replay', () => {
  for (const preset of Object.keys(WORLD_PRESETS)) {
    test(`${preset}: the same log gives the same run, whatever the wish order; JSON between steps replays it`, () => {
      for (const seed of SEEDS) {
        const log = randomLog(preset, seed, TICKS);
        let a = WORLD_PRESETS[preset];
        let b = WORLD_PRESETS[preset];
        for (const wishes of log) {
          deepFreeze(a);
          const r = step(a, wishes);
          // Determinism: the same world and wishes, in any order, give equal events and an equal world; step never
          // changes its (deep-frozen) input.
          expect(step(a, [...wishes].reverse())).toEqual(r);
          // Replay: a world stored as JSON and parsed again steps to the same events.
          const parsed = parseWorld(JSON.parse(JSON.stringify(b)));
          expect(parsed.ok).toBe(true);
          if (!parsed.ok) return;
          const s = step(parsed.world, wishes);
          expect(s.events.map(eventLine)).toEqual(r.events.map(eventLine));
          expect(s.events).toEqual(r.events);
          a = r.world;
          b = s.world;
        }
        expect(JSON.parse(JSON.stringify(b))).toEqual(JSON.parse(JSON.stringify(a)));
      }
    });
  }

  test('a start-on fact (R4b) holds from tick 0, goes off only by the owner, and never rises at the start', () => {
    for (const preset of Object.keys(WORLD_PRESETS)) {
      const w0 = WORLD_PRESETS[preset];
      const starts = new Set(w0.nodes.filter((n) => n.start === 'on').map((n) => n.id));
      for (const id of starts) expect(w0.claims).toContainEqual({ node: id, key: '', since: 0 });
      for (const seed of SEEDS) {
        let w = w0;
        for (const wishes of randomLog(preset, seed, TICKS)) {
          const r = step(w, wishes);
          for (const e of r.events)
            if (e.t === 'claim' && starts.has(e.node)) {
              // Off only by the owner; at tick 1 nothing but the owner moves it (no rise from the start).
              if (!e.on || e.tick === 1) expect(e.by).toEqual([{ node: OWNER, key: '', tick: e.tick - 1 }]);
            }
          // With no switch of it in the log, it still holds since 0.
          w = r.world;
          for (const id of starts)
            if (!wishes.some((x) => x.target === id) && w.claims.some((c) => c.node === id && c.since === 0))
              expect(rose(w, id, '')).toBe(false);
        }
      }
    }
  });

  test('the reads never change a deep-frozen world', () => {
    for (const preset of Object.keys(WORLD_PRESETS)) {
      const log = randomLog(preset, 7, 30);
      let w = WORLD_PRESETS[preset];
      const events: WorldEvent[] = [];
      for (const wishes of log) {
        const r = step(w, wishes);
        events.push(...r.events);
        w = deepFreeze(r.world);
        const copy = structuredClone(w);
        for (const i of w.items) whyCard(w, events, i.subject);
        for (const n of w.nodes.filter(told)) claimChain(w, events, { node: n.id });
        present(w, events, { frac: 0.5 });
        expect(w).toEqual(copy);
      }
    }
  });
});
