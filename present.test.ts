// The presenter (present.ts): what the owner sees, per tick, asserted in the words on screen. The
// snapshots replay the fleet-loop story files (scenarios/fleet-loop/) and read `present()` at a tick:
// the status line, each node that is not idle (the sandbox theme's glyph, id, state, count) and each press button (its
// label; why it is not armed; ▶ when its item waits for you). The toys check the status line, the tokens,
// the node states and the drain arcs tick by tick.

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LADDER_PRESETS } from './ladder';
import {
  amberOf,
  drawItems,
  nodeStates,
  play,
  present,
  type Scenario,
  SLOTS,
  slotOf,
  statusText,
  type ViewModel,
  waitFill,
  whyCard,
} from './present';
import { SANDBOX_THEME } from './theme';
import { type Item, OWNER, parseWorld, step, type Wish, type WorldEvent, type WorldShape } from './world';
import { CLUSTER, DEPLOY, FLEET_LOOP, ONE_ITEM, QUEUE, RELAY_CHAIN, SERVICES, TWO_KEY_DOOR } from './worlds';

const scenario = (name: string): Scenario =>
  JSON.parse(readFileSync(join(import.meta.dir, 'scenarios', 'fleet-loop', `${name}.json`), 'utf8'));

/** The view model at tick t of a scenario, with this run's events up to t. */
function vmAt(name: string, t: number, clock: { frac: number; focus?: string } = { frac: 0 }): ViewModel {
  const r = play(scenario(name));
  return present(r.worlds[t], r.logs.slice(0, t).flat(), clock);
}

const snap = (vm: ViewModel) => ({
  status: vm.status,
  nodes: vm.nodes
    .filter((n) => n.state !== 'idle' || n.count)
    .map((n) =>
      `${SANDBOX_THEME.nodeState[n.state].glyph ?? ''} ${n.id} ${n.state}${n.count ? ` ${n.count}` : ''}`.trim(),
    ),
  buttons: vm.buttons.map((b) => `${b.label}${b.armed ? '' : ` (${b.why})`}${b.turn ? ' ▶' : ''}`),
});
const snapAt = (name: string) => (t: number) => snap(vmAt(name, t));

describe('presenter snapshots, fleet loop', () => {
  test('01-press-101', () => {
    const at = snapAt('01-press-101');
    expect(at(0)).toEqual({
      status: 'no item yet · press session writes the issue',
      nodes: ['canMerge idle 0/2'],
      buttons: [
        'press session writes the issue',
        'press verdict MERGE (nothing is at PR open)',
        'press verdict FIX (nothing is at PR open)',
      ],
    });
    expect(at(3)).toEqual({
      status: '#101 in doubt (reviewer) (2 of 2)',
      nodes: ['⧗ doubt waiting 2/2', 'canMerge idle 0/2'],
      buttons: [
        'press session writes the issue',
        'press verdict MERGE (nothing is at PR open)',
        'press verdict FIX (nothing is at PR open)',
      ],
    });
    expect(at(7)).toEqual({
      status: '#101 in worker builds (2 of 4)',
      nodes: ['⧗ build waiting 2/4', 'canMerge idle 0/2'],
      buttons: [
        'press session writes the issue',
        'press verdict MERGE (nothing is at PR open)',
        'press verdict FIX (nothing is at PR open)',
      ],
    });
    expect(at(11)).toEqual({
      status: 'waiting for you at PR open · Your turn: fix it, or accept it? (#101)',
      nodes: ['▶ pr yourTurn', '⧗ ci waiting 1/4', 'canMerge idle 0/2'],
      buttons: ['press session writes the issue', 'press verdict MERGE #101 ▶', 'press verdict FIX #101 ▶'],
    });
    expect(at(14)).toEqual({
      status: 'waiting for you at PR open · Your turn: fix it, or accept it? (#101)',
      nodes: ['▶ pr yourTurn', '⧗ ci waiting 4/4', 'canMerge idle 0/2'],
      buttons: ['press session writes the issue', 'press verdict MERGE #101 ▶', 'press verdict FIX #101 ▶'],
    });
    expect(at(15)).toEqual({
      status: 'waiting for you at PR open · Your turn: fix it, or accept it? (#101)',
      nodes: ['▶ pr yourTurn', '◆ ci held', 'canMerge idle 0/2'],
      buttons: ['press session writes the issue', 'press verdict MERGE #101 ▶', 'press verdict FIX #101 ▶'],
    });
    expect(at(16)).toEqual({
      status: 'waiting for you at PR open · Your turn: fix it, or accept it? (#101)',
      nodes: ['▶ pr yourTurn', '◆ ci held', '◆ cig held', 'canMerge idle 1/2'],
      buttons: ['press session writes the issue', 'press verdict MERGE #101 ▶', 'press verdict FIX #101 ▶'],
    });
  });

  test('02-merge-at-11', () => {
    const at = snapAt('02-merge-at-11');
    expect(at(13)).toEqual({
      status: 'CI 3 of 4 ticks',
      nodes: ['⧗ ci waiting 3/4', '◆ approved held', 'canMerge idle 1/2'],
      buttons: ['press session writes the issue', 'press verdict MERGE #101', 'press verdict FIX #101'],
    });
    expect(at(19)).toEqual({
      status: '#101 reached merged ✓',
      nodes: ['✓ merged win', 'canMerge idle 0/2'],
      buttons: [
        'press session writes the issue',
        'press verdict MERGE (nothing is at PR open)',
        'press verdict FIX (nothing is at PR open)',
      ],
    });
  });

  test('10-third-fix', () => {
    const at = snapAt('10-third-fix');
    expect(at(13)).toEqual({
      status: '#101 is now @2',
      nodes: ['canMerge idle 0/2'],
      buttons: [
        'press session writes the issue',
        'press verdict MERGE (nothing is at PR open)',
        'press verdict FIX (nothing is at PR open)',
      ],
    });
    expect(at(39)).toEqual({
      status: '#101 in sent back to fix (2 of 2)',
      nodes: ['⧗ back waiting 2/2', 'canMerge idle 0/2', '◆ third held 3/3'],
      buttons: [
        'press session writes the issue',
        'press verdict MERGE (nothing is at PR open)',
        'press verdict FIX (nothing is at PR open)',
      ],
    });
    expect(at(40)).toEqual({
      status: '#101 moving sent back to fix → stuck — the owner must look',
      nodes: ['canMerge idle 0/2', '◆ third held 3/3'],
      buttons: [
        'press session writes the issue',
        'press verdict MERGE (nothing is at PR open)',
        'press verdict FIX (nothing is at PR open)',
      ],
    });
    expect(at(41)).toEqual({
      status: '#101 reached stuck — the owner must look ✕',
      nodes: ['✕ stuck fail', 'canMerge idle 0/2', 'third idle 3/3'],
      buttons: [
        'press session writes the issue',
        'press verdict MERGE (nothing is at PR open)',
        'press verdict FIX (nothing is at PR open)',
      ],
    });
  });

  test('11-two-issues', () => {
    const at = snapAt('11-two-issues');
    expect(at(12)).toEqual({
      // #101's FIX went on this tick: it leaves at 13 (it is not resting, B3).
      status:
        'waiting for you at PR open · Your turn: fix it, or accept it? (#102); #101 may leave PR open next tick: verdict FIX is on',
      nodes: ['▶ pr yourTurn', '⧗ ci waiting 2/4', '◆ fix held', 'canMerge idle 0/2'],
      buttons: ['press session writes the issue', 'press verdict MERGE #102 ▶', 'press verdict FIX #102 ▶'],
    });
    expect(at(13)).toEqual({
      status: '#101 is now @2',
      nodes: ['⧗ ci waiting 2/4', '◆ merge held', 'canMerge idle 0/2'],
      buttons: ['press session writes the issue', 'press verdict MERGE #102', 'press verdict FIX #102'],
    });
    expect(at(20)).toEqual({
      status: '#102 reached merged ✓; #101 in worker builds (3 of 4)',
      nodes: ['⧗ build waiting 3/4', '✓ merged win', 'canMerge idle 0/2', 'third idle 1/3'],
      buttons: [
        'press session writes the issue',
        'press verdict MERGE (nothing is at PR open)',
        'press verdict FIX (nothing is at PR open)',
      ],
    });
  });

  test('12-which-one', () => {
    const at = snapAt('12-which-one');
    expect(at(12)).toEqual({
      status: 'waiting for you at PR open · Your turn: fix it, or accept it? (#101, #102)',
      nodes: ['▶ pr yourTurn', '⧗ ci waiting 2/4', 'canMerge idle 0/2'],
      buttons: ['press session writes the issue', 'press verdict MERGE #101 ▶', 'press verdict FIX #101 ▶'],
    });
    expect(at(13)).toEqual({
      status: 'verdict MERGE refused: which one: #101 or #102?',
      nodes: ['▶ pr yourTurn', '⧗ ci waiting 3/4', 'canMerge idle 0/2'],
      buttons: ['press session writes the issue', 'press verdict MERGE #101 ▶', 'press verdict FIX #101 ▶'],
    });
  });
});

