// The engine: parseWorld (the only door), scope inference, the baseline, the event lines, the presets, the
// step's Ingest and Derive, its sources, Arrive and Route with the read rules, the rise at a cause-fed source,
// the push, `bump` and Revoke, why a parked item stays (blockers, and present.ts whyChain over a world and its
// log), the six toy presets and the exported name sets.

import { describe, expect, test } from 'bun:test';
import { LADDER_PRESETS } from './ladder';
import { whyChain } from './present';
import {
  type Allow,
  baseline,
  blockers,
  EVENT_KINDS,
  type EventKind,
  eventLine,
  heldFor,
  holding,
  type Item,
  lit,
  needOf,
  OWNER,
  occupancy,
  parkedOrder,
  parseWorld,
  ROUTE_RULES,
  ROUTES,
  type RouteOption,
  rose,
  ruleOf,
  scopeOf,
  step,
  switchable,
  type Wish,
  type WorldEvent,
  type WorldShape,
} from './world';
import {
  BLINKER,
  CLUSTER,
  COUNTER,
  DEPLOY,
  FLEET_LOOP,
  ONE_ITEM,
  QUEUE,
  RELAY_CHAIN,
  SERVICES,
  TWO_KEY_DOOR,
  WORLD_PRESETS,
} from './worlds';

/** A world as plain JSON, so a test can break it. */
type Rec = { [k: string]: unknown; params?: Record<string, unknown> };
type Raw = { [k: string]: unknown; nodes: Rec[]; links: Rec[]; items: Rec[]; claims: Rec[]; fell: unknown[] };

/** A copy of `world` changed by `edit`, parsed: its errors ([] when it parses). */
function errorsOf(world: WorldShape, edit: (w: Raw) => void): string[] {
  const w = structuredClone(world) as unknown as Raw;
  edit(w);
  const r = parseWorld(w);
  return 'errors' in r ? r.errors : [];
}
const node = (w: Raw, id: string): Rec => w.nodes.find((n) => n.id === id) as Rec;
const link = (w: Raw, id: string): Rec => w.links.find((l) => l.id === id) as Rec;
const params = (w: Raw, id: string): Record<string, unknown> => node(w, id).params as Record<string, unknown>;

describe('the exported names', () => {
  test('EVENT_KINDS lists every event kind, once', () => {
    // A kind of WorldEvent missing from EVENT_KINDS fails tsc on this line.
    const every: [Exclude<EventKind, (typeof EVENT_KINDS)[number]>] extends [never] ? true : false = true;
    expect(every).toBe(true);
    expect(new Set(EVENT_KINDS).size).toBe(EVENT_KINDS.length);
  });
});

describe('the presets', () => {
  test('every preset parses, and parsing keeps it as it is', () => {
    for (const w of Object.values(WORLD_PRESETS)) {
      const r = parseWorld(w);
      expect(r).toMatchObject({ ok: true });
      if (r.ok) expect(r.world).toEqual(w);
    }
  });
  test('the cluster has 25 marks and 35 links, its hosts named by kind:name id', () => {
    expect(CLUSTER.nodes.length).toBe(25);
    expect(CLUSTER.links.length).toBe(35);
    expect(CLUSTER.nodes.filter((n) => n.id.startsWith('node:')).map((n) => n.id)).toEqual([
      'node:node-1',
      'node:node-2',
      'node:node-3',
      'node:gpu-node',
    ]);
    expect(CLUSTER.links.filter((l) => l.a === 'node:node-1' || l.b === 'node:node-1')).toEqual([
      {
        id: 'pending>node:node-1',
        kind: 'flow',
        a: 'pending',
        b: 'node:node-1',
        when: ['!notready-n1', 'quorum'],
      },
      {
        id: 'node:node-1>pending',
        kind: 'flow',
        a: 'node:node-1',
        b: 'pending',
        when: ['evict-n1', 'quorum'],
        from: 'src-pod',
      },
      {
        id: 'node:node-1>term-n1',
        kind: 'flow',
        a: 'node:node-1',
        b: 'term-n1',
        when: ['evict-n1', 'quorum'],
        from: 'src-pin',
      },
      {
        id: 'term-n1>node:node-1',
        kind: 'flow',
        a: 'term-n1',
        b: 'node:node-1',
        when: ['!notready-n1', 'quorum'],
      },
    ]);
  });
  test('services: Alertmanager notifies at sent, which lights chat', () => {
    expect(SERVICES.links.map((l) => l.id)).toContain('app:alertmanager>sent');
    expect(SERVICES.links.map((l) => l.id)).toContain('sent~chat');
  });
});

describe('scope (R3)', () => {
  test('world facts and gates, item places and what reads them', () => {
    const c = scopeOf(CLUSTER);
    expect([c.quorum, c['up-n1'], c['notready-n1'], c['evict-n1']]).toEqual(['world', 'world', 'world', 'world']);
    expect([c['node:node-1'], c.pending, c['src-pod'], c['term-n1']]).toEqual(['item', 'item', 'item', 'item']);
    const s = scopeOf(SERVICES);
    expect([s['ac-down'], s.llm, s.fleet, s['ac-rule'], s['wd-rule']]).toEqual([
      'world',
      'world',
      'world',
      'world',
      'world',
    ]);
    expect(s.chat).toBe('item');
    const f = scopeOf(FLEET_LOOP);
    expect([f.ci, f.cig, f.merge, f.fix, f.approved, f.canMerge, f.third]).toEqual([
      'item',
      'item',
      'item',
      'item',
      'item',
      'item',
      'item',
    ]);
    expect(scopeOf(DEPLOY).argo).toBe('world');
  });
});

describe('the baseline (R4)', () => {
  test('every state off but those that start on (R4b), no items: the Whens settle', () => {
    const on = (...ids: string[]) => ids.map((node) => ({ node, key: '', since: 0 }));
    // The healthy switches hold; quorum reads them, and each NotReady (a wait over NOT online) does not hold.
    expect(baseline(CLUSTER)).toEqual(on('quorum', 'up-n1', 'up-n2', 'up-n3', 'up-gpu'));
    expect(baseline(SERVICES)).toEqual(on('pg-up', 'ac-up', 'gwa-up', 'gwb-up', 'llm', 'fleet'));
    expect(baseline(FLEET_LOOP)).toEqual([]);
    expect(baseline(DEPLOY)).toEqual([]);
  });
  test('one counting-gate rule: needOf and lit, read by the baseline, derive and the presenter', () => {
    const node = (w: WorldShape, id: string) => w.nodes.find((n) => n.id === id) as WorldShape['nodes'][number];
    expect(needOf(CLUSTER, node(CLUSTER, 'quorum'))).toBe(2);
    expect(needOf(SERVICES, node(SERVICES, 'llm'))).toBe(1);
    expect(needOf(TWO_KEY_DOOR, node(TWO_KEY_DOOR, 'and'))).toBe(2);
    expect(needOf(BLINKER, node(BLINKER, 'r'))).toBe(1);
    expect(needOf(TWO_KEY_DOOR, node(TWO_KEY_DOOR, 'la'))).toBe(0);
    const [r, n] = BLINKER.links; // r~n is a NOT link: it reads true while r does not hold
    expect(lit({ claims: [], items: [] }, n, '')).toBe(true);
    expect(lit({ claims: [{ node: 'r', key: '', since: 0 }], items: [] }, n, '')).toBe(false);
    expect(lit({ claims: [], items: [] }, r, '')).toBe(false);
  });
  test('switchable: a world state Thing only, as the owner switch refuses', () => {
    expect(switchable(CLUSTER, 'up-n1')).toBe(true);
    expect(switchable(CLUSTER, 'notready-n1')).toBe(false);
    expect(switchable(CLUSTER, 'quorum')).toBe(false);
    expect(switchable(FLEET_LOOP, 'cig')).toBe(false);
    expect(switchable(CLUSTER, 'nope')).toBe(false);
  });
  test('the 36 presets (10 worlds, 26 ladder steps) carry their baseline as the first claims', () => {
    const all = Object.values({ ...WORLD_PRESETS, ...LADDER_PRESETS });
    expect(all).toHaveLength(36);
    for (const w of all) expect(w.claims).toEqual(baseline(w));
  });
});

