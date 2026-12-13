# Tinker

Tinker is a small visual language for systems you can build, run and ask "why?". It is a generic
TypeScript library plus a sandbox page:

- **Forms**: a closed set of shapes for the things in a system (Thing, Store, When; places, gates,
  switches, timers), each with one meaning.
- **Links**: cause, flow, wish and related, read the same way everywhere.
- **Tick engine** (`world.ts`): a pure, deterministic step over a world. Items move along flows,
  gates count their inputs, waits hold for a delay. No three.js, no DOM.
- **Why chains** (`present.ts`): every item and every fact can explain itself in plain words, back to
  the press or the switch that caused it.
- **Theme interface** (`theme.ts`): the engine exports names, never looks. A theme maps each name to
  a colour, glyph and shape, and `checkTheme` holds it to the rules (hue for status only, always with
  a glyph, readable under deuteranopia).
- **Components** (planned): reusable sub-systems you can drop into a world.

The example worlds (a small cluster, a service chain with alerting, a review loop) use generic names
only: `node-1`..`node-3`, `gpu-node`, `database`, `auth`, `model-gateway`, `chat`.

## Run the sandbox

```sh
bun install
bun run dev        # the items page (items.html) on Bun's dev server
bun run build      # bundles items.html into dist/
bun index.html     # the older Build/Explore page, world in the tab
bun run serve      # the older page with one live world shared by every tab (PORT, default 4518)
```

## Checks

```sh
bun test
bun run typecheck
bun run lint       # biome ci .
bun run build
```

CI runs the same steps (`.github/workflows/ci.yml`, on `ubuntu-latest`).

## Learning ladder

The sandbox teaches the language one concept at a time. `ladder.ts` holds 23 steps, each a small
world with a task, a plain intro, an answer and a check that reads only the world and its log:
one item, a gate, a switch that starts on, a timer, two exits, room, a why chain, 2 of 3, NOT, a
wait; then pods and machines, spreading, a pinned pod, Terminating, quorum, the toleration, the
full cluster and its services. Each step's solution is a recorded story under `scenarios/ladder/`
(details below).

## Glossary (the Go core)

The Go core (`graph/`, `tick/`, `tick/present/`, `corpus/`, module `git.bnei.dev/MohammadBnei/tinker`) uses these words, one meaning each (mountain
`plan/34`):