describe('the list twin', () => {
  test('one caption per node in reading order: flow order from the source, then the rest', () => {
    expect(vmAt('01-press-101', 11).nodes.map((n) => n.caption)).toEqual([
      'session writes the issue: idle',
      'doubt (reviewer): idle',
      'core starts a worker: idle',
      'worker builds: idle',
      'PR open: your turn #101',
      'merged: idle',
      'sent back to fix: idle',
      'stuck — the owner must look: idle',
      'session: presses session writes the issue',
      'you (the reviewer): presses verdict MERGE or verdict FIX',
      'CI: waiting, 1 of 4',
      'CI green: idle',
      'verdict MERGE: idle',
      'verdict FIX: idle',
      'review OK: idle',
      'green and OK: 0 of 2 (needs 2)',
      'fix rounds: idle',
    ]);
  });

  test('captions name the keys, the count and what an item waits for', () => {
    const captions = (name: string, t: number) => vmAt(name, t).nodes.map((n) => n.caption);
    // R15: held only by terms that are normally false, #101 rests; a gate counts its inputs and says what it needs.
    expect(captions('02-merge-at-11', 13)).toContain('PR open: at rest #101');
    expect(captions('02-merge-at-11', 13)).toContain('green and OK: 1 of 2 (needs 2)');
    expect(captions('02-merge-at-11', 13)).toContain('review OK: on #101');
    expect(captions('11-two-issues', 20)).toContain('worker builds: waiting #101@2, 3 of 4');
    expect(captions('11-two-issues', 20)).toContain('merged: done #102');
    expect(captions('11-two-issues', 20)).toContain('fix rounds: 1 of 3');
    expect(captions('10-third-fix', 39)).toContain('fix rounds: on #101@4, 3 of 3');
    expect(captions('10-third-fix', 41)).toContain('stuck — the owner must look: failed #101@4');
    expect(captions('12-which-one', 12)).toContain('PR open: your turn #101 #102');
  });
});

describe('tokens, focus and link order', () => {
  test('a token is mid-link at frac 0.5; two items parked at one node stack 0 and 1; slot is identity', () => {
    expect(vmAt('01-press-101', 1, { frac: 0.5 }).items).toEqual([
      { key: '101@1', chip: '#101', slot: 2, link: 'issue>doubt', u: 0.5, parked: false, focused: false },
    ]);
    expect(vmAt('12-which-one', 12).items).toEqual([
      { key: '101@1', chip: '#101', slot: 2, node: 'pr', u: 0, parked: true, focused: false },
      { key: '102@1', chip: '#102', slot: 3, node: 'pr', u: 0, stack: 1, parked: true, focused: false },
    ]);
  });

  test('a focused item is the one a gated press acts on', () => {
    const vm = vmAt('12-which-one', 12, { frac: 0, focus: '102' });
    expect(vm.items.map((i) => i.focused)).toEqual([false, true]);
    expect(vm.buttons.map((b) => b.label)).toEqual([
      'press session writes the issue',
      'press verdict MERGE #102',
      'press verdict FIX #102',
    ]);
    expect(vm.buttons[1].wish).toEqual({ target: 'merge', actor: 'you', key: '102@1' });
  });

  test('a focus on an item that does not wait there acts like no focus: on the first item that waits for you', () => {
    const r = play({
      preset: 'fleet-loop',
      ticks: 13,
      presses: [
        { at: 0, target: 'issue', actor: 'session', key: '101' },
        { at: 1, target: 'issue', actor: 'session', key: '102' },
        { at: 12, target: 'merge', actor: 'you', key: '101@1' },
      ],
    });
    const labels = (focus?: string): string[] =>
      present(r.worlds[13], r.logs.flat(), { frac: 0, focus }).buttons.map((b) => `${b.label}${b.turn ? ' ▶' : ''}`);
    expect(labels()).toEqual([
      'press session writes the issue',
      'press verdict MERGE #102 ▶',
      'press verdict FIX #102 ▶',
    ]);
    expect(labels('999')).toEqual(labels());
  });

  test('guarded out-flows are numbered in try order only where two or more are guarded', () => {
    expect(vmAt('01-press-101', 0).order).toEqual({ 'pr>merged': 1, 'pr>back': 2 });
    expect(present(DEPLOY, [], { frac: 0 }).order).toEqual({});
  });

  test('the mode value passes through; play by default', () => {
    expect(present(FLEET_LOOP, [], { frac: 0 }).mode).toBe('play');
    expect(present(FLEET_LOOP, [], { frac: 0, mode: 'build' }).mode).toBe('build');
  });
});

