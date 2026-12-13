// The old page's token replay (main.ts, index.html): one step's causal chain drawn after the fact. Retired with them in
// PR 5; items.html does not import it.
// Pure: no three.js and no DOM, so it runs under `bun test`.

import type { Outcome } from './engine';
import type { HistoryChange, HistoryGraph, HistoryLink } from './history';
import { plan } from './sim';
import { HOP_MS, type Speed, TICK_MS } from './tokens';

/** One link a token travels: the link id, its ends, the claim's key, its slot and whether it parks. */
export interface Hop {
  link: string;
  a: string;
  b: string;
  key: string;
  slot: number;
  parks: boolean;
}
/** One step's causal chain: the hops in order, and the depth at which each thing first lights. */
export interface Replay {
  hops: Hop[];
  lightAt: Record<string, number>;
}

/**
 * The hops of one step's changes: a token per (rose change, carrying out-link), one slot apart along
 * the chain. A source's depth is looked up for the same key, then for `''`, else 0 (it was already
 * on). A hop parks when its link is delayed (a wait holds it). `fell` and `revoked` make no hops.
 */
export function hopsOf(graph: HistoryGraph, changes: readonly HistoryChange[]): Replay {
  const delayed = plan(graph).delayed;
  const ids = new Set(graph.things.map((t) => t.id));
  const byId = new Map<string, HistoryLink>(graph.links.map((l) => [l.id, l]));
  const depth = new Map<string, number>();
  const lightAt: Record<string, number> = {};
  const dk = (id: string, key: string): string => `${id}\u0000${key}`;
  const depthOf = (id: string, key: string): number => depth.get(dk(id, key)) ?? depth.get(dk(id, '')) ?? 0;

  // Explain gives plan order, so a source's depth is known before its target's.
  for (const c of changes) {
    if (c.kind !== 'rose') continue;
    const fired = c.links.map((id) => byId.get(id)).filter((l): l is HistoryLink => l !== undefined && !delayed.has(l));
    const d = fired.length === 0 ? 0 : 1 + Math.max(...fired.map((l) => depthOf(l.a, c.key)));
    depth.set(dk(c.id, c.key), d);
    if (lightAt[c.id] === undefined || d < lightAt[c.id]) lightAt[c.id] = d;
  }

  const hops: Hop[] = [];
  for (const c of changes) {
    if (c.kind !== 'rose') continue;
    const slot = depthOf(c.id, c.key);
    for (const l of graph.links) {
      if (l.a !== c.id) continue;
      if (l.kind !== 'causes' && l.kind !== 'flows') continue;
      if (!ids.has(l.b)) continue;
      hops.push({ link: l.id, a: l.a, b: l.b, key: c.key, slot, parks: delayed.has(l) });
    }
  }
  return { hops, lightAt };
}

/** How long one replay lasts: one hop per slot, plus the last hop. 0 with no hops. */
export function replayMs(hops: readonly Hop[], speed: Speed): number {
  if (hops.length === 0) return 0;
  let largest = 0;
  for (const h of hops) if (h.slot > largest) largest = h.slot;
  return (largest + 1) * HOP_MS[speed];
}

/** The local page's next tick: at least `TICK_MS`, but long enough for the replay to finish. */
export function nextTickMs(speed: Speed, hops: readonly Hop[]): number {
  return Math.max(TICK_MS[speed], replayMs(hops, speed));
}

/** The first outcome thing (in the given order) that is on: a fail beats a win. */
export function outcomeOf(
  things: readonly { id: string; label: string; outcome?: Outcome }[],
  on: ReadonlySet<string>,
): { outcome: Outcome; id: string; label: string } | null {
  for (const t of things) {
    if (t.outcome === 'fail' && on.has(t.id)) return { outcome: 'fail', id: t.id, label: t.label };
  }
  for (const t of things) {
    if (t.outcome === 'win' && on.has(t.id)) return { outcome: 'win', id: t.id, label: t.label };
  }
  return null;
}
