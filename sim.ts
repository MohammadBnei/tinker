// The pure tick simulation. No three.js and no DOM, so it runs under `bun test`.
//
// `step(graph, state, pressed) -> state'` computes tick t+1 from tick t. Signals travel only along
// `causes` and `flows` links, from a to b, and a link takes no time: a thing reads the **new**
// cells of its sources, so a whole chain settles within one step. Two kinds of link are the
// exception and read the **old** state: a link into a `wait` thing (a wait is a one-tick delay by
// definition), and a link inside a cycle that holds no wait (an invalid graph: keeping a one-tick
// delay there is what stops such a graph hanging). `plan` finds both, and a topological order over
// the remaining links is the order things are evaluated in. Because a thing only reads sources that
// come earlier in that order (or the old state), the order never changes the result.
//
// Language v0 (PR 1a): every claim carries a version key. The default key is `''` (unkeyed); a
// versioned key is `"<subject>@<version>"`. The newest version wins per subject: a key whose
// version is below the highest seen for its subject is dead (revoked), and a green left over from
// an older version can never satisfy a newer one.
//
// PR 2: a `hold` is set by its inputs and cleared by its clear links (`SimLink.clear`); a `causes`
// link carries its source's level, a `flows` link one object per rise of its source (`SimCell.rose`);
// a clock reads its own period and phase.
//
// PR 3: a `flows` link with a `capacity` is a bounded FIFO queue (`SimState.queues`, never longer
// than `capacity`). Each rise of its source pushes one item (the key that rose). The target takes
// the head item in a step only if it was off for every key at tick t and no clear link into it is
// on now; that item is the link's value this step. An item that finds the queue full is held at the
// source (`SimState.held`, the source is waiting, `waitingIds`) and moves in, in order, when there
// is room. Nothing is lost: pushes = pops + queue length + held.
//
// PR 4: a thing with `groupBy` is a Store. It holds a set of keyed items (`SimState.items`): an
// item is set by any input and removed by any clear input or when its key is revoked (the newest
// version wins). The store's keyed cells are not its items but its groups: an item's group key is
// its labels (`SimGraph.labels`) for the `groupBy` names, and a group is on while it holds an item.
// So a group rises once, on its first item, and a downstream wait and notify fire once per group.

import type { LinkKind } from './model';
import { DELAY_RULES, type Rule, ruleOf } from './rules';

export interface SimThing {
  id: string;
  rule: Rule;
  /** A clock's period in ticks (integer >= 1); absent means `CLOCK_PERIOD`. Only `clock` reads it. */
  period?: number;
  /** A clock's phase (integer in [0, period)); absent means 0. Only `clock` reads it. */
  phase?: number;
  /**
   * A wait's length in ticks (integer in [1, DELAY_MAX]); absent means 1. Only `wait` reads it.
   */
  delay?: number;
  /**
   * Makes the thing a Store that folds its items into groups by these label names (see
   * `groupKey`). Its rule is not used. Absent means not a Store.
   */
  groupBy?: readonly string[];
}

export interface SimLink {
  a: string;
  b: string;
  kind: LinkKind;
  /** A "clears when" link: its value goes to the target's clear input, not its set inputs. */
  clear?: boolean;
  /**
   * A `flows` link only: makes the link a FIFO queue that holds at most this many items (an integer
   * >= 1); more items wait at the source. Absent means no queue (one object per rise, as in PR 2). Ignored on
   * any other link kind.
   */
  capacity?: number;
}

