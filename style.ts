// The look channels, computed in one place. Pure: no three.js import, so it runs under `bun test`.
// `styleOf(thing, state) -> Look` is the only thing that decides form, size, status, lit, halo and
// opacity. Each Look field writes one channel of the table in `channels.ts`.

import type { Channel } from './channels';
import type { Health, Thing, ThingKind } from './model';
import type { Status } from './present';

export type Form = 'orb' | 'cube' | 'slab' | 'spike' | 'ring';
export type Mode = 'explore' | 'build';

export interface Look {
  form: Form; // role -> shape
  size: number; // magnitude -> size, from weight only
  status: Status | null; // status -> hue (+ the card glyph); null = no status
  lit: boolean; // held -> value
  halo: boolean; // selection -> halo
  opacity: number; // tourFocus -> opacity; always 1 until tours exist
}

/** Each Look field writes exactly one channel of the table in channels.ts. */
export const LOOK_CHANNEL: Readonly<Record<keyof Look, Channel>> = {
  form: 'shape',
  size: 'size',
  status: 'hue',
  lit: 'value',
  halo: 'halo',
  opacity: 'opacity',
};

/**
 * What the sim tells the renderer: who is on, who just turned on, the tick's fraction, the queued
 * flow links' items and held items (by `queueId`, as in `SimState`), and the waiting producers.
 */
export interface SimInfo {
  on: ReadonlySet<string>;
  rose: ReadonlySet<string>;
  frac: number;
  queues: Readonly<Record<string, readonly string[]>>;
  held: Readonly<Record<string, readonly string[]>>;
  waiting: ReadonlySet<string>;
  /** The `''` mem of every thing, for a wait's filling arc. */
  mem?: Readonly<Record<string, number>>;
}

export interface StyleState {
  selected: string | null;
  mode?: Mode;
  sim?: SimInfo | null;
}

export const FORM_OF: Record<ThingKind, Form> = {
  star: 'orb',
  service: 'cube',
  moment: 'slab',
  tension: 'spike',
  machine: 'ring',
};

export const MIN_SIZE = 0.6;
export const MAX_SIZE = 1.6;

function clamp01(n: number): number {
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

function baseSize(thing: Thing): number {
  return MIN_SIZE + clamp01(thing.weight) * (MAX_SIZE - MIN_SIZE);
}

/**
 * Explore's seeded health, read as a status. In Build the sim knows a producer waiting on a full
 * queue (`waitingIds`): pending; and the two outcomes a preset can set: an outcome thing that is on
 * is ok for a win and failed for a fail. Build has no expired.
 */
export const HEALTH_STATUS: Readonly<Record<Health, Status>> = { ok: 'ok', warn: 'pending', down: 'failed' };

export function statusOf(thing: Thing, mode: Mode, sim?: SimInfo | null): Status | null {
  if (mode === 'explore') return HEALTH_STATUS[thing.health];
  if (thing.outcome && sim?.on.has(thing.id)) return thing.outcome === 'win' ? 'ok' : 'failed';
  return sim?.waiting.has(thing.id) ? 'pending' : null;
}

export function styleOf(thing: Thing, state: StyleState): Look {
  const mode = state.mode ?? 'explore';
  return {
    form: FORM_OF[thing.kind],
    size: baseSize(thing),
    status: statusOf(thing, mode, state.sim),
    lit: mode === 'build' && (state.sim?.on.has(thing.id) ?? false),
    halo: state.selected === thing.id,
    opacity: 1,
  };
}
