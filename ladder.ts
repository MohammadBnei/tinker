// The learning ladder (owner, 2026-12-12): preset worlds, each adding one concept to the one before, with a small
// task and a check, as Human Resource Machine and Opus Magnum teach one mechanic a level. These are fixtures built
// from the engine's existing features (worlds.ts builders), not engine features. Plain words through step 11;
// real-world words (machine, pod, Pending) from step 12; step 22 is the full cluster preset, steps 23 to 25 are the
// alerting run (a rule fires, the router sends, the responder handles), and step 26 hands over to services. Every task is an action the check reads off the world and the log (never the UI).
// Labels are plain names; the numbers a learner needs are in the intro. Each step's canonical solution is a story
// under scenarios/ladder/, replayed by ladder.test.ts, which also plays a near miss per step that must not pass.
//
// A page lists these next to the other presets with `{ ...WORLD_PRESETS, ...LADDER_PRESETS }`.

import type { Item, WorldEvent, WorldShape } from './engine';
import ladder1 from './presets/ladder-1.json';
import ladder2 from './presets/ladder-2.json';
import ladder3 from './presets/ladder-3.json';
import ladder4 from './presets/ladder-4.json';
import ladder5 from './presets/ladder-5.json';
import ladder6 from './presets/ladder-6.json';
import ladder7 from './presets/ladder-7.json';
import ladder8 from './presets/ladder-8.json';
import ladder9 from './presets/ladder-9.json';
import ladder10 from './presets/ladder-10.json';
import ladder11 from './presets/ladder-11.json';
import ladder12 from './presets/ladder-12.json';
import ladder13 from './presets/ladder-13.json';
import ladder14 from './presets/ladder-14.json';
import ladder15 from './presets/ladder-15.json';
import ladder16 from './presets/ladder-16.json';
import ladder17 from './presets/ladder-17.json';
import ladder18 from './presets/ladder-18.json';
import ladder19 from './presets/ladder-19.json';
import ladder20 from './presets/ladder-20.json';
import ladder21 from './presets/ladder-21.json';
import ladder22 from './presets/ladder-22.json';
import ladder23 from './presets/ladder-23.json';
import ladder24 from './presets/ladder-24.json';
import ladder25 from './presets/ladder-25.json';
import ladder26 from './presets/ladder-26.json';
import { CLUSTER, loadWorld, SERVICES } from './worlds';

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

const SWITCHES = ['red', 'blue', 'green', 'yellow'];
const PODS = ['web', 'db'];
const at = (w: WorldShape, s: string): string => itemOf(w, s)?.at ?? '';
/** The tick `subject` first arrived at `node`. */
const arrivedAt = (log: readonly WorldEvent[], subject: string, node: string): number | undefined =>
  log.find((e) => e.t === 'arrived' && subjectOf(e.key) === subject && e.at === node)?.tick;

const STEPS = [
  ladder1,
  ladder2,
  ladder3,
  ladder4,
  ladder5,
  ladder6,
  ladder7,
  ladder8,
  ladder9,
  ladder10,
  ladder11,
  ladder12,
  ladder13,
  ladder14,
  ladder15,
  ladder16,
  ladder17,
  ladder18,
  ladder19,
  ladder20,
  ladder21,
  ladder22,
  ladder23,
  ladder24,
  ladder25,
  ladder26,
].map(loadWorld);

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
    world: STEPS[0],
  },
  {
    id: 'ladder-2',
    title: 'A gate',
    concept: 'A switch can block the way.',
    task: 'Get the item through the gate.',
    intro: 'The gate is shut. An item waits at B until the gate is open.',
    answer: 'Turn "gate open" on: the waiting item passes.',
    check: (w) => won(w, '1'),
    world: STEPS[1],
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
    world: STEPS[2],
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
    world: STEPS[3],
  },
  {
    id: 'ladder-5',
    title: 'Two exits',
    concept: 'An item takes the first exit that is open, in order.',
    task: 'Get the item out through the second exit.',
    intro: 'The fork has two exits and tries the first one first. The first exit starts open.',
    answer: 'Turn "first exit open" off: the item cannot take the first exit, so it takes the second.',
    check: (w) => itemOf(w, '1')?.at === 'second' && won(w, '1'),
    world: STEPS[4],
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
    world: STEPS[5],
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
    world: STEPS[6],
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
    world: STEPS[7],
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
    world: STEPS[8],
  },
  {
    id: 'ladder-10',
    title: 'Not',
    concept: 'A link with a bar end reads NOT: the alarm rings while the power is off.',
    task: 'Get the item past B.',
    intro: 'The way past B opens while the alarm rings. The alarm rings while the power is NOT on.',
    answer: 'Turn the power off: the alarm rings, and the way opens.',
    check: (w) => won(w, '1'),
    world: STEPS[9],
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
    world: STEPS[10],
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
    world: STEPS[11],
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
    world: STEPS[12],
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
    world: STEPS[13],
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
    world: STEPS[14],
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
    world: STEPS[15],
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
    world: STEPS[16],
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
    world: STEPS[17],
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
    world: STEPS[18],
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
    world: STEPS[19],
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
    world: STEPS[20],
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
    world: STEPS[22],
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
    world: STEPS[23],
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
    world: STEPS[24],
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
