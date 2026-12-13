// The preset worlds the pages offer (WORLD_PRESETS) and the builders they are made of, shared with the ladder's
// fixture worlds (ladder.ts). Fixtures only: the engine (world.ts) imports nothing from here. Each world starts at
// tick 0 with its baseline claims (nothing seeded by hand).

import {
  type Behaviour,
  baseline,
  type Item,
  type Link,
  type Node,
  OWNER,
  type Params,
  type WorldShape,
} from './world';

export const thing = (id: string, label: string, x: number, z: number, more: Partial<Node> = {}): Node => ({
  id,
  form: 'Thing',
  label,
  x,
  z,
  ...more,
});
export const when = (id: string, behaviour: Behaviour, label: string, x: number, z: number, params?: Params): Node => ({
  id,
  form: 'When',
  behaviour,
  label,
  x,
  z,
  ...(params && { params }),
});
/** A flow with an optional guard list (`!x` = not x) and an optional source the item must come from. */
export const flow = (a: string, b: string, terms?: string[], from?: string): Link => ({
  id: `${a}>${b}`,
  kind: 'flow',
  a,
  b,
  ...(terms && { when: terms }),
  ...(from && { from }),
});
export const cause = (a: string, b: string): Link => ({ id: `${a}~${b}`, kind: 'cause', a, b });
/** A cause read as NOT (the bar end): into any or all only. */
export const notCause = (a: string, b: string): Link => ({ ...cause(a, b), not: true });
export const wish = (a: string, b: string, authority?: string): Link => ({
  id: `${a}!${b}`,
  kind: 'wish',
  a,
  b,
  ...(authority && { authority }),
});
export const preset = (tickSeconds: number, nodes: Node[], links: Link[], items: Item[] = []): WorldShape => {
  const claims = baseline({ nodes, links });
  return { v: 5, tick: 0, tickSeconds, nodes, links, items, claims, fell: [], mem: {}, seq: 0 };
};
export const state = { behaviour: 'state' } as const;
/** A switch named by its healthy fact: on from the start (R4b); turning it off is the fault. */
export const online = { behaviour: 'state', start: 'on' } as const;
export const source = { behaviour: 'press' } as const;

/**
 * Preset `cluster` (1 tick = 10 s): the 4 nodes, pods by source. Ids are kind:name ids (`node:node-1`);
 * the facts about a node keep short ids (`up-n1`), since a fact has no kind:name id. Each node's switch is its
 * healthy fact, `<node> online`, on from the start (R4b); the owner turns it off (the fault). The node is NotReady
 * once it has been off 5 ticks (50 s, the node-monitor grace of Kubernetes 1.35: a wait over NOT online, R8),
 * while etcd has quorum (2 of the 3 control planes online); the 300 s toleration runs over NotReady; then, while
 * there is quorum, a Deployment pod (network volume or stateless, the same timing) is evicted to Pending, and a pod pinned by a
 * local-path volume (prometheus-0) is stuck Terminating at `term-<node>` until its node is Ready again, when it goes
 * back. Pending schedules onto the node that is not NotReady with the most room left (ties to node-1, node-2,
 * node-3, gpu-node), while there is quorum. No quorum:
 * nothing is marked NotReady, evicted or scheduled (the cluster freezes).
 * ponytail: a quorum blip restarts the NotReady and toleration counts (Kubernetes keeps the taint and its time);
 * upgrade: a taint state set by NotReady. No rebalancing after a node returns: Kubernetes does not do it either.
 */
