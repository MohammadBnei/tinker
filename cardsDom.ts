// The DOM layer over the pure placement: a pool of card nodes keyed by thing id over the canvas.
// Every frame only `transform` and `opacity` are written; text, class, `hidden` and `dataset.id`
// change only when they must, and no layout is read per frame.
//
// A card hangs from its thing's top: `view.screenOf(id)` gives the bottom-centre anchor, and the
// card is drawn above it with a small pointer triangle underneath.

import { CARD_PRIORITY, type CardItem, type PlacedCard, placeCards, placeClear, type Rect, tierOf } from './cards';
import type { Model, Thing } from './render';
import { type Mode, type SimInfo, statusOf } from './style';
import { STATUS_GLYPH, STATUS_HUE, type Status } from './theme';

export type LabelMode = 'all' | 'selected' | 'off';

export interface CardInput {
  /** The world to read: Build (or its live mirror) in Build, the seeded cloud in Explore. */
  model: Model;
  mode: Mode;
  sim: SimInfo | null;
  /** The screen point a thing's card hangs from, or null behind the camera. */
  screenOf(id: string): { x: number; y: number; depth: number } | null;
  labelMode: LabelMode;
  /** The why lines the selected card carries (desktop: the side sheet then leaves them out). */
  why?: readonly string[];
  /** What the selected card is about, when that is not the thing it hangs from (an item: its name, not its node). */
  title?: string;
  /** The buttons the selected card carries (why, switch, close); moved into it, so the card is the one place. */
  tools?: HTMLElement | null;
  /** The panels over the map: the selected card keeps clear of them and stays on screen. */
  avoid?: readonly Rect[];
  /** What the selected card is about (its token and chip, or its mesh and label): the card never covers it. */
  keep?: readonly Rect[];
  /** Other chips: the selected card stands clear of them when it can. */
  soft?: readonly Rect[];
}

export interface CardsDom {
  update(input: CardInput): void;
  /** The span the selected card carries its buttons in. */
  tools: HTMLElement;
  dispose(): void;
}

/** The most card nodes ever created: reused, never recreated per frame. */
export const CARD_POOL = 60;
export const DESKTOP_CAP = 28;
export const PHONE_CAP = 12;
export const PHONE_WIDTH = 600;
/** The size a thing's card is placed with until its node has measured its own content. */
const DEFAULT_W = 96;
const DEFAULT_H = 24;

interface CardNode {
  el: HTMLDivElement;
  dot: HTMLSpanElement;
  label: HTMLSpanElement;
  chip: HTMLSpanElement;
  why: HTMLOListElement;
  /** The thing this node serves, or null while it sits on the free list. */
  id: string | null;
  /** The content the node currently shows, so it is rewritten only when that changes. */
  key: string;
  /** The measured size, cached so placement never reads layout per frame. */
  w: number;
  h: number;
}

/** A thing that wants a card: the pure placement's item plus the content it would show. */
interface Candidate extends CardItem {
  key: string;
  tier: 'full' | 'label';
  label: string;
  rule: string;
  status: Status | null;
  on: boolean;
  selected: boolean;
  why: readonly string[];
}

function hex(colour: number): string {
  return `#${colour.toString(16).padStart(6, '0')}`;
}

/** Every candidate on screen keeps its card; one that overlaps an earlier card slides up past it. */
function stackAll(items: Candidate[], viewport: { w: number; h: number }): PlacedCard[] {
  const placed: PlacedCard[] = [];
  const sorted = items.filter((it) => it.depth > 0).sort((a, b) => a.priority - b.priority || a.depth - b.depth);
  for (const it of sorted) {
    let y = it.y;
    const hit = () => placed.find((o) => Math.abs(o.x - it.x) < (o.w + it.w) / 2 && y - it.h < o.y && o.y - o.h < y);
    for (let other = hit(); other && y > it.h; other = hit()) y = other.y - other.h - 2;
    if (it.priority !== CARD_PRIORITY.selected && (it.x < 0 || it.x > viewport.w || y < 0)) continue;
    placed.push({ id: it.id, x: it.x, y, w: it.w, h: it.h, depth: it.depth, priority: it.priority });
  }
  return placed;
}

