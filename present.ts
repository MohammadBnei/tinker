// The presenter (design §7): what the owner sees of a world, read from the world and its events. Pure: no
// three.js and no DOM. `present()` is the one view model: items.html draws the marks, tokens, labels, buttons,
// link numbers, the status line and the list twin from it, and hit-tests by its ids; nothing else on the page
// reads the world. `play()` runs a story file (scenarios/) and returns its event lines and why-chains.
// `whyChain` reads a world and its log: why an item is where it is, as data with one line per step. Every rule
// it reads (scope, told, the baseline, room, the parked order, held-for, blockers) is world.ts's.
// It exports names, never looks: a projector maps every name to its own colour, glyph and shape with a `Theme`, and
// `checkTheme` holds every theme to the same rules.

import {
  BEHAVIOURS,
  type Behaviour,
  type Blocker,
  baseline,
  blockers,
  EVENT_KINDS,
  eventLine,
  FORMS,
  type Form,
  headOf,
  holding,
  type Item,
  keyOf,
  LINK_KINDS,
  type Link,
  type LinkKind,
  lit,
  litFor,
  needOf,
  type Outcome,
  OWNER,
  occupancy,
  parkedOrder,
  type Ref,
  refText,
  ruleOf,
  type Scope,
  scopeOf,
  step,
  switchable,
  told,
  type Wish,
  type WorldEvent,
  type WorldShape,
  waysOut,
} from './world';
import { WORLD_PRESETS } from './worlds';

/** One token for render.setItems: on a link at u (0..1), or parked at a node. */
export interface ItemDraw {
  key: string;
  chip: string;
  /** Identity: slotOf(key), 0..SLOTS-1, the same for every version and in every projector; never a look. */
  slot: number;
  link?: string;
  node?: string;
  u: number;
  ending?: Outcome;
  /**
   * At a node only: the nth item there (parked in Route's order, then the ended ones), absent for the first. A
   * stable order per node, so a projector can stack the items on their node.
   */
  stack?: number;
}

/**
 * Where the work is, per node, first match wins:
 * - win / fail: an item ended here;
 * - yourTurn: an item waits at a wish link's authority for your press (turnAt);
 * - waiting: an item here is amber (R15: no room, behind, its timer, no way out, or a guard term that is normally
 *   true fell), or a wait When is counting;
 * - held: a told node holds a claim now;
 * - idle. An item resting at a place leaves it idle: its token shows where it is.
 * A projector's Theme gives each its look (checkTheme: a hue only where it is a status's, never without a glyph).
 */
export const NODE_STATES = ['idle', 'held', 'waiting', 'yourTurn', 'win', 'fail'] as const;
export type NodeState = (typeof NODE_STATES)[number];

export interface NodeView {
  id: string;
  label: string;
  state: NodeState;
  /**
   * `k/n`: the items in a place with room over its capacity, a wait's held ticks, a timer's tick, a count's rises,
   * a gate's inputs that hold now over its inputs.
   */
  count?: string;
  /** A gate (any or all) only: how many inputs it needs, `≥k` (any is `≥1`). */
  need?: string;
  /** A gate only: `need` as a number, how many of `inputs` must read true. */
  needs?: number;
  /**
   * A gate only: its cause inputs in link order, so a projector never reads the links for them: the input node
   * (`id`, `label`), its cause link (`link`), whether the node holds now for the key `count` reads (`on`), and
   * whether the link is a NOT (`not`: the input reads true while its node does not hold).
   */
  inputs?: { id: string; link: string; label: string; on: boolean; not: boolean }[];
  /**
   * A clock only: it holds on its pulse tick alone, every `every` ticks; `next` is the next pulse tick after now.
   * Its detail says so (`pulses every 60 ticks, next at tick 90`), never `idle` between pulses.
   */
  pulse?: { every: number; next: number };
  /** A world state Thing only: the owner may switch it; `on` is whether it holds now. */
  switch?: { on: boolean };
  /** The node's one line for the list twin and its aria-label: `<label>: <detail>`. */
  caption: string;
  /** The caption without the label, for the card under its title; empty for a switch (its button says it). */
  detail: string;
  /** The node's plain-words gloss: the Theme's `words['gloss/<id>']` (GLOSS_KEY), if it has one. */
  gloss?: string;
}

export interface ButtonView {
  /** The wish link's id. */
  id: string;
  /** `press <target label>`, plus the chip of the item a gated press acts on. */
  label: string;
  /** What a press sends now (a source press adds the page's key field). */
  wish: Wish;
  /** A press now is granted: always for a source or an ungated button, else when an item is at the authority. */
  armed: boolean;
  /** Gated, and the item it acts on waits for you (turnAt): the button pulses and takes focus. */
  turn: boolean;
  /** Not armed: why, in the words the refusal would use. */
  why?: string;
}

export interface ViewModel {
  /** The page's one mode value; items.html is always 'play'. */
  mode: 'play' | 'build';
  tick: number;
  /** Every node, in reading order (flow order from the sources, then the rest in node order). */
  nodes: NodeView[];
  items: (ItemDraw & { parked: boolean; focused: boolean })[];
  buttons: ButtonView[];
  /** The one status line. */
  status: string;
  /** Each wait When that counts and each Thing whose timer runs: k/n, for its drain arc. */
  fill: Record<string, number>;
  /** Flow link id -> its place in its source's try order (1, 2, …), only where two or more are guarded. */
  order: Record<string, number>;
  /**
   * The step that made this tick changed something (R18): a claim switched, or an item spawned, moved, ended or
   * was revoked. False when only held-for runs, timers, counts and the tick moved (no event, or refusals only),
   * and for the first world.
   */
  change: boolean;
}

/**
 * A Theme `words` key for a node's gloss (R20): `gloss/<id>`. A node id never holds a `/` (world.ts ID), so the
 * key can never be a node or link id, and splits at its first `/` into one id, even when the id has dots.
 */
const GLOSS_KEY = (id: string): string => `gloss/${id}`;

/** A key's chip: `#101`, or `#101@2` once its version rose. */
export const chip = (key: string): string => `#${key.replace(/@1$/, '')}`;

/** The one label function: a Theme's `words` first, then the node's label, then its id. */
const labelIn =
  (world: WorldShape, words: Readonly<Record<string, string>> = {}) =>
  (id: string): string =>
    words[id] ?? world.nodes.find((n) => n.id === id)?.label ?? id;

/** The nodes on in the first world (world.ts baseline), as a set. */
const baseOf = (world: WorldShape): Set<string> => new Set(baseline(world).map((c) => c.node));

/** What present() reads more than once, computed once per call: the counts and the baseline. */
interface Facts {
  counts: Record<string, [number, number]>;
  base: Set<string>;
  /** The keys of the items not ended. */
  live: string[];
}
/** The keys of the items not ended: the keys a gate's count and inputs may read (gateKey). */
const liveOf = (world: WorldShape): string[] => world.items.filter((i) => !i.ending).map(keyOf);
const factsOf = (world: WorldShape): Facts => {
  const live = liveOf(world);
  return { counts: countsOf(world, live), base: baseOf(world), live };
};

const cmp = (x: string, y: string): number => (x < y ? -1 : x > y ? 1 : 0);
const byKey = (x: Item, y: Item): number => cmp(keyOf(x), keyOf(y));

/** The items parked at `at`, in Route's try order (world.ts parkedOrder). */
const parkedAt = (world: WorldShape, at: string): Item[] => parkedOrder(world).filter((i) => i.at === at);

/** The nodes a wish link names as its authority: where a waiting item is your turn. */
const gatesOf = (world: WorldShape): Set<string> =>
  new Set(world.links.flatMap((l) => (l.authority === undefined ? [] : [l.authority])));

/**
 * The items it is your turn for at `gate`: those parked there (Route's order) that no press through a wish
 * link gated on `gate` was granted for since they arrived (a grant is the button's claim for the item's key).
 * After your verdict the item still waits (for CI, say), but no longer for you.
 */
export function turnAt(world: WorldShape, log: readonly WorldEvent[], gate: string): Item[] {
  const gated = new Set(world.links.filter((l) => l.kind === 'wish' && l.authority === gate).map((l) => l.b));
  return parkedAt(world, gate).filter(
    (i) => !log.some((e) => e.t === 'claim' && e.on && gated.has(e.node) && e.key === keyOf(i) && e.tick >= i.since),
  );
}

/** A blocker (world.ts) in words, with `name` mapping a node id (a label on screen, the id in a why-chain). */
const blockerText = (b: Blocker, name: (id: string) => string): string =>
  b.t === 'term'
    ? `${b.not ? 'not ' : ''}${name(b.node)}`
    : b.t === 'room'
      ? `room in ${name(b.node)}`
      : b.t === 'until'
        ? `until ${b.tick}`
        : b.t === 'behind'
          ? `behind #${b.subject}`
          : 'no way out';

type Term = { node: string; not: boolean };

/**
 * The told nodes on for `key` (or the world) once the cause graph settles from now with its timers frozen: an any
 * or all is derived again from its inputs, a state latches (on now, or a set input on), and a wait, clock, count or
 * button keeps what it holds now. A term that opens here opens by propagation alone: nothing left to press and no
 * timer left to run. Places read the items as they are.
 * `back`: what if these terms came back. Each is pinned open (its node held, or not held for a NOT term), and a
 * wait is derived as on once all its inputs read lit (its timer will run out: amberOf asks what opens eventually).
 * ponytail: a ring that never settles keeps its last pass (as world.ts baseline does).
 */
