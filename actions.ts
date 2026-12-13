// The one action path for Build wishes. A page is either local (v2: `runTool` on the local table)
// or live (v3: send the tool over the WebSocket and resolve on its result). `build.ts` and
// `main.ts` call this and never a sandbox wish directly, so the two worlds cannot drift.

import type { Sandbox } from './sandbox';
import { runTool, type ToolTable } from './tools';

/** The live transport: the page's WebSocket client, one request per call. */
export interface Transport {
  call(name: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export interface Actions {
  /** True once a live transport is attached: the page shows the server's world. */
  live(): boolean;
  /** Attach the live transport; `null` returns the page to its local world. */
  setTransport(transport: Transport | null): void;
  call(name: string, input?: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export function createActions(sandbox: Sandbox, table: ToolTable): Actions {
  let transport: Transport | null = null;
  return {
    live: () => transport !== null,
    setTransport(next) {
      transport = next;
    },
    call(name, input = {}) {
      if (transport) return transport.call(name, input);
      return Promise.resolve(runTool(table, sandbox, name, input));
    },
  };
}
