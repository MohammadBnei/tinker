// The positions, and their one writer. Wraps ngraph.forcelayout; no three.js import, so it runs
// under `bun test`. The graph is built from the model; the layout is created once and never
// recreated, so pins survive a change and nodes do not jump.

import createLayout, { type Layout, type PhysicsSimulator } from 'ngraph.forcelayout';
import createGraph, { type Graph } from 'ngraph.graph';
import type { Model } from './render';

// A small seeded PRNG: every value is a function of the seed, never of Math.random.
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Point {
  x: number;
  y: number;
  z: number;
}

export const LAYOUT_STEPS = 300;
export const FIT_RADIUS = 30;
const SEED_RADIUS = 1;
const EXPAND_OFFSET = 3;
// A weak pull toward the origin. Pure repulsion has no bound: the one node the seed can leave
// without a link drifts away forever and every later step would grow the cloud. This bounds it,
// so the layout settles at a size the fit can hold.
const CENTER_PULL = 0.2;

interface SeedableNode {
  position?: Point;
}

function hashId(id: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export interface LayoutAuthority {
  readonly graph: Graph;
  /** Adds the model's new nodes and links, then runs a fixed number of steps. */
  sync(): void;
  pin(id: string, pinned: boolean): void;
  isPinned(id: string): boolean;
  position(id: string): Point;
  positions(): Map<string, Point>;
  /** A Wish into the position authority. */
  wish(kind: 'lock', args: { id: string }): void;
  /** Build: puts a thing at (x, z) on y = 0 and pins it. The only writer of a placed position. */
  place(id: string, pos: { x: number; z: number }): void;
  /** Build: moves a thing along y = 0 and pins it there. */
  move(id: string, pos: { x: number; z: number }): void;
  /** Build: drops a thing and its graph links. */
  remove(id: string): void;
  /** Build: forces the fit to `scale` at the origin, so placed positions read back exactly. */
  setFit(scale: number): void;
  /** Build: one settle of the unpinned things only, without re-measuring the fit. */
  tidy(): void;
  /** Rebuilds from the model's current seed (the Reset wish). */
  reset(): void;
}

export function createLayoutAuthority(model: Model): LayoutAuthority {
  const graph = createGraph();
  const known = new Set<string>();
  const knownLinks = new Set<string>();
  const pos = new Map<string, Point>();
  // The fit, measured once on the first settle and then fixed. It is applied only when positions
  // are read, never written back into ngraph: a later re-run then cannot pull the cloud back to
  // its natural size and make the scene jump.
  let fitScale = 1;
  let fitCentre: Point = { x: 0, y: 0, z: 0 };
  let laidOut = false;
  // Build locks the fit, so a reset or a load cannot pull placed positions through a re-measured
  // fit; positions then read back exactly as they were written.
  let fitLocked = false;

  function seedPoint(id: string): Point {
    const r = mulberry32((model.seed ^ hashId(id)) >>> 0);
    return { x: (r() * 2 - 1) * SEED_RADIUS, y: (r() * 2 - 1) * SEED_RADIUS, z: (r() * 2 - 1) * SEED_RADIUS };
  }

  // An Expand child is seeded next to its parent, so new nodes grow outward from the selection
  // rather than dropping near the origin.
  function seedChild(id: string, parentId: string): Point {
    const parent = layout.getNodePosition(parentId);
    const offset = seedPoint(id);
    return {
      x: parent.x + offset.x * EXPAND_OFFSET,
      y: parent.y + offset.y * EXPAND_OFFSET,
      z: (parent.z ?? 0) + offset.z * EXPAND_OFFSET,
    };
  }

  function parentOf(id: string): string | null {
    for (const l of model.links) {
      if (l.b === id && known.has(l.a)) return l.a;
    }
    return null;
  }

  function fillGraph(): void {
    graph.beginUpdate();
    for (const t of model.things) {
      const node = graph.addNode(t.id) as SeedableNode;
      node.position = seedPoint(t.id);
      known.add(t.id);
    }
    for (const l of model.links) {
      graph.addLink(l.a, l.b);
      knownLinks.add(l.id);
    }
    graph.endUpdate();
  }

  fillGraph();
  const layout: Layout<Graph> = createLayout(graph, { dimensions: 3 });

  // One more force, on the layout's own stage list: pull every free body toward the origin. Without
  // it the layout never settles (an unlinked node flies off), so a re-run would keep moving.
  layout.simulator.addHostStep('centre', {
    run(sim: PhysicsSimulator) {
      for (const b of sim.bodies) {
        if (b.isPinned) continue;
        b.force.x = b.force.x + -CENTER_PULL * b.pos.x;
        b.force.y = b.force.y + -CENTER_PULL * b.pos.y;
        b.force.z = (b.force.z ?? 0) + -CENTER_PULL * (b.pos.z ?? 0);
      }
    },
    reads: ['pos'],
    writes: ['force'],
  });

  // One centre and one scale, from the natural layout. Read positions through them: the cloud is
  // shown at FIT_RADIUS without ever writing that back into ngraph.
  function measureFit(): void {
    if (fitLocked) return;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    let n = 0;
    for (const id of known) {
      const p = layout.getNodePosition(id);
      cx += p.x;
      cy += p.y;
      cz += p.z ?? 0;
      n++;
    }
    if (n === 0) {
      fitScale = 1;
      fitCentre = { x: 0, y: 0, z: 0 };
      return;
    }
    cx /= n;
    cy /= n;
    cz /= n;
    let max = 0;
    for (const id of known) {
      const p = layout.getNodePosition(id);
      const d = Math.hypot(p.x - cx, p.y - cy, (p.z ?? 0) - cz);
      if (d > max) max = d;
    }
    fitScale = max > 0 ? FIT_RADIUS / max : 1;
    fitCentre = { x: cx, y: cy, z: cz };
  }

  function readPositions(): void {
    for (const id of known) {
      const p = layout.getNodePosition(id);
      pos.set(id, {
        x: fitCentre.x + (p.x - fitCentre.x) * fitScale,
        y: fitCentre.y + (p.y - fitCentre.y) * fitScale,
        z: fitCentre.z + ((p.z ?? 0) - fitCentre.z) * fitScale,
      });
    }
  }

  function runSteps(): void {
    for (let i = 0; i < LAYOUT_STEPS; i++) layout.step();
  }

  // Freeze the ids that are already placed for one re-run, so only the new nodes move. User pins
  // are left pinned and everything else is released afterwards.
  function frozen(ids: readonly string[], body: () => void): void {
    const restore: string[] = [];
    for (const id of ids) {
      const node = graph.getNode(id);
      if (node && !layout.isNodePinned(node)) {
        layout.pinNode(node, true);
        restore.push(id);
      }
    }
    body();
    for (const id of restore) {
      const node = graph.getNode(id);
      if (node) layout.pinNode(node, false);
    }
  }

  function sync(): void {
    const placed = [...known];
    graph.beginUpdate();
    for (const t of model.things) {
      if (known.has(t.id)) continue;
      const node = graph.addNode(t.id) as SeedableNode;
      const parent = parentOf(t.id);
      node.position = parent ? seedChild(t.id, parent) : seedPoint(t.id);
      known.add(t.id);
    }
    for (const l of model.links) {
      if (knownLinks.has(l.id)) continue;
      graph.addLink(l.a, l.b);
      knownLinks.add(l.id);
    }
    graph.endUpdate();
    if (laidOut) {
      // The cloud has settled once. Freeze it for the re-run: adding a node or a link must not
      // move the scene, so only the new nodes are laid out.
      frozen(placed, runSteps);
    } else {
      runSteps();
      measureFit();
      laidOut = true;
    }
    readPositions();
  }

  function pin(id: string, pinned: boolean): void {
    const node = graph.getNode(id);
    if (node) layout.pinNode(node, pinned);
  }

  function put(id: string, pos: { x: number; z: number }): void {
    graph.beginUpdate();
    let node = graph.getNode(id) as SeedableNode | undefined;
    if (!node) {
      node = graph.addNode(id) as SeedableNode;
      known.add(id);
    }
    node.position = { x: pos.x, y: 0, z: pos.z };
    graph.endUpdate();
    layout.setNodePosition(id, pos.x, 0, pos.z);
    const placed = graph.getNode(id);
    if (placed) layout.pinNode(placed, true);
    readPositions();
  }

  function remove(id: string): void {
    if (!graph.getNode(id)) return;
    graph.removeNode(id);
    known.delete(id);
    pos.delete(id);
    readPositions();
  }

  function setFit(scale: number): void {
    fitScale = scale;
    fitCentre = { x: 0, y: 0, z: 0 };
    fitLocked = true;
    readPositions();
  }

  // One settle of the unpinned things only. ngraph keeps a pinned body fixed, so the placed things
  // (all of Build) hold their position and only a free node moves; the fit is left alone.
  function tidy(): void {
    runSteps();
    readPositions();
  }

  function reset(): void {
    graph.clear();
    known.clear();
    knownLinks.clear();
    pos.clear();
    laidOut = false;
    fillGraph();
    runSteps();
    measureFit();
    laidOut = true;
    readPositions();
  }

  sync();

  return {
    graph,
    sync,
    pin,
    isPinned(id) {
      const node = graph.getNode(id);
      return node ? layout.isNodePinned(node) : false;
    },
    position(id) {
      return pos.get(id) ?? { x: 0, y: 0, z: 0 };
    },
    positions() {
      return new Map(pos);
    },
    wish(kind, args) {
      if (kind === 'lock') pin(args.id, true);
    },
    place: put,
    move: put,
    remove,
    setFit,
    tidy,
    reset,
  };
}
