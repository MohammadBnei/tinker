// The pure half of the rows PR 8b draws: the loops, the queue badge text and whether a wait holds
// something. No three.js and no DOM, so it runs under `bun test`; render.ts and cardsDom.ts draw it.

import { DELAY_RULES } from './rules';
import type { SimGraph } from './sim';
import type { SimInfo } from './style';

function carries(kind: string): boolean {
  return kind === 'causes' || kind === 'flows';
}

/**
 * The loops of a graph: each set of things that reach each other over carrying links (`causes` or
 * `flows`, delayed ones included), with at least one thing whose rule is in `DELAY_RULES`. A thing
 * with a link to itself is a loop of one. Members and loops are in graph order. A clear link carries
 * too: it is a `causes` or `flows` link.
 */
export function loopsOf(graph: SimGraph): string[][] {
  const ids = graph.things.map((t) => t.id);
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const l of graph.links) {
    if (carries(l.kind) && out.has(l.a) && out.has(l.b)) out.get(l.a)?.push(l.b);
  }
  // ponytail: reachability from every node, O(n·(n+m)); fine for THING_CAP = 80, Tarjan if it grows.
  const reach = new Map<string, Set<string>>();
  for (const id of ids) {
    const seen = new Set<string>();
    const stack = [...(out.get(id) ?? [])];
    while (stack.length > 0) {
      const v = stack.pop() as string;
      if (seen.has(v)) continue;
      seen.add(v);
      stack.push(...(out.get(v) ?? []));
    }
    reach.set(id, seen);
  }
  const ruleOf = new Map(graph.things.map((t) => [t.id, t.rule]));
  const done = new Set<string>();
  const loops: string[][] = [];
  for (const id of ids) {
    const mine = reach.get(id) as Set<string>;
    if (done.has(id) || !mine.has(id)) continue;
    const loop = ids.filter((o) => mine.has(o) && (reach.get(o) as Set<string>).has(id));
    for (const o of loop) done.add(o);
    if (loop.some((o) => DELAY_RULES.has(ruleOf.get(o) as never))) loops.push(loop);
  }
  return loops;
}

/** A queue's count badge: `len/capacity`, plus ` +n` when n items are held at the source. */
export function queueBadge(len: number, capacity: number, held: number): string {
  return held > 0 ? `${len}/${capacity} +${held}` : `${len}/${capacity}`;
}

/**
 * True when a wait holds something: a carrying, non-clear link into it is on this tick (a `causes`
 * link's source is on, a `flows` link's source just rose), so the wait will be on next tick.
 */
export function waitHolds(
  id: string,
  links: readonly { a: string; b: string; kind: string; clear?: boolean }[],
  sim: Pick<SimInfo, 'on' | 'rose'>,
): boolean {
  return links.some(
    (l) => l.b === id && !l.clear && carries(l.kind) && (l.kind === 'flows' ? sim.rose : sim.on).has(l.a),
  );
}
