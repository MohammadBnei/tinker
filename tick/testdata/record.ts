// The recorder: plays every story under scenarios/ on its preset and writes golden/<dir>/<file>.jsonl, one line per
// tick ({"events":[..],"marking":{claims,fell,items,mem,seq,tick}}) and a last line with the final world. Every
// story runs twice and nothing is written if the runs differ. `--check` re-records in memory and compares with the
// committed files (and the presets with their canonical form); CI runs it.
//
//   bun tick/testdata/record.ts           write the goldens
//   bun tick/testdata/record.ts --check   fail when a golden or a preset is out of date
//   bun tick/testdata/record.ts --dump <dir>/<story> <tick>   print the canonical view line of one tick (VIEW.md)
//
// Next to each .jsonl a <file>.view.sha holds one sha256 (hex) per tick: the hash of that tick's view line (see VIEW.md).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { countsOf, present, type Scenario, waitFill, whyCard, whyChain } from '../../present';
import { keyOf, step, type WorldEvent, type WorldShape } from '../../world';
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

/**
 * The view line of one tick, the shape VIEW.md writes down: present() without mode, u and focused, plus item since,
 * fill as [k, n] integers; and the why card and why-chain lines of every item, ended ones included.
 */
function viewLine(world: WorldShape, log: readonly WorldEvent[]): string {
  const vm = present(world, log, { frac: 0 });
  const since = new Map(world.items.map((i) => [keyOf(i), i.since]));
  const counts = countsOf(world);
  const fill: Record<string, [number, number]> = {};
  for (const id of Object.keys(waitFill(world, counts))) fill[id] = counts[id];
  const { mode, fill: _f, items, ...rest } = vm;
  const view = {
    ...rest,
    fill,
    items: items.map(({ u, focused, ...i }) => ({ ...i, since: since.get(i.key) })),
  };
  const subjects = world.items.map((i) => i.subject);
  const chain: Record<string, string[]> = {};
  const why: Record<string, { lines: string[]; links: string[] }> = {};
  for (const s of subjects) {
    chain[s] = whyChain(world, log, s).map((w) => w.line);
    why[s] = whyCard(world, log, s);
  }
  const out = { chain, view, why };
  strict(out, 'view');
  return canon(out);
}

/** VIEW.md: integers only, never null. */
function strict(v: unknown, at: string): void {
  if (typeof v === 'number' && !Number.isInteger(v)) throw new Error(`view ${at}: ${v} is not an integer`);
  if (v === null) throw new Error(`view ${at}: null`);
  if (typeof v === 'object') for (const [k, x] of Object.entries(v)) strict(x, `${at}.${k}`);
}

const sha = (line: string): string => createHash('sha256').update(line).digest('hex');

/** Plays a story once: per tick the golden line (events and marking) and the view line (after the tick's step; `log` is every event so far), then the final world. */
function play(s: Scenario, world: WorldShape): { lines: string[]; views: string[] } {
  const lines: string[] = [];
  const views: string[] = [];
  const log: WorldEvent[] = [];
  for (let t = 0; t < s.ticks; t++) {
    const r = step(
      world,
      s.presses.filter((p) => p.at === t).map(({ at, ...wish }) => wish),
    );
    world = r.world;
    log.push(...r.events);
    const { claims, fell, items, mem, seq, tick } = world;
    lines.push(canon({ events: r.events, marking: { claims, fell, items, mem, seq, tick } }));
    views.push(viewLine(world, log));
  }
  lines.push(canon(world));
  return { lines, views };
}

/** Every golden by its path under golden/, each story recorded twice. */
function recordAll(): Map<string, string> {
  const out = new Map<string, string>();
  for (const dir of readdirSync(storyDir).sort()) {
    for (const file of readdirSync(join(storyDir, dir)).sort()) {
      const s = JSON.parse(readFileSync(join(storyDir, dir, file), 'utf8')) as Scenario;
      const world = loadWorld(JSON.parse(readFileSync(join(presetDir, `${s.preset}.json`), 'utf8')));
      const [a, b] = [play(s, world), play(s, world)];
      if (a.lines.join('\n') !== b.lines.join('\n') || a.views.join('\n') !== b.views.join('\n'))
        throw new Error(`${dir}/${file}: two runs differ`);
      const base = `${dir}/${file.replace(/\.json$/, '')}`;
      out.set(`${base}.jsonl`, `${a.lines.join('\n')}\n`);
      out.set(`${base}.view.sha`, `${a.views.map(sha).join('\n')}\n`);
    }
  }
  return out;
}

if (import.meta.main && process.argv.includes('--dump')) {
  const [name, at] = process.argv.slice(process.argv.indexOf('--dump') + 1);
  if (!name) {
    console.error('usage: --dump <dir>/<story> <tick>');
    process.exit(2);
  }
  const t = Number(at);
  const file = join(storyDir, `${name.replace(/\.json$/, '')}.json`);
  const s = JSON.parse(readFileSync(file, 'utf8')) as Scenario;
  if (!Number.isInteger(t) || t < 1 || t > s.ticks) throw new Error(`usage: --dump <dir>/<story> <tick 1..${s.ticks}>`);
  const world = loadWorld(JSON.parse(readFileSync(join(presetDir, `${s.preset}.json`), 'utf8')));
  console.log(play(s, world).views[t - 1]);
} else if (import.meta.main) {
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
