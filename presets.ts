// Example machines as plain data: things (form, rule, position) and links. No three.js and
// no DOM. Ids are local to the preset; the sandbox maps them onto fresh model ids on load.

import type { LinkKind, Outcome } from './model';
import type { Rule } from './rules';
import type { Form } from './style';

export type PresetName =
  | 'relay-chain'
  | 'two-key-door'
  | 'blinker'
  | 'counter'
  | 'deploy-pipeline'
  | 'queue'
  | 'fleet-loop';

export interface PresetThing {
  id: string;
  form: Form;
  rule: Rule;
  label: string;
  x: number;
  z: number;
  weight?: number;
  /** A wait's length in ticks (`SimThing.delay`). */
  delay?: number;
  /** This thing turning on ends the run (win or fail). */
  outcome?: Outcome;
}

export interface PresetLink {
  a: string;
  b: string;
  kind: LinkKind;
  /** A "clears when" link into a hold. */
  clear?: boolean;
  /** A `flows` link only: a FIFO queue of this many items. */
  capacity?: number;
}

export interface PresetData {
  things: PresetThing[];
  links: PresetLink[];
}

export interface Preset extends PresetData {
  name: PresetName;
  title: string;
}

// 1. Relay chain: a button and four relays in a row. A press reaches the whole chain in the tick
// it starts, because a link takes no time.
const RELAY_CHAIN: Preset = {
  name: 'relay-chain',
  title: 'Relay chain',
  things: [
    { id: 'a', form: 'orb', rule: 'button', label: 'button', x: -8, z: 0 },
    { id: 'b', form: 'orb', rule: 'relay', label: 'relay 1', x: -4, z: 0 },
    { id: 'c', form: 'orb', rule: 'relay', label: 'relay 2', x: 0, z: 0 },
    { id: 'd', form: 'orb', rule: 'relay', label: 'relay 3', x: 4, z: 0 },
    { id: 'e', form: 'orb', rule: 'relay', label: 'relay 4', x: 8, z: 0 },
  ],
  links: [
    { a: 'a', b: 'b', kind: 'causes' },
    { a: 'b', b: 'c', kind: 'causes' },
    { a: 'c', b: 'd', kind: 'causes' },
    { a: 'd', b: 'e', kind: 'causes' },
  ],
};

// 2. Two-key door: each button sets a latch; both latches AND into a big cube (the door).
const TWO_KEY_DOOR: Preset = {
  name: 'two-key-door',
  title: 'Two-key door',
  things: [
    { id: 'a', form: 'orb', rule: 'button', label: 'key A', x: -6, z: -4 },
    { id: 'b', form: 'orb', rule: 'button', label: 'key B', x: 6, z: -4 },
    { id: 'la', form: 'slab', rule: 'latch', label: 'latch A', x: -4, z: 0 },
    { id: 'lb', form: 'slab', rule: 'latch', label: 'latch B', x: 4, z: 0 },
    { id: 'and', form: 'cube', rule: 'and', label: 'AND', x: 0, z: 2 },
    { id: 'door', form: 'cube', rule: 'relay', label: 'door', x: 0, z: 6, weight: 1 },
  ],
  links: [
    { a: 'a', b: 'la', kind: 'causes' },
    { a: 'b', b: 'lb', kind: 'causes' },
    { a: 'la', b: 'and', kind: 'causes' },
    { a: 'lb', b: 'and', kind: 'causes' },
    { a: 'and', b: 'door', kind: 'causes' },
  ],
};

// 3. Blinker: a NOT and a wait feeding each other, so it blinks every tick (the wait is the loop's
// one-tick delay, which is what makes the loop valid).
const BLINKER: Preset = {
  name: 'blinker',
  title: 'Blinker',
  things: [
    { id: 'n', form: 'spike', rule: 'not', label: 'NOT', x: -3, z: 0 },
    { id: 'r', form: 'orb', rule: 'wait', label: 'wait', x: 3, z: 0 },
  ],
  links: [
    { a: 'n', b: 'r', kind: 'causes' },
    { a: 'r', b: 'n', kind: 'causes' },
  ],
};

// 4. Counter: a clock pulses a counter, which lights a relay every 3rd pulse.
const COUNTER: Preset = {
  name: 'counter',
  title: 'Counter',
  things: [
    { id: 'clk', form: 'ring', rule: 'clock', label: 'clock', x: -6, z: 0 },
    { id: 'cnt', form: 'cube', rule: 'counter', label: 'counter', x: 0, z: 0 },
    { id: 'out', form: 'orb', rule: 'relay', label: 'relay', x: 6, z: 0 },
  ],
  links: [
    { a: 'clk', b: 'cnt', kind: 'causes' },
    { a: 'cnt', b: 'out', kind: 'causes' },
  ],
};

