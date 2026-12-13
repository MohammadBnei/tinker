// The tick core as TinyGo wasm (cmd/tinkerwasm, built by dev/wasm.sh into assets/tinker.wasm): the page's one door to
// the engine. In is a tagged binary value (the writer below; its reader is cmd/tinkerwasm/wire.go); Out is the canonical
// JSON the core writes, read with JSON.parse. The wire is not JSON-identical for -0, NaN/Infinity (refused) and toJSON
// (ignored); nothing in WorldShape or Wish carries them. Every job returns a code: 0 ok, 1 refused (Out is why), 2 panic (the
// engine is then dead: never a silent fallback). A page imports the file like the glbs:
//   import wasmUrl from './assets/tinker.wasm' with { type: 'file' };  const engine = await loadEngine(wasmUrl);

// The v5 world's types: the shapes ExportV5 and ExportEvents write and the wire reads (world.ts re-exports them).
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

/** The reserved actor that switches states; a node may take this id only as a plain Thing (the owner's mark). */
export const OWNER = 'owner';

/** A told node keeps its claims in `world.claims`: every When and every state Thing. */
export const told = (n: Node): boolean => n.form === 'When' || (n.form === 'Thing' && n.behaviour === 'state');

/** The routing rules a place may name, by name. */
export const ROUTES = ['first-fit', 'least-loaded'] as const;
export type Route = (typeof ROUTES)[number];

/** The closed set of a node's state in the view; a projector's theme gives each its look. */
export const NODE_STATES = ['idle', 'held', 'waiting', 'yourTurn', 'win', 'fail'] as const;
export type NodeState = (typeof NODE_STATES)[number];

/** One gate input: the node, its cause link, whether it holds now for the key the count reads, and whether it is a NOT. */
export interface InputView {
  id: string;
  link: string;
  label: string;
  on: boolean;
  not: boolean;
}

/** A node as the Go projector writes it (tick/present AppendView). Count is `k/n`; a gate has need, needs and inputs. */
export interface NodeView {
  id: string;
  label: string;
  state: NodeState;
  count?: string;
  need?: string;
  needs?: number;
  inputs?: InputView[];
  pulse?: { every: number; next: number };
  switch?: { on: boolean };
  /** The host's marks on the node (names from the theme's marks); the page sets none. */
  flags?: string[];
  caption: string;
  detail: string;
  gloss?: string;
}

/** An item as the view has it: `since` (the tick it arrived or departed) lets the page place it inside a tick. */
export interface ItemView {
  key: string;
  chip: string;
  slot: number;
  link?: string;
  node?: string;
  ending?: Outcome;
  stack?: number;
  parked: boolean;
  since: number;
}

export interface ButtonView {
  id: string;
  label: string;
  /** What a press sends now (a source press adds the page's key field). */
  wish: Wish;
  armed: boolean;
  turn: boolean;
  /** Not armed: why, in the words the refusal would use. */
  why?: string;
}

/** The view model as the Go projector writes it (tick/present AppendView). Fill is [k, n]: the page divides. */
export interface View {
  tick: number;
  nodes: NodeView[];
  items: ItemView[];
  buttons: ButtonView[];
  status: string;
  fill: Record<string, [number, number]>;
  order: Record<string, number>;
  change: boolean;
}

/** One token for the renderer: on a link at u (0..1), or parked at a node. */
export type ItemDraw = Omit<ItemView, 'since' | 'parked'> & { u: number };

/** What the page draws in one frame: the view with each item placed inside its tick and the focus marked. */
export interface ViewModel extends Omit<View, 'items' | 'fill'> {
  mode: 'play';
  items: (ItemDraw & { parked: boolean; focused: boolean })[];
  /** Each wait and timer's k/n, for its drain arc. */
  fill: Record<string, number>;
}

/** The view at `frac` (0..1) inside its tick, with `focus` (a subject) marked: the projector's part of the view. */
export function frame(v: View, frac: number, focus?: string): ViewModel {
  return {
    ...v,
    mode: 'play',
    items: v.items.map(({ since, ...i }) => ({
      ...i,
      u: i.link === undefined ? 0 : Math.min(1, Math.max(0, v.tick + frac - since)),
      focused: i.chip === `#${focus}`,
    })),
    fill: Object.fromEntries(Object.entries(v.fill).map(([id, [k, n]]) => [id, k / n])),
  };
}
/** A why card: its lines in plain words and the link ids it walked. */
export interface Card {
  lines: string[];
  links: string[];
}
/** What a why is asked of: an item's subject, or a node with an optional key and tick (absent: now). */
export type WhyEntry = { subject: string } | { node: string; key?: string; tick?: number };

