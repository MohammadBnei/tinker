// The learning ladder (owner, 2026-12-12): preset worlds, each adding one concept to the one before, with a small
// task and a check, as Human Resource Machine and Opus Magnum teach one mechanic a level. These are fixtures built
// from the engine's existing features (worlds.ts builders), not engine features. Plain words through step 10;
// real-world words (machine, pod, Pending) from step 11; step 22 is the full cluster preset, step 23 hands over to
// services. Every task is an action the check reads off the world and the log (never the UI).
// Labels are plain names; the numbers a learner needs are in the intro. Each step's canonical solution is a story
// under scenarios/ladder/, replayed by ladder.test.ts, which also plays a near miss per step that must not pass.
//
// A page lists these next to the other presets with `{ ...WORLD_PRESETS, ...LADDER_PRESETS }`.

import type { Item, WorldEvent, WorldShape } from './world';
import { CLUSTER, cause, flow, notCause, online, preset, SERVICES, source, state, thing, when, wish } from './worlds';

export interface LadderStep {
  /** The preset name, `ladder-<n>`; a story's `preset`. */
  id: string;
  title: string;
  /** The one new idea this step adds. */
  concept: string;
  /** What the player is asked to do or answer. */
  task: string;
  /** One or two plain lines shown before the step starts. */
  intro: string;
  /** The answer in plain words, for a page to reveal once the check passes. */
  answer: string;
  /**
   * A question no action can show (a count read off the clock), for a page to ask as a multiple choice: `answer`
   * is one of `options`. The check never reads it; the task stays an action.
   */
  choices?: { question: string; options: readonly string[]; answer: string };
  /** Pass when the world (and this run's log) shows the task done. */
  check: (world: WorldShape, log: readonly WorldEvent[]) => boolean;
  world: WorldShape;
}

// The player presses as the owner, the one actor that also turns switches, so every why card ends at "owner".
const OWNER_MARK = thing('owner', 'you (the owner)', -9, 6);
const START = thing('start', 'start', -9, 0, source);
const PRESS = wish('owner', 'start');
const END = thing('end', 'end', 9, 0, { outcome: 'win' });

const itemOf = (w: WorldShape, subject: string): Item | undefined => w.items.find((i) => i.subject === subject);
const won = (w: WorldShape, subject: string): boolean => itemOf(w, subject)?.ending === 'win';
const holds = (w: WorldShape, node: string): boolean => w.claims.some((c) => c.node === node && c.key === '');
const subjectOf = (key: string): string => key.slice(0, key.lastIndexOf('@'));
const spawnedAt = (log: readonly WorldEvent[], key: string): number | undefined =>
  log.find((e) => e.t === 'spawned' && e.key === key)?.tick;
/** Ticks from spawn to a win, for every item that won in this run. */
const trips = (log: readonly WorldEvent[]): number[] =>
  log.flatMap((e) => (e.t === 'ended' && e.outcome === 'win' ? [e.tick - (spawnedAt(log, e.key) ?? e.tick)] : []));
const reached = (log: readonly WorldEvent[], subject: string, at: (node: string) => boolean): boolean =>
  log.some((e) => e.t === 'arrived' && subjectOf(e.key) === subject && at(e.at));
const claimOn = (log: readonly WorldEvent[], node: string): number | undefined =>
  log.find((e) => e.t === 'claim' && e.node === node && e.on)?.tick;
/** The tick of the last `node` on-claim strictly before `before`. */
const lastClaimOnBefore = (log: readonly WorldEvent[], node: string, before: number): number | undefined =>
  log.findLast((e) => e.t === 'claim' && e.node === node && e.on && e.tick < before)?.tick;
const firstOff = (log: readonly WorldEvent[], nodes: readonly string[]): number | undefined =>
  log.find((e) => e.t === 'claim' && nodes.includes(e.node) && !e.on)?.tick;
const firstWin = (log: readonly WorldEvent[]): number | undefined =>
  log.find((e) => e.t === 'ended' && e.outcome === 'win')?.tick;

