// The channel table. Every visual in the spike must map to exactly one row here; a channel may
// serve only one meaning. Rows with `drawn: false` wait for the sim feature that needs them.
// A mark with both a status and a held state shows the status hue (a waiting producer that is on).
// Meanings only: the looks (colours, glyphs, shapes) are the theme's (theme.ts), and checkTheme holds it to them.
//
// Pure: no three.js and no DOM.

export type Meaning =
  | 'structure'
  | 'role'
  | 'status'
  | 'unknown'
  | 'held'
  | 'magnitude'
  | 'progress'
  | 'quantity'
  | 'selection'
  | 'stale'
  | 'duration'
  | 'loop'
  | 'event'
  | 'recentEvent'
  | 'linkKind'
  | 'direction'
  | 'failureExit'
  | 'tourFocus'
  | 'pinned';

export type Channel =
  | 'position'
  | 'shape'
  | 'hue'
  | 'glyph'
  | 'hollow'
  | 'value'
  | 'size'
  | 'fill'
  | 'countBadge'
  | 'halo'
  | 'hatch'
  | 'ageStamp'
  | 'drainArc'
  | 'ring'
  | 'motion'
  | 'afterMark'
  | 'lineTexture'
  | 'linePath'
  | 'arrowhead'
  | 'barEnd'
  | 'strokeWeight'
  | 'opacity'
  | 'pinMark';

export interface ChannelRow {
  channels: readonly Channel[];
  /** True when this PR draws it. False rows are data only: nothing in today's sim has them. */
  drawn: boolean;
  note: string;
}

export const CHANNELS: Readonly<Record<Meaning, ChannelRow>> = {
  structure: { channels: ['position'], drawn: true, note: 'zone and position: structure and order' },
  role: { channels: ['shape'], drawn: true, note: 'the form of a mark' },
  status: {
    channels: ['hue', 'glyph'],
    drawn: true,
    note: 'ok, pending, failed, expired: a status hue plus a glyph, never hue alone',
  },
  unknown: { channels: ['hollow'], drawn: false, note: 'unknown or absent: a hollow outline with no hue' },
  held: { channels: ['value'], drawn: true, note: 'a held state is on: a lit, brighter neutral mark' },
  magnitude: { channels: ['size'], drawn: true, note: 'how big, from weight only' },
  progress: { channels: ['fill'], drawn: false, note: 'how far along' },
  quantity: {
    channels: ['countBadge'],
    drawn: true,
    note: "a Store's count, or a queue's count/capacity such as 12/20, plus +n held at the source",
  },
  selection: { channels: ['halo'], drawn: true, note: 'an outline halo around the selected mark' },
  stale: { channels: ['hatch', 'ageStamp'], drawn: false, note: 'old data: a hatch plus its age' },
  duration: {
    channels: ['drainArc'],
    drawn: true,
    note: 'a Wait: a 270° arc around its mark, the track while empty, filled as far as its oldest item has gone',
  },
  loop: {
    channels: ['ring'],
    drawn: true,
    note: 'a loop through a Wait: a still ring at its centre, one tick-mark',
  },
  event: {
    channels: ['motion'],
    drawn: true,
    note: 'something happened now: a token travels each link of the chain, one hop after another, in its key colour; the thing it reaches lights and swells once',
  },
  recentEvent: { channels: ['afterMark'], drawn: true, note: 'something happened in the last second: a static mark' },
  linkKind: {
    channels: ['lineTexture', 'linePath', 'barEnd'],
    drawn: true,
    note: 'flow solid, cause dashed arc, wish dotted, related plain; a clears-when link ends in a bar',
  },
  direction: { channels: ['arrowhead'], drawn: true, note: 'which way a carrying link points' },
  failureExit: { channels: ['strokeWeight'], drawn: false, note: 'a failure exit: a thin stroke, never low alpha' },
  tourFocus: { channels: ['opacity'], drawn: false, note: 'the tour dims what is out of focus' },
  pinned: { channels: ['pinMark'], drawn: true, note: 'Explore only: the layout pinned this thing' },
};

/** How long an event's static after-mark stays. */
export const AFTER_MARK_MS = 1000;
/** At most 3 visual changes per second per mark: a shown value is held at least this long. */
export const MIN_CHANGE_MS = 334;

export interface Shown<T> {
  value: T;
  at: number;
}

/** The 3 Hz clamp. `at` is when the shown value last changed. */
export function clampChange<T>(prev: Shown<T> | undefined, want: T, now: number): Shown<T> {
  if (!prev) return { value: want, at: now };
  if (want === prev.value) return prev;
  if (now - prev.at >= MIN_CHANGE_MS) return { value: want, at: now };
  return prev;
}

export function afterMarkVisible(roseAt: number | undefined, now: number): boolean {
  return roseAt !== undefined && now - roseAt < AFTER_MARK_MS;
}
