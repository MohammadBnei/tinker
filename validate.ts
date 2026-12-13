// The validator: takes a raw corpus (unknown) and returns every way it breaks the v0 language.
// Pure; imports only ./lexicon and RULES from ./rules. Never throws.

import { type Corpus, SIGNS, type SignKind } from './lexicon';
import { RULES } from './rules';

export type ErrorCode =
  | 'shape'
  | 'unknown-field'
  | 'unknown-sign'
  | 'duplicate-id'
  | 'unknown-ref'
  | 'self-link'
  | 'bad-param'
  | 'link-hue'
  | 'expired-not-wish'
  | 'two-parents'
  | 'nesting'
  | 'cause-target'
  | 'wish-target'
  | 'held-needs-clear'
  | 'block-port'
  | 'cycle-without-wait';

export interface ValidationError {
  code: ErrorCode;
  at: string;
  message: string;
}

type Row = Record<string, unknown>;

const SIGN_KIND: ReadonlyMap<string, SignKind> = new Map(SIGNS.map((sign) => [sign.name, sign.kind]));

const ELEMENT_KEYS = [
  'id',
  'say',
  'form',
  'label',
  'rule',
  'aspects',
  'status',
  'evidence',
  'key',
  'groupBy',
  'duration',
  'period',
  'reason',
];
const CONTAINER_KEYS = ['id', 'say', 'container', 'label', 'members', 'ports', 'loop', 'period', 'duration', 'status'];
const ZONE_KEYS = ['id', 'say', 'container', 'label', 'members'];
const LINK_KEYS = ['id', 'say', 'link', 'from', 'to', 'clears', 'capacity', 'status'];
const ALL_KEYS: ReadonlySet<string> = new Set([...ELEMENT_KEYS, ...CONTAINER_KEYS, ...LINK_KEYS]);

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isSign(value: unknown, kind: SignKind): boolean {
  return typeof value === 'string' && SIGN_KIND.get(value) === kind;
}

function hasState(claim: Row): boolean {
  return Array.isArray(claim.aspects) && (claim.aspects as unknown[]).includes('state');
}

function isWait(claim: Row): boolean {
  return claim.form === 'When' && claim.rule === 'wait';
}

/** The element members of a Block, plus recursively the element members of the Blocks it contains. */
function deepMembers(
  blockId: string,
  blocks: ReadonlyMap<string, Row>,
  elementIds: ReadonlySet<string>,
  blockIds: ReadonlySet<string>,
  seen: Set<string> = new Set(),
): Set<string> {
  const out = new Set<string>();
  if (seen.has(blockId)) return out;
  seen.add(blockId);
  const block = blocks.get(blockId);
  const members = block && isStringArray(block.members) ? block.members : [];
  for (const member of members) {
    if (blockIds.has(member)) {
      for (const id of deepMembers(member, blocks, elementIds, blockIds, seen)) out.add(id);
    } else if (elementIds.has(member)) {
      out.add(member);
    }
  }
  return out;
}

/** The strongly connected components of a directed graph (Tarjan), each a list of node ids. */
function strongComponents(nodes: readonly string[], adj: ReadonlyMap<string, string[]>): string[][] {
  let index = 0;
  const indexOf = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];

  const visit = (node: string) => {
    indexOf.set(node, index);
    low.set(node, index);
    index += 1;
    stack.push(node);
    onStack.add(node);
    for (const next of adj.get(node) ?? []) {
      if (!indexOf.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node) as number, low.get(next) as number));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node) as number, indexOf.get(next) as number));
      }
    }
    if (low.get(node) === indexOf.get(node)) {
      const component: string[] = [];
      let popped = '';
      do {
        popped = stack.pop() as string;
        onStack.delete(popped);
        component.push(popped);
      } while (popped !== node);
      out.push(component);
    }
  };

  for (const node of nodes) if (!indexOf.has(node)) visit(node);
  return out;
}

/** Shape-check one claim. False means it gets one `shape` error and is skipped by every later rule. */
function shapeOk(claim: Row): boolean {
  const tagCount = ('form' in claim ? 1 : 0) + ('container' in claim ? 1 : 0) + ('link' in claim ? 1 : 0);
  if (tagCount !== 1) return false;
  if (!nonEmptyString(claim.id) || !nonEmptyString(claim.say)) return false;

  const isLink = 'link' in claim;
  if (!isLink) {
    if (!nonEmptyString(claim.label)) return false;
  }
  if ('container' in claim) {
    if (!isStringArray(claim.members) || claim.members.length === 0) return false;
  }
  if (isLink) {
    if (typeof claim.from !== 'string' || typeof claim.to !== 'string') return false;
  }
  for (const field of ['aspects', 'groupBy', 'ports']) {
    if (field in claim && !isStringArray(claim[field])) return false;
  }
  for (const field of ['clears', 'loop']) {
    if (field in claim && typeof claim[field] !== 'boolean') return false;
  }
  for (const field of ['key', 'duration', 'period', 'reason']) {
    if (field in claim && !nonEmptyString(claim[field])) return false;
  }
  return true;
}