function settled(world: WorldShape, key: string, back: readonly Term[] = []): Set<string> {
  const pin = new Map(back.map((t) => [t.node, !t.not]));
  const told_ = world.nodes.filter(told);
  let on = new Set(told_.filter((n) => pin.get(n.id) ?? holding(world, n.id, key) !== undefined).map((n) => n.id));
  for (let pass = 0; pass <= told_.length; pass++) {
    const was = { claims: [...on].map((node) => ({ node, key, since: 0 })), items: world.items };
    const next = new Set<string>();
    for (const n of told_) {
      const pinned = pin.get(n.id);
      const ins = world.links.filter((l) => l.kind === 'cause' && l.b === n.id);
      const lits = ins.filter((l) => lit(was, l, key)).length;
      if (pinned !== undefined) {
        if (pinned) next.add(n.id);
      } else if (n.behaviour === 'any' || n.behaviour === 'all' || (n.behaviour === 'wait' && pin.size > 0)) {
        if (ins.length > 0 && lits >= needOf(world, n)) next.add(n.id);
      } else if (n.behaviour === 'state') {
        if (on.has(n.id) || lits > 0) next.add(n.id);
      } else if (on.has(n.id)) next.add(n.id);
    }
    const same = next.size === on.size && [...next].every((id) => on.has(id));
    on = next;
    if (same) break;
  }
  return on;
}

/**
 * R15, resting is not waiting: the blockers that make a parked item amber. No room, behind a Store head, its
 * timer, no way out; a closed guard term that is normally true (it holds in the baseline, or a `not` term whose
 * node is off in the baseline): that term fell; and a closed term that is armed: it opens as the cause graph
 * settles from now (`settled`: a press or a timer is already through, the change is on its way to the gate). An
 * item rests only when every closed term is normally false and stays shut until something is pressed or a timer
 * runs out (a counting wait is the world's wait, and the status line names it). A due term (normally true, or
 * armed) is amber only on a way out the item waits on: one whose every closed term is due, or opens once the fallen
 * terms of that way come back (`settled` with them put back, the waits run out). A pod on a machine that is down,
 * quorum lost: with quorum back the machine goes NotReady and the toleration runs out, so its eviction opens: it
 * waits, amber. A pod on a ready machine: its eviction never opens, so quorum holds nothing back: it rests.
 * No way out is amber, except at
 * a place no flow leaves while its way in would still take the item (restsAtEnd): there it rests. The one owner
 * of "is this item waiting": nodeStates, the status line and the card read it.
 * Your turn is the gate's (nodeStates). Empty for an item that rests or is not parked.
 */
export function amberOf(world: WorldShape, i: Item, base: Set<string> = baseOf(world)): Blocker[] {
  const key = keyOf(i);
  let open: Set<string> | undefined;
  const fell = (t: Term): boolean => base.has(t.node) !== t.not;
  /** A closed term the item waits on now: normally true (it fell), or armed. */
  const due = (t: Term): boolean => {
    if (fell(t)) return true;
    open ??= settled(world, key);
    return open.has(t.node) !== t.not;
  };
  const bs = blockers(world, i);
  const id = (t: Term): string => `${t.not ? '!' : ''}${t.node}`;
  const closed = new Set(bs.flatMap((b) => (b.t === 'term' ? [id(b)] : [])));
  const waitedOn = (rs: Term[]): boolean => {
    const shut = rs.filter((r) => closed.has(id(r)));
    if (shut.every(due)) return true;
    const back = shut.filter(fell);
    if (back.length === 0) return false;
    const then = settled(world, key, back);
    return shut.every((r) => due(r) || then.has(r.node) !== r.not);
  };
  const waited = new Set(
    waysOut(world, i)
      .map(ruleOf)
      .filter(waitedOn)
      .flatMap((rs) => rs.map(id)),
  );
  return bs.filter((b) => (b.t === 'none' ? !restsAtEnd(world, i) : b.t !== 'term' || (waited.has(id(b)) && due(b))));
}

/**
 * A guard term `{node, not}` reads open for `key` in `world`: the one owner of that test here, as world.ts `lit` is
 * for a cause link (a term reads as a link from its node). ponytail: a term passed as a link-shaped object; one
 * owner in world.ts once that file is open for a change.
 */
const termOpen = (world: WorldShape, t: { node: string; not: boolean }, key: string): boolean =>
  lit(world, { a: t.node, not: t.not } as Link, key);

/**
 * An item with no way out (a place no flow leaves, or whose flows take only items from another source: a pinned
 * pod) stays there by design while the way in would still take it: no flow enters the place, or some in-flow's
 * guard terms all hold for it now (a pod on a ready machine). Once every way in is shut for it (the machine went not
 * ready under it), it is stuck there. False where a way out takes it.
 */
function restsAtEnd(world: WorldShape, i: Item): boolean {
  if (waysOut(world, i).length > 0) return false;
  const ins = world.links.filter((l) => l.kind === 'flow' && l.b === i.at);
  const key = keyOf(i);
  return ins.length === 0 || ins.some((l) => ruleOf(l).every((r) => termOpen(world, r, key)));
}

/**
 * The input a term on `node` reads as: S, when `node` is a When whose one cause input is a NOT link from S and their
 * facts agree under `holds` (S holds exactly when the When does not: not in the tick a wait When lags behind S).
 * The term then reads as S with its sense flipped. Undefined otherwise.
 */
function notInput(world: WorldShape, node: string, holds: (id: string) => boolean): string | undefined {
  const ins = world.links.filter((l) => l.kind === 'cause' && l.b === node);
  const w = world.nodes.find((n) => n.id === node);
  return ins.length === 1 && ins[0].not && w?.form === 'When' && holds(ins[0].a) !== holds(node) ? ins[0].a : undefined;
}

/**
 * A blocker in plain words, for the status line, the list twin and the card, never `not x` and never `X is off`.
 * A guard term reads from what the engine knows, the labels kept as authored: a term on a When of one NOT link
 * from S reads as S (notInput): `S is on again` for a NOT term, `S goes off` for a plain one; otherwise a plain term
 * `X is on` (`X is on again` when X is on in the first world) and a NOT term `X stops`. `opened`: the term opened
 * this tick (heldWords: `may leave … next tick: S went off`, `X stopped`).
 */
function blockerWords(
  world: WorldShape,
  i: Item,
  b: Blocker,
  name: (id: string) => string,
  base: Set<string>,
  opened = false,
): string {
  if (b.t !== 'term') {
    return b.t === 'room'
      ? `there is room in ${name(b.node)}`
      : b.t === 'until'
        ? `tick ${b.tick}`
        : b.t === 'behind'
          ? `#${b.subject} ahead of it has left`
          : 'a way out';
  }
  const on = (id: string): string => `${name(id)} is on${base.has(id) ? ' again' : ''}`;
  const holds = (id: string): boolean => holding(world, id, keyOf(i)) !== undefined;
  const s = notInput(world, b.node, holds);
  if (s !== undefined && b.not) return on(s);
  if (s !== undefined) return `${name(s)} ${opened ? 'went off' : 'goes off'}`;
  return b.not ? `${name(b.node)} ${opened ? 'stopped' : 'stops'}` : on(b.node);
}

/**
 * What holds item i, framed for the tick: the one owner of the lag-tick words for the status line, the captions and
 * the card. Route reads the facts one tick late, so a guard term already open at the end of this tick still holds
 * the item now. It is let go next tick only when some way out has every term open, its timer ends by then, and no
 * room or Store head holds it (world.ts blockers): then `next: true`, the terms that opened in their opened words,
 * for leaveWords. Otherwise `until` what holds it now: each term of its ways out that reads closed now (one that
 * fell this tick too; one already open is not what it waits for), then the room, timer and Store head of `held`.
 * `terms`: the guard terms named, for the card's claim walk.
 */
function heldWords(
  world: WorldShape,
  i: Item,
  held: readonly Blocker[],
  name: (id: string) => string,
  base: Set<string>,
): { next: boolean; words: string[]; terms: Blocker[] } {
  const key = keyOf(i);
  const ways = waysOut(world, i);
  const open = held.filter((b) => b.t === 'term' && termOpen(world, b, key));
  const free =
    (i.waitUntil === undefined || i.waitUntil <= world.tick + 1) &&
    !held.some((b) => b.t === 'room' || b.t === 'behind') &&
    ways.some((l) => ruleOf(l).every((r) => termOpen(world, r, key)));
  if (free && open.length)
    return { next: true, words: open.map((b) => blockerWords(world, i, b, name, base, true)), terms: open };
  const closed = new Map<string, Blocker>();
  for (const r of ways.flatMap(ruleOf))
    if (!termOpen(world, r, key)) closed.set(`${r.not ? '!' : ''}${r.node}`, { t: 'term', node: r.node, not: r.not });
  const terms = [...closed.values()];
  const shut = [...terms, ...held.filter((b) => b.t !== 'term')];
  return { next: false, words: shut.map((b) => blockerWords(world, i, b, name, base)), terms };
}

/** The lag-tick phrase's one owner: `may leave [place] next tick: A and B` (heldWords' `next`). */
const leaveWords = (words: readonly string[], place = ''): string =>
  `may leave ${place && `${place} `}next tick: ${words.join(' and ')}`;

