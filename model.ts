// The spike's data and UI state. Pure: no three.js import, so it runs under `bun test`.
//
// One authority per kind of state: this file owns the things and the links, and the UI claims
// (hovered, selected). A Wish is a request into this file; only the wish functions write.
//
// The same model serves both modes: Explore builds the 50 seeded things, Build starts empty (or
// from a preset) and is edited by hand or by an agent.

import type { PresetData } from './presets';
import type { Rule } from './rules';
import type { Form } from './style';

export type ThingKind = 'star' | 'service' | 'moment' | 'tension' | 'machine';
export type Health = 'ok' | 'warn' | 'down';
export type LinkKind = 'related' | 'causes' | 'flows';
export type Outcome = 'win' | 'fail';

export interface Thing {
  id: string;
  kind: ThingKind;
  rule: Rule;
  label: string;
  weight: number; // 0..1
  health: Health;
  due: boolean;
  /** A wait's length in ticks (`SimThing.delay`). Set only by a preset today. */
  delay?: number;
  /** Set only by a preset today: this thing turning on ends the run. */
  outcome?: Outcome;
}

export interface Link {
  id: string;
  a: string;
  b: string;
  kind: LinkKind;
  /** A "clears when" link (`SimLink.clear`). Set only by a preset today; PR 7 adds the tools. */
  clear?: boolean;
  /** A queued `flows` link's capacity (`SimLink.capacity`). Set only by a preset today. */
  capacity?: number;
}

export interface UIState {
  hovered: string | null;
  selected: string | null;
}

export const SEED = 0x51ed270b;
export const THING_COUNT = 50;
export const LINK_COUNT = 80;
export const EXPAND_CHILDREN = 3;
export const THING_CAP = 80;
export const LINK_CAP = 160;

export const THING_KINDS: readonly ThingKind[] = ['star', 'service', 'moment', 'tension', 'machine'];
export const HEALTHS: readonly Health[] = ['ok', 'warn', 'down'];
export const LINK_KINDS: readonly LinkKind[] = ['related', 'causes', 'flows'];

// The form a thing is drawn as is derived from its kind; the palette picks a form, so Build
// inverts this map. The default rule of a placed thing follows its form.
export const FORM_KIND: Record<Form, ThingKind> = {
  orb: 'star',
  cube: 'service',
  slab: 'moment',
  spike: 'tension',
  ring: 'machine',
};

export const DEFAULT_RULE_OF_FORM: Record<Form, Rule> = {
  orb: 'relay',
  cube: 'and',
  slab: 'latch',
  spike: 'not',
  ring: 'clock',
};

// A small seeded PRNG: every value is a function of the seed, never of Math.random.
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length) % items.length];
}

function makeThings(rng: () => number, count: number, start: number): Thing[] {
  const out: Thing[] = [];
  for (let i = 0; i < count; i++) {
    const kind = pick(rng, THING_KINDS);
    out.push({
      id: `t${start + i}`,
      kind,
      rule: 'relay',
      label: `${kind} ${start + i}`,
      weight: rng(),
      health: pick(rng, HEALTHS),
      due: rng() < 0.25,
    });
  }
  return out;
}