export function validate(input: unknown): ValidationError[] {
  const errors: ValidationError[] = [];
  const push = (code: ErrorCode, at: string, message: string) => errors.push({ code, at, message });

  if (
    !isRecord(input) ||
    !nonEmptyString(input.name) ||
    !nonEmptyString(input.title) ||
    !Array.isArray(input.claims) ||
    input.claims.length === 0
  ) {
    push('shape', '', 'the input must be an object with a non-empty name, title and claims array');
    return errors;
  }

  const entries: { claim: Row; id: string }[] = [];
  input.claims.forEach((raw, i) => {
    const claim = isRecord(raw) ? raw : null;
    const id = claim && nonEmptyString(claim.id) ? claim.id : '';
    const at = id || `#${i}`;
    if (!claim || !shapeOk(claim)) {
      push('shape', at, 'the claim has a bad shape');
      return;
    }
    entries.push({ claim, id: claim.id as string });
  });

  // Rules 2 to 4: field names, sign names and duplicate ids. These run on every shape-valid claim.
  const classified: { claim: Row; id: string; tag: 'element' | 'container' | 'link'; sub?: 'Block' | 'Zone' }[] = [];
  const seenIds = new Set<string>();
  const reportedDuplicate = new Set<string>();

  for (const { claim, id } of entries) {
    for (const field of Object.keys(claim)) {
      if (!ALL_KEYS.has(field)) push('unknown-field', id, `unknown field '${field}'`);
    }

    let tag: 'element' | 'container' | 'link' | 'bad' = 'bad';
    if ('form' in claim) {
      if (isSign(claim.form, 'form')) tag = 'element';
      else push('unknown-sign', id, `unknown form '${String(claim.form)}'`);
    } else if ('container' in claim) {
      if (isSign(claim.container, 'container')) tag = 'container';
      else push('unknown-sign', id, `unknown container '${String(claim.container)}'`);
    } else if ('link' in claim) {
      if (isSign(claim.link, 'link')) tag = 'link';
      else push('unknown-sign', id, `unknown link '${String(claim.link)}'`);
    }

    if (Array.isArray(claim.aspects)) {
      for (const aspect of claim.aspects)
        if (!isSign(aspect, 'aspect')) push('unknown-sign', id, `unknown aspect '${String(aspect)}'`);
    }
    if (claim.status !== undefined && !isSign(claim.status, 'status'))
      push('unknown-sign', id, `unknown status '${String(claim.status)}'`);
    if (claim.evidence !== undefined && !isSign(claim.evidence, 'evidence')) {
      push('unknown-sign', id, `unknown evidence '${String(claim.evidence)}'`);
    }
    if (claim.rule !== undefined && !(RULES as readonly string[]).includes(claim.rule as string)) {
      push('unknown-sign', id, `unknown rule '${String(claim.rule)}'`);
    }

    if (seenIds.has(id) && !reportedDuplicate.has(id)) {
      push('duplicate-id', id, `id '${id}' is used twice`);
      reportedDuplicate.add(id);
    }
    seenIds.add(id);

    if (tag !== 'bad') {
      classified.push({ claim, id, tag, sub: tag === 'container' ? (claim.container as 'Block' | 'Zone') : undefined });
    }
  }

  // Index the classified claims. First claim wins a repeated id.
  const elements = new Map<string, Row>();
  const containers = new Map<string, Row>();
  const blocks = new Map<string, Row>();
  const links: Row[] = [];
  for (const { claim, id, tag, sub } of classified) {
    if (tag === 'element') {
      if (!elements.has(id)) elements.set(id, claim);
    } else if (tag === 'container') {
      if (!containers.has(id)) containers.set(id, claim);
      if (sub === 'Block' && !blocks.has(id)) blocks.set(id, claim);
    } else {
      links.push(claim);
    }
  }
  const elementIds = new Set(elements.keys());
  const blockIds = new Set(blocks.keys());

  // Rule 5: unknown-ref.
  for (const link of links) {
    for (const end of [link.from, link.to]) {
      if (typeof end !== 'string' || !elementIds.has(end))
        push('unknown-ref', link.id as string, `link end '${String(end)}' is not an element`);
    }
  }
  for (const [containerId, container] of containers) {
    const members = isStringArray(container.members) ? container.members : [];
    for (const member of members) {
      if (!elementIds.has(member) && !blockIds.has(member))
        push('unknown-ref', containerId, `member '${member}' is not an element or a Block`);
    }
  }
  for (const [blockId, block] of blocks) {
    if (!isStringArray(block.ports)) continue;
    const deep = deepMembers(blockId, blocks, elementIds, blockIds);
    for (const port of block.ports)
      if (!deep.has(port)) push('unknown-ref', blockId, `port '${port}' is not a deep member`);
  }

  // Rule 6: self-link.
  for (const link of links)
    if (link.from === link.to) push('self-link', link.id as string, 'a link cannot point at itself');

  // Rule 7: bad-param.
  for (const { claim, id, tag, sub } of classified) {
    const flagged = new Set<string>();
    const bad = (field: string) => {
      if (flagged.has(field)) return;
      flagged.add(field);
      push('bad-param', id, `bad use of '${field}'`);
    };
    const allowed =
      tag === 'element' ? ELEMENT_KEYS : tag === 'link' ? LINK_KEYS : sub === 'Block' ? CONTAINER_KEYS : ZONE_KEYS;
    for (const field of Object.keys(claim)) if (ALL_KEYS.has(field) && !allowed.includes(field)) bad(field);

    if (tag === 'element') {
      const form = claim.form as string;
      if (claim.rule !== undefined && form !== 'When') bad('rule');
      if (claim.key !== undefined && form === 'When') bad('key');
      if (claim.groupBy !== undefined && (form !== 'Store' || claim.key === undefined)) bad('groupBy');
      if (claim.duration !== undefined && !(form === 'When' && claim.rule === 'wait')) bad('duration');
      if (claim.period !== undefined && !(form === 'When' && claim.rule === 'clock')) bad('period');
      if (claim.reason !== undefined && !hasState(claim)) bad('reason');
    } else if (tag === 'container' && sub === 'Block') {
      if (claim.loop === true && claim.period === undefined) bad('loop');
      if (claim.period !== undefined && claim.loop !== true) bad('period');
    } else if (tag === 'link') {
      if (
        claim.capacity !== undefined &&
        !(claim.link === 'flow' && Number.isInteger(claim.capacity) && (claim.capacity as number) >= 1)
      ) {
        bad('capacity');
      }
      if (claim.clears !== undefined && claim.link !== 'cause') bad('clears');
    }
  }

  // Rule 8: link-hue.
  for (const link of links)
    if (link.status !== undefined && link.link !== 'wish')
      push('link-hue', link.id as string, 'only a wish link may carry a status');

  // Rule 9: expired-not-wish.
  for (const { claim, id, tag, sub } of classified) {
    if (tag === 'link' || (tag === 'container' && sub === 'Zone')) continue;
    if (claim.status === 'expired') push('expired-not-wish', id, "'expired' is valid only on a wish");
  }

  // Rule 10: two-parents.
  const blockParents = new Map<string, number>();
  const zoneParents = new Map<string, number>();
  for (const [containerId, container] of containers) {
    const isBlock = blocks.has(containerId);
    const members = isStringArray(container.members) ? container.members : [];
    for (const member of members) {
      const counts = isBlock ? blockParents : zoneParents;
      counts.set(member, (counts.get(member) ?? 0) + 1);
    }
  }
  for (const member of new Set([...blockParents.keys(), ...zoneParents.keys()])) {
    if ((blockParents.get(member) ?? 0) >= 2 || (zoneParents.get(member) ?? 0) >= 2)
      push('two-parents', member, `'${member}' has two parents of the same kind`);
  }

  // Rule 11: nesting.
  const blockParent = new Map<string, string>();
  for (const [parentId, parent] of blocks) {
    const members = isStringArray(parent.members) ? parent.members : [];
    for (const member of members) if (blocks.has(member) && !blockParent.has(member)) blockParent.set(member, parentId);
  }
  for (const blockId of blocks.keys()) {
    let depth = 1;
    const seen = new Set([blockId]);
    let parent = blockParent.get(blockId);
    while (parent !== undefined && !seen.has(parent)) {
      depth += 1;
      seen.add(parent);
      parent = blockParent.get(parent);
    }
    if (depth >= 3) push('nesting', blockId, 'a Block is nested three deep');
  }

  // Rules 12 to 16 look only at valid links: both ends existing elements, and not a self-link.
  const validLinks = links.filter(
    (link) =>
      typeof link.from === 'string' &&
      typeof link.to === 'string' &&
      link.from !== link.to &&
      elementIds.has(link.from) &&
      elementIds.has(link.to),
  );

  // Rule 12: cause-target.
  for (const link of validLinks) {
    if (link.link !== 'cause') continue;
    const target = elements.get(link.to as string) as Row;
    const state = hasState(target);
    if (!(target.form === 'When') && !state)
      push('cause-target', link.id as string, 'a cause must point at a When or an element with state');
    else if (link.clears === true && !state)
      push('cause-target', link.id as string, 'a clearing cause must point at an element with state');
  }

  // Rule 13: wish-target.
  for (const link of validLinks) {
    if (link.link !== 'wish') continue;
    const target = elements.get(link.to as string) as Row;
    if (target.form !== 'Thing') push('wish-target', link.id as string, 'a wish must point at a Thing');
  }

  // Rule 14: held-needs-clear.
  const cleared = new Set<string>();
  for (const link of validLinks) if (link.link === 'cause' && link.clears === true) cleared.add(link.to as string);
  for (const [elementId, element] of elements) {
    if (hasState(element) && !cleared.has(elementId))
      push('held-needs-clear', elementId, 'a held state needs an incoming clearing cause');
  }

  // Rule 15: block-port.
  for (const [blockId, block] of blocks) {
    const deep = deepMembers(blockId, blocks, elementIds, blockIds);
    const ports = isStringArray(block.ports) ? block.ports : [];
    for (const link of validLinks) {
      const fromIn = deep.has(link.from as string);
      const toIn = deep.has(link.to as string);
      if (fromIn === toIn) continue;
      const inside = fromIn ? (link.from as string) : (link.to as string);
      if (!ports.includes(inside))
        push('block-port', link.id as string, `'${inside}' is inside '${blockId}' but is not one of its ports`);
    }
  }

  // Rule 16: cycle-without-wait.
  const nodeIds = [...elements.keys()].filter((id) => !isWait(elements.get(id) as Row));
  const nodeSet = new Set(nodeIds);
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) adj.set(id, []);
  for (const link of validLinks) {
    if (link.link !== 'cause' && link.link !== 'flow') continue;
    if (!nodeSet.has(link.from as string) || !nodeSet.has(link.to as string)) continue;
    (adj.get(link.from as string) as string[]).push(link.to as string);
  }
  for (const component of strongComponents(nodeIds, adj)) {
    if (component.length < 2) continue;
    const sorted = [...component].sort();
    push('cycle-without-wait', sorted[0], `the loop ${sorted.join(', ')} does not pass through a Wait`);
  }

  return errors;
}