describe('parseWorld refuses', () => {
  const cases: [string, WorldShape, (w: Raw) => void, string][] = [
    ['an old version', CLUSTER, (w) => (w.v = 4), 'v must be 5'],
    ['a tick of 0 seconds', CLUSTER, (w) => (w.tickSeconds = 0), 'tickSeconds must be an integer >= 1'],
    ['fell that is not a list', CLUSTER, (w) => ((w as Rec).fell = {}), 'fell must be an array'],
    ['an @ in an id', CLUSTER, (w) => (node(w, 'pending').id = 'pend@ing'), 'nodes[3]: needs a unique id'],
    ['owner as a state', CLUSTER, (w) => (node(w, 'owner').behaviour = 'state'), 'node owner: owner is a plain Thing'],
    ['the none behaviour', SERVICES, (w) => (node(w, 'llm').behaviour = 'none'), 'node llm: a When cannot be none'],
    [
      'a delay over an hour',
      CLUSTER,
      (w) => (params(w, 'evict-n1').delay = 361),
      'node evict-n1: delay must be 1..360',
    ],
    [
      'an unknown route',
      CLUSTER,
      (w) => (node(w, 'pending').route = 'round-robin'),
      'node pending: route must be first-fit or least-loaded, on a node that holds items',
    ],
    [
      'a route on a When',
      CLUSTER,
      (w) => (node(w, 'quorum').route = 'first-fit'),
      'node quorum: route must be first-fit or least-loaded, on a node that holds items',
    ],
    ['k over the inputs', CLUSTER, (w) => (params(w, 'quorum').k = 4), 'node quorum: k must be 1..3'],
    [
      'a delay on an outcome',
      SERVICES,
      (w) => (node(w, 'resolved').params = { delay: 1 }),
      'node resolved: an outcome Thing takes no capacity or delay',
    ],
    [
      'a delay on a state',
      SERVICES,
      (w) => (node(w, 'pg-up').params = { delay: 1 }),
      'node pg-up: params must be none, as integers',
    ],
    [
      'not into a wait from a place (R8: from a world fact only)',
      FLEET_LOOP,
      (w) => (link(w, 'pr~ci').not = true),
      'link pr~ci: not is true, into an any or all, or into a wait from a world fact',
    ],
    [
      'a guard term on a place',
      CLUSTER,
      (w) => (link(w, 'pending>node:node-1').when = ['!pending']),
      'link pending>node:node-1: when is a list of x or !x, x a When or a state Thing',
    ],
    [
      'from naming a place',
      CLUSTER,
      (w) => (link(w, 'node:node-1>pending').from = 'pending'),
      'link node:node-1>pending: from names a source',
    ],
    [
      'a flow into a source',
      CLUSTER,
      (w) => w.links.push({ id: 'pending>src-pod', kind: 'flow', a: 'pending', b: 'src-pod' }),
      'link pending>src-pod: a flow joins nodes that hold items, and never ends at a source',
    ],
    [
      'a cause out of a pass-through place',
      SERVICES,
      (w) => {
        delete node(w, 'sent').params;
        delete link(w, 'sent>responder').when;
      },
      'link sent~chat: a cause out of sent needs its items to rest there (a delay, or every out-flow guarded)',
    ],
    [
      'a cause into a source from an item node',
      SERVICES,
      (w) => w.links.push({ id: 'sent~src-watchdog', kind: 'cause', a: 'sent', b: 'src-watchdog' }),
      'link sent~src-watchdog: a cause into a source starts at a world node',
    ],
    [
      'a cause-fed source with no subject',
      SERVICES,
      (w) => delete node(w, 'src-page').subject,
      'node src-page: a cause-fed source needs a subject',
    ],
    [
      'a subject on a wish-fed source',
      FLEET_LOOP,
      (w) => (node(w, 'issue').subject = 'x'),
      'node issue: subject is text without @, on a source with cause inputs',
    ],
    [
      'a wish to a cause-fed source',
      SERVICES,
      (w) => {
        w.nodes.push({ id: 'owner', form: 'Thing', label: 'owner', x: 0, z: 0 });
        w.links.push({ id: 'owner!src-page', kind: 'wish', a: 'owner', b: 'src-page' });
      },
      'node src-page: a source is wish-fed or cause-fed, not both',
    ],
    [
      'authority on a source',
      FLEET_LOOP,
      (w) => (link(w, 'session!issue').authority = 'pr'),
      'link session!issue: authority names a node that holds items, on a wish to a button',
    ],
    [
      'a prompt nobody gates on',
      FLEET_LOOP,
      (w) => (node(w, 'core').prompt = 'go'),
      'node core: prompt is text, on a node a wish link names as its authority',
    ],
    [
      'an item without its source',
      CLUSTER,
      (w) => delete w.items[0].from,
      'items[0]: needs a unique subject without @, version >= 1, since 0..tick, from a source and at',
    ],
    [
      'an item in transit with no arrive',
      CLUSTER,
      (w) => (w.items[0].at = 'pending>node:node-1'),
      'items[0]: arrive is since + 1, exactly when at is a flow',
    ],
    [
      'a timer past the delay',
      SERVICES,
      (w) =>
        w.items.push({ subject: 'watchdog', version: 1, at: 'sent', since: 0, from: 'src-watchdog', waitUntil: 2 }),
      'items[0]: waitUntil is at most since + delay, at a Thing with a delay',
    ],
    [
      'a world claim with a key',
      CLUSTER,
      (w) => (w.claims[0].key = 'game@1'),
      "claims[0]: key must be '' for a world node, else a live item's key",
    ],
    [
      'a claim on a place',
      CLUSTER,
      (w) => w.claims.push({ node: 'pending', key: 'game@1', since: 0 }),
      'claims[5]: node must be a When or a state Thing',
    ],
    [
      'fell naming a place',
      CLUSTER,
      (w) => w.fell.push('pending|game@1'),
      'fell[0]: must be node|key of a When or a state Thing',
    ],
    [
      'a zero in mem',
      CLUSTER,
      (w) => ((w.mem as Record<string, number>)['third|101'] = 0),
      'mem.third|101: must be an integer >= 1',
    ],
  ];
  for (const [what, world, edit, error] of cases) {
    test(what, () => {
      const errors = errorsOf(world, edit);
      expect(errors.some((e) => e.startsWith(error))).toBe(true);
    });
  }
  test('a node id may hold : . _ - and nothing the event lines use', () => {
    const rename = (id: string) => (w: Raw) => {
      node(w, 'null').id = id;
      link(w, 'app:alertmanager>null').b = id;
    };
    expect(errorsOf(SERVICES, rename('ext:null_1.a-b'))).toEqual([]);
    for (const bad of ['a b', 'a>b', 'a(b', 'a@b', '-a']) {
      expect(errorsOf(SERVICES, rename(bad))[0]).toStartWith('nodes[12]: needs a unique id');
    }
  });
});