/** What holds a parked item, other than its timer and having no way out: the status line's `waits … until`. */
const heldBy = (world: WorldShape, i: Item): Blocker[] =>
  blockers(world, i).filter((b) => b.t !== 'until' && b.t !== 'none');

/** Where each item's token is drawn at `frac` (0..1) inside the current tick. */
export function drawItems(world: WorldShape, frac: number): ItemDraw[] {
  const ended = world.items.filter((i) => i.ending).sort((x, y) => x.since - y.since || byKey(x, y));
  const placed = [...parkedOrder(world), ...ended];
  return world.items.map((i) => {
    const base = {
      key: keyOf(i),
      chip: `#${i.subject}`,
      slot: slotOf(i.subject),
      ...(i.ending && { ending: i.ending }),
    };
    if (i.arrive === undefined) {
      const stack = placed.filter((p) => p.at === i.at).indexOf(i);
      return { ...base, node: i.at, u: 0, ...(stack > 0 && { stack }) };
    }
    return { ...base, link: i.at, u: Math.min(1, Math.max(0, world.tick + frac - i.since)) };
  });
}

/**
 * The count on each node, [k, n]: a place with room, its items (in transit to it too) over its capacity; a
 * wait When that does not hold yet, the ticks its inputs have all held for the furthest key; a Thing with a
 * delay, the tick its oldest timed item is on; a count When's most rises of any subject, from 1; a gate (any or
 * all), its inputs that read true now over its inputs, for the key that has the most.
 */
export function countsOf(world: WorldShape, live: readonly string[] = liveOf(world)): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  const scope = scopeOf(world);
  for (const n of world.nodes) {
    const p = n.params ?? {};
    if (p.capacity !== undefined) {
      out[n.id] = [occupancy(world, n.id), p.capacity];
    } else if (n.behaviour === 'wait') {
      const delay = p.delay as number;
      const ins = world.links.filter((l) => l.kind === 'cause' && l.b === n.id);
      let k = 0;
      for (const key of scope[n.id] === 'world' ? [''] : live) {
        if (holding(world, n.id, key)) continue;
        k = Math.max(k, Math.min(...ins.map((l) => litFor(world, l, key))));
      }
      if (k > 0) out[n.id] = [Math.min(k, delay), delay];
    } else if (n.form === 'Thing' && p.delay !== undefined) {
      let k = 0;
      for (const i of parkedAt(world, n.id)) if (i.waitUntil !== undefined) k = Math.max(k, world.tick - i.since + 1);
      if (k > 0) out[n.id] = [Math.min(k, p.delay), p.delay];
    } else if (n.behaviour === 'any' || n.behaviour === 'all') {
      const ins = world.links.filter((l) => l.kind === 'cause' && l.b === n.id);
      const key = gateKey(world, n.id, scope, live);
      out[n.id] = [ins.filter((l) => lit(world, l, key)).length, ins.length];
    } else if (n.behaviour === 'count') {
      let k = 0;
      for (const [m, v] of Object.entries(world.mem)) if (m.startsWith(`${n.id}|`)) k = Math.max(k, v);
      if (k > 0) out[n.id] = [k, p.n as number];
    }
  }
  return out;
}

/**
 * The key a gate's live count and its inputs read: the world's (''), else the live key furthest on (the most inputs
 * that read true now; a NOT input: its node does not hold), the first in item order on a tie.
 */
function gateKey(world: WorldShape, id: string, scope: Record<string, Scope>, live: readonly string[]): string {
  if (scope[id] === 'world' || live.length === 0) return '';
  const ins = world.links.filter((l) => l.kind === 'cause' && l.b === id);
  const k = (key: string): number => ins.filter((l) => lit(world, l, key)).length;
  return live.reduce((best, key) => (k(key) > k(best) ? key : best));
}

/** Each wait When that counts and each Thing whose timer runs: k/n, for its drain arc. */
export function waitFill(
  world: WorldShape,
  counts: Record<string, [number, number]> = countsOf(world),
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, [k, n]] of Object.entries(counts)) {
    const node = world.nodes.find((x) => x.id === id);
    if (node?.behaviour === 'wait' || (node?.form === 'Thing' && node.params?.delay !== undefined)) out[id] = k / n;
  }
  return out;
}

/** Each node's state (see NodeState). `log` holds this run's events (since the last reset). */
export function nodeStates(
  world: WorldShape,
  log: readonly WorldEvent[],
  { counts, base }: Facts = factsOf(world),
): Record<string, NodeState> {
  const gates = gatesOf(world);
  const out: Record<string, NodeState> = {};
  for (const n of world.nodes) {
    const at = world.items.filter((i) => i.at === n.id);
    const ended = at.find((i) => i.ending);
    if (ended) out[n.id] = ended.ending as Outcome;
    else if (gates.has(n.id) && turnAt(world, log, n.id).length > 0) out[n.id] = 'yourTurn';
    else if (
      at.some((i) => amberOf(world, i, base).length > 0) ||
      (n.behaviour === 'wait' && counts[n.id] !== undefined)
    )
      out[n.id] = 'waiting';
    else if (told(n) && world.claims.some((c) => c.node === n.id)) out[n.id] = 'held';
    else out[n.id] = 'idle';
  }
  return out;
}

const PARTS_MAX = 2;

/** An actor: the owner, or a node a wish link presses from. A ref to one is a press or a switch. */
const isActor = (world: WorldShape, id: string): boolean =>
  id === OWNER || world.links.some((l) => l.kind === 'wish' && l.a === id);

/**
 * A told node's claim for `key` at the end of `tick`, as the log has it: its last claim event at or before then, else
 * the baseline (a world claim only). `at`: the tick of that event; none for the baseline.
 */
function claimAt(
  log: readonly WorldEvent[],
  base: Set<string>,
  node: string,
  key: string,
  tick: number,
): { on: boolean; at?: number } {
  const e = log.findLast((e) => e.t === 'claim' && e.node === node && e.key === key && e.tick <= tick);
  return e?.t === 'claim' ? { on: e.on, at: e.tick } : { on: key === '' && base.has(node) };
}

/**
 * The status line's order of items: the viewer's own first, then the newest change, then the key. An item is the
 * viewer's when what made it (its last spawn) or what holds it where it is (whyChain's first step) goes back to a
 * press or a switch: an actor's ref, or a claim whose event's `by` goes back to one (a claim that never switched: one
 * of its cause inputs does). Its newest change is its `since` (it spawned, moved or arrived then). So an item nobody
 * pressed for, an always-firing alert say, never pushes out the one the viewer caused.
 * One pass over the log marks each claim event the viewer's or not, so the order costs no walk per item.
 */
function statusOrder(world: WorldShape, log: readonly WorldEvent[]): Item[] {
  // Only the items the line can name: in flight, or ended this tick.
  const items = world.items.filter((i) => !i.ending || i.since === world.tick).sort(byKey);
  if (items.length < 2) return items;
  const scope = scopeOf(world);
  const marks = new Map<string, [tick: number, yours: boolean][]>();
  const memo = new Map<string, boolean>();
  const yours = (r: Ref): boolean => {
    if (isActor(world, r.node)) return true;
    const mark = marks.get(`${r.node}|${r.key}`)?.findLast(([t]) => t <= r.tick);
    if (mark) return mark[1];
    const id = `${r.node}|${r.key}|${r.tick}`;
    if (!memo.has(id)) {
      memo.set(id, false); // a ring of claims that never switched reads as not the viewer's
      const ins = world.links.filter((l) => l.kind === 'cause' && l.b === r.node);
      const key = (node: string): string => (scope[node] === 'world' ? '' : r.key);
      memo.set(id, r.tick > 0 && ins.some((l) => yours({ node: l.a, key: key(l.a), tick: r.tick - 1 })));
    }
    return memo.get(id) as boolean;
  };
  // A ref names a tick before its event's, so the marks it reads are all set when it is read.
  for (const e of log) {
    if (e.t !== 'claim') continue;
    const k = `${e.node}|${e.key}`;
    const mark: [number, boolean] = [e.tick, e.by.some(yours)];
    const list = marks.get(k);
    if (list) list.push(mark);
    else marks.set(k, [mark]);
  }
  const viewers = (i: Item): boolean => {
    const spawn = log.findLast((e) => e.t === 'spawned' && e.key.split('@')[0] === i.subject);
    return (spawn?.t === 'spawned' && yours(spawn.by)) || (whyHead(world, log, i.subject)?.by ?? []).some(yours);
  };
  const mine = new Map(items.map((i) => [i, viewers(i)]));
  return items.sort((x, y) => Number(mine.get(y)) - Number(mine.get(x)) || y.since - x.since || byKey(x, y));
}

/**
 * The one status line. `log` holds this run's events (since the last reset). A press refused this tick fills
 * it (and why). Otherwise it names every item in flight, joined by `; `: first each gate where items
 * wait for you (`waiting for you at <gate> · <prompt> (#101, #102)`, in Route's order), then the other items in
 * statusOrder (the viewer's own, then the newest change, then the key), each with the first of: its version rose
 * this tick (and the claims revoked), it ended this tick, its timer runs (`k of n`), moving, a guard term that held it opened this tick (`may leave …
 * next tick`), held (and by what: world.ts blockers), parked. An item
 * that rests (amberOf, R15) is not named among them. At most PARTS_MAX parts, then `+n more`. With none: the last
 * ending, each wait that counts, each item that rests where it moved to (`#1 rests at B until gate is on`; one
 * resting where it started is as at start), then, after ` · `, the facts that differ from the baseline (`on: x ·
 * off: y`), else `all as at start`; with no fact on at the start, `nothing on` and what to press. Names are a
 * Theme's `words` first.
 */
