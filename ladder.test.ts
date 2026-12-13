// The ladder (ladder.ts): every step's world parses, its check fails on the untouched world, and its story under
// scenarios/ladder/ (the canonical solution) replays line for line and passes the check, and a near miss per step
// (the review's cases: plain presses, two helpers off, a machine back on in time) does not pass. Every step has one.

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LADDER } from './ladder';
import { type Scenario, whyChain } from './present';
import { eventLine, parseWorld, step, type Wish, type WorldEvent, type WorldShape } from './world';

const dir = join(import.meta.dir, 'scenarios', 'ladder');
const stories = readdirSync(dir)
  .sort()
  .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Scenario);

type Press = Wish & { at: number };
const press = (at: number, more: Partial<Wish> = {}): Press => ({ at, target: 'start', actor: 'owner', ...more });
const pod = (at: number): Press => press(at, { target: 'new' });
const flip = (at: number, target: string, set: boolean): Press => ({ at, target, actor: 'owner', set });

/** Play `presses` on a world for `ticks` ticks: the world at the end and the log. */
function run(world: WorldShape, ticks: number, presses: readonly Press[]): [WorldShape, WorldEvent[]] {
  const log: WorldEvent[] = [];
  for (let t = 0; t < ticks; t++) {
    const r = step(
      world,
      presses.filter((p) => p.at === t).map(({ at, ...wish }) => wish),
    );
    world = r.world;
    log.push(...r.events);
  }
  return [world, log];
}

/** A near miss per step, by preset name: a run close to the answer that the check must refuse. */
const NEAR: Record<string, [string, number, Press[]][]> = {
  'ladder-1': [['pressed at 2, looked at 4: not there yet', 4, [press(2)]]],
  'ladder-2': [['pressed, gate left shut', 10, [press(0)]]],
  'ladder-3': [
    ['pressed, light left on: it never waits at B', 10, [press(0)]],
    ['light off and never back on: it never gets through', 15, [flip(0, 'light', false), press(0)]],
    ['held only 2 ticks', 10, [flip(0, 'light', false), press(0), flip(2, 'light', true)]],
    ['light off after the item passed', 10, [press(0), flip(3, 'light', false)]],
    [
      'light off a tick late: the item is already past B',
      12,
      [press(0), flip(2, 'light', false), flip(7, 'light', true)],
    ],
  ],
  'ladder-4': [['looked before it arrived', 5, [press(0)]]],
  'ladder-5': [['pressed, first exit left open: it takes the first exit', 10, [press(0)]]],
  'ladder-6': [
    ['three presses far apart: nothing waits', 40, [press(0), press(10), press(20)]],
    [
      'a and b at 0, c at 10: nothing waits',
      30,
      [press(0, { key: 'a' }), press(0, { key: 'b' }), press(10, { key: 'c' })],
    ],
    ['two items only', 20, [press(0), press(0)]],
  ],
  'ladder-7': [['pressed, switch left off', 20, [press(0)]]],
  'ladder-8': [
    ['red switch only: the fan runs, the lamp stays dark', 20, [press(0), flip(2, 'red', true)]],
    ['both switches on', 20, [press(0), flip(2, 'red', true), flip(2, 'blue', true)]],
    ['green only: the pump runs', 20, [press(0), flip(2, 'green', true)]],
    [
      'red tried first, then off and blue on',
      20,
      [press(0), flip(1, 'red', true), flip(3, 'red', false), flip(3, 'blue', true)],
    ],
  ],
  'ladder-9': [
    ['two helpers off before', 10, [flip(0, 'h1', false), flip(0, 'h2', false), press(0)]],
    ['two helpers off after the item passed', 10, [press(0), flip(4, 'h1', false), flip(4, 'h2', false)]],
    ['one helper off after the item passed', 10, [press(0), flip(4, 'h1', false)]],
    ['no helper off', 10, [press(0)]],
  ],
  'ladder-10': [['pressed, power left on', 10, [press(0)]]],
  'ladder-11': [['pressed, heater left off', 10, [press(0)]]],
  'ladder-12': [['one pod only', 10, [pod(0)]]],
  'ladder-13': [['machine-1 back on before it is not ready', 20, [flip(1, 'up1', false), flip(2, 'up1', true)]]],
  'ladder-14': [['machine-1 back on in time', 20, [flip(1, 'up1', false), flip(2, 'up1', true)]]],
  'ladder-15': [
    ['machine-1 back on in time', 20, [flip(1, 'up1', false), flip(2, 'up1', true)]],
    ['machine-1 off only: the pods spread to machine-2 and machine-3', 20, [flip(1, 'up1', false)]],
    ['machine-3 off once db has left', 20, [flip(1, 'up1', false), flip(6, 'up3', false)]],
  ],
  'ladder-16': [['machine-1 back on in time', 20, [flip(1, 'up1', false), flip(2, 'up1', true)]]],
  'ladder-17': [
    ['machine-1 left off: prometheus-0 stays Terminating', 30, [flip(1, 'up1', false)]],
    ['machine-1 back on in time: it never left', 20, [flip(1, 'up1', false), flip(2, 'up1', true)]],
  ],
  'ladder-18': [
    ['one machine off only: quorum holds, pods move', 20, [flip(1, 'up1', false)]],
    ['two machines off at once: nothing ever moves', 20, [flip(1, 'up1', false), flip(1, 'up2', false)]],
  ],
  'ladder-19': [
    ['machine-1 back on before 50 s', 20, [flip(1, 'up1', false), flip(4, 'up1', true)]],
    ['looked before the pods moved', 9, [flip(1, 'up1', false)]],
  ],
  'ladder-20': [
    ['machine-1 back on during the toleration', 60, [flip(1, 'up1', false), flip(15, 'up1', true)]],
    ['looked when it was not ready, before the toleration ended', 30, [flip(1, 'up1', false)]],
  ],
  'ladder-21': [
    ['worker-4 off only', 60, [flip(1, 'up4', false)]],
    [
      'worker-4 off at 1, control-3 only at 45: the pods had already moved',
      60,
      [flip(1, 'up4', false), flip(45, 'up3', false)],
    ],
    [
      'worker-4 and two control planes off: no quorum, nothing moves',
      60,
      [flip(1, 'up4', false), flip(1, 'up3', false), flip(1, 'up2', false)],
    ],
  ],
  'ladder-22': [
    ['node-1 back on before the toleration ends', 60, [flip(1, 'up-n1', false), flip(10, 'up-n1', true)]],
    ['looked before the eviction', 37, [flip(1, 'up-n1', false)]],
  ],
  'ladder-23': [
    ['app off 2 ticks, back on: the rule never holds', 20, [flip(1, 'app-up', false), flip(3, 'app-up', true)]],
  ],
  'ladder-24': [
    ['disk off only: the warning is dropped at null', 20, [flip(1, 'disk-up', false)]],
    ['both facts off', 20, [flip(1, 'app-up', false), flip(1, 'disk-up', false)]],
  ],
  'ladder-25': [
    ['app left off: the alert is stuck', 25, [flip(1, 'app-up', false)]],
    ['app back on after the run ended', 25, [flip(1, 'app-up', false), flip(16, 'app-up', true)]],
    ['app back on too soon: no alert at all', 25, [flip(1, 'app-up', false), flip(3, 'app-up', true)]],
  ],
  'ladder-26': [
    ['auth off and left off: the alert never resolves', 40, [flip(1, 'ac-up', false)]],
    ['nothing turned off: no alert', 40, []],
  ],
};