// 5. Deploy pipeline: the agent-built circuit "how a change reaches app.example.com", as plain data.
// Local ids p0…p21, in array order, so the cards have a label for every thing.
const DEPLOY_PIPELINE: Preset = {
  name: 'deploy-pipeline',
  title: 'Déploiement app.example.com',
  things: [
    { id: 'p0', form: 'orb', rule: 'button', label: 'PR ouverte', x: -40, z: 0 },
    { id: 'p1', form: 'orb', rule: 'relay', label: 'lint', x: -30, z: -12 },
    { id: 'p2', form: 'orb', rule: 'relay', label: 'tests 1/2', x: -34, z: -4 },
    { id: 'p3', form: 'orb', rule: 'relay', label: 'tests 2/2', x: -28, z: -4 },
    { id: 'p4', form: 'orb', rule: 'relay', label: 'navigateur 1/3', x: -36, z: 6 },
    { id: 'p5', form: 'orb', rule: 'relay', label: 'navigateur 2/3', x: -30, z: 6 },
    { id: 'p6', form: 'orb', rule: 'relay', label: 'navigateur 3/3', x: -24, z: 6 },
    { id: 'p7', form: 'orb', rule: 'button', label: 'revue', x: -30, z: 16 },
    { id: 'p8', form: 'slab', rule: 'hold', label: 'lint vert', x: -18, z: -12 },
    { id: 'p9', form: 'slab', rule: 'hold', label: 'tests verts', x: -18, z: -4 },
    { id: 'p10', form: 'slab', rule: 'hold', label: 'navigateur vert', x: -18, z: 6 },
    { id: 'p11', form: 'slab', rule: 'hold', label: 'revue OK', x: -18, z: 16 },
    { id: 'p12', form: 'cube', rule: 'and', label: 'fusion (tout vert)', x: -8, z: 2 },
    { id: 'p13', form: 'orb', rule: 'relay', label: 'push main', x: 0, z: 2 },
    { id: 'p14', form: 'cube', rule: 'relay', label: 'image construite', x: 8, z: 2 },
    { id: 'p15', form: 'slab', rule: 'hold', label: 'épinglée (deploy)', x: 16, z: 2 },
    { id: 'p16', form: 'ring', rule: 'clock', label: 'ArgoCD (toutes les 3 min)', x: 16, z: -12 },
    { id: 'p17', form: 'cube', rule: 'and', label: 'sync', x: 24, z: -4 },
    { id: 'p18', form: 'cube', rule: 'hold', label: 'en ligne : nouvelle version', x: 32, z: -4 },
    { id: 'p19', form: 'spike', rule: 'relay', label: 'sonde : commit vu en ligne', x: 40, z: -4 },
    { id: 'p20', form: 'spike', rule: 'not', label: 'désynchronisé ?', x: 28, z: -16 },
    { id: 'p21', form: 'orb', rule: 'wait', label: 'attente', x: 24, z: -12 },
  ],
  links: [
    { a: 'p0', b: 'p1', kind: 'causes' },
    { a: 'p0', b: 'p2', kind: 'causes' },
    { a: 'p2', b: 'p3', kind: 'causes' },
    { a: 'p0', b: 'p4', kind: 'causes' },
    { a: 'p4', b: 'p5', kind: 'causes' },
    { a: 'p5', b: 'p6', kind: 'causes' },
    { a: 'p1', b: 'p8', kind: 'causes' },
    { a: 'p3', b: 'p9', kind: 'causes' },
    { a: 'p6', b: 'p10', kind: 'causes' },
    { a: 'p7', b: 'p11', kind: 'causes' },
    { a: 'p8', b: 'p12', kind: 'causes' },
    { a: 'p9', b: 'p12', kind: 'causes' },
    { a: 'p10', b: 'p12', kind: 'causes' },
    { a: 'p11', b: 'p12', kind: 'causes' },
    { a: 'p12', b: 'p13', kind: 'flows' },
    { a: 'p13', b: 'p14', kind: 'flows' },
    { a: 'p14', b: 'p15', kind: 'flows' },
    { a: 'p16', b: 'p17', kind: 'causes' },
    { a: 'p15', b: 'p17', kind: 'causes' },
    { a: 'p17', b: 'p18', kind: 'flows' },
    { a: 'p18', b: 'p19', kind: 'causes' },
    { a: 'p18', b: 'p20', kind: 'causes' },
    { a: 'p20', b: 'p21', kind: 'causes' },
    { a: 'p21', b: 'p17', kind: 'causes' },
  ],
};

// 6. Queue: a button pushes jobs through a 1-slot queue into a hold (the worker); every 3rd clock
// pulse a counter clears the hold. Press the button every few ticks: the queue fills (1/1), the
// button holds the rest (+n) and waits, and nothing is lost.
const QUEUE: Preset = {
  name: 'queue',
  title: 'Queue',
  things: [
    { id: 'btn', form: 'orb', rule: 'button', label: 'job', x: -8, z: 0 },
    { id: 'hold', form: 'slab', rule: 'hold', label: 'worker busy', x: 4, z: 0 },
    { id: 'clk', form: 'ring', rule: 'clock', label: 'clock', x: -4, z: -10 },
    { id: 'cnt', form: 'cube', rule: 'counter', label: 'done', x: 4, z: -10 },
  ],
  links: [
    { a: 'btn', b: 'hold', kind: 'flows', capacity: 1 },
    { a: 'clk', b: 'cnt', kind: 'causes' },
    { a: 'cnt', b: 'hold', kind: 'causes', clear: true },
  ],
};