export function statusText(
  world: WorldShape,
  log: readonly WorldEvent[] = [],
  words: Readonly<Record<string, string>> = {},
  { counts, base }: Facts = factsOf(world),
): string {
  const label = labelIn(world, words);
  const thisTick = log.filter((e) => e.tick === world.tick);
  const refused = thisTick.find((e) => e.t === 'refused');
  if (refused?.t === 'refused') return `${label(refused.wish.target)} refused: ${refused.reason}`;

  const revoked = new Map(thisTick.flatMap((e) => (e.t === 'revoked' ? [[e.subject, e] as const] : [])));
  const named = new Set<string>(revoked.keys());
  const parts: string[] = [];
  for (const gate of gatesOf(world)) {
    const here = turnAt(world, log, gate).filter((i) => !named.has(i.subject));
    if (here.length === 0) continue;
    for (const i of here) named.add(i.subject);
    const todo =
      world.nodes.find((n) => n.id === gate)?.prompt ??
      world.links
        .filter((l) => l.authority === gate)
        .map((l) => label(l.b))
        .join(' or ');
    parts.push(`waiting for you at ${label(gate)} · ${todo} (${here.map((i) => `#${i.subject}`).join(', ')})`);
  }

  const items = [...world.items].sort(byKey);
  const resting: Item[] = [];
  for (const i of statusOrder(world, log)) {
    const r = revoked.get(i.subject);
    if (r) {
      const what = [...new Set(r.claims.map((c) => label(c.slice(0, c.indexOf('(')))))];
      const now = `#${i.subject} is now @${i.version}`;
      parts.push(what.length ? `${now} · revoked: ${what.join(', ')}` : now);
      continue;
    }
    if (named.has(i.subject) || (i.ending && i.since !== world.tick)) continue;
    const amber = amberOf(world, i, base);
    const held = heldBy(world, i);
    if (i.ending) parts.push(`#${i.subject} reached ${label(i.at)} ${i.ending === 'win' ? '✓' : '✕'}`);
    else if (i.waitUntil !== undefined && world.tick < i.waitUntil) {
      const delay = world.nodes.find((n) => n.id === i.at)?.params?.delay as number;
      parts.push(`#${i.subject} in ${label(i.at)} (${world.tick - i.since + 1} of ${delay})`);
    } else if (i.arrive !== undefined) {
      const link = world.links.find((l) => l.id === i.at) as Link;
      parts.push(`#${i.subject} moving ${label(link.a)} → ${label(link.b)}`);
    } else if (amber.length === 0) {
      resting.push(i); // R15: resting is not waiting, so it is named only when nothing else is
    } else if (amber.some((b) => b.t === 'none')) {
      parts.push(`#${i.subject} is stuck at ${label(i.at)}: no way out`);
    } else if (held.length) {
      const h = heldWords(world, i, held, label, base);
      parts.push(
        h.next
          ? `#${i.subject} ${leaveWords(h.words, label(i.at))}`
          : `#${i.subject} waits at ${label(i.at)} until ${h.words.join(' or ')}`,
      );
    } else parts.push(`#${i.subject} at ${label(i.at)}`);
  }
  if (parts.length > PARTS_MAX) return [...parts.slice(0, PARTS_MAX), `+${parts.length - PARTS_MAX} more`].join('; ');
  if (parts.length) return parts.join('; ');

  const ended = items.filter((i) => i.ending).sort((x, y) => y.since - x.since)[0];
  if (ended && resting.length === 0)
    return `#${ended.subject} reached ${label(ended.at)} ${ended.ending === 'win' ? '✓' : '✕'}`;
  // A wait that counts is what the world waits for (the toleration running down): it comes first.
  const counting = Object.entries(counts)
    .filter(([id]) => world.nodes.find((n) => n.id === id)?.behaviour === 'wait')
    .map(([id, [k, n]]) => `${label(id)} ${k} of ${n} ticks`);
  if (counting.length > PARTS_MAX)
    return [...counting.slice(0, PARTS_MAX), `+${counting.length - PARTS_MAX} more`].join('; ');
  if (counting.length) return counting.join('; ');
  const rests = resting
    .filter((i) => i.since > 0)
    .map((i) => {
      // A resting item has no armed term (amberOf), so heldWords says `until`, as the card does.
      const held = heldWords(world, i, heldBy(world, i), label, base).words;
      return `#${i.subject} rests at ${label(i.at)}${held.length ? ` until ${held.join(' or ')}` : ''}`;
    });
  const rested = rests.length > PARTS_MAX ? [...rests.slice(0, PARTS_MAX), `+${rests.length - PARTS_MAX} more`] : rests;
  // Only the facts that differ from the first world: a fact that holds as it did at the start is not news. They
  // follow the resting items, as the reason they rest where they do.
  const holds = (id: string): boolean => world.claims.some((c) => c.node === id);
  const on = world.nodes.filter((n) => holds(n.id) && !base.has(n.id)).map((n) => label(n.id));
  const off = world.nodes.filter((n) => !holds(n.id) && base.has(n.id)).map((n) => label(n.id));
  const diff = [...(on.length ? [`on: ${on.join(', ')}`] : []), ...(off.length ? [`off: ${off.join(', ')}`] : [])];
  if (rested.length || diff.length) return [...(rested.length ? [rested.join('; ')] : []), ...diff].join(' · ');
  if (base.size > 0) return 'all as at start';
  const press = world.nodes.find((n) => n.behaviour === 'press');
  if (press?.form === 'Thing') return `no item yet · press ${label(press.id)}`;
  return press ? `nothing on · press ${label(press.id)}` : 'nothing on';
}
/** Reading order: flow order from the nodes no flow enters (breadth first, links in order), then the rest. */
function readingOrder(world: WorldShape): string[] {
  const flows = world.links.filter((l) => l.kind === 'flow');
  const out: string[] = [];
  const queue = world.nodes.filter((n) => flows.some((l) => l.a === n.id) && !flows.some((l) => l.b === n.id));
  const seen = new Set<string>();
  for (let q = queue.map((n) => n.id); q.length > 0; ) {
    const id = q.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    q.push(...flows.filter((l) => l.a === id).map((l) => l.b));
  }
  for (const n of world.nodes) if (!seen.has(n.id)) out.push(n.id);
  return out;
}

const WORD: Readonly<Record<NodeState, string>> = {
  idle: 'idle',
  held: 'on',
  waiting: 'waiting',
  yourTurn: 'your turn',
  win: 'done',
  fail: 'failed',
};

/**
 * The view model of `world` after the events in `log` (this run's), at `frac` (0..1) inside the
 * tick, with item `focus` (a subject) chosen on the page, and a Theme's `words` (an id or a state name -> the text
 * shown). Pure: the same input gives the same output, whatever the order of `world.items`.
 */
export function present(
  world: WorldShape,
  log: readonly WorldEvent[],
  clock: { frac: number; mode?: 'play' | 'build'; focus?: string; words?: Readonly<Record<string, string>> },
): ViewModel {
  const words = clock.words ?? {};
  const label = labelIn(world, words);
  const facts = factsOf(world);
  const { counts, live } = facts;
  const states = nodeStates(world, log, facts);
  const scope = scopeOf(world);

  const nodes = readingOrder(world).map((id): NodeView => {
    const n = world.nodes.find((x) => x.id === id) as WorldShape['nodes'][number];
    const state = states[id];
    const count = counts[id];
    const presses = world.links.filter((l) => l.kind === 'wish' && l.a === id).map((l) => label(l.b));
    const gate = n.behaviour === 'any' || n.behaviour === 'all';
    const need = needOf(world, n);
    const sw = switchable(world, id, scope);
    const on = world.claims.some((c) => c.node === id);
    // A clock holds on its pulse tick alone (world.ts step: t % period === phase), so `idle` would read as off.
    const [every, phase] = [n.params?.period as number, n.params?.phase as number];
    const pulse =
      n.behaviour === 'clock'
        ? { every, next: world.tick + 1 + ((((phase - world.tick - 1) % every) + every) % every) }
        : undefined;
    const key = gate ? gateKey(world, id, scope, live) : '';
    const inputs = gate
      ? world.links
          .filter((l) => l.kind === 'cause' && l.b === id)
          .map((l) => ({
            id: l.a,
            link: l.id,
            label: label(l.a),
            on: holding(world, l.a, key) !== undefined,
            not: l.not === true,
          }))
      : undefined;
    let detail: string;
    if (sw) detail = '';
    else if (pulse) detail = `${on ? 'on, ' : ''}pulses every ${pulse.every} ticks, next at tick ${pulse.next}`;
    else if (presses.length) detail = `presses ${presses.join(' or ')}`;
    else {
      const here = drawItems(world, 0)
        .filter((d) => d.node === id)
        .sort((x, y) => (x.stack ?? 0) - (y.stack ?? 0))
        .map((d) => d.key);
      const keys =
        state === 'held'
          ? world.claims.filter((c) => c.node === id && c.key !== '').map((c) => chip(c.key))
          : here.map(chip);
      // `fix rounds: 1 of 3` (idle with a count), `worker builds: waiting #101, 2 of 4`, `PR open: your turn #101`.
      // An item at rest (R15) leaves its place idle; the caption says it rests there.
      const word = state === 'idle' && here.length ? 'at rest' : (words[state] ?? WORD[state]);
      const head = [state === 'idle' && count && !here.length ? '' : word, ...[...new Set(keys)].sort()].filter(
        Boolean,
      );
      const at = world.items.filter((i) => i.at === id);
      // As the status line words each item (heldWords): `until …` for the held ones, `may leave next tick: …` for
      // the ones a term let go this tick, named when they are not all the items here.
      const held =
        state === 'waiting' ? at.map((i) => ({ i, ...heldWords(world, i, heldBy(world, i), label, facts.base) })) : [];
      const said = (next: boolean): string[] => [...new Set(held.flatMap((h) => (h.next === next ? h.words : [])))];
      const [until, next] = [said(false), said(true)];
      const leaving = held.filter((h) => h.next);
      const who = leaving.length < held.length ? `${leaving.map((h) => chip(keyOf(h.i))).join(' ')} ` : '';
      const tail = [
        ...(count ? [`${count[0]} of ${count[1]}${gate ? ` (needs ${need})` : ''}`] : []),
        ...(until.length ? [`until ${until.join(' or ')}`] : []),
        ...(next.length ? [`${who}${leaveWords(next)}`] : []),
      ];
      detail = [head.join(' '), ...tail].filter(Boolean).join(', ');
    }
    const gloss = words[GLOSS_KEY(id)];
    return {
      id,
      label: label(id),
      state,
      ...(gloss !== undefined && { gloss }),
      ...(count && { count: `${count[0]}/${count[1]}` }),
      ...(gate && { need: `≥${need}`, needs: need, inputs }),
      ...(pulse && { pulse }),
      ...(sw && { switch: { on } }),
      caption: `${label(id)}: ${sw ? `switch ${on ? 'on' : 'off'}` : detail}`,
      detail,
    };
  });

  const items = drawItems(world, clock.frac)
    .sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0))
    .map((d) => ({ ...d, parked: d.link === undefined, focused: d.chip === `#${clock.focus}` }));

  const buttons = world.links
    .filter((l) => l.kind === 'wish')
    .map((l): ButtonView => {
      // A gated press acts on the focused item when it is parked there, else on the first item that waits
      // for you, else on the first in Route's order; with nothing there it would be refused.
      const bare: Wish = { target: l.b, actor: l.a };
      const here = l.authority === undefined ? [] : parkedAt(world, l.authority);
      const yours = l.authority === undefined ? [] : turnAt(world, log, l.authority);
      const item = here.find((i) => i.subject === clock.focus) ?? yours[0] ?? here[0];
      const p: Wish | null = l.authority === undefined ? bare : item ? { ...bare, key: keyOf(item) } : null;
      const turn = yours.some((i) => p?.key === keyOf(i));
      return {
        id: l.id,
        label: `press ${label(l.b)}${p?.key ? ` ${chip(p.key)}` : ''}`,
        wish: p ?? { target: l.b, actor: l.a },
        armed: p !== null,
        turn,
        ...(!p && { why: `nothing is at ${label(l.authority as string)}` }),
      };
    });

  const order: Record<string, number> = {};
  for (const n of world.nodes) {
    const outs = world.links.filter((l) => l.kind === 'flow' && l.a === n.id);
    if (outs.filter((l) => l.when !== undefined).length < 2) continue;
    outs.forEach((l, i) => {
      order[l.id] = i + 1;
    });
  }

  return {
    mode: clock.mode ?? 'play',
    tick: world.tick,
    nodes,
    items,
    buttons,
    status: statusText(world, log, words, facts),
    fill: waitFill(world, counts),
    order,
    change: world.tick > 0 && log.some((e) => e.tick === world.tick && e.t !== 'refused'),
  };
}

