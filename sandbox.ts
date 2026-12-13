// The sandbox world: the Build model, its layout, the sim clock and the mode. Pure: no three.js
// and no DOM, so `tools.test.ts` can drive it under `bun test`.
//
// This is the one place the wishes are applied. The UI buttons and the agent tools both call these
// methods, so there is no second write path.

import { explain, HISTORY_MAX, type HistoryEntry, type HistoryGraph } from './history';
import { createLayoutAuthority, type LayoutAuthority } from './layout';
import { createModel, FORM_KIND, LINK_KINDS, type LinkKind, type Model, type Outcome, type Thing } from './model';
import { isPresetName, PRESETS, type PresetData, type PresetName } from './presets';
import { RULES, type Rule } from './rules';
import {
  createState,
  findCycles,
  isValidKey,
  onIds,
  onKeys,
  roseIds,
  type SimCell,
  type SimGraph,
  type SimState,
  step,
  waitingIds,
} from './sim';
import { FORM_OF, type Form, type SimInfo } from './style';

export type Mode = 'explore' | 'build';

export interface Storage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface LookThing {
  id: string;
  kind: string;
  form: Form;
  rule: Rule;
  label: string;
  x: number;
  z: number;
  on: boolean;
  mem: number;
  /** The non-'' keys the thing is on for, sorted. `[]` in an unkeyed world. */
  keys: string[];
  delay?: number;
  outcome?: Outcome;
}

export interface LookLink {
  id: string;
  a: string;
  b: string;
  kind: LinkKind;
  clear?: boolean;
  capacity?: number;
}

export interface LookResult {
  mode: Mode;
  tick: number;
  playing: boolean;
  things: LookThing[];
  links: LookLink[];
}

export interface Ok {
  ok: boolean;
}
export interface ErrorResult {
  error: string;
}

export interface Sandbox {
  readonly exploreModel: Model;
  readonly exploreLayout: LayoutAuthority;
  readonly buildModel: Model;
  readonly buildLayout: LayoutAuthority;
  mode(): Mode;
  playing(): boolean;
  tick(): number;
  frac(): number;
  setFrac(f: number): void;
  onChange(cb: () => void): void;

  setMode(mode: Mode): { mode: Mode };
  play(): { playing: boolean };
  pause(): { playing: boolean };
  /** Every thing off, counters at 0, the layout kept. */
  resetState(): Ok;
  advance(): void;
  stepTicks(n: number): { tick: number; on: string[] };
  press(id: string, key?: string): Ok | ErrorResult;
  simInfo(): SimInfo;
  /**
   * The Build world as the sim and `explain` read it (link ids kept): the tokens' replay reads it
   * too.
   */
  graph(): HistoryGraph;
  look(): LookResult;
  /**
   * The Build sim's history: the entries with `seq > since` (default 0: all kept), oldest first, and
   * `seq`, the last seq handed out (0 if none). Load, restore, clear and reset empty it; seq goes on.
   */
  history(since?: number): { seq: number; entries: HistoryEntry[] };
  /**
   * The mirror: replace the Build model, its layout and its sim state from a `look`, keeping the
   * ids. Pure and silent to storage — a live page never writes the server's world to its own save.
   */
  applySnapshot(look: LookResult, tick: number, playing: boolean): void;

  place(input: { form: Form; x: number; z: number; rule?: Rule; label?: string }): { id: string } | ErrorResult;
  link(input: { a: string; b: string; kind?: LinkKind }): { id: string } | ErrorResult;
  unlink(id: string): Ok | ErrorResult;
  setRule(id: string, rule: Rule): Ok | ErrorResult;
  setLabel(id: string, label: string): Ok | ErrorResult;
  setLinkKind(id: string, kind: LinkKind): Ok | ErrorResult;
  flip(id: string): Ok | ErrorResult;
  move(id: string, x: number, z: number): Ok | ErrorResult;
  /** Like `move`, but no storage write: a drag calls this per frame, then `commit` once. */
  moveLive(id: string, x: number, z: number): Ok | ErrorResult;
  /** Persists the build after a live edit (the drag's pointerup). */
  commit(): Ok;
  remove(id: string): Ok | ErrorResult;
  loadPreset(name: PresetName): { ok: true; ids: string[] } | ErrorResult;
  clear(): Ok;
}