describe('determinism', () => {
  test('pure: the same input gives the same view model, whatever the order of the items; the input is not changed', () => {
    const r = play(scenario('11-two-issues'));
    for (const t of [3, 11, 12, 16]) {
      const log = r.logs.slice(0, t).flat();
      const before = JSON.stringify(r.worlds[t]);
      const a = present(r.worlds[t], log, { frac: 0.25 });
      const reversed = { ...r.worlds[t], items: [...r.worlds[t].items].reverse() };
      expect(present(reversed, log, { frac: 0.25 })).toEqual(a);
      expect(JSON.stringify(r.worlds[t])).toBe(before);
    }
  });

  test('an armed button is always granted, a button that is not armed always refused (seeded random runs)', () => {
    let seed = 7;
    const rand = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (const start of [FLEET_LOOP, DEPLOY]) {
      // 8 seeded runs of 60 ticks a preset: each run is 60 full present() calls, so more only slows the suite.
      for (let run = 0; run < 8; run++) {
        let world: WorldShape = start;
        const log: WorldEvent[] = [];
        for (let t = 0; t < 60; t++) {
          const vm = present(world, log, { frac: 0 });
          const sent: { wish: Wish; armed: boolean }[] = [];
          for (const b of vm.buttons) if (rand(4) === 0) sent.push({ wish: b.wish, armed: b.armed });
          const r = step(
            world,
            sent.map((s) => s.wish),
          );
          for (const s of sent) {
            const refused = r.events.some((e) => e.t === 'refused' && e.wish === s.wish);
            expect(refused).toBe(!s.armed);
          }
          world = r.world;
          log.push(...r.events);
        }
      }
    }
  });
});

describe('prompt', () => {
  test('a prompt is text on a wish link authority; anything else is refused', () => {
    expect(FLEET_LOOP.nodes.find((n) => n.id === 'pr')?.prompt).toBe('Your turn: fix it, or accept it?');
    expect(parseWorld(FLEET_LOOP).ok).toBe(true);
    const on = (id: string, prompt: unknown) =>
      parseWorld({ ...FLEET_LOOP, nodes: FLEET_LOOP.nodes.map((n) => (n.id === id ? { ...n, prompt } : n)) });
    expect(on('core', 'hi')).toEqual({
      ok: false,
      errors: ['node core: prompt is text, on a node a wish link names as its authority'],
    });
    expect(on('pr', 3)).toEqual({
      ok: false,
      errors: ['node pr: prompt is text, on a node a wish link names as its authority'],
    });
  });
});

/** Runs a world; `presses[t]` are the wishes made during tick t. */
function run(world: WorldShape, presses: Record<number, Wish[]>, ticks: number) {
  const worlds = [world];
  const events: WorldEvent[][] = [];
  for (let t = 0; t < ticks; t++) {
    const r = step(worlds[t], presses[t] ?? []);
    worlds.push(r.world);
    events.push(r.events);
  }
  return { worlds, events, log: events.flat() };
}
const PRESS: Wish = { target: 'src', actor: 'you' };

