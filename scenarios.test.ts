// The stories: each file under scenarios/<preset>/ is one row of a preset's tick table, played by present.ts
// `play` and compared line for line. `presses` go in (a `set` is an owner switch), event lines come out, and
// `why` maps a tick to a subject to present.ts whyChain's lines. Events and why are separate tests.

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { play, type Scenario } from './present';
import { keyOf, parseWorld } from './world';
import { WORLD_PRESETS } from './worlds';

const dir = join(import.meta.dir, 'scenarios');
// scenarios/ladder/ holds the ladder steps, not a WORLD_PRESETS preset: ladder.test.ts replays it.
for (const preset of readdirSync(dir)
  .sort()
  .filter((d) => d !== 'ladder')) {
  describe(`scenarios/${preset}`, () => {
    test('the preset parses', () => {
      expect(parseWorld(WORLD_PRESETS[preset])).toMatchObject({ ok: true });
    });
    for (const file of readdirSync(join(dir, preset)).sort()) {
      const s = JSON.parse(readFileSync(join(dir, preset, file), 'utf8')) as Scenario;
      let got: ReturnType<typeof play> | undefined;
      const run = (): ReturnType<typeof play> => {
        got ??= play(s);
        return got;
      };
      test(`${file} events: ${s.row}`, () => {
        expect(s.preset).toBe(preset);
        expect(run().events).toEqual(s.events);
        // No claim survives for an old version or an ended item.
        for (const w of run().worlds) {
          const live = new Set(w.items.filter((i) => !i.ending).map(keyOf));
          expect(w.claims.filter((c) => c.key !== '' && !live.has(c.key))).toEqual([]);
        }
      });
      if (s.why) test(`${file} why`, () => expect(run().why).toEqual(s.why));
    }
  });
}
