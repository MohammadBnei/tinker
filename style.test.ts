import { describe, expect, test } from 'bun:test';
import { CHANNELS } from './channels';
import { createModel, type Model, type Thing } from './render';
import { FORM_OF, LOOK_CHANNEL, type StyleState, statusOf, styleOf } from './style';

/** A 50-thing model: forms cycle, each thing links to the next and to the one five on. */
const FORMS = ['orb', 'cube', 'slab', 'spike', 'ring'] as const;
const testModel = (): Model =>
  createModel(
    Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, form: FORMS[i % 5], rule: 'relay', label: `t${i}` })),
    Array.from({ length: 50 }, (_, i) => ({
      id: `l${i}`,
      a: `t${i}`,
      b: `t${(i + (i % 2 ? 1 : 5)) % 50}`,
      kind: 'causes' as const,
    })),
  );

const none: StyleState = { selected: null };
const noQueue = { queues: {}, held: {}, waiting: new Set<string>() };

function thing(overrides: Partial<Thing>): Thing {
  return { id: 'x', kind: 'star', rule: 'relay', label: 'x', weight: 0.5, health: 'ok', due: false, ...overrides };
}

describe('style', () => {
  test('each kind maps to its form', () => {
    expect(FORM_OF.star).toBe('orb');
    expect(FORM_OF.service).toBe('cube');
    expect(FORM_OF.moment).toBe('slab');
    expect(FORM_OF.tension).toBe('spike');
    expect(FORM_OF.machine).toBe('ring');
    const m = testModel();
    for (const t of m.things) expect(styleOf(t, none).form).toBe(FORM_OF[t.kind]);
  });

  test('size runs 0.6 to 1.6 from weight', () => {
    expect(styleOf(thing({ weight: 0 }), none).size).toBeCloseTo(0.6, 10);
    expect(styleOf(thing({ weight: 1 }), none).size).toBeCloseTo(1.6, 10);
  });

  test('size is magnitude only', () => {
    const t = thing({ weight: 0.5 });
    const build: StyleState = {
      selected: null,
      mode: 'build',
      sim: { ...noQueue, on: new Set([t.id]), rose: new Set([t.id]), frac: 0.5 },
    };
    const sizes = [
      styleOf(t, none).size,
      styleOf(t, { selected: t.id }).size,
      styleOf(t, build).size,
      styleOf(t, { ...build, selected: t.id }).size,
    ];
    for (const s of sizes) expect(s).toBeCloseTo(1.1, 10);
  });

  test('status comes from health in Explore only', () => {
    expect(styleOf(thing({ health: 'ok' }), none).status).toBe('ok');
    expect(styleOf(thing({ health: 'warn' }), none).status).toBe('pending');
    expect(styleOf(thing({ health: 'down' }), none).status).toBe('failed');
    const build: StyleState = { selected: null, mode: 'build' };
    for (const health of ['ok', 'warn', 'down'] as const) {
      expect(styleOf(thing({ health }), build).status).toBeNull();
      expect(statusOf(thing({ health }), 'build')).toBeNull();
      expect(statusOf(thing({ health }), 'explore')).toBe(styleOf(thing({ health }), none).status);
    }
  });

  test('a waiting producer is pending in Build, and only there', () => {
    const t = thing({ health: 'ok' });
    const sim = { ...noQueue, on: new Set<string>(), rose: new Set<string>(), frac: 0, waiting: new Set([t.id]) };
    expect(styleOf(t, { selected: null, mode: 'build', sim }).status).toBe('pending');
    expect(statusOf(t, 'build', sim)).toBe('pending');
    expect(
      styleOf(t, { selected: null, mode: 'build', sim: { ...sim, waiting: new Set<string>() } }).status,
    ).toBeNull();
    expect(styleOf(t, { selected: null, mode: 'explore', sim }).status).toBe('ok');
  });

  test('lit means held on, in Build only', () => {
    const t = thing({});
    expect(
      styleOf(t, {
        selected: null,
        mode: 'build',
        sim: { ...noQueue, on: new Set([t.id]), rose: new Set(), frac: 0 },
      }).lit,
    ).toBe(true);
    expect(styleOf(t, { selected: null, mode: 'build', sim: null }).lit).toBe(false);
    expect(
      styleOf(t, { selected: null, mode: 'build', sim: { ...noQueue, on: new Set(), rose: new Set(), frac: 0 } }).lit,
    ).toBe(false);
    expect(
      styleOf(t, {
        selected: null,
        mode: 'explore',
        sim: { ...noQueue, on: new Set([t.id]), rose: new Set(), frac: 0 },
      }).lit,
    ).toBe(false);
  });

  test('halo is selection only', () => {
    const t = thing({});
    expect(styleOf(t, none).halo).toBe(false);
    expect(styleOf(t, { selected: t.id }).halo).toBe(true);
    expect(styleOf(t, { selected: t.id, mode: 'build' }).halo).toBe(true);
    const m = testModel();
    const state: StyleState = { selected: 'l0' };
    for (const x of m.things) expect(styleOf(x, state).halo).toBe(false);
  });

  test('opacity is always 1', () => {
    const m = testModel();
    for (const mode of ['explore', 'build'] as const) {
      for (const selected of [null, m.things[0].id]) {
        for (const x of m.things) expect(styleOf(x, { selected, mode }).opacity).toBe(1);
      }
    }
  });

  test('due and kind change nothing else', () => {
    expect(styleOf(thing({ due: true }), none)).toEqual(styleOf(thing({ due: false }), none));
    const machine = styleOf(thing({ kind: 'machine' }), none);
    const star = styleOf(thing({ kind: 'star' }), none);
    const { form: _machineForm, ...machineRest } = machine;
    const { form: _starForm, ...starRest } = star;
    expect(machineRest).toEqual(starRest);
  });

  test('one channel per Look field', () => {
    const channels = Object.values(LOOK_CHANNEL);
    expect(new Set(channels).size).toBe(6);
    const known = new Set(Object.values(CHANNELS).flatMap((row) => row.channels));
    for (const channel of channels) expect(known.has(channel)).toBe(true);
    expect(Object.keys(LOOK_CHANNEL).sort()).toEqual(Object.keys(styleOf(thing({}), none)).sort());
  });
});