describe('the toys, tick by tick', () => {
  test('one-item: the status line, the token mid-link, the node states', () => {
    const { worlds, log } = run(ONE_ITEM, { 0: [PRESS] }, 5);
    expect(worlds.map((w) => statusText(w))).toEqual([
      'no item yet · press source',
      '#1 moving source → a',
      '#1 moving a → b',
      '#1 moving b → done',
      '#1 reached done ✓',
      '#1 reached done ✓',
    ]);
    expect(drawItems(worlds[1], 0.5)).toEqual([{ key: '1@1', chip: '#1', slot: 1, link: 'src>a', u: 0.5 }]);
    expect(drawItems(worlds[2], 0)).toEqual([{ key: '1@1', chip: '#1', slot: 1, link: 'a>b', u: 0 }]);
    expect(drawItems(worlds[4], 0.5)).toEqual([{ key: '1@1', chip: '#1', slot: 1, node: 'done', u: 0, ending: 'win' }]);
    const at = (t: number) =>
      nodeStates(
        worlds[t],
        log.filter((e) => e.tick <= t),
      );
    expect(at(0)).toEqual({ you: 'idle', src: 'idle', a: 'idle', b: 'idle', done: 'idle' });
    // No `passed` and no `here`: the token shows where an item is and has been.
    expect(at(2)).toEqual({ you: 'idle', src: 'idle', a: 'idle', b: 'idle', done: 'idle' });
    expect(at(4)).toEqual({ you: 'idle', src: 'idle', a: 'idle', b: 'idle', done: 'win' });
  });

  test('an ending is named in its own tick beside the live item; the last ending shows once every item has ended', () => {
    const { worlds } = run(ONE_ITEM, { 0: [PRESS], 3: [PRESS] }, 8);
    expect(worlds.slice(4).map((w) => statusText(w))).toEqual([
      '#1 reached done ✓; #2 moving source → a',
      '#2 moving a → b',
      '#2 moving b → done',
      '#2 reached done ✓',
      '#2 reached done ✓',
    ]);
  });

  test('no way out rests while the way in would take it (R15); fail on a fail outcome', () => {
    const w = structuredClone(ONE_ITEM);
    w.nodes = w.nodes.map((n) => (n.id === 'done' ? { ...n, outcome: 'fail' as const } : n));
    // A flow leaves b, but only for the items of another source (R11): #1 has no way out, as a pinned pod on a
    // ready machine. Its way in (a>b, unguarded) would still take it: it rests (once shut, it is stuck: ladder 14
    // below).
    w.links = w.links.map((l) => (l.id === 'b>done' ? { ...l, from: 'elsewhere' } : l));
    const pinned = run(w, { 0: [PRESS] }, 4);
    expect(amberOf(pinned.worlds[4], pinned.worlds[4].items[0])).toEqual([]);
    expect(nodeStates(pinned.worlds[4], pinned.log).b).toBe('idle');
    expect(whyCard(pinned.worlds[4], pinned.log, '1').lines[0]).toBe('#1 rests at b since tick 3');
    // No flow leaves b at all: b is where #1 stays, as a pod on a machine. It rests, and the line names it.
    w.links = ONE_ITEM.links.filter((l) => l.id !== 'b>done');
    const end = run(w, { 0: [PRESS] }, 4);
    expect(amberOf(end.worlds[4], end.worlds[4].items[0])).toEqual([]);
    expect(nodeStates(end.worlds[4], end.log).b).toBe('idle');
    expect(statusText(end.worlds[4], end.events[3])).toBe('#1 rests at b');
    expect(whyCard(end.worlds[4], end.log, '1').lines[0]).toBe('#1 rests at b since tick 3');
    w.links = ONE_ITEM.links;
    const failed = run(w, { 0: [PRESS] }, 4);
    expect(nodeStates(failed.worlds[4], failed.log).done).toBe('fail');
    expect(statusText(failed.worlds[4])).toBe('#1 reached done ✕');
  });

  test('claims only: the relay steps one a tick; the door opens and stays open', () => {
    const relay = run(RELAY_CHAIN, { 0: [{ target: 'a', actor: 'you' }] }, 6);
    expect(relay.worlds.map((w) => statusText(w))).toEqual([
      'nothing on · press button',
      'on: button',
      'on: relay 1',
      'on: relay 2',
      'on: relay 3',
      'on: relay 4',
      'nothing on · press button',
    ]);
    const door = run(TWO_KEY_DOOR, { 0: [{ target: 'a', actor: 'you' }], 10: [{ target: 'b', actor: 'you' }] }, 14);
    expect(statusText(door.worlds[2])).toBe('on: latch A');
    expect(statusText(door.worlds[14])).toBe('on: latch A, latch B, AND, door');
  });

  test('queue: room in the Store, the worker timer, node states and the drain arc', () => {
    const jobs = ['j1', 'j2', 'j3'].map((key) => ({ target: 'src', actor: 'you', key }));
    const { worlds, events, log } = run(QUEUE, { 0: jobs }, 12);
    expect(worlds.map((w, t) => statusText(w, t > 0 ? events[t - 1] : []))).toEqual([
      'no item yet · press job',
      '#j1 moving job → queue; #j2 waits at job until there is room in queue; +1 more',
      '#j1 moving queue → worker; #j2 waits at job until there is room in queue; +1 more',
      '#j1 in worker (1 of 3); #j2 moving job → queue; +1 more',
      '#j2 moving queue → worker; #j1 in worker (2 of 3); +1 more',
      '#j2 in worker (1 of 3); #j3 moving job → queue; +1 more',
      '#j1 moving worker → done; #j3 moving queue → worker; +1 more',
      '#j1 reached done ✓; #j3 in worker (1 of 3); +1 more',
      '#j2 moving worker → done; #j3 in worker (2 of 3)',
      '#j2 reached done ✓; #j3 in worker (3 of 3)',
      '#j3 moving worker → done',
      '#j3 reached done ✓',
      '#j3 reached done ✓',
    ]);
    const states = worlds.map((w, t) =>
      Object.entries(
        nodeStates(
          w,
          log.filter((e) => e.tick <= t),
        ),
      )
        .filter(([, v]) => v !== 'idle')
        .map(([k, v]) => `${k} ${v}`)
        .join(', '),
    );
    expect(states).toEqual([
      '',
      'src waiting',
      'src waiting',
      'src waiting, work waiting',
      'src waiting, work waiting',
      'work waiting',
      'work waiting',
      'work waiting, done win',
      'work waiting, done win',
      'work waiting, done win',
      'done win',
      'done win',
      'done win',
    ]);
    expect(worlds.map((w) => waitFill(w))).toEqual([
      {},
      {},
      {},
      { work: 1 / 3 },
      { work: 2 / 3 },
      { work: 1 },
      { work: 2 / 3 },
      { work: 1 },
      { work: 2 / 3 },
      { work: 1 },
      {},
      {},
      {},
    ]);
  });
});

