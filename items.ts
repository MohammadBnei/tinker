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

import wasmUrl from './assets/tinker.wasm' with { type: 'file' };
import { createCardsDom } from './cardsDom';
import {
  type Engine,
  frame,
  type ItemDraw,
  loadEngine,
  type NodeState,
  type NodeView,
  OWNER,
  type Route,
  told,
  type View,
  type ViewModel,
  type Wish,
  type WorldEvent,
  type WorldShape,
} from './engine';
import { LADDER, LADDER_PRESETS } from './ladder';
import { createLayoutAuthority } from './layout';
import { createModel, createSpikeRenderer, type Box as MarkBox, TOKEN_SIZE, TOY_CAP } from './render';
import type { Shape } from './style';
import {
  GLYPH_ICON,
  NODE_STATE_HUE,
  pausedStatus,
  SANDBOX_THEME,
  skinOf,
  statusCuts,
  steadyStatus,
  themeFor,
} from './theme';
import { keyColour, ONE_X_TICK_MS } from './tokens';
import { ONE_ITEM, WORLD_PRESETS } from './worlds';

// The engine is the wasm (engine.ts): a page that cannot load it says so and stops, never a blank page.
/** The one alert for a dead engine (it did not load, or it crashed while playing): nothing is shown past it. */
function engineAlert(what: string, e: unknown): void {
  const msg = document.createElement('p');
  msg.setAttribute('role', 'alert');
  msg.style.cssText = 'position:fixed;inset:0;margin:0;padding:2em;background:#0b0f14;color:#e6edf3;z-index:99';
  msg.textContent = `The engine ${what}, so there is nothing to show: ${e instanceof Error ? e.message : String(e)}`;
  document.body.append(msg);
}
let engine: Engine;
let dead = false; // the engine crashed (code 2: it is dead for good): the loop stops, the alert stays
try {
  engine = await loadEngine(wasmUrl);
} catch (e) {
  engineAlert('did not load', e);
  throw e;
}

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
const cardClose = document.getElementById('card-close') as HTMLButtonElement;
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
  syncCoach();
}
menuBtn.addEventListener('click', () => {
  const open = menuBtn.getAttribute('aria-expanded') !== 'true';
  if (open && phone && !cardEl.hidden) closeCard();
  setMenu(open);
});
twinEl.addEventListener('toggle', () => {
  syncCoach();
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

engine.words(WORDS);
let world: WorldShape = engine.load(start); // the core's own copy: canonical, with its tick-0 items kept for reset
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
// The view comes from the engine once per tick or focus change (a step or reset bumps `rev`); every frame places the
// items inside their tick (engine.ts frame).
let rev = 0;
let seen: { key: string; view: View } | undefined;
function viewOf(): View {
  const key = `${rev}|${focus ?? ''}`;
  if (seen?.key !== key) seen = { key, view: engine.view(focus) };
  return seen.view;
}
let vm: ViewModel = frame(viewOf(), frac, focus);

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
/** The check held at some tick this run: Done waits for the answer too (ladder.ts choices). */
let ranOk = false;
/** A question step's question was answered right (no question: answered); Reset keeps it. */
let answered = !ladderStep?.choices;
const ladderAt = ladderStep ? LADDER.indexOf(ladderStep) : -1;
const goPreset = (name: string): void => {
  location.search = `?preset=${encodeURIComponent(name)}`;
};
/**
 * Prev and Next taps gather for NAV_MS, then load the step they add up to, once (a pager's debounce): play-test round
 * 5 tapped Next 7 times and landed 7 steps on, not 8, as taps made during the reload were lost. While the next page
 * loads, and until this one draws its first frame (the HTML starts them disabled), both are disabled.
 */
const NAV_MS = 350;
let navBy = 0;
let navTimer: ReturnType<typeof setTimeout> | undefined;
/** Where the taps lead, in the title: a step, or past the last one the services example. */
function navTitle(): void {
  const to = ladderAt + navBy;
  (ladderTitle.firstElementChild as HTMLElement).textContent =
    to >= LADDER.length ? 'services · ' : `step ${to + 1} of ${LADDER.length} · `;
}
function navStep(by: number): void {
  // Bounded: from the first step to one past the last (the services example), so a Prev after extra Nexts counts.
  navBy = Math.min(LADDER.length - ladderAt, Math.max(-ladderAt, navBy + by));
  navTitle();
  clearTimeout(navTimer);
  navTimer = setTimeout(() => {
    const to = ladderAt + navBy;
    navBy = 0;
    if (to === ladderAt) return;
    ladderPrev.disabled = ladderNext.disabled = true;
    goPreset(to >= LADDER.length ? 'services' : LADDER[to].id);
  }, NAV_MS);
}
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
  if (!ladderStep || passedRun) return;
  if (!ranOk && ladderStep.check(world, log)) {
    ranOk = true;
    // The run did it, the question is still open: say so (play-test round 7: step 4 read Done before any answer).
    if (!answered) {
      (document.getElementById('l-verdict') as HTMLElement).textContent = 'Done running it: now answer.';
      reframe(); // the plate grew a line: the map and the labels keep clear of it
      relayout();
    }
  }
  if (!ranOk || !answered) return;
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
  ladderPrev.addEventListener('click', () => (before || navBy > 0) && navStep(-1));
  ladderNext.append(icon('next'));
  // The last step leads out of the ladder to the services example (free play after the tutorial).
  ladderNext.setAttribute('aria-label', after ? `next step: ${after.title}` : 'next: the services example');
  ladderNext.addEventListener('click', () => navStep(1));
  ladderTitle.addEventListener('click', () => setIntro(ladderTitle.getAttribute('aria-expanded') !== 'true'));
  document.getElementById('l-intro-close')?.addEventListener('click', () => {
    ladderTitle.focus({ preventScroll: true });
    setIntro(false);
  });
  syncLadder();
  if (ladderStep.choices) askChoices(ladderStep.choices);
  // Back to this page from the back/forward cache: the page is as it was left, mid-navigation (Prev and Next disabled,
  // the title on the step the taps led to). It is this step again.
  addEventListener('pageshow', (e: PageTransitionEvent) => {
    if (!e.persisted) return;
    clearTimeout(navTimer);
    navBy = 0;
    navTitle();
    ladderPrev.disabled = ladderNext.disabled = false;
    syncLadder();
  });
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
        verdict.replaceChildren(ok, document.createTextNode(ranOk ? '' : ' Run it to see it happen.'));
        answered = true;
        checkLadder();
      } else {
        // A wrong one tried: a plain button, dimmed and disabled (it is no toggle, so no aria-pressed).
        b.dataset.tried = '1';
        b.setAttribute('aria-disabled', 'true');
        verdict.textContent = `Not ${o}. Try another, or run it and watch.`;
      }
      reframe(); // the plate grew a line: the map and the labels keep clear of it
      relayout();
    });
    options.append(b);
  }
}