describe('eventLine (the Events table)', () => {
  const lines: [WorldEvent, string][] = [
    [
      {
        t: 'refused',
        tick: 2,
        wish: { target: 'down-n1', actor: 'kwatch', set: true },
        reason: 'frozen',
      },
      '2 refused down-n1: frozen',
    ],
    [
      {
        t: 'refused',
        tick: 14,
        wish: { target: 'merge', actor: 'you', key: '101@1' },
        reason: '#101@1 was replaced by @2',
      },
      '14 refused merge 101@1: #101@1 was replaced by @2',
    ],
    [
      { t: 'spawned', tick: 7, key: 'auth-down@1', at: 'src-page', by: { node: 'ac-rule', key: '', tick: 6 } },
      '7 auth-down@1 spawned at src-page by ac-rule',
    ],
    [
      {
        t: 'spawned',
        tick: 27,
        key: 'auth-down@2',
        at: 'src-page',
        by: { node: 'ac-rule', key: '', tick: 26 },
        again: true,
      },
      '27 auth-down@2 spawned again at src-page by ac-rule',
    ],
    [{ t: 'arrived', tick: 8, key: 'auth-down@1', at: 'app:alertmanager' }, '8 auth-down@1 at app:alertmanager'],
    [{ t: 'ended', tick: 21, key: 'auth-down@1', outcome: 'fail' }, '21 auth-down@1 ended fail'],
    [
      { t: 'claim', tick: 7, node: 'notready-n1', key: '', on: true, by: [{ node: 'down-n1', key: '', tick: 2 }] },
      '7 notready-n1 on by down-n1@2',
    ],
    [
      {
        t: 'claim',
        tick: 3,
        node: 'quorum',
        key: '',
        on: false,
        by: [
          { node: 'down-n1', key: '', tick: 2 },
          { node: 'down-n2', key: '', tick: 2 },
        ],
      },
      '3 quorum off by down-n1, down-n2',
    ],
    [
      {
        t: 'claim',
        tick: 13,
        node: 'chat',
        key: 'auth-down@1',
        on: true,
        by: [{ node: 'sent', key: 'auth-down@1', tick: 12 }],
      },
      '13 chat(auth-down@1) on by sent',
    ],
    [
      {
        t: 'claim',
        tick: 23,
        node: 'chat',
        key: 'auth-down@1',
        on: false,
        by: [{ node: '', key: 'auth-down@1', tick: 23 }],
      },
      '23 chat(auth-down@1) off by ended',
    ],
    [{ t: 'claim', tick: 13, node: 'merge', key: '101@1', on: false, by: [] }, '13 merge(101@1) off'],
    [
      { t: 'claim', tick: 5, node: 'x', key: '101@1', on: true, by: [{ node: 'y', key: '102@1', tick: 4 }] },
      '5 x(101@1) on by y(102@1)',
    ],
    [
      { t: 'departed', tick: 13, key: '101@2', link: 'pr>back', arrive: 14, via: ['fix'], past: ['canMerge'] },
      '13 101@2 departs pr>back',
    ],
    [
      { t: 'revoked', tick: 13, subject: '101', version: 1, claims: ['approved(101@1)'] },
      '13 revoked 101@1: approved(101@1)',
    ],
    [{ t: 'revoked', tick: 27, subject: 'auth-down', version: 1, claims: [] }, '27 revoked auth-down@1: no claims'],
  ];
  for (const [e, line] of lines) test(line, () => expect(eventLine(e)).toBe(line));
});

/** Plays `world` for `ticks` steps; `at` is the tick a wish is made (it is taken in at at + 1). */
function lines(world: WorldShape, ticks: number, wishes: (Wish & { at: number })[] = [], allow?: Allow): string[] {
  const out: string[] = [];
  for (let t = 0; t < ticks; t++) {
    const r = step(
      world,
      wishes.filter((w) => w.at === t).map(({ at, ...w }) => w),
      allow,
    );
    world = r.world;
    out.push(...r.events.map(eventLine));
  }
  return out;
}
/** The fleet loop with 101 parked at `pr` and 102 building at `build` until tick 4. */
const FLEET_AT_PR: WorldShape = {
  ...FLEET_LOOP,
  items: [
    { subject: '101', version: 2, at: 'pr', since: 0, from: 'issue' },
    { subject: '102', version: 1, at: 'build', since: 0, from: 'issue', waitUntil: 4 },
    { subject: '103', version: 1, at: 'merged', since: 0, from: 'issue', ending: 'win' },
  ],
};
/** A toy world: the owner switches x; g = any(x); l, a state set by g; c counts x's rises (n 2). */
const TOY: WorldShape = (() => {
  const r = parseWorld({
    v: 5,
    tick: 0,
    tickSeconds: 10,
    nodes: [
      { id: 'x', form: 'Thing', behaviour: 'state', label: 'x', x: 0, z: 0 },
      { id: 'g', form: 'When', behaviour: 'any', label: 'g', x: 0, z: 0 },
      { id: 'l', form: 'Thing', behaviour: 'state', label: 'l', x: 0, z: 0 },
      { id: 'c', form: 'When', behaviour: 'count', label: 'c', x: 0, z: 0, params: { n: 2 } },
    ],
    links: [
      { id: 'x~g', kind: 'cause', a: 'x', b: 'g' },
      { id: 'g~l', kind: 'cause', a: 'g', b: 'l' },
      { id: 'x~c', kind: 'cause', a: 'x', b: 'c' },
    ],
    items: [],
    claims: [],
    fell: [],
    mem: {},
    seq: 0,
  });
  if ('errors' in r) throw new Error(r.errors.join('; '));
  return r.world;
})();

describe('step: everyone switches, the allow hook', () => {
  const set = (target: string, actor: string, on: boolean) => ({ at: 0, target, actor, set: on });
  test('a non-owner switch takes and is logged by its actor; only switches that change the state count, the last in actor order wins', () => {
    expect(lines(CLUSTER, 1, [set('up-n1', 'a', false), set('up-n1', 'b', true)])).toEqual(['1 up-n1 off by a']);
    expect(lines(CLUSTER, 1, [set('up-n1', 'kwatch', false)])).toEqual(['1 up-n1 off by kwatch']);
    expect(lines(CLUSTER, 1, [set('up-n1', 'b', false), set('up-n1', 'a', true), set('up-n1', 'c', false)])).toEqual([
      '1 up-n1 off by c',
    ]);
  });
  test('allow runs first, before the engine rules', () => {
    const deny: Allow = (w) => (w.actor === OWNER ? '' : `${w.actor} may not`);
    expect(
      lines(
        CLUSTER,
        1,
        [set('notready-n1', 'kwatch', true), set('up-n1', 'kwatch', false), set('up-n1', OWNER, false)],
        deny,
      ),
    ).toEqual(['1 refused notready-n1: kwatch may not', '1 refused up-n1: kwatch may not', '1 up-n1 off by owner']);
  });
});

