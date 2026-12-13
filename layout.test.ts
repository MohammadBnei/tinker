import { describe, expect, test } from 'bun:test';
import { createLayoutAuthority } from './layout';
import { createModel, type Model } from './render';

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

describe('layout', () => {
  test('the same graph and seed give identical positions', () => {
    const a = createLayoutAuthority(testModel());
    const b = createLayoutAuthority(testModel());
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
    const layout = createLayoutAuthority(testModel());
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
    const layout = createLayoutAuthority(testModel());
    const max = radiusOf(layout.positions());
    expect(max).toBeGreaterThan(29.9);
    expect(max).toBeLessThan(30.1);
  });
});

function radiusOf(points: Map<string, { x: number; y: number; z: number }>): number {
  const values = [...points.values()];
  const cx = values.reduce((s, p) => s + p.x, 0) / values.length;
  const cy = values.reduce((s, p) => s + p.y, 0) / values.length;
  const cz = values.reduce((s, p) => s + p.z, 0) / values.length;
  return Math.max(...values.map((p) => Math.hypot(p.x - cx, p.y - cy, p.z - cz)));
}