// 1. One item crosses start → B → end, one hop a tick.
const STEP1 = preset(1, [OWNER_MARK, START, thing('b', 'B', 0, 0), END], [PRESS, flow('start', 'b'), flow('b', 'end')]);

// 2. A switch on the way: the item waits until the gate is open.
const STEP2 = preset(
  1,
  [OWNER_MARK, START, thing('b', 'B', 0, 0), thing('gate', 'gate open', 0, -6, state), END],
  [PRESS, flow('start', 'b'), flow('b', 'end', ['gate'])],
);

// 3. A switch that starts on: the way is open until the owner turns it off.
const STEP3 = preset(
  1,
  [OWNER_MARK, START, thing('b', 'B', 0, 0), thing('light', 'light on', 0, -6, online), END],
  [PRESS, flow('start', 'b'), flow('b', 'end', ['light'])],
);

// 4. A timer: the oven keeps an item a number of ticks.
const STEP4 = preset(
  1,
  [OWNER_MARK, START, thing('oven', 'oven', 0, 0, { params: { delay: 3 } }), END],
  [PRESS, flow('start', 'oven'), flow('oven', 'end')],
);

// 5. Two exits: the item takes the first open one, in order; the first road starts shut. The exits are named by
// their order, not a compass point (play-test round 4: "north" was drawn on the right).
const STEP5 = preset(
  1,
  [
    OWNER_MARK,
    START,
    thing('fork', 'fork', 0, 0),
    thing('first-open', 'first road open', 0, -6, state),
    thing('first', 'first exit', 9, -4, { outcome: 'win' }),
    thing('second', 'second exit', 9, 4, { outcome: 'win' }),
  ],
  [PRESS, flow('start', 'fork'), flow('fork', 'first', ['first-open']), flow('fork', 'second')],
);

// 6. Room: the bench holds 2 items, each for 4 ticks; a third item waits at the start.
const STEP6 = preset(
  1,
  [OWNER_MARK, START, thing('bench', 'bench', 0, 0, { params: { capacity: 2, delay: 4 } }), END],
  [PRESS, flow('start', 'bench'), flow('bench', 'end')],
);

// 7. A cause chain over 2 hops: the switch makes the wire live, the wire lights the lamp, the lamp opens the way.
const STEP7 = preset(
  1,
  [
    OWNER_MARK,
    START,
    thing('hall', 'dark hall', 0, 0),
    thing('switch', 'switch on', -6, -10, state),
    when('wire', 'any', 'wire live', -2, -8),
    when('lamp', 'any', 'lamp lit', 2, -6),
    END,
  ],
  [PRESS, flow('start', 'hall'), flow('hall', 'end', ['lamp']), cause('switch', 'wire'), cause('wire', 'lamp')],
);

// 8. Quorum: 2 of 3 helpers must be on for the door to open. All three start on (step 3).
const STEP8 = preset(
  1,
  [
    OWNER_MARK,
    START,
    thing('hall', 'hall', 0, 0),
    thing('h1', 'helper 1 on', -6, -12, online),
    thing('h2', 'helper 2 on', -2, -12, online),
    thing('h3', 'helper 3 on', 2, -12, online),
    when('door', 'all', 'door open', 0, -6, { k: 2 }),
    END,
  ],
  [
    PRESS,
    flow('start', 'hall'),
    flow('hall', 'end', ['door']),
    cause('h1', 'door'),
    cause('h2', 'door'),
    cause('h3', 'door'),
  ],
);

// 9. NOT: the alarm rings while the power is off (a cause read as NOT, the bar end).
const STEP9 = preset(
  1,
  [
    OWNER_MARK,
    START,
    thing('b', 'B', 0, 0),
    thing('power', 'power on', -4, -10, online),
    when('alarm', 'any', 'alarm', 0, -6),
    END,
  ],
  [PRESS, flow('start', 'b'), flow('b', 'end', ['alarm']), notCause('power', 'alarm')],
);

