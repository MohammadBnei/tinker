// The closed class of the v0 language: the signs the viewer draws, and the corpus types that
// write a system down in that language. Pure data and types; imports nothing.
//
// A sign is one thing the viewer can draw. `kind` says which slot it fills; `motion` says using it
// can make something move on screen; `hue` says using it puts a status hue on screen (status only).

export type SignKind = 'form' | 'container' | 'link' | 'aspect' | 'param' | 'status' | 'evidence';

export interface Sign {
  name: string;
  kind: SignKind;
  /** Using this sign can make something move on screen. */
  motion: boolean;
  /** Using this sign puts a status hue on screen. */
  hue: boolean;
  /** One English sentence. */
  meaning: string;
}

export type FormName = 'Thing' | 'Store' | 'When';
export type ContainerName = 'Zone' | 'Block';
export type LinkName = 'cause' | 'flow' | 'wish' | 'related';
export type AspectName = 'event' | 'state' | 'history';
export type StatusName = 'ok' | 'pending' | 'failed' | 'expired';
export type EvidenceName = 'simulated' | 'live' | 'recorded' | 'derived' | 'absent';

export const SIGNS: readonly Sign[] = [
  { name: 'Thing', kind: 'form', motion: false, hue: false, meaning: 'A persistent entity that can hold a state.' },
  {
    name: 'Store',
    kind: 'form',
    motion: false,
    hue: false,
    meaning: 'Holds a keyed set or a count, shown as a count badge.',
  },
  {
    name: 'When',
    kind: 'form',
    motion: false,
    hue: false,
    meaning: 'A condition or rule that fires when its premises hold.',
  },
  {
    name: 'Zone',
    kind: 'container',
    motion: false,
    hue: false,
    meaning: 'Where things live; it names their category.',
  },
  {
    name: 'Block',
    kind: 'container',
    motion: false,
    hue: false,
    meaning: 'A lidded box entered only through its ports.',
  },
  { name: 'cause', kind: 'link', motion: true, hue: false, meaning: 'A triggers B; it carries no object.' },
  {
    name: 'flow',
    kind: 'link',
    motion: true,
    hue: false,
    meaning: 'An object moves from A to B and stays there, through a queue.',
  },
  {
    name: 'wish',
    kind: 'link',
    motion: true,
    hue: false,
    meaning: 'A asks B, the authority; the answer can be pending or expire.',
  },
  {
    name: 'related',
    kind: 'link',
    motion: false,
    hue: false,
    meaning: 'A static line between related things; it carries nothing.',
  },
  {
    name: 'event',
    kind: 'aspect',
    motion: true,
    hue: false,
    meaning: 'Something happened; drawn as a token on a link.',
  },
  {
    name: 'state',
    kind: 'aspect',
    motion: false,
    hue: false,
    meaning: 'A held claim, set by one cause and cleared by another.',
  },
  { name: 'history', kind: 'aspect', motion: false, hue: false, meaning: 'A trail plus a log of what happened.' },
  {
    name: 'key',
    kind: 'param',
    motion: false,
    hue: false,
    meaning: 'Claims are keyed by this subject, and the newest version wins.',
  },
  {
    name: 'groupBy',
    kind: 'param',
    motion: false,
    hue: false,
    meaning: 'A Store folds its keys into groups by these labels.',
  },
  {
    name: 'capacity',
    kind: 'param',
    motion: false,
    hue: false,
    meaning: 'How many items a flow queue holds before it applies backpressure.',
  },
  {
    name: 'duration',
    kind: 'param',
    motion: false,
    hue: false,
    meaning: 'How long a Wait or a Block takes, shown on a drain arc.',
  },
  { name: 'period', kind: 'param', motion: false, hue: false, meaning: 'How often a loop or a clock turns.' },
  { name: 'reason', kind: 'param', motion: false, hue: false, meaning: 'Why a held state holds.' },
  { name: 'clears', kind: 'param', motion: false, hue: false, meaning: "This cause clears the target's held state." },
  {
    name: 'port',
    kind: 'param',
    motion: false,
    hue: false,
    meaning: 'A member of a Block that outside links may attach to.',
  },
  { name: 'loop', kind: 'param', motion: true, hue: false, meaning: 'The Block is a ring that turns at its period.' },
  { name: 'ok', kind: 'status', motion: false, hue: true, meaning: 'Status ok: a check glyph in blue.' },
  {
    name: 'pending',
    kind: 'status',
    motion: false,
    hue: true,
    meaning: 'Status pending: an hourglass glyph in orange.',
  },
  { name: 'failed', kind: 'status', motion: false, hue: true, meaning: 'Status failed: a cross glyph in vermillion.' },
  {
    name: 'expired',
    kind: 'status',
    motion: false,
    hue: true,
    meaning: 'Status expired: a dash glyph in grey; only a wish expires.',
  },
  { name: 'simulated', kind: 'evidence', motion: false, hue: false, meaning: 'The fact comes from the simulation.' },
  { name: 'live', kind: 'evidence', motion: false, hue: false, meaning: 'The fact is read live, with an age.' },
  { name: 'recorded', kind: 'evidence', motion: false, hue: false, meaning: 'The fact is replayed from a record.' },
  { name: 'derived', kind: 'evidence', motion: false, hue: false, meaning: 'The fact is computed from other facts.' },
  {
    name: 'absent',
    kind: 'evidence',
    motion: false,
    hue: false,
    meaning: 'Unknown: no claim exists; drawn as a hollow outline with no hue.',
  },
];

/** The names of that kind, in `SIGNS` order. */
export function signNames(kind: SignKind): string[] {
  return SIGNS.filter((sign) => sign.kind === kind).map((sign) => sign.name);
}

export interface Corpus {
  name: string; // the file stem, e.g. 'deploy-pipeline'
  title: string; // English
  claims: Claim[];
}

export type Claim = ElementClaim | ContainerClaim | LinkClaim;

/** A Thing, Store or When. */
export interface ElementClaim {
  id: string;
  say: string; // one English sentence; any non-empty text
  form: FormName;
  label: string;
  rule?: string; // When only; one of RULES from ./rules
  aspects?: AspectName[];
  status?: StatusName;
  evidence?: EvidenceName;
  key?: string; // Thing or Store only: the key subject, e.g. 'sha'
  groupBy?: string[]; // Store only, and only with key
  duration?: string; // When with rule 'wait' only, e.g. '30 s'
  period?: string; // When with rule 'clock' only
  reason?: string; // only on an element whose aspects include 'state'
}

/** A Zone or a Block. */
export interface ContainerClaim {
  id: string;
  say: string;
  container: ContainerName;
  label: string;
  members: string[]; // element ids or Block ids (never Zone ids)
  ports?: string[]; // Block only
  loop?: boolean; // Block only; needs period
  period?: string; // Block only; needs loop: true
  duration?: string; // Block only
  status?: StatusName; // Block only (its worst-of summary)
}

export interface LinkClaim {
  id: string;
  say: string;
  link: LinkName;
  from: string; // an element id
  to: string; // an element id
  clears?: boolean; // cause only
  capacity?: number; // flow only; an integer >= 1
  status?: StatusName; // wish only
}
