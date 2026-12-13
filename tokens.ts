// A link takes no time in the sim: a whole chain settles in one step. The tokens here are a replay
// of one step's causal chain, drawn after the fact; the sim never reads this file.
// Pure: no three.js and no DOM, so it runs under `bun test`.

import type { HistoryChange, HistoryGraph, HistoryLink } from './history';
import type { Outcome } from './model';
import { keySlot } from './present';
import { plan } from './sim';
import { KEY_HUE, TOKEN_COLOUR } from './theme';

export type Speed = '0.5' | '1' | '4' | 'max';
export const SPEEDS: readonly Speed[] = ['0.5', '1', '4', 'max'];
export const DEFAULT_SPEED: Speed = '1';
/** Owner decision (a): 1× is one tick per second, so the old fixed 250 ms pace is 4× (live too). */
export const ONE_X_TICK_MS = 1000;
/** The shortest time between two ticks at each speed. */
export const TICK_MS: Readonly<Record<Speed, number>> = {
  '0.5': ONE_X_TICK_MS * 2,
  '1': ONE_X_TICK_MS,
  '4': ONE_X_TICK_MS / 4,
  max: 50,
};
/** How long one hop of a token takes at each speed. Max keeps a short visible hop, so a streak shows. */
export const HOP_MS: Readonly<Record<Speed, number>> = {
  '0.5': ONE_X_TICK_MS * 1.2,
  '1': ONE_X_TICK_MS * 0.6,
  '4': ONE_X_TICK_MS * 0.15,
  max: 80,
};
export function isSpeed(v: unknown): v is Speed {
  return v === '0.5' || v === '1' || v === '4' || v === 'max';
}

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

/** An item's colour: its key slot's hue in the theme (no key: the token neutral). */
export function keyColour(key: string): number {
  return key === '' ? TOKEN_COLOUR : KEY_HUE[keySlot(key)];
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

/** A wait's fill: 0 while empty, else the highest set bit of `mem`, over the wait's length. */
export function waitProgress(mem: number, delay: number): number {
  if (delay <= 1 || mem <= 0) return 0;
  return (31 - Math.clz32(mem) + 1) / delay;
}
