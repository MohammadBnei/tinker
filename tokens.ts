// The page's pace and the identity colours of its tokens. Pure: no three.js and no DOM, so it runs under `bun test`.

import { KEY_HUE, KEY_SLOTS, TOKEN_COLOUR } from './theme';

export type Speed = '0.5' | '1' | '4' | 'max';
export const SPEEDS: readonly Speed[] = ['0.5', '1', '4', 'max'];
export const DEFAULT_SPEED: Speed = '1';
/** Owner decision (a): 1× is one tick per second, so the old fixed 250 ms pace is 4× (live too). */
export const ONE_X_TICK_MS = 1000;
/** The shortest time between two ticks at each speed. */
export const TICK_MS: Readonly<Record<Speed, number>> = {
  '0.5': ONE_X_TICK_MS * 2,
  '1': ONE_X_TICK_MS,
  '4': ONE_X_TICK_MS / 4,
  max: 50,
};
/** How long one hop of a token takes at each speed. Max keeps a short visible hop, so a streak shows. */
export const HOP_MS: Readonly<Record<Speed, number>> = {
  '0.5': ONE_X_TICK_MS * 1.2,
  '1': ONE_X_TICK_MS * 0.6,
  '4': ONE_X_TICK_MS * 0.15,
  max: 80,
};
export function isSpeed(v: unknown): v is Speed {
  return v === '0.5' || v === '1' || v === '4' || v === 'max';
}

/** An item's colour: its identity slot's hue in the theme (no slot: the token neutral). */
export function keyColour(slot: number | undefined): number {
  return slot === undefined ? TOKEN_COLOUR : KEY_HUE[KEY_SLOTS[slot]];
}

/** A wait's fill: 0 while empty, else the highest set bit of `mem`, over the wait's length. */
export function waitProgress(mem: number, delay: number): number {
  if (delay <= 1 || mem <= 0) return 0;
  return (31 - Math.clz32(mem) + 1) / delay;
}
