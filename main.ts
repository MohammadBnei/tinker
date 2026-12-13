// Boot, the render loop, input and the two agent adapters. Reads the sandbox and sends Wishes
// through `actions`: local (v2) runs them on the local table, live (v3) sends them to the server.
// In live mode the server owns the clock and this page mirrors its world; locally the tick is one
// accumulator in this loop.

import { createActions, type Transport } from './actions';
import { createBuildUI } from './build';
import { createCardsDom, type LabelMode } from './cardsDom';
import type { HistoryEntry } from './history';
import { createPending } from './pending';
import { createSpikeRenderer, type SpikeRenderer } from './render';
import { hopsOf, nextTickMs, outcomeOf, replayMs } from './replay';
import { createSandbox, type LookResult, type Sandbox, type Storage, worldReplaced } from './sandbox';
import { STATUS_GLYPH, STATUS_HUE } from './theme';
import { DEFAULT_SPEED, HOP_MS, isSpeed, type Speed, TICK_MS } from './tokens';
import { createToolTable, toolManifest } from './tools';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

const RECONNECT_MS = 2000;
const LABELS_KEY = 'tinker-sandbox-labels';
/** Owner decision (b): a win or fail banner pauses the clock (live: the server's, for every client). */
const PAUSE_ON_ENDING = true;
/** How long a toast stays. */
const TOAST_MS = 4000;

function loadLabelMode(): LabelMode {
  try {
    const v = localStorage.getItem(LABELS_KEY);
    if (v === 'all' || v === 'selected' || v === 'off') return v;
  } catch {
    // A disabled store just means the default.
  }
  return 'all';
}

interface WorldMessage {
  type: 'world';
  look: LookResult;
  sim: { on: string[]; rose: string[]; frac: number };
  tick: number;
  playing: boolean;
  speed: Speed;
  changes: HistoryEntry[];
  clients: number;
  serverTime: number;
}

interface ResultMessage {
  type: 'result';
  reqId: number;
  result: Record<string, unknown>;
}

interface ModelContext {
  registerTool(spec: unknown, options?: { signal?: AbortSignal }): void;
}

// The controller lives on globalThis: a Bun hot reload keeps the global but drops the module,
// so the next boot aborts the previous page's registrations instead of double-registering.
const mcpGlobal = globalThis as typeof globalThis & { __sandboxMcpAbort?: AbortController };