describe('the display (PR 6)', () => {
  const cluster = (ticks: number) =>
    play({ preset: 'cluster', ticks, presses: [{ at: 0, target: 'up-n1', actor: OWNER, set: false }] });
  const at = (r: ReturnType<typeof play>, t: number) => present(r.worlds[t], r.logs.slice(0, t).flat(), { frac: 0 });

  test('resting is not waiting (R15): a healthy cluster at tick 0 shows no amber and no waits', () => {
    const vm = present(CLUSTER, [], { frac: 0 });
    expect(vm.nodes.filter((n) => n.state === 'waiting' || n.state === 'yourTurn')).toEqual([]);
    // The switches start on (R4b): a healthy cluster's facts hold as at the start, so the line names none of them.
    expect(vm.status).toBe('all as at start');
    for (const i of CLUSTER.items) expect(amberOf(CLUSTER, i)).toEqual([]);
  });

  test('a guard that is normally true and fell makes its item amber', () => {
    const r = cluster(40);
    const w = r.worlds[40];
    const prom = w.items.find((i) => i.subject === 'prometheus-0');
    expect(prom?.at).toBe('term-n1');
    expect(amberOf(w, prom as NonNullable<typeof prom>)).toEqual([{ t: 'term', node: 'notready-n1', not: true }]);
    expect(nodeStates(w, r.logs.flat())['term-n1']).toBe('waiting');
    expect(at(r, 40).status).toContain('waits at pinned pod stuck Terminating on node-1 until');
  });

  test('B3: an item behind a gate that is already opening waits; it never reads "nothing waits"', () => {
    // fleet-loop: MERGE during 14 is granted at 15, review OK at 16, green and OK at 17, the PR leaves at 18.
    const f = play({
      preset: 'fleet-loop',
      ticks: 18,
      presses: [
        { at: 0, target: 'issue', actor: 'session' },
        { at: 14, target: 'merge', actor: 'you' },
      ],
    });
    expect([15, 16, 17].map((t) => at(f, t).status)).toEqual([
      '#1 waits at PR open until green and OK is on or verdict FIX is on',
      '#1 waits at PR open until green and OK is on or verdict FIX is on',
      '#1 may leave PR open next tick: green and OK is on',
    ]);
    for (const t of [15, 16, 17]) expect(at(f, t).nodes.find((n) => n.id === 'pr')?.state).toBe('waiting');
    // cluster: the toleration runs out at 36 and the pods leave node-1 at 37.
    const c = cluster(37);
    expect(at(c, 36).status).toBe(
      '#game may leave node-1 next tick: node-1 toleration over (300 s) is on; #grafana may leave node-1 next tick: node-1 toleration over (300 s) is on; +1 more',
    );
    expect(at(c, 36).nodes.find((n) => n.id === 'node:node-1')?.state).toBe('waiting');
  });

  test('B3: while a timer counts the items rest and the status names the timer; a healthy node stays idle', () => {
    const c = cluster(36);
    expect(at(c, 20).status).toBe('node-1 toleration over (300 s) 15 of 30 ticks');
    expect(at(c, 20).nodes.find((n) => n.id === 'node:node-1')?.state).toBe('idle');
    // node-2's pod stays at rest though quorum's inputs changed (quorum itself holds, as in the baseline).
    const w = c.worlds[36];
    expect(amberOf(w, w.items.find((i) => i.subject === 'auth') as (typeof w.items)[number])).toEqual([]);
    // A PR before CI rests behind green and OK (it is your turn, not a wait).
    const f = play({ preset: 'fleet-loop', ticks: 12, presses: [{ at: 0, target: 'issue', actor: 'session' }] });
    const pr = f.worlds[12].items[0];
    expect(amberOf(f.worlds[12], pr)).toEqual([]);
  });

  test('identity: slot is slotOf(subject), 0..SLOTS-1, the same for every version; stack orders a node', () => {
    expect(SLOTS).toBe(4);
    expect(['101', '101@1', '101@7'].map(slotOf)).toEqual([2, 2, 2]);
    for (const s of ['game', 'grafana', 'prometheus-0', 'auth', 'bridge', '', 'x'.repeat(200)]) {
      expect(slotOf(s)).toBeGreaterThanOrEqual(0);
      expect(slotOf(s)).toBeLessThan(SLOTS);
    }
    const items = drawItems(CLUSTER, 0);
    for (const d of items) expect(d.slot).toBe(slotOf(d.key));
    // B1: node-1's three pods in Route's order, stacked 0, 1, 2 on their node.
    expect(items.filter((d) => d.node === 'node:node-1').map((d) => [d.chip, d.stack ?? 0])).toEqual([
      ['#game', 0],
      ['#grafana', 1],
      ['#prometheus-0', 2],
    ]);
  });

  test('a counting gate: any and all show the live count and what they need', () => {
    const byId = (vm: ViewModel) => Object.fromEntries(vm.nodes.map((n) => [n.id, n]));
    expect(byId(present(CLUSTER, [], { frac: 0 })).quorum).toMatchObject({ count: '3/3', need: '≥2' });
    const services = byId(present(SERVICES, [], { frac: 0 }));
    expect(services.llm).toMatchObject({ count: '2/2', need: '≥1' });
    expect(services.fleet).toMatchObject({ count: '2/2', need: '≥2' });
    expect(byId(at(cluster(3), 3)).quorum).toMatchObject({ count: '2/3', need: '≥2' });
  });

  test('a gate names its inputs and how many it needs, so a projector never reads the links', () => {
    const byId = (vm: ViewModel) => Object.fromEntries(vm.nodes.map((n) => [n.id, n]));
    const r = play({
      preset: 'services',
      ticks: 4,
      presses: [
        { at: 0, target: 'gwa-up', actor: OWNER, set: false },
        { at: 0, target: 'gwb-up', actor: OWNER, set: false },
      ],
    });
    const fleet = byId(at(r, 4)).fleet;
    expect(fleet).toMatchObject({ count: '1/2', needs: 2 });
    expect(fleet.inputs).toEqual([
      { id: 'ac-down', link: 'ac-down~fleet', label: 'auth down (logins fail)', on: false, not: true },
      { id: 'llm', link: 'llm~fleet', label: 'model-gateway up (1 of 2 replicas)', on: false, not: false },
    ]);
    expect(byId(at(cluster(3), 3)).quorum.inputs?.map((i) => [i.id, i.on])).toEqual([
      ['up-n1', false],
      ['up-n2', true],
      ['up-n3', true],
    ]);
    // Not a gate: no inputs.
    expect(byId(present(SERVICES, [], { frac: 0 }))['ac-rule'].inputs).toBeUndefined();
  });

  test('a clock says it pulses, with its period and next pulse, never idle between pulses', () => {
    const r = play({ preset: 'services', ticks: 31, presses: [] });
    const wd = (t: number) =>
      present(r.worlds[t], r.logs.slice(0, t).flat(), { frac: 0 }).nodes.find((n) => n.id === 'wd-rule');
    expect(wd(0)).toMatchObject({ state: 'idle', pulse: { every: 60, next: 30 } });
    expect(wd(0)?.detail).toBe('pulses every 60 ticks, next at tick 30');
    expect(wd(30)).toMatchObject({ state: 'held', pulse: { every: 60, next: 90 } });
    expect(wd(30)?.detail).toBe('on, pulses every 60 ticks, next at tick 90');
    expect(wd(31)?.detail).toBe('pulses every 60 ticks, next at tick 90');
  });

  test('quorum lost: pods on a down machine wait (amber), pods on a ready machine rest', () => {
    // node-1 and node-2 off at 0: quorum lost at 2. With quorum back, node-1 and node-2 go NotReady and
    // their tolerations run out: their pods' eviction opens, so quorum is what holds them (amber). node-3 is up: its
    // eviction never opens, so quorum holds nothing back for bridge (it rests).
    const r = play({
      preset: 'cluster',
      ticks: 8,
      presses: [
        { at: 0, target: 'up-n1', actor: OWNER, set: false },
        { at: 0, target: 'up-n2', actor: OWNER, set: false },
      ],
    });
    const w = r.worlds[8];
    const quorum = [{ t: 'term' as const, node: 'quorum', not: false }];
    for (const s of ['game', 'grafana', 'prometheus-0', 'auth'])
      expect(amberOf(w, w.items.find((i) => i.subject === s) as Item)).toEqual(quorum);
    expect(amberOf(w, w.items.find((i) => i.subject === 'bridge') as Item)).toEqual([]);
    const states = Object.fromEntries(at(r, 8).nodes.map((n) => [n.id, n.state]));
    expect([states['node:node-1'], states['node:node-2'], states['node:node-3']]).toEqual([
      'waiting',
      'waiting',
      'idle',
    ]);
    expect(whyCard(w, r.logs.flat(), 'bridge').lines[0]).toStartWith('#bridge rests at node-3 since tick 0');
    expect(whyCard(w, r.logs.flat(), 'auth').lines[0]).toStartWith('#auth waits at node-2 since tick 0');
  });

  test("statusText ranks the items: the viewer's own first, then the newest change, then the key", () => {
    // The Watchdog fires on its clock; nobody pressed for it. Renamed so its key sorts first.
    const services: WorldShape = {
      ...SERVICES,
      nodes: SERVICES.nodes.map((n) => (n.id === 'src-watchdog' ? { ...n, subject: 'a-watchdog' } : n)),
    };
    const presses = [{ at: 25, target: 'pg-up', actor: OWNER, set: false }];
    let world = services;
    const log: WorldEvent[] = [];
    for (let t = 0; t < 32; t++) {
      const r = step(
        world,
        presses.filter((p) => p.at === t).map(({ at, ...w }) => w),
      );
      world = r.world;
      log.push(...r.events);
    }
    const am = 'Alertmanager (group_wait 30 s) (1 of 3)';
    // Both moved at 31: the alert the owner's switch caused comes first.
    expect(statusText(world, log)).toBe(`#auth-down in ${am}; #a-watchdog in ${am}`);
    // With no log there is no cause of the viewer's, and the same since: by key.
    expect(statusText(world, [])).toBe(`#a-watchdog in ${am}; #auth-down in ${am}`);
  });

  test("statusText reads a Theme's words, as every label does", () => {
    expect(statusText(CLUSTER, [], { quorum: 'the quorum' })).toBe('all as at start');
    // Only the facts that differ from the start: node-1 and node-2 switched off at 1, the quorum lost at 3.
    const lost = play({
      preset: 'cluster',
      ticks: 3,
      presses: ['up-n1', 'up-n2'].map((target) => ({ at: 1, target, actor: OWNER, set: false })),
    });
    const off = 'off: the quorum, node-1 online, node-2 online';
    expect(statusText(lost.worlds[3], lost.logs.flat(), { quorum: 'the quorum' })).toBe(off);
    expect(present(lost.worlds[3], lost.logs.flat(), { frac: 0, words: { quorum: 'the quorum' } }).status).toBe(off);
  });

  test('present computes each fact once and says the same as the parts', () => {
    const r = cluster(40);
    const log = r.logs.flat();
    const vm = present(r.worlds[40], log, { frac: 0 });
    expect(vm.status).toBe(statusText(r.worlds[40], log));
    expect(vm.fill).toEqual(waitFill(r.worlds[40]));
    expect(Object.fromEntries(vm.nodes.map((n) => [n.id, n.state]))).toEqual(nodeStates(r.worlds[40], log));
    expect(present(r.worlds[40], log, { frac: 0 })).toEqual(vm);
  });

  test('the card detail: the caption without its label; one count on a gate; nothing on a switch', () => {
    const byId = Object.fromEntries(present(CLUSTER, [], { frac: 0 }).nodes.map((n) => [n.id, n]));
    for (const n of Object.values(byId)) if (!n.switch) expect(n.caption).toBe(`${n.label}: ${n.detail}`);
    expect(byId.quorum.detail).toBe('on, 3 of 3 (needs 2)');
    expect(byId['up-n1']).toMatchObject({ caption: 'node-1 online: switch on', detail: '' });
  });

  test('the switch: on world state Things only', () => {
    const switches = (w: WorldShape) =>
      present(w, [], { frac: 0 })
        .nodes.filter((n) => n.switch)
        .map((n) => n.id);
    expect(switches(CLUSTER)).toEqual(['up-n1', 'up-n2', 'up-n3', 'up-gpu']);
    expect(switches(SERVICES)).toEqual(['pg-up', 'ac-up', 'gwa-up', 'gwb-up']);
    // cig and approved are an item's state: nothing switches them.
    expect(switches(FLEET_LOOP)).toEqual([]);
    expect(present(cluster(2).worlds[2], [], { frac: 0 }).nodes.find((n) => n.id === 'up-n1')?.switch).toEqual({
      on: false,
    });
  });

  test('the card: a claim that switched through a NOT link says what its input did', () => {
    const presses = [{ at: 1, target: 'up-n1', actor: OWNER, set: false }];
    const c = play({ preset: 'cluster', ticks: 41, presses });
    expect(whyCard(c.worlds[41], c.logs.flat(), { node: 'notready-n1' }).lines).toEqual([
      'node-1 NotReady (50 s) went on at tick 7, because node-1 online went off',
      'node-1 online went off at tick 2: you switched it',
    ]);
    const kw = play({ preset: 'cluster', ticks: 41, presses: [{ ...presses[0], actor: 'kwatch' }] });
    expect(whyCard(kw.worlds[41], kw.logs.flat(), { node: 'up-n1' }).lines).toEqual([
      'node-1 online went off at tick 2: kwatch switched it',
    ]);
    const back = play({ preset: 'cluster', ticks: 44, presses: [...presses, { ...presses[0], at: 41, set: true }] });
    expect(whyCard(back.worlds[44], back.logs.flat(), { node: 'notready-n1' }).lines[0]).toBe(
      'node-1 NotReady (50 s) went off at tick 43, because node-1 online went on',
    );
  });

  test('the card: the why-chain in plain words, and the links it walked', () => {
    const r = play({ preset: 'services', ticks: 16, presses: [{ at: 0, target: 'pg-up', actor: OWNER, set: false }] });
    const card = whyCard(r.worlds[16], r.logs.flat(), 'auth-down');
    expect(card.lines).toEqual([
      '#auth-down waits at notified: chat and the bridge (10 s) since tick 11, until fleet up is on again',
      'fleet up went off at tick 3, because auth down (logins fail) went on',
      'auth down (logins fail) went on at tick 2, because database up went off',
      'database up went off at tick 1: you switched it',
    ]);
    expect(card.links).toEqual(['sent>responder', 'ac-down~fleet', 'pg-up~ac-down']);
    // A Theme's words come first.
    expect(whyCard(r.worlds[16], r.logs.flat(), 'auth-down', { 'pg-up': 'the database' }).lines[3]).toBe(
      'the database went off at tick 1: you switched it',
    );
    const f = play({
      preset: 'fleet-loop',
      ticks: 13,
      presses: [
        { at: 0, target: 'issue', actor: 'session', key: '101' },
        { at: 11, target: 'fix', actor: 'you' },
      ],
    });
    const lines = whyCard(f.worlds[13], f.logs.flat(), '101').lines;
    expect(lines[0]).toBe(
      '#101 is on the way from PR open to sent back to fix since tick 13: let through because verdict FIX was on; an earlier way was shut because green and OK was off',
    );
    expect(lines[1]).toBe('verdict FIX went on at tick 12: you (the reviewer) pressed it');
    // An owner ref is a switch only on a state; on a press it is a press.
    const asOwner = f.logs
      .flat()
      .map((e) =>
        e.t === 'claim' ? { ...e, by: e.by.map((b) => (b.node === 'you' ? { ...b, node: OWNER } : b)) } : e,
      );
    expect(whyCard(f.worlds[13], asOwner, '101').lines[1]).toBe('verdict FIX went on at tick 12: you pressed it');
    // No ids, no `not x`, no `@tick`.
    for (const l of lines) expect(l).not.toMatch(/canMerge|\bnot \w|@\d/);
  });
});

