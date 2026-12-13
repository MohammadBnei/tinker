import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Corpus, SIGNS } from './lexicon';
import { leaksOf, signsOf, validate } from './validate';

// --- Validator cases: the table corpus/testdata/cases.json, which the Go test reads too --------

const rows: { name: string; input: unknown; codes: string[] }[] = JSON.parse(
  readFileSync(join(import.meta.dir, 'corpus', 'testdata', 'cases.json'), 'utf8'),
);

describe('validate', () => {
  test.each(rows)('$name', ({ input, codes }) => {
    expect(
      validate(input)
        .map((error) => `${error.code}@${error.at}`)
        .sort(),
    ).toEqual(codes);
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
const fileNames = readdirSync(dir)
  .filter((fileName) => fileName.endsWith('.json'))
  .sort();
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
