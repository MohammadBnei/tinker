import { describe, expect, test } from 'bun:test';
import { createSandbox, type Storage } from './sandbox';

function fakeStorage(): Storage & { writes(): number } {
  let writes = 0;
  return {
    getItem: () => null,
    setItem: () => {
      writes++;
    },
    removeItem: () => {},
    writes: () => writes,
  };
}

describe('applySnapshot', () => {
  test('reproduces look() exactly, ids and all', () => {
    const source = createSandbox({ mode: 'build' });
    source.loadPreset('two-key-door');
    const keyA = source.look().things.find((t) => t.label === 'key A')?.id ?? '';
    source.press(keyA);
    source.stepTicks(14);
    const look = source.look();

    const mirror = createSandbox({ mode: 'build' });
    mirror.applySnapshot(look, source.tick(), source.playing());

    expect(mirror.look()).toEqual(look);
    expect(mirror.tick()).toBe(14);
    expect(mirror.playing()).toBe(false);
    expect(mirror.look().things.map((t) => t.id)).toEqual(look.things.map((t) => t.id));
  });

  test('never saves the snapshot to storage', () => {
    const source = createSandbox({ mode: 'build' });
    source.loadPreset('counter');
    const look = source.look();

    const storage = fakeStorage();
    const mirror = createSandbox({ storage, mode: 'build' });
    mirror.applySnapshot(look, look.tick, look.playing);
    expect(storage.writes()).toBe(0);
  });

  test('keeps a selection whose id still exists, drops one that is gone', () => {
    const source = createSandbox({ mode: 'build' });
    source.loadPreset('two-key-door');
    const look = source.look();
    const keyA = look.things.find((t) => t.label === 'key A')?.id ?? '';

    const mirror = createSandbox({ mode: 'build' });
    mirror.buildModel.setSelected(keyA);
    mirror.applySnapshot(look, look.tick, look.playing);
    expect(mirror.buildModel.state.selected).toBe(keyA);

    mirror.applySnapshot({ ...look, things: look.things.filter((t) => t.id !== keyA) }, 0, false);
    expect(mirror.buildModel.state.selected).toBe(null);
  });

  test('keeps a selected link across a snapshot', () => {
    const source = createSandbox({ mode: 'build' });
    source.loadPreset('two-key-door');
    const look = source.look();
    const link = look.links[0].id;

    const mirror = createSandbox({ mode: 'build' });
    mirror.applySnapshot(look, look.tick, look.playing);
    mirror.buildModel.setSelected(link);
    mirror.applySnapshot(look, look.tick, look.playing);
    expect(mirror.buildModel.state.selected).toBe(link);
  });
});