export const CLUSTER: WorldShape = (() => {
  const hosts: [string, string, string, number][] = [
    ['n1', 'node:node-1', 'node-1', 3],
    ['n2', 'node:node-2', 'node-2', 3],
    ['n3', 'node:node-3', 'node-3', 3],
    ['gpu', 'node:gpu-node', 'gpu-node', 2],
  ];
  const nodes: Node[] = [
    thing(OWNER, 'you (the owner)', -24, 14),
    thing('src-pod', 'new pod (Deployment)', -24, -2, source),
    thing('src-pin', 'new pod pinned by a local-path volume', -24, 5, source),
    // Pending schedules like kube-scheduler spreads: onto the Ready node with the most room left.
    thing('pending', 'Pending', -14, 1, { route: 'least-loaded' }),
    when('quorum', 'all', 'etcd quorum, API up', 12.5, 30, { k: 2 }),
  ];
  const links: Link[] = [
    wish(OWNER, 'src-pod'),
    wish(OWNER, 'src-pin'),
    flow('src-pod', 'pending'),
    flow('src-pin', 'pending'),
  ];
  hosts.forEach(([s, id, name, capacity], i) => {
    // A column per host, 11 apart and a row 5 apart, so each label has room under its mark.
    const x = -4 + 11 * i;
    nodes.push(
      thing(id, name, x, 8, { params: { capacity } }),
      thing(`up-${s}`, `${name} online`, x, 24, online),
      when(`notready-${s}`, 'wait', `${name} NotReady (50 s)`, x, 19, { delay: 5 }),
      when(`evict-${s}`, 'wait', `${name} toleration over (300 s)`, x, 14, { delay: 30 }),
      thing(`term-${s}`, `pinned pod stuck Terminating on ${name}`, x, -4),
    );
    links.push(
      notCause(`up-${s}`, `notready-${s}`),
      cause('quorum', `notready-${s}`),
      cause(`notready-${s}`, `evict-${s}`),
      flow('pending', id, [`!notready-${s}`, 'quorum']),
      flow(id, 'pending', [`evict-${s}`, 'quorum'], 'src-pod'),
      flow(id, `term-${s}`, [`evict-${s}`, 'quorum'], 'src-pin'),
      flow(`term-${s}`, id, [`!notready-${s}`, 'quorum']),
    );
  });
  for (const s of ['n1', 'n2', 'n3']) links.push(cause(`up-${s}`, 'quorum'));

  // Already running: on node-1 two Deployment pods and prometheus-0; one pod each on node-2 and node-3.
  const pods: [string, string, string][] = [
    ['game', 'src-pod', 'node:node-1'],
    ['grafana', 'src-pod', 'node:node-1'],
    ['prometheus-0', 'src-pin', 'node:node-1'],
    ['auth', 'src-pod', 'node:node-2'],
    ['bridge', 'src-pod', 'node:node-3'],
  ];
  const items = pods.map(([subject, from, at]): Item => ({ subject, version: 1, at, since: 0, from }));
  return preset(10, nodes, links, items);
})();

/**
 * Preset `services` (1 tick = 10 s): health is world state, one hop a tick. Each switch is a healthy fact, on from
 * the start (R4b). Turn off database up or auth pod running: auth is down, then the fleet. The
 * model-gateway runs 2 pods: up while 1 of 2 is up.
 * Alerts take the real route: the AuthDown rule (held 30 s, its `for:`) spawns its alert at its source, once
 * per firing (a rule that keeps holding spawns nothing more: the fingerprint dedupe); ModelGatewayDown (both model-gateway
 * pods off, held 30 s) does the same at its own source; the Watchdog rule fires every
 * 10 min. Alertmanager (id `app:alertmanager`) holds an alert its group_wait (30 s), then drops the Watchdog
 * (null) and notifies the rest (`sent`, 10 s): chat lights and the bridge hands the alert to the fleet
 * responder while the fleet is up; the run resolves it if auth is up when it ends, else it is stuck.
 * Deadman is left out: nothing here fires it.
 * ponytail: the run checks auth for every alert; ModelGatewayDown needs the gateway up to start the run (the fleet),
 * but not at its end. Upgrade: a resolve flow per alert source, once a projector draws two links between one pair.
 */
export const SERVICES: WorldShape = preset(
  10,
  [
    thing('pg-up', 'database up', -20, 8, online),
    thing('ac-up', 'auth pod running', -20, 4, online),
    when('ac-down', 'any', 'auth down (logins fail)', -14, 6),
    thing('gwa-up', 'model-gateway pod a up', -20, 0, online),
    thing('gwb-up', 'model-gateway pod b up', -20, -4, online),
    when('llm', 'any', 'model-gateway up (1 of 2 replicas)', -14, -2),
    when('fleet', 'all', 'fleet up', -8, 2),
    when('ac-rule', 'wait', 'AuthDown held 30 s', -8, 8, { delay: 3 }),
    when('wd-rule', 'clock', 'Watchdog (always firing, sent every 10 min)', -8, -10, { period: 60, phase: 30 }),
    thing('src-page', 'alert AuthDown', -2, 8, { ...source, subject: 'auth-down' }),
    thing('src-watchdog', 'alert Watchdog', -2, -10, { ...source, subject: 'watchdog' }),
    thing('app:alertmanager', 'Alertmanager (group_wait 30 s)', 4, 0, { params: { delay: 3 } }),
    thing('null', 'null (dropped)', 10, -8, { outcome: 'win' }),
    thing('sent', 'notified: chat and the bridge (10 s)', 10, 0, { params: { delay: 1 } }),
    thing('chat', 'chat pinged', 10, 6, state),
    thing('responder', 'fleet responder run (30 s)', 16, 0, { params: { delay: 3 } }),
    thing('resolved', 'resolved', 22, 0, { outcome: 'win' }),
    thing('stuck', 'stuck: the owner must look', 22, 6, { outcome: 'fail' }),
    when('gw-rule', 'wait', 'ModelGatewayDown held 30 s', -8, -5, { delay: 3 }),
    thing('src-gw', 'alert ModelGatewayDown', -2, -5, { ...source, subject: 'model-gateway-down' }),
  ],
  [
    notCause('pg-up', 'ac-down'),
    notCause('ac-up', 'ac-down'),
    cause('gwa-up', 'llm'),
    cause('gwb-up', 'llm'),
    notCause('ac-down', 'fleet'),
    cause('llm', 'fleet'),
    cause('ac-down', 'ac-rule'),
    cause('ac-rule', 'src-page'),
    cause('wd-rule', 'src-watchdog'),
    flow('src-page', 'app:alertmanager'),
    flow('src-watchdog', 'app:alertmanager'),
    flow('app:alertmanager', 'null', undefined, 'src-watchdog'),
    flow('app:alertmanager', 'sent'),
    cause('sent', 'chat'),
    flow('sent', 'responder', ['fleet']),
    flow('responder', 'resolved', ['!ac-down']),
    flow('responder', 'stuck'),
    notCause('llm', 'gw-rule'),
    cause('gw-rule', 'src-gw'),
    flow('src-gw', 'app:alertmanager'),
  ],
);

