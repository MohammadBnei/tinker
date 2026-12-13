import { describe, expect, test } from 'bun:test';
import { RULE_FNS, RULES, type RuleSelf, ruleText } from './rules';

const off: RuleSelf = { on: false, mem: 0, prev: false };

function run(rule: keyof typeof RULE_FNS, inputs: boolean[], self: RuleSelf = off, pressed = false, tick = 1) {
  return RULE_FNS[rule](inputs, self, pressed, tick);
}

describe('rules', () => {
  test('the table has every rule', () => {
    expect([...RULES].sort()).toEqual(['and', 'button', 'clock', 'counter', 'hold', 'latch', 'not', 'relay', 'wait']);
  });

  test('relay: on if any input is on', () => {
    expect(run('relay', []).on).toBe(false);
    expect(run('relay', [false, false]).on).toBe(false);
    expect(run('relay', [false, true]).on).toBe(true);
  });

  test('and: at least 2 inputs, all on', () => {
    expect(run('and', []).on).toBe(false);
    expect(run('and', [true]).on).toBe(false);
    expect(run('and', [true, false]).on).toBe(false);
    expect(run('and', [true, true]).on).toBe(true);
    expect(run('and', [true, true, true]).on).toBe(true);
  });

  test('not: on if no input is on; 0 inputs is on', () => {
    expect(run('not', []).on).toBe(true);
    expect(run('not', [false, false]).on).toBe(true);
    expect(run('not', [true]).on).toBe(false);
  });

  test('button: on for 2 ticks after a press, then off; a re-press resets', () => {
    const first = run('button', [], off, true);
    expect(first).toEqual({ on: true, mem: 2 });
    const second = run('button', [], { on: true, mem: 2, prev: false }, false);
    expect(second).toEqual({ on: true, mem: 1 });
    const third = run('button', [], { on: true, mem: 1, prev: false }, false);
    expect(third).toEqual({ on: false, mem: 0 });
    const redo = run('button', [], { on: false, mem: 1, prev: false }, true);
    expect(redo).toEqual({ on: true, mem: 2 });
  });

  test('clock: on for 1 tick every 4 ticks', () => {
    expect(run('clock', [], off, false, 3).on).toBe(false);
    expect(run('clock', [], off, false, 4).on).toBe(true);
    expect(run('clock', [], off, false, 5).on).toBe(false);
    expect(run('clock', [], off, false, 8).on).toBe(true);
  });

  test('clock: period and phase', () => {
    const fires = (period?: number, phase?: number): number[] =>
      [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((tick) => RULE_FNS.clock([], off, false, tick, { period, phase }).on);
    expect(fires()).toEqual([4, 8]); // the defaults: period 4, phase 0
    expect(fires(4, 1)).toEqual([1, 5, 9]); // tick % 4 === 1
    expect(fires(3, 2)).toEqual([2, 5, 8]); // tick % 3 === 2
    expect(fires(1)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]); // every tick
  });

  test('hold: set by an input, kept, cleared by a clear input; clear wins', () => {
    const held: RuleSelf = { on: true, mem: 1, prev: false };
    expect(run('hold', [])).toEqual({ on: false, mem: 0 });
    expect(run('hold', [false, true])).toEqual({ on: true, mem: 1 });
    // no input: it keeps its state
    expect(run('hold', [false], held)).toEqual({ on: true, mem: 1 });
    // a clear input turns it off
    expect(RULE_FNS.hold([false], held, false, 1, { clearOn: [true] })).toEqual({ on: false, mem: 0 });
    // set and clear in the same tick: clear wins
    expect(RULE_FNS.hold([true], off, false, 1, { clearOn: [false, true] })).toEqual({ on: false, mem: 0 });
    // a press is ignored
    expect(run('hold', [], off, true)).toEqual({ on: false, mem: 0 });
  });

  test('latch: flips on a rising edge only', () => {
    // rise: input on, prev off -> mem 0 -> 1
    expect(run('latch', [true], off)).toEqual({ on: true, mem: 1 });
    // held on, prev on -> no rise, stays
    expect(run('latch', [true], { on: true, mem: 1, prev: true })).toEqual({ on: true, mem: 1 });
    // falls, prev on -> no rise, stays on
    expect(run('latch', [false], { on: true, mem: 1, prev: true })).toEqual({ on: true, mem: 1 });
    // all-off, prev off -> stays on
    expect(run('latch', [false], { on: true, mem: 1, prev: false })).toEqual({ on: true, mem: 1 });
    // rises again -> mem 1 -> 0
    expect(run('latch', [true], { on: true, mem: 1, prev: false })).toEqual({ on: false, mem: 0 });
  });

  test('counter: counts rising edges, fires at 3 and resets', () => {
    const r1 = run('counter', [true], off);
    expect(r1).toEqual({ on: false, mem: 1 });
    // held on -> no rise
    const held = run('counter', [true], { on: false, mem: 1, prev: true });
    expect(held).toEqual({ on: false, mem: 1 });
    const r2 = run('counter', [true], { on: false, mem: 1, prev: false });
    expect(r2).toEqual({ on: false, mem: 2 });
    const r3 = run('counter', [true], { on: false, mem: 2, prev: false });
    expect(r3).toEqual({ on: true, mem: 0 });
  });

  test('wait: on if any input was on one tick earlier', () => {
    expect(run('wait', []).on).toBe(false);
    expect(run('wait', [false]).on).toBe(false);
    expect(run('wait', [true, false]).on).toBe(true);
  });

  test('ruleText uses the real delay and period', () => {
    expect(ruleText('wait', 4)).toBe('on 4 ticks after its input');
    expect(ruleText('wait')).toBe('on 1 tick after its input');
    expect(ruleText('clock')).toBe('on once every 4 ticks');
  });
});