export function createCardsDom(
  container: HTMLElement,
  onPick: (id: string) => void,
  /** A press on a card: the build UI starts its drag from the card's thing. */
  onDown?: (id: string, event: PointerEvent) => void,
): CardsDom {
  let downAt: { x: number; y: number } | null = null;
  const pool: CardNode[] = [];
  const free: CardNode[] = [];
  const byId = new Map<string, CardNode>();

  function pickFrom(el: HTMLDivElement): void {
    const id = el.dataset.id;
    if (id) onPick(id);
  }

  for (let i = 0; i < CARD_POOL; i++) {
    const el = document.createElement('div');
    el.className = 'card';
    el.hidden = true;
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'card-label';
    label.id = `card-label-${i}`;
    const chip = document.createElement('span');
    chip.className = 'chip';
    const why = document.createElement('ol');
    why.className = 'card-why';
    why.hidden = true;
    el.append(dot, label, chip, why);
    container.append(el);
    // A press on a card must not start an orbit on the canvas behind it; it starts the thing's drag.
    el.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
      downAt = { x: event.clientX, y: event.clientY };
      const id = el.dataset.id;
      if (id) onDown?.(id, event);
    });
    // A drag that began on a card already moved or linked: its click must not also pick.
    el.addEventListener('click', (event) => {
      if ((event.target as Element).closest('button')) return;
      const far = downAt !== null && Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y) >= 5;
      downAt = null;
      if (!far) pickFrom(el);
    });
    // The card is a button: Enter or Space acts exactly like a click.
    el.addEventListener('keydown', (event) => {
      if ((event.key !== 'Enter' && event.key !== ' ') || (event.target as Element).closest('button')) return;
      event.preventDefault();
      pickFrom(el);
    });
    const node: CardNode = { el, dot, label, chip, why, id: null, key: '', w: 0, h: 0 };
    pool.push(node);
    free.push(node);
  }

  const linkEl = document.createElement('div');
  linkEl.className = 'card link-card';
  linkEl.hidden = true;
  const linkLabel = document.createElement('span');
  linkLabel.className = 'card-label';
  linkEl.append(linkLabel);
  container.append(linkEl);

  let linkKey = '';
  let linkW = 0;
  let linkH = 0;

  /** Takes a node for `id`: a free one, else the oldest node whose thing is not placed this frame. */
  function acquire(id: string, placedIds: ReadonlySet<string>): CardNode | null {
    let node = free.pop();
    if (!node) {
      for (const [otherId, other] of byId) {
        if (placedIds.has(otherId)) continue;
        byId.delete(otherId);
        node = other;
        break;
      }
    }
    if (!node) return null;
    node.id = id;
    // The content (and the measured size) belong to another thing: rewrite and re-measure.
    node.key = '';
    node.el.dataset.id = id;
    byId.set(id, node);
    return node;
  }

  /** Returns a deleted thing's node to the free list. */
  function release(node: CardNode): void {
    node.id = null;
    node.key = '';
    node.el.hidden = true;
    node.el.style.opacity = '0';
    delete node.el.dataset.id;
    free.push(node);
  }

  function contentOf(thing: Thing, tier: 'full' | 'label', mode: Mode): { label: string; rule: string; key: string } {
    const label = thing.label || `${thing.rule} ${thing.id}`;
    const text = mode === 'explore' ? `${label} · ${thing.kind}` : label;
    return { label: text, rule: thing.rule, key: `${tier}|${mode}|${text}|${thing.rule}` };
  }

  function update(input: CardInput): void {
    const { model, mode, sim, labelMode } = input;
    const state = model.state;
    const selected = state.selected;
    const hovered = state.hovered;
    const cap = window.innerWidth < PHONE_WIDTH ? PHONE_CAP : DESKTOP_CAP;

    // Every thing in the world (up to THING_CAP) is a candidate; the sort and the cap, not the
    // array order, decide who gets a node, so a selected thing past the pool size still wins.
    const present = new Set<string>();
    for (const thing of model.things) present.add(thing.id);

    const candidates: Candidate[] = [];
    if (labelMode !== 'off') {
      for (const thing of model.things) {
        if (labelMode === 'selected' && thing.id !== selected && thing.id !== hovered) continue;
        // The selected card is never dropped: behind the camera it stands at the middle, placeClear clamps it on screen.
        const at =
          input.screenOf(thing.id) ??
          (thing.id === selected ? { x: window.innerWidth / 2, y: window.innerHeight / 2, depth: 1 } : null);
        if (!at) continue;
        // A framed world is far away: every card still shows its label.
        const tier = tierOf(at.depth) === 'full' ? 'full' : 'label';
        const on = mode === 'build' && (sim?.on.has(thing.id) ?? false);
        const isSelected = thing.id === selected;
        const status = statusOf(thing, mode, sim);
        const priority = isSelected
          ? CARD_PRIORITY.selected
          : thing.id === hovered
            ? CARD_PRIORITY.hovered
            : on
              ? CARD_PRIORITY.on
              : CARD_PRIORITY.rest;
        const content = contentOf(thing, tier, mode);
        const cached = byId.get(thing.id);
        candidates.push({
          id: thing.id,
          x: at.x,
          y: at.y,
          depth: at.depth,
          // The node's cached size while it has one; a default on a thing's first frame.
          w: cached?.w || DEFAULT_W,
          h: cached?.h || DEFAULT_H,
          priority,
          key: `${content.key}|${on}|${isSelected}|${status}|${isSelected ? `${input.title ?? ''}|${input.tools ? 1 : 0}|${(input.why ?? []).join('\n')}` : ''}`,
          tier,
          label: isSelected && input.title ? input.title : content.label,
          rule: content.rule,
          status,
          on,
          selected: isSelected,
          why: isSelected ? (input.why ?? []) : [],
        });
      }
    }

    const viewport = { w: window.innerWidth, h: window.innerHeight };
    // All shows every card: overlaps are nudged up instead of dropped. Selected culls as before.
    const placed = labelMode === 'all' ? stackAll(candidates, viewport) : placeCards(candidates, viewport, cap);
    const placedIds = new Set(placed.map((c) => c.id));
    const candidateById = new Map(candidates.map((c) => [c.id, c]));

    // Release the nodes of things the world no longer has, so a new thing can take one.
    for (const [id, node] of byId) {
      if (present.has(id)) continue;
      byId.delete(id);
      release(node);
    }

    // Pass one: give every placed card its node and write the content only where it changed.
    const shown = new Set<CardNode>();
    const changed: CardNode[] = [];
    for (const card of placed) {
      const cand = candidateById.get(card.id);
      if (!cand) continue;
      let node = byId.get(card.id);
      if (!node) {
        node = acquire(card.id, placedIds);
        if (!node) continue;
      }
      shown.add(node);
      // A placed card may be shown; it is never shown just to be hidden again this frame.
      if (node.el.hidden) node.el.hidden = false;
      if (node.key === cand.key) continue;
      node.key = cand.key;
      node.label.textContent = cand.label;
      // A hung selected card carries buttons and why lines: a group named by its title, so they are read (a button's name hides them).
      if (cand.selected && input.tools) {
        node.el.setAttribute('role', 'group');
        node.el.setAttribute('aria-labelledby', node.label.id);
        node.el.removeAttribute('aria-label');
      } else {
        node.el.setAttribute('role', 'button');
        node.el.removeAttribute('aria-labelledby');
        node.el.setAttribute('aria-label', cand.status ? `${cand.label}, ${cand.status}` : cand.label);
      }
      node.dot.hidden = cand.status === null;
      if (cand.status) {
        node.dot.textContent = STATUS_GLYPH[cand.status];
        node.dot.style.color = hex(STATUS_HUE[cand.status]);
      }
      node.chip.hidden = cand.tier !== 'full' || (cand.selected && !!input.title);
      node.chip.textContent = cand.rule;
      node.el.classList.toggle('on', cand.on);
      node.el.classList.toggle('selected', cand.selected);
      node.why.hidden = cand.why.length === 0;
      node.why.replaceChildren(
        ...cand.why.map((line) => {
          const li = document.createElement('li');
          li.textContent = line;
          return li;
        }),
      );
      changed.push(node);
    }
    // The selected card carries its buttons, before the why lines; they are measured with it.
    if (input.tools) {
      const sel = selected ? byId.get(selected) : undefined;
      if (sel && shown.has(sel) && input.tools.parentElement !== sel.el) {
        sel.el.insertBefore(input.tools, sel.why);
        if (!changed.includes(sel)) changed.push(sel);
      }
    }
    // One batch read for the nodes whose content changed, never a per-frame layout read.
    for (const node of changed) {
      node.w = node.el.offsetWidth || DEFAULT_W;
      node.h = node.el.offsetHeight || DEFAULT_H;
    }

    // Pass two: per frame only transform and opacity, for the cards placement kept.
    for (const card of placed) {
      const node = byId.get(card.id);
      if (!node || !shown.has(node)) continue;
      const at = placeClear(
        card,
        node,
        viewport,
        input.avoid ?? [],
        card.priority === CARD_PRIORITY.selected ? input.keep : undefined,
        card.priority === CARD_PRIORITY.selected ? input.soft : undefined,
      );
      // ponytail: the selected card keeps clear of its anchor, so it is mostly moved and its pointer is mostly hidden: accepted, a pointer to a spot it avoids would mislead.
      node.el.classList.toggle('moved', !at.hung);
      node.el.style.transform = `translate3d(${at.left}px, ${at.top}px, 0)`;
      node.el.style.opacity = '1';
    }
    // A card that did not survive placement is hidden here, once, not shown and hidden in a frame.
    for (const node of pool) {
      if (shown.has(node) || node.el.hidden) continue;
      node.el.hidden = true;
      node.el.style.opacity = '0';
    }

    // The link chip: only for the selected link, at the midpoint of its two ends. Labels Off hides
    // it too.
    const link = labelMode !== 'off' && selected ? model.link(selected) : undefined;
    const a = link ? input.screenOf(link.a) : null;
    const b = link ? input.screenOf(link.b) : null;
    if (link && a && b) {
      if (linkEl.hidden) linkEl.hidden = false;
      const key = `link|${link.kind}`;
      if (linkKey !== key) {
        linkKey = key;
        linkLabel.textContent = link.kind;
        linkEl.className = `card link-card kind-${link.kind}`;
        linkW = linkEl.offsetWidth;
        linkH = linkEl.offsetHeight;
      }
      linkEl.style.transform = `translate3d(${(a.x + b.x) / 2 - linkW / 2}px, ${(a.y + b.y) / 2 - linkH / 2}px, 0)`;
      linkEl.style.opacity = '1';
    } else if (!linkEl.hidden) {
      linkEl.hidden = true;
    }
  }

  const tools = document.createElement('span');
  tools.className = 'card-tools';
  return {
    update,
    tools,
    dispose() {
      for (const n of pool) n.el.remove();
      linkEl.remove();
    },
  };
}