| Word                          | Meaning                                                                                                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Graph, Node, Edge             | the core's data                                                                                                                              |
| Kind                          | every name the Schema declares (never "Type")                                                                                                |
| Schema                        | the kinds, as data: ends, Symmetric, Acyclic, MaxIn, Trust, Attrs                                                                            |
| Junction                      | a node kind that costs 0 hops on a walk                                                                                                      |
| A, B                          | an edge's two ends; an edge has no id, its identity is its kind and ends                                                                     |
| Attrs                         | free key-value pairs (a node's x and z are attrs the core ignores)                                                                           |
| Evidence `{Kind, Ref, Say}`   | why an edge exists                                                                                                                           |
| Trust                         | checked or unchecked: drawn as a mark, never a hue                                                                                           |
| Status                        | a work outcome (ok, pending, failed, expired): owns hue                                                                                      |
| Walk, Reach `{ID, Hops, Via}` | one shortest-path tree from a focus; Path reads Via                                                                                          |
| Hops                          | distance from the focus                                                                                                                      |
| Marking                       | the tick's moving state (items, claims, memory, tick)                                                                                        |
| Item, Claim, Wish, Event      | a token, a latched fact, a press, one log entry of a tick step (`tick/`)                                                                     |
| Flags                         | names from `Marks` (unknown, stale, switch) that a host hands in per node                                                                    |
| View                          | what `present.Present` returns for one tick: nodes, items, buttons and status                                                                |
| Why chain, why card           | the steps showing why an item is where it is, from the marking and the log; the card is the chain in plain words, and can explain a node too |
| Corpus                        | a system written down in the v0 sign language (`corpus/`); `Validate` owns the rules, its `Schema` is vocabulary only                        |

## Credits and license

The 3D models in `assets/models/` are CC0 1.0 (public domain): Kenney (www.kenney.nl), CreativeTrio
(Alarm Clock, via poly.pizza), and toys built for this sandbox. See `assets/models/CREDITS.md` and
`assets/models/LICENSE`. The code is under the WTFPL: see `LICENSE`.

## Live world

One Bun server (`server.ts`) owns one world, its clock and the tool table; pages and agents act on it
together. Agents call MCP tools over HTTP, pages connect over WebSocket, and every page shows the
same world.

- Open `http://localhost:4518` (only this machine can reach the server). Each page
  probes `GET /live`, opens `GET /ws`, and shows the HUD badge **🌐 live · N clients** when it is
  connected (or **🌐 reconnecting…** and retries every 2 s after a drop).
- Add an MCP client to the same world, for example Claude Code:

  ```sh
  claude mcp add --transport http tinker-sandbox http://localhost:4518/mcp
  ```

  Then ask the agent to build the two-key door; its `sandbox_*` calls appear on every page, and the
  server logs one `[mcp] …` line per call.

The server keeps the world in `.world.json` (gitignored) through a `Storage` over synchronous file
reads and writes. Its clock is one `setInterval(250 ms)`: while playing, it advances the sandbox and
broadcasts; **pages do not tick it**. The server world is Build-only — `sandbox.set_mode` answers
`{error: "server world is build-only"}` but stays in `tools/list`, so the count stays 16.

In live mode the page's Build sandbox becomes a **mirror**: each `world` message replaces it from the
`look` through `sandbox.applySnapshot` (ids kept, no storage write), and `frac` is the time since the
last tick message, so particles stay fluid. Every Build wish goes through one path,
`actions.call(name, input)` — locally it runs `runTool` on the local table, live it sends the tool
over the WebSocket. Explore mode stays purely local.

**Local only.** The server listens on `127.0.0.1`, and the MCP endpoint and the socket are
host-guarded: the `Host` and, when present, the `Origin` must name `localhost` or `127.0.0.1`
(anything else is 403). That blocks DNS rebinding: `evil.example` resolving to `127.0.0.1` still
sends `Host: evil.example`. There is no auth, so anything on this machine can drive the world.

## Modes

A segmented control at the top of the HUD switches between two worlds.

- **Explore** — v1, unchanged: the 50 seeded things, health colours, hover, lock and expand.
- **Build** — starts empty (or from a preset) and has three tools in a toolbar:
  - **Place**: a tap on empty space opens a palette of 5 forms; the chosen thing is created where the
    tap ray meets `y = 0`. A subtle `GridHelper` shows that plane in Build only.
  - **Link**: a drag from one thing to another creates a link; its kind is the last kind used,
    `causes` by default.
  - **Move**: a drag moves a thing along `y = 0`, snapped to 1; a tap (under 5 px) selects it or,
    while playing, presses a `button`, as with the other tools. The layout is the only writer of
    positions and pins the thing there, so the force layout does not run in Build. **Tidy** runs it
    once on the unpinned things only.

A tap on a thing selects it; a tap within 12 px of a link selects that link. The **edit panel**
shows on a selection: for a thing its rule (one button per rule), its label and **Delete**; for a
link its kind (`related`, `causes`, `flows`), **Flip direction** and **Delete**. On a phone it is a
bottom sheet and every button is at least 44 px.

**Run controls** are always visible: **Play** / **Pause**, **Step** (one tick) and **Reset state**
(every thing off, counters at 0, the layout kept). While playing, a tap on a `button` thing presses
it — a Wish `press(id)` to the sim.

A **Presets** button opens the six example machines; loading one replaces the current build and
frames the camera on it. **Frame** re-fits the camera to the whole build by hand.

## Cards

Every thing can carry a readable card that follows it on screen: the label, and nearer in a chip
that shows the rule name on a neutral chip; the card's border lights while the thing is on (Build);
the status glyph (✓ ok, ⧗ pending, ✕ failed, – expired) shows in its Okabe-Ito hue, only when the
thing has a status (Explore today). Cards thin out with
distance (`full` below 45 units, `label` below 110, none beyond) and never overlap; the nearest wins,
and the selected and hovered always win through the priority. The **Labels** control in the HUD
switches between **All**, **Selected** and **Off**, kept in `localStorage` (default All). A tap on a
card does what a tap on its thing does: select it, or press it while playing. In Explore the card
also shows the thing's kind. The selected link gets a small chip at its midpoint with its kind.

## The simulation

`sim.ts` is the pure tick simulation, `rules.ts` the pure rule table. Neither imports three or the
DOM. The tick is fixed at 4 per second (250 ms), driven by one accumulator in the render loop; there
is no `setInterval` and no second clock.

- **State**: per thing `on: boolean` plus `mem: number` (and `prev`, the OR of its inputs one tick
  earlier). Signals travel only along `causes` and `flows` links, from `a` to `b`.
- **Links take no time**: `step(graph, state, pressed) -> state'` computes tick t+1 from tick t, and
  a thing reads the **new** cells of its sources, so a whole chain settles within one step. The one
  exception is a link into a `wait`: it reads the old state, which is exactly what a wait is (a
  one-tick delay). All time sits in waits, so a loop must hold a wait; the sandbox rejects a change
  that creates one without. Evaluation order never changes the result.
- **Cause and flow**: a `causes` link carries its source's level; a `flows` link carries one object
  per rise of its source. A link with `clear: true` is a "clears when" link: into a `hold`, it turns
  the hold off.
- **Queues**: a `flows` link with a `capacity` (an integer >= 1) is a FIFO queue that never holds
  more than `capacity` items. Each rise of its source pushes one item, the key that rose (several
  keys in one tick go in key order). The target takes the head item in a tick only if it was off
  for every key the tick before and no clear link into it is on. An item that finds the queue full
  is held at the source (`held`), which is then waiting (`waitingIds`), and moves in, in order, when
  there is room; nothing is dropped. A queue is not a wait: a loop through it still needs a `wait`.
- **Stores**: a thing with `groupBy` (a list of label names) is a Store. It holds a set of keyed
  items (`items`, the count badge): an item is set by any input, removed by any clear input, and
  dropped when a newer version of its subject is seen. Its keyed cells are its groups, not its items:
  an item's group key is `{name=value,...}` from its labels (`labels` on the graph, by subject), and a
  group is on while it holds an item. A group rises once, on its first item, so a `wait` and a notify
  after it fire once per group: 5 alerts in 2 groups give 2 notifies. A Store takes one item per tick
  from a queue even while it holds others; its rule is not used.

| rule      | meaning                                                                                         |
| --------- | ----------------------------------------------------------------------------------------------- |
| `button`  | on for 2 ticks after a `press`, then off                                                        |
| `clock`   | on for 1 tick every `period` ticks, when `tick % period === phase` (defaults 4 and 0)           |
| `relay`   | on if any input is on (the default for a new orb)                                               |
| `and`     | on if it has at least 2 inputs and all are on                                                   |
| `not`     | on if no input is on (0 inputs is always on)                                                    |
| `latch`   | flips `mem` on a rising edge of any input; on if `mem === 1`                                    |
| `counter` | counts rising edges in `mem`; on for 1 tick at 3, then resets `mem` to 0                        |
| `wait`    | on if any input was on one tick earlier                                                         |
| `hold`    | on once any input is on, off while any clear link is on (clear wins); otherwise keeps its state |

Defaults when a thing is placed: orb → `relay`, cube → `and`, slab → `latch`, spike → `not`,
ring → `clock`.

## How it looks

- `channels.ts` holds the table: one meaning per channel, enforced by a test. It holds meanings only.
- The engine and presenter export names, never looks (`FORMS`, `BEHAVIOURS`, `LINK_KINDS`, `EVENT_KINDS` in
  `world.ts`; `NODE_STATES`, `STATUSES`, `MARKS`, `KEY_SLOTS` in `present.ts`). A projector maps each name to its
  colour, glyph and shape with a `Theme`, which `checkTheme` holds to the rules (every name covered; hue for status
  only, always with a glyph; apart under deuteranopia; each meaning shown once). `theme.ts` is the sandbox's one
  theme (Okabe-Ito).
- The items page (`items.html`, engine v5) shows 6 node states: idle, held ◆, waiting ⧗ and your turn ▶ (amber),
  win ✓ and fail ✕. Resting is not waiting (R15): a parked item is amber only for no room, behind another, a
  timer, your turn, no way out, a guard term that is normally true (it holds in the baseline) and fell, or a guard
  term that is armed (it opens as the cause graph settles from now, timers frozen: a press or a timer is already
  through); an item held only by normally false terms that stay shut rests and leaves its place idle (a counting
  wait is then what the status line names). A counting gate (any or all) reads `3/3 ≥2`,
  the inputs that hold now and what it needs. A NOT cause ends in a bar. A world state Thing's label is its switch
  (⏻): a tap sends the owner's `set` for the next tick. The HUD shows `1 tick = N s`. A chip or a mark opens the
  card: the item's why-chain in plain words (`whyCard`: labels, the Theme's `words` first, ticks once), and "why"
  lights the links it walked for 2.5 s while the rest dim. Labels never overlap one another: placed by rank, under,
  beside or above their mark, wrapped, or shortened to their glyph and count.
