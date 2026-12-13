import { expect, describe as group, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, type Line, lineHtml, lineText, parseLine } from './describe';
import type { Claim, Corpus } from './lexicon';

const dir = join(import.meta.dir, 'corpus');
const corpora = readdirSync(dir)
  .filter((fileName) => fileName.endsWith('.json'))
  .sort()
  .map((fileName) => JSON.parse(readFileSync(join(dir, fileName), 'utf8')) as Corpus);
const deploy = corpora.find((corpus) => corpus.name === 'deploy-pipeline') as Corpus;

/** The deploy claims with some fields changed on the claims with these ids. */
function deployWith(changes: Record<string, Record<string, unknown>>): Claim[] {
  return deploy.claims.map((claim) => (changes[claim.id] ? ({ ...claim, ...changes[claim.id] } as Claim) : claim));
}

const lineOf = (claims: readonly Claim[], id: string): Line => describe(claims).find((line) => line.id === id) as Line;

/** What a screen reader reads from the HTML: the tags dropped, the four entities decoded. */
const untag = (html: string): string =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

group('describe', () => {
  test('the deploy corpus as written: one line per element, in claim order', () => {
    expect(describe(deploy.claims).map(lineText)).toEqual([
      'pull request: unknown',
      'checks start: unknown',
      'lint: ok',
      'tests: ok',
      'browser tests: waiting',
      'all checks pass: waiting, 2 of 3 checks',
      'checks green: unknown',
      'reviewer: unknown',
      'review approved: unknown',
      'merge: waiting, 2 of 4 checks',
      'main branch: unknown',
      'build image: unknown',
      'image registry: unknown',
      'pin job: unknown',
      'deploy branch: unknown',
      'wait: unknown',
      'poll: unknown',
      'sync: unknown',
      'running version: unknown',
      'probe: ok',
    ]);
  });

  test('once the browser tests pass, the merge waits on the review alone', () => {
    const line = lineOf(deployWith({ 'c-browser': { status: 'ok' } }), 'merge');
    expect(line).toEqual({ id: 'merge', label: 'merge', state: 'waiting', met: 3, total: 4 });
    expect(lineText(line)).toBe('merge: waiting, 3 of 4 checks');
    expect(lineHtml(line, 'en')).toBe('<span lang="en">merge</span>: waiting, 3 of 4 checks');
    expect(untag(lineHtml(line, 'en'))).toBe('merge: waiting, 3 of 4 checks');
  });

  test('the merge is ok when all four checks are ok, failed when one fails or the review expires', () => {
    const all = deployWith({ 'c-browser': { status: 'ok' }, 'l-review': { status: 'ok' } });
    expect(lineText(lineOf(all, 'merge'))).toBe('merge: ok, 4 of 4 checks');
    expect(lineText(lineOf(deployWith({ 'c-browser': { status: 'failed' } }), 'merge'))).toBe(
      'merge: failed, 2 of 4 checks',
    );
    expect(lineText(lineOf(deployWith({ 'l-review': { status: 'expired' } }), 'merge'))).toBe(
      'merge: failed, 2 of 4 checks',
    );
  });

  test('a clearing cause is not a premise', () => {
    // l-pr-green clears checks green; if it were walked, the pull request would be reached through it.
    // Give the pull request a status: the merge count must not change.
    expect(lineText(lineOf(deployWith({ pr: { status: 'failed' } }), 'merge'))).toBe('merge: waiting, 2 of 4 checks');
  });

  test('the label is tagged with its language and escaped; the grammar words are not tagged', () => {
    const wordFamily = corpora.find((corpus) => corpus.name === 'word-family') as Corpus;
    expect(lineHtml(lineOf(wordFamily.claims, 'lumiere'), 'fr')).toBe('<span lang="fr">lumière</span>: unknown');
    const odd: Line = { id: 'x', label: 'a < b & "c"', state: 'unknown', met: 0, total: 0 };
    expect(lineHtml(odd, 'fr')).toBe('<span lang="fr">a &lt; b &amp; &quot;c&quot;</span>: unknown');
    expect(untag(lineHtml(odd, 'fr'))).toBe(lineText(odd));
  });

  test('round trip: every line of the four corpora reads back to the same facts', () => {
    expect(corpora.length).toBe(4);
    for (const corpus of corpora) {
      const lines = describe(corpus.claims);
      expect(lines.length).toBe(corpus.claims.filter((claim) => 'form' in claim).length);
      for (const line of lines) {
        const { id: _id, ...facts } = line;
        expect(parseLine(lineText(line))).toEqual(facts);
        expect(untag(lineHtml(line, 'en'))).toBe(lineText(line));
      }
    }
  });

  test('parseLine: the last ": " splits, one check is singular, anything else is null', () => {
    expect(parseLine('en ligne : nouvelle version: ok')).toEqual({
      label: 'en ligne : nouvelle version',
      state: 'ok',
      met: 0,
      total: 0,
    });
    const one: Line = { id: 'r', label: 'reviewer', state: 'waiting', met: 0, total: 1 };
    expect(lineText(one)).toBe('reviewer: waiting, 0 of 1 check');
    expect(parseLine('reviewer: waiting, 0 of 1 check')).toEqual({
      label: 'reviewer',
      state: 'waiting',
      met: 0,
      total: 1,
    });
    expect(parseLine('merge')).toBeNull();
    expect(parseLine('merge: maybe')).toBeNull();
    expect(parseLine(': ok')).toBeNull();
  });
});