describe('step: Ingest and Derive (PR 2a)', () => {
  test('the owner switch refusals, in their order, and a switch that changes nothing logs nothing', () => {
    const at = 0;
    expect(
      lines(CLUSTER, 1, [
        { at, target: 'notready-n1', actor: OWNER, set: true },
        { at, target: 'pending', actor: OWNER, set: true },
        { at, target: 'up-n2', actor: OWNER },
        { at, target: 'up-n3', actor: OWNER, set: true },
      ]),
    ).toEqual([
      '1 refused notready-n1: notready-n1 is derived; switch a state',
      '1 refused pending: pending is not a state',
      '1 refused up-n2: up-n2 is a state: say set',
    ]);
    expect(lines(FLEET_AT_PR, 1, [{ at, target: 'approved', actor: OWNER, set: true }])).toEqual([
      "1 refused approved: approved is an item's state",
    ]);
  });

  test('a gated button: the grant holds one tick, by the actor, and the state it sets latches', () => {
    expect(lines(FLEET_AT_PR, 3, [{ at: 0, target: 'merge', actor: 'you' }])).toEqual([
      '1 merge(101@2) on by you',
      '2 merge(101@2) off',
      '2 approved(101@2) on by merge',
    ]);
  });

  test('the button refusals', () => {
    const at = 0;
    const press = (key?: string, actor = 'you'): Wish & { at: number } => ({ at, target: 'merge', actor, key });
    expect(
      lines(FLEET_AT_PR, 1, [
        press('101@1'),
        press('101@3'),
        press('102'),
        press('103'),
        press('9'),
        press('a@b'),
        press(undefined, 'session'),
        { at, target: 'pr', actor: 'you' },
      ]),
    ).toEqual([
      '1 refused merge: session cannot press verdict MERGE',
      '1 refused merge 101@1: #101@1 was replaced by @2',
      '1 refused merge 101@3: no item #101@3',
      '1 refused merge 102: #102 is not at PR open',
      '1 refused merge 103: #103 has ended',
      '1 refused merge 9: no item #9',
      '1 refused merge a@b: a key is a subject, or subject@version',
      '1 refused pr: pr cannot be pressed',
    ]);
    expect(lines(FLEET_LOOP, 1, [{ at: 0, target: 'fix', actor: 'you' }])).toEqual([
      '1 refused fix: nothing is at PR open',
    ]);
  });

  test('a state latches; its owner switches it off; a count holds from the nth rise', () => {
    const set = (at: number, target: string, on: boolean): Wish & { at: number } => ({
      at,
      target,
      actor: OWNER,
      set: on,
    });
    expect(lines(TOY, 10, [set(0, 'x', true), set(3, 'x', false), set(5, 'l', false), set(6, 'x', true)])).toEqual([
      '1 x on by owner',
      '2 g on by x',
      '3 l on by g',
      '4 x off by owner',
      '5 g off by x',
      '6 l off by owner',
      '7 x on by owner',
      '8 g on by x',
      '8 c on by x',
      '9 l on by g',
    ]);
  });

  test('a clock holds at t % period === phase, with no by', () => {
    expect(lines(DEPLOY, 7)).toEqual(['3 argo on', '4 argo off', '6 argo on', '7 argo off']);
  });

  test('rise: a claim that went on in the last step; the first world has none', () => {
    expect(rose(CLUSTER, 'quorum', '')).toBe(false);
    // A start-on claim (R4b) is since 0: it never rises, at tick 0 or at tick 1.
    expect(rose(CLUSTER, 'up-n1', '')).toBe(false);
    expect(rose(step(CLUSTER, []).world, 'up-n1', '')).toBe(false);
    const one = step(CLUSTER, [{ target: 'up-n1', actor: OWNER, set: false }]).world;
    expect(rose(one, 'up-n1', '')).toBe(false);
    const two = step(one, [{ target: 'up-n1', actor: OWNER, set: true }]).world;
    expect(rose(two, 'up-n1', '')).toBe(true);
    expect(rose(step(two, []).world, 'up-n1', '')).toBe(false);
  });

  test('step is pure, and the same wishes on the same world give the same events', () => {
    const copy = structuredClone(SERVICES);
    const wishes: Wish[] = [{ target: 'pg-up', actor: OWNER, set: false }];
    const a = step(SERVICES, wishes);
    expect(SERVICES).toEqual(copy);
    expect(step(SERVICES, wishes)).toEqual(a);
    expect(a.world.seq).toBe(1);
    expect(parseWorld(a.world)).toMatchObject({ ok: true });
  });
});

/** A toy line: a wish-fed source into a Store of 2, then work (room 1, 2 ticks), then done (win). */
const LINE: WorldShape = (() => {
  const r = parseWorld({
    v: 5,
    tick: 0,
    tickSeconds: 10,
    nodes: [
      { id: 'a', form: 'Thing', label: 'a', x: 0, z: 0 },
      { id: 'src', form: 'Thing', behaviour: 'press', label: 'src', x: 0, z: 0 },
      { id: 'q', form: 'Store', behaviour: 'queue', label: 'queue', x: 0, z: 0, params: { capacity: 2 } },
      { id: 'w', form: 'Thing', label: 'work', x: 0, z: 0, params: { capacity: 1, delay: 2 } },
      { id: 'done', form: 'Thing', label: 'done', x: 0, z: 0, outcome: 'win' },
    ],
    links: [
      { id: 'a!src', kind: 'wish', a: 'a', b: 'src' },
      { id: 'src>q', kind: 'flow', a: 'src', b: 'q' },
      { id: 'q>w', kind: 'flow', a: 'q', b: 'w' },
      { id: 'w>done', kind: 'flow', a: 'w', b: 'done' },
    ],
    items: [],
    claims: [],
    fell: [],
    mem: {},
    seq: 0,
  });
  if ('errors' in r) throw new Error(r.errors.join('; '));
  return r.world;
})();
const press = (key?: string): Wish & { at: number } => ({ at: 0, target: 'src', actor: 'a', key });

