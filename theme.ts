// The sandbox's projector theme: the one Theme (Okabe-Ito) that gives every name the library exports its look,
// then the same looks as the numbers three.js and the old `/` page read, and the page's own neutrals, which
// name nothing in the library. Pure: no three.js and no DOM. theme.test.ts runs checkTheme on it.

import { type Behaviour, type Form, type LinkKind, NODE_STATES, type NodeState } from './engine';
import type { LinkKind as ModelLinkKind } from './render';

/** What a status names: done well, still going, done badly, run out. */
export const STATUSES = ['ok', 'pending', 'failed', 'expired'] as const;
export type Status = (typeof STATUSES)[number];

/**
 * Marks beside a node's state: no data yet and old data (a host sets them per id from its feed, never in the log),
 * and `switch`, on a world state Thing the owner may switch.
 */
export const MARKS = ['unknown', 'stale', 'switch'] as const;
export type Mark = (typeof MARKS)[number];

/** The slots an item's key falls into: items in different slots are told apart by their look. */
export const KEY_SLOTS = ['slot1', 'slot2', 'slot3', 'slot4'] as const;
export type KeySlot = (typeof KEY_SLOTS)[number];
/** N, the number of identity slots: an item's `slot` is 0..SLOTS-1. */
export const SLOTS = KEY_SLOTS.length;

/** One name's look: a hue (`#rrggbb`), a glyph and a shape, each the projector's own. */
export interface Look {
  hue?: string;
  glyph?: string;
  shape?: string;
}

export type LineTexture = 'solid' | 'dashed' | 'dotted';

/**
 * A projector's looks for every name the library exports (Go's tick/present/theme.Check owns the coverage and glyph
 * rules; checkColours below owns the colour math).
 */
export interface Theme {
  name: string;
  /** `#rrggbb`, behind the marks. */
  background: string;
  status: Record<Status, Look>;
  nodeState: Record<NodeState, Look>;
  form: Record<Form, Look>;
  /** `plain`: a node with no behaviour. */
  behaviour: Record<Behaviour | 'plain', Look>;
  mark: Record<Mark, Look>;
  link: Record<LinkKind, { texture: LineTexture; arrow: boolean }>;
  /** `#rrggbb` per key slot: an item's token and chip. */
  key: Record<KeySlot, string>;
  words?: Record<string, string>;
  skins?: Record<string, string>;
}

// Okabe-Ito blue, orange and vermillion for the statuses, a neutral grey for expired. Saturated hue is status's
// alone: an item's identity is its slot's shape (IDENTITY_SHAPES), and its key tint is muted (checkIdentity).
const OK = '#0072b2';
const PENDING = '#e69f00';
const FAILED = '#d55e00';

export const SANDBOX_THEME: Theme = {
  name: 'okabe-ito',
  background: '#0b0f14',
  status: {
    ok: { hue: OK, glyph: '✓' },
    pending: { hue: PENDING, glyph: '⧗' },
    failed: { hue: FAILED, glyph: '✕' },
    expired: { hue: '#999999', glyph: '–' },
  },
  // held lights the neutral (a claim holds now); idle leaves it dim; waiting and yourTurn are amber, told apart by
  // their glyph.
  nodeState: {
    idle: {},
    held: { glyph: '◆' },
    waiting: { hue: PENDING, glyph: '⧗' },
    yourTurn: { hue: PENDING, glyph: '▶' },
    win: { hue: OK, glyph: '✓' },
    fail: { hue: FAILED, glyph: '✕' },
  },
  form: { Thing: { shape: 'orb' }, Store: { shape: 'slab' }, When: { shape: 'cube' } },
  behaviour: { plain: {}, press: {}, state: {}, queue: {}, any: {}, all: {}, clock: {}, count: {}, wait: {} },
  // any and all are one counting gate, drawn the same (the label shows `3/3 ≥2`).
  mark: { unknown: { shape: 'hollow' }, stale: { shape: 'hatch' }, switch: { glyph: '⏻' } },
  link: {
    flow: { texture: 'solid', arrow: true },
    cause: { texture: 'dashed', arrow: true },
    wish: { texture: 'dotted', arrow: true },
  },
  // Muted tints, told apart by lightness (and under deuteranopia); the shape carries the identity.
  key: { slot1: '#e8e4f0', slot2: '#c2cbb8', slot3: '#a39fb5', slot4: '#7f8c8a' },
  // A behaviour's toy in every world (an id's comes from ID_SKINS, themeFor).
  skins: { wait: 'stopwatch', clock: 'clock', queue: 'stack' },
};