export interface SimGraph {
  things: readonly SimThing[];
  links: readonly SimLink[];
  /** An item's labels, by its key's subject (`parseKey(key).subject`): label name -> value. Only a Store reads it. */
  labels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

export interface SimCell {
  on: boolean;
  mem: number;
  /** The OR of this thing's inputs one tick earlier. */
  prev: boolean;
  /** On this tick and off the tick before, for the same key: a flow link carries this, not `on`. */
  rose: boolean;
}

export interface SimState {
  tick: number;
  /**
   * The unkeyed (`''`) cell of every thing: always present, never garbage-collected, exactly as
   * before this PR.
   */
  things: Record<string, SimCell>;
  /** thing id -> non-'' key -> cell. A cell that is all-false is not stored (garbage). */
  keyed: Record<string, Record<string, SimCell>>;
  /** subject -> highest version seen. Never holds `''`. */
  latest: Record<string, number>;
  /**
   * queueId(link) -> the items in a queued flow link, head first, at most `capacity` of them. An
   * item is the key that rose at the source (`''` for unkeyed). An empty queue is not stored.
   */
  queues: Record<string, string[]>;
  /**
   * queueId(link) -> the items the source holds because the queue was full, oldest first. They
   * enter the queue, in order, when there is room. Non-empty means the source is waiting. An empty
   * list is not stored.
   */
  held: Record<string, string[]>;
  /** Store id -> the keys of the items it holds, sorted. An empty set is not stored. */
  items: Record<string, string[]>;
}

const OFF: SimCell = { on: false, mem: 0, prev: false, rose: false };

/** A valid key: `''` (unkeyed), a bare subject, or `"<subject>@<version>"` with a canonical non-negative integer. */
const KEY_RE = /^[^@]+(@(0|[1-9]\d*))?$/;
export function isValidKey(k: string): boolean {
  return k === '' || KEY_RE.test(k);
}

/** A versioned key is `"<subject>@<version>"`; no `@` (and `''`) is version 0. Invalid keys parse as version 0. */
export function parseKey(k: string): { subject: string; version: number } {
  if (!isValidKey(k)) return { subject: k, version: 0 };
  const at = k.lastIndexOf('@');
  if (at < 0) return { subject: k, version: 0 };
  return { subject: k.slice(0, at), version: Number(k.slice(at + 1)) };
}

/** A queued link: a `flows` link with a `capacity`. */
function isQueue(l: SimLink): boolean {
  return l.kind === 'flows' && l.capacity !== undefined;
}

/** The key of a link's queue in `SimState.queues`: `"<a>><b>"`. The model allows one link per pair. */
export function queueId(l: SimLink): string {
  return `${l.a}>${l.b}`;
}

/** The ids that hold items for a full queued out-link: the source is waiting (backpressure). In graph order. */
export function waitingIds(graph: SimGraph, state: SimState): string[] {
  const waiting = new Set<string>();
  for (const l of graph.links) if (isQueue(l) && state.held[queueId(l)]) waiting.add(l.a);
  return graph.things.filter((t) => waiting.has(t.id)).map((t) => t.id);
}

/**
 * The group key of an item with these labels: `{name=value,...}` in `groupBy` order, a missing
 * label as an empty value. For example `{alertname=InstanceDown,cluster=eu}`. Never `''`.
 */
export function groupKey(groupBy: readonly string[], labels?: Readonly<Record<string, string>>): string {
  return `{${groupBy.map((n) => `${n}=${labels?.[n] ?? ''}`).join(',')}}`;
}

function carries(kind: LinkKind): boolean {
  return kind === 'causes' || kind === 'flows';
}

export interface SimPlan {
  /** The exact `SimLink` objects whose source is read from the old state. */
  delayed: Set<SimLink>;
  /** A topological order of the things over the non-delayed links (ties by graph order). */
  order: SimThing[];
  /** Each wait-less cycle, its ids sorted; the lists sorted by their first id. `[]` is valid. */
  cycles: string[][];
}

/** The strongly connected components of `adj` over `nodes`, Tarjan's algorithm. */
function stronglyConnected(nodes: readonly string[], adj: Map<string, string[]>): string[][] {
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  const visit = (v: string): void => {
    idx.set(v, index);
    low.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v) ?? []) {
      if (!idx.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v) as number, low.get(w) as number));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v) as number, idx.get(w) as number));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const comp: string[] = [];
      let w: string;
      do {
        w = stack.pop() as string;
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      out.push(comp);
    }
  };
  for (const v of nodes) if (!idx.has(v)) visit(v);
  return out;
}

/**
 * The evaluation plan for one step, pure. A carrying link (`causes`/`flows` whose two ends both
 * exist) into a thing whose rule is in `DELAY_RULES` is delayed, and so is a carrying link inside a
 * cycle that holds no wait; the rest form a DAG, topologically ordered. `delayed` holds the exact
 * `SimLink` objects from `graph.links`, so `step` can test membership by identity.
 */
