// The learning ladder (owner, 2026-12-12): preset worlds, each adding one concept to the one before, with a small
// task and a check, as Human Resource Machine and Opus Magnum teach one mechanic a level. These are fixtures built
// from the engine's existing features (worlds.ts builders), not engine features. Plain words through step 11;
// real-world words (machine, pod, Pending) from step 12; step 22 is the full cluster preset, steps 23 to 25 are the
// alerting run (a rule fires, the router sends, the responder handles), and step 26 hands over to services. Every task is an action the check reads off the world and the log (never the UI).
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
   * is one of `options`. The check never reads it; a page counts the step done once the check passes and the
   * question is answered, so the task says to answer it (play-test round 7: step 4 read Done before any answer).
   */
  choices?: { question: string; options: readonly string[]; answer: string };
  /** The lesson says "press start, then watch": a page runs the clock on the first press instead of one paused turn. */
  watch?: true;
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

// 3. A switch that starts on: the way is open until the owner turns it off. To hold the item at B the player has
// to turn it off before the item gets there (play-test round 5: "step 2 flipped" needed no choice).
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

// 5. Two exits: the item takes the first open one, in order. The first exit starts open, so the player must shut it
// to send the item out the second (play-test round 5: with it shut from the start, a press alone won). The exits
// are named by their order, not a compass point (play-test round 4: "north" was drawn on the right).
const STEP5 = preset(
  1,
  [
    OWNER_MARK,
    START,
    thing('fork', 'fork', 0, 0),
    thing('first-open', 'first exit open', 0, -6, online),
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

// 7. A condition: the lamp is lit while at least 1 of its inputs is on (its "0/1 ≥1" mark), and the lit lamp opens
// the way. One hop only (play-test round 5: the chain and the mark came in one step).
const STEP7 = preset(
  1,
  [
    OWNER_MARK,
    START,
    thing('hall', 'dark hall', 0, 0),
    thing('switch', 'switch on', -4, -10, state),
    when('lamp', 'any', 'lamp lit', 0, -6),
    END,
  ],
  [PRESS, flow('start', 'hall'), flow('hall', 'end', ['lamp']), cause('switch', 'lamp')],
);

// 8. A cause chain over 2 hops, and the why card that walks it back: of four switches only one feeds the wire that
// lights the lamp; the others run a fan, a pump and a bell. The player may turn on only one switch, ever, so has to
// follow the chain first (review of #638: with two switches a coin flip passed).
const SWITCHES = ['red', 'blue', 'green', 'yellow'];
const STEP8 = preset(
  1,
  [
    OWNER_MARK,
    START,
    thing('hall', 'dark hall', 0, 0),
    ...SWITCHES.map((c, i) => thing(c, `${c} switch on`, -9 + 6 * i, -14, state)),
    when('fan', 'any', 'fan running', -9, -9),
    when('pump', 'any', 'pump running', -3, -9),
    when('wire', 'any', 'wire live', 3, -9),
    when('bell', 'any', 'bell ringing', 9, -9),
    when('lamp', 'any', 'lamp lit', 0, -5),
    END,
  ],
  [
    PRESS,
    flow('start', 'hall'),
    flow('hall', 'end', ['lamp']),
    cause('red', 'fan'),
    cause('blue', 'wire'),
    cause('green', 'pump'),
    cause('yellow', 'bell'),
    cause('wire', 'lamp'),
  ],
);

// 9. Quorum: 2 of 3 helpers must be on for the door to open. All three start on (step 3).
const STEP9 = preset(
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

// 10. NOT: the alarm rings while the power is off (a cause read as NOT, the bar end).
const STEP10 = preset(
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

// 11. A wait: "warm" holds once the heater has been on 3 ticks.
const STEP11 = preset(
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

// From step 12 items are pods and places are machines. Each step adds one idea: the words (12), a machine not ready
// (13, its pods already running: play-test round 5 found the old "already running" step taught nothing new), pods
// moving (14), spreading (15), pinned (16), Terminating (17), quorum (18), 10 s ticks (19), the toleration (20),
// etcd on the control planes (21), the real cluster (22).
const POD_OWNER = thing('owner', 'you (the owner)', -14, 12);
const POD_SOURCE = thing('new', 'new pod', -14, -4, source);
const PENDING = thing('pending', 'Pending', -6, -4);
const PRESS_POD = wish('owner', 'new');
const pod = (subject: string, at: string, from = 'new'): Item => ({ subject, version: 1, at, since: 0, from });
/** A plain machine node that holds 2 pods (step 12: no switch yet); the caller adds the way in from Pending. */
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
 * online, steps 10 and 11), the way in from Pending while it is NOT not ready, and `leave`, the way out to Pending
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

// 12. The words: press "new pod" twice; Pending sends them to machine-1, which holds 2 (steps 1 and 6, renamed).
const STEP12 = preset(
  1,
  [POD_OWNER, POD_SOURCE, PENDING, box('1', 4)],
  [PRESS_POD, flow('new', 'pending'), flow('pending', 'm1')],
);

// 13. Not ready: web and db already run on machine-1; machine-1 off 3 ticks is not ready, its two pods leave and wait in Pending, with nowhere to go.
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
// With machine-2 and machine-3 both empty, the first pod out goes to machine-2 and the second to machine-3, which
// then has more room. To get both onto machine-2 the player must predict that and take machine-3 out first
// (play-test round 5: the rule ran with no choice; review of #638: a guess the action did not need).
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

// 23 to 25. The alerting run, one part a step, before the services example (play-test round 5: alerting came in one
// jump). A rule is a wait over NOT a health fact (steps 10 and 11) whose rise spawns an alert at a source (23);
// Alertmanager holds it its group_wait (a timer, step 4) and routes it by the rule it came from (a way for one
// source, step 16), dropping warnings (24); a responder works the notified alert and resolves it if the fact is
// healthy again when it is done, else it is stuck (exits read a fact, step 5) (25).
const ALERT_OWNER = thing('owner', 'you (the owner)', -20, 12);
/** A health fact (on from the start), its rule (holds once the fact is off 3 ticks) and the alert source it feeds. */
const rule = (s: string, fact: string, alert: string, subject: string, z: number) => ({
  nodes: [
    thing(`${s}-up`, fact, -20, z, online),
    when(`${s}-rule`, 'wait', `${alert} rule`, -12, z, { delay: 3 }),
    thing(`src-${s}`, `alert ${alert}`, -4, z, { ...source, subject }),
  ],
  links: [notCause(`${s}-up`, `${s}-rule`), cause(`${s}-rule`, `src-${s}`)],
});
const APP = rule('app', 'app running', 'AppDown', 'app-down', 0);
const DISK = rule('disk', 'disk has room', 'DiskFilling', 'disk-filling', -8);
/** Alertmanager routes at once in step 24; step 25 adds its group_wait, where the hold matters. */
const AM = thing('am', 'Alertmanager', 4, 0);
const SENT = thing('sent', 'notified: chat', 12, 0, { params: { delay: 1 } });
const CHAT = thing('chat', 'chat pinged', 12, 6, state);

// 23. A rule fires: the app off 3 ticks raises AppDown, which spawns one alert into Alertmanager.
const STEP23 = preset(
  1,
  [ALERT_OWNER, ...APP.nodes, thing('am', 'Alertmanager', 4, 0, { outcome: 'win' })],
  [...APP.links, flow('src-app', 'am')],
);

// 24. The router: Alertmanager drops the disk warning (null) and notifies chat of AppDown.
const STEP24 = preset(
  1,
  [ALERT_OWNER, ...APP.nodes, ...DISK.nodes, AM, thing('null', 'null', 12, -8), SENT, CHAT],
  [
    ...APP.links,
    ...DISK.links,
    flow('src-app', 'am'),
    flow('src-disk', 'am'),
    flow('am', 'null', undefined, 'src-disk'),
    flow('am', 'sent'),
    cause('sent', 'chat'),
  ],
);

// 25. The responder: a notified alert goes to the responder run; it is resolved if the app runs again when the run
// ends, else stuck for the owner.
const STEP25 = preset(
  1,
  [
    ALERT_OWNER,
    ...APP.nodes,
    { ...AM, params: { delay: 3 } },
    SENT,
    CHAT,
    thing('responder', 'responder', 18, 0, { params: { delay: 3 } }),
    thing('resolved', 'resolved', 24, 0, { outcome: 'win' }),
    thing('stuck', 'stuck: the owner must look', 24, 6, { outcome: 'fail' }),
  ],
  [
    ...APP.links,
    flow('src-app', 'am'),
    flow('am', 'sent'),
    cause('sent', 'chat'),
    flow('sent', 'responder'),
    flow('responder', 'resolved', ['app-up']),
    flow('responder', 'stuck'),
  ],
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
    watch: true,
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
    concept: 'A switch can start on: the way is open until someone turns it off.',
    task: 'Hold the item at B for 3 ticks, then let it through to the end.',
    intro:
      'The way past B is open while the light is on, and the light starts on. A press alone goes straight through.',
    answer: 'Turn the light off, then press start: the item waits at B. After 3 ticks there, turn the light back on.',
    check: (w, log) => {
      const atB = arrivedAt(log, '1', 'b');
      const left = log.find((e) => e.t === 'departed' && e.link === 'b>end')?.tick;
      return won(w, '1') && atB !== undefined && left !== undefined && left - atB >= 3;
    },
    world: STEP3,
  },
  {
    id: 'ladder-4',
    title: 'A timer',
    concept: 'A place can keep an item for a number of ticks.',
    task: 'Press start, get the item through the oven to the end, and answer the question.',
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
    intro: 'The fork has two exits and tries the first one first. The first exit starts open.',
    answer: 'Turn "first exit open" off: the item cannot take the first exit, so it takes the second.',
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
    title: 'A condition',
    concept:
      'A condition holds while at least as many of its inputs are on as it needs: "0/1 ≥1" is 0 of 1 on, needs 1.',
    task: 'Light the lamp and get the item through the hall.',
    intro:
      'The lamp is a condition: it reads the switch and is lit while at least 1 of its 1 input is on. Its mark counts that: "0/1 ≥1". The lit lamp opens the way out of the hall.',
    answer: 'Turn the switch on: the lamp reads 1/1, is lit, and the way opens.',
    check: (w) => won(w, '1'),
    world: STEP7,
  },
  {
    id: 'ladder-8',
    title: 'Why',
    concept: 'One thing causes the next; the why card walks the chain back.',
    task: 'Turn on one switch only, once, get the item through the hall, and answer the question.',
    intro:
      'The lamp lights the hall; the wire lights the lamp. One of the four switches makes the wire live; the others run a fan, a pump and a bell. Follow the links before you choose. Once through, tap the item: its why card walks the chain back.',
    answer:
      'The blue switch: it makes the wire live, and the wire lights the lamp. The others feed the fan, pump and bell.',
    choices: {
      question: 'Which switch feeds the wire?',
      options: ['red', 'blue', 'green', 'yellow'],
      answer: 'blue',
    },
    check: (w, log) =>
      won(w, '1') &&
      holds(w, 'blue') &&
      !log.some((e) => e.t === 'claim' && e.on && SWITCHES.includes(e.node) && e.node !== 'blue'),
    world: STEP8,
  },
  {
    id: 'ladder-9',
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
    world: STEP9,
  },
  {
    id: 'ladder-10',
    title: 'Not',
    concept: 'A link with a bar end reads NOT: the alarm rings while the power is off.',
    task: 'Get the item past B.',
    intro: 'The way past B opens while the alarm rings. The alarm rings while the power is NOT on.',
    answer: 'Turn the power off: the alarm rings, and the way opens.',
    check: (w) => won(w, '1'),
    world: STEP10,
  },
  {
    id: 'ladder-11',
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
    world: STEP11,
  },
  {
    id: 'ladder-12',
    title: 'Pods and machines',
    concept: 'New words only: items are pods, places are machines.',
    task: 'Press "new pod" twice and get two pods running on machine-1.',
    intro:
      'Nothing new works here, only the words: a pod is an item, a machine is a place, and Pending is where a pod waits for a machine. machine-1 holds 2 pods (step 6).',
    answer: 'Both pods go through Pending to machine-1 and stay there: they run on it.',
    check: (w) => w.items.filter((i) => i.at === 'm1').length === 2,
    world: STEP12,
  },
  {
    id: 'ladder-13',
    title: 'Not ready',
    concept: 'A machine that has been off for 3 ticks is not ready, and its pods leave it.',
    task: 'Turn machine-1 off and get both of its pods out to Pending.',
    intro:
      'web and db already run on machine-1, which starts online. Once it has been off for 3 ticks it is not ready (a wait over NOT, steps 10 and 11), and its pods leave for Pending. Until then they still sit on machine-1: they look like they are waiting, but their service is down. They may still run, but nobody can see or reach them.',
    answer: 'Off for 3 ticks, machine-1 is not ready: web and db leave it and wait in Pending, with no other machine.',
    check: (w) => PODS.every((s) => at(w, s) === 'pending'),
    world: STEP13,
  },
  {
    id: 'ladder-14',
    title: 'Pods move',
    concept: 'Pending sends a pod only to a machine that is ready.',
    task: 'Turn machine-1 off and get both pods onto machine-2.',
    intro:
      'Now there are two machines. Each holds 2 pods. Pending skips a machine that is not ready. A pod does not really move: Kubernetes deletes it and starts a new copy on the other machine, cold, with a new name. The picture keeps one chip for both.',
    answer: 'They go to machine-2: machine-1 is not ready, and machine-2 is ready with room for both.',
    check: (w) => PODS.every((s) => at(w, s) === 'm2'),
    world: STEP14,
  },
  {
    id: 'ladder-15',
    title: 'Spread',
    concept: 'A place can pick the exit with the most room left instead of the first open one.',
    // Round 7: "get both onto machine-2" read as the plain outcome while the question says the second goes to
    // machine-3; it is a puzzle, and the task says so.
    task: "Puzzle: land both of machine-1's pods on machine-2. Turning machine-1 off alone will not do it: change something else first. Then answer the question.",
    intro:
      'Three machines, 2 pods each, machine-2 and machine-3 empty. Pending now sends each pod to the ready machine with the most room left, not the first open one (step 14).',
    answer:
      'Turn machine-3 off first. Otherwise db takes machine-2 (a tie, the first wins) and web then goes to machine-3, which has more room left.',
    choices: {
      question: 'machine-1 goes not ready with all others ready. Where does the second pod out go?',
      options: ['machine-2', 'machine-3', 'it waits in Pending'],
      answer: 'machine-3',
    },
    check: (w, log) => {
      const off3 = firstOff(log, ['up3']);
      const dbLeft = log.find((e) => e.t === 'departed' && e.link === 'm1>pending' && subjectOf(e.key) === 'db')?.tick;
      return PODS.every((s) => at(w, s) === 'm2') && off3 !== undefined && dbLeft !== undefined && off3 < dbLeft;
    },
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
    task: 'Turn machine-1 off, get both pods onto machine-2, and answer the question.',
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
      'This is the real cluster, built only from steps 1 to 21 (pods spread as in step 15, so they also land on the etcd machines): node-1, node-2 and node-3 run etcd, gpu-node is a worker.',
    answer:
      'game and grafana spread to the machines with the most room; prometheus-0 is pinned by its disk, so it waits Terminating until node-1 is back.',
    check: (_w, log) =>
      reached(log, 'prometheus-0', (n) => n === 'term-n1') &&
      ['game', 'grafana'].every((s) => reached(log, s, (n) => n.startsWith('node:') && n !== 'node:node-1')),
    world: CLUSTER,
  },
  {
    id: 'ladder-23',
    title: 'A rule fires',
    concept: 'A rule turns a fact held long enough into an alert: a new item.',
    task: 'Make the AppDown alert fire and reach Alertmanager.',
    intro:
      'Health facts are switches that start on. The rule AppDown holds once "app running" has been off for 3 ticks (a wait over NOT, steps 10 and 11); when it starts holding, one alert item appears at its source.',
    answer:
      'Turn "app running" off and leave it off 3 ticks: the rule holds, the alert appears and goes to Alertmanager.',
    check: (_w, log) => reached(log, 'app-down', (n) => n === 'am'),
    world: STEP23,
  },
  {
    id: 'ladder-24',
    title: 'The router',
    concept: 'Alertmanager routes an alert by its labels (here: warning): some are sent, some dropped.',
    task: 'Turn off only one fact and get chat pinged.',
    intro:
      'Two rules now: AppDown and DiskFilling, which is labelled warning. Alertmanager routes each alert by its labels (here: warning): the way to null takes only warnings (here, alerts from DiskFilling: a way for one source, step 16), everything else is sent to chat.',
    answer: 'Turn "app running" off: AppDown is sent and chat is pinged. DiskFilling would be dropped at null.',
    check: (w, log) =>
      reached(log, 'app-down', (n) => n === 'sent') && ['app-up', 'disk-up'].filter((f) => !holds(w, f)).length === 1,
    world: STEP24,
  },
  {
    id: 'ladder-25',
    title: 'The responder',
    concept: 'A responder works a sent alert and resolves it only if the fault is fixed when it is done.',
    task: 'Break the app, then fix it in time: get the AppDown alert to resolved.',
    intro:
      'Alertmanager now holds each alert 3 ticks before it sends it (its group_wait), so alerts that fire together go out together. A sent alert goes to the responder, which works it for 3 ticks. When the run ends it reads "app running": on, the alert is resolved; off, it is stuck and the owner must look. Here the responder closes the alert, as in the owner\'s fleet; Alertmanager itself also sends "resolved" once the rule stops holding.',
    answer:
      'Turn "app running" back on before the responder run ends: it finds the app running and resolves the alert.',
    check: (w) => itemOf(w, 'app-down')?.ending === 'win',
    world: STEP25,
  },
  {
    id: 'ladder-26',
    title: 'What next: services',
    concept: 'Real names: the same alerting parts on the real services, where the responder itself needs auth.',
    task: 'Turn "auth pod running" off, then back on: get the AuthDown alert to resolved.',
    intro:
      'That is the ladder. The services example is steps 23 to 25 with real names: Alertmanager drops the Watchdog, and the fleet responder runs only while the fleet is up, which needs auth. Next opens it for free play.',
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