export interface Engine {
  /** Load a v5 world; the world as the core holds it (canonical). Keeps its tick-0 items for reset, clears the log. */
  load(world: WorldShape): WorldShape;
  /** One tick on the wishes; this tick's events. */
  step(wishes: readonly Wish[]): WorldEvent[];
  world(): WorldShape;
  /** The theme's words (id or state name or "gloss/<id>" -> text), set once. */
  words(words: Readonly<Record<string, string>>): void;
  view(focus?: string): View;
  why(entry: WhyEntry): Card;
  /** Back to tick 0 with the loaded world's seed items. */
  reset(): WorldShape;
}

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  in(n: number): number;
  out(): number;
  outlen(): number;
  load(): number;
  step(): number;
  world(): number;
  words(): number;
  view(): number;
  why(): number;
  reset(): number;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** A JSON-shaped value as the In wire: 0 null, 1 false, 2 true, 3 f64, 4 string, 5 array, 6 object (counts u32, little-endian). */
export function wire(v: unknown): Uint8Array {
  let b = new DataView(new ArrayBuffer(1 << 12));
  let n = 0;
  const room = (k: number) => {
    if (n + k <= b.byteLength) return;
    const g = new Uint8Array(Math.max(2 * b.byteLength, n + k));
    g.set(new Uint8Array(b.buffer, 0, n));
    b = new DataView(g.buffer);
  };
  const u32 = (x: number) => {
    room(4);
    b.setUint32(n, x, true);
    n += 4;
  };
  const str = (s: string) => {
    const e = enc.encode(s);
    u32(e.length);
    room(e.length);
    new Uint8Array(b.buffer).set(e, n);
    n += e.length;
  };
  const put = (x: unknown) => {
    room(9);
    if (x === null || x === undefined) b.setUint8(n++, 0);
    else if (typeof x === 'boolean') b.setUint8(n++, x ? 2 : 1);
    else if (typeof x === 'number') {
      b.setUint8(n++, 3);
      b.setFloat64(n, x, true);
      n += 8;
    } else if (typeof x === 'string') {
      b.setUint8(n++, 4);
      str(x);
    } else if (Array.isArray(x)) {
      b.setUint8(n++, 5);
      u32(x.length);
      for (const e of x) put(e);
    } else {
      const o = Object.entries(x as object).filter(([, e]) => e !== undefined);
      b.setUint8(n++, 6);
      u32(o.length);
      for (const [k, e] of o) {
        str(k);
        put(e);
      }
    }
  };
  put(v);
  return new Uint8Array(b.buffer, 0, n);
}

/** The engine over a module's bytes (a test's, or loadEngine's fallback). */
export function engineFrom(bytes: BufferSource): Engine {
  const ex = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports as unknown as Exports;
  return start(ex);
}

/** Fetch and compile the module (streaming; from its bytes when the server's type is not wasm), then start it. */
export async function loadEngine(url: string): Promise<Engine> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`the engine (${url}): ${res.status}`);
  let inst: WebAssembly.Instance;
  try {
    inst = (await WebAssembly.instantiateStreaming(res.clone())).instance;
  } catch {
    inst = (await WebAssembly.instantiate(await res.arrayBuffer())).instance;
  }
  return start(inst.exports as unknown as Exports);
}

function start(ex: Exports): Engine {
  ex._initialize();
  let dead = false;
  // one job: In filled, the export run, Out copied before anything can grow the memory (a grown memory detaches views)
  const call = (job: 'load' | 'step' | 'world' | 'words' | 'view' | 'why' | 'reset', input?: Uint8Array): string => {
    if (dead) throw new Error('tinker engine is dead after a panic');
    const bytes = input ?? new Uint8Array(0);
    const at = ex.in(bytes.length); // in() may grow the memory, so the view is taken after it (a grown memory detaches the old buffer)
    new Uint8Array(ex.memory.buffer, at, bytes.length).set(bytes);
    const code = ex[job]();
    const text = dec.decode(new Uint8Array(ex.memory.buffer, ex.out(), ex.outlen()).slice());
    if (code === 2) dead = true;
    if (code !== 0) throw new Error(`tinker ${job}: ${text}`);
    return text;
  };
  const json = (job: Parameters<typeof call>[0], input?: unknown) =>
    JSON.parse(call(job, input === undefined ? undefined : wire(input)));
  return {
    load: (world) => json('load', world),
    step: (wishes) => json('step', wishes),
    world: () => json('world'),
    words: (words) => void call('words', wire(words)),
    view: (focus = '') => JSON.parse(call('view', enc.encode(focus))),
    why: (entry) => json('why', entry),
    reset: () => json('reset'),
  };
}