// 10. A wait: "warm" holds once the heater has been on 3 ticks.
const STEP10 = preset(
  1,
  [
    OWNER_MARK,
    START,
    thing('b', 'B', 0, 0),
    thing('heater', 'heater on', -4, -10, state),
    when('warm', 'wait', 'warm', 0, -6, { delay: 3 }),
    END,
  ],
  [PRESS, flow('start', 'b'), flow('b', 'end', ['warm']), cause('heater', 'warm')],
);

// From step 11 items are pods and places are machines. Each step adds one idea: the words (11), pods already
// running (12), a machine not ready (13), pods moving (14), spreading (15), pinned (16), Terminating (17), quorum
// (18), 10 s ticks (19), the toleration (20), etcd on the control planes (21), the real cluster (22).
const POD_OWNER = thing('owner', 'you (the owner)', -14, 12);
const POD_SOURCE = thing('new', 'new pod', -14, -4, source);
const PENDING = thing('pending', 'Pending', -6, -4);
const PRESS_POD = wish('owner', 'new');
const pod = (subject: string, at: string, from = 'new'): Item => ({ subject, version: 1, at, since: 0, from });
/** A plain machine node that holds 2 pods (steps 11 and 12: no switch yet); the caller adds the way in from Pending. */
const box = (s: string, x: number): WorldShape['nodes'][number] =>
  thing(`m${s}`, `machine-${s}`, x, 4, { params: { capacity: 2 } });

interface MachineOpts {
  /** Ticks off before the machine is not ready. */
  notReady?: number;
  /** Ticks not ready before its pods leave (the toleration, step 20); none: they leave once it is not ready. */
  tolerate?: number;
  /** Extra guard terms on every way in and out (the quorum, step 18). */
  gate?: string[];
  name?: string;
}
/**
 * A machine from step 13 (it serves steps 13 and 18 to 21): its online switch, "not ready" once it has been off `notReady` ticks (a wait over NOT
 * online, steps 9 and 10), the way in from Pending while it is NOT not ready, and `leave`, the way out to Pending
 * once it is not ready (or its toleration is over).
 */
const machine = (s: string, x: number, o: MachineOpts = {}) => {
  const { notReady = 3, tolerate, gate = [], name = `machine-${s}` } = o;
  const z = tolerate ? [19, 14] : [16, 11];
  const nodes: WorldShape['nodes'] = [
    thing(`m${s}`, name, x, 4, { params: { capacity: 2 } }),
    thing(`up${s}`, `${name} online`, x, z[0], online),
    when(`nr${s}`, 'wait', `${name} not ready`, x, z[1], { delay: notReady }),
  ];
  const links: WorldShape['links'] = [notCause(`up${s}`, `nr${s}`), flow('pending', `m${s}`, [`!nr${s}`, ...gate])];
  const out = tolerate ? `tol${s}` : `nr${s}`;
  if (tolerate) {
    nodes.push(when(out, 'wait', `${name} toleration over`, x, 9, { delay: tolerate }));
    links.push(cause(`nr${s}`, out));
  }
  return { nodes, links, leave: flow(`m${s}`, 'pending', [out, ...gate]) };
};
const M1 = machine('1', 4);
const M2 = machine('2', 14);
const M3 = machine('3', 24);

// 11. The words: press "new pod" twice; Pending sends them to machine-1, which holds 2 (steps 1 and 6, renamed).
const STEP11 = preset(
  1,
  [POD_OWNER, POD_SOURCE, PENDING, box('1', 4)],
  [PRESS_POD, flow('new', 'pending'), flow('pending', 'm1')],
);

// 12. Pods already running: machine-1 starts full, so a new pod waits in Pending (steps 5 and 6).
const STEP12 = preset(
  1,
  [POD_OWNER, POD_SOURCE, PENDING, box('1', 4)],
  [PRESS_POD, flow('new', 'pending'), flow('pending', 'm1')],
  [pod('web', 'm1'), pod('db', 'm1')],
);

// 13. Not ready: machine-1 off 3 ticks is not ready, its two pods leave and wait in Pending, with nowhere to go.
const STEP13 = preset(
  1,
  [POD_OWNER, POD_SOURCE, PENDING, ...M1.nodes],
  [flow('new', 'pending'), ...M1.links, M1.leave],
  [pod('web', 'm1'), pod('db', 'm1')],
);