export function plan(graph: SimGraph): SimPlan {
  const ruleById = new Map<string, Rule>();
  for (const t of graph.things) ruleById.set(t.id, t.rule);

  const carrying: SimLink[] = [];
  for (const l of graph.links) {
    if (!carries(l.kind)) continue;
    if (!ruleById.has(l.a) || !ruleById.has(l.b)) continue;
    carrying.push(l);
  }

  const delayed = new Set<SimLink>();
  const remaining: SimLink[] = [];
  for (const l of carrying) {
    const rule = ruleById.get(l.b) as Rule;
    if (DELAY_RULES.has(rule)) delayed.add(l);
    else remaining.push(l);
  }

  // The cycles among the links that are not already delayed, then the links inside them.
  const adj = new Map<string, string[]>();
  for (const t of graph.things) adj.set(t.id, []);
  for (const l of remaining) (adj.get(l.a) as string[]).push(l.b);
  const compOf = new Map<string, number>();
  const cycles: string[][] = [];
  for (const comp of stronglyConnected(
    graph.things.map((t) => t.id),
    adj,
  )) {
    const selfLoop = comp.length === 1 && remaining.some((l) => l.a === comp[0] && l.b === comp[0]);
    if (comp.length === 1 && !selfLoop) continue;
    const ids = [...comp].sort();
    const at = cycles.length;
    for (const id of ids) compOf.set(id, at);
    cycles.push(ids);
  }
  for (const l of remaining) {
    if (compOf.has(l.a) && compOf.get(l.a) === compOf.get(l.b)) delayed.add(l);
  }
  cycles.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));

  // Kahn over the links that are not delayed, ties broken by graph order.
  const indeg = new Map<string, number>();
  const out = new Map<string, string[]>();
  for (const t of graph.things) {
    indeg.set(t.id, 0);
    out.set(t.id, []);
  }
  for (const l of carrying) {
    if (delayed.has(l)) continue;
    (out.get(l.a) as string[]).push(l.b);
    indeg.set(l.b, (indeg.get(l.b) as number) + 1);
  }
  const order: SimThing[] = [];
  const done = new Set<string>();
  while (order.length < graph.things.length) {
    const next = graph.things.find((t) => !done.has(t.id) && (indeg.get(t.id) ?? 0) === 0);
    if (!next) break; // unreachable: the non-delayed links are a DAG
    done.add(next.id);
    order.push(next);
    for (const b of out.get(next.id) ?? []) indeg.set(b, (indeg.get(b) as number) - 1);
  }

  return { delayed, order, cycles };
}

/** The wait-less cycles of `graph`, each sorted; `[]` means valid. */
export function findCycles(graph: SimGraph): string[][] {
  return plan(graph).cycles;
}

export function createState(graph: SimGraph): SimState {
  const things: Record<string, SimCell> = {};
  for (const t of graph.things) things[t.id] = { ...OFF };
  return { tick: 0, things, keyed: {}, latest: {}, queues: {}, held: {}, items: {} };
}

/** The cell a thing holds for `key` (`''` reads the always-present unkeyed cell). */
export function cellOf(state: SimState, id: string, key: string): SimCell {
  if (key === '') return state.things[id] ?? OFF;
  return state.keyed[id]?.[key] ?? OFF;
}

/** The non-'' keys a thing is currently on for, unsorted (the internal read). */
function keysOn(state: SimState, id: string): string[] {
  const cells = state.keyed[id];
  if (!cells) return [];
  return Object.keys(cells).filter((k) => cells[k].on);
}

/** The non-'' keys a thing is on for, sorted. `[]` in an unkeyed world. */
export function onKeys(state: SimState, id: string): string[] {
  return keysOn(state, id).sort();
}

/** The ids that are on for any key, in graph order. Unkeyed worlds: the `''` cell, as before. */
export function onIds(graph: SimGraph, state: SimState): string[] {
  return graph.things
    .filter((t) => {
      if (state.things[t.id]?.on) return true;
      const cells = state.keyed[t.id];
      if (!cells) return false;
      return Object.values(cells).some((c) => c.on);
    })
    .map((t) => t.id);
}

