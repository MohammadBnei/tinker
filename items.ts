// items.html: the thin debug page of the engine (world.ts). A tick loop and a preset picker (`?preset=queue`);
// everything shown comes from one view model, present.ts `present()`: the marks' states and fills
// (render.setNodeStates), the tokens (render.setItems), a label per mark, a chip per item, a press
// button per wish link, the status line and the list twin. A node's exits (which out-flow an item takes) are
// words in its card, never numbers on the map. Hit-testing (a click on a mark or a list row) uses the same node ids. A key field for the
// source presses; a chip, a mark or a row focuses an item, and a gated press acts on it (owner
// ruling 1, present.ts buttons). Every look (a state's glyph and hue, a form's shape, a key's colour) is the
// sandbox theme's (theme.ts); the view model carries names only. A world state Thing's label is its switch (the
// theme's switch glyph): a tap sends the owner's `set` (R6). The card shows the focused item's why-chain in plain
// words (present.ts whyCard), or a chosen mark's label and detail; "why" lights the links the chain walked for a
// moment (a toggle under reduced motion). Items at a node sit on it, stacked: two chips at most, then "+N", and the
// node's card lists them all. A token's shape is its identity slot (theme.ts IDENTITY_SHAPES); hue is status's.
// Every glyph is an inline SVG (theme.ts GLYPH_ICON), never a font glyph. Under 900 px wide (a phone) a timer
// arc shows only while something happens there, and a label is its first words (the card has the rest); the
// controls are one bar at the bottom. Play-test round 2: every label is laid out once per camera and window, by a
// fixed order, never per tick or per panel (layoutLabels): a tap target stays where the finger found it, and the
// card, the list and the menu are sheets over the map. One sheet at a time (Material bottom sheets).

import { LADDER, LADDER_PRESETS } from './ladder';
import { createLayoutAuthority } from './layout';
import { createModel } from './model';
import { type ItemDraw, type NodeState, type NodeView, present, type ViewModel, whyCard } from './present';
import { createSpikeRenderer, type Box as MarkBox, TOKEN_SIZE } from './render';
import type { Form } from './style';
import { GLYPH_ICON, NODE_STATE_HUE, SANDBOX_THEME, skinOf, themeFor } from './theme';
import { keyColour, ONE_X_TICK_MS } from './tokens';
import { eventLine, OWNER, type Route, step, told, type Wish, type WorldEvent, type WorldShape } from './world';
import { ONE_ITEM, WORLD_PRESETS } from './worlds';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const statusEl = document.getElementById('status') as HTMLElement;
const tickEl = document.getElementById('tick') as HTMLElement;
const pressesEl = document.getElementById('presses') as HTMLElement;
const labelsEl = document.getElementById('labels') as HTMLElement;
const leadersEl = document.getElementById('leaders') as unknown as SVGSVGElement;
const playBtn = document.getElementById('play') as HTMLButtonElement;
const presetEl = document.getElementById('preset') as HTMLSelectElement;
const keyEl = document.getElementById('key') as HTMLInputElement;
const chipsEl = document.getElementById('chips') as HTMLElement;
const listEl = document.getElementById('list') as HTMLOListElement;
const cardEl = document.getElementById('card') as HTMLElement;
const cardTitle = document.getElementById('card-title') as HTMLElement;
const cardLines = document.getElementById('card-lines') as HTMLOListElement;
const cardWhy = document.getElementById('card-why') as HTMLButtonElement;
const cardSwitch = document.getElementById('card-switch') as HTMLButtonElement;
const cardItems = document.getElementById('card-items') as HTMLElement;
const announceEl = document.getElementById('announce') as HTMLElement;
const barEl = document.getElementById('bar') as HTMLElement;
const menuBtn = document.getElementById('menu') as HTMLButtonElement;
const twinEl = document.getElementById('twin') as HTMLDetailsElement;
const stepBtn = document.getElementById('step') as HTMLButtonElement;
const hintEl = document.getElementById('hint') as HTMLElement;
const WORDS = SANDBOX_THEME.words ?? {};

const SVG_NS = 'http://www.w3.org/2000/svg';
/** A glyph's SVG: named (role img) where it stands for a word in text, else hidden (its button has the name). */
function icon(key: string, named = false): SVGSVGElement {
  const el = document.createElementNS(SVG_NS, 'svg');
  el.setAttribute('class', 'ico');
  el.setAttribute('viewBox', '0 0 16 16');
  el.innerHTML = GLYPH_ICON[key].svg; // ponytail: our own constants, never user text
  if (named) {
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', GLYPH_ICON[key].name);
  } else el.setAttribute('aria-hidden', 'true');
  return el;
}
/** The symbol glyphs a phone font may lack; the en dash and the arrows stay text. */
const GLYPHS = /([✓✕⧗⧉◆▶⏻])/u;
/** Text into el, each symbol glyph drawn as its named SVG. */
function setText(el: Element, text: string): void {
  el.replaceChildren(
    ...text
      .split(GLYPHS)
      .filter(Boolean)
      .map((p) => (GLYPHS.test(p) ? icon(p, true) : document.createTextNode(p))),
  );
}
for (const [id, key] of [
  ['home', 'home'],
  ['menu', 'more'],
  ['card-close', 'close'],
  ['help', 'help'],
  ['reset-layout', 'resetLayout'],
] as const)
  document.getElementById(id)?.append(icon(key));
playBtn.querySelector('.ico-slot')?.replaceWith(icon('▶'));
document.querySelector('#step .ico-slot')?.replaceWith(icon('step'));

/** A phone: the quiet map and the bottom bar (the CSS takes the same width). */
const phoneMq = matchMedia('(max-width: 899px)');
let phone = phoneMq.matches;
/** The bar bounds the camera's frame from below only where it is at the bottom (render.ts frameAll). */
const syncPhone = (): void => {
  phone = phoneMq.matches;
  barEl.toggleAttribute('data-frame-bottom', phone);
};
syncPhone();
function setMenu(open: boolean): void {
  menuBtn.setAttribute('aria-expanded', String(open));
  if (open && phone) twinEl.open = false; // one sheet at a time on a phone (Material bottom sheets)
}
menuBtn.addEventListener('click', () => {
  const open = menuBtn.getAttribute('aria-expanded') !== 'true';
  if (open && phone && !cardEl.hidden) closeCard();
  setMenu(open);
});
twinEl.addEventListener('toggle', () => {
  if (!twinEl.open || !phone) return;
  setMenu(false);
  if (!cardEl.hidden) closeCard();
});

// No preset: the ladder's first step (play-test round 3: the page opened on a free example, and nothing said "Learn").
const presetName = new URLSearchParams(location.search).get('preset') ?? 'ladder-1';
// Own keys only: `?preset=constructor` must never reach Object.prototype.
const own = <T>(r: Readonly<Record<string, T>>): T | undefined =>
  Object.hasOwn(r, presetName) ? r[presetName] : undefined;
const start: WorldShape = own(WORLD_PRESETS) ?? own(LADDER_PRESETS) ?? ONE_ITEM;
// The ladder's steps first, under "Learn", then the full examples (Factorio's tutorial list before free play).
const ladderStep = LADDER.find((s) => s.id === presetName);
for (const [label, names] of [
  ['Learn', LADDER.map((s) => s.id)],
  ['Examples', Object.keys(WORLD_PRESETS)],
] as const) {
  const group = document.createElement('optgroup');
  group.label = label;
  for (const name of names) {
    const step = LADDER.find((s) => s.id === name);
    group.append(new Option(step ? `${name.slice(7)}. ${step.title}` : name, name, false, name === presetName));
  }
  presetEl.append(group);
}
// ponytail: a new preset reloads the page, so the renderer is built once per world.
presetEl.addEventListener('change', () => {
  location.search = `?preset=${encodeURIComponent(presetEl.value)}`;
});

let world: WorldShape = start;
let log: WorldEvent[] = []; // this run's events (since the last reset): present() reads them
let wishes: Wish[] = []; // made during the current tick, ingested by the next step
let focus: string | undefined; // the focused item's subject: a gated press acts on it when it waits there
let picked: string | undefined; // a mark chosen with no item at it: the card shows its full text
// The status line was tapped: the card shows it in full, with the clock.
let statusCard = false;
let legendCard = false; // "?" was tapped: the card is the key to the marks and colours
/** An item's subject: its key without the version (`1@2` -> `1`). A chip, the status and the focus use it. */
const subjectOf = (key: string): string => key.split('@')[0];
const isFocused = (i: ItemDraw): boolean => focus !== undefined && subjectOf(i.key) === focus;
let playing = false;
let frac = 0; // 0..1 inside the current tick; kept on pause, so a paused token stays mid-link
let lastTickAt = 0;
// A Step while paused still plays its hop: frac runs 0 → 1 over STEP_MS, so the token is seen
// leaving the node instead of sitting inside its sphere.
const STEP_MS = 700;
let stepAt = -Infinity;
let vm: ViewModel = present(world, log, { frac, focus, words: WORDS });

/**
 * The ladder screen (ladder.ts, on a Learn step only), from shipped puzzle games: Portal 2's chamber sign ("step 3 of
 * 17" and the one new idea), Human Resource Machine's goal memo (the intro, opened on entry, one tap closes it) and
 * its goal pinned while you build (the task line, always in view), its "Success!" (the done strip, the answer
 * revealed), Opus Magnum's solved marks (the progress bar) and Baba Is You's open map (Next is never
 * locked; any step is a pick away). No failure state: a question stays open until its check passes. The check is
 * ladder.ts's `check(world, log)`, run after every tick; the projector only reads it.
 */
