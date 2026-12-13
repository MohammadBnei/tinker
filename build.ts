// The Build-mode tools (Place, Link, Move) and the edit panel. DOM only: it reads and writes the
// sandbox through the same wishes the agent tools call, and never touches the model directly.

import type { Actions } from './actions';
import type { LinkKind } from './model';
import { PRESET_NAMES, PRESETS } from './presets';
import type { SpikeRenderer } from './render';
import { RULES, ruleText } from './rules';
import type { Sandbox } from './sandbox';
import type { Form } from './style';

/** `view` is the Explore control view: no editing, a tap presses a button or selects. */
export type BuildTool = 'place' | 'link' | 'move' | 'view';

const FORMS: readonly Form[] = ['orb', 'cube', 'slab', 'spike', 'ring'];
const LINK_KINDS: readonly LinkKind[] = ['related', 'causes', 'flows'];
const TAP_PX = 5;

export interface BuildUI {
  tool(): BuildTool;
  setTool(next: BuildTool): void;
  /** What a tap on a thing does: press it while playing (when not placing), else select it. */
  tapThing(id: string): void;
  setVisible(visible: boolean): void;
  /** Presses a button thing; in the play view a paused world is started first. */
  press(id: string): Promise<void>;
  render(): void;
  closeSheet(): void;
  /** `cardId`: the press began on that thing's card, which the canvas cannot pick. */
  onPointerDown(event: PointerEvent, cardId?: string): boolean;
  onPointerMove(event: PointerEvent): void;
  onPointerUp(event: PointerEvent): boolean;
  onPointerCancel(): void;
  onEscape(): boolean;
}

export interface BuildDeps {
  sandbox: Sandbox;
  actions: Actions;
  view: SpikeRenderer;
  toolbar: HTMLElement;
  sheet: HTMLElement;
  onChange: () => void;
  /** A hover change only moves the HUD line; it must not rebuild the edit panel. */
  onHover: () => void;
  /** A button thing was pressed from anywhere (strip, card, scene, info card). */
  onPress?: (id: string) => void;
  /** Shows a short message (a refused wish, a blocked press). */
  notify?: (message: string) => void;
  /** True while a win or fail banner shows: the run is over until Try again. */
  ended?: () => boolean;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.addEventListener('click', onClick);
  return el;
}