describe('step: sources, Arrive and Route (PR 2b)', () => {
  test('a press on a source spawns: it names a subject, or takes the next free number', () => {
    expect(lines(LINE, 1, [press('7'), press('x@1'), press(), press('2')])).toEqual([
      '1 1@1 spawned at src by a',
      '1 2@1 spawned at src by a',
      '1 7@1 spawned at src by a',
      '1 refused src x@1: a press on a source names a subject',
      '1 1@1 departs src>q',
      '1 2@1 departs src>q',
    ]);
  });

  test('room counts what is in transit, each departure takes one, a Store lets its head go, a delay holds', () => {
    expect(lines(LINE, 10, [press(), press(), press('7')])).toEqual([
      '1 1@1 spawned at src by a',
      '1 2@1 spawned at src by a',
      '1 7@1 spawned at src by a',
      '1 1@1 departs src>q',
      '1 2@1 departs src>q',
      '2 1@1 at q',
      '2 2@1 at q',
      '2 1@1 departs q>w',
      '3 1@1 at w',
      '3 7@1 departs src>q',
      '4 7@1 at q',
      '5 1@1 departs w>done',
      '6 1@1 at done',
      '6 1@1 ended win',
      '6 2@1 departs q>w',
      '7 2@1 at w',
      '9 2@1 departs w>done',
      '10 2@1 at done',
      '10 2@1 ended win',
      '10 7@1 departs q>w',
    ]);
  });

  test('the read rules: holding, heldFor, occupancy, parkedOrder, ruleOf', () => {
    let w = LINE;
    for (const wishes of [
      [
        { target: 'src', actor: 'a' },
        { target: 'src', actor: 'a', key: '2' },
      ],
      [],
      [],
    ]) {
      w = step(w, wishes).world;
    }
    // Tick 3: 1@1 just reached work, 2@1 waits at the queue since 2; nothing is in transit.
    expect(parkedOrder(w).map((i) => `${i.subject}@${i.at}`)).toEqual(['2@q', '1@w']);
    expect(holding(w, 'q', '2@1')).toEqual({ node: 'q', key: '2@1', since: 2 });
    expect(heldFor(w, 'q', '2@1')).toBe(2);
    expect(holding(w, 'q', '1@1')).toBeUndefined();
    expect(heldFor(w, 'q', '1@1')).toBe(0);
    expect([occupancy(w, 'q'), occupancy(w, 'w')]).toEqual([1, 1]);
    expect(w.items.find((i) => i.subject === '1')?.waitUntil).toBe(5);
    // A world claim serves every key.
    expect(holding(CLUSTER, 'quorum', 'game@1')).toEqual({ node: 'quorum', key: '', since: 0 });
    const pending = CLUSTER.links.find((l) => l.id === 'pending>node:node-1') as Parameters<typeof ruleOf>[0];
    expect(ruleOf(pending)).toEqual([
      { node: 'notready-n1', not: true },
      { node: 'quorum', not: false },
    ]);
  });

  test('an outcome ends the item; its key drops its claims by ended and is derived no more', () => {
    const r = step(
      {
        ...FLEET_LOOP,
        tick: 5,
        items: [{ subject: '101', version: 1, at: 'pr>merged', since: 5, arrive: 6, from: 'issue' }],
        claims: [
          { node: 'cig', key: '101@1', since: 3 },
          { node: 'approved', key: '101@1', since: 2 },
        ],
      },
      [],
    );
    expect(r.events.map(eventLine)).toEqual([
      '6 101@1 at merged',
      '6 101@1 ended win',
      '6 cig(101@1) off by ended',
      '6 approved(101@1) off by ended',
    ]);
    expect(r.world.claims).toEqual([]);
    expect(r.world.items).toEqual([
      { subject: '101', version: 1, at: 'merged', since: 6, from: 'issue', ending: 'win' },
    ]);
    expect(step(r.world, []).events).toEqual([]);
  });

  test('every press gives a refusal or a claim: no key on a world button, an item named on an item button', () => {
    const r = parseWorld({
      v: 5,
      tick: 0,
      tickSeconds: 10,
      nodes: [
        { id: 'a', form: 'Thing', label: 'a', x: 0, z: 0 },
        { id: 'bell', form: 'When', behaviour: 'press', label: 'the bell', x: 0, z: 0 },
      ],
      links: [{ id: 'a!bell', kind: 'wish', a: 'a', b: 'bell' }],
      items: [],
      claims: [],
      fell: [],
      mem: {},
      seq: 0,
    });
    if ('errors' in r) throw new Error(r.errors.join('; '));
    expect(
      lines(r.world, 1, [
        { at: 0, target: 'bell', actor: 'a', key: '1' },
        { at: 0, target: 'bell', actor: 'a' },
      ]),
    ).toEqual(['1 refused bell 1: a press on the bell takes no key', '1 bell on by a']);
    // merge is gated by you's link; session's link has no authority, so its press must name the item.
    const loose: WorldShape = {
      ...FLEET_AT_PR,
      links: [...FLEET_AT_PR.links, { id: 'session!merge', kind: 'wish', a: 'session', b: 'merge' }],
    };
    expect(
      lines(loose, 1, [
        { at: 0, target: 'merge', actor: 'session' },
        { at: 0, target: 'merge', actor: 'session', key: '101' },
      ]),
    ).toEqual(['1 refused merge: a press on verdict MERGE names an item', '1 merge(101@2) on by session']);
  });

  test('step stays pure with items moving', () => {
    const copy = structuredClone(CLUSTER);
    const down = [
      { node: 'notready-n1', key: '', since: 7 },
      { node: 'evict-n1', key: '', since: 37 },
    ];
    // node-1 online is off since 2 (the owner switched it); the other switches still hold from the start.
    const w = {
      ...CLUSTER,
      tick: 37,
      claims: [...CLUSTER.claims.filter((c) => c.node !== 'up-n1'), ...down],
      mem: { 'off/up-n1': 2 },
    };
    const a = step(w, []);
    expect(CLUSTER).toEqual(copy);
    expect(a.events.map(eventLine)).toEqual([
      '38 game@1 departs node:node-1>pending',
      '38 grafana@1 departs node:node-1>pending',
      '38 prometheus-0@1 departs node:node-1>term-n1',
    ]);
    expect(parseWorld(a.world)).toMatchObject({ ok: true });
  });
});