// 14. Two machines: the pods leave machine-1 and Pending sends them to machine-2, the one ready machine with room.
const STEP14 = preset(
  1,
  [POD_OWNER, POD_SOURCE, PENDING, ...M1.nodes, ...M2.nodes],
  [flow('new', 'pending'), ...M1.links, M1.leave, ...M2.links],
  [pod('web', 'm1'), pod('db', 'm1')],
);

// 15. Spreading: Pending sends each pod to the ready machine with the most room left (least-loaded), not the first.
const STEP15 = preset(
  1,
  [POD_OWNER, POD_SOURCE, { ...PENDING, route: 'least-loaded' }, ...M1.nodes, ...M2.nodes, ...M3.nodes],
  [flow('new', 'pending'), ...M1.links, M1.leave, ...M2.links, ...M3.links],
  [pod('web', 'm1'), pod('db', 'm1')],
);

// 16. Pinned: a way can take only the items of one source. The way out of machine-1 takes new pods only, so the
// pod pinned to machine-1's disk stays on it.
const PIN_SOURCE = thing('pin', 'new pinned pod', -14, 2, source);
const STEP16 = preset(
  1,
  [POD_OWNER, POD_SOURCE, PIN_SOURCE, PENDING, ...M1.nodes, ...M2.nodes],
  [flow('new', 'pending'), flow('pin', 'pending'), ...M1.links, flow('m1', 'pending', ['nr1'], 'new'), ...M2.links],
  [pod('web', 'm1'), pod('prometheus-0', 'm1', 'pin')],
);

// 17. Terminating: the pinned pod leaves a machine that is not ready for its own place, Terminating, and goes back
// once machine-1 is ready again.
const STEP17 = preset(
  1,
  [
    POD_OWNER,
    POD_SOURCE,
    PIN_SOURCE,
    PENDING,
    thing('term1', 'stuck Terminating on machine-1', 4, -4),
    ...M1.nodes,
    ...M2.nodes,
  ],
  [
    flow('new', 'pending'),
    flow('pin', 'pending'),
    ...M1.links,
    flow('m1', 'pending', ['nr1'], 'new'),
    flow('m1', 'term1', ['nr1'], 'pin'),
    flow('term1', 'm1', ['!nr1']),
    ...M2.links,
  ],
  [pod('web', 'm1'), pod('prometheus-0', 'm1', 'pin')],
);

// 18. Quorum gates the machines: while 2 of the 3 machines are online, pods move; with only 1 online, nothing moves.
const Q = ['quorum'];
const QM = [machine('1', 4, { gate: Q }), machine('2', 14, { gate: Q }), machine('3', 24, { gate: Q })];
const STEP18 = preset(
  1,
  [
    POD_OWNER,
    POD_SOURCE,
    PENDING,
    when('quorum', 'all', 'quorum: 2 of 3 online', 14, 24, { k: 2 }),
    ...QM.flatMap((m) => m.nodes),
  ],
  [
    flow('new', 'pending'),
    ...QM.flatMap((m) => m.links),
    cause('up1', 'quorum'),
    cause('up2', 'quorum'),
    cause('up3', 'quorum'),
    ...QM.map((m) => m.leave),
  ],
  [pod('web', 'm1'), pod('db', 'm1')],
);

// 19. Real time: step 14 at 10 s a tick, not ready after 50 s (Kubernetes' node-monitor grace).
const T1 = machine('1', 4, { notReady: 5 });
const T2 = machine('2', 14, { notReady: 5 });
const STEP19 = preset(
  10,
  [POD_OWNER, POD_SOURCE, PENDING, ...T1.nodes, ...T2.nodes],
  [flow('new', 'pending'), ...T1.links, T1.leave, ...T2.links],
  [pod('web', 'm1'), pod('db', 'm1')],
);

