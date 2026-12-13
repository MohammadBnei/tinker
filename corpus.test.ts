import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Corpus, SIGNS } from './lexicon';
import { leaksOf, signsOf, validate } from './validate';

// --- Validator cases -------------------------------------------------------------------------

const T = (id: string, extra = {}) => ({ id, form: 'Thing', label: id, say: 's', ...extra });
const W = (id: string, extra = {}) => ({ id, form: 'When', label: id, say: 's', ...extra });
const S = (id: string, extra = {}) => ({ id, form: 'Store', label: id, say: 's', ...extra });
const L = (id: string, link: string, from: string, to: string, extra = {}) => ({
  id,
  link,
  from,
  to,
  say: 's',
  ...extra,
});
const B = (id: string, members: string[], extra = {}) => ({
  id,
  container: 'Block',
  label: id,
  members,
  say: 's',
  ...extra,
});
const Z = (id: string, members: string[], extra = {}) => ({
  id,
  container: 'Zone',
  label: id,
  members,
  say: 's',
  ...extra,
});
const codes = (claims: unknown[]) =>
  validate({ name: 't', title: 't', claims })
    .map((error) => `${error.code}@${error.at}`)
    .sort();

const cases: [string, unknown[], string[]][] = [
  ['valid', [T('a', { aspects: ['event'] }), W('b'), L('l', 'cause', 'a', 'b')], []],
  ['two tags', [{ id: 'x', form: 'Thing', link: 'cause', label: 'x', say: 's' }], ['shape@x']],
  ['no say', [{ id: 'x', form: 'Thing', label: 'x' }], ['shape@x']],
  ['unknown field', [T('a', { colour: 'red' })], ['unknown-field@a']],
  ['unknown form', [{ id: 'x', form: 'Gate', label: 'x', say: 's' }], ['unknown-sign@x']],
  ['unknown link', [T('a'), W('b'), L('l', 'signal', 'a', 'b')], ['unknown-sign@l']],
  ['unknown rule', [W('b', { rule: 'toggle' })], ['unknown-sign@b']],
  ['unknown status', [T('a', { status: 'green' })], ['unknown-sign@a']],
  ['unknown evidence', [T('a', { evidence: 'guess' })], ['unknown-sign@a']],
  ['unknown aspect', [T('a', { aspects: ['mood'] })], ['unknown-sign@a']],
  ['duplicate id', [T('a'), W('a')], ['duplicate-id@a']],
  ['link to nothing', [T('a'), L('l', 'cause', 'a', 'nope')], ['unknown-ref@l']],
  ['member is nothing', [Z('z', ['nope'])], ['unknown-ref@z']],
  ['port not a member', [T('a'), W('b'), B('k', ['a'], { ports: ['b'] })], ['unknown-ref@k']],
  ['self link', [W('a'), L('l', 'cause', 'a', 'a')], ['self-link@l']],
  ['cause into a stateless Thing', [W('a'), T('b'), L('l', 'cause', 'a', 'b')], ['cause-target@l']],
  ['cause into a Store', [W('a'), S('b'), L('l', 'cause', 'a', 'b')], ['cause-target@l']],
  ['flow into a Store', [W('a'), S('b'), L('l', 'flow', 'a', 'b')], []],
  ['clears into a When', [W('a'), W('b'), L('l', 'cause', 'a', 'b', { clears: true })], ['cause-target@l']],
  ['held, never cleared', [W('a'), T('b', { aspects: ['state'] }), L('l', 'cause', 'a', 'b')], ['held-needs-clear@b']],
  [
    'held and cleared',
    [
      W('a'),
      W('c'),
      T('b', { aspects: ['state'] }),
      L('l', 'cause', 'a', 'b'),
      L('m', 'cause', 'c', 'b', { clears: true }),
    ],
    [],
  ],
  ['wish to a When', [T('a'), W('b'), L('l', 'wish', 'a', 'b')], ['wish-target@l']],
  ['pending wish', [W('a'), T('b'), L('l', 'wish', 'a', 'b', { status: 'pending' })], []],
  ['status on a cause', [W('a'), W('b'), L('l', 'cause', 'a', 'b', { status: 'ok' })], ['link-hue@l']],
  ['expired Thing', [T('a', { status: 'expired' })], ['expired-not-wish@a']],
  ['expired wish', [W('a'), T('b'), L('l', 'wish', 'a', 'b', { status: 'expired' })], []],
  ['Zone with status', [T('a'), Z('z', ['a'], { status: 'ok' })], ['bad-param@z']],
  ['rule on a Thing', [T('a', { rule: 'latch' })], ['bad-param@a']],
  ['key on a When', [W('a', { key: 'sha' })], ['bad-param@a']],
  ['groupBy without key', [S('a', { groupBy: ['x'] })], ['bad-param@a']],
  ['groupBy on a Thing', [T('a', { key: 'k', groupBy: ['x'] })], ['bad-param@a']],
  ['duration on a relay', [W('a', { rule: 'relay', duration: '3 s' })], ['bad-param@a']],
  ['period on a relay', [W('a', { rule: 'relay', period: '3 s' })], ['bad-param@a']],
  ['period on a clock', [W('a', { rule: 'clock', period: '3 min' })], []],
  ['loop without period', [W('a', { rule: 'wait' }), B('k', ['a'], { loop: true })], ['bad-param@k']],
  ['period without loop', [W('a'), B('k', ['a'], { period: '3 s' })], ['bad-param@k']],
  ['reason without state', [T('a', { reason: 'X' })], ['bad-param@a']],
  ['capacity on a cause', [W('a'), W('b'), L('l', 'cause', 'a', 'b', { capacity: 3 })], ['bad-param@l']],
  ['capacity 0', [W('a'), S('b'), L('l', 'flow', 'a', 'b', { capacity: 0 })], ['bad-param@l']],
  [
    'clears on a flow',
    [
      W('a'),
      T('b', { aspects: ['state'] }),
      L('l', 'flow', 'a', 'b', { clears: true }),
      L('m', 'cause', 'a', 'b', { clears: true }),
    ],
    ['bad-param@l'],
  ],
  ['ports on a Zone', [T('a'), Z('z', ['a'], { ports: ['a'] })], ['bad-param@z']],
  ['two Blocks', [T('a'), B('k1', ['a']), B('k2', ['a'])], ['two-parents@a']],
  ['a Block in a Zone', [T('a'), B('k', ['a']), Z('z', ['k'])], []],
  ['link into a Block, no port', [W('a'), W('b'), B('k', ['b']), L('l', 'cause', 'a', 'b')], ['block-port@l']],
  ['link into a port', [W('a'), W('b'), B('k', ['b'], { ports: ['b'] }), L('l', 'cause', 'a', 'b')], []],
  [
    'nested, outer has no port',
    [W('a'), W('b'), B('inner', ['b'], { ports: ['b'] }), B('outer', ['inner']), L('l', 'cause', 'a', 'b')],
    ['block-port@l'],
  ],
  ['nesting depth 2', [W('a'), B('k1', ['a']), B('k2', ['k1'])], []],
  ['nesting depth 3', [W('a'), B('k1', ['a']), B('k2', ['k1']), B('k3', ['k2'])], ['nesting@k1']],
  ['cause cycle', [W('a'), W('b'), L('l1', 'cause', 'a', 'b'), L('l2', 'cause', 'b', 'a')], ['cycle-without-wait@a']],
  [
    'cycle through a Wait',
    [W('a'), W('w', { rule: 'wait' }), L('l1', 'cause', 'a', 'w'), L('l2', 'cause', 'w', 'a')],
    [],
  ],
  [
    'flow and cause cycle',
    [W('a'), W('b'), L('l1', 'flow', 'a', 'b'), L('l2', 'cause', 'b', 'a')],
    ['cycle-without-wait@a'],
  ],
  [
    'cycle closed by a wish',
    [W('a'), T('b', { aspects: ['event'] }), L('l1', 'wish', 'a', 'b'), L('l2', 'cause', 'b', 'a')],
    [],
  ],
  ['related both ways', [T('a'), T('b'), L('l1', 'related', 'a', 'b'), L('l2', 'related', 'b', 'a')], []],
  [
    'figure eight, one loop without a Wait',
    [
      W('a'),
      W('b'),
      W('c'),
      W('w', { rule: 'wait' }),
      L('l1', 'cause', 'a', 'w'),
      L('l2', 'cause', 'w', 'a'),
      L('l3', 'cause', 'a', 'b'),
      L('l4', 'cause', 'b', 'c'),
      L('l5', 'cause', 'c', 'a'),
    ],
    ['cycle-without-wait@a'],
  ],
];