const ladderEl = document.getElementById('ladder') as HTMLElement;
const ladderTitle = document.getElementById('l-title') as HTMLButtonElement;
const ladderPrev = document.getElementById('l-prev') as HTMLButtonElement;
const ladderNext = document.getElementById('l-next') as HTMLButtonElement;
const ladderDots = document.getElementById('l-dots') as HTMLElement;
const ladderTask = document.getElementById('l-task') as HTMLElement;
const ladderIntro = document.getElementById('l-intro') as HTMLElement;
const ladderDone = document.getElementById('l-done') as HTMLElement;
/** Passed steps, per viewer: a list of step ids. Parsed as untrusted (only known ids); no storage still plays. */
const LADDER_KEY = 'tinker-ladder-v1';
function loadPassed(): Set<string> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(LADDER_KEY) ?? '[]');
    if (!Array.isArray(raw)) return new Set();
    return new Set(raw.filter((x): x is string => typeof x === 'string' && LADDER.some((s) => s.id === x)));
  } catch {
    return new Set();
  }
}
const passed = loadPassed();
let passedRun = false; // this run's check passed (Reset clears it; the progress stays)
const ladderAt = ladderStep ? LADDER.indexOf(ladderStep) : -1;
const goPreset = (name: string): void => {
  location.search = `?preset=${encodeURIComponent(name)}`;
};
/** The step's look: its number and title, the task, the done strip, the progress bar. */
function syncLadder(): void {
  if (!ladderStep) return;
  ladderDots.replaceChildren(
    ...LADDER.map((s, i) => {
      const d = document.createElement('span');
      d.classList.toggle('done', passed.has(s.id));
      d.classList.toggle('cur', i === ladderAt);
      return d;
    }),
  );
  if (passedRun === Boolean(ladderDone.firstChild)) return;
  // The done strip comes or goes, so the plate's height changes: the map and the labels keep clear of it.
  if (!passedRun) ladderDone.replaceChildren();
  else {
    const ok = document.createElement('span');
    ok.className = 'ok';
    setText(ok, '✓ Done');
    ladderDone.append(ok, document.createTextNode(` · ${ladderStep.answer}`));
  }
  reframe();
  relayout();
}
function checkLadder(): void {
  if (!ladderStep || passedRun || !ladderStep.check(world, log)) return;
  passedRun = true;
  passed.add(ladderStep.id);
  try {
    localStorage.setItem(LADDER_KEY, JSON.stringify([...passed]));
  } catch {
    // ponytail: no storage (a private window): the progress lasts until the reload.
  }
  syncLadder();
}
function setIntro(open: boolean): void {
  ladderIntro.hidden = !open;
  ladderTitle.setAttribute('aria-expanded', String(open));
  reframe(); // the plate's height changed: the map takes the room, the labels keep clear of it
  relayout();
}
if (ladderStep) {
  ladderEl.hidden = false;
  // The done cue's hue is the theme's win hue, always beside its glyph (never hue alone).
  document.documentElement.style.setProperty(
    '--win',
    `#${(NODE_STATE_HUE.win as number).toString(16).padStart(6, '0')}`,
  );
  const n = document.createElement('span');
  n.className = 'step';
  n.textContent = `step ${ladderAt + 1} of ${LADDER.length} · `;
  ladderTitle.append(n, ladderStep.title);
  ladderTitle.title = 'show the lesson';
  ladderTask.textContent = ladderStep.task;
  const intro = document.getElementById('l-intro-text') as HTMLElement;
  const concept = document.createElement('b');
  concept.textContent = ladderStep.concept;
  intro.append(concept, ` ${ladderStep.intro}`);
  const before = LADDER[ladderAt - 1];
  const after = LADDER[ladderAt + 1];
  ladderPrev.append(icon('prev'));
  ladderPrev.setAttribute('aria-label', before ? `previous step: ${before.title}` : 'previous step: none');
  ladderPrev.setAttribute('aria-disabled', String(!before));
  ladderPrev.addEventListener('click', () => before && goPreset(before.id));
  ladderNext.append(icon('next'));
  // The last step leads out of the ladder to the services example (free play after the tutorial).
  ladderNext.setAttribute('aria-label', after ? `next step: ${after.title}` : 'next: the services example');
  ladderNext.addEventListener('click', () => goPreset(after ? after.id : 'services'));
  ladderTitle.addEventListener('click', () => setIntro(ladderTitle.getAttribute('aria-expanded') !== 'true'));
  document.getElementById('l-intro-close')?.addEventListener('click', () => {
    ladderTitle.focus({ preventScroll: true });
    setIntro(false);
  });
  syncLadder();
  if (ladderStep.choices) askChoices(ladderStep.choices);
}
/**
 * A question step (ladder.ts choices): the question under the task and its answers as chips, Brilliant's
 * predict-then-check. A wrong pick is dimmed and says so, and the question stays open (no failure state, as the
 * ladder's); the right one is marked with the win glyph and says why. Run it to see: the task's check is apart.
 */
function askChoices(c: NonNullable<(typeof LADDER)[number]['choices']>): void {
  const box = document.getElementById('l-choices') as HTMLElement;
  const options = document.getElementById('l-options') as HTMLElement;
  const verdict = document.getElementById('l-verdict') as HTMLElement;
  (document.getElementById('l-question') as HTMLElement).textContent = c.question;
  box.hidden = false;
  for (const o of c.options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = o;
    b.addEventListener('click', () => {
      if (options.dataset.solved || b.dataset.tried) return;
      if (o === c.answer) {
        // The right chip: the win hue and the ✓ on it, the verdict in words (never hue alone).
        options.dataset.solved = '1';
        b.dataset.right = '1';
        setText(b, `✓ ${o}`);
        const ok = document.createElement('span');
        ok.className = 'ok';
        ok.textContent = 'Right.';
        verdict.replaceChildren(ok, document.createTextNode(' Run it to see it happen.'));
      } else {
        // A wrong one tried: a plain button, dimmed and disabled (it is no toggle, so no aria-pressed).
        b.dataset.tried = '1';
        b.setAttribute('aria-disabled', 'true');
        verdict.textContent = `Not ${o}. Try another, or run it and count the ticks.`;
      }
      reframe(); // the plate grew a line: the map and the labels keep clear of it
      relayout();
    });
    options.append(b);
  }
}

// The renderer draws an old-model copy of the world's nodes and links, with the same ids.
const model = createModel({ empty: true });
model.wish('restore', {
  // Each form takes the theme's shape; a wait or a Thing with a timer takes rule 'wait' and its delay, for its
  // drain arc.
  things: world.nodes.map((n) => ({
    id: n.id,
    form: SANDBOX_THEME.form[n.form].shape as Form,
    rule:
      n.behaviour === 'wait' || n.params?.delay !== undefined ? 'wait' : n.behaviour === 'press' ? 'button' : 'relay',
    label: n.label,
    ...(n.params?.delay !== undefined && { delay: n.params.delay }),
    ...(n.outcome && { outcome: n.outcome }),
  })),
  // A NOT cause ends in a bar, not an arrowhead (R7): the old model's `clear` look.
  links: world.links.map((l) => ({
    id: l.id,
    a: l.a,
    b: l.b,
    kind: l.kind === 'flow' ? 'flows' : l.kind === 'cause' ? 'causes' : 'related',
    ...(l.not && { clear: true }),
  })),
});
const layout = createLayoutAuthority(model);
layout.setFit(1);
// The owner's toy layout (a drag moves a mark: the projector's layout only, never the world), kept per preset. Storage
// may be missing or throw (a private window); the preset's places are the fallback.
const LAYOUT_KEY = `tinker-layout:${presetName}`;
type Placed = Record<string, { x: number; z: number }>;
/**
 * A stored or dragged place is never trusted: only this world's node ids, finite and within the preset's bounds plus
 * PLACE_MARGIN, so frameAll can still fit every mark on screen.
 */
const PLACE_MARGIN = 100;
const xs = world.nodes.map((n) => n.x);
const zs = world.nodes.map((n) => n.z);
const within = (v: number, lo: number, hi: number): number =>
  Math.min(hi + PLACE_MARGIN, Math.max(lo - PLACE_MARGIN, v));
const clampPlace = (p: { x: number; z: number }): { x: number; z: number } => ({
  x: within(p.x, Math.min(...xs), Math.max(...xs)),
  z: within(p.z, Math.min(...zs), Math.max(...zs)),
});
function savedLayout(): Placed {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    const stored = raw as Record<string, { x?: unknown; z?: unknown } | null>;
    const out: Placed = {};
    for (const n of world.nodes) {
      const v = Object.hasOwn(stored, n.id) ? stored[n.id] : undefined;
      if (typeof v?.x === 'number' && typeof v.z === 'number' && Number.isFinite(v.x) && Number.isFinite(v.z))
        out[n.id] = clampPlace({ x: v.x, z: v.z });
    }
    return out;
  } catch {
    return {};
  }
}
const moved: Placed = savedLayout();
for (const n of world.nodes) layout.place(n.id, moved[n.id] ?? { x: n.x, z: n.z });
const view = createSpikeRenderer(canvas, model, layout, true);
// Each preset node's toy (theme.ts themeFor), drawn in place of its form once loaded; an unskinned node keeps its form.
const theme = themeFor(world);
const skins = Object.fromEntries(
  world.nodes.flatMap((n) => {
    const k = skinOf(theme, n);
    return k ? [[n.id, k]] : [];
  }),
);
view.setSkins(skins);
/**
 * The marks drawn as a toy now (render.ts onToys): a toy's state is its disc's hue and glyph, so its label carries
 * neither. A skin that has not loaded, or never will, is still a form: its label keeps the glyph and the hue.
 */
let toyIds: ReadonlySet<string> = new Set();
let layoutDirty = true;
/** The labels are laid out again at the next frame: the camera, the window, the phone form or the toys changed. */
const relayout = (): void => {
  layoutDirty = true;
};
view.controls.addEventListener('change', relayout);
/**
 * The camera is framed again when the phone form or the HUD's height changes (the lesson closes), as Mini Metro's map
 * zooms out when the network grows; never for a fold (frameAll fits folded marks too), never once the viewer has
 * turned or zoomed it (theirs from then on), until "frame everything".
 */
let ownCamera = false;
view.controls.addEventListener('start', () => {
  ownCamera = true;
});
function reframe(): void {
  if (!ownCamera) view.frameAll();
}
view.setMode('build');
view.frameAll();
addEventListener('resize', () => {
  view.resize();
  relayout();
  statusEl.dataset.text = ''; // fitted again to the new width
  show();
});

const glyphOf = (state: NodeState): string => SANDBOX_THEME.nodeState[state].glyph ?? '';
const hex6 = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
const hex = (key: string): string => hex6(keyColour(key));

// One label per mark: glyph, label, count (a gate: `3/3 ≥2`). aria-hidden: the list twin is what a screen reader
// reads. A world state's label is its switch, a real button: a tap switches it at the next tick.
const SWITCH = SANDBOX_THEME.mark.switch.glyph ?? '';
/**
 * A label and its slot. The slot is placed once per layout (the camera, the window), sized for the widest text the
 * label can take (its glyph and its full count), so a tick that changes the text never moves it (Graphviz's layout
 * stays put between frames). w/h: one line; ww/wh: wrapped; sw: short (glyph and count).
 */
type Label = {
  id: string;
  el: HTMLElement;
  /** Its leader line to its mark (ggrepel's segment): faint, bright while chosen or hovered. */
  line: SVGLineElement;
  /** Where it stands now: it glides to its slot after a layout (none: it appears at its slot). */
  cur?: { x: number; y: number };
  /** Urgent (waiting, your turn, failed, a switch that is off) or chosen: full contrast on a plate; else quiet. */
  urgent: boolean;
  sel: boolean;
  hot: boolean;
  text: string;
  w: number;
  h: number;
  ww: number;
  wh: number;
  sw: number;
  /** The phone's abbreviated name (SHORT), one line and wrapped: tried only when the full name finds no room. */
  aw: number;
  ah: number;
  aww: number;
  awh: number;
  tiny: boolean;
  slot?: { x: number; y: number; w: number; h: number; wrap: boolean; short: boolean; far: boolean; abbr: boolean };
};
const labels = new Map<string, Label>(
  vm.nodes.map((n) => {
    const el = document.createElement(n.switch ? 'button' : 'span');
    el.className = 'label';
    el.dataset.id = n.id; // a hook for the headless check
    if (n.switch) {
      (el as HTMLButtonElement).type = 'button';
      el.addEventListener('click', () => flip(n.id));
    } else {
      // A tap on a label opens its card, as a tap on its mark does (Factorio: click the alert icon for its reason).
      el.setAttribute('aria-hidden', 'true');
      el.addEventListener('click', () => focusNode(n.id));
    }
    labelsEl.append(el);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    leadersEl.append(line);
    const rec: Label = {
      id: n.id,
      el,
      line,
      urgent: false,
      sel: false,
      hot: false,
      text: '',
      w: 0,
      h: 0,
      ww: 0,
      wh: 0,
      sw: 0,
      aw: 0,
      ah: 0,
      aww: 0,
      awh: 0,
      tiny: false,
    };
    el.addEventListener('pointerenter', () => {
      rec.hot = true;
    });
    el.addEventListener('pointerleave', () => {
      rec.hot = false;
    });
    return [n.id, rec] as const;
  }),
);
/** The owner switches a world state (R6): `set` is explicit, so the same tap twice does the same thing. */
function flip(id: string): void {
  const on = vm.nodes.find((n) => n.id === id)?.switch?.on ?? false;
  const queued = wishes.findIndex((w) => w.target === id && w.set !== undefined);
  if (queued >= 0) {
    wishes.splice(queued, 1); // a second tap in the same tick takes the first back: no move, so no step
    if (wishes.length === 0) clearTimeout(batch);
    show();
  } else {
    wishes.push({ target: id, actor: OWNER, set: !on });
    act();
  }
}
/** How long a paused turn stays open for more moves after the last one (ms). */
const BATCH_MS = 600;
let batch: ReturnType<typeof setTimeout> | undefined;
/**
 * A wish lands: while playing at the next tick; while paused the turn closes BATCH_MS after the last move and takes one
 * tick (play-test round 4: "start" did nothing while paused), so quick moves land together (ladder step 6: "send three
 * items at once"). Frozen Synapse's and Into the Breach's turn: plan the moves, then they resolve in one go; here the
 * commit is the pause after the last tap, or Step. Each queued move is marked (its press's step glyph and count, a
 * switch's dashed label) until the tick lands it; nothing moves meanwhile, so reduced motion changes nothing here.
 */
