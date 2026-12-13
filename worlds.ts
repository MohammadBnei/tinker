// The preset worlds the pages offer (WORLD_PRESETS): each is presets/<name>.json, the full tick-0 world in canonical
// form (tick/testdata/record.ts --check keeps it so), loaded through parseWorld. The ladder's steps load the same way.
// Fixtures only: the engine (world.ts) imports nothing from here.

import blinkerJson from './presets/blinker.json';
import clusterJson from './presets/cluster.json';
import counterJson from './presets/counter.json';
import deployJson from './presets/deploy.json';
import fleet_loopJson from './presets/fleet-loop.json';
import one_itemJson from './presets/one-item.json';
import queueJson from './presets/queue.json';
import relay_chainJson from './presets/relay-chain.json';
import servicesJson from './presets/services.json';
import two_key_doorJson from './presets/two-key-door.json';
import { parseWorld, type WorldShape } from './world';

/** A preset's JSON through the only door; a preset that does not parse is a bug in the file. */
export function loadWorld(json: unknown): WorldShape {
  const p = parseWorld(json);
  if (p.ok === true) return p.world;
  throw new Error(`bad preset: ${(p as { errors: string[] }).errors.join('; ')}`);
}

export const ONE_ITEM: WorldShape = loadWorld(one_itemJson);
export const RELAY_CHAIN: WorldShape = loadWorld(relay_chainJson);
export const TWO_KEY_DOOR: WorldShape = loadWorld(two_key_doorJson);
export const BLINKER: WorldShape = loadWorld(blinkerJson);
export const COUNTER: WorldShape = loadWorld(counterJson);
export const QUEUE: WorldShape = loadWorld(queueJson);
export const CLUSTER: WorldShape = loadWorld(clusterJson);
export const SERVICES: WorldShape = loadWorld(servicesJson);
export const FLEET_LOOP: WorldShape = loadWorld(fleet_loopJson);
export const DEPLOY: WorldShape = loadWorld(deployJson);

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