describe('step: sources on a rise, push and revoke (PR 3)', () => {
  test('a press for a subject that has an item pushes it back to the source as its next version', () => {
    // At 3, 1@1 is due at work; the push takes it back to src first, so it never arrives.
    expect(lines(LINE, 4, [press('1'), { ...press('1'), at: 2 }])).toEqual([
      '1 1@1 spawned at src by a',
      '1 1@1 departs src>q',
      '2 1@1 at q',
      '2 1@1 departs q>w',
      '3 1@2 spawned at src by a',
      '3 1@2 departs src>q',
      '3 revoked 1@1: no claims',
      '4 1@2 at q',
      '4 1@2 departs q>w',
    ]);
    // One rise per subject per tick, from any source (as one grant per button and key): later presses are refused.
    const two: WorldShape = {
      ...LINE,
      nodes: [...LINE.nodes, { id: 'src2', form: 'Thing', behaviour: 'press', label: 'src 2', x: 0, z: 0 }],
      links: [
        ...LINE.links,
        { id: 'a!src2', kind: 'wish', a: 'a', b: 'src2' },
        { id: 'src2>q', kind: 'flow', a: 'src2', b: 'q' },
      ],
    };
    expect(parseWorld(two)).toMatchObject({ ok: true });
    expect(lines(two, 1, [press('1'), press('1'), { ...press('1'), target: 'src2' }])).toEqual([
      '1 1@1 spawned at src by a',
      '1 refused src 1: #1 already rose this tick',
      '1 refused src2 1: #1 already rose this tick',
      '1 1@1 departs src>q',
    ]);
    // An ended item is pushed too: its ending is cleared, and `from` never changes.
    const ended = {
      ...LINE,
      tick: 5,
      items: [{ subject: '1', version: 1, at: 'done', since: 4, from: 'src', ending: 'win' as const }],
    };
    const r = step(ended, [{ target: 'src', actor: 'a', key: '1' }]);
    // It is a new incarnation (R10a): its `spawned` says `again`. A push of a live item does not.
    expect(r.events[0]).toMatchObject({ t: 'spawned', key: '1@2', again: true });
    expect(eventLine(r.events[0])).toBe('6 1@2 spawned again at src by a');
    const live = step({ ...ended, items: [{ ...ended.items[0], ending: undefined }] }, [
      { target: 'src', actor: 'a', key: '1' },
    ]);
    expect(live.events[0]).toEqual({
      t: 'spawned',
      tick: 6,
      key: '1@2',
      at: 'src',
      by: { node: 'a', key: '', tick: 5 },
    });
    expect(r.world.items).toEqual([{ subject: '1', version: 2, at: 'src>q', since: 6, from: 'src', arrive: 7 }]);
    expect(parseWorld(r.world)).toMatchObject({ ok: true });
  });

  test('a cause-fed source spawns when its input rises, once while it holds, and pushes when it rises again', () => {
    // database up off since 2 (the others on from the start): auth down since 3, the fleet off, the
    // rule on at 6.
    const down = [
      { node: 'ac-up', key: '', since: 0 },
      { node: 'gwa-up', key: '', since: 0 },
      { node: 'gwb-up', key: '', since: 0 },
      { node: 'ac-down', key: '', since: 3 },
      { node: 'llm', key: '', since: 0 },
      { node: 'ac-rule', key: '', since: 6 },
    ];
    const risen = { ...SERVICES, tick: 6, claims: down };
    const a = step(risen, []);
    expect(a.events.map(eventLine)).toEqual([
      '7 auth-down@1 spawned at src-page by ac-rule',
      '7 auth-down@1 departs src-page>app:alertmanager',
    ]);
    expect(step(a.world, []).events.map(eventLine)).toEqual(['8 auth-down@1 at app:alertmanager']);
    // Risen again while @1 waits at the responder: @2 is pushed, and @1's held claims are revoked and dropped.
    const again = {
      ...risen,
      items: [{ subject: 'auth-down', version: 1, at: 'responder', since: 5, from: 'src-page', waitUntil: 8 }],
      claims: [...risen.claims, { node: 'chat', key: 'auth-down@1', since: 4 }],
    };
    const b = step(again, []);
    expect(b.events.map(eventLine)).toEqual([
      '7 auth-down@2 spawned at src-page by ac-rule',
      '7 auth-down@2 departs src-page>app:alertmanager',
      '7 revoked auth-down@1: chat(auth-down@1)',
    ]);
    expect(b.world.claims.filter((c) => c.key !== '')).toEqual([]);
    expect(b.world.fell).toEqual(['chat|auth-down@1']);
    expect(parseWorld(b.world)).toMatchObject({ ok: true });
  });

  test('a bump flow raises the version as the item departs; its revoke lists no button and drops every claim', () => {
    const w: WorldShape = {
      ...FLEET_LOOP,
      tick: 5,
      items: [{ subject: '101', version: 2, at: 'pr', since: 5, from: 'issue' }],
      claims: [
        { node: 'approved', key: '101@2', since: 3 },
        { node: 'fix', key: '101@2', since: 5 },
      ],
    };
    const r = step(w, [{ target: 'fix', actor: 'you', key: '101' }]);
    expect(r.events.map(eventLine)).toEqual(['6 101@3 departs pr>back', '6 revoked 101@2: approved(101@2)']);
    expect(r.events.at(-1)).toMatchObject({ t: 'revoked', subject: '101', version: 2, claims: ['approved(101@2)'] });
    expect(r.world.items[0]).toMatchObject({ subject: '101', version: 3, at: 'pr>back', since: 6 });
    expect(r.world.claims).toEqual([]);
    expect(w.items[0].version).toBe(2);
  });
});

/** Plays `ticks` steps; returns the last world and the whole log. */
function run(world: WorldShape, ticks: number, wishes: (Wish & { at: number })[] = []) {
  const log: WorldEvent[] = [];
  for (let t = 0; t < ticks; t++) {
    const r = step(
      world,
      wishes.filter((w) => w.at === t).map(({ at, ...w }) => w),
    );
    world = r.world;
    log.push(...r.events);
  }
  return { world, log };
}
const itemOf = (w: WorldShape, subject: string): Item => w.items.find((i) => i.subject === subject) as Item;
const why = (r: { world: WorldShape; log: WorldEvent[] }, subject: string): string[] =>
  whyChain(r.world, r.log, subject).map((s) => s.line);

/** A press source feeding p (a delay 1) then done, guarded by h (all of: not s, p) and not x (any of: not u). */
const GUARD: WorldShape = (() => {
  const r = parseWorld({
    v: 5,
    tick: 0,
    tickSeconds: 10,
    nodes: [
      { id: 'a', form: 'Thing', label: 'a', x: 0, z: 0 },
      { id: 'src', form: 'Thing', behaviour: 'press', label: 'src', x: 0, z: 0 },
      { id: 'p', form: 'Thing', label: 'p', x: 0, z: 0, params: { delay: 1 } },
      { id: 'done', form: 'Thing', label: 'done', x: 0, z: 0, outcome: 'win' },
      { id: 's', form: 'Thing', behaviour: 'state', label: 's', x: 0, z: 0 },
      { id: 'u', form: 'Thing', behaviour: 'state', label: 'u', x: 0, z: 0 },
      { id: 'h', form: 'When', behaviour: 'all', label: 'h', x: 0, z: 0 },
      { id: 'x', form: 'When', behaviour: 'any', label: 'x', x: 0, z: 0 },
    ],
    links: [
      { id: 'a!src', kind: 'wish', a: 'a', b: 'src' },
      { id: 'src>p', kind: 'flow', a: 'src', b: 'p' },
      { id: 'p>done', kind: 'flow', a: 'p', b: 'done', when: ['h', '!x'] },
      { id: 's-h', kind: 'cause', a: 's', b: 'h', not: true },
      { id: 'p-h', kind: 'cause', a: 'p', b: 'h' },
      { id: 'u-x', kind: 'cause', a: 'u', b: 'x', not: true },
    ],
    items: [],
    claims: [{ node: 'x', key: '', since: 0 }],
    fell: [],
    mem: {},
    seq: 0,
  });
  if ('errors' in r) throw new Error(r.errors.join('; '));
  return r.world;
})();