/** `GET /live` says whether a server is serving this page; anything else keeps v2's local world. */
async function probeLive(): Promise<boolean> {
  try {
    const res = await fetch('/live');
    if (!res.ok) return false;
    const body = (await res.json()) as { live?: boolean };
    return body.live === true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const live = await probeLive();
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const storage: Storage | undefined = !live && typeof localStorage !== 'undefined' ? localStorage : undefined;
  const sandbox: Sandbox = createSandbox({ storage, mode: 'build' });
  const table = createToolTable(sandbox);
  const rawActions = createActions(sandbox, table);
  // A refused wish must not be silent: any `{error}` shows in the toast.
  const actions: typeof rawActions = {
    ...rawActions,
    async call(name, input) {
      const result = await rawActions.call(name, input);
      if (typeof result.error === 'string') toast(result.error);
      return result;
    },
  };

  const toastEl = el('toast');
  let toastTimer = 0;
  function toast(message: string): void {
    toastEl.textContent = message;
    toastEl.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, TOAST_MS);
  }

  const canvas = el<HTMLCanvasElement>('scene');
  const fpsEl = el('fps');
  const callsEl = el('calls');
  const thingsEl = el('things');
  const linksEl = el('links');
  const infoEl = el('info');
  const playstateEl = el('playstate');
  const modeEl = el('mode');
  const toolbar = el('toolbar');
  const exploreToolbar = el('explore-toolbar');
  const sheet = el('sheet');
  const mcpEl = el('mcp');
  const liveEl = document.getElementById('live');
  // The sheet sits above whichever toolbar is showing, whatever height it wraps to.
  const ro = new ResizeObserver(() => {
    const h = Math.max(toolbar.offsetHeight, exploreToolbar.offsetHeight);
    document.documentElement.style.setProperty('--toolbar-h', `${h ? h + 16 : 0}px`);
  });
  ro.observe(toolbar);
  ro.observe(exploreToolbar);

  const view: SpikeRenderer = createSpikeRenderer(canvas, sandbox.buildModel, sandbox.buildLayout);
  view.setMode('build');

  const buildUI = createBuildUI({
    sandbox,
    actions,
    view,
    toolbar,
    sheet,
    onChange: () => {
      updateHud();
      buildUI.render();
    },
    onHover: updateHud,
    onPress: flashPressed,
    notify: toast,
    ended: () => !el('ending').hidden,
  });

  // The cards over the canvas. A tap does what a tap on the thing does: in Build the press-or-select
  // branch, in Explore a plain select.
  const cards = createCardsDom(
    el('cards'),
    (id) => {
      if (sandbox.mode() === 'build') {
        buildUI.tapThing(id);
        return;
      }
      sandbox.exploreModel.setSelected(id);
      view.refresh();
      updateHud();
    },
    (id, event) => {
      if (sandbox.mode() === 'build') buildUI.onPointerDown(event, id);
    },
  );

  let labelMode = loadLabelMode();
  const labelsEl = el('labels');
  function setLabelMode(mode: LabelMode): void {
    labelMode = mode;
    try {
      localStorage.setItem(LABELS_KEY, mode);
    } catch {
      // A disabled store just means the choice is not kept.
    }
    for (const b of labelsEl.querySelectorAll<HTMLButtonElement>('button[data-labels]')) {
      b.setAttribute('aria-pressed', String(b.dataset.labels === mode));
    }
  }
  for (const b of labelsEl.querySelectorAll<HTMLButtonElement>('button[data-labels]')) {
    b.addEventListener('click', () => setLabelMode(b.dataset.labels as LabelMode));
  }
  setLabelMode(labelMode);

  // Every wish re-reads the world: refresh the scene, the sim glow and the HUD.
  sandbox.onChange(() => {
    if (sandbox.mode() !== viewMode) {
      // The page has no synthetic Explore any more: an agent's set_mode cannot swap the world.
      sandbox.setMode('build');
    }
    if (playView) renderControls();
    view.refresh();
    view.setSim(sandbox.simInfo());
    updateHud();
    buildUI.render();
  });

  let playView = false;

  function activeModel() {
    return sandbox.mode() === 'build' ? sandbox.buildModel : sandbox.exploreModel;
  }

  function updateHud(): void {
    thingsEl.textContent = String(activeModel().things.length);
    linksEl.textContent = String(activeModel().links.length);
    playstateEl.textContent = sandbox.playing() ? '▶' : '⏸';

    const id = activeModel().state.hovered ?? activeModel().state.selected;
    // Developer chrome is Build's; Explore is a play view.
    for (const id2 of ['calls', 'things', 'links']) el(id2).parentElement?.toggleAttribute('hidden', playView);
    el('mcp').hidden = playView;
    if (!id) {
      infoEl.textContent = playView
        ? 'tap a ▶ button (or the thing) to press it'
        : 'Place, Link, Move — tap a thing to edit it';
      return;
    }
    const thing = activeModel().thing(id);
    if (thing) {
      infoEl.textContent = `${thing.label} · kind ${thing.kind} · rule ${thing.rule}`;
      return;
    }
    const link = activeModel().link(id);
    const name = (tid: string): string => activeModel().thing(tid)?.label ?? tid;
    infoEl.textContent = link ? `link ${name(link.a)} → ${name(link.b)} · ${link.kind}` : 'nothing selected';
  }

  let viewMode: 'explore' | 'build' = 'build';

  // Points the renderer and the toolbars at a mode's world. Both the segmented control and the
  // sandbox's own `set_mode` wish (which an agent can call) come through here.
  function applyMode(mode: 'explore' | 'build'): void {
    view.setWorld(
      mode === 'build' ? sandbox.buildModel : sandbox.exploreModel,
      mode === 'build' ? sandbox.buildLayout : sandbox.exploreLayout,
    );
    view.setMode(mode);
    // Explore's cloud fills a radius of 30, so it needs the far camera; Build's things are placed
    // near the origin, so it opens closer and they read at a usable size.
    view.camera.position.set(0, mode === 'build' ? 18 : 26, mode === 'build' ? 40 : 58);
    view.controls.target.set(0, 0, 0);
    view.controls.update();
    buildUI.setVisible(mode === 'build');
    toolbar.hidden = mode !== 'build';
    exploreToolbar.hidden = mode !== 'explore';
    for (const el2 of modeEl.querySelectorAll<HTMLButtonElement>('button[data-mode]')) {
      el2.setAttribute('aria-pressed', String(el2.dataset.mode === mode));
    }
    viewMode = mode;
  }

  // Explore is the control view of the same world Build edits (the live world when served): no
  // editing tools, one button per press-able thing, and a tap on a button thing presses it. The
  // synthetic v1 cloud is no longer reachable from the page.
  let stripKey = '';
  function renderControls(): void {
    const things = sandbox.buildModel.things.filter((t) => t.rule === 'button');
    // Rebuild only when the set of buttons changes: a rebuild between pointerdown and pointerup
    // would drop the click, and live snapshots arrive every tick.
    const key = JSON.stringify(things.map((t) => [t.id, t.label]));
    if (key === stripKey) return;
    stripKey = key;
    const buttons = things.map((t) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `▶ ${t.label}`;
      b.dataset.id = t.id;
      b.addEventListener('click', () => void buildUI.press(t.id));
      return b;
    });
    const frame = document.createElement('button');
    frame.type = 'button';
    frame.textContent = 'Frame';
    frame.addEventListener('click', () => view.frameAll());
    exploreToolbar.replaceChildren(...buttons, frame);
  }

  // The strip button of a pressed thing flashes, whichever way the press came (strip, card, scene).
  function flashPressed(id: string): void {
    for (const b of exploreToolbar.querySelectorAll<HTMLButtonElement>('button[data-id]')) {
      if (b.dataset.id !== id) continue;
      b.classList.add('flash');
      window.setTimeout(() => b.classList.remove('flash'), 300);
    }
  }

  // Explore plays: a paused world would only queue a press.
  function autoplay(): void {
    if (!sandbox.playing()) void actions.call('sandbox.play');
  }

  function setMode(mode: 'explore' | 'build'): void {
    playView = mode === 'explore';
    stripKey = '';
    sandbox.setMode('build');
    applyMode('build');
    buildUI.setVisible(!playView);
    buildUI.setTool(playView ? 'view' : 'place');
    toolbar.hidden = playView;
    exploreToolbar.hidden = !playView;
    if (playView) renderControls();
    for (const el2 of modeEl.querySelectorAll<HTMLButtonElement>('button[data-mode]')) {
      el2.setAttribute('aria-pressed', String(el2.dataset.mode === mode));
    }
    view.setSim(sandbox.simInfo());
    updateHud();
    view.frameAll();
    if (playView) autoplay();
  }

  for (const el2 of modeEl.querySelectorAll<HTMLButtonElement>('button[data-mode]')) {
    el2.addEventListener('click', () => setMode(el2.dataset.mode as 'explore' | 'build'));
  }

  // The loop's own state, read by the run controls too. The speed only spaces the ticks in
  // wall-clock time; it never changes what a step computes.
  let last = performance.now();
  const start = last;
  let acc = 0;
  let lastViewTick = sandbox.tick();
  let fpsAccum = 0;
  let fpsFrames = 0;
  let speed: Speed = DEFAULT_SPEED;
  let tickMs = TICK_MS[speed];
  let lastSeq = 0;
  // The last replay's start and lightAt, so the ending waits for its outcome token to arrive.
  let lastLight: { at: number; lightAt: Record<string, number>; hop: number } | null = null;

  /**
   * Replays the newest tick's changes as tokens. Locally the next tick waits for the replay; live,
   * the server ticks every `TICK_MS` and never waits, so the hops shrink to fit one tick. Reduced
   * motion: no hops, everything lights at once.
   */
  function replay(entries: HistoryEntry[]): void {
    const fresh = entries.filter((e) => e.seq > lastSeq);
    if (fresh.length === 0) {
      tickMs = TICK_MS[speed];
      return;
    }
    lastSeq = fresh[fresh.length - 1].seq;
    const tick = fresh[fresh.length - 1].tick;
    const r = hopsOf(
      sandbox.graph(),
      fresh.filter((e) => e.tick === tick),
    );
    const fit = live ? Math.min(1, TICK_MS[speed] / Math.max(1, replayMs(r.hops, speed))) : 1;
    const hop = reduceMotion.matches ? 0 : HOP_MS[speed] * fit;
    // ponytail: the renderer's token replay went with the items page (PR 4); this page goes in PR 5, so it draws none.
    tickMs = live ? TICK_MS[speed] : nextTickMs(speed, r.hops);
    lastLight = { at: performance.now(), lightAt: r.lightAt, hop };
  }

  // --- The live client: the server's world over one WebSocket. --------------------------------
  let socket: WebSocket | null = null;
  let nextReq = 1;
  const pending = createPending();
  let liveClients = 0;
  let lastTickAt = performance.now();
  let lastWorldTick = sandbox.tick();
  let lastWorldPlaying = sandbox.playing();

  function setLiveBadge(state: 'live' | 'reconnecting'): void {
    if (!liveEl) return;
    if (state === 'reconnecting') {
      liveEl.textContent = '🌐 reconnecting…';
      return;
    }
    liveEl.textContent = `🌐 live · ${liveClients} client${liveClients === 1 ? '' : 's'}`;
  }

  function sendReset(): void {
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'reset_state' }));
  }

  const transport: Transport = {
    call(name, input) {
      return new Promise((resolve) => {
        if (!socket || socket.readyState !== WebSocket.OPEN) {
          resolve({ error: 'not connected' });
          return;
        }
        const reqId = nextReq++;
        pending.add(reqId, resolve);
        socket.send(JSON.stringify({ type: 'tool', reqId, name, input }));
      });
    },
  };

  function onWorld(message: WorldMessage): void {
    // World messages also fire on edits and joins, so reset the clock only on a real tick or flip.
    if (message.tick !== lastWorldTick || message.playing !== lastWorldPlaying) lastTickAt = performance.now();
    lastWorldTick = message.tick;
    lastWorldPlaying = message.playing;
    liveClients = message.clients;
    setLiveBadge('live');
    if (isSpeed(message.speed)) {
      speed = message.speed;
      tickMs = TICK_MS[speed];
      setSpeedButtons(speed);
    }
    // A preset load or a clear-then-place from an agent replaces the build world from outside:
    // frame the camera on it, as the Presets button does for a local load.
    const previous = sandbox.buildModel.things.map((t) => t.id);
    sandbox.applySnapshot(message.look, message.tick, message.playing);
    if (
      sandbox.mode() === 'build' &&
      worldReplaced(
        previous,
        sandbox.buildModel.things.map((t) => t.id),
      )
    ) {
      view.frameAll();
    }
    view.setSim(sandbox.simInfo());
    replay(message.changes ?? []);
    updateHud();
  }

  function connect(): void {
    // A restarted server counts seq from 0 again, so the page must not skip its first entries.
    lastSeq = 0;
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    socket.addEventListener('message', (event) => {
      let message: { type?: string };
      try {
        message = JSON.parse(String(event.data)) as { type?: string };
      } catch {
        return;
      }
      if (message.type === 'world') onWorld(message as WorldMessage);
      else if (message.type === 'result') {
        const result = message as ResultMessage;
        pending.resolve(result.reqId, result.result);
      }
    });
    socket.addEventListener('close', () => {
      socket = null;
      // Every call in flight will never see its result: fail them, so a waiting page is not stuck.
      pending.rejectAll('disconnected');
      setLiveBadge('reconnecting');
      window.setTimeout(connect, RECONNECT_MS);
    });
    socket.addEventListener('error', () => {
      socket?.close();
    });
  }

  if (live) {
    actions.setTransport(transport);
    connect();
  }

  // --- Run controls. --------------------------------------------------------------------------
  // Local Explore owns its own world: the run controls act on the sandbox directly, so the tool
  // table's `set_mode build` never flips the page out of Explore. Live and local Build go through
  // the one action path as before.
  function localExplore(): boolean {
    return !actions.live() && sandbox.mode() === 'explore';
  }

  // An ending is final: Play and Step wait for Try again.
  function endedBlock(): boolean {
    if (el('ending').hidden) return false;
    toast('Press Try again to play again');
    return true;
  }

  el<HTMLButtonElement>('play').addEventListener('click', async () => {
    if (endedBlock()) return;
    if (localExplore()) sandbox.play();
    else await actions.call('sandbox.play');
    updateHud();
  });
  el<HTMLButtonElement>('pause').addEventListener('click', async () => {
    if (localExplore()) sandbox.pause();
    else await actions.call('sandbox.pause');
    view.setSim(sandbox.simInfo());
    updateHud();
  });
  el<HTMLButtonElement>('step').addEventListener('click', async () => {
    if (endedBlock()) return;
    if (localExplore()) sandbox.stepTicks(1);
    else await actions.call('sandbox.step', { n: 1 });
    acc = 0; // a manual step must not leave a partial tick for the loop to finish
    view.setSim(sandbox.simInfo());
    updateHud();
  });
  el<HTMLButtonElement>('sim-reset').addEventListener('click', async () => {
    const wasPlaying = sandbox.playing();
    if (live) {
      // Reset state is not on MCP: the server applies the WebSocket message.
      sendReset();
    } else {
      sandbox.resetState();
    }
    if (wasPlaying) await actions.call('sandbox.play');
    view.setSim(sandbox.simInfo());
    updateHud();
  });

  // Speed spaces the ticks in wall-clock time. Live, the server owns it (one shared clock for every
  // client and agent): the buttons send the choice and follow the server's world message back.
  const speedEl = el('speed');
  function setSpeedButtons(next: Speed): void {
    for (const b of speedEl.querySelectorAll<HTMLButtonElement>('button[data-speed]')) {
      b.setAttribute('aria-pressed', String(b.dataset.speed === next));
    }
  }
  for (const b of speedEl.querySelectorAll<HTMLButtonElement>('button[data-speed]')) {
    b.addEventListener('click', () => {
      const chosen = b.dataset.speed;
      if (!isSpeed(chosen)) return;
      if (live) {
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'speed', speed: chosen }));
        }
        return;
      }
      speed = chosen;
      tickMs = TICK_MS[speed];
      setSpeedButtons(speed);
    });
  }
  setSpeedButtons(speed);

  // --- The ending: a win or fail banner, shown once its outcome token has arrived. ---------------
  const endingEl = el('ending');
  const endingText = el('ending-text');
  let lastOutcome: ReturnType<typeof outcomeOf> = null;

  function showEnding(): void {
    if (!playView) {
      if (lastOutcome !== null) {
        lastOutcome = null;
        endingEl.hidden = true;
      }
      return;
    }
    const found = outcomeOf(sandbox.buildModel.things, sandbox.simInfo().on);
    // If the outcome thing is in the last replay and its token has not arrived yet, show nothing.
    const arrived =
      found !== null &&
      (lastLight === null ||
        lastLight.lightAt[found.id] === undefined ||
        performance.now() >= lastLight.at + lastLight.lightAt[found.id] * lastLight.hop);
    const shown = arrived ? found : null;
    if (shown?.id === lastOutcome?.id) return;
    lastOutcome = shown;
    if (!shown) {
      endingEl.hidden = true;
      return;
    }
    const status = shown.outcome === 'win' ? 'ok' : 'failed';
    endingText.textContent = `${STATUS_GLYPH[status]} ${shown.label}`;
    endingEl.style.color = `#${STATUS_HUE[status].toString(16).padStart(6, '0')}`;
    endingEl.hidden = false;
    // Pause once, when the banner appears and the clock is still running. Play without Try again
    // keeps the banner and does not pause again (the outcome did not change).
    if (PAUSE_ON_ENDING && sandbox.playing()) {
      if (live) void actions.call('sandbox.pause');
      else sandbox.pause();
    }
  }

  el<HTMLButtonElement>('try-again').addEventListener('click', async () => {
    if (live) {
      sendReset();
      await actions.call('sandbox.play');
    } else {
      sandbox.resetState();
      sandbox.play();
    }
    view.setSim(sandbox.simInfo());
    showEnding();
    updateHud();
  });

  // Explore's v1 tools (hidden in Build).
  el<HTMLButtonElement>('lock').addEventListener('click', () => {
    const id = sandbox.exploreModel.state.selected;
    if (!id) return;
    sandbox.exploreLayout.wish('lock', { id });
    view.refresh();
  });
  el<HTMLButtonElement>('expand').addEventListener('click', () => {
    const id = sandbox.exploreModel.state.selected;
    if (!id) return;
    sandbox.exploreModel.wish('expand', { id });
    sandbox.exploreLayout.sync();
    view.refresh();
    updateHud();
  });
  el<HTMLButtonElement>('world-reset').addEventListener('click', () => {
    sandbox.exploreModel.reset();
    sandbox.exploreLayout.reset();
    view.refresh();
    updateHud();
  });

  // Explore pointer behaviour (v1): drag a thing onto another to link them `related`.
  let exploreDrag: string | null = null;
  let exploreEmptyDown: { x: number; y: number } | null = null;

  function exploreTolerance(pointerType: string): number {
    return pointerType === 'touch' ? 24 : 0;
  }

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (sandbox.mode() === 'build') {
        if (buildUI.onPointerDown(event)) event.stopPropagation();
        return;
      }
      const id = view.pick(event.clientX, event.clientY, exploreTolerance(event.pointerType));
      if (id) {
        exploreDrag = id;
        view.beginLink(id);
        view.controls.enabled = false;
      } else {
        exploreEmptyDown = { x: event.clientX, y: event.clientY };
      }
    },
    { capture: true },
  );

  window.addEventListener('pointermove', (event) => {
    if (sandbox.mode() === 'build') {
      buildUI.onPointerMove(event);
      return;
    }
    if (exploreDrag) {
      view.dragLinkTo(event.clientX, event.clientY);
      return;
    }
    if (event.pointerType !== 'mouse') return;
    const id = view.pick(event.clientX, event.clientY, 0);
    if (id !== sandbox.exploreModel.state.hovered) {
      sandbox.exploreModel.setHovered(id);
      updateHud();
    }
  });

  window.addEventListener('pointerup', (event) => {
    if (sandbox.mode() === 'build') {
      buildUI.onPointerUp(event);
      return;
    }
    if (exploreDrag) {
      const from = exploreDrag;
      exploreDrag = null;
      view.endLink();
      view.controls.enabled = true;
      const target = view.pick(event.clientX, event.clientY, exploreTolerance(event.pointerType));
      if (target && target !== from) {
        sandbox.exploreModel.wish('link', { a: from, b: target, kind: 'related' });
        sandbox.exploreLayout.sync();
        view.refresh();
      } else {
        sandbox.exploreModel.setSelected(from);
        view.refresh();
        updateHud();
      }
      return;
    }
    if (exploreEmptyDown) {
      const moved = Math.hypot(event.clientX - exploreEmptyDown.x, event.clientY - exploreEmptyDown.y);
      exploreEmptyDown = null;
      if (moved < 5) {
        sandbox.exploreModel.setSelected(null);
        view.refresh();
        updateHud();
      }
    }
  });

  window.addEventListener('pointercancel', () => {
    if (sandbox.mode() === 'build') buildUI.onPointerCancel();
    exploreEmptyDown = null;
    if (!exploreDrag) return;
    exploreDrag = null;
    view.endLink();
    view.controls.enabled = true;
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && sandbox.mode() === 'build') buildUI.onEscape();
  });

  window.addEventListener('resize', () => view.resize());

  // --- The two adapters over the one action path. ---------------------------------------------
  function registerWebMcp(): boolean {
    const mc = (document as Document & { modelContext?: ModelContext }).modelContext;
    if (!mc?.registerTool) return false;
    mcpGlobal.__sandboxMcpAbort?.abort();
    const abort = new AbortController();
    mcpGlobal.__sandboxMcpAbort = abort;
    try {
      for (const tool of Object.values(table)) {
        mc.registerTool(
          {
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            execute: async (input: Record<string, unknown>) => agentCall(tool.name, input),
          },
          { signal: abort.signal },
        );
      }
    } catch {
      // Registration failed: abort what we started and fall back to the window.sandbox badge.
      abort.abort();
      mcpGlobal.__sandboxMcpAbort = undefined;
      return false;
    }
    return true;
  }

  // An agent's `set_mode build` leaves the play view, so the tabs match what it asked for.
  async function agentCall(name: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
    const result = await actions.call(name, input);
    if (name === 'sandbox.set_mode' && !result.error) {
      if (input.mode === 'build' && playView) setMode('build');
      if (input.mode === 'explore') setMode('explore');
    }
    return result;
  }

  const windowSandbox: Record<string, unknown> = { tools: () => toolManifest(table) };
  for (const tool of Object.values(table)) {
    windowSandbox[tool.name.replace(/^sandbox\./, '')] = async (input: Record<string, unknown> = {}) =>
      agentCall(tool.name, input);
  }
  (window as Window & { sandbox?: unknown }).sandbox = windowSandbox;

  let usingMcp = false;
  try {
    usingMcp = registerWebMcp();
  } catch {
    usingMcp = false;
  }
  mcpEl.textContent = usingMcp ? '🤖 WebMCP' : '🤖 window.sandbox';

  setMode('explore');

  // --- The render loop. -----------------------------------------------------------------------
  function loop(now: number): void {
    let dt = (now - last) / 1000;
    last = now;
    const tickS = tickMs / 1000;
    if (dt > tickS) dt = tickS;

    if (live) {
      // The server owns the clock. `frac` is the time since the last tick message, so particles
      // stay fluid between broadcasts.
      sandbox.setFrac(sandbox.playing() ? Math.min(1, Math.max(0, (now - lastTickAt) / tickMs)) : 0);
    } else if (sandbox.playing()) {
      acc += dt;
      let ticks = 0;
      while (acc >= tickS && ticks < 4) {
        sandbox.advance();
        acc -= tickS;
        ticks++;
      }
      if (acc >= tickS) acc = 0;
      sandbox.setFrac(acc / tickS);
    } else {
      acc = 0;
      sandbox.setFrac(0);
    }

    if (sandbox.tick() !== lastViewTick) {
      lastViewTick = sandbox.tick();
      if (!live) replay(sandbox.history(lastSeq).entries);
      view.setSim(sandbox.simInfo());
      // Only Explore's info card follows the tick; rebuilding Build's editor would eat typing and clicks.
      if (buildUI.tool() === 'view') buildUI.render();
    } else {
      view.setFrac(sandbox.frac());
    }

    showEnding();
    view.frame((now - start) / 1000);

    // After the render: the camera's matrices are current, so the projection is this frame's.
    cards.update({
      model: activeModel(),
      mode: sandbox.mode(),
      sim: sandbox.simInfo(),
      screenOf: view.screenOf,
      labelMode,
    });

    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 1) {
      fpsEl.textContent = (fpsFrames / fpsAccum).toFixed(0);
      fpsAccum = 0;
      fpsFrames = 0;
      updateHud();
    }
    callsEl.textContent = String(view.drawCalls());
    requestAnimationFrame(loop);
  }

  updateHud();
  requestAnimationFrame(loop);
}

void main();
