import { describe, expect, test } from 'bun:test';
import { createLayoutAuthority } from './layout';
import { createModel } from './model';

describe('layout', () => {
  test('the same graph and seed give identical positions', () => {
    const a = createLayoutAuthority(createModel());
    const b = createLayoutAuthority(createModel());
    const pa = a.positions();
    const pb = b.positions();
    expect(pa.size).toBe(pb.size);
    expect(pa.size).toBe(50);
    for (const [id, p] of pa) {
      const q = pb.get(id);
      expect(q).toBeDefined();
      if (!q) continue;
      expect(Math.abs(p.x - q.x)).toBeLessThan(1e-9);
      expect(Math.abs(p.y - q.y)).toBeLessThan(1e-9);
      expect(Math.abs(p.z - q.z)).toBeLessThan(1e-9);
    }
  });

  test('a pinned node keeps its position after a re-run', () => {
    const layout = createLayoutAuthority(createModel());
    const id = 't3';
    const before = layout.position(id);
    layout.pin(id, true);
    expect(layout.isPinned(id)).toBe(true);
    layout.sync();
    const after = layout.position(id);
    expect(Math.abs(after.x - before.x)).toBeLessThan(1e-9);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1e-9);
    expect(Math.abs(after.z - before.z)).toBeLessThan(1e-9);
  });

  test('the cloud is scaled to a radius of about 30', () => {
    const layout = createLayoutAuthority(createModel());
    const max = radiusOf(layout.positions());
    expect(max).toBeGreaterThan(29.9);
    expect(max).toBeLessThan(30.1);
  });

  test('an Expand does not move the settled cloud', () => {
    const model = createModel();
    const layout = createLayoutAuthority(model);
    const before = layout.positions();
    expect(radiusOf(before)).toBeGreaterThan(29.9);

    const id = model.things[0].id;
    expect(model.wish('expand', { id }).length).toBe(3);
    layout.sync();

    const after = layout.positions();
    let sum = 0;
    let n = 0;
    for (const [oldId, p] of before) {
      const q = after.get(oldId);
      if (!q) continue;
      sum += Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      n++;
    }
    expect(n).toBe(before.size);
    expect(sum / n).toBeLessThan(3);

    const radius = radiusOf(after);
    expect(radius).toBeGreaterThan(30 * 0.8);
    expect(radius).toBeLessThan(30 * 1.2);
  });
});

function radiusOf(points: Map<string, { x: number; y: number; z: number }>): number {
  const values = [...points.values()];
  const cx = values.reduce((s, p) => s + p.x, 0) / values.length;
  const cy = values.reduce((s, p) => s + p.y, 0) / values.length;
  const cz = values.reduce((s, p) => s + p.z, 0) / values.length;
  return Math.max(...values.map((p) => Math.hypot(p.x - cx, p.y - cy, p.z - cz)));
}
