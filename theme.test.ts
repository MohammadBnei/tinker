// The sandbox theme (theme.ts) and checkTheme (present.ts): the theme covers every exported name and keeps
// every rule; it gives the same looks the page drew before it existed; each rule catches what it is for.

import { describe, expect, test } from 'bun:test';
import { checkTheme, KEY_SLOTS, keySlot, NODE_STATES, type Theme } from './present';
import {
  BACKGROUND,
  checkIdentity,
  ICONS,
  KEY_HUE,
  LINK_ARROW,
  LINK_TEXTURE,
  NEUTRAL_LIT,
  NEUTRAL_UNLIT,
  NODE_STATE_HUE,
  SANDBOX_THEME,
  STATUS_GLYPH,
  STATUS_HUE,
  skinOf,
  themeFor,
} from './theme';
import { WORLD_PRESETS } from './worlds';

/** The sandbox theme with `edit` applied to a deep copy. */
const variant = (edit: (t: Theme) => void): Theme => {
  const t = structuredClone(SANDBOX_THEME);
  edit(t);
  return t;
};

describe('the sandbox theme', () => {
  test('keeps every rule, alone and against every preset', () => {
    expect(checkTheme(SANDBOX_THEME)).toEqual([]);
    for (const world of Object.values(WORLD_PRESETS)) expect(checkTheme(themeFor(world), world)).toEqual([]);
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
    expect(icons('services')).toMatchObject({ 'pg-up': 'database', 'ak-up': 'shield', 'app:alertmanager': 'bell' });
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

  test('a key keeps its slot across versions', () => {
    expect(keySlot('fleet-7@1')).toBe(keySlot('fleet-7@2'));
    expect(keySlot('fleet-7')).toBe(keySlot('fleet-7@3'));
    expect(KEY_SLOTS).toContain(keySlot('101'));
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

describe('checkTheme', () => {
  test('every name has an entry, and nothing else does', () => {
    const t = variant((t) => {
      delete (t.nodeState as Partial<Theme['nodeState']>).win;
      delete (t.behaviour as Partial<Theme['behaviour']>).plain;
      (t.status as Record<string, object>).late = { glyph: '!' };
      delete (t.key as Partial<Theme['key']>).slot4;
    });
    expect(checkTheme(t)).toEqual([
      'status.late: not a name',
      'nodeState.win: missing',
      'behaviour.plain: missing',
      'key.slot4: missing',
    ]);
  });

  test('hue for status only, always with a glyph', () => {
    const t = variant((t) => {
      t.form.Store.hue = '#0072b2';
      t.form.Store.glyph = '▤';
      t.nodeState.held.hue = '#56b4e9';
      t.nodeState.held.glyph = '◆';
      t.status.ok.glyph = undefined;
      t.nodeState.win.glyph = undefined;
    });
    expect(checkTheme(t)).toEqual([
      'status.ok: a hue needs a glyph',
      'nodeState.held: a hue only on a status (or a status-like node state, with a status hue)',
      'nodeState.win: a hue needs a glyph',
      'form.Store: a hue only on a status (or a status-like node state, with a status hue)',
    ]);
  });

  test('deuteranopia: status and key hues stay apart; status hues keep contrast', () => {
    // An olive key reads as the failed vermillion to a deuteranope. A dark grey expired is a neutral (its glyph
    // tells it apart), so only its contrast fails.
    const t = variant((t) => {
      t.key.slot2 = '#8c8c00';
      t.status.expired.hue = '#1a1a1a';
    });
    expect(checkTheme(t)).toEqual([
      'status.expired: contrast under 3:1 on the background',
      'status.failed and key.slot2: one hue under deuteranopia',
    ]);
  });

  test('each meaning shown once', () => {
    const t = variant((t) => {
      t.nodeState.fail.glyph = '◆';
      t.key.slot1 = '#0072b2';
    });
    expect(checkTheme(t)).toEqual([
      "nodeState.fail: glyph ◆ is also held's",
      'key.slot1: #0072b2 is a status hue',
      'status.ok and key.slot1: one hue under deuteranopia',
    ]);
  });

  test('a status hue sits only on a status-like node state (waiting, yourTurn, win, fail)', () => {
    const t = variant((t) => {
      t.nodeState.held.hue = '#0072b2'; // a status hue, but held is not status-like
      t.nodeState.waiting.hue = '#d55e00'; // status-like: any status hue is allowed
    });
    expect(checkTheme(t)).toEqual([
      'nodeState.held: a hue only on a status (or a status-like node state, with a status hue)',
    ]);
  });

  test('deuteranopia: only a status may be a neutral; two grey keys are one look', () => {
    const t = variant((t) => {
      t.key.slot1 = '#777777';
      t.key.slot2 = '#7a7a7a';
    });
    expect(checkTheme(t)).toContain('key.slot1 and key.slot2: one hue under deuteranopia');
  });

  test('skins: an id or an exported name, never empty, as words', () => {
    const world = WORLD_PRESETS['fleet-loop'];
    const t = variant((t) => {
      t.skins = { Thing: 'orb', pr: 'mill', nowhere: 'forge', ci: '' };
    });
    expect(checkTheme(t, world)).toEqual(['skins.nowhere: not an id or a name', 'skins.ci: empty']);
    expect(checkTheme(t)).toEqual(['skins.ci: empty']);
  });

  test('words: an id or an exported name, never empty', () => {
    const world = WORLD_PRESETS['fleet-loop'];
    const t = variant((t) => {
      t.words = { pr: 'the pull request', yourTurn: 'your move', claim: 'switched', nowhere: 'x', ci: ' ' };
    });
    expect(checkTheme(t, world)).toEqual(['words.nowhere: not an id or a name', 'words.ci: empty']);
    expect(checkTheme(t)).toEqual(['words.ci: empty']);
  });
});
