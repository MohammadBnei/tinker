// The past tense: what changed in one step, and which links made it change. Pure: no three.js and
// no DOM, so it runs under `bun test`.
//
// `explain(graph, prev, next)` compares the state before and after one `step` and names, for every
// (thing, key) that turned on or off, the incoming links that carried a signal into it in the state
// it read (the old state for a delayed link, the new state for every other, exactly as `step`
// reads them). It does not change `step`: it reads `plan()` and the two states only.

import { cellOf, parseKey, plan, type SimGraph, type SimLink, type SimState } from './sim';

/** A `SimLink` with the model's link id, so an entry can name it. */
export interface HistoryLink extends SimLink {
  id: string;
}

export interface HistoryGraph extends SimGraph {
  links: readonly HistoryLink[];
}

/**
 * - `rose`: on for `key` now, off the tick before.
 * - `fell`: off for `key` now, on the tick before, and the key is still live.
 * - `revoked`: a keyed claim that went off because a newer version of its subject was seen.
 */
export type HistoryKind = 'rose' | 'fell' | 'revoked';

export interface HistoryEntry {
  /** 1, 2, 3, ... in the order entries were recorded; never reused, not even after a reset. */
  seq: number;
  /** The tick the change is visible at: a step from tick t records tick t + 1. */
  tick: number;
  /** The thing id. */
  id: string;
  /** The claim's key; `''` is unkeyed. */
  key: string;
  kind: HistoryKind;
  /**
   * The link ids that fired, sorted. `rose`: every non-clear carrying link whose value for `key` was
   * true. `fell`: every clear link whose value for `key` was true. `revoked`: always `[]`. `[]` on a
   * rise or fall also means the thing's own rule did it (a press, a clock, a button running out).
   */
  links: string[];
}

/** An entry before the sandbox numbers it. */
export type HistoryChange = Omit<HistoryEntry, 'seq'>;

/** How many entries the sandbox keeps; the oldest go first. */
export const HISTORY_MAX = 500;

function sorted(keys: Iterable<string>): string[] {
  return [...keys].sort();
}

/**
 * The changes from `prev` to `next` (one `step` of `graph`), in `plan(graph).order`, keys sorted
 * (`''` first) within a thing. A link's value is the one `step` used: a `causes` link carries its
 * source's `on`, a `flows` link its `rose`, for `key` or for `''` (an unkeyed signal applies to every
 * key), read from `prev` if the link is delayed and from `next` otherwise.
 */
export function explain(graph: HistoryGraph, prev: SimState, next: SimState): HistoryChange[] {
  const { delayed, order } = plan(graph);
  const ids = new Set(graph.things.map((t) => t.id));
  const incoming = new Map<string, HistoryLink[]>();
  for (const l of graph.links) {
    if (l.kind !== 'causes' && l.kind !== 'flows') continue;
    if (!ids.has(l.a) || !ids.has(l.b)) continue;
    incoming.set(l.b, [...(incoming.get(l.b) ?? []), l]);
  }
  const value = (l: HistoryLink, key: string): boolean => {
    const s = delayed.has(l) ? prev : next;
    const f: 'on' | 'rose' = l.kind === 'flows' ? 'rose' : 'on';
    return cellOf(s, l.a, key)[f] || cellOf(s, l.a, '')[f];
  };
  const dead = (key: string): boolean => {
    if (key === '') return false;
    const { subject, version } = parseKey(key);
    return version < (next.latest[subject] ?? 0);
  };

  const out: HistoryChange[] = [];
  for (const t of order) {
    const keys = sorted(new Set(['', ...Object.keys(prev.keyed[t.id] ?? {}), ...Object.keys(next.keyed[t.id] ?? {})]));
    for (const key of keys) {
      const was = cellOf(prev, t.id, key).on;
      const now = cellOf(next, t.id, key).on;
      if (was === now) continue;
      const ins = incoming.get(t.id) ?? [];
      let kind: HistoryKind;
      let links: string[];
      if (now && (t.delay ?? 1) > 1) {
        // A wait longer than one tick read the old state, so its cause is older than this entry
        // reads: name every delayed carrying link that could have carried the signal, not the ones
        // that are on in `next`.
        kind = 'rose';
        links = ins.filter((l) => !l.clear && delayed.has(l)).map((l) => l.id);
      } else if (now) {
        kind = 'rose';
        links = ins.filter((l) => !l.clear && value(l, key)).map((l) => l.id);
      } else if (dead(key)) {
        kind = 'revoked';
        links = [];
      } else {
        kind = 'fell';
        links = ins.filter((l) => l.clear && value(l, key)).map((l) => l.id);
      }
      out.push({ tick: next.tick, id: t.id, key, kind, links: sorted(links) });
    }
  }
  return out;
}