describe('the status line agrees with amberOf (play test round 3)', () => {
  const owner = (target: string, set?: boolean): Wish => ({ target, actor: OWNER, ...(set !== undefined && { set }) });

  test('ladder 2: an item held at a shut gate is named where it rests, never "nothing waits"', () => {
    const r = run(LADDER_PRESETS['ladder-2'], { 0: [owner('start')], 4: [owner('gate', true)] }, 6);
    const line = (t: number) => statusText(r.worlds[t], r.events.slice(0, t).flat());
    expect([2, 3, 4, 5].map(line)).toEqual([
      '#1 rests at B until gate open is on',
      '#1 rests at B until gate open is on',
      '#1 rests at B until gate open is on',
      '#1 may leave B next tick: gate open is on',
    ]);
    // The line, the node state and the card read one rule: amberOf.
    expect(nodeStates(r.worlds[3], r.log).b).toBe('idle');
    expect(whyCard(r.worlds[3], r.log, '1').lines[0]).toBe('#1 rests at B since tick 2, until gate open is on');
  });

  test('ladder 14: pods on a ready machine no flow leaves rest there, with the facts that moved them', () => {
    const r = run(LADDER_PRESETS['ladder-14'], { 0: [owner('up1', false)] }, 8);
    const w = r.worlds[8];
    expect(statusText(w, r.log)).toBe(
      '#db rests at machine-2; #web rests at machine-2 · on: machine-1 not ready · off: machine-1 online',
    );
    expect(nodeStates(w, r.log).m2).toBe('idle');
    for (const i of w.items) expect(amberOf(w, i)).toEqual([]);
    expect(whyCard(w, r.log, 'web').lines[0]).toBe('#web rests at machine-2 since tick 7');
    // At the start only the facts that differ are named: none.
    expect(statusText(r.worlds[0])).toBe('all as at start');
  });

  test('ladder 14: once the way in is shut for them, pods on a machine no flow leaves are stuck', () => {
    // machine-2 goes off at 9 and is not ready from 13: nothing would take the pods in now, and nothing takes them out.
    const r = run(LADDER_PRESETS['ladder-14'], { 0: [owner('up1', false)], 9: [owner('up2', false)] }, 15);
    const w = r.worlds[15];
    expect(statusText(w, r.log)).toBe('#db is stuck at machine-2: no way out; #web is stuck at machine-2: no way out');
    expect(nodeStates(w, r.log).m2).toBe('waiting');
    for (const i of w.items) expect(amberOf(w, i)).toEqual([{ t: 'none' }]);
    expect(whyCard(w, r.log, 'web').lines[0]).toBe('#web is stuck at machine-2 since tick 7: no way out');
    // While machine-2 is only counting toward not ready, the way in still takes them: they rest.
    expect(statusText(r.worlds[12], r.events.slice(0, 12).flat())).toBe('machine-2 not ready 3 of 3 ticks');
    expect(nodeStates(r.worlds[12], r.events.slice(0, 12).flat()).m2).toBe('idle');
  });

  test('ladder 18: the line keeps the reason beside the resting pods', () => {
    const r = run(LADDER_PRESETS['ladder-18'], { 0: [owner('up1', false)] }, 8);
    expect(statusText(r.worlds[8], r.log)).toBe(
      '#db rests at machine-2 until machine-2 online goes off; #web rests at machine-2 until machine-2 online goes off · on: machine-1 not ready · off: machine-1 online',
    );
  });
});