export interface SandboxOptions {
  storage?: Storage;
  onChange?: () => void;
  mode?: Mode;
}

const STORAGE_KEY = 'tinker-sandbox-v2';
const VERSION = 1;
export const STEP_MAX = 40;
/** The build stays on the visible plane, whether it is placed by hand or by an agent. */
export const BUILD_LIMIT = 60;

/**
 * True when a snapshot replaced the whole build world: none of the previous thing ids remain and
 * the new world has at least one thing. A preset load, or a clear followed by places, arrives from
 * outside as a new set of ids; the camera should frame that new world.
 */
export function worldReplaced(previousIds: readonly string[], nextIds: readonly string[]): boolean {
  if (nextIds.length === 0) return false;
  const previous = new Set(previousIds);
  for (const id of nextIds) if (previous.has(id)) return false;
  return true;
}

function clamp(n: number): number {
  return Math.max(-BUILD_LIMIT, Math.min(BUILD_LIMIT, n));
}

function isForm(v: unknown): v is Form {
  return typeof v === 'string' && Object.hasOwn(FORM_KIND, v);
}

function isRule(v: unknown): v is Rule {
  return typeof v === 'string' && (RULES as readonly string[]).includes(v);
}

function isLinkKind(v: unknown): v is LinkKind {
  return typeof v === 'string' && (LINK_KINDS as readonly string[]).includes(v);
}

interface SavedThing {
  form: Form;
  rule: Rule;
  label: string;
  x: number;
  z: number;
  delay?: number;
  outcome?: Outcome;
}

interface Saved {
  version: number;
  things: SavedThing[];
  links: { a: number; b: number; kind: LinkKind; clear?: boolean; capacity?: number }[];
}