function act(): void {
  show();
  if (playing) return;
  clearTimeout(batch);
  batch = setTimeout(stepOnce, BATCH_MS);
}

/**
 * A fact: a told node (world.ts told: a When, or a state Thing) the owner does not switch. Its label says in a word
 * whether it holds, as a switch's does (play-test round 4: "machine-2 not ready" stood by a ready machine, a name read
 * as a fact); the word reads its state, present.ts' held, so a fact has one source.
 */
const FACTS = new Set(
  world.nodes.filter((n) => told(n) && !vm.nodes.find((v) => v.id === n.id)?.switch).map((n) => n.id),
);
const nameOf = (id: string): string => WORDS[id] ?? world.nodes.find((n) => n.id === id)?.label ?? id;
/**
 * A node's exits, where it has two or more out-flows: their targets by label, each with the item it takes (a link's
 * `from`), and the node's routing rule by its name (world.ts ROUTES). ponytail: a projector paraphrase, the names
 * only: which exit an item takes is world.ts ROUTE_RULES' to say, and it is never restated here.
 */
function exitWords(id: string): string {
  const outs = world.links.filter((l) => l.kind === 'flow' && l.a === id);
  if (outs.length < 2) return '';
  const own = ` on ${nameOf(id)}`;
  const to = (x: string): string => {
    const n = nameOf(x);
    return `'${n.endsWith(own) ? n.slice(0, -own.length) : n}'`;
  };
  const exits = outs.map((l) => (l.from ? `${to(l.b)} (from ${to(l.from)})` : to(l.b))).join(', ');
  const rule: Route = world.nodes.find((n) => n.id === id)?.route ?? 'first-fit'; // world.ts Route's default
  return `exits ${exits} · route: ${rule}`;
}

// One press button per wish link. A source press takes the key field (empty: the next free number);
// any other sends what present() says it acts on. A button that is not armed is dimmed but still
// sends, so the sim's refusal shows on the status line; one whose item waits for you pulses.
/** A press's text: the target's name only (a button is already a press), the item as on its chip (`#1`, never `#1@2`). */
const pressText = (b: ViewModel['buttons'][number]): string =>
  b.label.replace(/^press /, '').replace(/(#[^\s@]+)@\d+/g, '$1');
/**
 * A source press: it starts an item, so it always stands in the phone's dock, never only behind "more" (play-test
 * round 4: the cluster's "new pod" was not found on a phone). Google Maps' and Mini Metro's main action stays on the
 * map; the sheet keeps the rest. Set once, with its text, so the first frame already keeps the map clear of it.
 */
const pressButtons = new Map(
  vm.buttons.map((b) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.target = b.wish.target; // a hook for the headless check
    btn.textContent = pressText(b);
    btn.classList.toggle('source', world.nodes.find((n) => n.id === b.wish.target)?.form === 'Thing');
    btn.addEventListener('click', () => {
      const now = vm.buttons.find((x) => x.id === b.id) ?? b;
      const source = world.nodes.find((n) => n.id === now.wish.target)?.form === 'Thing';
      const key = keyEl.value.trim();
      wishes.push(source ? { ...now.wish, ...(key && { key }) } : now.wish);
      act();
    });
    pressesEl.append(btn);
    return [b.id, btn];
  }),
);
keyEl.hidden = !world.nodes.some((n) => n.form === 'Thing' && n.behaviour === 'press');
let turnBefore = new Set<string>();

/**
 * Focus the item at a node (a mark or a list row was chosen); again, or nothing there: unfocus. A node holding two
 * or more items opens its own card, which lists them all.
 */
function focusNode(id: string): void {
  const all = vm.items.filter((i) => i.node === id);
  const here = all.length === 1 ? all[0] : undefined;
  // A tap opens; it never closes (Google Maps: a tap on the pin keeps its sheet). × or a tap on empty map closes.
  choose(() => {
    focus = here ? subjectOf(here.key) : undefined;
    picked = here ? undefined : id;
    legendCard = false;
  });
}
function focusItem(key: string): void {
  choose(() => {
    focus = subjectOf(key);
    picked = undefined;
    legendCard = false;
  });
}

/**
 * A user action that may open the card or change what it shows: the lit links go out, and a card that opens takes
 * focus on its title; closing it gives focus back to what opened it.
 */
let opener: HTMLElement | undefined;
function choose(change: () => void): void {
  const wasHidden = cardEl.hidden;
  const from = document.activeElement;
  unlight();
  change();
  show();
  if (!cardEl.hidden && phone) {
    setMenu(false); // one sheet at a time: the card never opens over the menu or the list
    twinEl.open = false;
  }
  if (!cardEl.hidden) seenHint();
  if (wasHidden && !cardEl.hidden) {
    opener = from instanceof HTMLElement && from !== document.body ? from : undefined;
    cardTitle.focus({ preventScroll: true });
  }
}

// One chip per item, on its token: '#101', its subject only (the status line's name); the version is the card's.
// Click focuses it. At a node only the
// first STACK_CHIPS of its stack get one; a "+N" chip counts the rest and opens the node's card.
const stackChips = (): number => (phone ? 1 : 2); // a phone: one chip, then "+N"
const chips = new Map<string, HTMLButtonElement>();
const chipSize = new Map<string, { w: number; h: number }>();
const more = new Map<string, HTMLButtonElement>(); // node id -> its "+N" chip
/**
 * The items at each node, in stack order: built once per show(). Which node an item sits on changes only at a tick
 * (present.ts drawItems: frac moves an item along its link, never on or off a node), so the frame loop reads it too.
 */
let stacks = new Map<string, ItemDraw[]>();
function buildStacks(): void {
  stacks = new Map();
  for (const i of vm.items) {
    if (i.node === undefined || i.link !== undefined) continue;
    const list = stacks.get(i.node);
    if (list) list.push(i);
    else stacks.set(i.node, [i]);
  }
  for (const list of stacks.values()) list.sort((a, b) => (a.stack ?? 0) - (b.stack ?? 0));
}
/** A chip's size, measured when its text changes (shown for the measure: a hidden chip measures 0). */
function measure(el: HTMLElement): { w: number; h: number } {
  const hidden = el.hidden;
  el.hidden = false;
  const size = { w: el.offsetWidth, h: el.offsetHeight };
  el.hidden = hidden;
  return size;
}
const moreSize = new Map<string, { w: number; h: number }>();
function syncMore(): void {
  const want = new Map<string, number>();
  for (const [node, list] of stacks) if (list.length > stackChips()) want.set(node, list.length - stackChips());
  for (const [node, el] of more)
    if (!want.has(node)) {
      el.remove();
      more.delete(node);
      moreSize.delete(node);
    }
  for (const [node, n] of want) {
    let el = more.get(node);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      el.className = 'chip more';
      el.addEventListener('click', () => focusNode(node));
      chipsEl.append(el);
      more.set(node, el);
    }
    const label = vm.nodes.find((x) => x.id === node)?.label ?? node;
    if (el.textContent !== `+${n}`) {
      el.textContent = `+${n}`;
      moreSize.set(node, measure(el));
    }
    el.setAttribute('aria-label', `${n + stackChips()} items at ${label}: list them`);
    el.setAttribute('aria-pressed', String(picked === node));
  }
}
function syncChips(): void {
  syncMore();
  const live = new Set(vm.items.map((i) => i.chip));
  for (const [c, el] of chips)
    if (!live.has(c)) {
      el.remove();
      chips.delete(c);
      chipSize.delete(c);
    }
  for (const i of vm.items) {
    let el = chips.get(i.chip);
    if (!el) {
      const subject = subjectOf(i.key);
      el = document.createElement('button');
      el.type = 'button';
      el.className = 'chip';
      el.style.borderColor = hex(i.key);
      el.addEventListener('click', () => focusItem(subject));
      chipsEl.append(el);
      chips.set(i.chip, el);
    }
    const name = `#${subjectOf(i.key)}`;
    if (el.textContent !== name) {
      el.textContent = name;
      chipSize.set(i.chip, measure(el));
    }
    el.setAttribute('aria-pressed', String(isFocused(i)));
  }
}

// The list twin: one row per node in reading order, each its caption; a row focuses its item. The
// rows are built once and updated in place, so a row keeps keyboard focus while the run plays.
const rows = new Map(
  vm.nodes.map((n) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.id = n.id;
    const glyph = document.createElement('span');
    glyph.setAttribute('aria-hidden', 'true');
    const text = document.createTextNode('');
    btn.append(glyph, text);
    btn.addEventListener('click', () => focusNode(n.id));
    li.append(btn);
    listEl.append(li);
    return [n.id, { btn, glyph, text }];
  }),
);
function syncList(): void {
  for (const n of vm.nodes) {
    const r = rows.get(n.id);
    // A folded room's row says so; the row (a keyboard's way in) opens the fold as a tap on the room does.
    const k = foldedRooms.has(n.id) ? (foldGroups.get(n.id)?.length ?? 0) : 0;
    const fold = k ? ` · ${k} part${k === 1 ? '' : 's'} folded` : '';
    if (!r || r.text.data === ` ${n.caption}${fold}`) continue;
    r.btn.className = n.state;
    setText(r.glyph, `${n.switch ? SWITCH : ''}${glyphOf(n.state) || '·'}`);
    r.text.data = ` ${n.caption}${fold}`;
  }
}

/**
 * One first-time hint, the first time something waits (Factorio's first alert tooltip): the amber mark opens its
 * why. Gone for good once a card opens; the browser keeps it (per viewer only, so a failing storage just shows it).
 */
const HINT_KEY = 'tinker.hint.why';
let hintSeen = false;
try {
  hintSeen = localStorage.getItem(HINT_KEY) === '1';
} catch {}
function seenHint(): void {
  if (hintSeen) return;
  hintSeen = true;
  hintEl.hidden = true;
  try {
    localStorage.setItem(HINT_KEY, '1');
  } catch {}
}
hintEl.addEventListener('click', () => {
  const amber = vm.items.find((i) => i.node && vm.nodes.find((n) => n.id === i.node)?.state.match(/waiting|yourTurn/));
  if (amber) focusItem(amber.key);
  else seenHint();
});

function advance(): void {
  const r = step(world, wishes);
  world = r.world;
  wishes = [];
  log.push(...r.events);
  for (const e of r.events) console.debug('[items]', eventLine(e));
  checkLadder();
  show();
}

/**
 * The status line in its two phone lines, cut per sentence, never across two (round 3: a cut that joined two
 * sentences read as a false one). Its sentences are present.ts statusText's parts, joined by `; ` or ` · `: the first ones that
 * fit stay whole, then how many more. When the first alone does not fit, it keeps its first two words (the item and
 * its verb) and its end (the answer, "… is off"), and drops words between them, inside that sentence only.
 */