describe('no double negatives (play test round 4)', () => {
  const owner = (target: string, set?: boolean): Wish => ({ target, actor: OWNER, ...(set !== undefined && { set }) });

  test('ladder 13: a NOT term on a When of one NOT link reads as its input, while their facts agree', () => {
    // machine-1 off at 1 (not ready from 5, pods in Pending at 7), back on at 9; not ready lags one tick, to 10.
    const r = run(LADDER_PRESETS['ladder-13'], { 1: [owner('up1', false)], 9: [owner('up1', true)] }, 11);
    const line = (t: number) => statusText(r.worlds[t], r.events.slice(0, t).flat());
    expect([7, 10, 11].map(line)).toEqual([
      '#db waits at Pending until machine-1 online is on again; #web waits at Pending until machine-1 online is on again',
      '#db waits at Pending until machine-1 not ready stops; #web waits at Pending until machine-1 not ready stops',
      '#db may leave Pending next tick: machine-1 online is on again; #web may leave Pending next tick: machine-1 online is on again',
    ]);
    expect(whyCard(r.worlds[7], r.events.slice(0, 7).flat(), 'web').lines[0]).toBe(
      '#web waits at Pending since tick 7, until machine-1 online is on again',
    );
    expect(
      present(r.worlds[7], r.events.slice(0, 7).flat(), { frac: 0 }).nodes.find((n) => n.id === 'pending')?.detail,
    ).toBe('waiting #db #web, until machine-1 online is on again');
  });

  test('ladder 13: a plain term on that When reads as its input going off, and the card says why it let through', () => {
    const r = run(LADDER_PRESETS['ladder-13'], { 1: [owner('up1', false)] }, 7);
    const at = (t: number) => r.events.slice(0, t).flat();
    expect(whyCard(r.worlds[1], at(1), 'web').lines[0]).toBe(
      '#web rests at machine-1 since tick 0, until machine-1 online goes off',
    );
    // While machine-1 counts toward not ready, its facts disagree: the term keeps its own words.
    expect(whyCard(r.worlds[3], at(3), 'web').lines[0]).toBe(
      '#web rests at machine-1 since tick 0, until machine-1 not ready is on',
    );
    expect(statusText(r.worlds[5], at(5))).toBe(
      '#db may leave machine-1 next tick: machine-1 online went off; #web may leave machine-1 next tick: machine-1 online went off',
    );
    // The term opened this tick: the card says it as the line does.
    expect(whyCard(r.worlds[5], at(5), 'web').lines[0]).toBe(
      '#web waits at machine-1 since tick 0, may leave next tick: machine-1 online went off',
    );
    expect(whyCard(r.worlds[6], at(6), 'web').lines[0]).toBe(
      '#web is on the way from machine-1 to Pending since tick 6: let through because machine-1 online was off',
    );
  });

  test('ladder 14: the card reads the guard terms at the departure as their inputs', () => {
    const r = run(LADDER_PRESETS['ladder-14'], { 0: [owner('up1', false)] }, 6);
    expect(whyCard(r.worlds[6], r.log, 'web').lines[0]).toBe(
      '#web is on the way from Pending to machine-2 since tick 6: let through because machine-2 online was on; an earlier way was shut because machine-1 online was off',
    );
  });

  test('cluster: a NOT term on a When of more inputs stops, and stopped once open', () => {
    const r = run(CLUSTER, { 1: [owner('up-n1', false)], 50: [owner('up-n1', true)] }, 52);
    const line = (t: number) => statusText(r.worlds[t], r.events.slice(0, t).flat());
    expect(line(40)).toBe(
      '#prometheus-0 waits at pinned pod stuck Terminating on node-1 until node-1 NotReady (50 s) stops',
    );
    expect(line(52)).toBe(
      '#prometheus-0 may leave pinned pod stuck Terminating on node-1 next tick: node-1 NotReady (50 s) stopped',
    );
  });

  test('cluster story 01, tick 43: the card and the caption agree with the line once the NOT term has stopped', () => {
    const s = JSON.parse(readFileSync(join(import.meta.dir, 'scenarios/cluster/01-node-1-down.json'), 'utf8'));
    const r = play({ ...s, ticks: 43 });
    const w = r.worlds[43];
    const log = r.logs.flat();
    const v = present(w, log, { frac: 0 });
    expect(v.status).toBe(
      '#prometheus-0 may leave pinned pod stuck Terminating on node-1 next tick: node-1 NotReady (50 s) stopped',
    );
    expect(whyCard(w, log, 'prometheus-0').lines[0]).toBe(
      '#prometheus-0 waits at pinned pod stuck Terminating on node-1 since tick 39, may leave next tick: node-1 NotReady (50 s) stopped',
    );
    expect(v.nodes.find((n) => n.id === 'term-n1')?.detail).toBe(
      'waiting #prometheus-0, may leave next tick: node-1 NotReady (50 s) stopped',
    );
  });
});

