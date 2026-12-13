// The text twin, minimal: one English line per element of a system written in the lexicon.
// Pure; imports only types from ./lexicon. The grammar words are English; the label is a proper
// noun in its own language, so the HTML form wraps it in a `lang` span.
//
// A line reads `label: state`, or `label: state, k of n checks` for an `and` When with no own
// status. Its checks are the statused facts upstream of it along causes: walk incoming `cause`
// links (never a clearing one) back from the When; an element with a status is a check and the walk
// stops there; an element without one is walked through; a wish link with a status into a visited
// element is a check too. A check is met when its status is `ok`.

import type { Claim, ElementClaim, LinkClaim, StatusName } from './lexicon';

export type StateWord = 'ok' | 'waiting' | 'failed' | 'unknown';

export interface Line {
  id: string;
  label: string;
  state: StateWord;
  /** Checks met (status ok). 0 when the line has no count. */
  met: number;
  /** Checks counted. 0 means the line has no count. */
  total: number;
}

/** The English word for a status. `expired` only occurs on a wish, never on an element. */
const STATE_OF: Readonly<Record<StatusName, StateWord>> = {
  ok: 'ok',
  pending: 'waiting',
  failed: 'failed',
  expired: 'failed',
};

/** The statuses of the checks upstream of `start`, in walk order. */
function checksOf(
  start: string,
  elements: ReadonlyMap<string, ElementClaim>,
  links: readonly LinkClaim[],
): StatusName[] {
  const out: StatusName[] = [];
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    for (const link of links) {
      if (link.to !== id) continue;
      if (link.link === 'wish') {
        if (link.status !== undefined) out.push(link.status);
        continue;
      }
      if (link.link !== 'cause' || link.clears === true || seen.has(link.from)) continue;
      seen.add(link.from);
      const from = elements.get(link.from);
      if (!from) continue;
      if (from.status !== undefined) out.push(from.status);
      else queue.push(link.from);
    }
  }
  return out;
}

/** One line per element (Thing, Store, When), in claim order. */
export function describe(claims: readonly Claim[]): Line[] {
  const elements = new Map<string, ElementClaim>();
  const links: LinkClaim[] = [];
  for (const claim of claims) {
    if ('form' in claim) elements.set(claim.id, claim);
    else if ('link' in claim) links.push(claim);
  }
  return [...elements.values()].map((el) => {
    if (el.status !== undefined) return { id: el.id, label: el.label, state: STATE_OF[el.status], met: 0, total: 0 };
    if (el.form !== 'When' || el.rule !== 'and')
      return { id: el.id, label: el.label, state: 'unknown', met: 0, total: 0 };
    const checks = checksOf(el.id, elements, links);
    const met = checks.filter((s) => s === 'ok').length;
    const state: StateWord =
      checks.length === 0
        ? 'unknown'
        : checks.some((s) => s === 'failed' || s === 'expired')
          ? 'failed'
          : met === checks.length
            ? 'ok'
            : 'waiting';
    return { id: el.id, label: el.label, state, met, total: checks.length };
  });
}

function tail(line: Line): string {
  if (line.total === 0) return `: ${line.state}`;
  return `: ${line.state}, ${line.met} of ${line.total} ${line.total === 1 ? 'check' : 'checks'}`;
}

/** The plain text, for agents and narration. */
export function lineText(line: Line): string {
  return line.label + tail(line);
}

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ESCAPES[c]);

/** The HTML for a screen reader: the label in a span tagged with its language, then the English. */
export function lineHtml(line: Line, lang: string): string {
  return `<span lang="${escapeHtml(lang)}">${escapeHtml(line.label)}</span>${escapeHtml(tail(line))}`;
}

const TAIL = /^(ok|waiting|failed|unknown)(?:, (\d+) of (\d+) checks?)?$/;

/** Read a plain-text line back. Null when it is not a line. */
export function parseLine(text: string): Omit<Line, 'id'> | null {
  const cut = text.lastIndexOf(': ');
  if (cut <= 0) return null;
  const match = TAIL.exec(text.slice(cut + 2));
  if (!match) return null;
  return {
    label: text.slice(0, cut),
    state: match[1] as StateWord,
    met: match[2] === undefined ? 0 : Number(match[2]),
    total: match[3] === undefined ? 0 : Number(match[3]),
  };
}
