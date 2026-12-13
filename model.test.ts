import { describe, expect, test } from 'bun:test';
import { createModel, LINK_COUNT, THING_CAP, THING_COUNT } from './model';
import { PRESETS } from './presets';

describe('model', () => {
  test('the same seed gives the same 50 things and 80 links', () => {
    const a = createModel();
    const b = createModel();
    expect(a.things.length).toBe(THING_COUNT);
    expect(a.links.length).toBe(LINK_COUNT);
    expect(a.things.map((t) => `${t.id}:${t.kind}`)).toEqual(b.things.map((t) => `${t.id}:${t.kind}`));
    expect(a.links.map((l) => `${l.id}:${l.a}:${l.b}:${l.kind}`)).toEqual(
      b.links.map((l) => `${l.id}:${l.a}:${l.b}:${l.kind}`),
    );
  });

  test('a different seed gives a different graph', () => {
    const a = createModel();
    const b = createModel(1234);
    expect(a.things.map((t) => t.kind)).not.toEqual(b.things.map((t) => t.kind));
  });

  test('link ignores self-links and duplicates', () => {
    const m = createModel();
    const id = m.things[0].id;
    const other = m.things[1].id;
    expect(m.wish('link', { a: id, b: id, kind: 'related' })).toBe(false);
    const before = m.links.length;
    expect(m.wish('link', { a: id, b: other, kind: 'related' })).toBe(true);
    expect(m.links.length).toBe(before + 1);
    expect(m.wish('link', { a: id, b: other, kind: 'related' })).toBe(false);
    expect(m.links.length).toBe(before + 1);
  });

  test('expand adds 3 children of the same kind and caps at 80', () => {
    const m = createModel();
    const id = m.things[0].id;
    const kind = m.things[0].kind;
    const added = m.wish('expand', { id });
    expect(added.length).toBe(3);
    expect(m.things.length).toBe(THING_COUNT + 3);
    for (const child of added) {
      expect(m.thing(child)?.kind).toBe(kind);
    }

    let guard = 0;
    while (m.things.length < THING_CAP && guard < 100) {
      guard++;
      m.wish('expand', { id: m.things[0].id });
    }
    expect(m.things.length).toBe(THING_CAP);
    expect(m.wish('expand', { id: m.things[0].id }).length).toBe(0);
    expect(m.things.length).toBe(THING_CAP);
  });

  test('an empty model starts with no things or links', () => {
    const m = createModel({ empty: true });
    expect(m.things).toHaveLength(0);
    expect(m.links).toHaveLength(0);
    expect(m.wish('place', { form: 'orb', x: 0, z: 0 })).toBe('t0');
    expect(m.things[0].rule).toBe('relay');
  });

  test('place gives each form its default rule and never reuses an id', () => {
    const m = createModel({ empty: true });
    expect(m.wish('place', { form: 'cube', x: 0, z: 0 })).toBe('t0');
    expect(m.wish('place', { form: 'slab', x: 0, z: 0 })).toBe('t1');
    expect(m.wish('place', { form: 'spike', x: 0, z: 0 })).toBe('t2');
    expect(m.wish('place', { form: 'ring', x: 0, z: 0 })).toBe('t3');
    expect(m.wish('place', { form: 'orb', x: 0, z: 0 })).toBe('t4');
    expect(m.things.map((t) => t.rule)).toEqual(['and', 'latch', 'not', 'clock', 'relay']);
    expect(m.wish('place', { form: 'orb', x: 0, z: 0, rule: 'button' })).toBe('t5');
    expect(m.thing('t5')?.rule).toBe('button');
    expect(m.wish('delete', { id: 't2' })).toBe(true);
    expect(m.wish('place', { form: 'orb', x: 0, z: 0 })).toBe('t6');
  });

  test('clear and reset never reuse an id', () => {
    const m = createModel({ empty: true });
    expect(m.wish('place', { form: 'orb', x: 0, z: 0 })).toBe('t0');
    m.reset();
    expect(m.wish('place', { form: 'orb', x: 0, z: 0 })).toBe('t1');
    expect(m.wish('place', { form: 'orb', x: 0, z: 0 })).toBe('t2');
    expect(m.wish('place', { form: 'orb', x: 0, z: 0 })).toBe('t3');
  });

  test('load starts above the largest id and place keeps going', () => {
    const m = createModel({ empty: true });
    expect(m.wish('place', { form: 'orb', x: 0, z: 0 })).toBe('t0');
    const ids = m.wish('load', { preset: PRESETS['relay-chain'] });
    expect(ids).toEqual(['t1', 't2', 't3', 't4', 't5']);
    expect(m.wish('place', { form: 'orb', x: 0, z: 0 })).toBe('t6');
  });

  test('deleting a thing removes every link it touches', () => {
    const m = createModel({ empty: true });
    const a = m.wish('place', { form: 'orb', x: 0, z: 0 }) as string;
    const b = m.wish('place', { form: 'orb', x: 1, z: 0 }) as string;
    const c = m.wish('place', { form: 'orb', x: 2, z: 0 }) as string;
    m.wish('link', { a, b, kind: 'causes' });
    m.wish('link', { a: c, b, kind: 'causes' });
    expect(m.links).toHaveLength(2);
    expect(m.wish('delete', { id: b })).toBe(true);
    expect(m.things).toHaveLength(2);
    expect(m.links).toHaveLength(0);
  });

  test('flip and setLinkKind edit a link', () => {
    const m = createModel({ empty: true });
    const a = m.wish('place', { form: 'orb', x: 0, z: 0 }) as string;
    const b = m.wish('place', { form: 'orb', x: 1, z: 0 }) as string;
    m.wish('link', { a, b, kind: 'causes' });
    const id = m.links[0].id;
    expect(m.wish('flip', { id })).toBe(true);
    expect(m.links[0].a).toBe(b);
    expect(m.links[0].b).toBe(a);
    expect(m.wish('setLinkKind', { id, kind: 'flows' })).toBe(true);
    expect(m.links[0].kind).toBe('flows');
    expect(m.wish('unlink', { id })).toBe(true);
    expect(m.links).toHaveLength(0);
  });

  test('load replaces the build with a preset', () => {
    const m = createModel({ empty: true });
    m.wish('place', { form: 'orb', x: 0, z: 0 });
    const ids = m.wish('load', { preset: PRESETS['relay-chain'] });
    expect(ids).toHaveLength(5);
    expect(m.things).toHaveLength(5);
    expect(m.links).toHaveLength(4);
    expect(m.things.map((t) => t.rule)).toEqual(['button', 'relay', 'relay', 'relay', 'relay']);
  });
});