describe('validate', () => {
  test('not an object', () => {
    expect(validate(null).map((error) => `${error.code}@${error.at}`)).toEqual(['shape@']);
  });

  test('empty claims', () => {
    expect(validate({ name: 't', title: 't', claims: [] }).map((error) => `${error.code}@${error.at}`)).toEqual([
      'shape@',
    ]);
  });

  test.each(cases)('%s', (_name, claims, expected) => {
    expect(codes(claims)).toEqual(expected);
  });
});

// --- The corpus ------------------------------------------------------------------------------

type AnyClaim = {
  id: string;
  form?: string;
  container?: string;
  link?: string;
  members?: string[];
  ports?: string[];
  loop?: boolean;
  rule?: string;
  aspects?: string[];
  reason?: string;
  key?: string;
  groupBy?: string[];
  from?: string;
  to?: string;
  clears?: boolean;
  status?: string;
};

const dir = join(import.meta.dir, 'corpus');
const fileNames = readdirSync(dir).sort();
const load = (fileName: string): Corpus => JSON.parse(readFileSync(join(dir, fileName), 'utf8')) as Corpus;
const corpora = new Map(fileNames.map((fileName) => [fileName.replace(/\.json$/, ''), load(fileName)]));
const claimsOf = (corpus: Corpus): AnyClaim[] => corpus.claims as unknown as AnyClaim[];
const byId = (corpus: Corpus, id: string): AnyClaim => claimsOf(corpus).find((claim) => claim.id === id) as AnyClaim;

