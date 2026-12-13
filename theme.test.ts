// The sandbox theme (theme.ts): the colour math (checkColours, checkIdentity) and the page's own looks. Coverage and glyph rules are Go's (tick/present/theme).

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import wasmUrl from './assets/tinker.wasm' with { type: 'file' };
import { engineFrom, NODE_STATES, type Wish } from './engine';
import { LADDER_PRESETS } from './ladder';
import {
  BACKGROUND,
  checkColours,
  checkIdentity,
  ICONS,
  KEY_HUE,
  KEY_SLOTS,
  LINK_ARROW,
  LINK_TEXTURE,
  NEUTRAL_LIT,
  NEUTRAL_UNLIT,
  NODE_STATE_HUE,
  pausedStatus,
  SANDBOX_THEME,
  STATUS_GLYPH,
  STATUS_HUE,
  skinOf,
  statusCuts,
  steadyStatus,
  type Theme,
  themeFor,
} from './theme';
import { WORLD_PRESETS } from './worlds';

const wasm = await Bun.file(wasmUrl).arrayBuffer();

/** The sandbox theme with `edit` applied to a deep copy. */
const variant = (edit: (t: Theme) => void): Theme => {
  const t = structuredClone(SANDBOX_THEME);
  edit(t);
  return t;
};

