// The recorder: plays every story under scenarios/ on its preset and writes golden/<dir>/<file>.jsonl, one line per
// tick ({"events":[..],"marking":{claims,fell,items,mem,seq,tick}}) and a last line with the final world. Every
// story runs twice and nothing is written if the runs differ. `--check` re-records in memory and compares with the
// committed files (and the presets with their canonical form); CI runs it.
//
//   bun tick/testdata/record.ts           write the goldens
//   bun tick/testdata/record.ts --check   fail when a golden or a preset is out of date

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Scenario } from '../../present';
import { step, type WorldShape } from '../../world';
import { loadWorld } from '../../worlds';

/**
 * The canonical JSON of a value: object keys sorted, no spaces, undefined left out. Written by hand because
 * Object.fromEntries would put integer-like keys first, and JSON.stringify keeps insertion order.
 */
// ponytail: keys sort by UTF-16 code unit (JS default); the Go side compares bytes. Add a jsLess if a subject needs it.
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canon(x ?? null)).join(',')}]`;
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    const parts: string[] = [];
    for (const k of Object.keys(o).sort()) if (o[k] !== undefined) parts.push(`${JSON.stringify(k)}:${canon(o[k])}`);
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(v);
}

const root = join(import.meta.dir, '..', '..');
const goldenDir = join(import.meta.dir, 'golden');
const storyDir = join(root, 'scenarios');
const presetDir = join(root, 'presets');

/** The golden of one story: a line per tick, then the final world. */
function record(s: Scenario, world: WorldShape): string {
  const lines: string[] = [];
  for (let t = 0; t < s.ticks; t++) {
    const r = step(
      world,
      s.presses.filter((p) => p.at === t).map(({ at, ...wish }) => wish),
    );
    world = r.world;
    const { claims, fell, items, mem, seq, tick } = world;
    lines.push(canon({ events: r.events, marking: { claims, fell, items, mem, seq, tick } }));
  }
  lines.push(canon(world));
  return `${lines.join('\n')}\n`;
}

/** Every golden by its path under golden/, each story recorded twice. */
function recordAll(): Map<string, string> {
  const out = new Map<string, string>();
  for (const dir of readdirSync(storyDir).sort()) {
    for (const file of readdirSync(join(storyDir, dir)).sort()) {
      const s = JSON.parse(readFileSync(join(storyDir, dir, file), 'utf8')) as Scenario;
      const world = loadWorld(JSON.parse(readFileSync(join(presetDir, `${s.preset}.json`), 'utf8')));
      const [a, b] = [record(s, world), record(s, world)];
      if (a !== b) throw new Error(`${dir}/${file}: two runs differ`);
      out.set(`${dir}/${file.replace(/\.json$/, '.jsonl')}`, a);
    }
  }
  return out;
}

if (import.meta.main) {
  const goldens = recordAll();
  if (process.argv.includes('--check')) {
    const stale: string[] = [];
    for (const [path, text] of goldens) {
      const f = join(goldenDir, path);
      if (!existsSync(f) || readFileSync(f, 'utf8') !== text) stale.push(path);
    }
    for (const dir of existsSync(goldenDir) ? readdirSync(goldenDir) : []) {
      for (const file of readdirSync(join(goldenDir, dir)))
        if (!goldens.has(`${dir}/${file}`)) stale.push(`${dir}/${file}`);
    }
    for (const file of readdirSync(presetDir)) {
      const text = readFileSync(join(presetDir, file), 'utf8');
      if (canon(loadWorld(JSON.parse(text))) !== text) stale.push(`presets/${file} is not canonical`);
    }
    if (stale.length) throw new Error(`out of date, run bun tick/testdata/record.ts:\n${stale.join('\n')}`);
    console.log(`${goldens.size} goldens match`);
  } else {
    for (const [path, text] of goldens) {
      mkdirSync(dirname(join(goldenDir, path)), { recursive: true });
      writeFileSync(join(goldenDir, path), text);
    }
    console.log(`wrote ${goldens.size} goldens`);
  }
}