- Each item view carries `slot`, its identity (`slotOf`: a fixed hash of the subject mod `SLOTS`, the same in every
  projector), and `stack`, its place in its node's stable order (Route's order, then the ended items). Neither is a
  look: the projector draws identity and the stack.
- Routing is a registry (`world.ts` `ROUTES` and `ROUTE_RULES`): a place names its rule in `route`, `first-fit` by
  default (link order) or `least-loaded` (the most room left, ties to link order; the cluster's Pending). A host
  adds a rule by adding its name and a pure, deterministic function there; `world.test.ts` runs the conformance
  tests on every rule, and the new rule adds a test of what it picks. `parseWorld` refuses an unknown name.
- Library state (`state.test.ts`), data a projector may show or leave out. `claimChain(world, log, {node, key?,
  tick?})` is the one claim walk: why a claim holds or not, from the cause links' `by` refs (a world node's key is
  always `''`); `whyChain` is an item's head step plus claimChain from its terms, and `whyCard` takes a subject or
  a claim entry ("why is B harmed"). A cascade's roots are the walk's leaf set, the steps whose `by` names no told
  node; there is no single first root. `ViewModel.change` is true when the step that made the tick changed
  something (any event but a refusal). The item card says `it can never leave` when no timer runs and no way out
  could ever open (a fixpoint over the cause graph, read on demand for the card, never per frame): room now is
  `blockers`' (the room the last Route left), room ever needs a drain whose guard could open. A gloss is a Theme
  word under `gloss/<node id>` (a node id never holds `/`, so the key never clashes with an id, dots or not), and
  `NodeView.gloss` carries it. "The next change" is not the library's: a page steps a copy itself, and every
  horizon (a wait's delay, a timer, a clock's period) is at most `DELAY_MAX`, so 360 quiet steps mean a fixed point.
