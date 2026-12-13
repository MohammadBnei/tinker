// The rule table: one pure function per rule. No three.js and no DOM, so it runs under `bun test`.
//
// A rule is a When: given its inputs and its own state, it says what the thing does on the tick
// being computed. A rule normally sees its inputs' values for that same tick (a link carries no
// time); a `wait` sees the previous tick's, and that is the whole point of a wait. `prev` is the OR
// the rule saw on the previous step (the sim sets prev' = any(inputs)), so `rise` here is "an input
// just went from all-off to some-on".

export type Rule = 'button' | 'clock' | 'relay' | 'and' | 'not' | 'latch' | 'counter' | 'wait' | 'hold';

export interface RuleSelf {
  on: boolean;
  mem: number;
  /** The OR of this thing's inputs one tick earlier. */
  prev: boolean;
}

export interface RuleResult {
  on: boolean;
  mem: number;
}

/** The extra a rule may read. Every field is optional, so a call without it means the defaults. */
export interface RuleCtx {
  /** One boolean per incoming clear link (`SimLink.clear`), in graph link order. Only `hold` reads it. */
  clearOn?: readonly boolean[];
  /** A clock's period in ticks, an integer >= 1. Default `CLOCK_PERIOD`. */
  period?: number;
  /** A clock's phase, an integer in [0, period). Default 0. */
  phase?: number;
  /**
   * A wait's length in ticks, an integer in [1, DELAY_MAX]. Default 1. Only `wait` reads it.
   */
  delay?: number;
}

export type RuleFn = (
  inputsOn: readonly boolean[],
  self: RuleSelf,
  pressed: boolean,
  tick: number,
  ctx?: RuleCtx,
) => RuleResult;

/** What a rule does, in the thing's real numbers: a wait's delay, a clock's default period. */
export function ruleText(rule: Rule, delay?: number): string {
  const d = Math.max(1, Math.min(Math.floor(delay ?? 1), DELAY_MAX));
  const texts: Record<Rule, string> = {
    button: 'on for 2 ticks when pressed',
    clock: `on once every ${CLOCK_PERIOD} ticks`,
    relay: 'on while any input is on',
    and: 'on while all inputs are on',
    not: 'on while no input is on',
    latch: 'flips on each new input',
    counter: 'on at every 3rd input',
    wait: `on ${d} tick${d === 1 ? '' : 's'} after its input`,
    hold: 'stays on once set, until cleared',
  };
  return texts[rule];
}

export const RULES: readonly Rule[] = ['button', 'clock', 'relay', 'and', 'not', 'latch', 'counter', 'wait', 'hold'];

/** The clock period when a thing declares none: today's `tick % 4`. */
export const CLOCK_PERIOD = 4;

/** A wait's `mem` is a bit register of `delay - 1` bits, so a wait is at most this many ticks. */
export const DELAY_MAX = 16;

/**
 * The rules a link into which is delayed by one tick: `plan` treats a link into a thing whose rule
 * is in this set as delayed. Never compare to `'wait'` directly.
 */
export const DELAY_RULES: ReadonlySet<Rule> = new Set(['wait']);

function anyOf(inputsOn: readonly boolean[]): boolean {
  return inputsOn.some(Boolean);
}

export const RULE_FNS: Record<Rule, RuleFn> = {
  // On for 2 ticks after a press, then off. Inputs are ignored; a re-press resets the count.
  button: (_inputs, self, pressed) => {
    const mem = pressed ? 2 : Math.max(self.mem - 1, 0);
    return { on: mem > 0, mem };
  },
  // On for 1 tick every `period` ticks, at the ticks where tick % period === phase. Inputs are ignored.
  clock: (_inputs, _self, _pressed, tick, ctx) => ({
    on: tick % (ctx?.period ?? CLOCK_PERIOD) === (ctx?.phase ?? 0),
    mem: 0,
  }),
  // On if any input is on.
  relay: (inputs) => ({ on: anyOf(inputs), mem: 0 }),
  // On if it has at least 2 inputs and all are on.
  and: (inputs) => ({ on: inputs.length >= 2 && inputs.every(Boolean), mem: 0 }),
  // On if no input is on (0 inputs is always on).
  not: (inputs) => ({ on: !anyOf(inputs), mem: 0 }),
  // Flips mem on a rising edge of any input; on if mem === 1.
  latch: (inputs, self) => {
    const rise = anyOf(inputs) && !self.prev;
    const mem = rise ? 1 - self.mem : self.mem;
    return { on: mem === 1, mem };
  },
  // Counts rising edges of the OR of its inputs in mem; on for 1 tick at 3, then resets.
  counter: (inputs, self) => {
    const rise = anyOf(inputs) && !self.prev;
    const c = self.mem + (rise ? 1 : 0);
    if (c >= 3) return { on: true, mem: 0 };
    return { on: false, mem: c };
  },
  // A wait is on when any input was on `delay` ticks earlier: the step feeds a wait its inputs from
  // tick t, so its output at t+1 is a one-tick delay by default. Bit 0 of `mem` is the input the
  // wait saw last step, bit k the one k steps before; delay 1 keeps `mem` at 0, exactly as before.
  wait: (inputs, self, _pressed, _tick, ctx) => {
    const x = anyOf(inputs);
    const d = Math.max(1, Math.min(Math.floor(ctx?.delay ?? 1), DELAY_MAX));
    if (d === 1) return { on: x, mem: 0 };
    const on = ((self.mem >> (d - 2)) & 1) === 1;
    const mem = ((self.mem << 1) | (x ? 1 : 0)) & ((1 << (d - 1)) - 1);
    return { on, mem };
  },
  // A held claim: set by any input, cleared by any clear input, else it keeps its state. Clear
  // wins when both are on in the same tick. mem mirrors on (1 or 0).
  hold: (inputs, self, _pressed, _tick, ctx) => {
    const on = !anyOf(ctx?.clearOn ?? []) && (anyOf(inputs) || self.on);
    return { on, mem: on ? 1 : 0 };
  },
};

export function ruleOf(rule: Rule): RuleFn {
  return RULE_FNS[rule] ?? RULE_FNS.relay;
}