/**
 * Domain toys (owner: "real 3D kits", to "move them around and change the camera for playful understanding"). A
 * skinned mark draws its toy, a small 3D model from assets/models (CREDITS.md), in place of its form (render.ts
 * setSkins); the form stays while the toy loads and for a mark with no skin. The projector chooses the look: every
 * toy is muted (desaturated, lightness kept), so hue stays status's alone, shown once as a soft filled disc under the
 * toy with its glyph on the rim. One toy per kind of thing, as Kubernetes Lens draws a node as a server and the
 * draw.io AWS set a database as a cylinder. The skin id names the concept; the value is its model file.
 *
 * items.html's own drawing of channels.ts's rows (the channel table holds meanings only):
 * - role: an item token's shape is its identity slot (IDENTITY_SHAPES), its tint muted, never a status hue.
 * - status on a toy: the disc's hue and glyph; on a form, the form's hue and the label's glyph.
 * - duration: a timer's arc is open (a stroke round the mark, never filled): a faint full track while idle, filled
 *   clockwise from 12 o'clock only while it counts.
 */
export const ICONS = {
  server: 'server.glb',
  database: 'database.glb',
  shield: 'auth.glb',
  bell: 'alert.glb',
  person: 'person.glb',
  bot: 'agent.glb',
  gate: 'verdict.glb',
  stopwatch: 'timer.glb',
  clock: 'clock.glb',
  stack: 'queue.glb',
  box: 'pod.glb',
  pr: 'branch.glb',
  doc: 'issue.glb',
  chat: 'chat.glb',
  send: 'notify.glb',
} as const;
export type IconId = keyof typeof ICONS;

/**
 * A preset node's toy, by id across every preset (no id means two things in two presets). An outcome, a gate, a
 * switch with no domain thing behind it and a place that is only a place keep their form.
 */
const ID_SKINS: Readonly<Record<string, IconId>> = {
  owner: 'person',
  you: 'person',
  author: 'person',
  'src-pod': 'box',
  'src-pin': 'box',
  pending: 'stack',
  'node:node-1': 'server',
  'node:node-2': 'server',
  'node:node-3': 'server',
  'node:gpu-node': 'server',
  'pg-up': 'database',
  'ac-up': 'shield',
  'gwa-up': 'box',
  'gwb-up': 'box',
  'src-page': 'bell',
  'src-watchdog': 'bell',
  'app:alertmanager': 'bell',
  sent: 'send',
  chat: 'chat',
  session: 'bot',
  issue: 'doc',
  doubt: 'bot',
  core: 'server',
  build: 'bot',
  pr: 'pr',
  prOpen: 'pr',
  merge: 'gate',
  fix: 'gate',
  review: 'gate',
  image: 'box',
};

/** The sandbox theme for `world`: its own ids' skins on top of the behaviours' (checkTheme takes ids in it only). */
export function themeFor(world: { nodes: readonly { id: string }[] }): Theme {
  const ids = Object.fromEntries(world.nodes.filter((n) => n.id in ID_SKINS).map((n) => [n.id, ID_SKINS[n.id]]));
  return { ...SANDBOX_THEME, skins: { ...SANDBOX_THEME.skins, ...ids } };
}

/** A node's toy: its id's skin, else its behaviour's, else its form's; undefined keeps the form. */
export function skinOf(theme: Theme, n: { id: string; form: string; behaviour?: string }): IconId | undefined {
  const s = theme.skins ?? {};
  const k = s[n.id] ?? s[n.behaviour ?? 'plain'] ?? s[n.form];
  return k !== undefined && k in ICONS ? (k as IconId) : undefined;
}

/**
 * Identity, research option A (identity-vs-status-research.md): an item's slot (tick/present slot, 0..SLOTS-1)
 * picks its token's shape, as Mini Metro's passengers and Kiali's node kinds are told apart by shape, not hue.
 */
export const IDENTITY_SHAPES = ['circle', 'triangle', 'square', 'diamond'] as const;
export type IdentityShape = (typeof IDENTITY_SHAPES)[number];
/** A key tint stays under this CIELAB chroma: muted, so it never reads as a status. */
export const IDENTITY_CHROMA_MAX = 16;
/** A key tint keeps at least this CIELAB ΔE (CIE76) from every status hue that has one. */
export const IDENTITY_STATUS_MIN = 20;

const labOf = (hex: string): number[] => lab(linear(hex));