describe('blockers and whyChain (PR 4)', () => {
  test('blockers: room in the target, the timer, the Store head, no way out; empty when not parked', () => {
    const r = run(LINE, 4, [press(), press(), press('7')]);
    // Tick 4: 1@1 at work until 5, 2@1 at the queue's head, 7@1 behind it; work is full.
    expect(blockers(r.world, itemOf(r.world, '1'))).toEqual([{ t: 'until', tick: 5 }]);
    expect(blockers(r.world, itemOf(r.world, '2'))).toEqual([{ t: 'room', node: 'w' }]);
    expect(blockers(r.world, itemOf(r.world, '7'))).toEqual([
      { t: 'room', node: 'w' },
      { t: 'behind', subject: '2' },
    ]);
    const stray = { ...LINE, items: [{ subject: '9', version: 1, at: 'a', since: 0, from: 'src' }] };
    expect(blockers(stray, stray.items[0])).toEqual([{ t: 'none' }]);
    const moving = run(LINE, 1, [press()]).world;
    expect(blockers(moving, moving.items[0])).toEqual([]);
  });

  test('blockers read as the last Route read: a term that went on this tick still blocks', () => {
    // services 01: the fleet is back on at 17; the alert at sent leaves at 18.
    const r = run(SERVICES, 17, [
      { at: 1, target: 'pg-up', actor: OWNER, set: false },
      { at: 14, target: 'pg-up', actor: OWNER, set: true },
    ]);
    expect(blockers(r.world, itemOf(r.world, 'auth-down'))).toEqual([{ t: 'term', node: 'fleet', not: false }]);
    // A flow whose `from` excludes the item is not one of its ways out: the pinned pod's flow is not listed.
    const c = run(CLUSTER, 3, [{ at: 1, target: 'up-n1', actor: OWNER, set: false }]);
    expect(blockers(c.world, itemOf(c.world, 'game'))).toEqual([{ t: 'term', node: 'evict-n1', not: false }]);
  });

  test('whyChain: never on names the inputs read false (a NOT that holds: on), a baseline fact is on at 0', () => {
    const r = run(GUARD, 4, [
      { at: 0, target: 's', actor: OWNER, set: true },
      { at: 0, target: 'src', actor: 'a' },
    ]);
    expect(why(r, '1')).toEqual([
      '#1 waits at p since 2 for h, not x',
      'h(1@1) never on: s on',
      's on at 1 by owner',
      'x on at 0',
    ]);
    const steps = whyChain(r.world, r.log, '1');
    expect(steps[0]).toMatchObject({ node: 'p', key: '1@1', tick: 2 });
    expect(steps[1]).toEqual({
      node: 'h',
      key: '1@1',
      tick: 3,
      by: [{ node: 's', key: '', tick: 2 }],
      line: 'h(1@1) never on: s on',
      missing: [{ ref: { node: 's', key: '', tick: 2 }, not: true }],
    });
    expect(whyChain(r.world, r.log, 'nobody')).toEqual([]);
  });

  test('whyChain: a wait held too briefly, and a departure via its terms read with the key before a bump', () => {
    const c = run(CLUSTER, 10, [{ at: 1, target: 'up-n1', actor: OWNER, set: false }]);
    expect(why(c, 'game')).toEqual([
      '#game waits at node:node-1 since 0 for evict-n1',
      'evict-n1 never on: notready-n1 held 4 of 30',
      'notready-n1 on at 7 by up-n1@2',
      'up-n1 off at 2 by owner',
    ]);
    const f = run(FLEET_LOOP, 13, [
      { at: 0, target: 'issue', actor: 'session', key: '101' },
      { at: 11, target: 'fix', actor: 'you' },
    ]);
    // 101@2 departed at 13 on fix, read for 101@1 at 12; the merge flow before it was closed. Each input of a
    // node that never switched is read the tick before that node's read.
    expect(why(f, '101')).toEqual([
      '#101 at pr>back since 13, from pr at 13 via fix past canMerge',
      'fix(101@1) on at 12 by you',
      'canMerge(101@1) never on: cig, approved off',
      'cig(101@1) never on: ci off',
      'ci(101@1) never on: pr off',
      'approved(101@1) never on: merge off',
      'merge(101@1) never on',
    ]);
  });
});

describe('the toy presets (PR 5a)', () => {
  const you = (at: number, target: string, key?: string): Wish & { at: number } => ({ at, target, actor: 'you', key });

  test('they are the first six presets, each 1 s a tick; only the blinker has a baseline claim', () => {
    expect(Object.keys(WORLD_PRESETS).slice(0, 6)).toEqual([
      'one-item',
      'relay-chain',
      'two-key-door',
      'blinker',
      'counter',
      'queue',
    ]);
    for (const w of [ONE_ITEM, RELAY_CHAIN, TWO_KEY_DOOR, BLINKER, COUNTER, QUEUE]) expect(w.tickSeconds).toBe(1);
    for (const w of [ONE_ITEM, RELAY_CHAIN, TWO_KEY_DOOR, COUNTER, QUEUE]) expect(baseline(w)).toEqual([]);
    // A ring has no fixpoint: the baseline keeps its last pass.
    expect(baseline(BLINKER)).toEqual([{ node: 'r', key: '', since: 0 }]);
  });

  test('one-item: the item crosses one flow a tick and ends at done', () => {
    const r = run(ONE_ITEM, 6, [you(0, 'src')]);
    expect(r.log.map(eventLine)).toEqual([
      '1 1@1 spawned at src by you',
      '1 1@1 departs src>a',
      '2 1@1 at a',
      '2 1@1 departs a>b',
      '3 1@1 at b',
      '3 1@1 departs b>done',
      '4 1@1 at done',
      '4 1@1 ended win',
    ]);
    expect(r.world.items).toEqual([{ subject: '1', version: 1, at: 'done', since: 4, from: 'src', ending: 'win' }]);
  });

  test('relay chain: the pulse runs down the chain, one relay a tick, each on for one tick', () => {
    expect(lines(RELAY_CHAIN, 7, [you(0, 'a')])).toEqual([
      '1 a on by you',
      '2 a off',
      '2 b on by a',
      '3 b off by a',
      '3 c on by b',
      '4 c off by b',
      '4 d on by c',
      '5 d off by c',
      '5 e on by d',
      '6 e off by d',
    ]);
  });

  test('two-key door: a latch holds; the door opens with both keys and stays open; one key never opens it', () => {
    const r = run(TWO_KEY_DOOR, 20, [you(0, 'a'), you(10, 'b')]);
    expect(r.log.map(eventLine)).toEqual([
      '1 a on by you',
      '2 a off',
      '2 la on by a',
      '11 b on by you',
      '12 b off',
      '12 lb on by b',
      '13 and on by lb',
      '14 door on by and',
    ]);
    expect(r.world.claims.map((c) => c.node)).toEqual(['la', 'lb', 'and', 'door']);
    expect(lines(TWO_KEY_DOOR, 40, [you(0, 'a')]).filter((l) => l.includes('door'))).toEqual([]);
  });

  test('blinker: the NOT and the 1-tick wait take turns, 2 ticks on and 2 off', () => {
    expect(lines(BLINKER, 9)).toEqual([
      '1 r off by n',
      '2 n on by r',
      '3 r on by n',
      '4 n off by r',
      '5 r off by n',
      '6 n on by r',
      '7 r on by n',
      '8 n off by r',
      '9 r off by n',
    ]);
  });

  test('counter: the clock every 4 ticks; the count holds from the 3rd rise, the relay a tick later', () => {
    const r = run(COUNTER, 40);
    const on = (id: string): number[] =>
      r.log.filter((e) => e.t === 'claim' && e.node === id && e.on).map((e) => e.tick);
    expect(on('clk')).toEqual([4, 8, 12, 16, 20, 24, 28, 32, 36, 40]);
    expect(r.log.map(eventLine).filter((l) => !l.includes(' clk '))).toEqual(['13 cnt on by clk', '14 out on by cnt']);
    // A count reads a rise a tick later: the pulse of tick 40 is counted at 41.
    expect(r.world.mem).toEqual({ 'cnt|': 9 });
  });

  test('queue: a Store of 1 holds the line at the source; the worker holds each job 3 ticks', () => {
    const jobs = ['j1', 'j2', 'j3'].map((key) => you(0, 'src', key));
    expect(lines(QUEUE, 12, jobs)).toEqual([
      '1 j1@1 spawned at src by you',
      '1 j2@1 spawned at src by you',
      '1 j3@1 spawned at src by you',
      '1 j1@1 departs src>q',
      '2 j1@1 at q',
      '2 j1@1 departs q>work',
      '3 j1@1 at work',
      '3 j2@1 departs src>q',
      '4 j2@1 at q',
      '4 j2@1 departs q>work',
      '5 j2@1 at work',
      '5 j3@1 departs src>q',
      '6 j3@1 at q',
      '6 j1@1 departs work>done',
      '6 j3@1 departs q>work',
      '7 j1@1 at done',
      '7 j1@1 ended win',
      '7 j3@1 at work',
      '8 j2@1 departs work>done',
      '9 j2@1 at done',
      '9 j2@1 ended win',
      '10 j3@1 departs work>done',
      '11 j3@1 at done',
      '11 j3@1 ended win',
    ]);
    const one = run(QUEUE, 1, jobs).world;
    expect(one.items.filter((i) => i.at === 'src').map((i) => blockers(one, i))).toEqual([
      [{ t: 'room', node: 'q' }],
      [{ t: 'room', node: 'q' }],
    ]);
    const three = run(QUEUE, 3, jobs).world;
    expect(blockers(three, three.items.find((i) => i.at === 'work') as Item)).toEqual([{ t: 'until', tick: 6 }]);
  });
});