// The renderer draws an old-model copy of the world's nodes and links, with the same ids.
const model = createModel(
  // Each form takes the theme's shape; a wait or a Thing with a timer takes rule 'wait' and its delay, for its
  // drain arc.
  world.nodes.map((n) => ({
    id: n.id,
    form: SANDBOX_THEME.form[n.form].shape as Shape,
    rule:
      n.behaviour === 'wait' || n.params?.delay !== undefined ? 'wait' : n.behaviour === 'press' ? 'button' : 'relay',
    label: n.label,
    ...(n.params?.delay !== undefined && { delay: n.params.delay }),
    ...(n.outcome && { outcome: n.outcome }),
  })),
  // A NOT cause ends in a bar, not an arrowhead (R7): the old model's `clear` look.
  world.links.map((l) => ({
    id: l.id,
    a: l.a,
    b: l.b,
    kind: l.kind === 'flow' ? 'flows' : l.kind === 'cause' ? 'causes' : 'related',
    ...(l.not && { clear: true }),
  })),
);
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
// The chosen mark hangs a card from its top (cards.ts places it, cardsDom.ts draws it): the why card's anchor on the map.
// Its own selection, not the renderer's: the mark takes no halo for it.
const cardScene = { ...model, state: { hovered: null, selected: null as string | null } };
const cards = createCardsDom(document.getElementById('cards') as HTMLElement, (id) => focusNode(id));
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
/**
 * Play's one-time pointer (Material Design's feature discovery: after the viewer's first related action, the control
 * pulses and one short line says what it does; shown once, gone for good once used). Play-test round 5: "start" moved
 * one tick and froze, and nothing said Play (an unlabelled ▶ on a phone) runs the clock. The paused press keeps its
 * batching (act); the pointer comes after its tick lands. Per viewer: no storage just shows it again.
 */
const COACH_KEY = 'tinker.hint.play';
const COACH_TEXT = 'Play runs the clock';
const coachEl = document.getElementById('coach') as HTMLElement;
const coachGo = document.getElementById('coach-go') as HTMLButtonElement;
coachGo.append(icon('▶'), ` ${COACH_TEXT}`);
coachGo.addEventListener('click', () => playBtn.click()); // Play's click dismisses it (coachPlay(false))
document.getElementById('coach-close')?.append(icon('close'));
document.getElementById('coach-close')?.addEventListener('click', () => coachPlay(false));
let coachSeen = false;
try {
  coachSeen = localStorage.getItem(COACH_KEY) === '1';
} catch {}
/** Shown (until Play, its × or Escape); drawn only while no sheet is open (syncCoach). */
let coachOn = false;
function coachPlay(on: boolean): void {
  if (on) {
    if (coachSeen || playing || coachOn) return;
    coachOn = true;
    announceEl.textContent = `Tip: ${COACH_TEXT}.`; // said once: it never comes back once seen
  } else {
    coachOn = false;
    if (!coachSeen) {
      coachSeen = true;
      try {
        localStorage.setItem(COACH_KEY, '1');
      } catch {}
    }
  }
  syncCoach();
}
/** The bubble hides under an open sheet (the menu, the card, the list): it never stands over one. */
function syncCoach(): void {
  playBtn.classList.toggle('coach', coachOn);
  const hide = !coachOn || menuBtn.getAttribute('aria-expanded') === 'true' || !cardEl.hidden || twinEl.open;
  if (hide === coachEl.hidden) return;
  coachEl.hidden = hide;
  placeCoach();
  relayout(); // the labels keep clear of it
}
/**
 * The pointer stands over the dock on a phone (its bar is at the bottom; never over "start", the press just made),
 * under Play on a wide screen; its tip is over Play, which pulses.
 */
function placeCoach(): void {
  if (coachEl.hidden) return;
  const r = playBtn.getBoundingClientRect();
  const left = Math.min(Math.max(8, r.left + r.width / 2 - 24), innerWidth - 8 - coachEl.offsetWidth);
  coachEl.style.left = `${left}px`;
  coachEl.style.setProperty('--tip', `${r.left + r.width / 2 - left}px`);
  coachEl.style.top = phone ? '' : `${r.bottom + 10}px`;
  const dockTop = Math.min(
    r.top,
    ...[...pressesEl.children].map((el) => el.getBoundingClientRect()).flatMap((b) => (b.height ? [b.top] : [])),
  );
  coachEl.style.bottom = phone ? `${innerHeight - dockTop + 10}px` : '';
  coachEl.classList.toggle('below', !phone);
  coachEl.classList.toggle('free', phone && dockTop < r.top); // a dock row between: no tip, which would point at it
}
addEventListener('resize', () => {
  view.resize();
  relayout();
  statusEl.dataset.text = ''; // fitted again to the new width
  show();
});

const glyphOf = (state: NodeState): string => SANDBOX_THEME.nodeState[state].glyph ?? '';
const hex6 = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
const hex = (slot: number): string => hex6(keyColour(slot));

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
  /** A gate: its name and count are what the lesson reads, so a far slot still shows it (as a switch's). */
  gate: boolean;
  /** What the sizes were measured for (the widest parts, full and abbreviated, the classes, the phone form). */
  mkey?: string;
  slot?: {
    x: number;
    y: number;
    w: number;
    h: number;
    wrap: boolean;
    short: boolean;
    far: boolean;
    abbr: boolean;
    /** A plate's name on its pin (under its plate): no leader, and it never glides. */
    pin?: boolean;
  };
  /** The near ring spot its slot came from (layoutLabels): tried first at the next layout, so a small orbit keeps it. */
  ring?: { deg: number; gap: number; wrap: boolean; abbr: boolean; short: boolean; clean: boolean };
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
      gate: n.need !== undefined,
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
/** A step whose lesson says "press start, then watch" (ladder.ts LadderStep.watch): data, never read off the prose. */
const watchStep = ladderStep?.watch === true;
let autoPlayed = false;
/** The next press runs the clock (act's first branch): the tick line's cue reads this same test, so they agree. */
const pressPlays = (): boolean => !playing && watchStep && !autoPlayed;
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
  if (pressPlays()) {
    // The lesson says "press start, then watch": its first press runs the clock (Opus Magnum's run button), so the
    // words and the page agree. Once per run (Reset brings it back); every other step keeps the paused turn.
    autoPlayed = true;
    coachPlay(false); // the clock already runs: the Play tip has nothing left to teach
    setPlaying(true);
    announceEl.textContent = 'Playing'; // the switch is said, not silent (after show(), which speaks the status)
    return;
  }
  show();
  if (playing) return;
  clearTimeout(batch);
  batch = setTimeout(() => {
    stepOnce();
    coachPlay(true); // the first paused press took one tick: Play is what runs the clock on
  }, BATCH_MS);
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
    // On desktop the sheet is gone: focus goes to the hung card, which the next frame draws.
    if (hung)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('#cards .selected')?.focus({ preventScroll: true }),
      );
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
      el.style.borderColor = hex(i.slot);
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
  if (dead) return;
  try {
    log.push(...engine.step(wishes));
    world = engine.world();
  } catch (e) {
    dead = true;
    playing = false;
    engineAlert('stopped', e);
    return;
  }
  rev++;
  wishes = [];
  checkLadder();
  show();
}

/**
 * The status line in its two phone lines: the first of theme.ts statusCuts that fits (sentences whole, never a cut
 * across two; `+N more` counts the hidden sentences only, never a fact: play-test round 5). The full line is the
 * button's name, and a tap opens it.
 */
function fitStatus(text: string): void {
  statusEl.setAttribute('aria-label', text);
  const over = (): boolean => statusEl.scrollHeight > statusEl.clientHeight + 1;
  for (const cut of phone ? statusCuts(text) : [text]) {
    setText(statusEl, cut);
    if (!over()) return;
  }
}