- A state may start on (R4b, owner 2026-12-12: a switch read "node-1 unplugged" read as already unplugged). A
  world state Thing with `start: 'on'` holds from the first world (`baseline`, since 0), so a switch is named by its
  healthy fact (`node-1 online`, `database up`) and turning it off is the fault; the presets read faults
  through a NOT (`auth down`, and NotReady as a wait over NOT online). Then it latches as any state: any actor
  switches it off or on (the log names who; a host gates it with the allow hook, `Allow` in Go, `allow` in TS: pure, gets a copy
  of the wish, "" allows, else the refusal reason, checked first per wish; in one tick only a switch that differs from the state at
  t-1 counts, and of those the last in actor order wins, so a switch back to the old value does nothing; edits get no hook,
  the host checks before it edits; a freeze is a host rule, no engine code), and a set input turns it on again. It never rises at
  the start (a count, a cause-fed source and a gate see no change at tick 1), and a wait reads a told claim of the first world as held for any delay. An
  item's state cannot start on (`parseWorld` refuses it: it has no claim before its item exists). Its why-leaf is `on
  at 0`; the card says `is on from the start`.
- A wait takes a NOT input from a world fact (R8): it reads lit from the tick its node fell, kept in
  `mem['off/<node>']` until the node holds again (never held: off since 0, so held for any delay). `litFor` is the
  one reading, used by `step`, the wait's count and the why walk (`not x held h of d`): the walk hands it the input
  as the log has it. A walk of the world now counts to now while nothing switched since, so the card and the label
  say the same `h`; a walk into the past keeps the count of its tick. A wait names what blocks it: an input not lit,
  else the input lit the shortest.
  The card names what a NOT input did: `NotReady went on at tick 6, because node-1 online went off`.
- The status line ranks the items in flight (after the gates where it is your turn): the viewer's own first (what
  made the item or holds it goes back to a press or a switch), then the newest change, then the key. An item nobody
  pressed for, an always-firing alert, never pushes out the one you caused. With nothing in flight it names, in
  turn: the last ending, each wait that counts, each item that rests where it moved to (`#1 rests at B until gate
  open is on`; an item resting where it started is as at start), then only the facts that differ from the
  baseline (`on: x · off: y`), after the resting items (`·`) as their reason, else `all as at start`. An item
  at a place no flow leaves rests there while its way in would still take it (no flow enters, or an in-flow's
  guard terms all hold for it now: `#web rests at machine-2`); once every way in is shut for it (machine-2 went not
  ready under it), it is `stuck: no way out`. `amberOf` is the one owner of "is this item waiting": the node
  state, the status line and the card read it.
