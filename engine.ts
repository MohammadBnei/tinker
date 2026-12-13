// The tick core as TinyGo wasm (cmd/tinkerwasm, built by dev/wasm.sh into assets/tinker.wasm): the page's one door to
// the engine. In is a tagged binary value (the writer below; its reader is cmd/tinkerwasm/wire.go); Out is the canonical
// JSON the core writes, read with JSON.parse. The wire is not JSON-identical for -0, NaN/Infinity (refused) and toJSON
// (ignored); nothing in WorldShape or Wish carries them. Every job returns a code: 0 ok, 1 refused (Out is why), 2 panic (the
// engine is then dead: never a silent fallback). A page imports the file like the glbs:
//   import wasmUrl from './assets/tinker.wasm' with { type: 'file' };  const engine = await loadEngine(wasmUrl);

import type { Wish, WorldEvent, WorldShape } from './world';

/** The view model as the Go projector writes it (tick/present AppendView); items.ts types it when the page moves over. */
export type View = Record<string, unknown>;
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
