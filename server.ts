// The live world's server (spike v3): one `createSandbox`, one clock, MCP for agents and a
// WebSocket for pages. Throwaway: nothing outside this folder imports it, and it writes no wish of
// its own — every change goes through the one tool table.
//
// Run: bun server.ts

import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSandbox, type Sandbox, type Storage } from './sandbox';
import { DEFAULT_SPEED, isSpeed, type Speed, TICK_MS } from './tokens';
import { createToolTable, runTool, type ToolTable, toolManifest } from './tools';

const PORT = Number(process.env.PORT) || 4518;
const PROTOCOLS = ['2025-06-18', '2025-03-26'];

export interface StartOptions {
  port: number;
  storage: Storage;
  /** Bun's HTML bundle for the page. Tests pass none, so they never bundle it. */
  index?: Bun.HTMLBundle;
  /** The items-first debug page, served at /items until the cut-over (PR 5) deletes it. */
  items?: Bun.HTMLBundle;
}

export interface RunningServer {
  port: number;
  stop(): void;
}

/** The live world's Storage: one key, the whole `.world.json`, read and written synchronously. */
export function fileStorage(path: string): Storage {
  return {
    getItem() {
      try {
        const text = readFileSync(path, 'utf8');
        JSON.parse(text); // a corrupt file reads as empty, never as a broken world
        return text;
      } catch {
        return null;
      }
    },
    setItem(_key, value) {
      // Write a temp file and rename it over the world, so a crash mid-write never truncates it.
      const tmp = `${path}.tmp`;
      writeFileSync(tmp, value);
      renameSync(tmp, path);
    },
    removeItem() {
      try {
        rmSync(path, { force: true });
      } catch {
        // Already gone; nothing to remove.
      }
    },
  };
}