/** A story file (scenarios/<preset>/*.json): presses with ticks in, event lines and why-chains out. */
export interface Scenario {
  /** The row of the preset's tick table this file is, in its words. */
  row: string;
  /** A caveat on the row: where the model is a shortcut of the real system. Read by people only. */
  note?: string;
  preset: string;
  ticks: number;
  /** `at`: the tick the press is made during; the next step ingests it (a `set` is an owner switch). */
  presses: (Wish & { at: number })[];
  events: string[];
  /** tick -> subject -> whyChain's lines at the end of that tick. */
  why?: Record<string, Record<string, string[]>>;
}

/**
 * Plays a story's presses on its preset; returns what a story file holds (every event as its line, and the
 * why-chains it asks for), plus every world and each step's events (`logs[t]`: the events of the step that made
 * `worlds[t + 1]`).
 */
export function play(s: Pick<Scenario, 'preset' | 'ticks' | 'presses' | 'why'>): {
  worlds: WorldShape[];
  logs: WorldEvent[][];
  events: string[];
  why: Record<string, Record<string, string[]>>;
} {
  let world = WORLD_PRESETS[s.preset];
  const worlds = [world];
  const logs: WorldEvent[][] = [];
  const log: WorldEvent[] = [];
  const why: Record<string, Record<string, string[]>> = {};
  for (let t = 0; t < s.ticks; t++) {
    const r = step(
      world,
      s.presses.filter((p) => p.at === t).map(({ at, ...wish }) => wish),
    );
    world = r.world;
    worlds.push(world);
    logs.push(r.events);
    log.push(...r.events);
    const want = s.why?.[world.tick];
    if (want) {
      why[world.tick] = Object.fromEntries(
        Object.keys(want).map((subject) => [subject, whyChain(world, log, subject).map((w) => w.line)]),
      );
    }
  }
  return { worlds, logs, events: log.map(eventLine), why };
}

/**
 * One step of a why-chain (R14). The first step is the item: `node` its place, `key` its key, `tick` its
 * since, `by` the terms the walk starts from. Every later step is a told node's claim: `tick` is its last
 * switch at or before the tick that mattered (0: it holds from the first world), or that tick when it never
 * switched, and `by` names the inputs the walk follows next. `line` is the step as text, ids not labels.
 */
export interface WhyStep {
  node: string;
  key: string;
  tick: number;
  by: Ref[];
  line: string;
  /** A claim step: it went on or off (on at 0: it holds from the first world). */
  on?: boolean;
  /** The first step of a parked item: its blockers (world.ts). */
  blockers?: Blocker[];
  /** The first step of an item that moved: its last departure (the flow, the tick, the terms read). */
  departed?: { link: string; tick: number; via: string[]; past: string[] };
  /** A node that never switched: each input that kept it off (`not`: a NOT input that holds, or a wait's NOT input off too briefly; a short wait's run). */
  missing?: { ref: Ref; not: boolean; held?: number; delay?: number }[];
}

/**
 * Why `subject`'s item is where it is (R14), read from the world and the log of every step since the first
 * world. A parked item: `#S waits at X since s for b1, b2`, its blockers as of the last Route. Otherwise:
 * `#S at X since s, from Y at d via t1 past u1`, from its last departure. Then claimChain from its terms (via,
 * then past, then the blockers). Empty for a subject with no item.
 */
export function whyChain(world: WorldShape, log: readonly WorldEvent[], subject: string): WhyStep[] {
  const head = whyHead(world, log, subject);
  return head ? [head, ...claimChain(world, log, ...head.by)] : [];
}

/** whyChain's first step: the item where it is, and in `by` the terms the walk starts from. */
function whyHead(world: WorldShape, log: readonly WorldEvent[], subject: string): WhyStep | undefined {
  const item = world.items.find((i) => i.subject === subject);
  if (!item) return undefined;
  const key = keyOf(item);
  const scope = scopeOf(world);
  const claimKey = (node: string, k: string): string => (scope[node] === 'world' ? '' : k);
  const subjectOf = (k: string): string => k.split('@')[0];
  const termText = (node: string, not: boolean): string => `${not ? 'not ' : ''}${node}`;
  const termRef = (term: string, k: string, tick: number): Ref => {
    const node = term.replace(/^!/, '');
    return { node, key: claimKey(node, k), tick };
  };

  const steps: WhyStep[] = [];
  let walk: Ref[];
  const parked = parkedOrder(world).includes(item);
  if (parked) {
    const bs = blockers(world, item);
    const words = bs.map((b) => blockerText(b, (id) => id));
    walk = bs.flatMap((b) => (b.t === 'term' ? [termRef(b.node, key, world.tick - 1)] : []));
    steps.push({
      node: item.at,
      key,
      tick: item.since,
      by: walk,
      line: `#${subject} waits at ${item.at} since ${item.since}${words.length ? ` for ${words.join(', ')}` : ''}`,
      blockers: bs,
    });
  } else {
    let line = `#${subject} at ${item.at} since ${item.since}`;
    let departed: WhyStep['departed'];
    walk = [];
    const d = log.findLast((e) => e.t === 'departed' && subjectOf(e.key) === subject) as
      | Extract<WorldEvent, { t: 'departed' }>
      | undefined;
    const link = d && world.links.find((l) => l.id === d.link);
    if (d && link) {
      // A bump raised the version as it departed; its terms were read with the key it had before.
      const v = Number(d.key.split('@')[1]);
      const read = link.bump ? `${subject}@${v - 1}` : d.key;
      const terms = (ts: string[]): string =>
        ts.map((x) => termText(x.replace(/^!/, ''), x.startsWith('!'))).join(', ');
      line += `, from ${link.a} at ${d.tick}`;
      if (d.via.length) line += ` via ${terms(d.via)}`;
      if (d.past.length) line += ` past ${terms(d.past)}`;
      walk = [...d.via, ...d.past].map((x) => termRef(x, read, d.tick - 1));
      departed = { link: link.id, tick: d.tick, via: d.via, past: d.past };
    }
    steps.push({ node: item.at, key, tick: item.since, by: walk, line, ...(departed && { departed }) });
  }

  return steps[0];
}