/**
 * The projector's identity rules on top of checkTheme ([] when kept): one distinct shape per slot; every key tint
 * muted (chroma ≤ IDENTITY_CHROMA_MAX) and at least IDENTITY_STATUS_MIN from every status hue that is not a
 * neutral. ponytail: CIE76, not CIEDE2000; switch if a tint near the line passes and still reads as a status.
 */
export function checkIdentity(theme: Theme, shapes: readonly string[] = IDENTITY_SHAPES): string[] {
  const errors: string[] = [];
  if (shapes.length !== KEY_SLOTS.length) errors.push(`shapes: ${shapes.length}, not one per slot`);
  if (new Set(shapes).size !== shapes.length) errors.push('shapes: two slots share a shape');
  const chroma = (l: number[]): number => Math.hypot(l[1], l[2]);
  const statuses = STATUSES.map((s) => [s, theme.status[s].hue] as const).filter(
    (x): x is readonly [Status, string] => x[1] !== undefined && chroma(labOf(x[1])) > IDENTITY_CHROMA_MAX,
  );
  for (const slot of KEY_SLOTS) {
    const l = labOf(theme.key[slot]);
    if (chroma(l) > IDENTITY_CHROMA_MAX) errors.push(`key.${slot}: chroma ${chroma(l).toFixed(0)}, not muted`);
    for (const [s, hue] of statuses) {
      const m = labOf(hue);
      if (Math.hypot(l[0] - m[0], l[1] - m[1], l[2] - m[2]) < IDENTITY_STATUS_MIN)
        errors.push(`key.${slot}: too near status.${s}`);
    }
  }
  return errors;
}

/** Two hues closer than this (CIELAB ΔE) under simulated deuteranopia read as one. */
const DEUTAN_MIN = 10;
/** A hue closer to grey than this (CIELAB chroma) is a neutral: a glyph tells it apart, not its hue. */
const NEUTRAL_CHROMA = 10;
const linear = (hex: string): number[] =>
  [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
// Machado, Oliveira and Fernandes (2009), deuteranopia at severity 1, on linear RGB.
const DEUTAN = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];
const deutan = (rgb: number[]): number[] =>
  DEUTAN.map((row) => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])));