describe('ladder', () => {
  test('only ladder-1 auto-plays (watch): ladder-6 says "watch" but keeps the paused batch', () => {
    expect(LADDER.filter((s) => s.watch).map((s) => s.id)).toEqual(['ladder-1']);
  });
  test('ladder-11 passes with the heater on, off, on: measured from the last on', () => {
    const s = LADDER[10];
    const [world, log] = run(s.world, 12, [
      flip(0, 'heater', true),
      flip(1, 'heater', false),
      flip(2, 'heater', true),
      press(0),
    ]);
    expect(s.check(world, log)).toBe(true);
  });
  test('one story per step, in order', () => {
    expect(stories.map((s) => s.preset)).toEqual(LADDER.map((s) => s.id));
  });
  test('every step has a near miss', () => {
    expect(LADDER.filter((s) => !NEAR[s.id]?.length).map((s) => s.id)).toEqual([]);
  });
  test("a step's choices hold their answer", () => {
    for (const s of LADDER) if (s.choices) expect(s.choices.options).toContain(s.choices.answer);
  });
  test('a step with a question says to answer it: Done needs the answer too', () => {
    expect(LADDER.filter((s) => s.choices && !/answer the question/.test(s.task)).map((s) => s.id)).toEqual([]);
  });
  for (const [i, s] of LADDER.entries()) {
    test(`${s.id} ${s.title}: parses, unsolved at the start`, () => {
      expect(parseWorld(s.world)).toMatchObject({ ok: true });
      expect(s.check(s.world, [])).toBe(false);
    });
    for (const [name, ticks, presses] of NEAR[s.id] ?? []) {
      test(`${s.id} near miss: ${name}`, () => {
        const [world, log] = run(s.world, ticks, presses);
        expect(s.check(world, log)).toBe(false);
      });
    }
    test(`${s.id} story: ${stories[i]?.row}`, () => {
      const story = stories[i];
      let world = s.world;
      const log: WorldEvent[] = [];
      const why: Record<string, Record<string, string[]>> = {};
      for (let t = 0; t < story.ticks; t++) {
        const r = step(
          world,
          story.presses.filter((p) => p.at === t).map(({ at, ...wish }) => wish),
        );
        world = r.world;
        log.push(...r.events);
        for (const subject of Object.keys(story.why?.[world.tick] ?? {})) {
          why[world.tick] = { ...why[world.tick], [subject]: whyChain(world, log, subject).map((w) => w.line) };
        }
      }
      expect(log.map(eventLine)).toEqual(story.events);
      expect(why).toEqual(story.why ?? {});
      expect(s.check(world, log)).toBe(true);
    });
  }
});