function fitStatus(text: string): void {
  statusEl.setAttribute('aria-label', text);
  setText(statusEl, text);
  const over = (): boolean => statusEl.scrollHeight > statusEl.clientHeight + 1;
  if (!phone || !over()) return;
  // present.ts joins its sentences by `; ` and groups by ` · `, and may put a `+N more` anywhere: each sentence keeps
  // the join before it, and every `+N more` is counted, wherever it stands.
  const bits = text.split(/(; | · )/);
  const parts: string[] = [];
  let extra = 0;
  for (let i = 0; i < bits.length; i += 2) {
    const hidden = bits[i].match(/^\+(\d+) more$/);
    if (hidden) extra += Number(hidden[1]);
    else parts.push(parts.length ? `${bits[i - 1]}${bits[i]}` : bits[i]);
  }
  const more = (k: number): string => (k < parts.length || extra ? `; +${parts.length - k + extra} more` : '');
  for (let k = parts.length - 1; k >= 1; k--) {
    setText(statusEl, `${parts.slice(0, k).join('')}${more(k)}`);
    if (!over()) return;
  }
  if (!parts.length) return;
  const words = parts[0].split(' ');
  for (let k = words.length - 3; k > 0; k--) {
    setText(statusEl, `${words.slice(0, 2).join(' ')} … ${words.slice(-k).join(' ')}${more(1)}`);
    if (!over()) return;
  }
}

let spoken = '';
function show(): void {
  vm = present(world, log, { frac, focus, words: WORDS });
  buildStacks();
  if (statusEl.dataset.text !== `${vm.status}|${phone}`) {
    statusEl.dataset.text = `${vm.status}|${phone}`;
    fitStatus(vm.status);
  }
  // The live region speaks when the state changes, not when a counter ticks ("6 of 30 ticks" -> "7 of 30"); a
  // refusal said again on a later tick is a new event, so the latest refusal's tick is part of what is spoken.
  const refusedAt = log.findLast((e) => e.t === 'refused')?.tick ?? -1;
  const said = `${vm.status.replace(/\d+ of \d+/g, '#')}\u0000${refusedAt}`;
  if (said !== spoken) {
    spoken = said;
    announceEl.textContent = vm.status;
  }
  // A press or a switch lands at the next tick; say so, and name the item it acts on, so a press while paused
  // does not look ignored.
  const labelOf = (id: string): string => vm.nodes.find((n) => n.id === id)?.label ?? id;
  // A batch of the same press reads once with its count ("start ×3"), as its dock button does.
  const moves = wishes.map((w) =>
    w.set !== undefined
      ? `${labelOf(w.target)} switches ${w.set ? 'on' : 'off'}`
      : `${labelOf(w.target)}${w.key ? ` for #${subjectOf(w.key)}` : ''}`,
  );
  const queued = [...new Set(moves)].map((t) => {
    const k = moves.filter((x) => x === t).length;
    return ` · ${t}${k > 1 ? ` ×${k}` : ''} at the next tick`;
  });
  // R1: the world stores a tick's real length; the HUD shows it. A phone gets the compact clock under the status
  // (RimWorld's corner clock): the tick, the time, the speed and how many changes land at the next tick.
  const secs = world.tick * world.tickSeconds;
  const clock = secs >= 60 ? `${Math.floor(secs / 60)} min${secs % 60 ? ` ${secs % 60} s` : ''}` : `${secs} s`;
  const pace = `1 tick = ${world.tickSeconds} s${speed > 1 ? ` · ${speed}×` : ''}`;
  tickEl.textContent = phone
    ? `tick ${world.tick} · ${clock} · ${world.tickSeconds} s a tick${speed > 1 ? ` · ${speed}×` : ''}${wishes.length ? ` · ${wishes.length} next tick` : ''}`
    : `tick ${world.tick} (${clock}) · ${pace}${queued.join('')}`;
  // A change that waits for the next tick while paused: Step glows, it is the one control that lands it.
  stepBtn.classList.toggle('nudge', wishes.length > 0 && !playing);
  const turnNow = new Set<string>();
  for (const b of vm.buttons) {
    const btn = pressButtons.get(b.id) as HTMLButtonElement;
    // Its moves queued for the next tick: the step glyph and how many, dashed, until the tick lands them.
    const n = wishes.filter((w) => w.set === undefined && w.target === b.wish.target).length;
    btn.replaceChildren(pressText(b), ...(n ? [' ', icon('step'), String(n)] : []));
    btn.classList.toggle('pending', n > 0);
    if (n) btn.setAttribute('aria-label', `${pressText(b)}, ${n} at the next tick`);
    else btn.removeAttribute('aria-label');
    btn.classList.toggle('dim', !b.armed);
    btn.classList.toggle('turn', b.turn);
    btn.setAttribute('aria-disabled', String(!b.armed));
    btn.title = b.why ?? '';
    if (b.turn) turnNow.add(b.id);
  }
  // Your turn takes focus: the first button that just started to wait for you, but only from the
  // page, Step or another press button. Never from Play (its Space would press the verdict), the key
  // field, the preset, a chip or the list twin.
  const rose = vm.buttons.find((b) => b.turn && !turnBefore.has(b.id));
  // A press that comes to wait (or stops) changes the dock: the labels and the card keep clear of it again.
  if (turnNow.size !== turnBefore.size || rose) relayout();
  turnBefore = turnNow;
  const from = document.activeElement;
  const free = from === document.body || from?.id === 'step' || from?.parentElement === pressesEl;
  if (rose && free) pressButtons.get(rose.id)?.focus({ preventScroll: true });
  syncChips();
  // A node that holds a claim lights; where the work is shows as a hue on the mark and a glyph on
  // its label, never hue alone.
  const on = new Set(world.claims.map((c) => c.node));
  view.setSim({ on, rose: new Set(), frac, queues: {}, held: {}, waiting: new Set() });
  view.setNodeStates(Object.fromEntries(vm.nodes.map((n) => [n.id, n.state])), vm.fill);
  // The card first (it sets the why-chain the fold reads), then the fold once, then the labels: a room's label carries
  // its badge, so a fold that changes here is drawn in this same pass, paused or not.
  showCard();
  syncQuiet();
  syncList();
  for (const n of vm.nodes) {
    const l = labels.get(n.id);
    if (!l) continue;
    const q = n.switch ? wishes.find((w) => w.target === n.id && w.set !== undefined) : undefined;
    if (n.switch) {
      // A toggle button: aria-pressed says its state (where a tap put it); the name says a flip waits for the tick.
      const aria = `switch ${n.label}${q ? ', lands at the next tick' : ''}`;
      if (l.el.getAttribute('aria-label') !== aria) l.el.setAttribute('aria-label', aria);
      l.el.setAttribute('aria-pressed', String(q?.set ?? n.switch.on));
    }
    // A switch's state is its word at once (iOS Settings' row); until the next tick lands it, it is dashed and carries
    // the Step glyph (the control that lands it). A fact's word is its state's: held is on.
    const toggle = n.switch ? ((q?.set ?? n.switch.on) ? 'on' : 'off') : '';
    const st = toggle || (FACTS.has(n.id) ? (n.state === 'held' ? 'on' : 'off') : '');
    const parts = labelParts(n, false, phone && (l.slot?.abbr ?? true));
    const text = `${parts.glyph}|${parts.name}|${parts.count}|${parts.fold}|${toggle}|${st}|${q ? 1 : 0}|${phone}`;
    if (l.text === text) continue;
    if (!l.text.endsWith(`|${phone}`)) relayout(); // the first text, or the phone's form: lay out again
    l.text = text;
    l.tiny = parts.glyph !== '' || parts.count !== ''; // a bare ON or OFF never stands for a label: it names nothing
    l.el.title = n.label; // the full name (a phone's label may be its first words)
    fillLabel(l, n.state, parts, toggle, q !== undefined, st);
    placeSlot(l);
  }
  // Quiet by default (WoW nameplates, Flightradar24): full contrast and a plate only for the chosen label and the
  // urgent ones; the hue bar is status's, the glyph says it too.
  const selNode = picked ?? vm.items.find((i) => isFocused(i) && i.link === undefined)?.node;
  for (const n of vm.nodes) {
    const l = labels.get(n.id);
    if (!l) continue;
    l.urgent = n.state === 'waiting' || n.state === 'yourTurn' || n.state === 'fail' || n.switch?.on === false;
    l.sel = n.id === selNode;
    l.el.classList.toggle('urgent', l.urgent);
    l.el.classList.toggle('sel', l.sel);
    const hue = toyIds.has(n.id) ? null : NODE_STATE_HUE[n.state];
    l.el.style.setProperty('--hue', hue === null ? 'transparent' : hex6(hue));
    placeSlot(l);
  }
  const hide = hintSeen || !vm.nodes.some((n) => n.state === 'waiting' || n.state === 'yourTurn');
  if (hide !== hintEl.hidden) {
    hintEl.hidden = hide;
    relayout(); // the labels keep clear of the hint
  }
}

/** Each node's state and count at the start: a node that still reads so, idle, is quiet on a phone. */
const startLook = new Map(
  present(start, [], { frac: 0, words: WORDS }).nodes.map((n) => [n.id, `${n.state}|${n.count ?? ''}`]),
);
/**
 * The phone's fold (round 3: the full cluster was unreadable on a phone). Each room (a place with a capacity: a
 * machine) takes in the parts that serve it alone: the timers its out-flows wait for (and the timers that feed them),
 * and its side slots (a place whose only flows are to and from the room: the pinned pod stuck Terminating). While
 * they are idle they are drawn nowhere and the room's label carries a badge, their count (a map's cluster pin, an
 * iOS app folder's badge); one that runs, an item near them, or a tap on the room opens them all. The projector's
 * reading of the graph only: the world is never changed.
 */
const foldGroups = new Map<string, string[]>();
/** The fold is for a big world only (the full cluster): a ladder step is small, and its subject is never folded. */
const FOLD_MIN_NODES = 20;
for (const room of world.nodes.length > FOLD_MIN_NODES
  ? world.nodes.filter((n) => n.params?.capacity !== undefined)
  : []) {
  const flows = world.links.filter((l) => l.kind === 'flow');
  const outs = flows.filter((l) => l.a === room.id);
  const timers = new Set<string>();
  const addTimer = (id: string): void => {
    if (timers.has(id) || world.nodes.find((n) => n.id === id)?.behaviour !== 'wait') return;
    timers.add(id);
    for (const l of world.links) if (l.kind === 'cause' && l.b === id) addTimer(l.a);
  };
  for (const l of outs) for (const term of l.when ?? []) addTimer(term.replace(/^!/, ''));
  const slots = outs
    .map((l) => l.b)
    .filter(
      (b) =>
        flows.some((l) => l.a === b && l.b === room.id) &&
        flows.every((l) => (l.a !== b && l.b !== b) || l.a === room.id || l.b === room.id),
    );
  // A folded part's links are drawn nowhere: a part linked to a node outside its group (a timer another node drives,
  // or one that drives another) stays out, and so, in turn, does a part linked only through it.
  let parts = [...timers, ...slots];
  for (let n = -1; n !== parts.length; ) {
    n = parts.length;
    const group = new Set([room.id, ...parts]);
    parts = parts.filter((p) =>
      world.links.every((l) => (l.a !== p && l.b !== p) || (group.has(l.a) && group.has(l.b))),
    );
  }
  if (parts.length) foldGroups.set(room.id, parts);
}
/** The rooms whose parts are folded now (a phone only): their labels carry the badge. */
let foldedRooms: ReadonlySet<string> = new Set();
let foldKey = '';