export function createSandbox(options: SandboxOptions = {}): Sandbox {
  const exploreModel = createModel();
  const exploreLayout = createLayoutAuthority(exploreModel);
  const buildModel = createModel({ empty: true });
  const buildLayout = createLayoutAuthority(buildModel);
  buildLayout.setFit(1);

  let mode: Mode = options.mode ?? 'build';
  let playing = false;
  let frac = 0;
  let pendingPress = new Map<string, string>();
  let rose = new Set<string>();
  let state: SimState = createState(graph());
  let log: HistoryEntry[] = [];
  let seq = 0;
  let change: (() => void) | null = options.onChange ?? null;
  const storage = options.storage;

  function graph(): HistoryGraph {
    return {
      things: buildModel.things.map((t) => ({ id: t.id, rule: t.rule, delay: t.delay })),
      links: buildModel.links.map((l) => ({
        id: l.id,
        a: l.a,
        b: l.b,
        kind: l.kind,
        clear: l.clear,
        capacity: l.capacity,
      })),
    };
  }

  /** One sim step: the new state, its rises, and its history entries. The only caller of `step`. */
  function stepOnce(g: HistoryGraph): void {
    const next = step(g, state, pendingPress);
    rose = new Set(roseIds(g, state, next));
    for (const change of explain(g, state, next)) log.push({ seq: ++seq, ...change });
    if (log.length > HISTORY_MAX) log = log.slice(-HISTORY_MAX);
    state = next;
    pendingPress = new Map();
  }

  function resetSim(): void {
    state = createState(graph());
    log = [];
    rose = new Set();
    pendingPress = new Map();
    frac = 0;
  }

  /**
   * The cycle a candidate graph would add, if the current world is valid and the candidate is not;
   * otherwise null. An already-invalid world (an old save) is never trapped: the user can still
   * edit it.
   */
  function newCycle(candidate: SimGraph): string[] | null {
    if (findCycles(graph()).length > 0) return null;
    const cycles = findCycles(candidate);
    return cycles.length > 0 ? cycles[0] : null;
  }

  function loopError(cycle: string[]): string {
    return `a loop needs a wait: ${cycle.map((id) => thingOf(id)?.label || id).join(', ')}`;
  }

  function serialize(): Saved {
    const index = new Map<string, number>();
    const things: SavedThing[] = buildModel.things.map((t, i) => {
      index.set(t.id, i);
      const p = buildLayout.position(t.id);
      return {
        form: FORM_OF[t.kind],
        rule: t.rule,
        label: t.label,
        x: p.x,
        z: p.z,
        ...(t.delay !== undefined && { delay: t.delay }),
        ...(t.outcome !== undefined && { outcome: t.outcome }),
      };
    });
    const links = buildModel.links
      .filter((l) => index.has(l.a) && index.has(l.b))
      .map((l) => ({
        a: index.get(l.a) as number,
        b: index.get(l.b) as number,
        kind: l.kind,
        ...(l.clear !== undefined && { clear: l.clear }),
        ...(l.capacity !== undefined && { capacity: l.capacity }),
      }));
    return { version: VERSION, things, links };
  }

  function save(): void {
    if (!storage) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(serialize()));
    } catch {
      // A full or disabled store must never break the build.
    }
  }

  function applyPreset(data: PresetData): string[] {
    const ids = buildModel.wish('load', { preset: data });
    buildLayout.reset();
    for (let i = 0; i < data.things.length; i++) {
      const t = data.things[i];
      if (ids[i]) buildLayout.place(ids[i], { x: t.x, z: t.z });
    }
    resetSim();
    return ids;
  }

  function changed(): void {
    save();
    change?.();
  }

  function restore(): void {
    if (!storage) return;
    let raw: string | null = null;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as Saved;
      if (!saved || saved.version !== VERSION || !Array.isArray(saved.things) || !Array.isArray(saved.links)) return;
      // A save is untrusted input: drop any thing or link that does not name a known form, rule
      // or kind, so a hand-edited or older store can never build a broken world.
      const localOf = new Map<number, string>();
      const things: PresetData['things'] = [];
      saved.things.forEach((t, i) => {
        if (!t || !isForm(t.form) || !isRule(t.rule) || !Number.isFinite(t.x) || !Number.isFinite(t.z)) return;
        const id = `s${i}`;
        localOf.set(i, id);
        things.push({
          id,
          form: t.form,
          rule: t.rule,
          label: typeof t.label === 'string' ? t.label : '',
          x: t.x,
          z: t.z,
          ...(Number.isFinite(t.delay) && { delay: t.delay }),
          ...((t.outcome === 'win' || t.outcome === 'fail') && { outcome: t.outcome }),
        });
      });
      const links: PresetData['links'] = saved.links
        .filter((l) => l && localOf.has(l.a) && localOf.has(l.b) && isLinkKind(l.kind))
        .map((l) => ({
          a: localOf.get(l.a) as string,
          b: localOf.get(l.b) as string,
          kind: l.kind,
          ...(typeof l.clear === 'boolean' && { clear: l.clear }),
          ...(Number.isFinite(l.capacity) && { capacity: l.capacity }),
        }));
      applyPreset({ things, links });
    } catch {
      // A corrupt save is ignored; the build starts empty.
    }
  }

  function thingOf(id: string): Thing | undefined {
    return buildModel.thing(id);
  }

  function applyMove(id: string, x: number, z: number): Ok | ErrorResult {
    if (!thingOf(id)) return { error: `unknown thing ${id}` };
    buildLayout.move(id, { x: clamp(x), z: clamp(z) });
    return { ok: true };
  }

  restore();

  return {
    exploreModel,
    exploreLayout,
    buildModel,
    buildLayout,
    mode: () => mode,
    playing: () => playing,
    tick: () => state.tick,
    frac: () => frac,
    setFrac: (f) => {
      frac = f;
    },
    onChange(cb) {
      change = cb;
    },

    setMode(m) {
      mode = m;
      change?.();
      return { mode };
    },
    play() {
      playing = true;
      change?.();
      return { playing };
    },
    pause() {
      playing = false;
      frac = 0;
      change?.();
      return { playing };
    },
    resetState() {
      resetSim();
      change?.();
      return { ok: true };
    },
    advance() {
      stepOnce(graph());
    },
    stepTicks(n) {
      // Stepping is a paused action: the loop must not add ticks on top of it.
      playing = false;
      const count = Math.max(1, Math.min(Math.floor(n) || 1, STEP_MAX));
      const g = graph();
      for (let i = 0; i < count; i++) stepOnce(g);
      frac = 0;
      change?.();
      return { tick: state.tick, on: onIds(g, state) };
    },
    press(id, key = '') {
      const t = thingOf(id);
      if (!t) return { error: `unknown thing ${id}` };
      if (t.rule !== 'button') return { error: `thing ${id} is not a button` };
      if (!isValidKey(key)) return { error: `invalid key ${key}: use "", a subject, or subject@N` };
      pendingPress.set(id, key);
      return { ok: true };
    },
    simInfo() {
      const g = graph();
      return {
        on: new Set(onIds(g, state)),
        rose: new Set(rose),
        frac,
        queues: state.queues,
        held: state.held,
        waiting: new Set(waitingIds(g, state)),
        mem: Object.fromEntries(Object.entries(state.things).map(([id, c]) => [id, c.mem])),
      };
    },
    graph,
    look() {
      const build = mode === 'build';
      const model = build ? buildModel : exploreModel;
      const layout = build ? buildLayout : exploreLayout;
      const things: LookThing[] = model.things.map((t) => {
        const p = layout.position(t.id);
        const cell = build ? state.things[t.id] : undefined;
        const keys = build ? onKeys(state, t.id) : [];
        return {
          id: t.id,
          kind: t.kind,
          form: FORM_OF[t.kind],
          rule: t.rule,
          label: t.label,
          x: p.x,
          z: p.z,
          // `on` is on for any key; `mem` stays the `''` cell's mem.
          on: (cell?.on ?? false) || keys.length > 0,
          mem: cell?.mem ?? 0,
          keys,
          ...(t.delay !== undefined && { delay: t.delay }),
          ...(t.outcome !== undefined && { outcome: t.outcome }),
        };
      });
      return {
        mode,
        tick: build ? state.tick : 0,
        playing,
        things,
        links: model.links.map((l) => ({
          id: l.id,
          a: l.a,
          b: l.b,
          kind: l.kind,
          ...(l.clear !== undefined && { clear: l.clear }),
          ...(l.capacity !== undefined && { capacity: l.capacity }),
        })),
      };
    },
    history(since = 0) {
      return { seq, entries: log.filter((e) => e.seq > since) };
    },
    applySnapshot(snapshot, tick, playingNow) {
      const previousOn = new Set(onIds(graph(), state));
      // `restore`, never `loadPreset` or `place`: the mirror keeps the server's ids.
      buildModel.wish('restore', {
        things: snapshot.things.map((t) => ({
          id: t.id,
          form: t.form,
          rule: t.rule,
          label: t.label,
          delay: t.delay,
          outcome: t.outcome,
        })),
        links: snapshot.links,
      });
      buildLayout.reset();
      for (const t of snapshot.things) buildLayout.place(t.id, { x: t.x, z: t.z });
      buildLayout.sync();
      const cells: Record<string, SimCell> = {};
      for (const t of snapshot.things) cells[t.id] = { on: t.on, mem: t.mem, prev: false, rose: false };
      // PR 7: keyed mirroring. This rebuilds only the `''` cells; `keys` comes back `[]` until then.
      state = { tick, things: cells, keyed: {}, latest: {}, queues: {}, held: {}, items: {} };
      rose = new Set(onIds(graph(), state).filter((id) => !previousOn.has(id)));
      playing = playingNow;
      // Never saves: this is the server's world, not this page's build.
      change?.();
    },

    place(input) {
      const id = buildModel.wish('place', input);
      if (!id) return { error: 'thing cap reached' };
      buildLayout.place(id, { x: clamp(input.x), z: clamp(input.z) });
      changed();
      return { id };
    },
    link(input) {
      if (input.a === input.b) return { error: 'a and b must differ' };
      const kind = input.kind ?? 'causes';
      const duplicate = buildModel.links.some((l) => l.a === input.a && l.b === input.b);
      // Check the candidate before any wish, so a rejected link never uses up a link id.
      if (thingOf(input.a) && thingOf(input.b) && !duplicate) {
        const cycle = newCycle({ things: graph().things, links: [...graph().links, { a: input.a, b: input.b, kind }] });
        if (cycle) return { error: loopError(cycle) };
      }
      if (!buildModel.wish('link', { a: input.a, b: input.b, kind })) {
        return { error: 'link already exists or cap reached' };
      }
      // Build adds its links to ngraph too, so the layout graph and the model never drift apart.
      buildLayout.sync();
      const made = buildModel.links.find((l) => l.a === input.a && l.b === input.b);
      changed();
      return { id: made?.id ?? '' };
    },
    unlink(id) {
      if (!buildModel.wish('unlink', { id })) return { error: `unknown link ${id}` };
      changed();
      return { ok: true };
    },
    setRule(id, rule) {
      const t = thingOf(id);
      if (!t) return { error: `unknown thing ${id}` };
      const g = graph();
      const candidate: SimGraph = {
        things: g.things.map((x) => (x.id === id ? { id: x.id, rule } : x)),
        links: g.links,
      };
      const cycle = newCycle(candidate);
      if (cycle) return { error: loopError(cycle) };
      buildModel.wish('setRule', { id, rule });
      changed();
      return { ok: true };
    },
    setLabel(id, label) {
      if (!buildModel.wish('setLabel', { id, label })) return { error: `unknown thing ${id}` };
      changed();
      return { ok: true };
    },
    setLinkKind(id, kind) {
      const link = buildModel.link(id);
      if (!link) return { error: `unknown link ${id}` };
      const candidate: SimGraph = {
        things: graph().things,
        links: buildModel.links.map((l) => ({ a: l.a, b: l.b, kind: l.id === id ? kind : l.kind })),
      };
      const cycle = newCycle(candidate);
      if (cycle) return { error: loopError(cycle) };
      buildModel.wish('setLinkKind', { id, kind });
      changed();
      return { ok: true };
    },
    flip(id) {
      const link = buildModel.link(id);
      if (!link) return { error: `unknown link ${id}` };
      const candidate: SimGraph = {
        things: graph().things,
        links: buildModel.links.map((l) =>
          l.id === id ? { a: l.b, b: l.a, kind: l.kind } : { a: l.a, b: l.b, kind: l.kind },
        ),
      };
      const cycle = newCycle(candidate);
      if (cycle) return { error: loopError(cycle) };
      buildModel.wish('flip', { id });
      changed();
      return { ok: true };
    },
    move(id, x, z) {
      const r = applyMove(id, x, z);
      if ('error' in r) return r;
      changed();
      return { ok: true };
    },
    moveLive(id, x, z) {
      const r = applyMove(id, x, z);
      if ('error' in r) return r;
      change?.();
      return { ok: true };
    },
    commit() {
      save();
      change?.();
      return { ok: true };
    },
    remove(id) {
      if (!buildModel.wish('delete', { id })) return { error: `unknown thing ${id}` };
      buildLayout.remove(id);
      changed();
      return { ok: true };
    },
    loadPreset(name) {
      if (!isPresetName(name)) return { error: `unknown preset ${name}` };
      const ids = applyPreset(PRESETS[name]);
      changed();
      return { ok: true, ids };
    },
    clear() {
      buildModel.reset();
      buildLayout.reset();
      resetSim();
      changed();
      return { ok: true };
    },
  };
}