/**
 * The fleet loop (1 tick = 1 min): an issue is doubted, built and opened as a PR; you merge it once CI is
 * green and you approved it, or send it back with FIX (its version rises); the third FIX sticks. The item timers
 * (doubt, build, sent back) are Things with a delay; CI is "PR open held 4 ticks". `back` holds 2 ticks: the count
 * sees the round a tick after it parks, and a guard reads a tick after that.
 */
export const FLEET_LOOP: WorldShape = preset(
  60,
  [
    thing('session', 'session', -19, 7),
    thing('you', 'you (the reviewer)', 0, 11),
    thing('issue', 'session writes the issue', -19, 0, source),
    thing('doubt', 'doubt (reviewer)', -11, 0, { params: { delay: 2 } }),
    thing('core', 'core starts a worker', -5, 0),
    thing('build', 'worker builds', 0, -5, { params: { delay: 4 } }),
    thing('pr', 'PR open', 5, 0, { prompt: 'Your turn: fix it, or accept it?' }),
    when('ci', 'wait', 'CI', 5, -8, { delay: 4 }),
    thing('cig', 'CI green', 10, -8, state),
    when('merge', 'press', 'verdict MERGE', 15, -12),
    when('fix', 'press', 'verdict FIX', 4, 7),
    thing('approved', 'review OK', 15, -8, state),
    when('canMerge', 'all', 'green and OK', 12, -3),
    thing('back', 'sent back to fix', 0, 5, { params: { delay: 2 } }),
    when('third', 'count', 'fix rounds', 10, 7, { n: 3 }),
    thing('merged', 'merged', 17, 0, { outcome: 'win' }),
    thing('stuck', 'stuck — the owner must look', 15, 7, { outcome: 'fail' }),
  ],
  [
    flow('issue', 'doubt'),
    flow('doubt', 'core'),
    flow('core', 'build'),
    flow('build', 'pr'),
    flow('pr', 'merged', ['canMerge']),
    { ...flow('pr', 'back', ['fix']), bump: true },
    flow('back', 'stuck', ['third']),
    flow('back', 'core'),
    cause('pr', 'ci'),
    cause('ci', 'cig'),
    cause('merge', 'approved'),
    cause('cig', 'canMerge'),
    cause('approved', 'canMerge'),
    cause('back', 'third'),
    wish('session', 'issue'),
    wish('you', 'merge', 'pr'),
    wish('you', 'fix', 'pr'),
  ],
);

/**
 * The deploy pipeline (1 tick = 1 min): a PR merges once its checks are green and you reviewed it; a push
 * revokes its old greens. Checks are "PR open held 4 ticks"; the image build is a Thing with a 2-tick delay; ArgoCD
 * syncs every 3 ticks; `live` holds 2 ticks (the probe sees the commit), so there is no probe When.
 */
export const DEPLOY: WorldShape = preset(
  60,
  [
    thing('author', 'author', -16, 7),
    thing('you', 'you (the reviewer)', -3, -14),
    thing('prOpen', 'PR opened', -16, 0, source),
    when('checks', 'wait', 'CI checks', -16, -7, { delay: 4 }),
    thing('green', 'checks green', -11, -7, state),
    when('review', 'press', 'review', -3, -9),
    thing('approved', 'review OK', -5, -5, state),
    when('canMerge', 'all', 'all green', -10, -3),
    thing('main', 'main', -5, 0),
    thing('image', 'image built', 1, 0, { params: { delay: 2 } }),
    thing('pinned', 'pinned (deploy branch)', 6, 0),
    when('argo', 'clock', 'ArgoCD, every 3 min', 8, -5, { period: 3, phase: 0 }),
    thing('live', 'live: the probe sees it', 11, 0, { params: { delay: 2 } }),
    thing('verified', 'verified', 16, 0, { outcome: 'win' }),
  ],
  [
    flow('prOpen', 'main', ['canMerge']),
    flow('main', 'image'),
    flow('image', 'pinned'),
    flow('pinned', 'live', ['argo']),
    flow('live', 'verified'),
    cause('prOpen', 'checks'),
    cause('checks', 'green'),
    cause('review', 'approved'),
    cause('green', 'canMerge'),
    cause('approved', 'canMerge'),
    wish('author', 'prOpen'),
    wish('you', 'review', 'prOpen'),
  ],
);

