// The live client's in-flight tool calls: one entry per request, resolved by the matching `result`
// message. Pure — no DOM, no socket — so a dropped connection can be tested without a browser.

export type Resolve = (result: Record<string, unknown>) => void;

export interface Pending {
  /** Register a call, to be resolved by `resolve` when its `reqId` comes back. */
  add(reqId: number, resolve: Resolve): void;
  /** Resolve one call; false if its `reqId` is not waiting (a duplicate or late result). */
  resolve(reqId: number, result: Record<string, unknown>): boolean;
  /** Resolve every waiting call with `{error: reason}` and clear the map: the socket dropped. */
  rejectAll(reason: string): void;
  size(): number;
}

export function createPending(): Pending {
  const waiting = new Map<number, Resolve>();
  return {
    add(reqId, resolve) {
      waiting.set(reqId, resolve);
    },
    resolve(reqId, result) {
      const resolve = waiting.get(reqId);
      if (!resolve) return false;
      waiting.delete(reqId);
      resolve(result);
      return true;
    },
    rejectAll(reason) {
      // Snapshot first: a resolver could add to the map while it runs.
      const resolvers = [...waiting.values()];
      waiting.clear();
      for (const resolve of resolvers) resolve({ error: reason });
    },
    size: () => waiting.size,
  };
}