- What holds an item is said without a double negative, the labels as authored (status line, caption, card): a
  term on a When whose one input is a NOT link from S reads as S while their facts agree (S holds exactly when the
  When does not): a NOT term `S is on again` (`#db waits at Pending until machine-1 online is on again`), a plain
  term `S goes off` (`until machine-2 online goes off`; once open, `next tick: … went off`), and the card's
  departure `let through because machine-2 online was on`. Otherwise a guard term reads `X is on`, or `X is on
  again` when X is on at the start, and a NOT term `X stops` (`until node-1 NotReady (50 s) stops`; once open,
  `next tick: … stopped`).
- Versions and incarnations (the event spec). A key is `subject@version`. The version rises by one on every push
  (a rise at a source for a subject that has an item) and every `bump` flow; Revoke then drops the old key's
  claims. A push of a live item and a bump stay the same incarnation. A rise for a subject whose item has ended
  starts a new incarnation under the same subject: its event is `spawned` with `again: true` (line `<tick> <key>
  spawned again at <source> by <ref>`), and the old incarnation's key is always `subject@(version-1)`. The event
  format has no version number of its own: the stories under `scenarios/` are its conformance check, and a change
  to a line is re-recorded there, story by story.
- What is drawn today: shape = role, size = weight, status = Okabe-Ito hue plus glyph (Explore
  health; in Build only ⧗ pending, for a producer waiting on a full queue), a lit neutral = held on
  (Build), an outline halo = selection, dashed arc = cause, solid = flow and related, arrowhead =
  direction (flow and cause), a bar across the end = a clears-when link, one token per rise = event,
  a flat disc for 1 s = after-mark.
- Build also draws (PR 8b): a Wait's drain arc, a flat 270° "C" around it, the track while empty and
  full (lit) while it holds something; a loop ring, a still flat ring with one tick-mark at the
  middle of each loop that goes through a Wait; a queue's count badge `len/capacity`, plus `+n` held
  at the source, at the middle of a queued flow link.