function deepMemberIds(corpus: Corpus, blockId: string): string[] {
  const map = new Map(claimsOf(corpus).map((claim) => [claim.id, claim]));
  const out = new Set<string>();
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const block = map.get(id);
    if (block?.container !== 'Block' || !block.members) return;
    for (const member of block.members) {
      const child = map.get(member);
      if (child && child.container === 'Block') walk(member);
      else out.add(member);
    }
  };
  walk(blockId);
  return [...out];
}

const expectedSigns: Record<string, string[]> = {
  'deploy-pipeline': [
    'Thing',
    'Store',
    'When',
    'Zone',
    'Block',
    'cause',
    'flow',
    'wish',
    'event',
    'state',
    'history',
    'key',
    'capacity',
    'duration',
    'period',
    'clears',
    'port',
    'loop',
    'ok',
    'pending',
    'live',
  ],
  alertmanager: [
    'Thing',
    'Store',
    'When',
    'Zone',
    'Block',
    'cause',
    'flow',
    'wish',
    'history',
    'key',
    'groupBy',
    'capacity',
    'duration',
    'period',
    'port',
    'loop',
    'pending',
    'failed',
    'live',
  ],
  crashloop: [
    'Thing',
    'Store',
    'When',
    'Zone',
    'Block',
    'cause',
    'flow',
    'event',
    'state',
    'history',
    'duration',
    'period',
    'reason',
    'clears',
    'port',
    'loop',
    'failed',
    'live',
    'recorded',
  ],
  'word-family': ['Thing', 'Zone', 'related'],
};

