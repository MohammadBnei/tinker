// The engine (v5): the world's types, parseWorld (the only door), scope inference, the baseline, `step` (Ingest,
// Arrive, Derive, Route, Revoke), the read rules, `blockers` and the event lines. The preset worlds live in
// worlds.ts. Pure: no three.js and no DOM, so it runs under `bun test`.
//
// The rules, in short. One clock: a step at tick t reads the world at the end of t-1 and writes tick t. A claim
// is world scope (key '', one fact nobody owns) or item scope (one claim per live key), inferred from the cause
// graph. A state Thing is a fact the owner switches; a When is derived from its cause inputs. Items begin at a
// source, move along flows (one tick per flow) and wait at places until a flow's guard terms, the target's room
// and the place's delay let them go. A rise at a source for a subject that has an item pushes it back there as
// its next version; a `bump` flow raises the version as the item departs; either way the old key is revoked.
// The first world's claims are the baseline: every button and clock off, every state off unless it starts on, no
// items, the Whens settled.

// The names this library exports: every closed set is a `const` array plus its union, so a projector maps each name
// to its own look (present.ts `Theme`) and a new name breaks an old theme loudly. No colour lives here.

export type Outcome = 'win' | 'fail';

export const FORMS = ['Thing', 'Store', 'When'] as const;
export type Form = (typeof FORMS)[number];

/**
 * What a node does. Thing: none (a place), press (a source: items begin here), state (a fact that latches).
 * Store: queue (a FIFO place). When: press (a button: a granted press holds for one tick), any, all (k of n),
 * clock, count, wait (its inputs held for N ticks).
 */
export const BEHAVIOURS = ['press', 'state', 'queue', 'any', 'all', 'clock', 'count', 'wait'] as const;
export type Behaviour = (typeof BEHAVIOURS)[number];