function makeLinks(rng: () => number, things: readonly Thing[], count: number): Link[] {
  const out: Link[] = [];
  const seen = new Set<string>();
  let guard = 0;
  while (out.length < count && guard < count * 100) {
    guard++;
    const a = things[Math.floor(rng() * things.length)].id;
    const b = things[Math.floor(rng() * things.length)].id;
    if (a === b) continue;
    const kind = pick(rng, LINK_KINDS);
    const key = `${a}|${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: `l${out.length}`, a, b, kind });
  }
  return out;
}

export interface ModelOptions {
  seed?: number;
  empty?: boolean;
}

export type PlaceArgs = {
  form: Form;
  x: number;
  z: number;
  rule?: Rule;
  label?: string;
};

/** One thing of a `restore`: a mirror keeps the id the server gave it. */
export interface RestoreThing {
  id: string;
  form: Form;
  rule: Rule;
  label: string;
  weight?: number;
  delay?: number;
  outcome?: Outcome;
}

/** One link of a `restore`, by the ids both ends already carry. */
export interface RestoreLink {
  id: string;
  a: string;
  b: string;
  kind: LinkKind;
  clear?: boolean;
  capacity?: number;
}

export interface Model {
  readonly seed: number;
  readonly things: Thing[];
  readonly links: Link[];
  readonly state: UIState;
  thing(id: string): Thing | undefined;
  link(id: string): Link | undefined;
  neighbours(id: string): Set<string>;
  setHovered(id: string | null): void;
  setSelected(id: string | null): void;
  /** A Wish into the link authority: a self-link or a duplicate (on a|b) is ignored. */
  wish(kind: 'link', args: { a: string; b: string; kind: LinkKind }): boolean;
  /** A Wish into the link authority: adds children of the parent's kind, capped at 80 things. */
  wish(kind: 'expand', args: { id: string }): string[];
  /** A Wish into the thing authority: creates a thing, returns its id or null at the cap. */
  wish(kind: 'place', args: PlaceArgs): string | null;
  /** A Wish into the thing authority: deletes the thing and every link it touches. */
  wish(kind: 'delete', args: { id: string }): boolean;
  wish(kind: 'setLabel', args: { id: string; label: string }): boolean;
  wish(kind: 'setRule', args: { id: string; rule: Rule }): boolean;
  wish(kind: 'setLinkKind', args: { id: string; kind: LinkKind }): boolean;
  /** A Wish into the link authority: deletes a link. */
  wish(kind: 'unlink', args: { id: string }): boolean;
  wish(kind: 'flip', args: { id: string }): boolean;
  /** A Wish into the thing authority: replaces the build with a preset. Returns the new ids. */
  wish(kind: 'load', args: { preset: PresetData }): string[];
  /**
   * A Wish into the thing and link authorities: replaces both, keeping the ids given. The mirror
   * uses it so a snapshot never mints new ids (`load` does).
   */
  wish(kind: 'restore', args: { things: RestoreThing[]; links: RestoreLink[] }): void;
  reset(): void;
}

export function createModel(options: ModelOptions | number = {}): Model {
  const opts: ModelOptions = typeof options === 'number' ? { seed: options } : options;
  const seed = opts.seed ?? SEED;
  const state: UIState = { hovered: null, selected: null };
  let things: Thing[] = [];
  let links: Link[] = [];
  let nextThing = 0;
  let nextLink = 0;
  let rng = mulberry32(seed);

  function build(): void {
    rng = mulberry32(seed);
    if (opts.empty) {
      // Build starts empty. The id counters are left where they are: clear and reset must not
      // hand out an id that was already used, so `place` after `clear` gets a fresh one.
      things = [];
      links = [];
    } else {
      things = makeThings(rng, THING_COUNT, 0);
      nextThing = Math.max(nextThing, THING_COUNT);
      links = makeLinks(rng, things, LINK_COUNT);
      nextLink = Math.max(nextLink, links.length);
    }
    state.hovered = null;
    state.selected = null;
  }

  function thing(id: string): Thing | undefined {
    return things.find((t) => t.id === id);
  }

  function link(id: string): Link | undefined {
    return links.find((l) => l.id === id);
  }

  function neighbours(id: string): Set<string> {
    const out = new Set<string>();
    for (const l of links) {
      if (l.a === id) out.add(l.b);
      else if (l.b === id) out.add(l.a);
    }
    return out;
  }

  function addLink(a: string, b: string, kind: LinkKind): boolean {
    if (a === b) return false;
    if (!thing(a) || !thing(b)) return false;
    if (links.length >= LINK_CAP) return false;
    if (links.some((l) => l.a === a && l.b === b)) return false;
    links.push({ id: `l${nextLink++}`, a, b, kind });
    return true;
  }

  function expand(id: string): string[] {
    const parent = thing(id);
    if (!parent) return [];
    const added: string[] = [];
    while (added.length < EXPAND_CHILDREN && things.length < THING_CAP) {
      const index = nextThing++;
      const child: Thing = {
        id: `t${index}`,
        kind: parent.kind,
        rule: parent.rule,
        label: `${parent.kind} ${index}`,
        weight: rng(),
        health: pick(rng, HEALTHS),
        due: rng() < 0.25,
      };
      things.push(child);
      links.push({ id: `l${nextLink++}`, a: id, b: child.id, kind: 'related' });
      added.push(child.id);
    }
    return added;
  }

  function place(args: PlaceArgs): string | null {
    if (things.length >= THING_CAP) return null;
    const index = nextThing++;
    things.push({
      id: `t${index}`,
      kind: FORM_KIND[args.form],
      rule: args.rule ?? DEFAULT_RULE_OF_FORM[args.form],
      label: args.label ?? `${args.form} ${index}`,
      weight: 0.5,
      health: 'ok',
      due: false,
    });
    return `t${index}`;
  }

  function removeThing(id: string): boolean {
    const at = things.findIndex((t) => t.id === id);
    if (at < 0) return false;
    things.splice(at, 1);
    links = links.filter((l) => l.a !== id && l.b !== id);
    if (state.selected === id) state.selected = null;
    if (state.hovered === id) state.hovered = null;
    return true;
  }

  function load(preset: PresetData): string[] {
    things = [];
    links = [];
    const map = new Map<string, string>();
    for (const pt of preset.things) {
      const id = `t${nextThing++}`;
      map.set(pt.id, id);
      things.push({
        id,
        kind: FORM_KIND[pt.form],
        rule: pt.rule,
        label: pt.label,
        weight: pt.weight ?? 0.5,
        health: 'ok',
        due: false,
        ...(pt.delay !== undefined && { delay: pt.delay }),
        ...(pt.outcome !== undefined && { outcome: pt.outcome }),
      });
    }
    for (const pl of preset.links) {
      const a = map.get(pl.a);
      const b = map.get(pl.b);
      if (a && b) links.push({ id: `l${nextLink++}`, a, b, kind: pl.kind, clear: pl.clear, capacity: pl.capacity });
    }
    state.hovered = null;
    state.selected = null;
    return things.map((t) => t.id);
  }

  // The counters only ever grow: a restored id must not be handed out again by a later `place`.
  function rememberId(id: string): void {
    const n = Number(id.slice(1));
    if (!Number.isInteger(n)) return;
    if (id[0] === 't' && n >= nextThing) nextThing = n + 1;
    if (id[0] === 'l' && n >= nextLink) nextLink = n + 1;
  }

  function restore(restoredThings: RestoreThing[], restoredLinks: RestoreLink[]): void {
    things = restoredThings.map((t) => ({
      id: t.id,
      kind: FORM_KIND[t.form],
      rule: t.rule,
      label: t.label,
      weight: t.weight ?? 0.5,
      health: 'ok',
      due: false,
      ...(t.delay !== undefined && { delay: t.delay }),
      ...(t.outcome !== undefined && { outcome: t.outcome }),
    }));
    const ids = new Set(things.map((t) => t.id));
    links = restoredLinks
      .filter((l) => ids.has(l.a) && ids.has(l.b))
      .map((l) => ({
        id: l.id,
        a: l.a,
        b: l.b,
        kind: l.kind,
        ...(l.clear !== undefined && { clear: l.clear }),
        ...(l.capacity !== undefined && { capacity: l.capacity }),
      }));
    for (const t of things) rememberId(t.id);
    for (const l of links) rememberId(l.id);
    // A selection may be a thing or a link; keep it while its id is still in the world.
    const present = new Set([...ids, ...links.map((l) => l.id)]);
    if (state.selected !== null && !present.has(state.selected)) state.selected = null;
    if (state.hovered !== null && !present.has(state.hovered)) state.hovered = null;
  }

  function wish(kind: 'link', args: { a: string; b: string; kind: LinkKind }): boolean;
  function wish(kind: 'expand', args: { id: string }): string[];
  function wish(kind: 'place', args: PlaceArgs): string | null;
  function wish(
    kind: 'delete' | 'setLabel' | 'setRule' | 'setLinkKind' | 'unlink' | 'flip',
    args: Record<string, unknown>,
  ): boolean;
  function wish(kind: 'load', args: { preset: PresetData }): string[];
  function wish(kind: 'restore', args: { things: RestoreThing[]; links: RestoreLink[] }): void;
  function wish(kind: string, args: Record<string, unknown>): boolean | string[] | string | null | undefined {
    switch (kind) {
      case 'link':
        return addLink(args.a as string, args.b as string, args.kind as LinkKind);
      case 'expand':
        return expand(args.id as string);
      case 'place':
        return place(args as unknown as PlaceArgs);
      case 'delete':
        return removeThing(args.id as string);
      case 'setLabel': {
        const t = thing(args.id as string);
        if (!t) return false;
        t.label = args.label as string;
        return true;
      }
      case 'setRule': {
        const t = thing(args.id as string);
        if (!t) return false;
        t.rule = args.rule as Rule;
        return true;
      }
      case 'setLinkKind': {
        const l = link(args.id as string);
        if (!l) return false;
        l.kind = args.kind as LinkKind;
        return true;
      }
      case 'unlink': {
        const at = links.findIndex((l) => l.id === args.id);
        if (at < 0) return false;
        links.splice(at, 1);
        return true;
      }
      case 'flip': {
        const l = link(args.id as string);
        if (!l) return false;
        const a = l.a;
        l.a = l.b;
        l.b = a;
        return true;
      }
      case 'load':
        return load((args as { preset: PresetData }).preset);
      case 'restore':
        restore(
          (args as { things: RestoreThing[]; links: RestoreLink[] }).things,
          (args as { links: RestoreLink[] }).links,
        );
        return;
      default:
        return false;
    }
  }

  build();

  return {
    seed,
    get things() {
      return things;
    },
    get links() {
      return links;
    },
    state,
    thing,
    link,
    neighbours,
    setHovered(id) {
      state.hovered = id;
    },
    setSelected(id) {
      state.selected = id;
    },
    wish,
    reset: build,
  };
}