/**
 * The claim walk (R14), the one owner of "why does this claim hold or not": from each entry, a depth-first walk
 * over the claims, each node(key) once, as its last claim event at or before the tick that mattered (`gate off at
 * 4 by alarm`), then each of its `by` refs at the ref's tick. A node that never switched prints `N never on: I1,
 * I2 off`, naming the inputs that read false the tick before (a NOT input that holds: `on`; a wait input held too
 * briefly, named only when every input reads lit and then only the shortest: `held h of d`, h counted to now in
 * a walk of the world now while nothing switched since, as countsOf counts it), and the walk goes on into them.
 * The walk stops at an actor, a place and `ended` (they are not told), and at a clock (it has no `by`). An entry is a told node with an optional key and tick: a world
 * node's key is always '' (any key given is dropped), the key defaults to '' and the tick to the world's.
 * The roots of a cascade are the leaf set of this walk: the steps whose `by` names no told node. There is never
 * one first root (two forges down into an `any` are both roots).
 * ponytail: an item placed in the first world and never moved since is read from the world; a log that starts
 * later than the first world reads its missing past as the baseline.
 */
export function claimChain(
  world: WorldShape,
  log: readonly WorldEvent[],
  ...entries: { node: string; key?: string; tick?: number }[]
): WhyStep[] {
  const scope = scopeOf(world);
  const byId = new Map(world.nodes.map((n) => [n.id, n]));
  const base = baseOf(world);
  const claimKey = (node: string, k: string): string => (scope[node] === 'world' ? '' : k);
  const lastClaim = (node: string, k: string, m: number) =>
    log.findLast((e) => e.t === 'claim' && e.node === node && e.key === k && e.tick <= m) as
      | Extract<WorldEvent, { t: 'claim' }>
      | undefined;
  /** The tick `node(k)` went on, if it holds at the end of tick m. */
  const sinceAt = (node: string, k: string, m: number): number | undefined => {
    const n = byId.get(node);
    if (n && told(n)) {
      const c = claimAt(log, base, node, claimKey(node, k), m);
      return c.on ? (c.at ?? 0) : undefined;
    }
    // A place holds k while k's item is parked there: its last move at or before m says where it is.
    const e = log.findLast((e) => 'key' in e && e.key === k && e.tick <= m && e.t !== 'claim');
    if (e) return (e.t === 'spawned' || e.t === 'arrived') && e.at === node ? e.tick : undefined;
    const it = world.items.find((i) => keyOf(i) === k);
    return it && !log.some((e) => 'key' in e && e.key === k) && it.at === node ? it.since : undefined;
  };

  const steps: WhyStep[] = [];
  const seen = new Set<string>();
  const visit = (r: Ref): void => {
    const n = byId.get(r.node);
    if (!n || !told(n) || seen.has(`${r.node}|${r.key}`)) return;
    seen.add(`${r.node}|${r.key}`);
    const name = `${r.node}${r.key !== '' ? `(${r.key})` : ''}`;
    const e = lastClaim(r.node, r.key, r.tick);
    if (e) {
      const by = e.by.length ? ` by ${e.by.map((b) => refText(b, e.tick, e.key)).join(', ')}` : '';
      steps.push({
        node: r.node,
        key: r.key,
        tick: e.tick,
        by: e.by,
        line: `${name} ${e.on ? 'on' : 'off'} at ${e.tick}${by}`,
        on: e.on,
      });
      for (const b of e.by) visit(b);
      return;
    }
    if (sinceAt(r.node, r.key, r.tick) !== undefined) {
      steps.push({ node: r.node, key: r.key, tick: 0, by: [], line: `${name} on at 0`, on: true });
      return;
    }
    // Never switched: name the inputs that read false at the tick before (a wait's: not held long enough, read by
    // world.ts litFor over the input as the log has it at a tick: its claim since it went on, or a NOT input's fall).
    const m = r.tick - 1;
    const asAt = (l: Link, tick: number): Parameters<typeof litFor>[0] => {
      const k = claimKey(l.a, r.key);
      const since = sinceAt(l.a, r.key, tick);
      const fell = l.not && since === undefined ? lastClaim(l.a, k, tick)?.tick : undefined;
      return {
        nodes: world.nodes,
        items: [],
        tick,
        claims: since === undefined ? [] : [{ node: l.a, key: k, since }],
        mem: fell === undefined ? {} : { [`off/${l.a}`]: fell },
      };
    };
    /**
     * A wait input's held ticks: whether it was too brief is read at m (what the wait read). The count shown is the
     * one at m, or, for a walk of the world as it is now (r.tick >= world.tick - 1), the count to now while neither
     * the input nor the wait has switched since: the count the label shows (countsOf).
     */
    const heldOf = (l: Link): [brief: number, shown: number] => {
      const then = asAt(l, m);
      const now = asAt(l, world.tick);
      const live =
        r.tick >= world.tick - 1 &&
        lastClaim(r.node, r.key, world.tick) === undefined &&
        JSON.stringify([then.claims, then.mem]) === JSON.stringify([now.claims, now.mem]);
      return [litFor(then, l, r.key), litFor(live ? now : then, l, r.key)];
    };
    const off: string[] = [];
    const on: string[] = [];
    const short: string[] = [];
    const by: Ref[] = [];
    const missing: NonNullable<WhyStep['missing']> = [];
    const ins = world.links.filter((l) => l.kind === 'cause' && l.b === r.node);
    const unlit = (l: Link): boolean => (sinceAt(l.a, r.key, m) !== undefined) === (l.not === true);
    const delay = n.params?.delay ?? 1;
    const held = new Map(n.behaviour === 'wait' ? ins.map((l) => [l, heldOf(l)] as const) : []);
    // What blocks a wait: an input that does not read lit; else the input lit the shortest, while under the delay.
    const shortest = Math.min(...ins.map((l) => held.get(l)?.[0] ?? Number.POSITIVE_INFINITY));
    const anyUnlit = ins.some(unlit);
    for (const l of ins) {
      const ref = { node: l.a, key: claimKey(l.a, r.key), tick: m };
      const text = refText(ref, m + 1, r.key);
      const [brief, shown] = held.get(l) ?? [Number.POSITIVE_INFINITY, 0];
      if (unlit(l)) {
        (l.not ? on : off).push(text);
        missing.push({ ref, not: l.not === true });
      } else if (!anyUnlit && brief < delay && brief === shortest) {
        const h = Math.min(shown, delay);
        short.push(`${l.not ? 'not ' : ''}${text} held ${h} of ${delay}`);
        missing.push({ ref, not: l.not === true, held: h, delay });
      } else continue;
      by.push(ref);
    }
    const why = [off.length ? `${off.join(', ')} off` : '', on.length ? `${on.join(', ')} on` : '', ...short];
    const text = why.filter((w) => w !== '').join(', ');
    steps.push({
      node: r.node,
      key: r.key,
      tick: r.tick,
      by,
      line: `${name} never on${text ? `: ${text}` : ''}`,
      missing,
    });
    for (const b of by) visit(b);
  };
  for (const e of entries) visit({ node: e.node, key: claimKey(e.node, e.key ?? ''), tick: e.tick ?? world.tick });
  return steps;
}

/**
 * Which claims could ever switch for `key` (R17): `on` holds the told nodes some future (any wishes, any switches)
 * can make hold, `off` those it can make not hold. A fact also holds when the node is in that state now. The least
 * fixpoint over the cause graph; each pass only adds facts, so at most 2 x nodes passes. `at`: where the item is (a
 * gated button can be pressed at a place it can still reach along flows). Every told behaviour has a branch
 * (state.test.ts fails on a behaviour without one).
 */
function reach(world: WorldShape, key: string, at: string, scope: Record<string, Scope>): ReachSets {
  const told_ = world.nodes.filter(told);
  const on = new Set<string>();
  const off = new Set<string>();
  for (const n of told_) (holding(world, n.id, scope[n.id] === 'world' ? '' : key) ? on : off).add(n.id);
  const ahead = new Set([at]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const l of world.links)
      if (l.kind === 'flow' && ahead.has(l.a) && !ahead.has(l.b)) {
        ahead.add(l.b);
        grew = true;
      }
  }
  const byId = new Map(world.nodes.map((n) => [n.id, n]));
  /** A cause input can read lit (or unlit): a place always can (items come and go). */
  const can = (l: Link, lit_: boolean): boolean => {
    const a = byId.get(l.a) as WorldShape['nodes'][number];
    return !told(a) || (lit_ !== (l.not === true) ? on : off).has(a.id);
  };
  for (let grew = true; grew; ) {
    const size = on.size + off.size;
    for (const n of told_) {
      const ins = world.links.filter((l) => l.kind === 'cause' && l.b === n.id);
      const lits = ins.filter((l) => can(l, true)).length;
      const unlits = ins.filter((l) => can(l, false)).length;
      let canOn: boolean;
      let canOff: boolean;
      switch (n.behaviour) {
        case 'state':
          canOn = scope[n.id] === 'world' || lits > 0;
          canOff = scope[n.id] === 'world';
          break;
        case 'press':
          canOn = world.links.some(
            (l) => l.kind === 'wish' && l.b === n.id && (l.authority === undefined || ahead.has(l.authority)),
          );
          canOff = true;
          break;
        case 'clock':
          canOn = true;
          canOff = true;
          break;
        case 'any':
        case 'all': {
          const need = needOf(world, n);
          canOn = ins.length > 0 && lits >= need;
          canOff = unlits >= ins.length - need + 1;
          break;
        }
        case 'wait':
          canOn = ins.length > 0 && lits === ins.length;
          canOff = unlits > 0;
          break;
        case 'count':
          canOn = lits > 0;
          canOff = false;
          break;
        default:
          throw new Error(`reach: no branch for behaviour ${n.behaviour}`);
      }
      if (canOn) on.add(n.id);
      if (canOff) off.add(n.id);
    }
    grew = on.size + off.size > size;
  }
  return { on, off };
}
type ReachSets = { on: Set<string>; off: Set<string> };

