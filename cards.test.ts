import { describe, expect, test } from 'bun:test';
import { CARD_PRIORITY, type CardItem, placeCards, placeClear, tierOf } from './cards';

const VIEW = { w: 1440, h: 900 };

function item(over: Partial<CardItem> & { id: string }): CardItem {
  return { x: 720, y: 450, depth: 20, w: 100, h: 28, priority: CARD_PRIORITY.rest, ...over };
}

describe('placeCards', () => {
  test('two overlapping items: the nearer one wins', () => {
    const placed = placeCards([item({ id: 'far', depth: 30 }), item({ id: 'near', depth: 10 })], VIEW, 28);
    expect(placed.map((c) => c.id)).toEqual(['near']);
  });

  test('priority beats depth: a selected card wins even when it is farther away', () => {
    const placed = placeCards(
      [
        item({ id: 'selected', depth: 60, priority: CARD_PRIORITY.selected }),
        item({ id: 'near', depth: 5, priority: CARD_PRIORITY.rest }),
      ],
      VIEW,
      28,
    );
    expect(placed.map((c) => c.id)).toEqual(['selected']);
  });

  test('the selected card is kept off screen too (placeClear clamps it)', () => {
    const placed = placeCards(
      [item({ id: 'sel', x: -500, y: -500, priority: CARD_PRIORITY.selected }), item({ id: 'out', x: -500, y: -500 })],
      VIEW,
      28,
    );
    expect(placed.map((c) => c.id)).toEqual(['sel']);
  });

  test('the cap is respected', () => {
    const items = Array.from({ length: 10 }, (_, i) => item({ id: `c${i}`, x: 100 + i * 130, depth: i + 1 }));
    const placed = placeCards(items, VIEW, 3);
    expect(placed).toHaveLength(3);
    // The cap keeps the first by priority then depth.
    expect(placed.map((c) => c.id)).toEqual(['c0', 'c1', 'c2']);
  });

  test('behind-camera and off-screen items are dropped', () => {
    const placed = placeCards(
      [
        item({ id: 'behind', depth: 0 }),
        item({ id: 'behind2', depth: -3 }),
        item({ id: 'right', x: 4000 }),
        item({ id: 'below', y: 5000 }),
        item({ id: 'ok', x: 200, y: 200 }),
      ],
      VIEW,
      28,
    );
    expect(placed.map((c) => c.id)).toEqual(['ok']);
  });

  test('accepted cards never overlap and keep the 4 px gap', () => {
    // Two cards 102 px apart horizontally with 100 px width: only 2 px of gap, so the second is
    // dropped; 104 px apart clears the 4 px gap and both fit.
    const close = placeCards([item({ id: 'a', x: 300 }), item({ id: 'b', x: 402 })], VIEW, 28);
    expect(close.map((c) => c.id)).toEqual(['a']);
    const apart = placeCards([item({ id: 'a', x: 300 }), item({ id: 'b', x: 404 })], VIEW, 28);
    expect(apart.map((c) => c.id)).toEqual(['a', 'b']);
  });
});

describe('tierOf', () => {
  test('boundaries', () => {
    expect(tierOf(0)).toBe('full');
    expect(tierOf(44.999)).toBe('full');
    expect(tierOf(45)).toBe('label');
    expect(tierOf(109.999)).toBe('label');
    expect(tierOf(110)).toBe('none');
    expect(tierOf(500)).toBe('none');
  });
});

describe('placeClear', () => {
  const vp = { w: 1000, h: 800 };
  const size = { w: 100, h: 40 };
  const bar = { left: 0, right: 1000, top: 0, bottom: 60 };
  test('above its anchor when clear', () => {
    expect(placeClear({ x: 500, y: 300 }, size, vp, [bar])).toEqual({ left: 450, top: 260, hung: true });
  });
  test('never covers its anchor, and prefers spots clear of other chips', () => {
    const anchor = { left: 440, right: 560, top: 230, bottom: 330 }; // the token and its chip, padded
    const above = placeClear({ x: 500, y: 300 }, size, vp, [], [anchor]);
    const r = { left: above.left, right: above.left + size.w, top: above.top, bottom: above.top + size.h };
    expect(r.right <= anchor.left || r.left >= anchor.right || r.bottom <= anchor.top || r.top >= anchor.bottom).toBe(
      true,
    );
    const chip = { left: 400, right: 600, top: 150, bottom: 225 }; // another chip where it would stand
    const soft = placeClear({ x: 500, y: 300 }, size, vp, [], [anchor], [chip]);
    expect(
      soft.top < chip.bottom &&
        soft.top + size.h > chip.top &&
        soft.left < chip.right &&
        soft.left + size.w > chip.left,
    ).toBe(false);
    // Nothing else fits: the anchor still wins over the soft rects.
    const hemmed = placeClear(
      { x: 500, y: 300 },
      size,
      vp,
      [],
      [anchor],
      [{ left: 0, right: 1000, top: 0, bottom: 800 }],
    );
    expect(
      hemmed.top + size.h <= anchor.top ||
        hemmed.left + size.w <= anchor.left ||
        hemmed.left >= anchor.right ||
        hemmed.top >= anchor.bottom,
    ).toBe(true);
  });
  test('is not hung when the anchor is near an edge (the card is clamped)', () => {
    expect(placeClear({ x: 500, y: 20 }, size, vp, []).hung).toBe(false);
    expect(placeClear({ x: 10, y: 400 }, size, vp, []).hung).toBe(false);
  });
  test('moves beside the anchor off a panel, and stays on screen', () => {
    const p = placeClear({ x: 500, y: 70 }, size, vp, [bar]);
    expect(p.hung).toBe(false);
    expect(p.top).toBeGreaterThan(60);
    const edge = placeClear({ x: 990, y: 400 }, size, vp, [{ left: 900, right: 1000, top: 300, bottom: 420 }]);
    expect(edge.left + size.w).toBeLessThanOrEqual(vp.w);
  });
});