describe('corpus', () => {
  test('the folder holds exactly the four systems', () => {
    expect(fileNames).toEqual(['alertmanager.json', 'crashloop.json', 'deploy-pipeline.json', 'word-family.json']);
  });

  test('each file name matches its stem', () => {
    for (const [name, corpus] of corpora) expect(corpus.name).toBe(name);
  });

  for (const [name, corpus] of corpora) {
    test(`${name}: valid, with its signs logged and pinned`, () => {
      expect(validate(corpus)).toEqual([]);
      const signs = signsOf(corpus);
      console.log(`signs ${name}: ${signs.length} (${signs.join(', ')})`);
      expect(signs).toEqual(expectedSigns[name]);
    });
  }

  test('unused signs are logged and pinned', () => {
    const used = new Set([...corpora.values()].flatMap((corpus) => signsOf(corpus)));
    const unused = SIGNS.map((sign) => sign.name).filter((name) => !used.has(name));
    console.log(`unused signs: ${unused.join(', ')}`);
    expect(unused).toEqual(['expired', 'simulated', 'derived', 'absent']);
  });

  test('the word family uses 0 motion and 0 hue', () => {
    expect(leaksOf(corpora.get('word-family') as Corpus)).toEqual([]);
  });

  test('a leak is caught', () => {
    const wordFamily = corpora.get('word-family') as Corpus;
    const leaky: Corpus = {
      ...wordFamily,
      claims: [...wordFamily.claims, { id: 'x', link: 'cause', from: 'lux', to: 'lueur', say: 's' }],
    };
    expect(leaksOf(leaky)).toEqual(['cause']);
  });

  test('the other three move and show status', () => {
    expect(leaksOf(corpora.get('deploy-pipeline') as Corpus)).toEqual([
      'cause',
      'flow',
      'wish',
      'event',
      'loop',
      'ok',
      'pending',
    ]);
    expect(leaksOf(corpora.get('alertmanager') as Corpus)).toEqual([
      'cause',
      'flow',
      'wish',
      'loop',
      'pending',
      'failed',
    ]);
    expect(leaksOf(corpora.get('crashloop') as Corpus)).toEqual(['cause', 'flow', 'event', 'loop', 'failed']);
  });

  test('the alert exercises the group_by fold', () => {
    const am = corpora.get('alertmanager') as Corpus;
    const groups = byId(am, 'groups');
    expect(groups.form).toBe('Store');
    expect(groups.key).toBe('fingerprint');
    expect(groups.groupBy).toEqual(['alertname', 'cluster']);
    expect(
      claimsOf(am).some((claim) => claim.link === 'flow' && claim.from === 'groups' && claim.to === 'group-wait'),
    ).toBe(true);
    expect(byId(am, 'group-wait').rule).toBe('wait');
    expect(
      claimsOf(am).some((claim) => claim.link === 'flow' && claim.from === 'group-wait' && claim.to === 'notify'),
    ).toBe(true);
  });

  test('deploy keys its greens', () => {
    const dp = corpora.get('deploy-pipeline') as Corpus;
    for (const id of ['green', 'approved']) {
      const claim = byId(dp, id);
      expect(claim.key).toBe('sha');
      expect(claim.aspects).toContain('state');
      expect(
        claimsOf(dp).some(
          (link) => link.link === 'cause' && link.from === 'pr' && link.to === id && link.clears === true,
        ),
      ).toBe(true);
    }
    expect(claimsOf(dp).some((link) => link.link === 'wish' && link.from === 'pr' && link.to === 'reviewer')).toBe(
      true,
    );
  });

  test('the crashloop', () => {
    const cl = corpora.get('crashloop') as Corpus;
    expect(byId(cl, 'exit').aspects).toContain('event');
    const waiting = byId(cl, 'waiting');
    expect(waiting.aspects).toContain('state');
    expect(waiting.reason).toBe('CrashLoopBackOff');
    expect(byId(cl, 'restarts').aspects).toContain('history');
    expect(byId(cl, 'b-loop').container).toBe('Block');
    expect(byId(cl, 'b-loop').members).toContain('b-backoff');
    expect(byId(cl, 'b-backoff').container).toBe('Block');
  });

  test('every loop contains a Wait', () => {
    for (const corpus of corpora.values()) {
      for (const block of claimsOf(corpus).filter((claim) => claim.container === 'Block' && claim.loop === true)) {
        const deep = deepMemberIds(corpus, block.id);
        const hasWait = deep.some((id) => {
          const member = byId(corpus, id);
          return member.form === 'When' && member.rule === 'wait';
        });
        expect(hasWait).toBe(true);
      }
    }
  });
});