describe('routing rules (the registry)', () => {
  // A place `p` with three ways out: x (room 1), y (room 3), z (no capacity), plus a closed way c.
  const W: WorldShape = {
    v: 5,
    tick: 0,
    tickSeconds: 1,
    nodes: [
      { id: 'you', form: 'Thing', label: 'you', x: 0, z: 0 },
      { id: 'src', form: 'Thing', behaviour: 'press', label: 'src', x: 0, z: 0 },
      { id: 'shut', form: 'Thing', behaviour: 'state', label: 'shut', x: 0, z: 0 },
      { id: 'p', form: 'Thing', label: 'p', x: 0, z: 0 },
      { id: 'c', form: 'Thing', label: 'c', x: 0, z: 0 },
      { id: 'x', form: 'Thing', label: 'x', x: 0, z: 0, params: { capacity: 1 } },
      { id: 'y', form: 'Thing', label: 'y', x: 0, z: 0, params: { capacity: 3 } },
      { id: 'z', form: 'Thing', label: 'z', x: 0, z: 0 },
    ],
    links: [
      { id: 'you!src', kind: 'wish', a: 'you', b: 'src' },
      { id: 'src>p', kind: 'flow', a: 'src', b: 'p' },
      { id: 'p>c', kind: 'flow', a: 'p', b: 'c', when: ['shut'] },
      { id: 'p>x', kind: 'flow', a: 'p', b: 'x' },
      { id: 'p>y', kind: 'flow', a: 'p', b: 'y' },
      { id: 'p>z', kind: 'flow', a: 'p', b: 'z' },
    ],
    items: [],
    claims: [],
    fell: [],
    mem: {},
    seq: 0,
  };
  const ITEM: Item = { subject: '1', version: 1, at: 'p', since: 0, from: 'src' };
  const opt = (id: string, room: number): RouteOption => ({
    link: W.links.find((l) => l.id === id) as WorldShape['links'][number],
    room,
  });
  /** Option sets a rule must handle: one way, ties, unlimited room, rooms in any order. */
  const SETS: RouteOption[][] = [
    [opt('p>x', 1)],
    [opt('p>x', 1), opt('p>y', 3), opt('p>z', Number.POSITIVE_INFINITY)],
    [opt('p>x', 2), opt('p>y', 2)],
    [opt('p>y', 3), opt('p>x', 1)],
    [opt('p>z', Number.POSITIVE_INFINITY), opt('p>y', Number.POSITIVE_INFINITY)],
  ];

  test('ROUTES names every rule in the registry, once', () => {
    expect([...ROUTES].sort() as string[]).toEqual(Object.keys(ROUTE_RULES).sort());
    expect(new Set(ROUTES).size).toBe(ROUTES.length);
  });

  // Conformance: every rule in the registry, the ones a host adds included.
  for (const name of ROUTES) {
    test(`${name} conforms: picks one of the open ways, changes nothing, the same answer every time`, () => {
      const rule = ROUTE_RULES[name];
      for (const open of SETS) {
        const before = structuredClone({ open, world: W, item: ITEM });
        const frozen = Object.freeze(open.map((o) => Object.freeze({ ...o })));
        const pick = rule(frozen, ITEM, W);
        expect(frozen).toContain(pick);
        expect({ open, world: W, item: ITEM }).toEqual(before);
        // Deterministic: a copy of the same input gives the same way.
        expect(rule(structuredClone(open), structuredClone(ITEM), structuredClone(W)).link.id).toBe(pick.link.id);
      }
    });
  }

  test('first-fit takes the first open way, in link order', () => {
    expect(SETS.map((o) => ROUTE_RULES['first-fit'](o, ITEM, W).link.id)).toEqual(['p>x', 'p>x', 'p>x', 'p>y', 'p>z']);
  });

  test('least-loaded takes the most room left, ties to link order; no capacity is unlimited room', () => {
    expect(SETS.map((o) => ROUTE_RULES['least-loaded'](o, ITEM, W).link.id)).toEqual([
      'p>x',
      'p>z',
      'p>x',
      'p>y',
      'p>z',
    ]);
  });

  test('a place picks its rule by name; none is first-fit; each departure takes its room at once', () => {
    const run = (route?: 'first-fit' | 'least-loaded'): string[] => {
      let w: WorldShape = {
        ...W,
        nodes: W.nodes.map((n) => (n.id === 'p' && route ? { ...n, route } : n)),
        links: W.links.filter((l) => l.id !== 'p>z'),
      };
      expect(parseWorld(w)).toMatchObject({ ok: true });
      const out: string[] = [];
      for (const wishes of [
        [
          { target: 'src', actor: 'you', key: 'a' },
          { target: 'src', actor: 'you', key: 'b' },
        ],
        [],
        [],
      ]) {
        const r = step(w, wishes);
        w = r.world;
        out.push(...r.events.filter((e) => e.t === 'departed' && e.link.startsWith('p>')).map(eventLine));
      }
      return out;
    };
    expect(run()).toEqual(['2 a@1 departs p>x', '2 b@1 departs p>y']);
    expect(run('first-fit')).toEqual(run());
    expect(run('least-loaded')).toEqual(['2 a@1 departs p>y', '2 b@1 departs p>y']);
  });

  test('past names the closed terms of the ways before the one taken, whichever rule took it', () => {
    let w: WorldShape = { ...W, nodes: W.nodes.map((n) => (n.id === 'p' ? { ...n, route: 'least-loaded' } : n)) };
    const departs: WorldEvent[] = [];
    for (const wishes of [[{ target: 'src', actor: 'you' }], []]) {
      const r = step(w, wishes);
      w = r.world;
      departs.push(...r.events.filter((e) => e.t === 'departed' && e.link.startsWith('p>')));
    }
    expect(departs).toMatchObject([{ link: 'p>z', via: [], past: ['shut'] }]);
  });

  test('cluster: Pending spreads evicted pods to the Ready nodes with the most room', () => {
    expect(CLUSTER.nodes.find((n) => n.id === 'pending')?.route).toBe('least-loaded');
  });
});