/**
 * A parked item could ever leave (R17; the card's "can never leave" is its negation): its timer runs, or one of its
 * ways out could open: each term could switch to open (reach) and its target has room ever (roomEver). Behind a
 * Store head, the head could leave too. Room now is world.ts blockers' (the room the last Route left).
 * ponytail: each term is judged on its own, so a way that needs both `x` and `!x` reads as could-open; the upgrade
 * is a joint check per way, if a preset ever builds one.
 */
function canLeave(world: WorldShape, item: Item): boolean {
  if (item.waitUntil !== undefined && item.waitUntil > world.tick) return true;
  const scope = scopeOf(world);
  const r = reach(world, keyOf(item), item.at, scope);
  const opens = (terms: { node: string; not: boolean }[], drain: boolean): boolean =>
    terms.every((t) => (drain && scope[t.node] !== 'world') || (t.not ? r.off : r.on).has(t.node));
  /**
   * Room ever: room now, or a drain whose guard could open (its world terms by reach; an item-scope term on another
   * item's way is read as able to open). ponytail: a drain's item terms are not walked per key.
   */
  const roomEver = (id: string): boolean => {
    const cap = world.nodes.find((n) => n.id === id)?.params?.capacity;
    return (
      cap === undefined ||
      occupancy(world, id) < cap ||
      world.links.some((l) => l.kind === 'flow' && l.a === id && opens(ruleOf(l), true))
    );
  };
  const open = waysOut(world, item).some((l) => roomEver(l.b) && opens(ruleOf(l), false));
  if (!open || world.nodes.find((n) => n.id === item.at)?.form !== 'Store') return open;
  const head = headOf(world, item.at) as Item;
  return head === item || canLeave(world, head);
}

/**
 * The card's why-chain in plain words (R14): labels, not ids (a Theme's `words` first); each tick once, with its
 * unit; a closed or open guard term as `X was on` / `X was off`, never `not x`; a ref's own tick is not printed,
 * since its line follows; a claim that switched through a NOT link says what each told input did (`because X went
 * off`), never `because of X`. `links`: the flows and cause links the chain walked, for "why" to light on the map.
 * For a subject, the item card (whyChain's steps): a parked item that can never leave says so (canLeave, read
 * here only, on demand). For a claim entry (`{node, key?, tick?}`, "why is B harmed", or not), claimChain's steps.
 * Empty for a subject with no item.
 */
export function whyCard(
  world: WorldShape,
  log: readonly WorldEvent[],
  what: string | { node: string; key?: string; tick?: number },
  words: Readonly<Record<string, string>> = {},
): { lines: string[]; links: string[] } {
  const subject = typeof what === 'string' ? what : '';
  const steps = typeof what === 'string' ? whyChain(world, log, what) : claimChain(world, log, what);
  const item = typeof what === 'string' ? world.items.find((i) => i.subject === what) : undefined;
  if ((typeof what === 'string' && !item) || steps.length === 0) return { lines: [], links: [] };
  const name = labelIn(world, words);
  const byId = new Map(world.nodes.map((n) => [n.id, n]));
  const base = baseOf(world);
  /** Another item's key; this card's item (any version: `@2` is not explained here) goes unsaid. */
  const whose = (k: string): string => (k === '' || k.split('@')[0] === subject ? '' : ` for ${chip(k)}`);
  const scope = scopeOf(world);
  /** A guard term as it was read at the departure (its ref in the first step): a When of one NOT link as its input. */
  const was = (x: string, open: boolean): string => {
    const node = x.replace(/^!/, '');
    const on = open !== x.startsWith('!');
    const r = first?.by.find((r) => r.node === node);
    const s = r && notInput(world, node, (id) => claimAt(log, base, id, scope[id] === 'world' ? '' : r.key, r.tick).on);
    return s === undefined ? `${name(node)} was ${on ? 'on' : 'off'}` : `${name(s)} was ${on ? 'off' : 'on'}`;
  };
  const links = new Set<string>();
  const lines: string[] = [];
  // A claim entry has no item head: every step is a claim.
  const first = item && steps[0];
  let rest = item ? steps.slice(1) : steps;
  const tick = (t: number): string => `tick ${t}`;

  if (item && first?.blockers) {
    const bs = first.blockers;
    for (const l of waysOut(world, item)) links.add(l.id);
    const amber = amberOf(world, item);
    const h = heldWords(
      world,
      item,
      bs.filter((b) => b.t !== 'none'),
      name,
      base,
    );
    // The claim lines explain the terms the head names, as of the tick it reads them: an opened term now (`went on
    // at` this tick), a closed one at the last Route (whyChain's walk, which also walks the terms already open).
    const at = h.next ? world.tick : world.tick - 1;
    rest = claimChain(
      world,
      log,
      ...h.terms.flatMap((b) => (b.t === 'term' ? [{ node: b.node, key: keyOf(item), tick: at }] : [])),
    );
    const stuck = amber.some((b) => b.t === 'none');
    const how = stuck ? 'is stuck' : amber.length > 0 ? 'waits' : 'rests';
    const until = h.next ? `, ${leaveWords(h.words)}` : `, until ${h.words.join(', or ')}`;
    lines.push(
      `#${subject} ${how} at ${name(item.at)} since ${tick(item.since)}` +
        (stuck ? ': no way out' : h.words.length ? until : '') +
        // No way out says it already; a place no flow leaves is where an item stays (amberOf), not news.
        (bs.some((b) => b.t === 'none') || canLeave(world, item) ? '' : '; it can never leave'),
    );
  } else if (item && first) {
    const link = world.links.find((l) => l.id === item.at);
    const d = first.departed;
    const where = link
      ? `is on the way from ${name(link.a)} to ${name(link.b)} since ${tick(item.since)}`
      : `${item.ending ? 'reached' : 'is at'} ${name(item.at)} at ${tick(item.since)}`;
    let line = `#${subject} ${where}`;
    if (d) {
      links.add(d.link);
      const from = world.links.find((l) => l.id === d.link)?.a as string;
      if (!link) line += d.tick + 1 === item.since ? `, from ${name(from)}` : `, left ${name(from)} at ${tick(d.tick)}`;
      if (d.via.length) line += `: let through because ${d.via.map((x) => was(x, true)).join(' and ')}`;
      if (d.past.length) line += `; an earlier way was shut because ${d.past.map((x) => was(x, false)).join(' and ')}`;
    }
    lines.push(line);
  }

  /** A ref `r` that switched `at`, in words; an actor switched a state, and pressed anything else. */
  const refName = (r: Ref, at: string): string => {
    if (r.node === '') return 'its item ended';
    const state = byId.get(at)?.behaviour === 'state';
    if (r.node === OWNER) return state ? 'you switched it' : 'you pressed it';
    const n = byId.get(r.node);
    if (!n || (isActor(world, r.node) && !told(n))) return `${name(r.node)} ${state ? 'switched' : 'pressed'} it`;
    if (!told(n)) return `${r.key ? chip(r.key) : 'an item'} sat at ${name(r.node)}`;
    return `${name(r.node)}${whose(r.key)}`;
  };
  for (const st of rest) {
    for (const r of st.by) {
      const l = world.links.find((l) => l.kind === 'cause' && l.a === r.node && l.b === st.node);
      if (l) links.add(l.id);
    }
    const who = `${name(st.node)}${whose(st.key)}`;
    if (st.missing) {
      const parts = st.missing.map((m) =>
        m.held !== undefined
          ? `${name(m.ref.node)} ${m.not ? 'off' : 'held'} only ${m.held} of ${m.delay} ticks`
          : `${name(m.ref.node)}${whose(m.ref.key)} is ${m.not ? 'on' : 'off'}`,
      );
      lines.push(`${who} never went on${parts.length ? `: ${parts.join(', ')}` : ''}`);
    } else if (st.tick === 0 && st.by.length === 0) lines.push(`${who} is on from the start`);
    else {
      const causes = st.by.map((r) => refName(r, st.node));
      const actor = causes.length === 1 && /(switched|pressed) it$|ended$/.test(causes[0]);
      // Through a NOT link the input's own switch is the cause, so each told input says what it did.
      const not = st.by.some((r) =>
        world.links.some((l) => l.kind === 'cause' && l.a === r.node && l.b === st.node && l.not),
      );
      const did = (r: Ref, i: number): string => {
        const n = byId.get(r.node);
        if (!n || !told(n)) return causes[i];
        const c = claimAt(log, base, r.node, r.key, r.tick);
        return `${causes[i]} ${c.at === r.tick ? 'went' : 'was'} ${c.on ? 'on' : 'off'}`;
      };
      lines.push(
        `${who} went ${st.on ? 'on' : 'off'} at ${tick(st.tick)}${
          causes.length === 0
            ? ''
            : actor
              ? `: ${causes[0]}`
              : not
                ? `, because ${st.by.map(did).join(' and ')}`
                : `, because of ${causes.join(' and ')}`
        }`,
      );
    }
  }
  return { lines, links: [...links] };
}

