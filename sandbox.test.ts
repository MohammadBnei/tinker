import { describe, expect, test } from 'bun:test';
import { createSandbox, type Storage, worldReplaced } from './sandbox';

function fakeStorage(initial: string | null = null): Storage & { writes(): number } {
  let value = initial;
  let writes = 0;
  return {
    getItem: () => value,
    setItem: (_key: string, v: string) => {
      value = v;
      writes++;
    },
    removeItem: () => {
      value = null;
    },
    writes: () => writes,
  };
}

function idOf(result: { id: string } | { error: string }): string {
  if (!('id' in result)) throw new Error(result.error);
  return result.id;
}

describe('sandbox', () => {
  test('place and move clamp to the visible plane', () => {
    const sandbox = createSandbox({ mode: 'build' });
    const id = idOf(sandbox.place({ form: 'orb', x: 1000, z: -1000 }));
    expect(sandbox.look().things[0].x).toBe(60);
    expect(sandbox.look().things[0].z).toBe(-60);
    sandbox.move(id, -999, 999);
    expect(sandbox.look().things[0].x).toBe(-60);
    expect(sandbox.look().things[0].z).toBe(60);
  });

  test('step pauses the clock', () => {
    const sandbox = createSandbox({ mode: 'build' });
    sandbox.play();
    expect(sandbox.playing()).toBe(true);
    sandbox.stepTicks(1);
    expect(sandbox.playing()).toBe(false);
  });

  test('a live move writes storage once, on commit', () => {
    const storage = fakeStorage();
    const sandbox = createSandbox({ storage, mode: 'build' });
    const id = idOf(sandbox.place({ form: 'orb', x: 0, z: 0 }));
    const before = storage.writes();
    sandbox.moveLive(id, 1, 0);
    sandbox.moveLive(id, 2, 0);
    expect(storage.writes()).toBe(before);
    sandbox.commit();
    expect(storage.writes()).toBe(before + 1);
  });

  test('Build links reach the layout graph', () => {
    const sandbox = createSandbox({ mode: 'build' });
    const a = idOf(sandbox.place({ form: 'orb', x: 0, z: 0 }));
    const b = idOf(sandbox.place({ form: 'orb', x: 4, z: 0 }));
    sandbox.link({ a, b });
    expect(sandbox.buildLayout.graph.getLink(a, b)).toBeDefined();
  });

  test('restore drops an unknown form, rule or kind', () => {
    const saved = JSON.stringify({
      version: 1,
      things: [
        { form: 'orb', rule: 'relay', label: 'ok', x: 1, z: 2 },
        { form: 'blob', rule: 'relay', label: 'bad form', x: 0, z: 0 },
        { form: 'cube', rule: 'nope', label: 'bad rule', x: 0, z: 0 },
      ],
      links: [
        { a: 0, b: 1, kind: 'causes' },
        { a: 0, b: 0, kind: 'nope' },
      ],
    });
    const sandbox = createSandbox({ storage: fakeStorage(saved), mode: 'build' });
    const world = sandbox.look();
    expect(world.things).toHaveLength(1);
    expect(world.things[0].label).toBe('ok');
    expect(world.links).toHaveLength(0);
  });
});

describe('worldReplaced', () => {
  test('a new set of ids with none of the old ones is a replacement', () => {
    // An agent's `sandbox.load_preset`: the preset ids share nothing with the old world.
    expect(worldReplaced(['t0', 't1'], ['t2', 't3'])).toBe(true);
    // `clear` then places: the first place replaces an empty world, the later ones do not.
    expect(worldReplaced(['t0'], [])).toBe(false);
    expect(worldReplaced([], ['t2'])).toBe(true);
    expect(worldReplaced(['t2'], ['t2', 't3'])).toBe(false);
  });

  test('an ordinary edit keeps at least one id, so it is not a replacement', () => {
    expect(worldReplaced(['t0', 't1'], ['t0', 't1', 't2'])).toBe(false);
    expect(worldReplaced(['t0', 't1'], ['t1'])).toBe(false);
  });

  test('an empty new world is never framed', () => {
    expect(worldReplaced(['t0', 't1'], [])).toBe(false);
    expect(worldReplaced([], [])).toBe(false);
  });

  test('a save round trip keeps outcome, delay, clear and capacity; look carries them', () => {
    const storage = fakeStorage();
    const first = createSandbox({ storage, mode: 'build' });
    first.loadPreset('fleet-loop');
    const again = createSandbox({ storage, mode: 'build' });
    const things = again.look().things;
    expect(things.find((t) => t.label === 'merged')?.outcome).toBe('win');
    expect(things.find((t) => t.label === 'stuck — the owner must look')?.outcome).toBe('fail');
    expect(things.find((t) => t.label === 'worker builds')?.delay).toBe(4);
    // Link flags: the queue preset has a clear link and a capacity.
    const store = fakeStorage();
    createSandbox({ storage: store, mode: 'build' }).loadPreset('queue');
    const pipe = createSandbox({ storage: store, mode: 'build' });
    expect(pipe.look().links.some((l) => l.clear === true)).toBe(true);
    expect(pipe.look().links.some((l) => l.capacity !== undefined)).toBe(true);
    // The mirror keeps all of them.
    const mirror = createSandbox({ mode: 'build' });
    mirror.applySnapshot(pipe.look(), 0, false);
    expect(mirror.look()).toEqual({ ...pipe.look(), playing: false });
  });

  test('the loop error names things by label', () => {
    const sandbox = createSandbox({ mode: 'build' });
    const a = idOf(sandbox.place({ form: 'orb', x: 0, z: 0, rule: 'relay', label: 'alpha' }));
    const b = idOf(sandbox.place({ form: 'orb', x: 4, z: 0, rule: 'relay', label: 'beta' }));
    sandbox.link({ a, b });
    const bad = sandbox.link({ a: b, b: a });
    expect('error' in bad && bad.error).toContain('a loop needs a wait: ');
    expect('error' in bad && bad.error).toMatch(/alpha/);
    expect('error' in bad && bad.error).not.toMatch(/\bt\d/);
  });
});