/** The sign names the corpus uses, in `SIGNS` order, without repeats. */
export function signsOf(corpus: Corpus): string[] {
  const used = new Set<string>();
  for (const claim of corpus.claims) {
    const c = claim as unknown as Row;
    if (typeof c.form === 'string') used.add(c.form);
    if (typeof c.container === 'string') used.add(c.container);
    if (typeof c.link === 'string') used.add(c.link);
    if (Array.isArray(c.aspects)) for (const aspect of c.aspects) if (typeof aspect === 'string') used.add(aspect);
    if (typeof c.status === 'string') used.add(c.status);
    if (typeof c.evidence === 'string') used.add(c.evidence);
    if (c.key !== undefined) used.add('key');
    if (c.groupBy !== undefined) used.add('groupBy');
    if (c.capacity !== undefined) used.add('capacity');
    if (c.duration !== undefined) used.add('duration');
    if (c.period !== undefined) used.add('period');
    if (c.reason !== undefined) used.add('reason');
    if (c.clears === true) used.add('clears');
    if (c.container === 'Block' && c.loop === true) used.add('loop');
    if (c.container === 'Block' && isStringArray(c.ports) && c.ports.length > 0) used.add('port');
  }
  return SIGNS.map((sign) => sign.name).filter((name) => used.has(name));
}

/** The names in `signsOf(corpus)` whose sign has `motion` or `hue` true, in `SIGNS` order. */
export function leaksOf(corpus: Corpus): string[] {
  const used = new Set(signsOf(corpus));
  return SIGNS.filter((sign) => used.has(sign.name) && (sign.motion || sign.hue)).map((sign) => sign.name);
}
