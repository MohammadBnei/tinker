# Tinker

Tinker is a small visual language for systems you can build, run and ask "why?". The logic is a Go core, run in the
browser as one TinyGo wasm (`assets/tinker.wasm`); the TypeScript here only draws.

- **Forms**: a closed set of shapes for the things in a system (Thing, Store, When; places, gates, switches, timers),
  each with one meaning. **Links**: cause, flow and wish, read the same way everywhere.
- **Tick engine** (`tick/`): a pure, deterministic step over a world. Items move along flows, gates count their
  inputs, waits hold for a delay. A host may pass an `Allow` hook that refuses a wish before the engine's own rules.
- **Why chains and cards** (`tick/present/`): every item and every fact explains itself in plain words, back to the
  press or the switch that caused it.
- **Theme** (`theme.ts`): the engine exports names, never looks. A theme maps each name to a colour, glyph and shape.
  Go's `tick/present/theme` holds a theme to the coverage and glyph rules; `theme.ts` keeps the colour math
  (`checkColours`, `checkIdentity`).

The example worlds use generic names only: `node-1`..`node-3`, `gpu-node`, `database`, `auth`, `model-gateway`, `chat`.
MCP and any live shared world are host code now (the host calls `tick` natively); this repo has no server.

## Run the sandbox

```sh
bun install
bun run dev        # the items page (items.html) on Bun's dev server
bun run build      # bundles items.html and the wasm into dist/ (minified); serve dist/ with any static server
```

The page loads `assets/tinker.wasm` (the bridge in `cmd/tinkerwasm`, wrapped by `engine.ts`): world, step, view and
why are calls into the wasm; a bad world is refused by Go's `load`. Rebuild the wasm with `sh dev/wasm.sh` (pinned
TinyGo and binaryen; CI rebuilds it and fails if it differs or its gzip passes 200,000 bytes).

## Checks

```sh
gofmt -l . && go vet ./... && go test ./...
bun test
bun run typecheck
bun run lint       # biome ci .
bun run build
golangci-lint run --new-from-merge-base=origin/main ./...   # .golangci.yml: only what a change introduces
sh dev/ratchet.sh                                         # over a limit (cognitive 20, cyclomatic 15, 50 statements), nothing grows
bunx fallow@3.58.0 audit --base origin/main               # TS dead code, duplication, complexity a change introduces
```

CI runs the same steps (`.github/workflows/ci.yml`, on `ubuntu-latest`). The 56 stories under `scenarios/` hold each
run's event lines and why lines; Go replays them (`tick/v5json`, `tick/present`). There are no golden files.

## Learning ladder

`ladder.ts` holds twenty-six steps (`ladder-1` ... `ladder-26`), each a small world with a task, a plain intro, an
answer and a `check(world, log)` that reads only the world and its log: one item, a gate, a switch that starts on, a
timer, two exits, room, a condition, a why chain, 2 of 3, NOT, a wait; then pods and machines, spreading, a pinned
pod, Terminating, quorum, the toleration, the full cluster; then the alerting run; and a last step that hands over
to services. A step may carry `choices` for a question no action can show. Each step's solution is a story under
`scenarios/ladder/`; `engine.test.ts` plays it on the wasm and `ladder.test.ts` runs a near miss per step that
must not pass. A page lists the worlds with `{ ...WORLD_PRESETS, ...LADDER_PRESETS }`.

## How it looks

- `channels.ts` holds the table: one meaning per channel, enforced by a test. It holds meanings only.
- The items page shows 6 node states: idle, held, waiting and your turn (amber), win and fail. A counting gate reads
  `3/3 >=2`. A world state Thing's label is its switch: a tap sends the owner's `set` for the next tick. A chip or a
  mark opens the why card, and "why" lights the links it walked while the rest dim.
- Each item carries `slot`, its identity (a fixed hash of its subject), and `stack`, its place at its node. The
  projector draws identity as a shape and keeps hue for status.
- Cards (`cards.ts`, `cardsDom.ts`) place readable labels that follow their marks and never overlap; the nearest wins.
- Nothing on a mark moves. No mark, arc or badge changes more than 3 times per second. The OS reduced-motion flag
  hides tokens.
- Files: `engine.ts` (wasm wrapper and types), `items.ts` (the page), `render.ts` (the only three.js file),
  `layout.ts`, `style.ts`, `marks.ts`, `tokens.ts`, `theme.ts`, `worlds.ts`, `ladder.ts`.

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