/**
 * Paused after the clock has run: nothing moves, so the headline never says "moving" (play-test round 7: step 2 stood
 * still at tick 1 under "#1 moving start → B"). It opens with "paused", as Factorio's and Mini Metro's paused banner,
 * and an item between two marks is "between" them.
 */
const isPaused = (): boolean => !playing && world.tick > 0;
const headline = (): string => (isPaused() ? pausedStatus(vm.status) : vm.status);
let spoken = '';
function show(): void {
  vm = frame(viewOf(), frac, focus);
  buildStacks();
  const status = headline();
  if (statusEl.dataset.text !== `${status}|${phone}`) {
    statusEl.dataset.text = `${status}|${phone}`;
    fitStatus(status);
  }
  // The live region speaks when the state changes, not when a counter ticks ("6 of 30 ticks" -> "7 of 30"); a
  // refusal said again on a later tick is a new event, so the latest refusal's tick is part of what is spoken. It
  // holds the status without its running count ("counting to 30"): play-test round 5 read its copy, kept from the
  // state's first tick, as a second status that disagreed ("1 of 30" beside "10 of 30"). One source, the view
  // model's status; the count is the visible line's alone. Only a running count (present.ts: "(3 of 6)", "3 of 6
  // ticks"), never a label's own words (play-test round 6: "quorum: 2 of 3 online" read "counting to 3 online").
  const refusedAt = log.findLast((e) => e.t === 'refused')?.tick ?? -1;
  const steady = steadyStatus(status);
  const said = `${steady}\u0000${refusedAt}`;
  if (said !== spoken) {
    spoken = said;
    announceEl.textContent = steady;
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
  // Paused (the headline says so): what the next press does, from act's own branch, first. On a watch step it runs
  // the clock; else it takes one tick and stops again (the paused turn).
  const cue = isPaused() ? (pressPlays() ? 'next press plays · ' : 'next press steps once · ') : '';
  tickEl.textContent = `${cue}${
    phone
      ? `tick ${world.tick} · ${clock} · ${world.tickSeconds} s a tick${speed > 1 ? ` · ${speed}×` : ''}${wishes.length ? ` · ${wishes.length} next tick` : ''}`
      : `tick ${world.tick} (${clock}) · ${pace}${queued.join('')}`
  }`;
  tickEl.classList.toggle('paused', isPaused());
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
    // A clock is off between its pulses by design: its label says when it pulses (count), never OFF (round 7: the
    // Watchdog, "always firing", read OFF).
    const st = toggle || (FACTS.has(n.id) ? (n.state === 'held' ? 'on' : n.pulse ? '' : 'off') : '');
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
  syncCoach(); // the card may have opened or closed
}

/** Each node's state and count at the start: a node that still reads so, idle, is quiet on a phone. */
const startLook = new Map(engine.view().nodes.map((n) => [n.id, `${n.state}|${n.count ?? ''}`]));
/**
 * Each machine's plate (play-test round 5: on a phone a machine read as three loose objects, toy, timers and switch,
 * and its place had no name). A room (a place with a capacity) takes the told nodes its flows read (their guard
 * terms), then, in turn, what causes them, and its side slots (as the fold's); a node two rooms would take (a quorum)
 * belongs to neither, and nothing is reached through it. render.ts draws the group on one plate; the room's label is
 * the plate's one name, pinned under it. The projector's reading of the graph only: the world is never changed.
 */
const plateGroups = (() => {
  const flows = world.links.filter((l) => l.kind === 'flow');
  const rooms = world.nodes.filter((n) => n.params?.capacity !== undefined).map((n) => n.id);
  const roomSet = new Set(rooms);
  const taken = new Map<string, string>(); // node -> its room
  const shared = new Set<string>();
  const tells = new Set(world.nodes.filter(told).map((n) => n.id));
  let front = new Map(
    rooms.map((r) => [
      r,
      new Set(
        flows.filter((l) => l.a === r || l.b === r).flatMap((l) => (l.when ?? []).map((t) => t.replace(/^!/, ''))),
      ),
    ]),
  );
  while ([...front.values()].some((f) => f.size)) {
    const claims = new Map<string, number>();
    for (const f of front.values()) for (const id of f) claims.set(id, (claims.get(id) ?? 0) + 1);
    const next = new Map<string, Set<string>>();
    for (const [room, f] of front) {
      const add = new Set<string>();
      for (const id of f) {
        if (taken.has(id) || shared.has(id) || roomSet.has(id) || !tells.has(id)) continue;
        if ((claims.get(id) ?? 0) > 1) shared.add(id);
        else {
          taken.set(id, room);
          for (const l of world.links) if (l.kind === 'cause' && l.b === id) add.add(l.a);
        }
      }
      next.set(room, add);
    }
    front = next;
  }
  const groups = new Map<string, string[]>();
  for (const room of rooms) {
    const slots = flows
      .filter((l) => l.a === room)
      .map((l) => l.b)
      .filter(
        (b) =>
          !roomSet.has(b) &&
          flows.some((l) => l.a === b && l.b === room) &&
          flows.every((l) => (l.a !== b && l.b !== b) || l.a === room || l.b === room),
      );
    const parts = [...[...taken].flatMap(([id, r]) => (r === room ? [id] : [])), ...slots];
    if (parts.length) groups.set(room, [room, ...parts]);
  }
  return groups;
})();
const plateOf = new Map([...plateGroups.keys()].map((room, i) => [room, i]));
/** Each plate member's room (its plate's name). */
const plateRoom = new Map([...plateGroups].flatMap(([room, ids]) => ids.map((id) => [id, room] as const)));
view.setGroups([...plateGroups.values()]);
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
  // or one that drives another) stays out, and so, in turn, does a part linked only through it. Its room's plate is
  // its group too (play-test round 7: the timers its own switch drives never folded, and a phone's machine showed
  // three toys in a row, read as three pods beside "1/3"): a link to the plate's switch stays on the plate. A cause
  // into a part from outside (the quorum a NotReady timer reads) is only not drawn while folded: the part drives
  // nothing outside, so nothing outside loses a link it shows.
  let parts = [...timers, ...slots];
  for (let n = -1; n !== parts.length; ) {
    n = parts.length;
    const group = new Set([room.id, ...parts, ...(plateGroups.get(room.id) ?? [])]);
    parts = parts.filter((p) =>
      world.links.every(
        (l) => (l.a !== p && l.b !== p) || (group.has(l.a) && group.has(l.b)) || (l.kind === 'cause' && l.b === p),
      ),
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
    count: n.switch
      ? ''
      : n.pulse
        ? // Its next tick, laid out a digit wider: the label never grows as the clock runs on.
          `pulses every ${n.pulse.every}, next at ${widest ? `${n.pulse.next}9` : n.pulse.next}`
        : [widest ? most : n.count, n.need].filter(Boolean).join(' '),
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
    b.setAttribute('aria-label', `${fold} part${fold === 1 ? '' : 's'} and their links folded`);
    b.append(icon('⧉'), String(fold));
    // A space apart from the count (play-test round 5 read "node-3 1/31": the count and the badge as one number).
    l.el.append(' ', b);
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
  l.el.hidden =
    !s || (s.short && !l.tiny) || (s.far && !l.urgent && !l.sel && !l.el.classList.contains('switch') && !l.gate);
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
  else if (e.key === 'Escape' && !coachEl.hidden) coachPlay(false);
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
const helpBtn = document.getElementById('help') as HTMLButtonElement;
// A bar too narrow for every control (a 320 px phone) sends the key into the "more" sheet, as Android's app bar sends
// the actions that do not fit to its overflow menu; the clock's controls stay in the bar.
const narrowMq = matchMedia('(max-width: 379px)');
const syncNarrow = (): void => {
  if (narrowMq.matches) document.getElementById('more')?.prepend(helpBtn);
  else menuBtn.before(helpBtn);
};
syncNarrow();
narrowMq.addEventListener('change', syncNarrow);
helpBtn.addEventListener('click', () =>
  choose(() => {
    if (menuBtn.getAttribute('aria-expanded') === 'true') setMenu(false); // from the sheet: the card takes its place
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
  const why = engine.why({ node: id });
  // The why lines hold the count already: the head then says only what the timer does, so the count is said once.
  const head = why.lines.length
    ? `${nameOf(id)} ${on ? 'is on' : `goes on after ${delay} ticks`}`
    : on
      ? `${nameOf(id)} is on: held ${delay} of ${delay} ticks`
      : `${nameOf(id)} held ${k ?? 0} of ${delay} ticks; at ${delay} of ${delay} it goes on`;
  return { lines: [head, ...why.lines], links: why.links };
}

/**
 * A gate's inputs (present.ts NodeView.inputs, for the key its count reads): each by its name and whether it reads
 * true now (a NOT input reads true while its node does not hold), and their links, which "why" lights.
 */
function inputsOf(n: NodeView): { words: string; links: string[] } {
  const ins = n.inputs ?? [];
  const words = ins.map((i) => `${i.not ? 'not ' : ''}${i.label} (${i.on !== i.not ? 'true' : 'false'})`);
  return { words: words.join(', '), links: ins.map((i) => i.link) };
}

/** The why lines the map's hung card carries on desktop; the sheet leaves them out there (each fact shows once). */
let hungWhy: string[] = [];
let hungTitle: string | undefined; // an item's card is about the item, not the node it sits at
let hung = false; // the card is the map's hung card (desktop): it carries the buttons, the sheet is gone
/** The panels over the map, read from the DOM now: the hung card keeps clear of them. */
function panels(): DOMRect[] {
  return [...document.querySelectorAll('#hud > *, #card, #twin, #coach, #restored')]
    .filter((el) => !(el as HTMLElement).hidden && !el.matches('.sr, .hung, #cards'))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
}
/** Every chip's box at the last frame, to keep the hung card off them. */
const chipAt = new Map<HTMLElement, Box>();
const asRect = (b: Box, pad: number) => ({
  left: b.x - pad,
  right: b.x + b.w + pad,
  top: b.y - pad,
  bottom: b.y + b.h + pad,
});
/** What the hung card is about, as screen rectangles (padded): its item's token and chip, or its node's mesh and label. */
function anchorRects(): { keep: ReturnType<typeof asRect>[]; soft: ReturnType<typeof asRect>[] } {
  const keep: ReturnType<typeof asRect>[] = [];
  const d = vm.items.find(isFocused);
  const own = d && chips.get(d.chip);
  if (d) {
    const p = view.screenOfItem(d);
    const half = tokenHalfPx(view.markBox(d.node)?.depth ?? 30) + 12;
    if (p) keep.push({ left: p.x - half, right: p.x + half, top: p.y - half, bottom: p.y + half });
    const b = own && !own.hidden && chipAt.get(own);
    if (b) keep.push(asRect(b, 12));
  } else if (picked) {
    const m = view.markBox(picked);
    if (m) keep.push(asRect(m, 12));
    const l = labels.get(picked);
    if (l?.cur && l.slot && !l.el.hidden) keep.push(asRect({ x: l.cur.x, y: l.cur.y, w: l.slot.w, h: l.slot.h }, 12));
  }
  const soft = [...chipAt].filter(([el]) => el !== own && el.isConnected && !el.hidden).map(([, b]) => asRect(b, 0));
  return { keep, soft };
}
const cardHeader = cardTitle.parentElement as HTMLElement;
function showCard(): void {
  hungWhy = [];
  hungTitle = undefined;
  const node = picked ? vm.nodes.find((n) => n.id === picked) : undefined;
  const item = vm.items.find(isFocused);
  if (item || node) statusCard = legendCard = false;
  statusEl.setAttribute('aria-expanded', String(statusCard));
  document.getElementById('help')?.setAttribute('aria-expanded', String(legendCard));
  cardEl.hidden = !item && !node && !statusCard && !legendCard;
  if (cardEl.hidden) {
    cardLinks = [];
    hung = false;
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
    lines = [headline(), tickEl.textContent ?? ''];
    cardLinks = [];
  } else if (item && focus) {
    const why = engine.why({ subject: focus });
    // The name as everywhere (`#1`); the version only here, where it matters (it rises with each round).
    const v = Number(item.key.split('@')[1] ?? 1);
    title = `#${focus}${v > 1 ? ` · version ${v}` : ''}`;
    lines = why.lines;
    cardLinks = why.links;
    hungTitle = title;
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
    const ins = n.inputs ? inputsOf(n) : undefined;
    const why = engine.why({ node: n.id }); // the engine's own why for this mark, when it has one
    // The detail keeps present.ts' "k of n (needs m)" (the count's one source); the inputs line names each input.
    const detail = parts.join(', ');
    lines = [detail, ins && `needs ${n.needs} of: ${ins.words}`, exitWords(n.id)].filter((x): x is string =>
      Boolean(x),
    );
    lines.push(...why.lines);
    // "why" lights its input links (Unreal Blueprint: a chosen node's wires glow), or the chain the engine walked.
    cardLinks = why.lines.length ? why.links : (ins?.links ?? []);
  }
  hung = !phone && !legendCard && !statusCard;
  cardEl.classList.toggle('hung', hung);
  if (hung) [hungWhy, lines] = [lines, []];
  // The buttons live in the hung card on desktop, in the sheet's header otherwise (moved only when it changes).
  const tools = hung ? cards.tools : cardHeader;
  for (const b of [cardWhy, cardSwitch, cardClose]) if (b.parentElement !== tools) tools.append(b);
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
        b.style.borderColor = hex(i.slot);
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
// Kept per viewer across free-play presets and visits (play-test round 6: steps 20-22 dragged at 1×), but every ladder
// step starts at 1×: a teaching step is paced for reading, and a saved 16× ran ladder-1's lesson past unseen. A stored
// value is untrusted (only a known speed), and no storage plays at 1×.
const SPEEDS = [1, 4, 16];
const SPEED_KEY = 'tinker.speed';
let speed = 1;
try {
  const v = Number(localStorage.getItem(SPEED_KEY));
  if (!ladderStep && SPEEDS.includes(v)) speed = v;
} catch {}
const speedBtn = document.getElementById('speed') as HTMLButtonElement;
const syncSpeed = (): void => {
  speedBtn.textContent = `${speed}×`;
  speedBtn.setAttribute('aria-label', `speed ${speed}×`);
};
syncSpeed();
speedBtn.addEventListener('click', () => {
  const tickMs = ONE_X_TICK_MS / speed;
  const into = playing ? (performance.now() - lastTickAt) / tickMs : 0;
  speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
  syncSpeed();
  hideRestored();
  try {
    if (!ladderStep) localStorage.setItem(SPEED_KEY, String(speed)); // a step's speed is that step's only
  } catch {}
  lastTickAt = performance.now() - into * (ONE_X_TICK_MS / speed);
  show();
});
playBtn.addEventListener('click', () => {
  coachPlay(false);
  setPlaying(!playing);
});
function setPlaying(on: boolean): void {
  clearTimeout(batch); // playing, the queued moves land at the next tick
  playing = on;
  const word = playing ? 'Pause' : 'Play';
  playBtn.setAttribute('aria-label', word);
  (playBtn.querySelector('.txt') as HTMLElement).textContent = word;
  playBtn.querySelector('.ico')?.replaceWith(icon(playing ? 'pause' : '▶'));
  lastTickAt = performance.now() - frac * (ONE_X_TICK_MS / speed);
  show();
}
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
  world = engine.reset();
  rev++;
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
  ranOk = false;
  autoPlayed = false;
  if (!answered) {
    // The run's verdict ("Done running it") goes with the run; an answer's stays.
    (document.getElementById('l-verdict') as HTMLElement).textContent = '';
    reframe();
    relayout();
  }
  syncLadder();
  show();
});
// A click on a mark focuses its item, as its list row does; a drag (orbiting the camera) does not. A drag that starts
// on a mark moves it along the ground instead (the owner's play: a layout change, never the world's), and is kept
// per preset; one that starts off the marks orbits the camera, as before. Captured before OrbitControls sees it.
let downAt = { x: 0, y: 0 };
let drag: { id: string; dx: number; dz: number; moved: boolean } | undefined;
let dragDirty = false;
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
    dragIds.clear();
    dragIds.add(id);
    const room = plateRoom.get(id);
    if (room) dragIds.add(room); // its plate moves too, and the plate's name with it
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
  view.moveMark(drag.id); // its links and its timer arc follow, in place
  // And its label (play-test round 5: "node-1 3/3" stayed behind while dragged), alone: the rest stay put until
  // the drop lays them all out again (endDrag).
  dragDirty = true;
});
function endDrag(): void {
  dragDirty = false;
  if (drag?.moved) {
    hideRestored();
    storeLayout();
    relayout();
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
function resetLayout(): void {
  for (const id of Object.keys(moved)) delete moved[id];
  storeLayout();
  for (const n of world.nodes) layout.place(n.id, { x: n.x, z: n.z });
  view.refresh();
  relayout();
}
document.getElementById('reset-layout')?.addEventListener('click', resetLayout);
/**
 * A saved layout or speed was applied: one small notice says so, with its undo, once per load (play-test round 7: a
 * dragged bench and 16× carried into later visits with no word; Figma's "layout changed · reset" toast). It goes on
 * its own after RESTORED_MS, at its reset, or at the first drag or speed change.
 */
const RESTORED_MS = 8000;
const restoredEl = document.getElementById('restored') as HTMLElement;
function hideRestored(): void {
  if (restoredEl.hidden) return;
  restoredEl.hidden = true;
  relayout(); // the labels may take its room back
}
{
  const what = [Object.keys(moved).length ? 'layout' : '', speed > 1 ? `${speed}×` : ''].filter(Boolean);
  if (what.length) {
    (document.getElementById('restored-text') as HTMLElement).textContent = `${what.join(' and ')} restored ·`;
    restoredEl.hidden = false;
    setTimeout(hideRestored, RESTORED_MS);
    document.getElementById('restored-reset')?.addEventListener('click', () => {
      resetLayout();
      if (speed > 1) {
        speed = SPEEDS[SPEEDS.length - 1];
        speedBtn.click(); // past the last speed: back to 1×, stored as such
      }
      hideRestored();
    });
  }
}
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
const CLAMP_PX = 24; // px the window's edge may push a label off its spot before the spot is refused
const GAP_X = 12; // px kept between two labels side by side, so two never read as one line
/** px a label stands nearer its own mark than any other (layoutLabels ownNearest). */
const NEAREST_PX = 4;
/** px a far label's centre keeps from every other mark. */
const FAR_CLEAR_PX = 28;
type Slot = Box & { wrap: boolean; short: boolean; far: boolean; abbr: boolean; pin?: boolean };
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
/** The labels a drag re-places: the dragged mark's, and its plate's name. */
const dragIds = new Set<string>();
/** The HUD's boxes and the dock's top at the last full layout: a drag's partial layout reads them. */
let hudBoxes: Box[] = [];
let dockTopAt = Number.POSITIVE_INFINITY;
/** How far a plate's name may be nudged off its pin (px, down first: away from its plate), before the ring search. */
const PLATE_NUDGE = [0, 8, 16, 28, 42, -8, -16];
function layoutLabels(only?: ReadonlySet<string>): void {
  // screenOf is a mark's top; its radius on screen is its world radius (about 1) over its depth, times the focal.
  const focal = innerHeight / (2 * Math.tan((view.camera.fov * Math.PI) / 360));
  const hard: Box[] = [];
  const chipRoom: Box[] = []; // a label goes here only when nothing else is free: a chip may come over it
  const at = new Map<string, { x: number; y: number; r: number; bottom: number; arc: number }>();
  const anchors: { id: string; b: Box }[] = []; // every drawn mark and timer arc, by node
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
    anchors.push({ id, b: { x: m.x, y: m.y, w: m.w, h: m.h } });
    // Where items rest, their chips stand beside the mark, past its tokens (loop): that room is the chips', kept even
    // while empty.
    if (resting.has(id)) {
      const w = chipColW(id) + 4 * tokenHalfPx(m.depth);
      chipRoom.push({
        x: chipsLeft(m.x + m.w, w) ? m.x - w : m.x + m.w, // the side the frame loop puts them
        y: m.y + m.h / 2 - CHIP_H / 2,
        w,
        h: stackChips() * (CHIP_H + PAD),
      });
    }
    if (arc) {
      const b = { x: p.x - arc, y: bottom - 1.7 * arc, w: 2 * arc, h: 1.7 * arc };
      hard.push(b);
      anchors.push({ id, b });
    }
  }
  /**
   * A label is read as naming the mark it stands nearest (Gestalt proximity; Google Maps keeps a pin's name nearer its
   * pin than any other): a slot nearer another mark (or its timer arc) than its own is refused. Play-test round 6: "wire
   * live" stood over the bell's cube, and a tap there opened "bell ringing"; "node-2" hung under node-1's plate.
   * A plate's name counts its whole plate as its own. ponytail: a scan of every mark per try, fine at ~60 marks.
   */
  // Measured from the box's point nearest its own mark's centre, where its leader attaches (leader): a wide label
  // beside its cube reads as its cube's even when its far end reaches past a neighbour. The label in hand is set once
  // per label (ownIds, ownX, ownY) and nearest() answers through dOwn and dOther: a drag lays out on every move, so a
  // try allocates nothing.
  const gapTo = (a: Box, x: number, y: number): number =>
    Math.hypot(Math.max(a.x - x, 0, x - a.x - a.w), Math.max(a.y - y, 0, y - a.y - a.h));
  let ownId = '';
  let ownIds: readonly string[] | undefined; // a plate's name: its whole plate is its own
  let ownX = 0;
  let ownY = 0;
  let dOwn = 0;
  let dOther = 0;
  const nearest = (b: Box): void => {
    const qx = Math.min(Math.max(ownX, b.x), b.x + b.w);
    const qy = Math.min(Math.max(ownY, b.y), b.y + b.h);
    dOwn = Number.POSITIVE_INFINITY;
    dOther = Number.POSITIVE_INFINITY;
    for (const a of anchors) {
      const d = gapTo(a.b, qx, qy);
      if (ownIds ? ownIds.includes(a.id) : a.id === ownId) dOwn = Math.min(dOwn, d);
      else dOther = Math.min(dOther, d);
    }
  };
  /**
   * What a label names, for the nearest-mark rule: a plate's name its whole plate; a switch on a plate its plate too
   * (play-test round 7: a phone's node-2 switch, refused every spot beside its plate's other toys, floated to the top
   * of the screen), so it stands by its machine.
   */
  const ownPlate = (id: string, sw: boolean): readonly string[] | undefined => {
    const room = plateOf.has(id) ? id : sw ? plateRoom.get(id) : undefined;
    return room === undefined ? undefined : plateGroups.get(room);
  };
  /** A new slot stands NEAREST_PX nearer its own mark than any other; the slot it had keeps while not nearer another. */
  const ownNearest = (b: Box, kept = false): boolean => {
    nearest(b);
    return kept ? dOwn <= dOther : dOwn + NEAREST_PX <= dOther;
  };
  /** A far label (its leader is long) at least stands off every other mark, so it never reads as that one's name. */
  const offOthers = (b: Box): boolean => {
    nearest(b);
    return dOther >= FAR_CLEAR_PX;
  };
  /** Off every other mark, and not much nearer one of them than its own (a switch's near fallback). */
  const nearlyOwn = (b: Box): boolean => {
    nearest(b);
    return dOther >= FAR_CLEAR_PX && dOwn <= 1.5 * dOther;
  };
  if (!only) {
    // The HUD's fixed parts are never covered; the card, the list and the menu are sheets over the map, not room.
    // The dock's presses stand over the map while the menu is closed (in it, they are part of the sheet).
    const dock = menuBtn.getAttribute('aria-expanded') === 'true' ? [] : [...pressesEl.children];
    placeCoach();
    hudBoxes = [];
    for (const el of [statusEl, tickEl, barEl, twinEl.querySelector('summary'), ladderEl, hintEl, coachEl, ...dock]) {
      const r = el?.getBoundingClientRect();
      if (r?.width && r.height) hudBoxes.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    // A phone's card stands on the dock's measured top (the bar, or a press waiting above it, wrapped or not), the
    // bottom render.ts frameAll frames the map to: never under "start" (play-test round 3), never over a second dock
    // row. A desktop's hangs under the HUD's measured bottom, which grows with the lesson plate: never under the bar.
    dockTopAt = Math.min(
      ...[barEl, ...dock].map((el) => el.getBoundingClientRect()).flatMap((r) => (r.height ? [r.top] : [])),
    );
    const hudBottom = (barEl.parentElement as HTMLElement).getBoundingClientRect().bottom + 8;
    cardEl.style.bottom = phone && Number.isFinite(dockTopAt) ? `${innerHeight - dockTopAt + 8}px` : '';
    cardEl.style.top = phone ? '' : `${hudBottom}px`;
    cardEl.style.maxHeight = phone ? '' : `${innerHeight - hudBottom - 8}px`;
    // The restored notice stands over the dock on a phone (its bar is at the bottom), at the foot of a desktop's map.
    restoredEl.style.bottom = phone && Number.isFinite(dockTopAt) ? `${innerHeight - dockTopAt + 8}px` : '';
    const r = restoredEl.getBoundingClientRect();
    if (r.width && r.height) hudBoxes.push({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
  hard.push(...hudBoxes);
  const free = (b: Box, gap = GAP_X): boolean => !hard.some((t) => hits(b, t, gap));
  const clear = (b: Box): boolean => free(b) && !chipRoom.some((t) => hits(b, t));
  // A plate's name first: it stands where its plate puts it, and the rest keep clear of it.
  const rank = (id: string): number => (plateOf.has(id) ? 9 : (ORDER.get(id) ?? 0));
  const order = [...labels].filter(([id]) => !only || only.has(id)).sort(([a], [b]) => rank(b) - rank(a));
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
  // A drag's partial layout: every other label stays where it stands, as room taken (and a switch's order kept).
  if (only)
    for (const [id, l] of labels) {
      const m = at.get(id);
      if (only.has(id) || !l.slot || l.el.hidden) continue;
      hard.push(l.slot);
      if (m && l.el.classList.contains('switch')) switchesAt.push({ mark: m.y, slot: l.slot.y + l.slot.h / 2 });
    }
  for (const [id, l] of order) {
    const p = at.get(id);
    l.slot = undefined;
    const ring = l.ring;
    l.ring = undefined;
    if (!p) {
      placeSlot(l);
      continue;
    }
    // Sized for the widest text it can take (Label): the actual text is filled back once measured.
    const cls = l.el.className;
    const n = vm.nodes.find((x) => x.id === id) as NodeView;
    const sw = cls.includes('switch');
    const st = sw || FACTS.has(id) ? 'off' : '';
    const pending = cls.includes('pending');
    // Measured once per text (the widest parts, full and abbreviated), classes and phone form: a layout that finds
    // the same key reads the sizes back (a drag lays out on every move).
    const pa = labelParts(n, true, true);
    const pf = labelParts(n, true, false);
    const mkey = [pa.glyph, pa.name, pa.count, pa.fold, pf.name, pf.count, sw, pending, st, phone].join('|');
    if (l.mkey !== mkey) {
      l.mkey = mkey;
      const now = [...l.el.childNodes];
      l.el.hidden = false;
      l.el.style.width = '';
      // The full name first; a phone measures its abbreviation too, the fallback when the full name finds no room.
      const measureAs = (parts: ReturnType<typeof labelParts>): [number, number, number, number] => {
        fillLabel(l, n.state, parts, sw ? 'off' : '', pending, st);
        const line = [l.el.offsetWidth, l.el.offsetHeight];
        l.el.classList.add('wrap');
        return [line[0], line[1], l.el.offsetWidth, l.el.offsetHeight];
      };
      [l.aw, l.ah, l.aww, l.awh] = measureAs(pa);
      [l.w, l.h, l.ww, l.wh] = measureAs(pf);
      l.el.classList.replace('wrap', 'short');
      l.sw = l.el.offsetWidth;
      l.el.replaceChildren(...now);
      l.el.className = cls;
    }
    if (plateOf.has(id)) {
      // A plate's name: pinned under its plate, whole (never cut or abbreviated), when that spot is clear of every
      // mark, label and the HUD, on screen and above the dock (it never takes a tap meant for a toy); else nudged off
      // its pin, else it searches its ring as any label does.
      const pin = plateSlot(l);
      const bottom = phone ? dockTopAt - PAD : innerHeight - EDGE;
      // Clear of the chips' room first; else a chip may come over it (it fades there) rather than the name leaving
      // its plate for the ring search (play-test round 6: "node-2" hung under node-1's plate). On its pin it
      // names its own plate by where it stands (its edge), so the ring's nearest-mark rule is not asked here.
      const fits = (b: Box, room: (b: Box) => boolean): boolean => b.y >= EDGE && b.y + b.h <= bottom && room(b);
      let s: Slot | undefined;
      for (const room of [clear, (b: Box) => free(b)])
        for (const dy of pin ? PLATE_NUDGE : [])
          for (const dx of [0, -l.w / 2, l.w / 2]) {
            const b = pin && {
              ...pin,
              x: Math.min(Math.max(pin.x + dx, EDGE), innerWidth - EDGE - l.w),
              y: pin.y + dy,
            };
            if (!s && b && fits(b, room)) s = b;
          }
      if (s) {
        l.slot = { ...s, pin: true };
        hard.push(s);
        placeSlot(l);
        continue;
      }
    }

    // ggrepel's repel, as a fixed greedy search (never per tick): rings round the mark, nearest first, in a fixed
    // order of directions; the first box clear of every mark, timer arc, label and the HUD, and out of its own
    // sight band (the strip from its mark toward the eye: there a label would stand over what it names), wins.
    const R = Math.max(p.r, p.arc);
    const cx = p.x;
    const cy = p.y + p.r;
    ownId = id;
    ownIds = ownPlate(id, sw);
    ownX = cx;
    ownY = cy;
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
    /**
     * A box the screen's edge pushed away from where it was asked for is not its own (play-test round 5: after an
     * orbit "you (the owner)" stood on the bottom edge, far from its toy): only one within CLAMP_PX of its spot.
     */
    const ownBox = (deg: number, gap: number, w: number, h: number): Box | undefined => {
      const b = boxAt(deg, gap, w, h);
      const ux = Math.cos((deg * Math.PI) / 180);
      const uy = Math.sin((deg * Math.PI) / 180);
      const d = R + gap + (Math.abs(ux) * w) / 2 + (Math.abs(uy) * h) / 2;
      return Math.hypot(b.x + w / 2 - (cx + ux * d), b.y + h / 2 - (cy + uy * d)) <= CLAMP_PX ? b : undefined;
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
    /** `anchored`: the slot must stand nearer its own mark than any other (ownNearest); a far slot never can. */
    const search = (
      gaps: readonly number[],
      ok: (b: Box) => boolean,
      short: boolean,
      anchored = gaps !== FAR_GAPS,
    ): Slot | undefined => {
      for (const group of short ? [[[{ w: l.sw, h: l.ah }, false, phone] as Form]] : [full, abbr])
        for (const gap of gaps)
          for (const [size, wrap, ab] of group) {
            if (size.w > innerWidth - 2 * EDGE) continue; // a line wider than the screen: wrapped only
            for (const deg of ANGLES) {
              const b = ownBox(deg, gap, size.w, size.h);
              if (b && !band(b) && ok(b) && (!anchored || ownNearest(b))) {
                if (!short && gaps !== FAR_GAPS) l.ring = { deg, gap, wrap, abbr: ab, short, clean: clear(b) };
                return { ...b, wrap, short, far: false, abbr: ab };
              }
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
    // A switch, and a gate (play-test round 6: "1/2 ≥1" named nothing), never shrinks to its glyph and count.
    const gate = n.need !== undefined;
    const bare = sw || gate;
    // The near spot it had first, while it still passes (as clear as it was, its switch order, out of its sight band)
    // and is no nearer another mark (Mapbox's symbol placement keeps a placed label: no jump on a small orbit).
    const kept = ((): Slot | undefined => {
      if (!ring || (ring.abbr && !abbr.length)) return undefined;
      const w = ring.abbr ? (ring.wrap ? l.aww : l.aw) : ring.wrap ? l.ww : l.w;
      const h = ring.abbr ? (ring.wrap ? l.awh : l.ah) : ring.wrap ? l.wh : l.h;
      if (ring.gap > leaderMax() || w > innerWidth - 2 * EDGE) return undefined;
      const b = ownBox(ring.deg, ring.gap, w, h);
      if (!b || band(b) || !(ring.clean ? clear(b) : free(b)) || (sw && !inOrder(b)) || !ownNearest(b, true))
        return undefined;
      l.ring = ring;
      return { ...b, wrap: ring.wrap, short: false, far: false, abbr: ring.abbr };
    })();
    const fit =
      kept ??
      (sw
        ? (search(near, (b) => clear(b) && inOrder(b), false) ?? search(near, (b) => free(b) && inOrder(b), false))
        : undefined) ??
      search(near, clear, false) ??
      (bare ? undefined : search(near, (b) => free(b, PAD) && !chipRoom.some((t) => hits(b, t, PAD)), true)) ??
      search(near, (b) => free(b), false) ??
      (bare ? undefined : search(near, (b) => free(b, PAD), true)) ??
      // A switch (a boxed control, never dropped) may then stand near its mark, off every other one and not much
      // nearer one of them, rather than at the end of a long leader across the map.
      (sw ? search(near, (b) => free(b) && inOrder(b) && nearlyOwn(b), false, false) : undefined);
    if (fit) {
      l.slot = { ...fit, far: false };
      hard.push(fit);
      placed(fit);
      placeSlot(l);
    } else
      far.push(() => {
        // The far search runs after the loop: the label in hand is this one again.
        ownId = id;
        ownIds = ownPlate(id, sw);
        ownX = cx;
        ownY = cy;
        // A gate always shows (placeSlot), so a far slot it takes must stand off every other mark and nearest its own:
        // never a merely free one, which can stand against the wrong mark; else its own spot that covers the least.
        let f =
          (sw ? search(FAR_GAPS, (b) => free(b) && inOrder(b) && offOthers(b), false) : undefined) ??
          search(FAR_GAPS, (b) => free(b) && offOthers(b), false, gate) ??
          (sw ? search(FAR_GAPS, (b) => free(b) && inOrder(b), false) : undefined) ??
          (gate ? undefined : search(FAR_GAPS, (b) => free(b), false));
        if (!f && bare) {
          // Its own spots only: a switch or gate whose mark is off screen has no label until the camera brings it back.
          const tries = forms.flatMap(([size, wrap, ab]) =>
            ANGLES.flatMap((deg) => {
              const b = ownBox(deg, PAD + 1, size.w, size.h);
              return b ? [[b, wrap, ab] as [Box, boolean, boolean]] : [];
            }),
          );
          if (tries.length) {
            const [b, wrap, ab] = leastCovering(tries, hard); // the last resort: what it covers matters more than order
            f = { ...b, wrap, short: false, far: false, abbr: ab };
          }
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
const CHIP_GUESS = { w: 60, h: 28 }; // a chip not measured yet
/** A stack's chip i (i < k) or its "+N" (i === k), as measured. */
function chipSizeAt(node: string, list: ItemDraw[], i: number, k: number): { w: number; h: number } {
  return (i < k ? list[i] && chipSize.get(list[i].chip) : moreSize.get(node)) ?? CHIP_GUESS;
}
/**
 * A stack's chip column width: its widest chip, plus its "+N" beside the last; CHIP_W while it has none (the room is
 * kept while empty). One source for the frame loop's side test and the labels' reserved room (relayout).
 */
function chipColW(node: string): number {
  const list = stacks.get(node);
  if (!list) return CHIP_W;
  const k = stackChips();
  let w = 0;
  for (let i = 0; i < k && i < list.length; i++) w = Math.max(w, chipSizeAt(node, list, i, k).w);
  return more.has(node) ? w + PAD + chipSizeAt(node, list, k, k).w : w;
}
/** A chip column starting at x would be cut by the screen's right edge: it stands on its mark's left instead. */
const chipsLeft = (x: number, w: number): boolean => x + w > innerWidth - EDGE;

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
const chipMark: MarkBox = { x: 0, y: 0, w: 0, h: 0, depth: 0 }; // a stack's mark, per frame (no allocation)
let lastFrame = 0;
/** A plate's name's slot: one line, centred under its plate's nearest edge (render.ts groupAnchor); none unseen. */
const plateAt = { x: 0, y: 0 };
function plateSlot(l: Label): Slot | undefined {
  const a = view.groupAnchor(plateOf.get(l.id) as number, plateAt);
  if (!a || a.x < 0 || a.x > innerWidth || a.y > innerHeight) return undefined;
  const x = Math.min(Math.max(a.x - l.w / 2, EDGE), innerWidth - EDGE - l.w);
  return { x, y: a.y + 2, w: l.w, h: l.h, wrap: false, short: false, far: false, abbr: false };
}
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
  if (dead) return;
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
  vm = frame(viewOf(), frac, focus);
  // The focus is a subject, so a token stays focused when its version rises.
  view.setItems(focus === undefined ? vm.items : vm.items.map((i) => ({ ...i, focused: isFocused(i) })));
  view.frame(now / 1000);
  cardScene.state.selected = vm.items.find(isFocused)?.node ?? picked ?? null;
  cards.update({
    model: cardScene,
    mode: 'build',
    sim: null,
    screenOf: view.screenOf,
    // A phone has the bottom sheet and no hung card: nothing from the scene overlays it.
    labelMode: phone ? 'off' : 'selected',
    why: hungWhy,
    title: hungTitle,
    tools: hung ? cards.tools : null,
    avoid: hung ? panels() : [],
    ...(hung ? anchorRects() : {}),
  });
  tokenCount = 0;
  const chipBoxes: Box[] = [];
  const put = (el: HTMLElement, box: Box): void => {
    box.x = Math.min(Math.max(box.x, EDGE), innerWidth - EDGE - box.w); // a chip never leaves the screen
    el.style.transform = `translate(${box.x}px, ${box.y}px)`;
    chipBoxes.push(box);
    chipAt.set(el, box);
  };
  // A node's chips stand in one column beside its mark and its stack's tokens, level with them, the stack's first on
  // top, then "+N" beside the last: they belong to that node and no other. Beside, never over: play-test round 7 read
  // a phone's chips, raised over machine-2's tokens, as machine-1's (its row is just above, its name under its plate).
  for (const [node, list] of stacks) {
    const m = view.markBox(node, chipMark);
    let x = m ? m.x + m.w + PAD : 0;
    let x0 = m ? m.x - PAD : 0; // the column's right edge when it stands on the left
    let y = m ? m.y + m.h / 2 : 0;
    let first = true;
    for (const d of list) {
      const p = token(d);
      if (p && m) {
        x = Math.max(x, p.x + tokenHalfPx(m.depth) + PAD);
        x0 = Math.min(x0, p.x - tokenHalfPx(m.depth) - PAD);
        if (first) y = p.y;
        first = false;
      }
      const el = chips.get(d.chip);
      if (el) el.hidden = !m || (d.stack ?? 0) >= stackChips();
    }
    const plus = more.get(node);
    if (plus) plus.hidden = !m;
    if (!m) continue;
    // The stack's first chips, then "+N" beside the last one (a badge on it); a hidden one (none yet) takes no room.
    // A column the screen's right edge would cut stands on the mark's left instead (a phone's right-hand marks).
    const k = stackChips();
    const colW = chipColW(node);
    if (chipsLeft(x, colW)) x = Math.max(EDGE, x0 - colW);
    let last: Box | undefined;
    for (let i = 0; i <= k; i++) {
      const el = i < k ? list[i] && chips.get(list[i].chip) : plus;
      if (!el || el.hidden) continue;
      const size = chipSizeAt(node, list, i, k);
      if (i === k && last) {
        put(el, { x: last.x + last.w + PAD, y: last.y, w: size.w, h: size.h });
        continue;
      }
      last = { x, y: last ? last.y + last.h + PAD : y - size.h / 2, w: size.w, h: size.h };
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
  // A layout depends on the window, the phone form, the camera, a dragged mark and the toys (relayout); never on a
  // tick.
  if (layoutDirty) {
    layoutDirty = false;
    dragDirty = false;
    layoutLabels();
  } else if (dragDirty) {
    // A drag move: the dragged mark's label (and its plate's name) only, against the room the rest hold; it follows
    // the finger at once, never gliding behind it.
    dragDirty = false;
    layoutLabels(dragIds);
    for (const id of dragIds) {
      const l = labels.get(id);
      if (l?.cur && l.slot) {
        l.cur.x = l.slot.x;
        l.cur.y = l.slot.y;
      }
    }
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
    // A plate's name on its pin is part of its plate (laid out again on each orbit or drag move): it never glides.
    const k = slot.pin ? 1 : glide;
    if (!l.cur) l.cur = { x: slot.x, y: slot.y };
    l.cur.x += (slot.x - l.cur.x) * k;
    l.cur.y += (slot.y - l.cur.y) * k;
    if (Math.abs(slot.x - l.cur.x) < 0.2) l.cur.x = slot.x;
    if (Math.abs(slot.y - l.cur.y) < 0.2) l.cur.y = slot.y;
    const tf = `translate(${l.cur.x.toFixed(1)}px, ${l.cur.y.toFixed(1)}px)`;
    if (l.el.style.transform !== tf) l.el.style.transform = tf;
    const s = { x: l.cur.x, y: l.cur.y, w: slot.w, h: slot.h };
    if (slot.pin)
      l.line.toggleAttribute('hidden', true); // it names its plate: no leader
    else leader(l, s);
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
        plate: plateOf.has(l.id),
        urgent: l.urgent,
        sel: l.sel,
      };
    });
  },
});
// A toy lands (or goes): its label drops (or takes back) the glyph and the hue, and the labels are laid out round it.
/**
 * The labels are laid out unseen until every toy has loaded (or TOYS_MS has passed: a toy that fails keeps its form),
 * then shown once, each at its slot: a toy's size moves the labels round it, and play-test round 7's first tap hit the
 * label behind a switch that had just jumped.
 */
const TOYS_MS = 3000;
const skinned = Object.keys(skins).length;
function revealLabels(): void {
  if (!labelsEl.classList.contains('wait')) return;
  for (const l of labels.values()) l.cur = undefined; // each appears at its slot, never glides in
  labelsEl.classList.remove('wait');
  leadersEl.classList.remove('wait');
}
setTimeout(revealLabels, TOYS_MS);
view.onToys((ids) => {
  toyIds = ids;
  relayout();
  show();
  // At the next frame: the layout with the toys runs first (loop), unseen.
  if (ids.size >= Math.min(skinned, TOY_CAP)) requestAnimationFrame(() => requestAnimationFrame(revealLabels));
});
requestAnimationFrame(loop);
// The page draws: Prev and Next take taps from now on (navStep).
requestAnimationFrame(() => {
  ladderPrev.disabled = ladderNext.disabled = false;
});