/** What a status names: done well, still going, done badly, run out. */
export const STATUSES = ['ok', 'pending', 'failed', 'expired'] as const;
export type Status = (typeof STATUSES)[number];

/**
 * Marks beside a node's state: no data yet and old data (a host sets them per id from its feed, never in the log),
 * and `switch`, on a world state Thing the owner may switch.
 */
export const MARKS = ['unknown', 'stale', 'switch'] as const;
export type Mark = (typeof MARKS)[number];

/** The slots an item's key falls into: items in different slots are told apart by their look. */
export const KEY_SLOTS = ['slot1', 'slot2', 'slot3', 'slot4'] as const;
export type KeySlot = (typeof KEY_SLOTS)[number];
/** N, the number of identity slots: an item's `slot` is 0..SLOTS-1. */
export const SLOTS = KEY_SLOTS.length;

/**
 * An item's identity slot, 0..SLOTS-1: a fixed hash of its subject (h = h * 31 + code unit, unsigned 32-bit) mod
 * SLOTS. A key (`101@2`) gives its subject's slot, so every version keeps it, and every projector reads the same
 * number. Identity only: a projector picks the look (a shape, a pattern), never a status hue.
 */
export function slotOf(key: string): number {
  const at = key.lastIndexOf('@');
  const subject = at < 0 ? key : key.slice(0, at);
  let h = 0;
  for (let i = 0; i < subject.length; i++) h = (h * 31 + subject.charCodeAt(i)) >>> 0;
  return h % SLOTS;
}

/** A key's slot by name (KEY_SLOTS[slotOf(key)]), for a Theme's `key` looks. */
export const keySlot = (key: string): KeySlot => KEY_SLOTS[slotOf(key)];

/** One name's look: a hue (`#rrggbb`), a glyph and a shape, each the projector's own. */
export interface Look {
  hue?: string;
  glyph?: string;
  shape?: string;
}

export type LineTexture = 'solid' | 'dashed' | 'dotted';

/**
 * A projector's looks for every name this library exports. Ids are never renamed: `words` changes only the text
 * shown, and events, logs and why-chains keep the ids.
 */
export interface Theme {
  name: string;
  /** `#rrggbb`, behind the marks. */
  background: string;
  status: Record<Status, Look>;
  nodeState: Record<NodeState, Look>;
  form: Record<Form, Look>;
  /** `plain`: a node with no behaviour. */
  behaviour: Record<Behaviour | 'plain', Look>;
  mark: Record<Mark, Look>;
  link: Record<LinkKind, { texture: LineTexture; arrow: boolean }>;
  /** `#rrggbb` per key slot: an item's token and chip. */
  key: Record<KeySlot, string>;
  /** An id or an exported name -> its display text. */
  words?: Record<string, string>;
  /** A form, behaviour or id -> the projector's skin id. */
  skins?: Record<string, string>;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** The node states that may take a status hue: they say how the work goes, as a status does. */
const STATUS_LIKE: ReadonlySet<string> = new Set<NodeState>(['waiting', 'yourTurn', 'win', 'fail']);
/** Two hues closer than this (CIELAB ΔE) under simulated deuteranopia read as one. */
const DEUTAN_MIN = 10;
/** A hue closer to grey than this (CIELAB chroma) is a neutral: a glyph tells it apart, not its hue. */
const NEUTRAL_CHROMA = 10;

const linear = (hex: string): number[] =>
  [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
// Machado, Oliveira and Fernandes (2009), deuteranopia at severity 1, on linear RGB.
const DEUTAN = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];
const deutan = (rgb: number[]): number[] =>
  DEUTAN.map((row) => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])));
function lab([r, g, b]: number[]): number[] {
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const luminance = (hex: string): number => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * Every way `theme` breaks the rules, not only the first; [] when it keeps them all.
 * 1. Every name in every set has an entry, and no entry names something else.
 * 2. Hue for status only: a hue sits on a status, or on a status-like node state (waiting, yourTurn, win, fail) with
 *    a status's hue; every hue has a glyph.
 * 3. Deuteranopia: the status and key hues stay apart under simulated deuteranopia (a neutral status aside: its
 *    glyph tells it apart; a key is never let off), and each status hue has 3:1 contrast on the background.
 * 4. Each meaning shown once: glyphs are unique within a set, and no key hue is a status hue.
 * With `world`, every `words` and `skins` key names one of its ids or an exported name (a `words` key may also be
 * `gloss/<node id>`, that node's gloss); a value is never empty.
 */
export function checkTheme(theme: Theme, world?: WorldShape): string[] {
  const errors: string[] = [];
  const sets: [string, readonly string[], Record<string, unknown>][] = [
    ['status', STATUSES, theme.status],
    ['nodeState', NODE_STATES, theme.nodeState],
    ['form', FORMS, theme.form],
    ['behaviour', [...BEHAVIOURS, 'plain'], theme.behaviour],
    ['mark', MARKS, theme.mark],
    ['link', LINK_KINDS, theme.link],
    ['key', KEY_SLOTS, theme.key],
  ];
  for (const [set, names, entries] of sets) {
    for (const name of names) if (!(name in entries)) errors.push(`${set}.${name}: missing`);
    for (const name of Object.keys(entries).sort())
      if (!names.includes(name)) errors.push(`${set}.${name}: not a name`); // sorted, as Go does
  }

  const statusHues = STATUSES.map((s) => theme.status[s]?.hue).filter((h): h is string => !!h); // '' reads as absent, as in Go
  for (const [set, names, entries] of sets.slice(0, 5) as [string, readonly string[], Record<string, Look>][]) {
    const glyphs = new Map<string, string>();
    for (const name of names) {
      const look = entries[name];
      if (!look) continue;
      if (look.hue) {
        if (!HEX.test(look.hue)) errors.push(`${set}.${name}: hue ${look.hue} is not #rrggbb`);
        if (set !== 'status' && !(set === 'nodeState' && STATUS_LIKE.has(name) && statusHues.includes(look.hue)))
          errors.push(`${set}.${name}: a hue only on a status (or a status-like node state, with a status hue)`);
        if (!look.glyph) errors.push(`${set}.${name}: a hue needs a glyph`);
      }
      if (set === 'status' && !look.glyph && !look.hue) errors.push(`status.${name}: a status needs a glyph`);
      if (!look.glyph) continue;
      const other = glyphs.get(look.glyph);
      if (other) errors.push(`${set}.${name}: glyph ${look.glyph} is also ${other}'s`);
      glyphs.set(look.glyph, name);
    }
  }
  if (!HEX.test(theme.background)) errors.push(`background ${theme.background} is not #rrggbb`);
  for (const slot of KEY_SLOTS) {
    const hue = theme.key[slot];
    if (hue === undefined) continue;
    if (!HEX.test(hue)) errors.push(`key.${slot}: ${hue} is not #rrggbb`);
    else if (statusHues.includes(hue)) errors.push(`key.${slot}: ${hue} is a status hue`);
  }

  const hued: [string, string][] = [
    ...STATUSES.map((s): [string, string | undefined] => [`status.${s}`, theme.status[s]?.hue]),
    ...KEY_SLOTS.map((s): [string, string | undefined] => [`key.${s}`, theme.key[s]]),
  ].filter((x): x is [string, string] => x[1] !== undefined && HEX.test(x[1]));
  for (const [name, hue] of hued)
    if (name.startsWith('status.') && HEX.test(theme.background) && contrast(hue, theme.background) < 3)
      errors.push(`${name}: contrast under 3:1 on the background`);
  // Only a status may be a neutral (its glyph tells it apart); two grey keys would be one look.
  const seen = hued
    .filter(([name, hue]) => !name.startsWith('status.') || Math.hypot(...lab(linear(hue)).slice(1)) >= NEUTRAL_CHROMA)
    .map(([name, hue]) => [name, lab(deutan(linear(hue)))] as const);
  for (let i = 0; i < seen.length; i++)
    for (let j = i + 1; j < seen.length; j++) {
      const [a, la] = seen[i];
      const [b, lb] = seen[j];
      if (Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]) < DEUTAN_MIN)
        errors.push(`${a} and ${b}: one hue under deuteranopia`);
    }

  const names = new Set([...sets.flatMap(([, n]) => n), ...EVENT_KINDS]);
  const ids = world && new Set([...world.nodes.map((n) => n.id), ...world.links.map((l) => l.id)]);
  for (const [set, map] of [
    ['words', theme.words],
    ['skins', theme.skins],
  ] as const)
    for (const [key, word] of Object.entries(map ?? {})) {
      if (word.trim() === '') errors.push(`${set}.${key}: empty`);
      const gloss = set === 'words' && world?.nodes.some((n) => GLOSS_KEY(n.id) === key);
      if (ids && !ids.has(key) && !names.has(key) && !gloss) errors.push(`${set}.${key}: not an id or a name`);
    }
  return errors;
}