export const LINK_KINDS = ['flow', 'cause', 'wish'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/** world: one claim, key ''. item: one claim per live key. */
export type Scope = 'world' | 'item';

/** The numbers a behaviour takes: exactly these, as integers, and only on that behaviour. */
export interface Params {
  /** Plain Thing (optional) and Store (required): how many items it holds, counting those in transit to it. */
  capacity?: number;
  /** Plain Thing: an item that arrives at t may leave from t + delay. wait: every input held for delay ticks. */
  delay?: number;
  /** all: holds when at least k inputs read true at t-1 (no k: every input). */
  k?: number;
  /** clock: holds at t (t >= 1) when t % period === phase. */
  period?: number;
  phase?: number;
  /** count: holds from the nth rise of its inputs, per subject. */
  n?: number;
}

export interface Node {
  id: string;
  form: Form;
  behaviour?: Behaviour;
  label: string;
  x: number;
  z: number;
  params?: Params;
  /** A plain Thing only: an item that arrives here ends with this outcome and never moves again. */
  outcome?: Outcome;
  /** A wish link's authority only: what to do when an item waits here. */
  prompt?: string;
  /** A cause-fed source only: the subject of the item its rise spawns or pushes. */
  subject?: string;
  /** A node that holds items only: the rule that picks among its open out-flows (ROUTE_RULES); none: `first-fit`. */
  route?: Route;
  /**
   * A world state Thing only: it holds from the first world (R4b). A switch is named by its healthy fact
   * (`node-1 online`), on at the start; the owner turning it off is the fault. Then it latches as any state.
   */
  start?: 'on';
}

export interface Link {
  id: string;
  /** flow: moves items, one tick per link. cause: carries a claim, one tick per link. wish: an actor may press. */
  kind: LinkKind;
  a: string;
  b: string;
  /** flow only: terms that must read true at t-1, `x` or `!x` (x a When or a state Thing). */
  when?: string[];
  /** flow only: only items that began at this source take this flow. */
  from?: string;
  /** flow only: the item's version rises by one as it departs, and its old key is revoked. */
  bump?: true;
  /**
   * cause into an any or all, or into a wait from a world fact (R8): the input reads "does not hold at t-1". A
   * wait counts a NOT input from the tick its node fell (`mem['off/<node>']`; never held: since 0).
   */
  not?: true;
  /** wish to a button only: a press is granted only for an item parked here at the end of t-1. */
  authority?: string;
}

export interface Item {
  /** Identity: one item per subject for its whole life. */
  subject: string;
  version: number;
  /** A node id (parked) or a flow link id (in transit). */
  at: string;
  /** The tick it arrived at `at` (parked) or departed along `at` (in transit). */
  since: number;
  /** The source it began at; it never changes. */
  from: string;
  /** In transit only: since + 1. */
  arrive?: number;
  /** Parked at a Thing with a delay only: the tick it may leave. */
  waitUntil?: number;
  ending?: Outcome;
}

/** A claim that holds: told node `node` for key `key` ('' = world scope), on since tick `since`. */
export interface Claim {
  node: string;
  key: string;
  since: number;
}

export interface WorldShape {
  v: 5;
  tick: number;
  /** The real length of a tick, in seconds. */
  tickSeconds: number;
  nodes: Node[];
  links: Link[];
  items: Item[];
  /** Told claims only (every When and every state Thing); place claims are read from the items. */
  claims: Claim[];
  /** The `node|key` claims that went off at the last step. */
  fell: string[];
  /**
   * A count's rises per `node|subject` ('' subject for world scope). `off/<node>`: the tick a world fact that feeds a
   * wait through a NOT fell (R8), kept while it does not hold; none: it has not held since the first world.
   */
  mem: Record<string, number>;
  /** The number of events emitted so far. */
  seq: number;
}

/**
 * A wish made during a tick. On a source `key` names the subject; on a button the item the grant is for
 * (`101` or `101@2`). With `set`, an owner switch of a world state (no wish link needed).
 */
export interface Wish {
  target: string;
  actor: string;
  key?: string;
  set?: boolean;
}

/** What made a switch: a node's claim for a key at a tick, an actor (key ''), or `ended` (node ''). */
export interface Ref {
  node: string;
  key: string;
  tick: number;
}

export type WorldEvent =
  | { t: 'refused'; tick: number; wish: Wish; reason: string }
  /** `again`: the subject's item had ended, so this rise is a new incarnation under the same subject (R10a). */
  | { t: 'spawned'; tick: number; key: string; at: string; by: Ref; again?: true }
  | { t: 'arrived'; tick: number; key: string; at: string }
  | { t: 'ended'; tick: number; key: string; outcome: Outcome }
  | { t: 'claim'; tick: number; node: string; key: string; on: boolean; by: Ref[] }
  | { t: 'departed'; tick: number; key: string; link: string; arrive: number; via: string[]; past: string[] }
  /** `version`: the subject's version at the start of the step. `claims`: what it still held, `node(key)`. */
  | { t: 'revoked'; tick: number; subject: string; version: number; claims: string[] };

/** Every event kind, in the order of WorldEvent (world.test.ts checks the two agree). */
export const EVENT_KINDS = ['refused', 'spawned', 'arrived', 'ended', 'claim', 'departed', 'revoked'] as const;
export type EventKind = WorldEvent['t'];

/** An out-flow a parked item may take now (its terms read true, its target has room), and that room. */
export interface RouteOption {
  link: Link;
  /** The room its target has left in this Route; Infinity when the target has no capacity. */
  room: number;
}

/**
 * A routing rule: which of a parked item's open out-flows it takes. `open` is never empty and is in link order;
 * `world` is the world Route reads (the end of t-1). A rule is pure and deterministic: it reads only its arguments,
 * changes none of them, and returns one of `open`.
 */
export type RouteRule = (open: readonly RouteOption[], item: Item, world: WorldShape) => RouteOption;

/** The routing rules a place may name, by name. */
export const ROUTES = ['first-fit', 'least-loaded'] as const;
export type Route = (typeof ROUTES)[number];

/**
 * The routing registry, the one place a rule is added. `first-fit`: the first open out-flow in link order (the
 * default). `least-loaded`: the open out-flow whose target has the most room left, ties to link order (an
 * uncapped target has unlimited room), as a scheduler spreads pods.
 * To add a rule: add its name to ROUTES and its function here. It must be pure and deterministic as RouteRule
 * says; world.test.ts runs the conformance tests on every entry, and the rule gets its own test of what it picks.
 * parseWorld refuses a route that is not a name here.
 */
export const ROUTE_RULES: Readonly<Record<Route, RouteRule>> = {
  'first-fit': (open) => open[0],
  'least-loaded': (open) => open.reduce((best, o) => (o.room > best.room ? o : best)),
};

/** The reserved actor that switches states; a node may take this id only as a plain Thing (the owner's mark). */
export const OWNER = 'owner';
/** The longest delay and the longest clock period: one hour at 10 s a tick. */
export const DELAY_MAX = 360;

export const keyOf = (i: Item): string => `${i.subject}@${i.version}`;

/** A told node keeps its claims in `world.claims`: every When and every state Thing. */
export const told = (n: Node): boolean => n.form === 'When' || (n.form === 'Thing' && n.behaviour === 'state');

/** A node that items can be at: a plain Thing, a source or a Store. */
const holdsItems = (n: Node): boolean => n.form === 'Store' || (n.form === 'Thing' && n.behaviour !== 'state');
const isSource = (n: Node): boolean => n.form === 'Thing' && n.behaviour === 'press';

/**
 * Scope is inferred (R3): places, sources, Stores and gated buttons are item; a clock, an ungated button and a
 * state with no inputs are world; any other node is item when one of its cause inputs is item.
 */
export function scopeOf(world: Pick<WorldShape, 'nodes' | 'links'>): Record<string, Scope> {
  const scope: Record<string, Scope> = {};
  const gated = new Set(world.links.filter((l) => l.kind === 'wish' && l.authority !== undefined).map((l) => l.b));
  const fixed = (n: Node): boolean => holdsItems(n) || n.behaviour === 'press' || n.behaviour === 'clock';
  for (const n of world.nodes) {
    scope[n.id] = holdsItems(n) || (n.form === 'When' && n.behaviour === 'press' && gated.has(n.id)) ? 'item' : 'world';
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (const n of world.nodes) {
      if (fixed(n) || scope[n.id] === 'item') continue;
      if (world.links.some((l) => l.kind === 'cause' && l.b === n.id && scope[l.a] === 'item')) {
        scope[n.id] = 'item';
        changed = true;
      }
    }
  }
  return scope;
}

/**
 * The first world's claims (R4): the fixpoint of the cause graph with every button and clock off, every state off
 * but those that start on (R4b), and no items. Only world Whens and start-on states can hold; a wait holds when
 * all its inputs hold (they have held since tick 0). A start-on claim is since 0, so it never rises (`rose`).
 * ponytail: a ring that never settles keeps its last pass (the blinker starts with its wait on). The pass count is
 * nodes + 1, so the start is fixed but one more node flips its phase; any start is a blink. Upgrade path: a rule
 * that picks the phase, if a preset ever needs one.
 */
export function baseline(world: Pick<WorldShape, 'nodes' | 'links'>): Claim[] {
  const scope = scopeOf(world);
  const starts = world.nodes.filter((n) => n.start === 'on').map((n) => n.id);
  let on = new Set<string>(starts);
  for (let pass = 0; pass <= world.nodes.length; pass++) {
    const next = new Set<string>(starts);
    const was = { claims: [...on].map((node) => ({ node, key: '', since: 0 })), items: [] };
    for (const n of world.nodes) {
      if (scope[n.id] !== 'world' || n.form !== 'When') continue;
      const ins = world.links.filter((l) => l.kind === 'cause' && l.b === n.id);
      const need = needOf(world, n);
      if (ins.length > 0 && need > 0 && ins.filter((l) => lit(was, l, '')).length >= need) next.add(n.id);
    }
    const settled = next.size === on.size && [...next].every((id) => on.has(id));
    on = next;
    if (settled) break;
  }
  return world.nodes.filter((n) => on.has(n.id)).map((n) => ({ node: n.id, key: '', since: 0 }));
}

/** Strings compare by code unit, never by locale (`101@10` < `101@2`). */
const cmp = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
const byWish = (x: Wish, y: Wish): number =>
  cmp(x.target, y.target) || cmp(x.key ?? '', y.key ?? '') || cmp(x.actor, y.actor);
const KEY = /^([^@\s]+)(?:@([1-9]\d*))?$/;
const SUBJECT = /^[^@\s]+$/;

/** The items parked at a node at the end of the world's tick, not ended, in Route's try order: since, then key. */
export function parkedOrder(world: WorldShape): Item[] {
  const nodes = new Set(world.nodes.map((n) => n.id));
  return world.items
    .filter((i) => nodes.has(i.at) && i.arrive === undefined && i.ending === undefined)
    .sort((x, y) => x.since - y.since || cmp(keyOf(x), keyOf(y)));
}
const parkedAt = (world: WorldShape, at: string): Item[] => parkedOrder(world).filter((i) => i.at === at);

/**
 * What `node` holds for `key` at the end of the world's tick: its told claim (a world node's '' claim serves
 * every key), or, for a place, the item of that key parked there since it arrived (R4: place claims are read
 * from the items, never stored).
 */
export function holding(world: Pick<WorldShape, 'claims' | 'items'>, node: string, key: string): Claim | undefined {
  const c = world.claims.find((c) => c.node === node && (c.key === key || c.key === ''));
  if (c) return c;
  const i = world.items.find(
    (i) => i.at === node && keyOf(i) === key && i.arrive === undefined && i.ending === undefined,
  );
  return i && { node, key, since: i.since };
}

/** A cause link reads true for `key`: its input holds (a NOT link: its input does not hold). */
export const lit = (world: Pick<WorldShape, 'claims' | 'items'>, l: Link, key: string): boolean =>
  (holding(world, l.a, key) !== undefined) !== (l.not === true);

/** How many of its cause inputs a When needs lit: any 1, all its k (else every input), a wait every one; else 0. */
export function needOf(world: Pick<WorldShape, 'links'>, n: Node): number {
  const ins = world.links.filter((l) => l.kind === 'cause' && l.b === n.id).length;
  return n.behaviour === 'any' ? 1 : n.behaviour === 'all' ? (n.params?.k ?? ins) : n.behaviour === 'wait' ? ins : 0;
}

/** The owner may switch `id` (R6): a state Thing that is the world's, not an item's. */
export function switchable(
  world: Pick<WorldShape, 'nodes' | 'links'>,
  id: string,
  scope: Record<string, Scope> = scopeOf(world),
): boolean {
  const n = world.nodes.find((x) => x.id === id);
  return n?.form === 'Thing' && n.behaviour === 'state' && scope[id] === 'world';
}

/** How many ticks `node(key)` has held, the world's tick included; 0 when it does not hold. */
export function heldFor(world: WorldShape, node: string, key: string): number {
  const c = holding(world, node, key);
  return c ? world.tick - c.since + 1 : 0;
}

/**
 * How many ticks the cause link `l` into a wait has read lit for `key`, the world's tick included; 0 when it does
 * not read lit (R8). A plain input counts from its claim's since; a NOT input from the tick its node fell
 * (`mem['off/<node>']`), since 0 when it has not held since the first world. A told fact of the first world (since
 * 0, on or off) has held for any delay (Infinity), as the baseline reads it; a place counts its item's ticks.
 * The one owner of this rule: step (the wait), present.ts countsOf (its `k of d`) and claimChain (a wait input held
 * too briefly, over the input as the log has it at a tick) all call it.
 */
export function litFor(
  world: Pick<WorldShape, 'nodes' | 'claims' | 'items' | 'mem' | 'tick'>,
  l: Link,
  key: string,
): number {
  if (!lit(world, l, key)) return 0;
  const since = l.not ? (world.mem[`off/${l.a}`] ?? 0) : (holding(world, l.a, key) as Claim).since;
  const a = world.nodes.find((n) => n.id === l.a);
  return since === 0 && a !== undefined && told(a) ? Number.POSITIVE_INFINITY : world.tick - since + 1;
}

/**
 * `node(key)` went on in the step that made `world`: it holds with since === world.tick. The first world (tick
 * 0) has no rise. One helper for every "rose at t-1" read: a gate's changed input, a count's rise and a
 * cause-fed source's rise.
 */
export function rose(world: WorldShape, node: string, key: string): boolean {
  return world.tick > 0 && holding(world, node, key)?.since === world.tick;
}

/** The room a capacity counts (R9): the items parked at `node` and those in transit to it. */
export function occupancy(world: WorldShape, node: string): number {
  const into = new Set(world.links.filter((l) => l.kind === 'flow' && l.b === node).map((l) => l.id));
  return world.items.filter((i) => i.ending === undefined && (i.at === node || into.has(i.at))).length;
}

/** A flow's guard terms as Route reads them: `x` holds, or `!x` does not, at t-1 for the item's key. */
export function ruleOf(link: Link): { node: string; not: boolean }[] {
  return (link.when ?? []).map((x) => (x.startsWith('!') ? { node: x.slice(1), not: true } : { node: x, not: false }));
}

/** The out-flows that are a way out for `item` from where it is: a `from` that excludes it is not (R11). */
export const waysOut = (world: Pick<WorldShape, 'links'>, item: Item): Link[] =>
  world.links.filter((l) => l.kind === 'flow' && l.a === item.at && (l.from === undefined || l.from === item.from));

/** The item a Store releases next (FIFO): the first in try order parked at `at`. */
export const headOf = (world: WorldShape, at: string): Item | undefined => parkedOrder(world).find((i) => i.at === at);

/** One reason a parked item stays (R14): a closed guard term, no room, its timer, a Store head, no way out. */
export type Blocker =
  | { t: 'term'; node: string; not: boolean }
  | { t: 'room'; node: string }
  | { t: 'until'; tick: number }
  | { t: 'behind'; subject: string }
  | { t: 'none' };

/**
 * Why a parked item did not leave in the last Route (R14), read as that Route read it: the claims at the end of
 * t-1, and the room left once it had run. For each out-flow that is a way out for the item (a `from` that
 * excludes it is not), its closed terms in link order, then `room` when the target is full; each one once. Then
 * its timer, the Store head it waits behind, or `none` when it has no way out. Empty for an item that is not
 * parked (in transit or ended).
 * ponytail: room is the room left after the whole Route, so it also shows on a flow whose terms were closed
 * when the item was tried and a later departure took the last room; the exact count needs Route's try log.
 */
export function blockers(world: WorldShape, item: Item): Blocker[] {
  if (!parkedOrder(world).includes(item)) return [];
  const scope = scopeOf(world);
  const key = keyOf(item);
  /** Held at the end of t-1: on before this tick, or went off in it. The first world is read as it is. */
  const held = (node: string): boolean => {
    const k = scope[node] === 'world' ? '' : key;
    const was = world.claims.some((c) => c.node === node && c.key === k && (c.since < world.tick || world.tick === 0));
    return was || world.fell.includes(`${node}|${k}`);
  };
  /** The items in transit are the ones that departed in the last Route: add back those that left `node`. */
  const left = (node: string): number =>
    world.items.filter((i) => i.arrive !== undefined && world.links.find((l) => l.id === i.at)?.a === node).length;
  const out: Blocker[] = [];
  const seen = new Set<string>();
  const add = (b: Blocker, id: string): void => {
    if (!seen.has(id)) out.push(b);
    seen.add(id);
  };
  /** Room now: the target is full as the last Route left it (the room a later tick may have is present.ts's). */
  const roomNow = (id: string, cap: number): boolean => cap - occupancy(world, id) - left(id) > 0;
  const ways = waysOut(world, item);
  for (const l of ways) {
    for (const r of ruleOf(l)) {
      if (held(r.node) === r.not) add({ t: 'term', node: r.node, not: r.not }, `${r.not ? '!' : ''}${r.node}`);
    }
    const cap = world.nodes.find((n) => n.id === l.b)?.params?.capacity;
    if (cap !== undefined && !roomNow(l.b, cap)) add({ t: 'room', node: l.b }, `room ${l.b}`);
  }
  if (item.waitUntil !== undefined && item.waitUntil > world.tick) out.push({ t: 'until', tick: item.waitUntil });
  if (world.nodes.find((n) => n.id === item.at)?.form === 'Store') {
    const head = headOf(world, item.at) as Item;
    if (head !== item) out.push({ t: 'behind', subject: head.subject });
  }
  if (ways.length === 0) out.push({ t: 'none' });
  return out;
}

/**
 * One tick: Ingest, Arrive, Derive, Route, Revoke (R2). Pure: the input is never changed. Every read sees
 * `world` (the end of t-1); everything written is of tick t = world.tick + 1.
 * Sources spawn or push on a rise (a press, or a cause input that rose at t-1), items arrive (an outcome ends
 * them and drops their key's claims `by ended`), place claims feed causes, Route moves parked items (a `bump`
 * flow raises the version) and Revoke drops the claims of every key a push or a bump replaced.
 */
/**
 * A host's check of one wish, run first, before any engine rule. '' allows it; any other text refuses it and step logs
 * {refused, reason} like an engine refusal. Pure. Edits get no hook (the host checks before it calls); a freeze is the
 * host's rule too. Within one tick only a switch that differs from the state at t-1 counts, and of those the last in actor order wins;
 * a switch back to the old value does nothing. The hook must not change the wish (step hands it a copy).
 */
export type Allow = (wish: Wish) => string;

export function step(
  world: WorldShape,
  wishes: readonly Wish[],
  allow?: Allow,
): { world: WorldShape; events: WorldEvent[] } {
  const t = world.tick + 1;
  const events: WorldEvent[] = [];
  const byId = new Map(world.nodes.map((n) => [n.id, n]));
  const scope = scopeOf(world);
  const label = (id: string): string => byId.get(id)?.label ?? id;
  const actor = (id: string): Ref => ({ node: id, key: '', tick: t - 1 });
  const items = world.items.map((i) => ({ ...i }));
  const raised = new Map<string, number>(); // subject -> its version at the start of the step, once it rose
  const risen = new Set<string>(); // the subjects that rose this tick: one rise per subject, from any source
  /** Raise a subject's version by one; Revoke drops the claims of its version at the start of the step. */
  const raise = (item: Item): void => {
    if (!raised.has(item.subject)) raised.set(item.subject, item.version);
    item.version++;
  };
  /**
   * A rise at a source (R10): a subject with no item spawns at version 1 with `from` = the source; one with an
   * item is pushed: its next version comes back to the source and its ending is cleared (`from` never changes).
   * A subject rises once in a tick, from any source: the first rise in Ingest order wins.
   */
  const rise = (source: string, subject: string, by: Ref): void => {
    risen.add(subject);
    let item = items.find((i) => i.subject === subject);
    const again = item?.ending !== undefined;
    if (item === undefined) {
      item = { subject, version: 1, at: source, since: t, from: source };
      items.push(item);
    } else {
      raise(item);
      item.at = source;
      item.since = t;
      delete item.arrive;
      delete item.waitUntil;
      delete item.ending;
    }
    events.push({ t: 'spawned', tick: t, key: keyOf(item), at: source, by, ...(again && { again: true as const }) });
  };

  // 1. Ingest: wishes in (target, key, actor) order, each checked against the world at the end of t-1.
  const switches = new Map<string, boolean>(); // world state -> on, this tick
  const switchers = new Map<string, string>(); // world state -> the actor who switched it
  const grants = new Map<string, string>(); // `${button}|${key}` -> the actor whose press was granted
  for (const wish of [...wishes].sort(byWish)) {
    const refuse = (reason: string): void => {
      events.push({ t: 'refused', tick: t, wish, reason });
    };
    const host = allow?.({ ...wish });
    if (host) {
      refuse(host);
      continue;
    }
    const target = byId.get(wish.target);
    if (wish.set !== undefined) {
      // A switch (R6): no wish link, no authority, no key.
      if (!target || !switchable(world, target.id, scope))
        refuse(
          target?.form === 'When'
            ? `${wish.target} is derived; switch a state`
            : target?.behaviour !== 'state'
              ? `${wish.target} is not a state`
              : `${wish.target} is an item's state`,
        );
      else if (world.claims.some((c) => c.node === target.id && c.key === '') !== wish.set) {
        switches.set(target.id, wish.set);
        switchers.set(target.id, wish.actor);
      }
      continue;
    }
    if (target?.behaviour === 'state') {
      refuse(`${wish.target} is a state: say set`);
      continue;
    }
    if (target?.behaviour !== 'press') {
      refuse(`${wish.target} cannot be pressed`);
      continue;
    }
    const link = world.links.find((l) => l.kind === 'wish' && l.a === wish.actor && l.b === wish.target);
    if (!link) {
      refuse(`${wish.actor} cannot press ${target.label}`);
      continue;
    }
    if (target.form === 'Thing') {
      // A wish-fed source (R10): the press names a subject, or takes the next free number.
      if (wish.key !== undefined && !SUBJECT.test(wish.key)) {
        refuse('a press on a source names a subject');
        continue;
      }
      let subject = wish.key;
      for (let n = 1; subject === undefined; n++) if (!items.some((i) => i.subject === String(n))) subject = String(n);
      if (risen.has(subject)) refuse(`#${subject} already rose this tick`);
      else rise(target.id, subject, actor(wish.actor));
      continue;
    }
    // Every press gives a refusal or a claim: a world button has one claim (no key), an item button one per key.
    if (scope[target.id] === 'world' && wish.key !== undefined) {
      refuse(`a press on ${target.label} takes no key`);
      continue;
    }
    if (scope[target.id] === 'item' && wish.key === undefined && link.authority === undefined) {
      refuse(`a press on ${target.label} names an item`);
      continue;
    }
    const m = wish.key === undefined ? null : KEY.exec(wish.key);
    if (wish.key !== undefined && !m) {
      refuse('a key is a subject, or subject@version');
      continue;
    }
    let key = '';
    if (!m) {
      if (link.authority !== undefined) {
        const here = parkedAt(world, link.authority);
        if (here.length !== 1) {
          const names = here.map((i) => `#${i.subject}`).sort(cmp);
          refuse(names.length ? `which one: ${names.join(' or ')}?` : `nothing is at ${label(link.authority)}`);
          continue;
        }
        key = keyOf(here[0]);
      }
    } else {
      // The subject's latest version is its item's version: items are never deleted.
      const subject = m[1];
      const item = world.items.find((i) => i.subject === subject);
      const v = m[2] === undefined ? item?.version : Number(m[2]);
      if (item === undefined || v === undefined || v > item.version) {
        refuse(`no item #${wish.key}`);
        continue;
      }
      if (v < item.version) {
        refuse(`#${subject}@${v} was replaced by @${item.version}`);
        continue;
      }
      key = keyOf(item);
      if (item.ending !== undefined) {
        refuse(`#${subject} has ended`);
        continue;
      }
      if (link.authority !== undefined && !parkedAt(world, link.authority).includes(item)) {
        refuse(`#${subject} is not at ${label(link.authority)}`);
        continue;
      }
    }
    if (!grants.has(`${target.id}|${key}`)) grants.set(`${target.id}|${key}`, wish.actor);
  }
  // Cause-fed sources whose input rose at t-1 spawn or push, in node order; the cause is the first input in
  // cause-link order that rose. A rule that keeps holding never rises again, so it spawns once.
  for (const n of world.nodes) {
    if (n.subject === undefined) continue;
    const up = world.links.find((l) => l.kind === 'cause' && l.b === n.id && rose(world, l.a, ''));
    // ponytail: a cause-fed rise has no wish to refuse; a subject that already rose this tick skips it silently.
    if (up && !risen.has(n.subject)) rise(n.id, n.subject, { node: up.a, key: '', tick: t - 1 });
  }

  // 2. Arrive: items due at t land, in key order; a delay Thing sets their timer, an outcome ends them.
  const ended = new Set<string>();
  for (const i of [...items].sort((x, y) => cmp(keyOf(x), keyOf(y)))) {
    if (i.arrive !== t) continue;
    const to = byId.get((world.links.find((l) => l.id === i.at) as Link).b) as Node;
    i.at = to.id;
    i.since = t;
    delete i.arrive;
    if (to.params?.delay !== undefined) i.waitUntil = t + to.params.delay;
    events.push({ t: 'arrived', tick: t, key: keyOf(i), at: to.id });
    if (to.outcome !== undefined) {
      i.ending = to.outcome;
      ended.add(keyOf(i));
      events.push({ t: 'ended', tick: t, key: keyOf(i), outcome: to.outcome });
    }
  }

  // 3. Derive: the claims of t for '' and every key live at the start of the step, from the claims of t-1.
  // A key that ended in Arrive drops its claims `by ended` and is derived no more.
  const keys = world.items
    .filter((i) => i.ending === undefined)
    .map(keyOf)
    .sort(cmp);
  const before = new Map(world.claims.map((c) => [`${c.node}|${c.key}`, c]));
  const fell = new Set(world.fell);
  const mem = { ...world.mem };
  /** The key `node`'s claim has: '' for a world node, else the item's. */
  const claimKey = (node: string, key: string): string => (scope[node] === 'world' ? '' : key);
  /** What `node` holds at t-1 for `key`: a told claim or a place claim (an item parked there). */
  const read = (node: string, key: string): Claim | undefined => holding(world, node, key);
  const ref = (node: string, key: string, tick = t - 1): Ref => ({ node, key: claimKey(node, key), tick });
  /** The input's claim switched at t-1: on (it rose) or off (it fell). */
  // ponytail: a place input that emptied is not in `fell` (told claims only); no preset feeds a place into a gate.
  const changed = (node: string, key: string): boolean =>
    rose(world, node, claimKey(node, key)) || fell.has(`${node}|${claimKey(node, key)}`);

  const claims: Claim[] = [];
  const changes: WorldEvent[] = [];
  for (const n of world.nodes) {
    if (!told(n)) continue;
    const ins = world.links.filter((l) => l.kind === 'cause' && l.b === n.id);
    const p = n.params ?? {};
    for (const key of scope[n.id] === 'world' ? [''] : keys) {
      const was = before.get(`${n.id}|${key}`);
      if (ended.has(key)) {
        if (was) changes.push({ t: 'claim', tick: t, node: n.id, key, on: false, by: [{ node: '', key, tick: t }] });
        continue;
      }
      let on = false;
      let by: Ref[] = [];
      if (n.behaviour === 'press') {
        const who = grants.get(`${n.id}|${key}`);
        on = who !== undefined;
        if (who !== undefined) by = [actor(who)];
      } else if (n.behaviour === 'clock') {
        on = t % (p.period as number) === p.phase;
      } else if (n.behaviour === 'state') {
        // R4a: set by the owner's switch, or by a set input held at t-1; then it latches.
        const sw = switches.get(n.id);
        if (sw !== undefined) {
          on = sw;
          by = [actor(switchers.get(n.id) as string)];
        } else if (was) on = true;
        else {
          const set = ins.filter((l) => read(l.a, key) !== undefined);
          on = set.length > 0;
          by = set.map((l) => ref(l.a, key));
        }
      } else if (n.behaviour === 'any' || n.behaviour === 'all') {
        on = ins.length > 0 && ins.filter((l) => lit(world, l, key)).length >= needOf(world, n);
        const moved = ins.filter((l) => changed(l.a, key));
        by = (moved.length ? moved : ins.filter((l) => lit(world, l, key) === on)).map((l) => ref(l.a, key));
      } else if (n.behaviour === 'wait') {
        // R8: every input read lit at t-1 for delay ticks (litFor: a NOT input from the tick its node fell; a told
        // fact of the first world for any delay). On: by the input lit last, at the tick it began; off: by the
        // inputs that do not read lit.
        const lits = ins.map((l) => litFor(world, l, key));
        on = ins.length > 0 && lits.every((h) => h >= (p.delay as number));
        if (on) {
          const i = lits.indexOf(Math.min(...lits));
          by = [ref(ins[i].a, key, lits[i] === Number.POSITIVE_INFINITY ? 0 : world.tick - lits[i] + 1)];
        } else by = ins.filter((_, i) => lits[i] === 0).map((l) => ref(l.a, key));
      } else if (n.behaviour === 'count') {
        // The nth rise of its inputs, per subject; a pushed key keeps its subject's count.
        const up = ins.find((l) => rose(world, l.a, claimKey(l.a, key)));
        const m = `${n.id}|${key.split('@')[0]}`;
        if (up) mem[m] = (mem[m] ?? 0) + 1;
        on = (mem[m] ?? 0) >= (p.n as number);
        if (up) by = [ref(up.a, key)];
      }
      if (on) claims.push({ node: n.id, key, since: was?.since ?? t });
      // A button's own off and a clock carry no `by`.
      if (on !== (was !== undefined)) {
        const quiet = n.behaviour === 'clock' || (n.behaviour === 'press' && !on);
        changes.push({ t: 'claim', tick: t, node: n.id, key, on, by: quiet ? [] : by });
      }
    }
  }
  // Claim events by node index, then key.
  const index = new Map(world.nodes.map((n, i) => [n.id, i]));
  const at = (e: WorldEvent): [number, string] => (e.t === 'claim' ? [index.get(e.node) ?? 0, e.key] : [0, '']);
  changes.sort((x, y) => at(x)[0] - at(y)[0] || cmp(at(x)[1], at(y)[1]));
  events.push(...changes);

  // 4. Route: parked items in (since, key) order take their first open out-flow, in link order (R11). Terms
  // read t-1; room is counted once, here, and each departure takes one room in its target at once (R9).
  const mid: WorldShape = { ...world, items };
  const room = new Map<string, number>();
  for (const n of world.nodes) {
    if (n.params?.capacity !== undefined) room.set(n.id, n.params.capacity - occupancy(mid, n.id));
  }
  const order = parkedOrder(mid);
  for (const item of order) {
    if (item.waitUntil !== undefined && item.waitUntil > t) continue;
    // A Store releases its head only (FIFO): the first item in try order still parked there.
    if (byId.get(item.at)?.form === 'Store' && headOf(mid, item.at) !== item) continue;
    const key = keyOf(item);
    // Each way out with its closed terms and its target's room; the place's rule picks among the open ones.
    const ways = waysOut(world, item).map((link) => ({
      link,
      room: room.get(link.b) ?? Number.POSITIVE_INFINITY,
      closed: ruleOf(link)
        .filter((r) => (read(r.node, key) !== undefined) === r.not)
        .map((r) => (r.not ? `!${r.node}` : r.node)),
    }));
    const open = ways.filter((w) => w.closed.length === 0 && w.room > 0);
    if (open.length === 0) continue;
    const rule = ROUTE_RULES[byId.get(item.at)?.route ?? 'first-fit'];
    const out = rule(
      open.map(({ link, room }) => ({ link, room })),
      item,
      world,
    ).link;
    // `past`: the closed terms of the ways before the one taken, in link order.
    const past = ways
      .slice(
        0,
        ways.findIndex((w) => w.link === out),
      )
      .flatMap((w) => w.closed);
    if (out.bump) raise(item);
    const left = room.get(out.b);
    if (left !== undefined) room.set(out.b, left - 1);
    item.at = out.id;
    item.since = t;
    item.arrive = t + 1;
    delete item.waitUntil;
    events.push({ t: 'departed', tick: t, key: keyOf(item), link: out.id, arrive: t + 1, via: out.when ?? [], past });
  }

  // 5. Revoke (R12): one event per subject whose version rose, by subject. It lists the claims the old key still
  // holds after Derive (node order, buttons left out), and they all drop. A world claim is never touched.
  const gone = new Set<string>();
  for (const [subject, version] of [...raised].sort((x, y) => cmp(x[0], y[0]))) {
    const old = `${subject}@${version}`;
    gone.add(old);
    const held = claims.filter((c) => c.key === old && byId.get(c.node)?.behaviour !== 'press');
    events.push({ t: 'revoked', tick: t, subject, version, claims: held.map((c) => `${c.node}(${old})`) });
  }
  const kept = claims.filter((c) => !gone.has(c.key));
  const now = new Set(kept.map((c) => `${c.node}|${c.key}`));
  // R8: a world fact read by a wait through a NOT keeps the tick it fell, until it holds again.
  for (const l of world.links) {
    if (l.kind !== 'cause' || !l.not || byId.get(l.b)?.behaviour !== 'wait') continue;
    if (now.has(`${l.a}|`)) delete mem[`off/${l.a}`];
    else if (before.has(`${l.a}|`)) mem[`off/${l.a}`] = t;
  }

  return {
    world: {
      ...world,
      tick: t,
      items,
      claims: kept,
      fell: [...before.keys()].filter((k) => !now.has(k)),
      mem,
      seq: world.seq + events.length,
    },
    events,
  };
}

/** A ref as an event line prints it: `node`, `(key)` when not the claim's, `@tick` when not t-1; or `ended`. */
export function refText(r: Ref, tick: number, key: string): string {
  if (r.node === '') return 'ended';
  return `${r.node}${r.key !== '' && r.key !== key ? `(${r.key})` : ''}${r.tick !== tick - 1 ? `@${r.tick}` : ''}`;
}

/** One line per event, starting with its tick (the Events table of the spec). */
export function eventLine(e: WorldEvent): string {
  switch (e.t) {
    case 'refused':
      return `${e.tick} refused ${e.wish.target}${e.wish.key !== undefined ? ` ${e.wish.key}` : ''}: ${e.reason}`;
    case 'spawned':
      return `${e.tick} ${e.key} spawned${e.again ? ' again' : ''} at ${e.at} by ${refText(e.by, e.tick, e.key)}`;
    case 'arrived':
      return `${e.tick} ${e.key} at ${e.at}`;
    case 'ended':
      return `${e.tick} ${e.key} ended ${e.outcome}`;
    case 'claim': {
      const by = e.by.length ? ` by ${e.by.map((r) => refText(r, e.tick, e.key)).join(', ')}` : '';
      return `${e.tick} ${e.node}${e.key !== '' ? `(${e.key})` : ''} ${e.on ? 'on' : 'off'}${by}`;
    }
    case 'departed':
      return `${e.tick} ${e.key} departs ${e.link}`;
    case 'revoked':
      return `${e.tick} revoked ${e.subject}@${e.version}: ${e.claims.length ? e.claims.join(', ') : 'no claims'}`;
  }
}

export type Parsed = { ok: true; world: WorldShape } | { ok: false; errors: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v !== '';
const ID = /^[A-Za-z0-9][A-Za-z0-9:._-]*$/;

const FORM_BEHAVIOURS: Record<Form, (Behaviour | undefined)[]> = {
  Thing: [undefined, 'press', 'state'],
  Store: ['queue'],
  When: ['press', 'any', 'all', 'clock', 'count', 'wait'],
};
/** `${form}:${behaviour}` -> [the params it needs, the params it may take]. Missing: none. */
const PARAMS: Record<string, [(keyof Params)[], (keyof Params)[]]> = {
  'Thing:': [[], ['capacity', 'delay']],
  'Store:queue': [['capacity'], []],
  'When:all': [[], ['k']],
  'When:clock': [['period', 'phase'], []],
  'When:count': [['n'], []],
  'When:wait': [['delay'], []],
};
const LINK_FIELDS: Record<Link['kind'], string[]> = {
  flow: ['when', 'from', 'bump'],
  cause: ['not'],
  wish: ['authority'],
};

/** The only door: a world that parses is one `step` runs. Every refusal is listed, not just the first. */
export function parseWorld(input: unknown): Parsed {
  const errors: string[] = [];
  if (!isObj(input)) return { ok: false, errors: ['a world must be an object'] };
  if (input.v !== 5) errors.push('v must be 5');
  if (!isInt(input.tick) || input.tick < 0) errors.push('tick must be an integer >= 0');
  if (!isInt(input.seq) || input.seq < 0) errors.push('seq must be an integer >= 0');
  if (!isInt(input.tickSeconds) || input.tickSeconds < 1) errors.push('tickSeconds must be an integer >= 1');
  for (const f of ['nodes', 'links', 'items', 'claims', 'fell'] as const) {
    if (!Array.isArray(input[f])) errors.push(`${f} must be an array`);
  }
  if (!isObj(input.mem)) errors.push('mem must be an object');
  if (errors.length) return { ok: false, errors };
  const tick = input.tick as number;

  // Nodes: form, behaviour, label, place and params.
  const nodes: Node[] = [];
  const byId = new Map<string, Node>();
  for (const [i, n] of (input.nodes as unknown[]).entries()) {
    if (!isObj(n) || !isStr(n.id) || !ID.test(n.id) || byId.has(n.id)) {
      errors.push(`nodes[${i}]: needs a unique id of letters, digits and : . _ -`);
      continue;
    }
    const id = n.id;
    const form = n.form as Form;
    const behaviour = n.behaviour as Behaviour | undefined;
    if (!(form in FORM_BEHAVIOURS)) errors.push(`node ${id}: form must be Thing, Store or When`);
    else if (!FORM_BEHAVIOURS[form].includes(behaviour))
      errors.push(`node ${id}: a ${form} cannot be ${behaviour ?? 'plain'}`);
    if (id === OWNER && (form !== 'Thing' || behaviour !== undefined))
      errors.push(`node ${id}: owner is a plain Thing`);
    if (typeof n.label !== 'string') errors.push(`node ${id}: label must be a string`);
    if (typeof n.x !== 'number' || typeof n.z !== 'number') errors.push(`node ${id}: x and z must be numbers`);
    if (n.params !== undefined && !isObj(n.params)) errors.push(`node ${id}: params must be an object`);
    const params = isObj(n.params) ? (n.params as Params) : {};
    const [need, may] = PARAMS[`${form}:${behaviour ?? ''}`] ?? [[], []];
    const keys = Object.keys(params) as (keyof Params)[];
    if (
      keys.some((k) => !need.includes(k) && !may.includes(k)) ||
      need.some((k) => !(k in params)) ||
      keys.some((k) => !isInt(params[k]))
    ) {
      const opt = may.length ? `${need.length ? ', ' : ''}optional ${may.join(', ')}` : '';
      errors.push(`node ${id}: params must be ${need.join(', ')}${opt || (need.length ? '' : 'none')}, as integers`);
    } else {
      const p = params as Required<Params>;
      if ('capacity' in params && p.capacity < 1) errors.push(`node ${id}: capacity must be >= 1`);
      if ('delay' in params && (p.delay < 1 || p.delay > DELAY_MAX)) {
        errors.push(`node ${id}: delay must be 1..${DELAY_MAX}`);
      }
      if (behaviour === 'clock' && (p.period < 1 || p.period > DELAY_MAX || p.phase < 0 || p.phase >= p.period)) {
        errors.push(`node ${id}: a clock needs period 1..${DELAY_MAX} and 0 <= phase < period`);
      }
      if (behaviour === 'count' && p.n < 1) errors.push(`node ${id}: n must be >= 1`);
    }
    if (n.outcome !== undefined) {
      if (form !== 'Thing' || behaviour !== undefined || (n.outcome !== 'win' && n.outcome !== 'fail')) {
        errors.push(`node ${id}: outcome must be win or fail, on a plain Thing`);
      } else if (keys.length) errors.push(`node ${id}: an outcome Thing takes no capacity or delay`);
    }
    const node: Node = { id, form, label: n.label as string, x: n.x as number, z: n.z as number };
    if (behaviour !== undefined) node.behaviour = behaviour;
    if (n.params !== undefined) node.params = { ...params };
    if (n.outcome !== undefined) node.outcome = n.outcome as Outcome;
    if (n.prompt !== undefined) node.prompt = n.prompt as string;
    if (n.route !== undefined) {
      if (!ROUTES.includes(n.route as Route) || !(form === 'Store' || (form === 'Thing' && behaviour !== 'state')))
        errors.push(`node ${id}: route must be ${ROUTES.join(' or ')}, on a node that holds items`);
      else node.route = n.route as Route;
    }
    if (n.subject !== undefined) node.subject = n.subject as string;
    if (n.start !== undefined) {
      if (n.start !== 'on' || form !== 'Thing' || behaviour !== 'state')
        errors.push(`node ${id}: start is on, on a state Thing`);
      else node.start = 'on';
    }
    nodes.push(node);
    byId.set(id, node);
  }

  // Links: kind, ends and the fields each kind takes.
  const links: Link[] = [];
  const linkIds = new Set<string>();
  for (const [i, l] of (input.links as unknown[]).entries()) {
    if (
      !isObj(l) ||
      !isStr(l.id) ||
      linkIds.has(l.id) ||
      !(l.kind === 'flow' || l.kind === 'cause' || l.kind === 'wish') ||
      !isStr(l.a) ||
      !isStr(l.b) ||
      !byId.has(l.a) ||
      !byId.has(l.b)
    ) {
      errors.push(`links[${i}]: needs a unique id, a kind (flow, cause or wish) and a, b naming nodes`);
      continue;
    }
    const kind = l.kind as Link['kind'];
    for (const f of ['when', 'from', 'bump', 'not', 'authority']) {
      if (l[f] !== undefined && !LINK_FIELDS[kind].includes(f)) errors.push(`link ${l.id}: ${f} is not on a ${kind}`);
    }
    const link: Link = { id: l.id, kind, a: l.a, b: l.b };
    for (const f of LINK_FIELDS[kind]) if (l[f] !== undefined) Object.assign(link, { [f]: l[f] });
    links.push(link);
    linkIds.add(l.id);
  }
  const node = (id: string): Node => byId.get(id) as Node;
  const scope = scopeOf({ nodes, links });
  const causesInto = (id: string): Link[] => links.filter((l) => l.kind === 'cause' && l.b === id);
  const authorities = new Set(links.filter((l) => l.authority !== undefined).map((l) => l.authority as string));

  for (const l of links) {
    const a = node(l.a);
    const b = node(l.b);
    if (l.kind === 'flow') {
      if (!holdsItems(a) || !holdsItems(b) || isSource(b)) {
        errors.push(`link ${l.id}: a flow joins nodes that hold items, and never ends at a source`);
      }
      const term = (x: unknown): boolean => {
        if (typeof x !== 'string') return false;
        const t = byId.get(x.startsWith('!') ? x.slice(1) : x);
        return t !== undefined && told(t);
      };
      if (l.when !== undefined && !(Array.isArray(l.when) && l.when.every(term))) {
        errors.push(`link ${l.id}: when is a list of x or !x, x a When or a state Thing`);
      }
      if (l.from !== undefined && !(typeof l.from === 'string' && byId.has(l.from) && isSource(node(l.from)))) {
        errors.push(`link ${l.id}: from names a source`);
      }
      if (l.bump !== undefined && l.bump !== true) errors.push(`link ${l.id}: bump is true`);
    }
    if (l.kind === 'cause') {
      const into = ['any', 'all', 'count', 'wait'].includes(b.behaviour as string) || b.behaviour === 'state';
      if (!into && !isSource(b)) {
        errors.push(`link ${l.id}: a cause ends at an any, all, count or wait When, a state Thing or a source`);
      }
      const notOk =
        b.behaviour === 'any' ||
        b.behaviour === 'all' ||
        (b.behaviour === 'wait' && told(a) && scope[a.id] === 'world');
      if (l.not !== undefined && (l.not !== true || !notOk)) {
        errors.push(`link ${l.id}: not is true, into an any or all, or into a wait from a world fact`);
      }
      if (isSource(b) && scope[a.id] !== 'world')
        errors.push(`link ${l.id}: a cause into a source starts at a world node`);
      const rests =
        a.params?.delay !== undefined ||
        links.every((f) => f.kind !== 'flow' || f.a !== a.id || (f.when ?? []).length > 0);
      if (holdsItems(a) && !rests) {
        errors.push(
          `link ${l.id}: a cause out of ${a.id} needs its items to rest there (a delay, or every out-flow guarded)`,
        );
      }
    }
    if (l.kind === 'wish') {
      const button = b.form === 'When' && b.behaviour === 'press';
      if (a.form !== 'Thing' || a.behaviour !== undefined || !(button || (isSource(b) && b.subject === undefined))) {
        errors.push(`link ${l.id}: a wish joins a plain Thing to a button or a wish-fed source`);
      }
      if (l.authority !== undefined && !(button && byId.has(l.authority) && holdsItems(node(l.authority)))) {
        errors.push(`link ${l.id}: authority names a node that holds items, on a wish to a button`);
      }
    }
  }

  // Node rules that need the links: k, subject, prompt, start.
  for (const n of nodes) {
    // R4b: only the world's state starts on; an item's state has no claim before its item exists.
    if (n.start !== undefined && scope[n.id] !== 'world') errors.push(`node ${n.id}: an item's state cannot start on`);
    const k = n.params?.k;
    if (n.behaviour === 'all' && k !== undefined && (k < 1 || k > causesInto(n.id).length)) {
      errors.push(`node ${n.id}: k must be 1..${causesInto(n.id).length}`);
    }
    const fed = isSource(n) && causesInto(n.id).length > 0;
    if (n.subject !== undefined && !(isStr(n.subject) && !n.subject.includes('@') && fed)) {
      errors.push(`node ${n.id}: subject is text without @, on a source with cause inputs`);
    }
    if (fed && n.subject === undefined) errors.push(`node ${n.id}: a cause-fed source needs a subject`);
    if (fed && links.some((l) => l.kind === 'wish' && l.b === n.id)) {
      errors.push(`node ${n.id}: a source is wish-fed or cause-fed, not both`);
    }
    if (n.prompt !== undefined && !(isStr(n.prompt) && authorities.has(n.id))) {
      errors.push(`node ${n.id}: prompt is text, on a node a wish link names as its authority`);
    }
  }

  // Items.
  const items: Item[] = [];
  const subjects = new Set<string>();
  const flows = new Map(links.filter((l) => l.kind === 'flow').map((l) => [l.id, l]));
  for (const [i, it] of (input.items as unknown[]).entries()) {
    if (
      !isObj(it) ||
      !isStr(it.subject) ||
      it.subject.includes('@') ||
      subjects.has(it.subject) ||
      !isInt(it.version) ||
      it.version < 1 ||
      !isInt(it.since) ||
      it.since < 0 ||
      it.since > tick ||
      !isStr(it.from) ||
      !byId.has(it.from) ||
      !isSource(node(it.from)) ||
      !isStr(it.at)
    ) {
      errors.push(`items[${i}]: needs a unique subject without @, version >= 1, since 0..tick, from a source and at`);
      continue;
    }
    const at = it.at;
    const parked = byId.has(at) && holdsItems(node(at));
    if (!parked && !flows.has(at)) errors.push(`items[${i}]: at names a node that holds items, or a flow`);
    if (flows.has(at) !== (it.arrive !== undefined) || (it.arrive !== undefined && it.arrive !== it.since + 1)) {
      errors.push(`items[${i}]: arrive is since + 1, exactly when at is a flow`);
    }
    const delay = parked ? node(at).params?.delay : undefined;
    if (
      it.waitUntil !== undefined &&
      (delay === undefined || node(at).form !== 'Thing' || !isInt(it.waitUntil) || it.waitUntil > it.since + delay)
    ) {
      errors.push(`items[${i}]: waitUntil is at most since + delay, at a Thing with a delay`);
    }
    if (it.ending !== undefined && (!parked || (it.ending !== 'win' && it.ending !== 'fail'))) {
      errors.push(`items[${i}]: ending is win or fail, on an item at a node`);
    }
    const item: Item = { subject: it.subject, version: it.version, at, since: it.since, from: it.from };
    if (it.arrive !== undefined) item.arrive = it.arrive as number;
    if (it.waitUntil !== undefined) item.waitUntil = it.waitUntil as number;
    if (it.ending !== undefined) item.ending = it.ending as Outcome;
    items.push(item);
    subjects.add(it.subject);
  }
  const live = new Set(items.filter((i) => i.ending === undefined).map(keyOf));

  // Claims, fell and mem.
  const claims: Claim[] = [];
  const seen = new Set<string>();
  for (const [i, c] of (input.claims as unknown[]).entries()) {
    if (!isObj(c) || !isStr(c.node) || !byId.has(c.node) || !told(node(c.node))) {
      errors.push(`claims[${i}]: node must be a When or a state Thing`);
      continue;
    }
    const key = c.key;
    if (typeof key !== 'string' || (scope[c.node] === 'world' ? key !== '' : !live.has(key))) {
      errors.push(`claims[${i}]: key must be '' for a world node, else a live item's key`);
      continue;
    }
    if (!isInt(c.since) || c.since < 0 || c.since > tick) errors.push(`claims[${i}]: since must be 0..tick`);
    if (seen.has(`${c.node}|${key}`)) errors.push(`claims[${i}]: ${c.node}|${key} appears twice`);
    seen.add(`${c.node}|${key}`);
    claims.push({ node: c.node, key, since: c.since as number });
  }
  const fell: string[] = [];
  for (const [i, f] of (input.fell as unknown[]).entries()) {
    const id = typeof f === 'string' ? f.slice(0, f.indexOf('|')) : '';
    if (typeof f !== 'string' || !f.includes('|') || !byId.has(id) || !told(node(id))) {
      errors.push(`fell[${i}]: must be node|key of a When or a state Thing`);
    } else fell.push(f);
  }
  const mem: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.mem as Record<string, unknown>)) {
    if (!isInt(v) || v < 1) errors.push(`mem.${k}: must be an integer >= 1`);
    else mem[k] = v;
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    world: {
      v: 5,
      tick,
      tickSeconds: input.tickSeconds as number,
      nodes,
      links,
      items,
      claims,
      fell,
      mem,
      seq: input.seq as number,
    },
  };
}