// The toy presets: each shows one part of the language on its own. Abstract, so 1 tick = 1 s.
const YOU = thing('you', 'you', -9, 6);

/** Preset `one-item`: you press the source; the item crosses source → a → b → done, one tick per flow. */
export const ONE_ITEM: WorldShape = preset(
  1,
  [
    YOU,
    thing('src', 'source', -9, 0, source),
    thing('a', 'a', -3, 0),
    thing('b', 'b', 3, 0),
    thing('done', 'done', 9, 0, { outcome: 'win' }),
  ],
  [wish('you', 'src'), flow('src', 'a'), flow('a', 'b'), flow('b', 'done')],
);

/** A button's one-tick pulse runs down the chain, one relay a tick. */
export const RELAY_CHAIN: WorldShape = preset(
  1,
  [
    YOU,
    when('a', 'press', 'button', -8, 0),
    when('b', 'any', 'relay 1', -4, 0),
    when('c', 'any', 'relay 2', 0, 0),
    when('d', 'any', 'relay 3', 4, 0),
    when('e', 'any', 'relay 4', 8, 0),
  ],
  [wish('you', 'a'), cause('a', 'b'), cause('b', 'c'), cause('c', 'd'), cause('d', 'e')],
);

/** Each key sets its latch (a state); the door opens once both latches hold, and stays open. */
export const TWO_KEY_DOOR: WorldShape = preset(
  1,
  [
    YOU,
    when('a', 'press', 'key A', -6, -4),
    when('b', 'press', 'key B', 6, -4),
    thing('la', 'latch A', -4, 0, state),
    thing('lb', 'latch B', 4, 0, state),
    when('and', 'all', 'AND', 0, 2),
    when('door', 'any', 'door', 0, 6),
  ],
  [
    wish('you', 'a'),
    wish('you', 'b'),
    cause('a', 'la'),
    cause('b', 'lb'),
    cause('la', 'and'),
    cause('lb', 'and'),
    cause('and', 'door'),
  ],
);

/** A NOT link into an any and a 1-tick wait feed each other: a ring that never settles, so it blinks. */
export const BLINKER: WorldShape = preset(
  1,
  [when('n', 'any', 'NOT', -3, 0), when('r', 'wait', 'wait', 3, 0, { delay: 1 })],
  [cause('n', 'r'), notCause('r', 'n')],
);

/** A clock (every 4 ticks) pulses a counter; from the 3rd pulse on the relay holds. */
export const COUNTER: WorldShape = preset(
  1,
  [
    when('clk', 'clock', 'clock', -6, 0, { period: 4, phase: 0 }),
    when('cnt', 'count', 'counter', 0, 0, { n: 3 }),
    when('out', 'any', 'relay', 6, 0),
  ],
  [cause('clk', 'cnt'), cause('cnt', 'out')],
);

/** Jobs pass a 1-slot queue into a 3-tick worker: a job waits at the source while the queue is full. */
export const QUEUE: WorldShape = preset(
  1,
  [
    YOU,
    thing('src', 'job', -9, 0, source),
    { id: 'q', form: 'Store', behaviour: 'queue', label: 'queue', x: -3, z: 0, params: { capacity: 1 } },
    thing('work', 'worker', 3, 0, { params: { delay: 3 } }),
    thing('done', 'done', 9, 0, { outcome: 'win' }),
  ],
  [wish('you', 'src'), flow('src', 'q'), flow('q', 'work'), flow('work', 'done')],
);

/** The presets items.html offers, by name: the toys first (present.ts `play` starts a story from one). */
export const WORLD_PRESETS: Readonly<Record<string, WorldShape>> = {
  'one-item': ONE_ITEM,
  'relay-chain': RELAY_CHAIN,
  'two-key-door': TWO_KEY_DOOR,
  blinker: BLINKER,
  counter: COUNTER,
  queue: QUEUE,
  cluster: CLUSTER,
  services: SERVICES,
  'fleet-loop': FLEET_LOOP,
  deploy: DEPLOY,
};
