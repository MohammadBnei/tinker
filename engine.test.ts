// The bridge through the real wasm (assets/tinker.wasm, imported as the page does): every preset loads and comes back
// byte-equal, steps, and answers view and why; a refused call throws its text.

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import wasmUrl from './assets/tinker.wasm' with { type: 'file' };
import { type Engine, engineFrom, type WorldEvent, type WorldShape, wire } from './engine';
import { LADDER } from './ladder';

const dir = join(import.meta.dir, 'presets');
const bytes = await Bun.file(wasmUrl).arrayBuffer();
const presets = readdirSync(dir).filter((f) => f.endsWith('.json'));

describe('the wasm bridge', () => {
  test('there are presets', () => expect(presets.length).toBeGreaterThanOrEqual(30));

  for (const f of presets) {
    test(f, () => {
      const text = readFileSync(join(dir, f), 'utf8');
      const e = engineFrom(bytes);
      const w = e.load(JSON.parse(text) as WorldShape);
      expect(JSON.stringify(w)).toBe(text);
      expect(JSON.stringify(e.world())).toBe(text);
      for (let i = 0; i < 3; i++) expect(Array.isArray(e.step([]))).toBe(true);
      expect((e.view() as { nodes: unknown[] }).nodes.length).toBeGreaterThan(0);
      expect(e.why({ node: 'nothing' }).lines).toBeInstanceOf(Array);
      expect(JSON.stringify(e.reset())).toBe(text);
    });
  }

  test('a press spawns, the view and the why card answer for it', () => {
    const e = engineFrom(bytes);
    e.load(JSON.parse(readFileSync(join(dir, 'one-item.json'), 'utf8')));
    e.words({ src: 'the source' });
    const events = e.step([{ target: 'src', actor: 'you' }]);
    expect(events.some((x) => x.t === 'spawned')).toBe(true);
    const v = e.view('') as { tick: number; items: unknown[] };
    expect(v.tick).toBe(1);
    expect(v.items.length).toBe(1);
  });

  test('refusals throw their text; a non-ASCII focus passes', () => {
    const e: Engine = engineFrom(bytes);
    expect(() => e.view()).toThrow('no world loaded');
    expect(() => e.load({ v: 5, nodes: [{ id: 1 }] } as unknown as WorldShape)).toThrow(/^tinker load: /);
    e.load(JSON.parse(readFileSync(join(dir, 'one-item.json'), 'utf8')));
    expect(() => e.step([{ target: 5 } as never])).toThrow('tinker step: target: wrong type');
    expect(() => e.view('é')).not.toThrow();
  });

  test('a large input grows the memory before the view is taken', () => {
    const e = engineFrom(bytes);
    e.load(JSON.parse(readFileSync(join(dir, 'one-item.json'), 'utf8')));
    expect(() => e.words({ big: 'x'.repeat(20 << 20) })).not.toThrow();
  });

  test('a switch step: set true and set false change the world', () => {
    const e = engineFrom(bytes);
    e.load(JSON.parse(readFileSync(join(dir, 'ladder-7.json'), 'utf8')));
    for (const set of [true, false]) {
      const ev = e.step([{ target: 'switch', actor: 'owner', set }]);
      expect(ev.some((x) => x.t === 'claim' && x.on === set)).toBe(true);
    }
  });

  test('the wire writer: tags and little-endian', () => {
    expect([...wire(null)]).toEqual([0]);
    expect([...wire([true, false])]).toEqual([5, 2, 0, 0, 0, 2, 1]);
    expect([...wire('é')]).toEqual([4, 2, 0, 0, 0, 0xc3, 0xa9]);
    expect([...wire({ a: 1 })].slice(0, 10)).toEqual([6, 1, 0, 0, 0, 1, 0, 0, 0, 97]);
  });
});

describe('the event lines through the engine', () => {
  test('a story replays as the lines its file holds', () => {
    const story = JSON.parse(readFileSync(join(import.meta.dir, 'scenarios', 'deploy', '02-push.json'), 'utf8'));
    const e = engineFrom(bytes);
    e.load(JSON.parse(readFileSync(join(dir, 'deploy.json'), 'utf8')));
    for (let t = 0; t < story.ticks; t++) {
      const presses = story.presses
        .filter((p: { at: number }) => p.at === t)
        .map(({ at: _at, ...w }: { at: number }) => w);
      e.step(presses);
    }
    expect(e.lines()).toEqual(story.events);
    e.reset();
    expect(e.lines()).toEqual([]);
  });
});

describe('the ladder through the engine', () => {
  const sdir = join(import.meta.dir, 'scenarios', 'ladder');
  const stories = readdirSync(sdir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(sdir, f), 'utf8')));
  for (const s of LADDER) {
    test(`${s.id} fails at the start and passes at the end`, () => {
      const story = stories.find((x) => x.preset === s.id);
      expect(story).toBeDefined();
      const e = engineFrom(bytes);
      let world = e.load(s.world);
      const log: WorldEvent[] = [];
      expect(s.check(world, [])).toBe(false);
      for (let t = 0; t < story.ticks; t++) {
        const presses = story.presses
          .filter((p: { at: number }) => p.at === t)
          .map(({ at: _at, ...w }: { at: number }) => w);
        log.push(...e.step(presses));
        world = e.world();
      }
      expect(s.check(world, log)).toBe(true);
    });
  }
});