describe('the sandbox theme', () => {
  test('is the Go fixture (bun tick/present/theme/testdata/record.ts)', () => {
    const file = join(import.meta.dir, 'tick/present/theme/testdata/sandbox.json');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(SANDBOX_THEME);
  });

  test('domain icons: each named once, and the presets the owner plays get them', () => {
    expect(new Set(Object.values(ICONS)).size).toBe(Object.keys(ICONS).length);
    const icons = (name: string): Record<string, string | undefined> => {
      const w = WORLD_PRESETS[name];
      const t = themeFor(w);
      return Object.fromEntries(w.nodes.map((n) => [n.id, skinOf(t, n)]));
    };
    expect(icons('cluster')).toMatchObject({
      owner: 'person',
      pending: 'stack',
      'node:node-1': 'server',
      'notready-n1': 'stopwatch',
      'up-n1': undefined, // a switch keeps its form
    });
    expect(icons('services')).toMatchObject({ 'pg-up': 'database', 'ac-up': 'shield', 'app:alertmanager': 'bell' });
    expect(icons('fleet-loop')).toMatchObject({ you: 'person', merge: 'gate', fix: 'gate', ci: 'stopwatch' });
  });

  test('the looks: Okabe-Ito statuses, the 6 node states, the switch glyph, links and keys', () => {
    expect(BACKGROUND).toBe(0x0b0f14);
    expect(STATUS_HUE).toEqual({ ok: 0x0072b2, pending: 0xe69f00, failed: 0xd55e00, expired: 0x999999 });
    expect(STATUS_GLYPH).toEqual({ ok: '✓', pending: '⧗', failed: '✕', expired: '–' });
    expect(NODE_STATE_HUE).toEqual({
      idle: null,
      held: null,
      waiting: 0xe69f00,
      yourTurn: 0xe69f00,
      win: 0x0072b2,
      fail: 0xd55e00,
    });
    expect(Object.fromEntries(NODE_STATES.map((s) => [s, SANDBOX_THEME.nodeState[s].glyph ?? '']))).toEqual({
      idle: '',
      held: '◆',
      waiting: '⧗',
      yourTurn: '▶',
      win: '✓',
      fail: '✕',
    });
    expect(LINK_TEXTURE).toEqual({ flows: 'solid', causes: 'dashed', related: 'solid', wish: 'dotted' });
    expect(LINK_ARROW).toEqual({ flows: true, causes: true, related: false, wish: true });
    expect(KEY_SLOTS.map((s) => KEY_HUE[s])).toEqual([0xe8e4f0, 0xc2cbb8, 0xa39fb5, 0x7f8c8a]);
    expect(SANDBOX_THEME.mark.switch.glyph).toBe('⏻');
    expect(SANDBOX_THEME.behaviour.any).toEqual(SANDBOX_THEME.behaviour.all); // one counting gate
    expect(SANDBOX_THEME.form).toEqual({ Thing: { shape: 'orb' }, Store: { shape: 'slab' }, When: { shape: 'cube' } });
  });

  test('the neutrals keep 3:1 contrast', () => {
    const srgb = (c: number): number => {
      const x = c / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (hex: number): number =>
      0.2126 * srgb((hex >> 16) & 0xff) + 0.7152 * srgb((hex >> 8) & 0xff) + 0.0722 * srgb(hex & 0xff);
    const contrast = (a: number, b: number): number => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    expect(contrast(NEUTRAL_UNLIT, BACKGROUND)).toBeGreaterThanOrEqual(3);
    expect(contrast(NEUTRAL_LIT, BACKGROUND)).toBeGreaterThanOrEqual(3);
    expect(contrast(NEUTRAL_LIT, NEUTRAL_UNLIT)).toBeGreaterThanOrEqual(3);
  });
});

describe('checkIdentity', () => {
  test('the sandbox theme keeps it: one shape per slot, muted tints far from every status', () => {
    expect(checkIdentity(SANDBOX_THEME)).toEqual([]);
  });

  test('rejects the round-4 key hues: saturated, yellow beside amber, sky beside ok blue', () => {
    const t = variant((t) => {
      t.key = { slot1: '#56b4e9', slot2: '#e8e4f0', slot3: '#e9a90d', slot4: '#7f8c8a' };
    });
    expect(checkIdentity(t)).toEqual([
      'key.slot1: chroma 37, not muted',
      'key.slot3: chroma 76, not muted',
      'key.slot3: too near status.pending',
    ]);
  });

  test('rejects a missing or shared shape', () => {
    expect(checkIdentity(SANDBOX_THEME, ['circle', 'circle', 'square', 'diamond'])).toEqual([
      'shapes: two slots share a shape',
    ]);
    expect(checkIdentity(SANDBOX_THEME, ['circle'])).toEqual(['shapes: 1, not one per slot']);
  });
});

describe('checkColours', () => {
  test('the sandbox theme keeps the colour rules', () => {
    expect(checkColours(SANDBOX_THEME)).toEqual([]);
  });

  test('deuteranopia: status and key hues stay apart; status hues keep contrast', () => {
    // An olive key reads as the failed vermillion to a deuteranope. A dark grey expired is a neutral (its glyph
    // tells it apart), so only its contrast fails.
    const t = variant((t) => {
      t.key.slot2 = '#8c8c00';
      t.status.expired.hue = '#1a1a1a';
    });
    expect(checkColours(t)).toEqual([
      'status.expired: contrast under 3:1 on the background',
      'status.failed and key.slot2: one hue under deuteranopia',
    ]);
  });

  test('a key that is a status hue is one look', () => {
    const t = variant((t) => {
      t.key.slot1 = '#0072b2';
    });
    expect(checkColours(t)).toEqual(['status.ok and key.slot1: one hue under deuteranopia']);
  });

  test('only a status may be a neutral; two grey keys are one look', () => {
    const t = variant((t) => {
      t.key.slot1 = '#777777';
      t.key.slot2 = '#7a7a7a';
    });
    expect(checkColours(t)).toContain('key.slot1 and key.slot2: one hue under deuteranopia');
  });
});

/**
 * Every status line a preset shows in a run: its presses at the start, its first switch off at tick 10, its second at
 * 40, the first back on at 80 (the page's own words).
 */
function realStatuses(): [string, string][] {
  const out: [string, string][] = [];
  const e = engineFrom(wasm);
  e.words(SANDBOX_THEME.words ?? {});
  for (const [name, start] of Object.entries({ ...WORLD_PRESETS, ...LADDER_PRESETS })) {
    e.load(start);
    const presses = start.nodes.filter((n) => n.behaviour === 'press').map((n) => n.id);
    const switches = e.view().nodes.flatMap((n) => (n.switch ? [n.id] : []));
    const seen = new Set<string>();
    for (let t = 0; t < 120; t++) {
      const wishes: Wish[] = t < 3 ? presses.map((target) => ({ target, actor: 'owner' })) : [];
      const flip = ({ 10: 0, 40: 1, 80: 0 } as Record<number, number>)[t];
      const sw = flip === undefined ? undefined : switches[flip];
      if (sw) wishes.push({ target: sw, actor: 'owner', set: t === 80 });
      e.step(wishes);
      seen.add(e.view().status);
    }
    for (const s of seen) out.push([name, s]);
  }
  return out;
}
/** A line's sentences (never a fact) and its count: what a cut keeps and what its `+N more` says. */
const parse = (t: string): { sentences: string[]; more: number } => {
  const pieces = t.split('; ').flatMap((c) => c.split(/ · (?=(?:on|off): |…$)/));
  const more = pieces.map((p) => p.match(/^\+(\d+) more$/)).find(Boolean);
  return {
    sentences: pieces.filter((p) => !/^\+\d+ more$|^(?:on|off): |^…$/.test(p)),
    more: more ? Number(more[1]) : 0,
  };
};

describe('steadyStatus: the live region holds no running count', () => {
  test.each([
    ['#1 in oven (2 of 3)', '#1 in oven (counting to 3)'],
    ['node-1 NotReady 4 of 5 ticks', 'node-1 NotReady counting to 5 ticks'],
    // a label's own "k of n" is words, not a count (play-test round 6, ladder 18)
    [
      '#db waits at machine-2 until quorum: 2 of 3 online is on again',
      '#db waits at machine-2 until quorum: 2 of 3 online is on again',
    ],
    ['model-gateway up (1 of 2 replicas) is off', 'model-gateway up (1 of 2 replicas) is off'],
  ])('%s', (text, said) => {
    expect(steadyStatus(text)).toBe(said);
  });
});

describe('pausedStatus: a paused line never says moving', () => {
  const real = realStatuses().map(([, s]) => s);
  test('the engine still words a moving item "#N moving A → B" (the phrase pausedStatus rewrites)', () => {
    expect(real.some((s) => /#\S+ moving \S.* → /.test(s))).toBe(true);
  });
  test('every real line, paused, has no "moving" left', () => {
    for (const s of real) expect(pausedStatus(s)).not.toContain(' moving ');
  });
  test('the exact words', () => {
    expect(pausedStatus('#1 moving source → a')).toBe('paused · #1 between source → a');
  });
});

describe('statusCuts: the phone status line, cut per sentence', () => {
  test.each([
    [
      // ladder 18 (play-test round 5): two pods and two facts said "+3 more"
      '#db rests at machine-2 until machine-2 online goes off; #web rests at machine-2 until machine-2 online goes off · on: machine-1 not ready · off: machine-1 online',
      '#db rests at machine-2 until machine-2 online goes off; +1 more',
    ],
    ['#1 moving B → end; #2 moving B → end; +1 more', '#1 moving B → end; +2 more'],
    [
      'on: control-2 not ready, control-2 toleration over · off: control-2 online',
      'on: control-2 not ready, control-2 toleration over · …',
    ],
    // A sentence or a prompt that starts with "on: " is no fact: facts follow ` · ` in the last chunk only.
    ['on: air sign waits; #2 moving A → B · off: B online', 'on: air sign waits; +1 more'],
    [
      'waiting for you at gate · on: approve (#1); #2 moving A → B; #3 moving B → C · off: B online',
      'waiting for you at gate · on: approve (#1); +2 more',
    ],
  ])('%s', (text, cut) => {
    expect(statusCuts(text)).toContain(cut);
  });

  const real = realStatuses();
  test('the real lines of every preset: many, with counts and facts', () => {
    expect(real.length).toBeGreaterThan(200);
    expect(real.some(([, s]) => s.includes(' · on: '))).toBe(true);
    expect(real.some(([, s]) => /\+\d+ more/.test(s))).toBe(true);
  });
  test('every cut keeps whole sentences in order, and counts exactly the hidden ones', () => {
    const bad: string[] = [];
    for (const [name, text] of real) {
      const whole = parse(text);
      const total = whole.sentences.length + whole.more;
      const cuts = statusCuts(text);
      if (cuts[0] !== text) bad.push(`${name}: first cut is not the line`);
      for (const c of cuts.slice(1)) {
        const p = parse(c);
        const kept = p.sentences.length;
        // A word cut (` … `) shortens the first sentence only; every other kept sentence is whole and in place.
        const same = p.sentences.every((s, i) => s === whole.sentences[i] || (i === 0 && s.includes(' … ')));
        const counted = whole.sentences.length ? total - kept : whole.more;
        if (!same || p.more !== counted) bad.push(`${name}: "${c}" from "${text}"`);
      }
    }
    expect(bad).toEqual([]);
  });
});
