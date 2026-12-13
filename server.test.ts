import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Storage } from './sandbox';
import { type RunningServer, startServer } from './server';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

interface RpcEnvelope {
  jsonrpc: string;
  id?: number | string;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

interface WorldMessage {
  type: 'world';
  look: { tick: number; playing: boolean; things: { id: string; label: string; on: boolean }[] };
  tick: number;
  playing: boolean;
  clients: number;
  sim: { on: string[]; rose: string[]; frac: number };
}

interface ResultMessage {
  type: 'result';
  reqId: number;
  result: Record<string, unknown>;
}

interface Socket {
  ws: WebSocket;
  worlds: WorldMessage[];
  results: ResultMessage[];
  /** Every message in arrival order, so a test can assert what the page sees first. */
  order: (WorldMessage | ResultMessage)[];
}

let server: RunningServer;
let base = '';
let wsBase = '';

beforeAll(() => {
  server = startServer({ port: 0, storage: memoryStorage() });
  base = `http://127.0.0.1:${server.port}`;
  wsBase = `ws://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server?.stop();
});

async function rpc(method: string, params?: Record<string, unknown>, id: number | string = 1): Promise<RpcEnvelope> {
  const res = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  return (await res.json()) as RpcEnvelope;
}

async function call(name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const res = await rpc('tools/call', { name, arguments: args });
  const result = res.result as { structuredContent?: Record<string, unknown> } | undefined;
  return result?.structuredContent ?? {};
}

async function waitFor<T>(find: () => T | undefined, timeout = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const found = find();
    if (found !== undefined) return found;
    if (Date.now() - start > timeout) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function openSocket(): Socket {
  const ws = new WebSocket(`${wsBase}/ws`);
  const worlds: WorldMessage[] = [];
  const results: ResultMessage[] = [];
  const order: (WorldMessage | ResultMessage)[] = [];
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data)) as { type: string };
    if (message.type === 'world') {
      worlds.push(message as WorldMessage);
      order.push(message as WorldMessage);
    } else if (message.type === 'result') {
      results.push(message as ResultMessage);
      order.push(message as ResultMessage);
    }
  });
  return { ws, worlds, results, order };
}

describe('mcp', () => {
  test('initialize echoes a known protocol and names the server', async () => {
    const res = await rpc('initialize', { protocolVersion: '2025-03-26' });
    expect(res.result).toEqual({
      protocolVersion: '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'tinker-sandbox', version: '0.3.0' },
    });
    const other = await rpc('initialize', { protocolVersion: 'nope' });
    expect((other.result as { protocolVersion: string }).protocolVersion).toBe('2025-06-18');
  });

  test('tools/list shows the 16 tools with underscores, no dots', async () => {
    const res = await rpc('tools/list');
    const tools = (res.result as { tools: { name: string }[] }).tools;
    expect(tools).toHaveLength(16);
    for (const tool of tools) {
      expect(tool.name.startsWith('sandbox_')).toBe(true);
      expect(tool.name).not.toContain('.');
    }
  });

  test('history over MCP names the link that fired each relay', async () => {
    const loaded = await call('sandbox_load_preset', { name: 'relay-chain' });
    const ids = loaded.ids as string[];
    const look = (await call('sandbox_look')) as { links: { id: string; a: string; b: string }[] };
    const linkInto = (b: string) => look.links.find((l) => l.b === b)?.id;
    const before = (await call('sandbox_history')) as { seq: number; entries: unknown[] };
    expect(before.entries).toEqual([]);
    await call('sandbox_press', { id: ids[0] });
    await call('sandbox_step', { n: 1 });
    const h = (await call('sandbox_history', { since: before.seq })) as {
      seq: number;
      entries: { seq: number; tick: number; id: string; key: string; kind: string; links: string[] }[];
    };
    expect(h.seq).toBe(before.seq + 5);
    expect(h.entries.map((e) => [e.seq - before.seq, e.tick, e.id, e.key, e.kind, e.links])).toEqual([
      [1, 1, ids[0], '', 'rose', []],
      [2, 1, ids[1], '', 'rose', [linkInto(ids[1])]],
      [3, 1, ids[2], '', 'rose', [linkInto(ids[2])]],
      [4, 1, ids[3], '', 'rose', [linkInto(ids[3])]],
      [5, 1, ids[4], '', 'rose', [linkInto(ids[4])]],
    ]);
  });

  test('the two-key door runs over MCP at the exact ticks', async () => {
    const loaded = await call('sandbox_load_preset', { name: 'two-key-door' });
    const ids = loaded.ids as string[];
    expect(ids).toHaveLength(6);

    expect(await call('sandbox_press', { id: ids[0] })).toEqual({ ok: true });
    expect((await call('sandbox_step', { n: 2 })).tick).toBe(2);
    expect((await call('sandbox_step', { n: 8 })).tick).toBe(10);
    expect(await call('sandbox_press', { id: ids[1] })).toEqual({ ok: true });
    for (const tick of [11, 12, 13, 14]) {
      expect((await call('sandbox_step', { n: 1 })).tick).toBe(tick);
    }

    const look = await call('sandbox_look');
    expect(look.tick).toBe(14);
    const door = (look.things as { id: string; label: string; on: boolean }[]).find((t) => t.label === 'door');
    expect(door?.on).toBe(true);
  });

  test('a notification is acknowledged with an empty 202', async () => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
  });

  test('an unknown method is -32601, and GET /mcp is 405', async () => {
    const res = await rpc('no/such/method');
    expect(res.error?.code).toBe(-32601);
    const get = await fetch(`${base}/mcp`);
    expect(get.status).toBe(405);
  });

  test('a foreign Origin is 403', async () => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://evil.example' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(res.status).toBe(403);
  });

  test('a foreign Host is 403 even with no Origin (the DNS-rebinding guard)', async () => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'evil.example:4518' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(res.status).toBe(403);
  });

  test('a matching evil Host and Origin is 403', async () => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'evil.example:4518', origin: 'http://evil.example:4518' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(res.status).toBe(403);
  });

  test('an Origin that only looks like a LAN IP is refused', async () => {
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://192.168.1.attacker.com' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    expect(res.status).toBe(403);
  });

  test('the socket is host-guarded too', async () => {
    const res = await fetch(`${base}/ws`, { headers: { host: 'evil.example:4518' } });
    expect(res.status).toBe(403);
  });

  test('a LAN host is refused', async () => {
    const res = await fetch(`${base}/live`, { headers: { host: '192.168.0.10:4518' } });
    expect(res.status).toBe(403);
  });

  test('localhost with no Origin is allowed', async () => {
    const res = await fetch(`${base}/live`, { headers: { host: 'localhost:4518' } });
    expect(res.status).toBe(200);
  });

  test('the fallback is 404 JSON, never the page', async () => {
    const res = await fetch(`${base}/.well-known/oauth-authorization-server`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  test('two clients share one world; a tool from one reaches the other', async () => {
    const first = openSocket();
    const second = openSocket();
    try {
      const firstWorld = await waitFor(() => first.worlds.at(-1));
      expect(firstWorld.type).toBe('world');
      await waitFor(() => second.worlds.at(-1));
      expect(await waitFor(() => (first.worlds.at(-1)?.clients === 2 ? first.worlds.at(-1) : undefined))).toBeDefined();

      const reqId = 7;
      first.ws.send(JSON.stringify({ type: 'tool', reqId, name: 'sandbox.place', input: { form: 'orb', x: 1, z: 2 } }));
      const result = await waitFor(() => first.results.find((r) => r.reqId === reqId));
      const id = (result.result as { id?: string }).id;
      expect(id).toBeDefined();

      const seen = await waitFor(() => second.worlds.find((w) => w.look.things.some((thing) => thing.id === id)));
      expect(seen.look.things.some((thing) => thing.id === id)).toBe(true);
    } finally {
      first.ws.close();
      second.ws.close();
    }
  });

  test('a tool result comes after the world it changed', async () => {
    const socket = openSocket();
    try {
      await waitFor(() => socket.worlds.at(-1));
      const reqId = 9;
      socket.ws.send(
        JSON.stringify({ type: 'tool', reqId, name: 'sandbox.place', input: { form: 'slab', x: 5, z: 5 } }),
      );
      const result = await waitFor(() => socket.results.find((r) => r.reqId === reqId));
      const id = (result.result as { id?: string }).id;
      const at = socket.order.findIndex((m) => m.type === 'result' && (m as ResultMessage).reqId === reqId);
      const before = socket.order[at - 1] as WorldMessage;
      expect(before.type).toBe('world');
      expect(before.look.things.some((thing) => thing.id === id)).toBe(true);
    } finally {
      socket.ws.close();
    }
  });

  test('reset_state pauses, resets and broadcasts', async () => {
    await call('sandbox_load_preset', { name: 'two-key-door' });
    await call('sandbox_step', { n: 3 });
    const socket = openSocket();
    try {
      const before = await waitFor(() => socket.worlds.at(-1));
      expect(before.tick).toBe(3);
      socket.ws.send(JSON.stringify({ type: 'reset_state' }));
      const after = await waitFor(() => (socket.worlds.at(-1)?.tick === 0 ? socket.worlds.at(-1) : undefined));
      expect(after.playing).toBe(false);
      expect(after.sim.on).toEqual([]);
      expect(after.look.things.every((thing) => !thing.on)).toBe(true);
    } finally {
      socket.ws.close();
    }
  });
});