/**
 * The ids with any key that just rose: on for k now and not on for k before (for the "pulse once"
 * animation). The `''` cell is compared too, so unkeyed worlds behave exactly as before.
 */
export function roseIds(graph: SimGraph, prev: SimState, next: SimState): string[] {
  return graph.things
    .filter((t) => {
      const id = t.id;
      if ((next.things[id]?.on ?? false) && !(prev.things[id]?.on ?? false)) return true;
      const keys = new Set([...Object.keys(prev.keyed[id] ?? {}), ...Object.keys(next.keyed[id] ?? {})]);
      for (const k of keys) {
        if ((next.keyed[id]?.[k]?.on ?? false) && !(prev.keyed[id]?.[k]?.on ?? false)) return true;
      }
      return false;
    })
    .map((t) => t.id);
}

export function step(
  graph: SimGraph,
  state: SimState,
  pressed: ReadonlySet<string> | ReadonlyMap<string, string>,
): SimState {
  const tick = state.tick + 1;
  // A Set means the unkeyed key `''` for every id, so every existing caller and test is unchanged.
  const presses: ReadonlyMap<string, string> =
    pressed instanceof Map ? pressed : new Map([...pressed].map((id) => [id, ''] as const));

  // 1. Latest versions: raise with the version of every pressed key and every key that is on in
  // state. Then a key below its subject's highest is dead (revoked), treated as off.
  const latest: Record<string, number> = { ...state.latest };
  const raise = (key: string): void => {
    if (key === '') return;
    const { subject, version } = parseKey(key);
    if (subject === '') return; // latest never holds ''
    if (version > (latest[subject] ?? 0)) latest[subject] = version;
  };
  for (const key of presses.values()) raise(key);
  for (const t of graph.things) for (const k of keysOn(state, t.id)) raise(k);
  const live = (key: string): boolean => {
    if (key === '') return true;
    const { subject, version } = parseKey(key);
    return version >= (latest[subject] ?? 0);
  };

  // Inputs as of tick t, grouped by the thing they link into, in graph link order.
  const incoming: Record<string, SimLink[]> = {};
  for (const t of graph.things) incoming[t.id] = [];
  for (const l of graph.links) {
    if (!carries(l.kind)) continue;
    const bucket = incoming[l.b];
    if (bucket) bucket.push(l);
  }

  const { delayed, order } = plan(graph);
  const things: Record<string, SimCell> = {};
  const keyed: Record<string, Record<string, SimCell>> = {};
  const queues: Record<string, string[]> = {};
  const held: Record<string, string[]> = {};
  const items: Record<string, string[]> = {};
  const next: SimState = { tick, things, keyed, latest, queues, held, items };
  const source = (l: SimLink): SimState => (delayed.has(l) ? state : next);

  for (const t of order) {
    const ins = incoming[t.id] ?? [];

    // Queues into t: line up queue + held, push one item per key that rose at the source (sorted,
    // `''` first), then pop the head if t is idle: off for every key at tick t, and not being
    // cleared now (a clear would swallow the item). The first `capacity` items left are the queue,
    // the rest stay held at the source. The popped item is the link's value below.
    const clearing = ins.some((l) => {
      if (!l.clear || isQueue(l)) return false;
      const s = source(l);
      const f: 'on' | 'rose' = l.kind === 'flows' ? 'rose' : 'on';
      return (s.things[l.a]?.[f] ?? false) || Object.values(s.keyed[l.a] ?? {}).some((c) => c[f]);
    });
    // A Store holds many items, so it is idle unless it is being cleared.
    const busy = clearing || (!t.groupBy && ((state.things[t.id]?.on ?? false) || keysOn(state, t.id).length > 0));
    const popped = new Map<SimLink, string>();
    for (const l of ins) {
      if (!isQueue(l)) continue;
      const id = queueId(l);
      const s = source(l);
      const items = [...(state.queues[id] ?? []), ...(state.held[id] ?? [])];
      if (s.things[l.a]?.rose) items.push('');
      const cells = s.keyed[l.a] ?? {};
      for (const k of Object.keys(cells).sort()) if (cells[k].rose && live(k)) items.push(k);
      if (!busy && items.length > 0) popped.set(l, items.shift() as string);
      const cap = l.capacity as number;
      if (items.length > 0) queues[id] = items.slice(0, cap);
      if (items.length > cap) held[id] = items.slice(cap);
    }

    // 2. The keys to evaluate: `''`, the key of a press on t, every live key on in a source, and
    // every live key t itself holds a cell for. The source is the new state unless the link is
    // delayed, in which case it is the old state, exactly as before.
    const keys = new Set<string>(['']);
    const pk = presses.get(t.id);
    if (pk !== undefined && live(pk)) keys.add(pk);
    for (const l of ins) for (const k of keysOn(source(l), l.a)) if (live(k)) keys.add(k);
    for (const item of popped.values()) if (item !== '' && live(item)) keys.add(item);
    const selfCells = state.keyed[t.id];
    if (selfCells) {
      for (const k of Object.keys(selfCells)) {
        const c = selfCells[k];
        if ((c.on || c.mem > 0 || c.prev) && live(k)) keys.add(k);
      }
    }

    // 3. One boolean per incoming link and key. For `''`, the source's `''` cell. For k ≠ `''`, the
    // source is on for k or for `''` (an unkeyed signal, such as a clock, applies to every key).
    // A `causes` link carries the source's `on` (a level); a `flows` link carries its `rose`
    // (one object per rising edge); a queue carries the item it popped.
    const value = (l: SimLink, k: string): boolean => {
      if (isQueue(l)) {
        const item = popped.get(l);
        return item !== undefined && (item === '' || item === k);
      }
      const s = source(l);
      const f: 'on' | 'rose' = l.kind === 'flows' ? 'rose' : 'on';
      const unkeyed = s.things[l.a]?.[f] ?? false;
      return k === '' ? unkeyed : cellOf(s, l.a, k)[f] || unkeyed;
    };

    if (t.groupBy) {
      // A Store: every live item it held or a source offers (never `''`) is kept if any input
      // carries it and no clear input does, or if it was held and no clear input carries it. Its
      // `''` cell stays off; its keyed cells are its groups, each on while it holds an item.
      const had = new Set(state.items[t.id] ?? []);
      const offered = new Set(had);
      for (const l of ins) for (const k of keysOn(source(l), l.a)) offered.add(k);
      for (const item of popped.values()) offered.add(item);
      const kept = [...offered]
        .filter((k) => k !== '' && live(k) && !ins.some((l) => l.clear && value(l, k)))
        .filter((k) => had.has(k) || ins.some((l) => !l.clear && value(l, k)))
        .sort();
      if (kept.length > 0) items[t.id] = kept;
      things[t.id] = { ...OFF };
      const groups: Record<string, SimCell> = {};
      for (const k of kept) {
        const g = groupKey(t.groupBy, graph.labels?.[parseKey(k).subject]);
        groups[g] = { on: true, mem: 0, prev: false, rose: !(selfCells?.[g]?.on ?? false) };
      }
      if (kept.length > 0) keyed[t.id] = groups;
      continue;
    }

    const out: Record<string, SimCell> = {};
    for (const k of keys) {
      // A clear link goes to `clearOn`, every other to `inputsOn`.
      const inputsOn = ins.filter((l) => !l.clear).map((l) => value(l, k));
      const clearOn = ins.filter((l) => l.clear).map((l) => value(l, k));
      // The thing's own cell is its state at tick t: it has not been written this step.
      const self = k === '' ? (state.things[t.id] ?? OFF) : (state.keyed[t.id]?.[k] ?? OFF);
      const result = ruleOf(t.rule)(inputsOn, self, presses.get(t.id) === k, tick, {
        clearOn,
        period: t.period,
        phase: t.phase,
        delay: t.delay,
      });
      const cell: SimCell = {
        on: result.on,
        mem: result.mem,
        prev: inputsOn.some(Boolean),
        rose: result.on && !self.on,
      };
      // 5. The `''` cell is always kept; a non-'' cell that is all-false is garbage.
      if (k === '') things[t.id] = cell;
      else if (cell.on || cell.mem !== 0 || cell.prev) out[k] = cell;
    }
    if (Object.keys(out).length > 0) keyed[t.id] = out;
  }

  return next;
}