- Nothing on a mark moves. No mark, arc or badge changes more than 3 times per second.
- The OS reduced-motion flag hides tokens; after-marks, arcs, rings and badges stay (they are still).
- The other rows are data only, and wait for the sim features that need them.
- The scene is ≤ 14 draw calls; the HUD shows the live count against the `/ 14` budget.
- **Frame** looks down at 58° (WS9's high three-quarter view). On a portrait screen it looks along x,
  so a left-to-right machine runs down the screen; the layout does not rotate.

## Save

The Build autosaves to `localStorage` under `tinker-sandbox-v2` on every change. **Reset state** keeps
the build; `sandbox.clear` (below) empties it. No export and no network. In live mode the page has no
storage at all: the server's `.world.json` is the only save.

## Agent tools: WebMCP

Agents and humans use **the same verbs** on the same world, in the same tab. `tools.ts` holds ONE
tool table; every tool calls the same sandbox wishes the UI buttons call, so there is no second write
path. Every tool switches to Build first, except `sandbox.look`, `sandbox.history` and
`sandbox.set_mode`. Bad input returns `{error: "..."}`; it never throws.

| name                             | input                         | returns                      |
| -------------------------------- | ----------------------------- | ---------------------------- |
| `sandbox.look`                   | `{}`                          | the mode, tick and the world |
| `sandbox.history`                | `{since?=0}`                  | `{seq, entries}`             |
| `sandbox.place`                  | `{form, x, z, rule?, label?}` | `{id}`                       |
| `sandbox.link`                   | `{a, b, kind?='causes'}`      | `{id}` or `{error}`          |
| `sandbox.unlink`                 | `{id}`                        | `{ok}`                       |
| `sandbox.set_rule`               | `{id, rule}`                  | `{ok}`                       |
| `sandbox.set_label`              | `{id, label}`                 | `{ok}`                       |
| `sandbox.move`                   | `{id, x, z}`                  | `{ok}`                       |
| `sandbox.remove`                 | `{id}`                        | `{ok}`                       |
| `sandbox.press`                  | `{id}`                        | `{ok}`                       |
| `sandbox.play` / `sandbox.pause` | `{}`                          | `{playing}`                  |
| `sandbox.step`                   | `{n?=1, max 40}`              | `{tick, on:[ids]}`           |
| `sandbox.load_preset`            | `{name}`                      | `{ok, ids}`                  |
| `sandbox.clear`                  | `{}`                          | `{ok}`                       |
| `sandbox.set_mode`               | `{mode}`                      | `{mode}`                     |

`sandbox.history` is the Build sim's past tense (`history.ts`). Each step records one entry per thing
and key that turned on or off: `{seq, tick, id, key, kind, links}`. `kind` is `rose`, `fell` or
`revoked` (a newer version of the key's subject turned it off). `links` names, sorted, every incoming
link that carried a signal for that key in the state the thing read: the non-clear links on a rise,
the clear links on a fall. `[]` means the thing's own rule did it (a press, a clock, a button running
out). The sandbox keeps the last 500 entries. `seq` counts up for the sandbox's lifetime; loading a
preset, clearing and resetting empty the buffer but never restart `seq`, so `since` stays valid.

Two adapters read the table:

**(a) WebMCP** — Chrome 149+ with `chrome://flags/#enable-webmcp-testing`, on a **secure context**:
open `http://localhost:4517` (Bun's dev server defaults to 3000; run it as
`PORT=4517 bun index.html` to match). Use `localhost`, never the LAN IP,
then

```sh
claude mcp add chrome-devtools -- npx -y chrome-devtools-mcp@latest --categoryExperimentalWebmcp
```

The page registers each tool with `document.modelContext.registerTool` and one shared
`AbortController` kept on `globalThis` (aborted before re-registering, so Bun's hot reload never
double-registers). If registration throws, the page falls back to `window.sandbox` and keeps booting.
The HUD shows a small "🤖 WebMCP" badge when registration succeeded.

**(b) `window.sandbox`** — every tool is an async function, for any DevTools-based MCP:

```js
await window.sandbox.place({ form: 'orb', x: 0, z: 0, rule: 'button' });
await window.sandbox.load_preset({ name: 'two-key-door' });
await window.sandbox.press({ id: 't0' });
await window.sandbox.step({ n: 14 });
console.log(await window.sandbox.look());
```

`window.sandbox.tools()` returns an array of `{name, title, description, inputSchema}`. The HUD shows
"🤖 window.sandbox" when WebMCP is not available.

**Known limit.** Served by Bun's plain HTML dev server (`index.html`), the world still lives in the
tab, so a phone and a desktop tab have separate worlds. Served by `server.ts`, they share one — see
**Live world** above.

## Authorities

| State                        | Owner                     |
| ---------------------------- | ------------------------- |
| things, links, UI claims     | `model.ts`                |
| positions                    | `layout.ts`               |
| the sim clock and its state  | `sandbox.ts` (`sim.ts`)   |
| the mode and the build       | `sandbox.ts`              |
| the live world and its clock | `server.ts` (one sandbox) |
| everything drawn             | `render.ts` reads only    |

`sim.ts`, `rules.ts`, `presets.ts`, `sandbox.ts` and `tools.ts` import no three and no DOM, so
`bun test` drives them directly. Only `render.ts` imports three; only `main.ts` and `build.ts` touch
the DOM.

## Lexicon and corpus

`lexicon.ts` is the closed class of the v0 language: 3 forms (Thing, Store, When), 2 containers
(Zone, Block), 4 links (cause, flow, wish, related), 3 aspects (event, state, history), the params,
4 status values (the only signs with hue) and 5 evidence values. `validate.ts` checks a system
written in it. `corpus/*.json` holds four real systems as English claims: the deploy pipeline,
Prometheus to Alertmanager, a CrashLoopBackOff, and the family of lux. `bun test` validates all four
and logs how many signs each one uses. Nothing in the sandbox reads the lexicon yet.

## Text twin

`describe.ts` turns a system written in the lexicon into one English line per element: `label:
state`, or `label: state, k of n checks` for an `and` When. Its checks are the statused facts
upstream of it along causes (clearing causes skipped), plus any statused wish on the way. The
grammar words are English; the label stays in its own language, and `lineHtml(line, lang)` wraps
it in a `<span lang>`. `parseLine` reads a line back, and `bun test` checks that round trip over
all four corpora. Nothing in the sandbox calls it yet.

## Learning ladder

`ladder.ts` holds twenty-six fixture worlds (`ladder-1` … `ladder-26`), each adding one concept with a task, a
plain intro, an answer and a `check(world, log)`: one item, a gate, a switch that starts on, a timer, two exits, room,
a condition, a why chain, 2 of 3, NOT, a wait; then in pod words: pods and machines (the words only), a machine not
ready, pods moving, spreading (least-loaded), a pinned pod, Terminating, quorum, 10 s a tick, the toleration, etcd on
the control planes, the full cluster; then the alerting run: a rule fires an alert, the router sends or drops it, the
responder resolves it; and a last step that hands over to services. Every task is
an action: the check reads only the world and the log, never the page. A step may carry `choices`,
`{ question, options, answer }` with `answer` one of `options`, for a question no action can show (a count read off
the clock, steps 4, 15 and 19); a page may ask it as a multiple choice, and the check never reads it. They are built from
`worlds.ts`, the preset worlds and their builders (the engine, `world.ts`, exports none). Each step's canonical
solution is a story under `scenarios/ladder/`, which `ladder.test.ts` replays and checks, with at least one near miss
per step that must not pass. A page lists them with `{ ...WORLD_PRESETS, ...LADDER_PRESETS }`.