export function createBuildUI(deps: BuildDeps): BuildUI {
  const { sandbox, actions, view, toolbar, sheet, onChange, onHover, onPress, notify, ended } = deps;
  const model = sandbox.buildModel;

  const MOVE_THROTTLE_MS = 100;

  let tool: BuildTool = 'place';
  let lastKind: LinkKind = 'causes';
  let paletteOpen = false;
  let palettePoint: { x: number; z: number } | null = null;
  let presetsOpen = false;
  let down: {
    x: number;
    y: number;
    id: string | null;
    moved: boolean;
    dragging: boolean;
    /** The press began on a card: a tap is the card's own click, not a canvas pick. */
    card: boolean;
  } | null = null;
  let moveCell: { x: number; z: number } | null = null;
  let lastMoveAt = 0;

  function tolerance(event: PointerEvent): number {
    return event.pointerType === 'touch' ? 24 : 0;
  }

  function select(id: string | null): void {
    model.setSelected(id);
    if (!id) model.setHovered(null);
    paletteOpen = false;
    view.refresh();
    render();
    onChange();
  }

  function setTool(next: BuildTool): void {
    tool = next;
    paletteOpen = false;
    render();
  }

  function closeSheet(): void {
    paletteOpen = false;
    presetsOpen = false;
    sheet.hidden = true;
  }

  function showSheet(): void {
    sheet.hidden = false;
  }

  function thingOf(id: string | null) {
    return id ? model.thing(id) : undefined;
  }

  function linkOf(id: string | null) {
    return id ? model.link(id) : undefined;
  }

  // There is no `set_link_kind` or `flip` tool (the table stays at 15). Locally the wish keeps the
  // link's id; live it is unlink + link, and a failed link re-links the original so it is never lost.
  async function setLinkKind(id: string, kind: LinkKind): Promise<void> {
    const link = linkOf(id);
    if (!link) return;
    if (!actions.live()) {
      const r = sandbox.setLinkKind(id, kind);
      if ('error' in r) notify?.(r.error);
      return;
    }
    await actions.call('sandbox.unlink', { id });
    const made = await actions.call('sandbox.link', { a: link.a, b: link.b, kind });
    if (typeof made.id === 'string') select(made.id);
    else await actions.call('sandbox.link', { a: link.a, b: link.b, kind: link.kind });
  }

  async function flipLink(id: string): Promise<void> {
    const link = linkOf(id);
    if (!link) return;
    if (!actions.live()) {
      const r = sandbox.flip(id);
      if ('error' in r) notify?.(r.error);
      return;
    }
    await actions.call('sandbox.unlink', { id });
    const made = await actions.call('sandbox.link', { a: link.b, b: link.a, kind: link.kind });
    if (typeof made.id === 'string') select(made.id);
    else await actions.call('sandbox.link', { a: link.a, b: link.b, kind: link.kind });
  }

  // A Move drag in live mode sends `sandbox.move` at most every 100 ms, then once on pointerup.
  function moveLive(id: string, x: number, z: number): void {
    if (!actions.live()) {
      sandbox.moveLive(id, x, z);
      return;
    }
    const now = performance.now();
    if (now - lastMoveAt < MOVE_THROTTLE_MS) return;
    lastMoveAt = now;
    void actions.call('sandbox.move', { id, x, z });
  }

  async function commitMove(id: string): Promise<void> {
    if (!actions.live()) {
      sandbox.commit();
      return;
    }
    if (moveCell) await actions.call('sandbox.move', { id, x: moveCell.x, z: moveCell.z });
  }

  // The sheet's title with a ✕ that deselects (and so closes the sheet).
  function heading(text: string): HTMLDivElement {
    const h = document.createElement('h2');
    h.textContent = text;
    const close = button('✕', () => {
      presetsOpen = false;
      select(null);
    });
    close.className = 'sheet-close';
    close.setAttribute('aria-label', 'close');
    const head = document.createElement('div');
    head.className = 'sheet-head';
    head.append(h, close);
    return head;
  }

  function row(...children: Node[]): HTMLDivElement {
    const div = document.createElement('div');
    div.className = 'row';
    for (const c of children) div.append(c);
    return div;
  }

  function renderThingPanel(id: string): void {
    const thing = thingOf(id);
    if (!thing) return;
    sheet.replaceChildren(heading(`Thing · ${thing.rule}`));
    const rules = document.createElement('div');
    rules.className = 'row';
    for (const rule of RULES) {
      const el = button(rule, () => {
        void actions.call('sandbox.set_rule', { id, rule });
      });
      el.setAttribute('aria-pressed', String(thing.rule === rule));
      rules.append(el);
    }
    const label = document.createElement('input');
    label.type = 'text';
    label.value = thing.label;
    label.setAttribute('aria-label', 'label');
    label.addEventListener('change', () => {
      void actions.call('sandbox.set_label', { id, label: label.value });
    });
    const del = button('Delete', async () => {
      if (!confirm(`Delete ${thing.label}?`)) return;
      await actions.call('sandbox.remove', { id });
      select(null);
    });
    sheet.append(rules, row(label), row(del));
  }

  function renderLinkPanel(id: string): void {
    const link = linkOf(id);
    if (!link) return;
    sheet.replaceChildren(heading('Link'));
    const kinds = document.createElement('div');
    kinds.className = 'row';
    for (const kind of LINK_KINDS) {
      const el = button(kind, () => {
        lastKind = kind;
        void setLinkKind(id, kind);
      });
      el.setAttribute('aria-pressed', String(link.kind === kind));
      kinds.append(el);
    }
    const flip = button('Flip direction', () => {
      void flipLink(id);
    });
    const del = button('Delete', async () => {
      if (!confirm('Delete this link?')) return;
      await actions.call('sandbox.unlink', { id });
      select(null);
    });
    sheet.append(kinds, row(flip, del));
  }

  function renderPalette(): void {
    sheet.replaceChildren(heading('Place a form'));
    const forms = document.createElement('div');
    forms.className = 'row';
    for (const form of FORMS) {
      forms.append(
        button(form, async () => {
          const point = palettePoint ?? { x: 0, z: 0 };
          const made = await actions.call('sandbox.place', { form, x: point.x, z: point.z });
          paletteOpen = false;
          if (typeof made.id === 'string') select(made.id);
          else closeSheet();
        }),
      );
    }
    const cancel = button('Cancel', () => {
      paletteOpen = false;
      render();
    });
    sheet.append(forms, row(cancel));
  }

  function renderPresets(): void {
    sheet.replaceChildren(heading('Presets'));
    const list = document.createElement('div');
    list.className = 'row';
    for (const name of PRESET_NAMES) {
      list.append(
        button(PRESETS[name].title, async () => {
          if (model.things.length > 0 && !confirm(`Replace the current world with ${PRESETS[name].title}?`)) return;
          await actions.call('sandbox.load_preset', { name });
          presetsOpen = false;
          select(null);
          // Open framed on the whole circuit, so a phone starts on it too.
          view.frameAll();
        }),
      );
    }
    const cancel = button('Cancel', () => {
      presetsOpen = false;
      render();
    });
    sheet.append(list, row(cancel));
  }

  // Explore's read-only panel: what the thing is, its state now, what feeds it, what it feeds, and
  // why it last changed (from the sim's history, the server's when live).
  // Why-lines come from the history tool (the server's when live); fetch at most twice a second
  // and render from the cache, since the panel re-renders on every tick.
  let why: { id: string; at: number; entries: { tick: number; kind: string; links: string[] }[] } | null = null;
  let fetching = false;
  function refreshWhy(id: string): void {
    if (fetching || (why && why.id === id && Date.now() - why.at < 500)) return;
    fetching = true;
    void actions
      .call('sandbox.history', {})
      .then((res) => {
        const entries = (
          (res as { entries?: { tick: number; id: string; kind: string; links: string[] }[] }).entries ?? []
        )
          .filter((e) => e.id === id)
          .slice(-3)
          .reverse();
        why = { id, at: Date.now(), entries };
        if (model.state.selected === id) render();
      })
      .catch(() => {})
      .finally(() => {
        fetching = false;
      });
  }
  function renderInfo(id: string): void {
    refreshWhy(id); // self-throttled to 2/s, runs only while a card is open
    const thing = thingOf(id);
    if (!thing) return;
    const label = (tid: string): string => thingOf(tid)?.label ?? tid;
    const ins = model.links.filter((l) => l.b === id).map((l) => label(l.a));
    const outs = model.links.filter((l) => l.a === id).map((l) => label(l.b));
    // Same source as the scene: the server's snapshot when live, the local sim otherwise.
    const on = actions.live()
      ? (sandbox.look().things.find((t) => t.id === id)?.on ?? false)
      : sandbox.simInfo().on.has(id);
    const line = (text: string): HTMLParagraphElement => {
      const el = document.createElement('p');
      el.textContent = text;
      return el;
    };
    const lines: Node[] = [
      line(`${thing.rule}: ${ruleText(thing.rule, thing.delay)}`),
      line(`now: ${on ? 'ON' : 'off'}`),
      line(`fed by: ${ins.join(', ') || 'nothing'}`),
      line(`feeds: ${outs.join(', ') || 'nothing'}`),
    ];
    if (why && why.id === id) {
      for (const e of why.entries) {
        const from = e.links.map((lid) => label(model.link(lid)?.a ?? lid)).join(', ');
        lines.push(line(`tick ${e.tick}: ${e.kind}${from ? ` because of ${from}` : ''}`));
      }
      if (why.entries.length === 0) lines.push(line('no change yet'));
    }
    if (thing.rule === 'button') {
      lines.push(row(button(`▶ press ${thing.label}`, () => void press(id))));
    }
    // The card re-renders on every tick: leave the DOM alone unless its text changed, so a click
    // that began on a button is not dropped by a rebuild.
    const key = lines.map((n) => n.textContent).join('\n') + thing.label;
    if (sheet.dataset.key === `${id}|${key}`) return;
    sheet.dataset.key = `${id}|${key}`;
    sheet.replaceChildren(heading(thing.label), ...lines);
  }

  function render(): void {
    if (tool !== 'view') delete sheet.dataset.key;
    for (const el of toolbar.querySelectorAll<HTMLButtonElement>('button[data-tool]')) {
      el.setAttribute('aria-pressed', String(el.dataset.tool === tool));
    }
    sheet.classList.toggle('info', tool === 'view');
    if (tool === 'view') {
      const sel = model.state.selected;
      if (sel && thingOf(sel)) {
        showSheet();
        renderInfo(sel);
      } else closeSheet();
      return;
    }

    const selected = model.state.selected;
    if (presetsOpen) {
      showSheet();
      renderPresets();
      return;
    }
    if (selected && thingOf(selected)) {
      showSheet();
      renderThingPanel(selected);
      return;
    }
    if (selected && linkOf(selected)) {
      showSheet();
      renderLinkPanel(selected);
      return;
    }
    if (paletteOpen) {
      showSheet();
      renderPalette();
      return;
    }
    closeSheet();
  }

  function openPalette(point: { x: number; z: number } | null): void {
    paletteOpen = true;
    palettePoint = point;
    model.setSelected(null);
    view.refresh();
    render();
  }

  async function press(id: string): Promise<void> {
    if (ended?.()) {
      notify?.('Press Try again to play again');
      return;
    }
    if (tool === 'view' && !sandbox.playing()) await actions.call('sandbox.play');
    onPress?.(id);
    await actions.call('sandbox.press', { id });
  }

  // A tap on a thing and a tap on its card share this: press it while playing (unless placing),
  // otherwise select it.
  function tapThing(id: string): void {
    const thing = thingOf(id);
    if (!thing) return;
    if (thing.rule === 'button' && (tool === 'view' || (tool !== 'place' && sandbox.playing()))) {
      void press(id);
      if (tool !== 'view') return;
    }
    // Link: a second tap on another thing links the selected one to it.
    const from = model.state.selected;
    if (tool === 'link' && from && from !== id && thingOf(from)) {
      void actions.call('sandbox.link', { a: from, b: id, kind: lastKind }).then((made) => {
        if (typeof made.id === 'string') select(made.id);
      });
      return;
    }
    select(id);
  }

  function tap(clientX: number, clientY: number, pointerType: string): void {
    const id = view.pick(clientX, clientY, pointerType === 'touch' ? 24 : 0);
    if (id && thingOf(id)) {
      tapThing(id);
      return;
    }
    if (tool === 'view') {
      select(null);
      return;
    }
    const link = view.pickLink(clientX, clientY, 12);
    if (link) {
      select(link);
      return;
    }
    if (tool === 'place') openPalette(view.groundPoint(clientX, clientY));
    else select(null);
  }

  // The card under a screen point, for a drag released over a card (the canvas cannot pick it).
  function cardIdAt(x: number, y: number): string | null {
    return document.elementFromPoint(x, y)?.closest<HTMLElement>('.card')?.dataset.id ?? null;
  }

  function onPointerDown(event: PointerEvent, cardId?: string): boolean {
    if (event.pointerType === 'mouse' && event.button !== 0) return false;
    const id = cardId ?? view.pick(event.clientX, event.clientY, tolerance(event));
    down = { x: event.clientX, y: event.clientY, id, moved: false, dragging: false, card: cardId !== undefined };
    moveCell = null;
    if (id && (tool === 'link' || tool === 'move' || tool === 'view')) {
      // Hold the camera still for the whole press; only a real drag moves the thing, a tap selects.
      down.dragging = true;
      view.controls.enabled = false;
      if (tool === 'link') {
        view.beginLink(id);
      } else {
        // A new drag sends its first move at once, not up to 100 ms late.
        lastMoveAt = 0;
        // Start the cell at the thing's own cell, so a drag inside it writes nothing at all.
        const p = sandbox.buildLayout.position(id);
        moveCell = { x: Math.round(p.x), z: Math.round(p.z) };
      }
    }
    // Only a drag of a thing owns the press; anything else also reaches the camera, so a drag on
    // empty ground (or on a thing in the view tool) orbits. A tap is still read on pointerup.
    return down.dragging;
  }

  function onPointerMove(event: PointerEvent): void {
    if (down) {
      if (!down.moved && Math.hypot(event.clientX - down.x, event.clientY - down.y) >= TAP_PX) down.moved = true;
      if (down.dragging && down.id) {
        if (tool === 'link') {
          view.dragLinkTo(event.clientX, event.clientY);
        } else if ((tool === 'move' || tool === 'view') && down.moved) {
          const point = view.groundPoint(event.clientX, event.clientY);
          if (point) {
            const cell = { x: Math.round(point.x), z: Math.round(point.z) };
            // The move is snapped to the grid: a pointer still inside the same cell writes nothing.
            if (!moveCell || moveCell.x !== cell.x || moveCell.z !== cell.z) {
              moveCell = cell;
              moveLive(down.id, cell.x, cell.z);
            }
          }
        }
      }
      return;
    }
    if (event.pointerType !== 'mouse') return;
    const id = view.pick(event.clientX, event.clientY, 0);
    if (id !== model.state.hovered) {
      model.setHovered(id);
      onHover();
    }
  }

  function onPointerUp(event: PointerEvent): boolean {
    if (!down) return false;
    const state = down;
    down = null;
    // A release over the sheet or toolbar is that control's own tap, never a canvas tap: it must
    // not open the palette or place a thing. (A drag still ends below.)
    const onUI = event.target instanceof Element && event.target.closest('#sheet, #toolbar, #hud, #ending') !== null;
    if (onUI && !state.dragging) return false;
    if (state.dragging) {
      view.endLink();
      view.controls.enabled = true;
      if (tool === 'link' && state.id) {
        const target =
          cardIdAt(event.clientX, event.clientY) ?? view.pick(event.clientX, event.clientY, tolerance(event));
        if (state.moved && target && target !== state.id) {
          void actions.call('sandbox.link', { a: state.id, b: target, kind: lastKind });
        } else if (!state.moved && !state.card) {
          tap(event.clientX, event.clientY, event.pointerType);
        }
      } else if ((tool === 'move' || tool === 'view') && state.id) {
        // A drag has already moved the thing live; a tap never did, so it selects or presses.
        if (state.moved) void commitMove(state.id);
        else if (!state.card) tap(event.clientX, event.clientY, event.pointerType);
      }
      return true;
    }
    if (!state.moved && !state.card) tap(event.clientX, event.clientY, event.pointerType);
    return true;
  }

  function onPointerCancel(): void {
    if (!down) return;
    if (down.dragging) {
      view.endLink();
      view.controls.enabled = true;
      if ((tool === 'move' || tool === 'view') && down.id && down.moved) void commitMove(down.id);
    }
    down = null;
  }

  function onEscape(): boolean {
    if (down?.dragging) {
      onPointerCancel();
      return true;
    }
    if (!sheet.hidden) {
      if (tool === 'view') select(null);
      else closeSheet();
      return true;
    }
    if (model.state.selected) {
      select(null);
      return true;
    }
    return false;
  }

  // The toolbar.
  for (const el of toolbar.querySelectorAll<HTMLButtonElement>('button[data-tool]')) {
    el.addEventListener('click', () => setTool(el.dataset.tool as BuildTool));
  }
  toolbar.querySelector('#tidy')?.addEventListener('click', () => {
    sandbox.buildLayout.tidy();
    view.refresh();
  });
  toolbar.querySelector('#presets')?.addEventListener('click', () => {
    presetsOpen = true;
    render();
  });
  toolbar.querySelector('#frame')?.addEventListener('click', () => {
    view.frameAll();
  });

  render();

  return {
    tool: () => tool,
    setTool,
    tapThing,
    press,
    setVisible(visible) {
      toolbar.hidden = !visible;
      if (!visible) closeSheet();
    },
    render,
    closeSheet,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onEscape,
  };
}