/** The nodes where something happens now, or chosen: their timer arc shows (all on desktop). */
let happening = new Set<string>();
let quietKey = '';
function syncQuiet(): void {
  const chosen = new Set<string>();
  if (picked) chosen.add(picked);
  const item = vm.items.find(isFocused);
  const ends = (id: string | undefined): void => {
    const l = world.links.find((x) => x.id === id);
    if (l) chosen.add(l.a).add(l.b);
  };
  if (item?.node) chosen.add(item.node);
  ends(item?.link);
  for (const id of cardLinks) ends(id); // the why-chain
  const amber = (n: NodeView): boolean => n.state === 'waiting' || n.state === 'yourTurn';
  happening = new Set(
    vm.nodes
      .filter(
        (n) =>
          !phone ||
          chosen.has(n.id) ||
          amber(n) ||
          n.state === 'win' ||
          n.state === 'fail' ||
          (vm.fill[n.id] ?? 0) > 0 ||
          startLook.get(n.id) !== `${n.state}|${n.count ?? ''}`,
      )
      .map((n) => n.id),
  );
  const quiet = [...timed].filter((id) => !happening.has(id));
  if (quiet.join() !== quietKey) {
    quietKey = quiet.join();
    view.setQuiet(new Set(quiet));
  }
  // A group stays open while any part runs or is chosen, its room is chosen, or an item rests on or moves to a part.
  const near = new Set<string>();
  for (const i of vm.items) {
    if (i.node) near.add(i.node);
    const l = i.link ? world.links.find((x) => x.id === i.link) : undefined;
    if (l) near.add(l.a).add(l.b);
  }
  const rooms = new Set<string>();
  if (phone)
    for (const [room, parts] of foldGroups)
      if (!chosen.has(room) && parts.every((id) => !happening.has(id) && !chosen.has(id) && !near.has(id)))
        rooms.add(room);
  const key = [...rooms].join();
  if (key !== foldKey) {
    // A fold only hides marks: the camera stays (frameAll fits them all), the labels clear the hidden ones.
    for (const r of foldGroups.keys())
      if (rooms.has(r) !== foldedRooms.has(r)) {
        const l = labels.get(r);
        if (l) l.text = ''; // its badge: filled again by show()'s label pass, which follows
      }
    foldKey = key;
    foldedRooms = rooms;
    view.setFolded(new Set([...rooms].flatMap((r) => foldGroups.get(r) ?? [])));
    relayout();
  }
}
phoneMq.addEventListener('change', () => {
  syncPhone();
  setMenu(false);
  relayout();
  show();
});

/**
 * A phone's label: its first words (two at least), about SHORT_NAME characters, then an ellipsis; the card and the
 * title have the rest. Two that would read the same keep their last word too ("pinned pod… node-1").
 */
const SHORT_NAME = 20;
function shortName(name: string, max = SHORT_NAME): string {
  if (name.length <= max) return name;
  const words = name.split(' ');
  let out = words.slice(0, 2).join(' ');
  for (const w of words.slice(2)) {
    if (`${out} ${w}`.length > max - 1) break;
    out += ` ${w}`;
  }
  // A dangling short word or an open bracket reads as a cut sentence ("pinned by a…"): it goes too.
  out = out.replace(/(\s+(\S{1,2}|\(\S*))+$/u, '');
  return out === name ? name : `${out}…`;
}
const SHORT = (() => {
  const short = new Map(vm.nodes.map((n) => [n.id, shortName(n.label)]));
  const seen = new Map<string, number>();
  for (const s of short.values()) seen.set(s, (seen.get(s) ?? 0) + 1);
  for (const n of vm.nodes) {
    const s = short.get(n.id) as string;
    const last = n.label.split(' ').at(-1) as string;
    if ((seen.get(s) ?? 0) <= 1) continue;
    // Two that read the same: the full name when it is not much longer, else its first words and its last.
    short.set(
      n.id,
      n.label.length <= SHORT_NAME + 6 ? n.label : `${n.label.split(' ').slice(0, 2).join(' ')}… ${last}`,
    );
  }
  return short;
})();

/**
 * A label's parts: the state's glyph (and the switch's), the label, the count and a gate's need (`3/3 ≥2`). `widest`:
 * the widest it can be (a glyph, and each count at its full `n/n`), the size its slot is laid out for.
 */
function labelParts(
  n: NodeView,
  widest = false,
  abbr = phone,
): { glyph: string; name: string; count: string; fold: number } {
  const p = world.nodes.find((x) => x.id === n.id)?.params ?? {};
  const full = p.capacity ?? p.delay ?? p.n;
  const most = n.count ? n.count.replace(/^\d+/, n.count.split('/')[1]) : full !== undefined ? `${full}/${full}` : '';
  // A switch's state is its toggle (labelled once); its name is the same on every screen and in the card.
  return {
    // A fact's on is its word (ON), so its ◆ goes: each fact shown once.
    glyph:
      n.switch || toyIds.has(n.id) || (FACTS.has(n.id) && n.state === 'held')
        ? ''
        : widest
          ? '⧗'
          : glyphOf(n.state).trim(),
    name: (abbr ? (SHORT.get(n.id) ?? n.label) : n.label).replace(/ (s|min)\)/g, ' $1)'), // `(50 s)` never breaks
    count: n.switch ? '' : [widest ? most : n.count, n.need].filter(Boolean).join(' '),
    // The fold's badge: laid out for even while open (a phone), so a fold never moves the label.
    fold: phone && (widest || foldedRooms.has(n.id)) ? (foldGroups.get(n.id)?.length ?? 0) : 0,
  };
}

/** A label's text: the glyph, the name and the count (a short label, no room, hides the name). */
function fillLabel(
  l: Label,
  state: NodeState,
  { glyph, name, count, fold }: ReturnType<typeof labelParts>,
  toggle: string,
  queued: boolean,
  st: string,
): void {
  const g = document.createElement('span');
  if (toggle) {
    g.append(icon('⏻')); // its kind, never its state: the ON or OFF word says that, once
    if (queued) g.append(icon('step'));
  } else setText(g, glyph);
  const nm = document.createElement('span');
  nm.className = 'n';
  nm.textContent = `${glyph || toggle ? ' ' : ''}${name}`;
  const c = document.createElement('span');
  c.className = 'c';
  c.textContent = count ? ` ${count}` : '';
  l.el.replaceChildren(g, nm, c);
  if (st) {
    // Its state in a word beside the name (iOS Settings' switch row, Factorio's combinator on/off): the name says what
    // the switch or the fact is ("gate open"), the word says whether it is so now. Filled for on, an outline for off:
    // never hue alone (a switch's knob says it too).
    const w = document.createElement('span');
    w.className = `st ${st}`;
    w.textContent = st === 'on' ? 'ON' : 'OFF';
    l.el.append(w);
  }
  if (fold) {
    // The folded parts' badge: the stack glyph and how many (dashed: not drawn here now, as the "+N" chip).
    const b = document.createElement('span');
    b.className = 'fold';
    b.setAttribute('role', 'img');
    b.setAttribute('aria-label', `${fold} part${fold === 1 ? '' : 's'} folded`);
    b.append(icon('⧉'), String(fold));
    l.el.append(b);
  }
  l.el.className = `label ${state}${toggle ? ' switch' : ''}${queued ? ' pending' : ''}${l.urgent ? ' urgent' : ''}${
    l.sel ? ' sel' : ''
  }`;
}

/**
 * The label in the form it was laid out for (loop glides it to its slot); no slot: hidden, and a short one with
 * nothing to show. A far slot (past the leader cap) shows only while urgent or chosen; a switch, a control, always.
 */
function placeSlot(l: Label): void {
  const s = l.slot;
  l.el.hidden = !s || (s.short && !l.tiny) || (s.far && !l.urgent && !l.sel && !l.el.classList.contains('switch'));
  if (l.el.hidden) l.cur = undefined; // it appears at its slot, never glides in from where it was
  if (!s) return;
  l.el.classList.toggle('wrap', s.wrap);
  l.el.classList.toggle('short', s.short);
  l.el.style.width = `${s.w}px`;
}

/** Placement order, fixed (a tick never reorders it): switches, rooms, timers, ends and sources, the rest. */
const ORDER = new Map(
  vm.nodes.map((n) => {
    const w = world.nodes.find((x) => x.id === n.id);
    const big = w?.outcome || w?.behaviour === 'press';
    // A room (where the items are), then a timer (what turns amber; it may shrink to its glyph and count), then the
    // ends and the sources; a gate's count is read too.
    const rank = w?.params?.capacity !== undefined ? 5 : w?.behaviour === 'wait' ? 4 : big ? 3 : 2;
    return [n.id, n.switch ? 6 : w?.form === 'When' && !n.need && rank === 2 ? 1 : rank];
  }),
);