const lab = ([r, g, b]: number[]): number[] => {
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const contrast = (a: string, b: string): number => {
  const lum = (h: string): number => {
    const [r, g, bl] = linear(h);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * The colour half of the theme rules ([] when kept; the coverage and glyph half is Go's theme.Check): each status
 * hue has 3:1 contrast on the background, and status and key hues stay apart under simulated deuteranopia (a
 * neutral status aside: its glyph tells it apart; a key is never let off).
 */
export function checkColours(theme: Theme): string[] {
  const errors: string[] = [];
  const hex = /^#[0-9a-f]{6}$/i;
  const hued: [string, string][] = [
    ...STATUSES.map((s): [string, string | undefined] => [`status.${s}`, theme.status[s]?.hue]),
    ...KEY_SLOTS.map((s): [string, string | undefined] => [`key.${s}`, theme.key[s]]),
  ].filter((x): x is [string, string] => x[1] !== undefined && hex.test(x[1]));
  for (const [name, hue] of hued)
    if (name.startsWith('status.') && hex.test(theme.background) && contrast(hue, theme.background) < 3)
      errors.push(`${name}: contrast under 3:1 on the background`);
  const seen = hued
    .filter(([name, hue]) => !name.startsWith('status.') || Math.hypot(...lab(linear(hue)).slice(1)) >= NEUTRAL_CHROMA)
    .map(([name, hue]) => [name, lab(deutan(linear(hue)))] as const);
  for (let i = 0; i < seen.length; i++)
    for (let j = i + 1; j < seen.length; j++) {
      const [a, la] = seen[i];
      const [b, lb] = seen[j];
      if (Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]) < DEUTAN_MIN)
        errors.push(`${a} and ${b}: one hue under deuteranopia`);
    }
  return errors;
}

const num = (hex: string): number => Number.parseInt(hex.slice(1), 16);
const T = SANDBOX_THEME;

export const BACKGROUND = num(T.background);
export const STATUS_HUE = Object.fromEntries(STATUSES.map((s) => [s, num(T.status[s].hue as string)])) as Readonly<
  Record<Status, number>
>;
export const STATUS_GLYPH = Object.fromEntries(STATUSES.map((s) => [s, T.status[s].glyph as string])) as Readonly<
  Record<Status, string>
>;
/** null keeps the neutral. */
export const NODE_STATE_HUE = Object.fromEntries(
  NODE_STATES.map((s) => [s, T.nodeState[s].hue === undefined ? null : num(T.nodeState[s].hue)]),
) as Readonly<Record<NodeState, number | null>>;
export const KEY_HUE = Object.fromEntries(KEY_SLOTS.map((s) => [s, num(T.key[s])])) as Readonly<
  Record<KeySlot, number>
>;

// The old model's link kinds (the `/` page): flows, causes and the data-only wish read the theme; related, which
// the world has no kind for, is a plain line.
export const LINK_TEXTURE: Readonly<Record<ModelLinkKind | 'wish', LineTexture>> = {
  flows: T.link.flow.texture,
  causes: T.link.cause.texture,
  related: 'solid',
  wish: T.link.wish.texture,
};
export const LINK_ARROW: Readonly<Record<ModelLinkKind | 'wish', boolean>> = {
  flows: T.link.flow.arrow,
  causes: T.link.cause.arrow,
  related: false,
  wish: T.link.wish.arrow,
};

export const NEUTRAL_UNLIT = 0x6e7681;
export const NEUTRAL_LIT = 0xe6edf3;
export const LINK_NEUTRAL = 0x8b949e;
/** The links that step back while a why-chain's links are lit. */
export const LINK_DIMMED = 0x30363d;
export const HALO_COLOUR = 0xf0f6fc;
export const TOKEN_COLOUR = 0xf0f6fc;
export const AFTER_MARK_COLOUR = 0x8b949e;
/** items.html: an idle timer arc's faint track, the one its fill runs over while it counts. */
export const TIMER_TRACK = 0x2d333b;

/**
 * Every glyph the projector draws, as inline SVG (a 16×16 view, stroked in currentColor unless it fills): a phone
 * font may lack one (Android has no ⏻), and an SVG never draws as a tofu box. Keyed by the theme's glyph, or by name
 * for a control's own icon; `name` is its accessible name where it stands for a word. Plain text punctuation (· → ≥)
 * stays text: every system font has it.
 */
export const GLYPH_ICON: Readonly<Record<string, { name: string; svg: string }>> = {
  '✓': { name: 'ok', svg: '<path d="M3 8.5l3.2 3.2L13 4.8"/>' },
  '✕': { name: 'failed', svg: '<path d="M4 4l8 8M12 4l-8 8"/>' },
  '⧗': { name: 'waiting', svg: '<path d="M4 2h8M4 14h8M5 2l6 12M11 2L5 14"/>' },
  // A room's folded parts (items.html on a phone): a stack of layers, never the waiting glyph.
  '⧉': { name: 'folded parts', svg: '<path d="M2 5.5l6-3 6 3-6 3zM2 8.5l6 3 6-3M2 11.5l6 3 6-3"/>' },
  '–': { name: 'expired', svg: '<path d="M4 8h8"/>' },
  '◆': { name: 'held', svg: '<path d="M8 2l6 6-6 6-6-6z" fill="currentColor"/>' },
  '▶': { name: 'your turn', svg: '<path d="M4.5 2.5v11l9-5.5z" fill="currentColor"/>' },
  '⏻': { name: 'switch', svg: '<path d="M8 1.8v6M4.6 4.2a5.2 5.2 0 1 0 6.8 0"/>' },
  home: {
    name: 'frame everything',
    svg: '<circle cx="8" cy="8" r="4.5"/><path d="M8 1v3.5M8 11.5V15M1 8h3.5M11.5 8H15"/>',
  },
  // The toys back where the preset put them: a counter-clockwise arrow round a small square (undo, on a layout).
  resetLayout: {
    name: 'reset layout',
    svg: '<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 1.8v2.6h2.6"/><rect x="6.3" y="6.3" width="3.4" height="3.4"/>',
  },
  pause: { name: 'pause', svg: '<path d="M5 3v10M11 3v10" stroke-width="2.6"/>' },
  step: { name: 'step', svg: '<path d="M3 3v10l7-5z" fill="currentColor"/><path d="M12.5 3v10"/>' },
  more: {
    name: 'more',
    svg: '<g fill="currentColor" stroke="none"><circle cx="3" cy="8" r="1.6"/><circle cx="8" cy="8" r="1.6"/><circle cx="13" cy="8" r="1.6"/></g>',
  },
  close: { name: 'close', svg: '<path d="M4 4l8 8M12 4l-8 8"/>' },
  // The ladder's previous and next step (a pager's chevrons).
  prev: { name: 'previous step', svg: '<path d="M10 3L5 8l5 5"/>' },
  next: { name: 'next step', svg: '<path d="M6 3l5 5-5 5"/>' },
  // A switch's state as an iOS Settings toggle: the knob's side says on or off, no hue (hue is status's alone).
  toggleOn: {
    name: 'on',
    svg: '<rect x="0.8" y="3.8" width="14.4" height="8.4" rx="4.2"/><circle cx="11" cy="8" r="2.6" fill="currentColor"/>',
  },
  toggleOff: {
    name: 'off',
    svg: '<rect x="0.8" y="3.8" width="14.4" height="8.4" rx="4.2"/><circle cx="5" cy="8" r="2.6"/>',
  },
  help: {
    name: 'key to the marks',
    svg: '<circle cx="8" cy="8" r="6.5"/><path d="M6 6.2a2 2 0 1 1 2.8 1.8c-.6.3-.8.7-.8 1.3v.5"/><circle cx="8" cy="11.8" r=".6" fill="currentColor"/>',
  },
};

/**
 * The status line for the live region (items.ts show): each running count, a timer's "(k of n)" or a wait's "k of n
 * ticks" (present.ts statusText), reads "counting to n", so a tick alone says nothing new. A label's own words are
 * kept (play-test round 6: "quorum: 2 of 3 online" read "quorum: counting to 3 online").
 */
export const steadyStatus = (text: string): string => text.replace(/\b\d+ of (\d+)(\)| ticks\b)/g, 'counting to $1$2');

/**
 * The status line while paused (items.ts headline): it opens with "paused", and an item between two marks is
 * "between" them, never "moving" (play-test round 7). It rewrites present.ts statusText's exact phrase
 * `#N moving A → B`; theme.test.ts pins that phrase, so a rewording there fails loudly.
 * ponytail: a rewrite of the library's words; the real fix is a `paused` option on present() that words it itself.
 */
export const pausedStatus = (text: string): string => `paused · ${text.replace(/ moving (?=\S.* → )/g, ' between ')}`;

/**
 * The status line's cuts for a phone, longest first (items.ts fitStatus shows the first that fits two lines). The
 * line is present.ts statusText's: sentences joined by `; `, maybe a `+N more` of its own, then the facts that
 * differ from the start, each after ` · ` (`on: …`, `off: …`). A ` · ` inside a sentence ("no item yet · press
 * start") is part of it. Sentences stay whole, in order; `+N more` counts the hidden sentences and present.ts' own
 * count, never a fact (play-test round 5: "+3 more" with two pods). Hidden facts read `· …` when no count says the
 * line goes on. Last, the first sentence keeps its first two words and its end ("… is off"), dropping words between.
 */
export function statusCuts(text: string): string[] {
  // ponytail: facts are read back from the joined line. A fact is a piece after ` · ` in the last `; ` chunk only, never
  // a chunk's start, so a label or prompt that starts with "on: " stays a sentence; a prompt after ` · ` in the last
  // chunk can still be misread. The real fix: present.ts exports the parts (sentences, count, facts) and this reads
  // them (a later library PR).
  const sentences: string[] = [];
  const facts: string[] = [];
  let extra = 0;
  const chunks = text.split('; ');
  chunks.forEach((chunk, i) => {
    const pieces = i === chunks.length - 1 ? chunk.split(/ · (?=(?:on|off): )/) : [chunk];
    pieces.forEach((piece, j) => {
      const more = piece.match(/^\+(\d+) more$/);
      if (more) extra += Number(more[1]);
      else if (j > 0) facts.push(piece);
      else sentences.push(piece);
    });
  });
  // A line of facts only: its first fact is its first piece, so it stands as a sentence and nothing is counted.
  const units = sentences;
  const rest = facts;
  /** `body` (the first k units, or a cut of the first), the count of the hidden sentences, f facts, or `· …`. */
  const line = (body: string, k: number, f: number): string => {
    const hidden = (sentences.length ? sentences.length - k : 0) + extra;
    const kept = rest.slice(0, f).map((x) => ` · ${x}`);
    return `${body}${hidden ? `; +${hidden} more` : ''}${kept.join('')}${f < rest.length && !hidden ? ' · …' : ''}`;
  };
  const cuts = [text];
  for (let f = rest.length - 1; f >= 0; f--) cuts.push(line(units.join('; '), units.length, f));
  for (let k = units.length - 1; k >= 1; k--) cuts.push(line(units.slice(0, k).join('; '), k, 0));
  const words = (units[0] ?? '').split(' ');
  for (let k = words.length - 3; k > 0; k--)
    cuts.push(line(`${words.slice(0, 2).join(' ')} … ${words.slice(-k).join(' ')}`, 1, 0));
  return [...new Set(cuts)];
}