// 20. The toleration: a second wait (300 s) over not ready runs before the pods leave.
const TOL = { notReady: 5, tolerate: 30 };
const R1 = machine('1', 4, TOL);
const R2 = machine('2', 14, TOL);
const STEP20 = preset(
  10,
  [POD_OWNER, POD_SOURCE, PENDING, ...R1.nodes, ...R2.nodes],
  [flow('new', 'pending'), ...R1.links, R1.leave, ...R2.links],
  [pod('web', 'm1'), pod('db', 'm1')],
);

// 21. etcd: the quorum lives on the 3 control planes; a worker does not vote. Pods run on the worker.
const EM = [
  machine('1', 4, { ...TOL, gate: Q, name: 'control-1' }),
  machine('2', 14, { ...TOL, gate: Q, name: 'control-2' }),
  machine('3', 24, { ...TOL, gate: Q, name: 'control-3' }),
  machine('4', 34, { ...TOL, gate: Q, name: 'worker-4' }),
];
const STEP21 = preset(
  10,
  [
    POD_OWNER,
    POD_SOURCE,
    PENDING,
    when('quorum', 'all', 'etcd quorum', 14, 26, { k: 2 }),
    ...EM.flatMap((m) => m.nodes),
  ],
  [
    flow('new', 'pending'),
    ...EM.flatMap((m) => m.links),
    cause('up1', 'quorum'),
    cause('up2', 'quorum'),
    cause('up3', 'quorum'),
    ...EM.map((m) => m.leave),
  ],
  [pod('web', 'm4'), pod('db', 'm4')],
);

const PODS = ['web', 'db'];
const at = (w: WorldShape, s: string): string => itemOf(w, s)?.at ?? '';
/** The tick `subject` first arrived at `node`. */
const arrivedAt = (log: readonly WorldEvent[], subject: string, node: string): number | undefined =>
  log.find((e) => e.t === 'arrived' && subjectOf(e.key) === subject && e.at === node)?.tick;