describe('the tick a term opens: the card and the caption say next tick, as the line does', () => {
  const owner = (target: string, set?: boolean): Wish => ({ target, actor: OWNER, ...(set !== undefined && { set }) });

  test('ladder 13, machine-1 back on: never "until machine-1 online is on again" while it is on', () => {
    const r = run(LADDER_PRESETS['ladder-13'], { 1: [owner('up1', false)], 9: [owner('up1', true)] }, 11);
    const log = r.events.slice(0, 11).flat();
    const v = present(r.worlds[11], log, { frac: 0 });
    expect(v.status).toBe(
      '#db may leave Pending next tick: machine-1 online is on again; #web may leave Pending next tick: machine-1 online is on again',
    );
    expect(whyCard(r.worlds[11], log, 'web').lines[0]).toBe(
      '#web waits at Pending since tick 7, may leave next tick: machine-1 online is on again',
    );
    expect(v.nodes.find((n) => n.id === 'pending')?.detail).toBe(
      'waiting #db #web, may leave next tick: machine-1 online is on again',
    );
  });

  test('a card with two ways names only the term that opened, as the line does, and its claim line agrees', () => {
    const s = scenario('06-fix-at-15');
    const r = play({ ...s, ticks: 16 });
    const log = r.logs.flat();
    expect(statusText(r.worlds[16], log)).toContain('#101 may leave PR open next tick: verdict FIX is on');
    expect(whyCard(r.worlds[16], log, '101').lines).toEqual([
      '#101 waits at PR open since tick 11, may leave next tick: verdict FIX is on',
      'verdict FIX went on at tick 16: you (the reviewer) pressed it',
    ]);
  });

  /** A ladder story played to tick t: the world and the log. */
  const story = (file: string, t: number): { w: WorldShape; log: WorldEvent[] } => {
    const s = JSON.parse(readFileSync(join(import.meta.dir, 'scenarios/ladder', file), 'utf8'));
    let w = LADDER_PRESETS[s.preset] as WorldShape;
    const log: WorldEvent[] = [];
    for (let k = 0; k < t; k++) {
      const x = step(
        w,
        s.presses.filter((p: { at: number }) => p.at === k).map(({ at, ...p }: { at: number }) => p),
      );
      w = x.world;
      log.push(...x.events);
    }
    return { w, log };
  };

  test('ladder 18 at 16: machine-2 went off but the flow also needs quorum, so no one may leave next tick', () => {
    const { w, log } = story('18-quorum.json', 16);
    const v = present(w, log, { frac: 0 });
    expect(v.status).toBe(
      '#db waits at machine-2 until quorum: 2 of 3 online is on again; #web waits at machine-2 until quorum: 2 of 3 online is on again',
    );
    expect(whyCard(w, log, 'web').lines[0]).toBe(
      '#web waits at machine-2 since tick 8, until quorum: 2 of 3 online is on again',
    );
    expect(v.nodes.find((n) => n.id === 'm2')?.detail).toBe(
      'waiting #db #web, 2 of 2, until quorum: 2 of 3 online is on again',
    );
  });

  test('ladder 25 at 13: an open term never says next tick while the item has its own timer to run', () => {
    const { w, log } = story('25-responder.json', 13);
    expect(statusText(w, log)).toBe('#app-down in responder (1 of 3)');
    expect(whyCard(w, log, 'app-down').lines[0]).toBe('#app-down waits at responder since tick 13, until tick 16');
    expect(present(w, log, { frac: 0 }).nodes.find((n) => n.id === 'responder')?.detail).toBe(
      'waiting #app-down, 1 of 3',
    );
  });

  test('a caption names who may leave when only some items here may: deploy story 04, tick 7', () => {
    const s = JSON.parse(readFileSync(join(import.meta.dir, 'scenarios/deploy/04-two-prs.json'), 'utf8'));
    const r = play({ ...s, ticks: 7 });
    expect(present(r.worlds[7], r.logs.flat(), { frac: 0 }).nodes.find((n) => n.label === 'PR opened')?.detail).toBe(
      'waiting #pr-7 #pr-8, until all green is on, #pr-7 may leave next tick: all green is on',
    );
  });
});