// The card: the focused item's why-chain in plain words (present.ts whyCard), or a chosen mark's label and detail.
// "why" lights the links the chain walked, for LIT_MS; under reduced motion it is a toggle with no timer.
const LIT_MS = 2500;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let litTimer: ReturnType<typeof setTimeout> | undefined;
let cardLinks: string[] = [];
/** The one way the lit links go out: the timer is cleared too. */
function unlight(): void {
  clearTimeout(litTimer);
  litTimer = undefined;
  view.setLitLinks(new Set());
  if (reduced.matches) cardWhy.setAttribute('aria-pressed', 'false');
  else cardWhy.removeAttribute('aria-pressed');
}
cardWhy.addEventListener('click', () => {
  if (reduced.matches) {
    const on = cardWhy.getAttribute('aria-pressed') !== 'true';
    unlight();
    if (on) view.setLitLinks(new Set(cardLinks));
    cardWhy.setAttribute('aria-pressed', String(on));
    return;
  }
  unlight();
  view.setLitLinks(new Set(cardLinks));
  litTimer = setTimeout(unlight, LIT_MS);
});
unlight();
cardSwitch.addEventListener('click', () => {
  if (picked) flip(picked);
});
function closeCard(): void {
  unlight();
  focus = undefined;
  picked = undefined;
  statusCard = false;
  legendCard = false;
  show();
  if (opener?.isConnected && !opener.hidden) opener.focus({ preventScroll: true });
  opener = undefined;
}
document.getElementById('card-close')?.addEventListener('click', closeCard);
// The camera from the keyboard (B9): arrow keys turn it, F or Home frames everything (Blender's and Unity's F, a
// map's reset-view). Only while the canvas has focus (Tab reaches it), so F is no page-wide single-key shortcut
// (WCAG 2.1.4) and the arrows still scroll the card, the list or the page; the arrows and Home also work with
// nothing focused (the body), the page's resting state.
const TURN = Math.PI / 12;
const ORBIT_KEYS: Readonly<Record<string, [number, number]>> = {
  ArrowLeft: [-TURN, 0],
  ArrowRight: [TURN, 0],
  ArrowUp: [0, -TURN / 2],
  ArrowDown: [0, TURN / 2],
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menuBtn.getAttribute('aria-expanded') === 'true') {
    setMenu(false);
    menuBtn.focus({ preventScroll: true });
  } else if (e.key === 'Escape' && !cardEl.hidden) closeCard();
  else if (e.key === 'Escape' && ladderStep && !ladderIntro.hidden) {
    ladderTitle.focus({ preventScroll: true }); // first: focus inside the intro would be lost when it hides
    setIntro(false);
  }
  const onCanvas = e.target === canvas;
  if (e.altKey || e.ctrlKey || e.metaKey || !(onCanvas || e.target === document.body)) return;
  const turn = ORBIT_KEYS[e.key];
  if (turn) {
    view.orbit(...turn);
    ownCamera = true;
  } else if (e.key === 'Home' || (onCanvas && (e.key === 'f' || e.key === 'F'))) {
    ownCamera = false;
    view.frameAll();
  } else return;
  relayout();
  e.preventDefault();
});
document.getElementById('home')?.addEventListener('click', () => {
  ownCamera = false;
  view.frameAll();
  relayout();
});
// The status names an item first ("#prometheus-0 waits at …"): a tap opens that item's why-card, the answer to the
// line it just read; with no item named, the line in full and the clock.
statusEl.addEventListener('click', () => {
  const named = vm.status.match(/#([^\s;,:)]+)/)?.[1];
  const item = named ? vm.items.find((i) => subjectOf(i.key) === named) : undefined;
  if (item && !isFocused(item)) return focusItem(item.key);
  choose(() => {
    statusCard = !statusCard && !item;
    focus = undefined;
    picked = undefined;
    legendCard = false;
  });
});
// "?": the key to the marks and colours, once, in the card (a map's legend; Mini Metro's first-run key).
document.getElementById('help')?.addEventListener('click', () =>
  choose(() => {
    legendCard = !legendCard;
    statusCard = false;
    focus = undefined;
    picked = undefined;
  }),
);
const LEGEND = [
  'a toy: a thing in the machine (a server, a queue, a person); drag it to move it',
  'disc under a toy: its status, the hue and the glyph on its rim',
  'arc round a mark: its timer, filling clockwise as it runs',
  '#name chip: an item; its shape and pale tint tell items apart · +2: two more here',
  '⏻ switch: a state you flip; its ON or OFF says where it is (dashed with the step glyph: lands at the next tick)',
  '◆ on now · ⧗ amber: waiting · ▶ amber: your turn (the dock button pulses)',
  '✓ blue: ended as planned · ✕ vermillion: failed',
  'solid arrow: the way items move · dashed: a condition feeds the next (a bar end: NOT) · dotted: who may press',
  'no toy yet: a sphere is a place an item can be in, a cube a condition (light: true now); its label has the glyph',
  '3/3 ≥2: inputs true now / inputs, and how many it needs',
  'tap an amber mark, a #name or the top line: why it waits',
  '⧉3 dashed on a machine (a phone): its 3 timers and slots, folded in while idle; they open when they run, or tap it',
];
/**
 * A timer's card (a wait When): one head line, how far it has held (its count), then why it is on or off in the
 * item card's words (present.ts whyCard on the node: its claim chain, back to who switched it). Factorio's tooltip:
 * what it waits for. Undefined for any other mark.
 */
function timerCard(id: string): { lines: string[]; links: string[] } | undefined {
  const n = world.nodes.find((x) => x.id === id);
  if (n?.behaviour !== 'wait') return undefined;
  const delay = n.params?.delay as number;
  const k = vm.nodes.find((x) => x.id === id)?.count?.split('/')[0];
  const on = world.claims.some((c) => c.node === id);
  const why = whyCard(world, log, { node: id }, WORDS);
  // The why lines hold the count already: the head then says only what the timer does, so the count is said once.
  const head = why.lines.length
    ? `${nameOf(id)} ${on ? 'is on' : `goes on after ${delay} ticks`}`
    : on
      ? `${nameOf(id)} is on: held ${delay} of ${delay} ticks`
      : `${nameOf(id)} held ${k ?? 0} of ${delay} ticks; at ${delay} of ${delay} it goes on`;
  return { lines: [head, ...why.lines], links: why.links };
}

function showCard(): void {
  const node = picked ? vm.nodes.find((n) => n.id === picked) : undefined;
  const item = vm.items.find(isFocused);
  if (item || node) statusCard = legendCard = false;
  statusEl.setAttribute('aria-expanded', String(statusCard));
  document.getElementById('help')?.setAttribute('aria-expanded', String(legendCard));
  cardEl.hidden = !item && !node && !statusCard && !legendCard;
  if (cardEl.hidden) {
    cardLinks = [];
    return;
  }
  let title: string;
  let lines: string[];
  if (legendCard) {
    title = 'key';
    lines = LEGEND;
    cardLinks = [];
  } else if (statusCard) {
    title = 'now';
    lines = [vm.status, tickEl.textContent ?? ''];
    cardLinks = [];
  } else if (item && focus) {
    const why = whyCard(world, log, focus, WORDS);
    // The name as everywhere (`#1`); the version only here, where it matters (it rises with each round).
    const v = Number(item.key.split('@')[1] ?? 1);
    title = `#${focus}${v > 1 ? ` · version ${v}` : ''}`;
    lines = why.lines;
    cardLinks = why.links;
  } else if (node && timerCard(node.id)) {
    const t = timerCard(node.id) as { lines: string[]; links: string[] };
    title = node.label;
    lines = t.lines;
    cardLinks = t.links;
  } else {
    // The label once; the detail holds the count once; a switch's state is its toggle button only. The items stacked
    // here are the chips below, so the detail drops their keys (its first part is the state word and the keys).
    const n = node as NodeView;
    title = n.label;
    const parts = n.detail.split(', ');
    if (stacks.has(n.id)) parts[0] = parts[0].replace(/\s*#\S+/g, '');
    const detail = parts.filter(Boolean).join(', ');
    lines = [detail, exitWords(n.id)].filter(Boolean);
    cardLinks = [];
  }
  setText(cardTitle, title);
  cardLines.classList.toggle('legend', legendCard);
  cardWhy.hidden = cardLinks.length === 0;
  const sw = node?.switch;
  cardSwitch.hidden = !sw;
  if (sw) {
    // Its state in one cue, the word, as on its label (round 4: a constant "on" read as a fact when it was off); the
    // ⏻ says what it is, the step glyph that a flip waits for the next tick. A toggle button: aria-pressed is its state.
    const q = wishes.find((w) => w.target === node?.id && w.set !== undefined);
    const on = q?.set ?? sw.on;
    cardSwitch.replaceChildren(icon('⏻'), ...(q ? [icon('step')] : []), ` ${on ? 'ON' : 'OFF'}`);
    cardSwitch.setAttribute('aria-pressed', String(on));
    cardSwitch.setAttribute('aria-label', q ? 'switch, lands at the next tick' : 'switch');
  }
  // A node's card lists every item stacked on it, each a chip that opens its own card.
  const here = node ? (stacks.get(node.id) ?? []) : [];
  const itemsKey = here.map((i) => i.chip).join(' ');
  if (cardItems.dataset.key !== itemsKey) {
    cardItems.dataset.key = itemsKey;
    cardItems.replaceChildren(
      ...here.map((i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.style.borderColor = hex(i.key);
        b.textContent = `#${subjectOf(i.key)}`;
        b.addEventListener('click', () => {
          focusItem(i.key);
          cardTitle.focus({ preventScroll: true }); // the chip it was on is gone with the node's card
        });
        return b;
      }),
    );
  }
  const key = lines.join('\n');
  if (cardLines.dataset.key === key) return;
  cardLines.dataset.key = key;
  cardLines.replaceChildren(
    ...lines.map((t) => {
      const li = document.createElement('li');
      setText(li, t);
      return li;
    }),
  );
}

// Speed (RimWorld's 1× / 2× / 3×, Cities: Skylines' three speeds): a tick a second, four, or sixteen; each tap the next,
// then back to 1× (round 3: two taps of a 1× / 4× toggle read as "it does not change"; the cluster's 35-tick wait
// needs the fast one).
const SPEEDS = [1, 4, 16];
let speed = 1;
const speedBtn = document.getElementById('speed') as HTMLButtonElement;
speedBtn.addEventListener('click', () => {
  const tickMs = ONE_X_TICK_MS / speed;
  const into = playing ? (performance.now() - lastTickAt) / tickMs : 0;
  speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
  speedBtn.textContent = `${speed}×`;
  speedBtn.setAttribute('aria-label', `speed ${speed}×`);
  lastTickAt = performance.now() - into * (ONE_X_TICK_MS / speed);
  show();
});
playBtn.addEventListener('click', () => {
  clearTimeout(batch); // playing, the queued moves land at the next tick
  playing = !playing;
  const word = playing ? 'Pause' : 'Play';
  playBtn.setAttribute('aria-label', word);
  (playBtn.querySelector('.txt') as HTMLElement).textContent = word;
  playBtn.querySelector('.ico')?.replaceWith(icon(playing ? 'pause' : '▶'));
  lastTickAt = performance.now() - frac * (ONE_X_TICK_MS / speed);
  show();
});
function stepOnce(): void {
  clearTimeout(batch); // Step closes a paused turn at once
  frac = 0;
  lastTickAt = performance.now(); // while playing, the next tick is a full tick away
  stepAt = performance.now();
  advance();
}
stepBtn.addEventListener('click', stepOnce);
document.getElementById('reset')?.addEventListener('click', () => {
  clearTimeout(batch);
  unlight();
  world = start;
  log = [];
  wishes = [];
  focus = undefined;
  picked = undefined;
  statusCard = false;
  legendCard = false;
  frac = 0;
  stepAt = -Infinity;
  lastTickAt = performance.now();
  passedRun = false; // the run's pass, not the progress
  syncLadder();
  show();
});
// A click on a mark focuses its item, as its list row does; a drag (orbiting the camera) does not. A drag that starts
// on a mark moves it along the ground instead (the owner's play: a layout change, never the world's), and is kept
// per preset; one that starts off the marks orbits the camera, as before. Captured before OrbitControls sees it.
let downAt = { x: 0, y: 0 };
let drag: { id: string; dx: number; dz: number; moved: boolean } | undefined;
const GRAB_PX = 14; // a thin toy (a person) is still grabbed near its feet; further off, the drag orbits
canvas.addEventListener(
  'pointerdown',
  (e) => {
    downAt = { x: e.clientX, y: e.clientY };
    if (!e.isPrimary || e.button !== 0) return;
    const id = view.pick(e.clientX, e.clientY, GRAB_PX);
    const g = id ? view.groundPoint(e.clientX, e.clientY) : null;
    if (!id || !g) return;
    const p = layout.position(id);
    drag = { id, dx: p.x - g.x, dz: p.z - g.z, moved: false };
    e.stopImmediatePropagation();
    canvas.setPointerCapture(e.pointerId);
  },
  { capture: true },
);
canvas.addEventListener('pointermove', (e) => {
  if (!drag || (!drag.moved && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) <= 6)) return;
  const g = view.groundPoint(e.clientX, e.clientY);
  if (!g) return;
  drag.moved = true;
  const at = clampPlace({ x: g.x + drag.dx, z: g.z + drag.dz });
  layout.place(drag.id, at);
  moved[drag.id] = at;
  view.moveMark(drag.id); // its links and its timer arc follow, in place; the labels wait for the drop
});
function endDrag(): void {
  if (drag?.moved) {
    storeLayout();
    relayout(); // the labels and their leaders, once, at the drop
  }
  drag = undefined;
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
function storeLayout(): void {
  try {
    if (Object.keys(moved).length === 0) localStorage.removeItem(LAYOUT_KEY);
    else localStorage.setItem(LAYOUT_KEY, JSON.stringify(moved));
  } catch {
    // ponytail: no storage (a private window): the layout lasts until the reload.
  }
}
// Reset layout, beside reset view: every mark back where the preset put it.
document.getElementById('reset-layout')?.addEventListener('click', () => {
  for (const id of Object.keys(moved)) delete moved[id];
  storeLayout();
  for (const n of world.nodes) layout.place(n.id, { x: n.x, z: n.z });
  view.refresh();
  relayout();
});
const TAP_PX = 22; // a finger's reach round a token or a mark (Material's 48 dp target, about half of it)
canvas.addEventListener('click', (e) => {
  if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return;
  // A token first: a tap on it opens its item's why-card, even where it sits on its mark.
  let best = -1;
  let bestD = TAP_PX;
  for (let i = 0; i < tokenCount; i++) {
    const d = Math.hypot(tokenPool[i].x - e.clientX, tokenPool[i].y - e.clientY);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best >= 0) return focusItem(tokenKeys[best]);
  const id = view.pick(e.clientX, e.clientY, TAP_PX, true);
  if (id) focusNode(id);
  else if (!cardEl.hidden) closeCard(); // a tap on the empty map closes the sheet (Google Maps)
});

/** The marks with a timer arc (render.ts draws one round a wait or a Thing with a delay), and its radius. */
const timed = new Set(
  world.nodes.filter((n) => n.behaviour === 'wait' || n.params?.delay !== undefined).map((n) => n.id),
);
const TIMER_R = 2.4;
/** Half a token's height on screen at this depth: render.ts draws it TOKEN_SIZE × (innerHeight / 2) / depth px. */
const tokenHalfPx = (depth: number): number => (TOKEN_SIZE * innerHeight) / (4 * depth);

const NEAR_PX = 14; // a label fades when a token is this close to it: the token is never hidden

type Box = { x: number; y: number; w: number; h: number };
const PAD = 3; // px kept between two labels
const EDGE = 4; // px a label keeps from the window's sides
const GAP_X = 12; // px kept between two labels side by side, so two never read as one line
type Slot = Box & { wrap: boolean; short: boolean; far: boolean; abbr: boolean };
/** Directions a label tries round its mark, in order (degrees, screen y down): beside, above, then the diagonals. */
const ANGLES = [0, 180, -90, -35, -145, 35, 145, -65, -115, 65, 115, 90];
/** Gaps (px) from the mark's edge, nearest first: the leader's length. */
const GAPS = [PAD + 1, 10, 20, 32, 46, 62, 80, 100];
const FAR_GAPS = [124, 150, 180, 220, 270, 330];
/** The longest leader (px): past it a label that is not urgent waits until its mark is chosen. */
const leaderMax = (): number => (phone ? 62 : 100);
/** How far the sight band reaches past the mark's edge (px). */
const SIGHT_PX = 28;
const hits = (a: Box, b: Box, gap = GAP_X): boolean =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + PAD && b.y < a.y + a.h + PAD;
/** The try that covers the least of `hard` (the area it shares with them). */
function leastCovering<T extends [Box, ...unknown[]]>(tries: T[], hard: Box[]): T {
  const cover = (b: Box): number =>
    hard.reduce(
      (sum, h) =>
        sum +
        Math.max(0, Math.min(b.x + b.w, h.x + h.w) - Math.max(b.x, h.x)) *
          Math.max(0, Math.min(b.y + b.h, h.y + h.h) - Math.max(b.y, h.y)),
      0,
    );
  return tries.reduce((best, t) => (cover(t[0]) < cover(best[0]) ? t : best));
}

/**
 * Lays every label out once per layout (the camera, the window, the toys; relayout), never per tick or per panel: a label and
 * a switch stay where the finger found them (Graphviz and Mermaid keep a layout between frames; a sheet overlays the
 * map, as Google Maps' does). By ORDER, each repelled from its own mark and sight line (ggrepel), on one line or
 * wrapped, a leader line back to its mark. Never on a mark, its timer arc, another label or the HUD: with no room
 * within the leader cap it shrinks to its glyph and count, else it stands further off and shows only while urgent or
 * chosen (the card, the list twin and its title have the full text). A switch (a control) is never dropped: it takes
 * the spot that covers the least. Tokens and chips move, so they are not laid out round: a label a token comes near
 * fades (loop). The camera moves it: it glides to its new slot (loop), at once under reduced motion.
 */
function layoutLabels(): void {
  // screenOf is a mark's top; its radius on screen is its world radius (about 1) over its depth, times the focal.
  const focal = innerHeight / (2 * Math.tan((view.camera.fov * Math.PI) / 360));
  const hard: Box[] = [];
  const chipRoom: Box[] = []; // a label goes here only when nothing else is free: a chip may come over it
  const at = new Map<string, { x: number; y: number; r: number; bottom: number; arc: number }>();
  for (const id of labels.keys()) {
    // The mark as drawn (render.ts markBox: its toy at the scale frame() gives it, else its form).
    const m = view.markBox(id);
    if (!m) continue;
    const p = { x: m.x + m.w / 2, y: m.y };
    const r = Math.max(4, m.w / 2, m.h / 2);
    // A timer's arc (about TIMER_R world units round the mark, flat, so foreshortened) is kept clear too, drawn or
    // not (a phone draws it only while it runs), and its label goes under the arc, not across it.
    const unit = focal / m.depth; // px per world unit at the mark
    const arc = timed.has(id) ? TIMER_R * unit : 0;
    const bottom = arc ? m.y + m.h / 2 + 0.85 * arc : m.y + m.h;
    at.set(id, { x: p.x, y: m.y + m.h / 2 - r, r, bottom, arc });
    hard.push({ x: m.x, y: m.y, w: m.w, h: m.h });
    // Where items rest, their chips stand over the mark (loop): that room is the chips', kept even while empty.
    if (resting.has(id)) {
      // The chips stand over the stack's tokens (loop): two tokens' height, then the chips.
      const h = stackChips() * (CHIP_H + PAD) + 4 * tokenHalfPx(m.depth);
      chipRoom.push({ x: p.x - CHIP_W / 2, y: p.y - PAD - h, w: CHIP_W, h });
    }
    if (arc) hard.push({ x: p.x - arc, y: bottom - 1.7 * arc, w: 2 * arc, h: 1.7 * arc });
  }
  // The HUD's fixed parts are never covered; the card, the list and the menu are sheets over the map, not room.
  // The dock's presses stand over the map while the menu is closed (in it, they are part of the sheet).
  const dock = menuBtn.getAttribute('aria-expanded') === 'true' ? [] : [...pressesEl.children];
  for (const el of [statusEl, tickEl, barEl, twinEl.querySelector('summary'), ladderEl, hintEl, ...dock]) {
    const r = el?.getBoundingClientRect();
    if (r?.width && r.height) hard.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
  // A phone's card stands on the dock's measured top (the bar, or a press waiting above it, wrapped or not), the bottom
  // render.ts frameAll frames the map to: never under "start" (play-test round 3), never over a second dock row. A
  // desktop's hangs under the HUD's measured bottom, which grows with the lesson plate: never under the bar's row.
  const dockTop = Math.min(
    ...[barEl, ...dock].map((el) => el.getBoundingClientRect()).flatMap((r) => (r.height ? [r.top] : [])),
  );
  const hudBottom = (barEl.parentElement as HTMLElement).getBoundingClientRect().bottom + 8;
  cardEl.style.bottom = phone && Number.isFinite(dockTop) ? `${innerHeight - dockTop + 8}px` : '';
  cardEl.style.top = phone ? '' : `${hudBottom}px`;
  cardEl.style.maxHeight = phone ? '' : `${innerHeight - hudBottom - 8}px`;
  const free = (b: Box, gap = GAP_X): boolean => !hard.some((t) => hits(b, t, gap));
  const clear = (b: Box): boolean => free(b) && !chipRoom.some((t) => hits(b, t));
  const order = [...labels].sort(([a], [b]) => (ORDER.get(b) ?? 0) - (ORDER.get(a) ?? 0));
  const far: (() => void)[] = [];
  /**
   * The switches placed so far: their marks' and their slots' screen y. A switch's slot keeps its mark's order among
   * them (round 3: after an orbit "node-2 online" stood under "node-3 online", away from its machine), so the
   * switches read top to bottom as their machines do (a legend's rows in the map's order).
   * Marks in one row are held in x instead (mates, below). ponytail: rows by screen y within ROW_PX, no clustering.
   */
  const ROW_PX = 24;
  const switchesAt: { mark: number; slot: number }[] = [];
  const switchMarks = vm.nodes.flatMap((n) =>
    n.switch && at.has(n.id) ? [at.get(n.id) as { x: number; y: number }] : [],
  );
  for (const [id, l] of order) {
    const p = at.get(id);
    l.slot = undefined;
    if (!p) {
      placeSlot(l);
      continue;
    }
    // Sized for the widest text it can take (Label): the actual text is filled back once measured.
    const now = [...l.el.childNodes];
    const cls = l.el.className;
    const n = vm.nodes.find((x) => x.id === id) as NodeView;
    const sw = cls.includes('switch');
    const st = sw || FACTS.has(id) ? 'off' : '';
    const pending = cls.includes('pending');
    l.el.hidden = false;
    l.el.style.width = '';
    // The full name first; a phone measures its abbreviation too, the fallback when the full name finds no room.
    const measureAs = (abbr: boolean): [number, number, number, number] => {
      fillLabel(l, n.state, labelParts(n, true, abbr), sw ? 'off' : '', pending, st);
      const line = [l.el.offsetWidth, l.el.offsetHeight];
      l.el.classList.add('wrap');
      return [line[0], line[1], l.el.offsetWidth, l.el.offsetHeight];
    };
    [l.aw, l.ah, l.aww, l.awh] = measureAs(true);
    [l.w, l.h, l.ww, l.wh] = measureAs(false);
    l.el.classList.replace('wrap', 'short');
    l.sw = l.el.offsetWidth;
    l.el.replaceChildren(...now);
    l.el.className = cls;

    // ggrepel's repel, as a fixed greedy search (never per tick): rings round the mark, nearest first, in a fixed
    // order of directions; the first box clear of every mark, timer arc, label and the HUD, and out of its own
    // sight band (the strip from its mark toward the eye: there a label would stand over what it names), wins.
    const R = Math.max(p.r, p.arc);
    const cx = p.x;
    const cy = p.y + p.r;
    const u = view.sightOf(id);
    const reach = R + SIGHT_PX;
    const band = (b: Box): boolean => {
      if (!u) return false;
      const rad = 0.8 * p.r + PAD;
      for (let k = 0; k <= 6; k++) {
        const qx = cx + (u.x * reach * k) / 6;
        const qy = cy + (u.y * reach * k) / 6;
        const dx = Math.max(b.x - qx, 0, qx - b.x - b.w);
        const dy = Math.max(b.y - qy, 0, qy - b.y - b.h);
        if (dx * dx + dy * dy < rad * rad) return true;
      }
      return false;
    };
    const boxAt = (deg: number, gap: number, w: number, h: number): Box => {
      const ux = Math.cos((deg * Math.PI) / 180);
      const uy = Math.sin((deg * Math.PI) / 180);
      const d = R + gap + (Math.abs(ux) * w) / 2 + (Math.abs(uy) * h) / 2;
      const b = { x: cx + ux * d - w / 2, y: cy + uy * d - h / 2, w, h };
      b.x = Math.min(Math.max(b.x, EDGE), innerWidth - EDGE - w);
      b.y = Math.min(Math.max(b.y, EDGE), innerHeight - EDGE - h); // never off screen
      return b;
    };
    // The full name (one line, then wrapped) round every gap first; only then a phone's abbreviation (play-test round
    // 4: "quorum:…" and "auth pod…" were cut while the map had room for them whole).
    type Form = [{ w: number; h: number }, boolean, boolean];
    const full: Form[] = [
      [{ w: l.w, h: l.h }, false, false],
      [{ w: l.ww, h: l.wh }, true, false],
    ];
    const abbr: Form[] =
      phone && (l.aw !== l.w || l.awh !== l.wh)
        ? [
            [{ w: l.aw, h: l.ah }, false, true],
            [{ w: l.aww, h: l.awh }, true, true],
          ]
        : [];
    const forms = [...full, ...abbr];
    const search = (gaps: readonly number[], ok: (b: Box) => boolean, short: boolean): Slot | undefined => {
      for (const group of short ? [[[{ w: l.sw, h: l.ah }, false, phone] as Form]] : [full, abbr])
        for (const gap of gaps)
          for (const [size, wrap, ab] of group) {
            if (size.w > innerWidth - 2 * EDGE) continue; // a line wider than the screen: wrapped only
            for (const deg of ANGLES) {
              const b = boxAt(deg, gap, size.w, size.h);
              if (!band(b) && ok(b)) return { ...b, wrap, short, far: false, abbr: ab };
            }
          }
      return undefined;
    };
    const near = GAPS.filter((g) => g <= leaderMax());
    // In a row of switches (marks within ROW_PX in y), a label's centre stands nearer its own mark than any other
    // (round 4: the services' top row stood crossed, "database up" over the auth toy).
    const mates = switchMarks.filter((q) => q !== p && Math.abs(q.y - p.y) < ROW_PX);
    const inOrder = (b: Box): boolean =>
      mates.every((q) => Math.abs(b.x + b.w / 2 - p.x) <= Math.abs(b.x + b.w / 2 - q.x)) &&
      switchesAt.every((o) => (p.y - o.mark) * (b.y + b.h / 2 - o.slot) > 0 || Math.abs(p.y - o.mark) < ROW_PX);
    const placed = (b: Box): void => {
      if (sw) switchesAt.push({ mark: p.y, slot: b.y + b.h / 2 });
    };
    const fit =
      (sw
        ? (search(near, (b) => clear(b) && inOrder(b), false) ?? search(near, (b) => free(b) && inOrder(b), false))
        : undefined) ??
      search(near, clear, false) ??
      (sw ? undefined : search(near, (b) => free(b, PAD) && !chipRoom.some((t) => hits(b, t, PAD)), true)) ??
      search(near, (b) => free(b), false) ??
      (sw ? undefined : search(near, (b) => free(b, PAD), true));
    if (fit) {
      l.slot = { ...fit, far: false };
      hard.push(fit);
      placed(fit);
      placeSlot(l);
    } else
      far.push(() => {
        let f =
          (sw ? search(FAR_GAPS, (b) => free(b) && inOrder(b), false) : undefined) ??
          search(FAR_GAPS, (b) => free(b), false);
        if (!f && sw) {
          const tries = forms.flatMap(([size, wrap, ab]) =>
            ANGLES.map((deg) => [boxAt(deg, PAD + 1, size.w, size.h), wrap, ab] as [Box, boolean, boolean]),
          );
          const [b, wrap, ab] = leastCovering(tries, hard); // the last resort: what it covers matters more than order
          f = { ...b, wrap, short: false, far: false, abbr: ab };
        }
        if (f) {
          l.slot = { ...f, far: true };
          hard.push(f);
          placed(f);
        }
        placeSlot(l);
      });
  }
  // Past the leader cap: placed last, so they never take a near label's room. Shown only while urgent or chosen
  // (placeSlot); a switch, a control, is never dropped: it takes the spot that covers the least.
  for (const f of far) f();
}
/**
 * The nodes an item can rest at (a flow's end), and the room its chip column takes there (a short name's chip; a
 * longer one or the "+N" beside it may still cover a label, which then fades under it).
 */
const resting = new Set(world.links.filter((l) => l.kind === 'flow').flatMap((l) => [l.a, l.b]));
const CHIP_W = 90;
const CHIP_H = 28;

// The tokens' screen points this frame: tokenPool[0..tokenCount), reused frame to frame (screenOfItem's out-param).
const tokenPool: { x: number; y: number }[] = [];
const tokenKeys: string[] = []; // the item key of tokenPool[i], for a tap on a token
let tokenCount = 0;
function token(d: ItemDraw): { x: number; y: number } | null {
  tokenPool[tokenCount] ??= { x: 0, y: 0 };
  const p = view.screenOfItem(d, tokenPool[tokenCount]);
  if (p) tokenKeys[tokenCount++] = d.key;
  return p;
}

const GLIDE_PER_S = 10; // a glide's rate: about 0.3 s to settle
let lastFrame = 0;
/**
 * A label's leader: from its mark's edge to the nearest point of its box (ggrepel's segment), drawn only where there
 * is a gap to bridge. Faint; bright while the label is chosen or hovered.
 */
const leaderBox: MarkBox = { x: 0, y: 0, w: 0, h: 0, depth: 0 };
function leader(l: Label, s: { x: number; y: number; w: number; h: number }): void {
  const m = view.markBox(l.id, leaderBox);
  const h = s.h;
  if (!m) {
    l.line.toggleAttribute('hidden', true);
    return;
  }
  const r = Math.max(4, m.w / 2, m.h / 2);
  const cx = m.x + m.w / 2;
  const cy = m.y + m.h / 2;
  const qx = Math.min(Math.max(cx, s.x), s.x + s.w);
  const qy = Math.min(Math.max(cy, s.y), s.y + h);
  const d = Math.hypot(qx - cx, qy - cy);
  const show = d - r > 6;
  l.line.toggleAttribute('hidden', !show);
  if (!show) return;
  const k = (r + 2) / d;
  l.line.setAttribute('x1', (cx + (qx - cx) * k).toFixed(1));
  l.line.setAttribute('y1', (cy + (qy - cy) * k).toFixed(1));
  l.line.setAttribute('x2', qx.toFixed(1));
  l.line.setAttribute('y2', qy.toFixed(1));
  l.line.setAttribute('class', l.sel || l.hot ? 'hot' : l.urgent ? 'urgent' : '');
}

function loop(now: number): void {
  if (playing) {
    stepAt = -Infinity; // Play owns frac now; a later Pause keeps the token where it is
    const tickMs = ONE_X_TICK_MS / speed;
    while (now - lastTickAt >= tickMs) {
      lastTickAt += tickMs;
      advance();
    }
    frac = (now - lastTickAt) / tickMs;
  } else if (now - stepAt < STEP_MS) {
    frac = Math.max(0, (now - stepAt) / STEP_MS);
  } else if (stepAt > 0) {
    frac = 1;
  }
  vm = present(world, log, { frac, focus, words: WORDS });
  // The focus is a subject, so a token stays focused when its version rises.
  view.setItems(focus === undefined ? vm.items : vm.items.map((i) => ({ ...i, focused: isFocused(i) })));
  view.frame(now / 1000);
  tokenCount = 0;
  const chipBoxes: Box[] = [];
  const put = (el: HTMLElement, box: Box): void => {
    box.x = Math.min(Math.max(box.x, EDGE), innerWidth - EDGE - box.w); // a chip never leaves the screen
    el.style.transform = `translate(${box.x}px, ${box.y}px)`;
    chipBoxes.push(box);
  };
  // A node's chips stand in one column over its mark, the stack's first at the bottom, then "+N": they belong to
  // that node and no other.
  for (const [node, list] of stacks) {
    const top = view.screenOf(node);
    let y = top ? top.y - PAD : 0; // then raised over the stack's own tokens, below
    for (const d of list) {
      const p = token(d);
      if (p && top) y = Math.min(y, p.y - tokenHalfPx(top.depth) - PAD);
      const el = chips.get(d.chip);
      if (el) el.hidden = !top || (d.stack ?? 0) >= stackChips();
    }
    const plus = more.get(node);
    if (plus) plus.hidden = !top;
    if (!top) continue;
    // The stack's first chips, then "+N" beside the top one (a badge on it), so a column is one chip shorter and the
    // label of the node above keeps its room; a hidden one (none yet) takes no room.
    const k = stackChips();
    let last: Box | undefined;
    for (let i = 0; i <= k; i++) {
      const el = i < k ? list[i] && chips.get(list[i].chip) : plus;
      if (!el || el.hidden) continue;
      const size = (i < k ? chipSize.get(list[i].chip) : moreSize.get(node)) ?? { w: 60, h: 28 };
      if (i === k && last) {
        put(el, { x: last.x + last.w + PAD, y: last.y, w: size.w, h: size.h });
        continue;
      }
      y -= size.h + PAD;
      last = { x: top.x - size.w / 2, y, w: size.w, h: size.h };
      put(el, last);
    }
  }
  // An item on a link: its chip sits above its token; one that would cover an earlier chip climbs above it.
  for (const d of vm.items) {
    if (d.link === undefined) continue;
    const el = chips.get(d.chip);
    const p = token(d);
    if (!el) continue;
    el.hidden = !p;
    if (!p) continue;
    const size = chipSize.get(d.chip) ?? { w: 60, h: 28 };
    const box = { x: p.x - size.w / 2, y: p.y - 34, w: size.w, h: size.h };
    for (let i = 0; i < 6 && chipBoxes.some((c) => hits(box, c)); i++) box.y -= size.h + PAD;
    put(el, box);
  }
  // A layout depends on the window, the phone form, the camera and the toys (relayout); never on a tick. While a
  // mark is dragged it waits for the drop: the leaders follow the mark meanwhile.
  if (layoutDirty && !drag?.moved) {
    layoutDirty = false;
    layoutLabels();
  }
  // Each label glides to its slot (a layout moved it) and its leader follows; a quiet label a token or a chip comes
  // near fades, so neither is hidden; a tick never moves it.
  const glide =
    reduced.matches || !lastFrame ? 1 : 1 - Math.exp(-GLIDE_PER_S * Math.min(0.1, (now - lastFrame) / 1000));
  lastFrame = now;
  for (const l of labels.values()) {
    const slot = l.slot;
    if (!slot || l.el.hidden) {
      l.line.toggleAttribute('hidden', true);
      continue;
    }
    if (!l.cur) l.cur = { x: slot.x, y: slot.y };
    l.cur.x += (slot.x - l.cur.x) * glide;
    l.cur.y += (slot.y - l.cur.y) * glide;
    if (Math.abs(slot.x - l.cur.x) < 0.2) l.cur.x = slot.x;
    if (Math.abs(slot.y - l.cur.y) < 0.2) l.cur.y = slot.y;
    const tf = `translate(${l.cur.x.toFixed(1)}px, ${l.cur.y.toFixed(1)}px)`;
    if (l.el.style.transform !== tf) l.el.style.transform = tf;
    const s = { x: l.cur.x, y: l.cur.y, w: slot.w, h: slot.h };
    leader(l, s);
    let near = chipBoxes.some((c) => c.x < s.x + s.w && s.x < c.x + c.w && c.y < s.y + s.h && s.y < c.y + c.h);
    // An urgent or chosen label fades only under a chip: it is the one to read, and a token beside it stays in view.
    for (let i = 0; i < tokenCount && !near && !l.urgent && !l.sel; i++) {
      const t = tokenPool[i];
      near = t.x > s.x - NEAR_PX && t.x < s.x + s.w + NEAR_PX && t.y > s.y - NEAR_PX && t.y < s.y + s.h + NEAR_PX;
    }
    const o = near ? '0.25' : '';
    if (l.el.style.opacity !== o) l.el.style.opacity = o;
  }
  requestAnimationFrame(loop);
}

// A read-only probe for the headless check: each shown label's box, where it stands now and its mark's disc.
Object.assign(globalThis, {
  callouts: () => {
    return [...labels.values()].map((l) => {
      const m = view.markBox(l.id);
      return {
        id: l.id,
        shown: !l.el.hidden,
        slot: l.slot && { ...l.slot },
        cur: l.cur && { ...l.cur },
        mark: m && { x: m.x, y: m.y, w: m.w, h: m.h },
        toy: toyIds.has(l.id),
        urgent: l.urgent,
        sel: l.sel,
      };
    });
  },
});
// A toy lands (or goes): its label drops (or takes back) the glyph and the hue, and the labels are laid out round it.
view.onToys((ids) => {
  toyIds = ids;
  relayout();
  show();
});
requestAnimationFrame(loop);