export const LADDER: readonly LadderStep[] = [
  {
    id: 'ladder-1',
    title: 'One item',
    concept: 'An item moves along the arrows, one hop a tick.',
    task: 'Press start and get the item to the end.',
    intro: 'Things move along arrows. Press start, then watch.',
    answer: 'Pressed at 0, it appears at start at 1, reaches B at 2 and the end at 3: a press lands the next tick.',
    check: (_w, log) => trips(log).includes(2),
    world: STEP1,
  },
  {
    id: 'ladder-2',
    title: 'A gate',
    concept: 'A switch can block the way.',
    task: 'Get the item through the gate.',
    intro: 'The gate is shut. An item waits at B until the gate is open.',
    answer: 'Turn "gate open" on: the waiting item passes.',
    check: (w) => won(w, '1'),
    world: STEP2,
  },
  {
    id: 'ladder-3',
    title: 'Starts on',
    concept: 'A switch can start on; turning it off is what goes wrong.',
    task: 'The light starts on. Stop the item at B.',
    intro: 'The way past B is open while the light is on.',
    answer: 'Turn the light off before the item reaches B: it waits there.',
    check: (w) => itemOf(w, '1')?.at === 'b' && !holds(w, 'light'),
    world: STEP3,
  },
  {
    id: 'ladder-4',
    title: 'A timer',
    concept: 'A place can keep an item for a number of ticks.',
    task: 'Press start and get the item through the oven to the end.',
    intro: 'The oven keeps each item for 3 ticks before it may leave. Count the ticks on the clock.',
    answer:
      'Six ticks after the press: it appears at start a tick after the press, reaches the oven a tick later, stays 3 and takes a hop out.',
    choices: {
      question: 'How many ticks after the press does the item reach the end?',
      options: ['3', '5', '6'],
      answer: '6',
    },
    check: (_w, log) => trips(log).includes(5),
    world: STEP4,
  },
  {
    id: 'ladder-5',
    title: 'Two exits',
    concept: 'An item takes the first exit that is open, in order.',
    task: 'Get the item out through the second exit.',
    intro: 'The fork has two exits and tries the first one first. The first road starts shut.',
    answer: 'Leave the first road shut: the item cannot take the first exit, so it takes the second.',
    check: (w) => itemOf(w, '1')?.at === 'second' && won(w, '1'),
    world: STEP5,
  },
  {
    id: 'ladder-6',
    title: 'Room',
    concept: 'A place holds only so many items.',
    task: 'Send three items at once and get all three to the end.',
    intro: 'The bench holds 2 items at a time, for 4 ticks each. Watch what the third item does.',
    answer: 'The bench is full with two items, so the third waits at start and goes on when one leaves.',
    check: (w, log) =>
      w.items.length >= 3 &&
      w.items.every((i) => i.ending === 'win') &&
      log.some((e) => e.t === 'departed' && e.link === 'start>bench' && e.tick > (spawnedAt(log, e.key) ?? e.tick)),
    world: STEP6,
  },
  {
    id: 'ladder-7',
    title: 'Why',
    concept: 'One thing causes the next; the why card walks the chain back.',
    task: 'Light the lamp and get the item through the hall.',
    intro:
      'The lamp lights the hall. The wire lights the lamp. The switch makes the wire live. Once the item is through, tap it: its why card walks the chain back to you.',
    answer: 'You did, as the owner: you turned the switch on, that made the wire live, and the wire lit the lamp.',
    check: (w) => won(w, '1'),
    world: STEP7,
  },
  {
    id: 'ladder-8',
    title: 'Two of three',
    concept: 'A door that needs 2 of 3 helpers keeps working when one stops.',
    task: 'Turn off as many helpers as you can and still get an item through.',
    intro: 'The door opens while at least 2 of the 3 helpers are on.',
    answer: 'One. With two off, only one helper is left and the door shuts.',
    check: (w, log) => {
      const off = firstOff(log, ['h1', 'h2', 'h3']);
      const win = firstWin(log);
      return (
        won(w, '1') &&
        ['h1', 'h2', 'h3'].filter((h) => !holds(w, h)).length === 1 &&
        holds(w, 'door') &&
        off !== undefined &&
        win !== undefined &&
        win > off
      );
    },
    world: STEP8,
  },
  {
    id: 'ladder-9',
    title: 'Not',
    concept: 'A link with a bar end reads NOT: the alarm rings while the power is off.',
    task: 'Get the item past B.',
    intro: 'The way past B opens while the alarm rings. The alarm rings while the power is NOT on.',
    answer: 'Turn the power off: the alarm rings, and the way opens.',
    check: (w) => won(w, '1'),
    world: STEP9,
  },
  {
    id: 'ladder-10',
    title: 'A wait',
    concept: 'A wait holds once its input has held for a number of ticks.',
    task: 'Turn the heater on and get the item to the end.',
    intro: 'The way past B opens once it is warm. It is warm once the heater has been on for 3 ticks.',
    answer: 'Three ticks after the heater goes on, it is warm and the item passes.',
    check: (w, log) => {
      const warm = claimOn(log, 'warm');
      const heater = warm === undefined ? undefined : lastClaimOnBefore(log, 'heater', warm);
      return won(w, '1') && warm !== undefined && heater !== undefined && warm - heater === 3;
    },
    world: STEP10,
  },
  {
    id: 'ladder-11',
    title: 'Pods and machines',
    concept: 'New words only: items are pods, places are machines.',
    task: 'Press "new pod" twice and get two pods running on machine-1.',
    intro:
      'Nothing new works here, only the words: a pod is an item, a machine is a place, and Pending is where a pod waits for a machine. machine-1 holds 2 pods (step 6).',
    answer: 'Both pods go through Pending to machine-1 and stay there: they run on it.',
    check: (w) => w.items.filter((i) => i.at === 'm1').length === 2,
    world: STEP11,
  },
  {
    id: 'ladder-12',
    title: 'Already running',
    concept: 'Items can be in place from the start: pods already running on a machine.',
    task: 'Start one more pod and see it wait in Pending.',
    intro: 'web and db already run on machine-1 when the step opens, and machine-1 holds 2 pods.',
    answer: 'machine-1 is full with web and db, so the new pod waits in Pending.',
    check: (w) => at(w, '1') === 'pending' && PODS.every((s) => at(w, s) === 'm1'),
    world: STEP12,
  },
  {
    id: 'ladder-13',
    title: 'Not ready',
    concept: 'A machine that has been off for 3 ticks is not ready, and its pods leave it.',
    task: 'Turn machine-1 off and get both of its pods out to Pending.',
    intro:
      'machine-1 starts online. Once it has been off for 3 ticks it is not ready (a wait over NOT, steps 9 and 10), and its pods leave for Pending.',
    answer: 'Off for 3 ticks, machine-1 is not ready: web and db leave it and wait in Pending, with no other machine.',
    check: (w) => PODS.every((s) => at(w, s) === 'pending'),
    world: STEP13,
  },
  {
    id: 'ladder-14',
    title: 'Pods move',
    concept: 'Pending sends a pod only to a machine that is ready.',
    task: 'Turn machine-1 off and get both pods onto machine-2.',
    intro: 'Now there are two machines. Each holds 2 pods. Pending skips a machine that is not ready.',
    answer: 'They go to machine-2: machine-1 is not ready, and machine-2 is ready with room for both.',
    check: (w) => PODS.every((s) => at(w, s) === 'm2'),
    world: STEP14,
  },
  {
    id: 'ladder-15',
    title: 'Spread',
    concept: 'A place can pick the exit with the most room left instead of the first open one.',
    task: 'Turn machine-1 off and get the pods onto two different machines.',
    intro: 'Three machines, 2 pods each. Pending sends each pod to the ready machine with the most room left.',
    answer: 'One to machine-2 and one to machine-3: once machine-2 has a pod, machine-3 has more room.',
    check: (w) => new Set(PODS.map((s) => at(w, s))).size === 2 && PODS.every((s) => /^m[23]$/.test(at(w, s))),
    world: STEP15,
  },
  {
    id: 'ladder-16',
    title: 'Pinned',
    concept: 'A way can take only the items that came from one source.',
    task: 'Turn machine-1 off: get web onto machine-2 while prometheus-0 stays on machine-1.',
    intro:
      'prometheus-0 is pinned to machine-1 by its disk: the way out of machine-1 takes only pods from "new pod", not pinned ones.',
    answer: 'web leaves for machine-2. prometheus-0 came from "new pinned pod", so no way out takes it: it stays.',
    check: (w, log) =>
      at(w, 'web') === 'm2' && at(w, 'prometheus-0') === 'm1' && reached(log, 'web', (n) => n === 'm2'),
    world: STEP16,
  },
  {
    id: 'ladder-17',
    title: 'Terminating',
    concept: 'A pinned pod on a machine that is not ready waits in Terminating until its machine is back.',
    task: 'Turn machine-1 off, then back on: get prometheus-0 back onto machine-1.',
    intro:
      'A pinned pod now has a way out of its own: to Terminating while machine-1 is not ready, and back once it is ready.',
    answer: 'prometheus-0 waits Terminating while machine-1 is not ready and goes back to it once it is ready again.',
    check: (w, log) => {
      const term = arrivedAt(log, 'prometheus-0', 'term1');
      return (
        term !== undefined &&
        at(w, 'prometheus-0') === 'm1' &&
        log.some((e) => e.t === 'arrived' && subjectOf(e.key) === 'prometheus-0' && e.at === 'm1' && e.tick > term)
      );
    },
    world: STEP17,
  },
  {
    id: 'ladder-18',
    title: 'Quorum',
    concept: 'A group gates the machines: with 2 of 3 online the pods still move, with 1 nothing does.',
    task: 'Turn one machine off: the pods still move. Then turn a second off: nothing moves.',
    intro:
      'Three machines watch each other. While at least 2 of the 3 are online, pods can leave a machine and land on another. With only 1 online, no pod moves at all.',
    answer:
      'One machine off leaves 2 of 3: the pods move. A second off leaves 1 of 3: quorum is lost, so the pods stay put.',
    check: (w, log) =>
      PODS.some((s) => reached(log, s, (n) => n === 'm2' || n === 'm3')) &&
      !holds(w, 'quorum') &&
      PODS.some((s) => /^m\d$/.test(at(w, s)) && holds(w, `nr${at(w, s).slice(1)}`)),
    world: STEP18,
  },
  {
    id: 'ladder-19',
    title: 'Real time',
    concept: 'One tick is now 10 s.',
    task: 'Turn machine-1 off and get both pods onto machine-2.',
    intro:
      'This is step 14 on a real clock: one tick is 10 s, and a machine is not ready after 50 s off, as in Kubernetes.',
    answer: 'machine-1 is not ready 50 s (5 ticks) after it goes off; then the pods move to machine-2.',
    choices: {
      question: 'How long after machine-1 goes off is it not ready?',
      options: ['5 s', '30 s', '50 s'],
      answer: '50 s',
    },
    check: (w) => PODS.every((s) => at(w, s) === 'm2'),
    world: STEP19,
  },
  {
    id: 'ladder-20',
    title: 'Toleration',
    concept: 'A wait over a wait: the pods leave only once the machine has been not ready for 300 s.',
    task: 'Turn machine-1 off and get both pods onto machine-2.',
    intro:
      'After not ready (50 s) a second wait runs, the toleration (300 s): the pods leave only when it is over. A machine back on during it keeps its pods.',
    answer: 'Not ready at 50 s, toleration over 300 s later: only then do the pods leave for machine-2.',
    check: (w, log) => PODS.every((s) => at(w, s) === 'm2') && claimOn(log, 'tol1') !== undefined,
    world: STEP20,
  },
  {
    id: 'ladder-21',
    title: 'etcd',
    concept: 'The quorum lives in etcd on the 3 control planes; a worker does not vote.',
    task: 'Turn worker-4 and control-3 off, and still get the pods off worker-4.',
    intro:
      'control-1, control-2 and control-3 run etcd: while 2 of the 3 are online, pods can move (step 18). worker-4 runs pods but does not vote.',
    answer: 'With control-1 and control-2 online, etcd keeps quorum: the pods leave worker-4 for control-1.',
    check: (w, log) => {
      const off3 = firstOff(log, ['up3']);
      const landed = (s: string): number | undefined => arrivedAt(log, s, 'm1') ?? arrivedAt(log, s, 'm2');
      return (
        PODS.every((s) => /^m[12]$/.test(at(w, s)) && off3 !== undefined && off3 < (landed(s) ?? 0)) &&
        !holds(w, 'up3') &&
        !holds(w, 'up4') &&
        holds(w, 'quorum')
      );
    },
    world: STEP21,
  },
  {
    id: 'ladder-22',
    title: 'The full cluster',
    concept: 'Real names: the same parts on the real hosts.',
    task: 'Turn node-1 off: get game and grafana onto other machines while prometheus-0 waits Terminating.',
    intro:
      'This is the real cluster, built only from steps 1 to 21: node-1, node-2 and node-3 run etcd, gpu-node is a worker.',
    answer:
      'game and grafana spread to the machines with the most room; prometheus-0 is pinned by its disk, so it waits Terminating until node-1 is back.',
    check: (_w, log) =>
      reached(log, 'prometheus-0', (n) => n === 'term-n1') &&
      ['game', 'grafana'].every((s) => reached(log, s, (n) => n.startsWith('node:') && n !== 'node:node-1')),
    world: CLUSTER,
  },
  {
    id: 'ladder-23',
    title: 'What next: services',
    concept: 'An alert is an item too: health facts are switches, and the alert flows to resolved.',
    task: 'Turn "auth pod running" off, then back on: get the AuthDown alert to resolved.',
    intro:
      'That is the ladder. The services example is made of the same parts: each health fact is a switch that starts on, and an alert is an item that flows through Alertmanager. Next opens it for free play.',
    answer:
      'With auth down, the fleet is down too, so the alert waits after "notified". Back on, the fleet runs and resolves it.',
    check: (w) => w.items.some((i) => i.subject === 'auth-down' && i.ending === 'win'),
    world: SERVICES,
  },
];

/** The ladder's worlds by preset name, for a page's preset list. */
export const LADDER_PRESETS: Readonly<Record<string, WorldShape>> = Object.fromEntries(
  LADDER.map((s) => [s.id, s.world]),
);
