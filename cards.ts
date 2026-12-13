// The pure card placement: given the screen point each thing hangs from, decide which cards fit
// without overlapping, nearest first. No three.js and no DOM, so it runs under `bun test`.
//
// A card hangs from its anchor: the anchor is the bottom-centre of the card, which is the top of
// the thing it labels. `x` and `y` are screen pixels; `depth` is the distance to the camera.

export type CardTier = 'full' | 'label' | 'none';

export interface CardItem {
  id: string;
  /** The screen point the card hangs from (its bottom-centre). */
  x: number;
  y: number;
  /** The distance to the camera. */
  depth: number;
  w: number;
  h: number;
  /** Lower wins: selected (0), hovered (1), on (2), the rest (3). */
  priority: number;
}

export interface PlacedCard {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  priority: number;
}

export interface Viewport {
  w: number;
  h: number;
}

/** The priority order: selected first, then hovered, then on, then the rest. */
export const CARD_PRIORITY = { selected: 0, hovered: 1, on: 2, rest: 3 } as const;
/** The gap two accepted cards must keep, in pixels. */
export const CARD_GAP = 4;
/** `full` below this depth, in world units. */
export const TIER_FULL_DEPTH = 45;
/** `label` below this depth; beyond it, `none`. */
export const TIER_LABEL_DEPTH = 110;

export interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function rectOf(card: CardItem): Rect {
  return {
    left: card.x - card.w / 2,
    right: card.x + card.w / 2,
    top: card.y - card.h,
    bottom: card.y,
  };
}

/** True when the card's rectangle is entirely outside the viewport. */
function offScreen(card: CardItem, viewport: Viewport): boolean {
  const r = rectOf(card);
  return r.right < 0 || r.left > viewport.w || r.bottom < 0 || r.top > viewport.h;
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.left < b.right + CARD_GAP &&
    b.left < a.right + CARD_GAP &&
    a.top < b.bottom + CARD_GAP &&
    b.top < a.bottom + CARD_GAP
  );
}

/**
 * Picks the cards to show: behind-camera and off-screen items are dropped (the selected card never is: placeClear clamps it), the rest are sorted by
 * priority then depth, and accepted greedily while they do not overlap an already accepted card,
 * up to `cap`. The result keeps that order.
 */
export function placeCards(items: CardItem[], viewport: Viewport, cap: number): PlacedCard[] {
  const sorted = items
    .filter((it) => it.depth > 0 && (it.priority === CARD_PRIORITY.selected || !offScreen(it, viewport)))
    .sort((a, b) => a.priority - b.priority || a.depth - b.depth);

  const placed: PlacedCard[] = [];
  const taken: Rect[] = [];
  for (const it of sorted) {
    if (placed.length >= cap) break;
    const r = rectOf(it);
    if (taken.some((other) => overlaps(r, other))) continue;
    taken.push(r);
    placed.push({ id: it.id, x: it.x, y: it.y, w: it.w, h: it.h, depth: it.depth, priority: it.priority });
  }
  return placed;
}

/**
 * Where a card's rectangle goes: above its anchor, else beside it, else below, then round what it explains; the first
 * that stays on screen and clear of every `avoid` rectangle (the panels over the map) and every `keep` rectangle
 * (the object the card is about: it never covers it). Spots clear of `soft` too (other chips) win while one exists.
 * `hung` is true when it sits where it hangs from.
 */
export function placeClear(
  at: { x: number; y: number },
  size: { w: number; h: number },
  vp: Viewport,
  avoid: readonly Rect[],
  keep: readonly Rect[] = [],
  soft: readonly Rect[] = [],
): { left: number; top: number; hung: boolean } {
  const M = 4;
  const tries = [
    [at.x - size.w / 2, at.y - size.h],
    [at.x + 40, at.y - size.h / 2],
    [at.x - size.w - 40, at.y - size.h / 2],
    [at.x - size.w / 2, at.y + 28],
  ];
  if (keep.length) {
    // Round the anchor's box: above, below, right, left of it.
    const k = {
      left: Math.min(...keep.map((r) => r.left)),
      right: Math.max(...keep.map((r) => r.right)),
      top: Math.min(...keep.map((r) => r.top)),
      bottom: Math.max(...keep.map((r) => r.bottom)),
    };
    const cx = (k.left + k.right) / 2 - size.w / 2;
    const cy = (k.top + k.bottom) / 2 - size.h / 2;
    tries.push(
      [cx, k.top - CARD_GAP - size.h],
      [cx, k.bottom + CARD_GAP],
      [k.right + CARD_GAP, cy],
      [k.left - CARD_GAP - size.w, cy],
    );
  }
  const spots = tries.map(([l, t], i) => {
    const left = Math.min(Math.max(l, M), Math.max(M, vp.w - size.w - M));
    const top = Math.min(Math.max(t, M), Math.max(M, vp.h - size.h - M));
    return { left, top, hung: i === 0 && top === t && left === l };
  });
  // ponytail: three passes (all clear, anchor and panels clear, panels clear), then the first spot clamped.
  for (const no of [[...avoid, ...keep, ...soft], [...avoid, ...keep], avoid]) {
    for (const p of spots) {
      const r = { left: p.left, right: p.left + size.w, top: p.top, bottom: p.top + size.h };
      if (!no.some((a) => overlaps(r, a))) return p;
    }
  }
  return { ...spots[0], hung: false };
}

/** The detail a card shows at a distance: `full` below 45 units, `label` below 110, else `none`. */
export function tierOf(depth: number): CardTier {
  if (depth < TIER_FULL_DEPTH) return 'full';
  if (depth < TIER_LABEL_DEPTH) return 'label';
  return 'none';
}