// 7. Fleet build loop: how one issue becomes a merged PR. Press "session writes the issue", then a
// verdict; MERGE once CI is green wins, FIX three times ends stuck.
const FLEET_LOOP: Preset = {
  name: 'fleet-loop',
  title: 'Fleet build loop',
  things: [
    { id: 'sess', form: 'orb', rule: 'button', label: 'session writes the issue', x: -44, z: 0 },
    { id: 'draft', form: 'slab', rule: 'hold', label: 'draft', x: -36, z: 0 },
    { id: 'doubt', form: 'orb', rule: 'wait', label: 'doubt (reviewer)', x: -28, z: 0, delay: 2 },
    { id: 'ready', form: 'slab', rule: 'hold', label: 'ready', x: -20, z: 0 },
    { id: 'bridge', form: 'cube', rule: 'relay', label: 'bridge', x: -12, z: -8 },
    { id: 'core', form: 'cube', rule: 'relay', label: 'core starts a worker', x: -4, z: 0 },
    { id: 'build', form: 'orb', rule: 'wait', label: 'worker builds', x: 4, z: 0, delay: 4 },
    { id: 'pr', form: 'orb', rule: 'relay', label: 'PR opened', x: 12, z: 0 },
    { id: 'ci', form: 'orb', rule: 'wait', label: 'CI', x: 20, z: -8, delay: 3 },
    { id: 'cig', form: 'slab', rule: 'hold', label: 'CI green', x: 28, z: -8 },
    { id: 'rev', form: 'orb', rule: 'relay', label: 'fresh reviewer', x: 20, z: 8 },
    { id: 'fix', form: 'spike', rule: 'button', label: 'verdict FIX', x: 28, z: 18 },
    { id: 'rounds', form: 'cube', rule: 'counter', label: 'fix rounds', x: 36, z: 26 },
    {
      id: 'stuck',
      form: 'spike',
      rule: 'hold',
      label: 'stuck — the owner must look',
      x: 44,
      z: 26,
      outcome: 'fail',
    },
    { id: 'ok', form: 'orb', rule: 'button', label: 'verdict MERGE', x: 28, z: 8 },
    { id: 'okh', form: 'slab', rule: 'hold', label: 'review OK', x: 36, z: 8 },
    { id: 'merge', form: 'cube', rule: 'and', label: 'merge (green and OK)', x: 40, z: 0 },
    { id: 'done', form: 'slab', rule: 'hold', label: 'merged', x: 48, z: 0, outcome: 'win' },
  ],
  links: [
    { a: 'sess', b: 'draft', kind: 'causes' },
    { a: 'draft', b: 'doubt', kind: 'causes' },
    { a: 'doubt', b: 'ready', kind: 'causes' },
    { a: 'ready', b: 'bridge', kind: 'flows' },
    { a: 'bridge', b: 'core', kind: 'flows' },
    { a: 'core', b: 'build', kind: 'causes' },
    { a: 'build', b: 'pr', kind: 'flows' },
    { a: 'pr', b: 'ci', kind: 'flows' },
    { a: 'ci', b: 'cig', kind: 'causes' },
    { a: 'pr', b: 'rev', kind: 'flows' },
    { a: 'rev', b: 'fix', kind: 'causes' },
    { a: 'fix', b: 'rounds', kind: 'causes' },
    { a: 'rounds', b: 'stuck', kind: 'causes' },
    { a: 'fix', b: 'core', kind: 'causes' },
    { a: 'ok', b: 'okh', kind: 'causes' },
    { a: 'okh', b: 'merge', kind: 'causes' },
    { a: 'cig', b: 'merge', kind: 'causes' },
    { a: 'merge', b: 'done', kind: 'flows' },
  ],
};

export const PRESET_NAMES: readonly PresetName[] = [
  'relay-chain',
  'two-key-door',
  'blinker',
  'counter',
  'deploy-pipeline',
  'queue',
  'fleet-loop',
];

export const PRESETS: Record<PresetName, Preset> = {
  'relay-chain': RELAY_CHAIN,
  'two-key-door': TWO_KEY_DOOR,
  blinker: BLINKER,
  counter: COUNTER,
  'deploy-pipeline': DEPLOY_PIPELINE,
  queue: QUEUE,
  'fleet-loop': FLEET_LOOP,
};

export function isPresetName(name: string): name is PresetName {
  return Object.hasOwn(PRESETS, name);
}