interface JsonRpc {
  jsonrpc: '2.0';
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function rpcResult(id: number | string, result: unknown): Response {
  return json({ jsonrpc: '2.0', id, result });
}

function rpcError(id: number | string | null, code: number, message: string): Response {
  return json({ jsonrpc: '2.0', id, error: { code, message } });
}

/** MCP clients reject dots, so `sandbox.place` is `sandbox_place` on the wire. Only the first. */
function toMcpName(dotted: string): string {
  return dotted.replace('.', '_');
}

/** The hostnames this server answers: `localhost` or `127.0.0.1`. */
function isAllowedHostname(host: string): boolean {
  // A `host` may carry a port (`localhost:4518`); the allow-list is over the name alone.
  const name = host.split(':')[0];
  return name === 'localhost' || name === '127.0.0.1';
}

/**
 * The DNS-rebinding guard. A browser sends the page's own `Host` and, for a cross-origin request, an
 * `Origin`; both must name a local host. Checking the `Host` is what stops rebinding: `evil.example`
 * resolving to 127.0.0.1 still sends `Host: evil.example`, which is refused. A missing
 * `Origin` is allowed (curl, the CLI); a missing `Host` is not.
 */
function requestAllowed(req: Request): boolean {
  const host = req.headers.get('host');
  if (host === null || !isAllowedHostname(host)) return false;
  const origin = req.headers.get('origin');
  if (origin === null) return true;
  try {
    return isAllowedHostname(new URL(origin).hostname);
  } catch {
    return false;
  }
}

export function startServer(opts: StartOptions): RunningServer {
  const clients = new Set<Bun.ServerWebSocket<undefined>>();
  let broadcastQueued = false;
  // One shared clock: a client's speed message sets it for every client and every MCP agent. Not
  // saved: a restarted server starts at `DEFAULT_SPEED`.
  let speed: Speed = DEFAULT_SPEED;

  // `onChange` has one subscriber: the server. `press` and `advance` do not fire it, so those paths
  // broadcast explicitly.
  const sandbox: Sandbox = createSandbox({
    storage: opts.storage,
    mode: 'build',
    onChange: () => scheduleBroadcast(),
  });
  const table: ToolTable = createToolTable(sandbox);
  // MCP name -> dotted name, so a `tools/call` finds the table entry.
  const dottedNames = new Map<string, string>();
  for (const tool of Object.values(table)) dottedNames.set(toMcpName(tool.name), tool.name);

  function world(): string {
    // The server's world is Build-only: a broadcast must never read Explore.
    if (sandbox.mode() !== 'build') sandbox.setMode('build');
    const sim = sandbox.simInfo();
    return JSON.stringify({
      type: 'world',
      look: sandbox.look(),
      sim: { on: [...sim.on], rose: [...sim.rose], frac: sim.frac },
      tick: sandbox.tick(),
      playing: sandbox.playing(),
      speed,
      // The current tick's history, so the page can replay the step's tokens.
      changes: sandbox.history().entries.filter((e) => e.tick === sandbox.tick()),
      clients: clients.size,
      serverTime: Date.now(),
    });
  }

  function broadcast(): void {
    broadcastQueued = false;
    const message = world();
    for (const ws of clients) ws.send(message);
  }

  // Coalesced: at most one broadcast per change, tick, open or close. A synchronous `broadcast()`
  // (a tool's reply needs the world first) clears the flag, so the queued task then does nothing.
  function scheduleBroadcast(): void {
    if (broadcastQueued) return;
    broadcastQueued = true;
    queueMicrotask(() => {
      if (broadcastQueued) broadcast();
    });
  }

  function applyTool(name: string, input: Record<string, unknown>): Record<string, unknown> {
    // `set_mode` stays in `tools/list` (the count stays 16) but the server world is Build-only.
    if (name === 'sandbox.set_mode') return { error: 'server world is build-only' };
    return runTool(table, sandbox, name, input);
  }

  function log(name: string, input: Record<string, unknown>, result: Record<string, unknown>): void {
    console.log(`[mcp] ${name} ${JSON.stringify(input)} → ${JSON.stringify(result)}`);
  }

  async function handleMcp(req: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return rpcError(null, -32700, 'Parse error');
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return rpcError(null, -32700, 'Parse error');
    }
    const message = body as JsonRpc;
    if (typeof message.method !== 'string') return rpcError(message.id ?? null, -32600, 'Invalid Request');
    // A notification (no id) is acknowledged with an empty 202, as MCP expects.
    if (message.id === undefined) return new Response(null, { status: 202 });
    const id = message.id;
    const params = message.params ?? {};
    switch (message.method) {
      case 'initialize': {
        const asked = params.protocolVersion;
        const protocolVersion = typeof asked === 'string' && PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0];
        return rpcResult(id, {
          protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'tinker-sandbox', version: '0.3.0' },
        });
      }
      case 'ping':
        return rpcResult(id, {});
      case 'tools/list':
        return rpcResult(id, {
          tools: toolManifest(table).map((tool) => ({ ...tool, name: toMcpName(tool.name) })),
        });
      case 'tools/call': {
        const name = typeof params.name === 'string' ? params.name : '';
        const input = (params.arguments as Record<string, unknown> | undefined) ?? {};
        const dotted = dottedNames.get(name);
        const result = dotted === undefined ? { error: `unknown tool ${name}` } : applyTool(dotted, input);
        log(name, input, result);
        scheduleBroadcast();
        return rpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
          isError: 'error' in result,
        });
      }
      default:
        return rpcError(id, -32601, `Method not found: ${message.method}`);
    }
  }

  function handleSocketMessage(ws: Bun.ServerWebSocket<undefined>, raw: string | Buffer): void {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      return;
    }
    if (message.type === 'reset_state') {
      // Not on MCP: the page's Reset state button reaches it here. Pause first, so a reset never
      // leaves the clock running, then reset and broadcast.
      sandbox.pause();
      sandbox.resetState();
      scheduleBroadcast();
      console.log('[ws] reset_state');
      return;
    }
    if (message.type === 'speed') {
      // One shared clock: this changes the tick for every client and every MCP agent.
      const next = message.speed;
      if (isSpeed(next)) {
        speed = next;
        scheduleBroadcast();
        console.log(`[ws] speed ${speed}`);
      }
      return;
    }
    if (message.type !== 'tool') return;
    const name = typeof message.name === 'string' ? message.name : '';
    const input = (message.input as Record<string, unknown> | undefined) ?? {};
    const result = applyTool(name, input);
    log(name, input, result);
    // The world reaches the page before the tool result, so a live `select(id)` finds the new thing.
    broadcast();
    ws.send(JSON.stringify({ type: 'result', reqId: message.reqId, result }));
  }

  const websocket = {
    open(ws: Bun.ServerWebSocket<undefined>) {
      clients.add(ws);
      scheduleBroadcast();
    },
    message(ws: Bun.ServerWebSocket<undefined>, raw: string | Buffer) {
      handleSocketMessage(ws, raw);
    },
    close(ws: Bun.ServerWebSocket<undefined>) {
      clients.delete(ws);
      scheduleBroadcast();
    },
  };

  async function fetchHandler(req: Request, server: Bun.Server<undefined>): Promise<Response | undefined> {
    const path = new URL(req.url).pathname;
    // The page and its assets are Bun's routes, served before this handler; everything it answers —
    // the probe, MCP, the socket — is host-guarded.
    if (!requestAllowed(req)) return json({ error: 'forbidden' }, 403);
    if (path === '/ws') {
      if (server.upgrade(req)) return undefined;
      return json({ error: 'websocket upgrade failed' }, 400);
    }
    if (path === '/live') return json({ live: true });
    if (path === '/mcp') {
      if (req.method === 'POST') return handleMcp(req);
      return new Response('method not allowed', { status: 405 });
    }
    return json({ error: 'not found' }, 404);
  }

  const common = { port: opts.port, hostname: '127.0.0.1', fetch: fetchHandler, websocket };
  const server = opts.index
    ? Bun.serve<undefined, '/' | '/items'>({
        ...common,
        routes: { '/': opts.index, ...(opts.items && { '/items': opts.items }) },
      })
    : Bun.serve<undefined, '/'>(common);

  // A setTimeout chain, not setInterval: a new speed takes effect at the next tick. The server
  // never waits for tokens; the sim's pace is the same for every client and agent.
  let timer: ReturnType<typeof setTimeout> | null = null;
  function tickOnce(): void {
    if (sandbox.playing()) {
      sandbox.advance();
      scheduleBroadcast();
    }
    timer = setTimeout(tickOnce, TICK_MS[speed]);
  }
  timer = setTimeout(tickOnce, TICK_MS[speed]); // the first tick comes one period after start, as before

  return {
    port: server.port,
    stop() {
      if (timer !== null) clearTimeout(timer);
      for (const ws of clients) ws.close();
      clients.clear();
      server.stop(true);
    },
  };
}

if (import.meta.main) {
  const { default: index } = await import('./index.html');
  const { default: items } = await import('./items.html');
  const world = fileStorage(join(import.meta.dir, '.world.json'));
  const running = startServer({ port: PORT, storage: world, index, items });
  console.log(`tinker-sandbox v3 on http://localhost:${running.port} (items-first page at /items)`);
}
