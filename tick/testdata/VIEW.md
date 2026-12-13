# The view line

`tick/testdata/record.ts` plays every story and, per tick (1..ticks, after that tick's step), builds one canonical JSON
line from the world and `log` (every event since tick 0). `golden/<dir>/<file>.view.sha` holds the sha256 (hex, of the
line's UTF-8 bytes, no newline) of each line, one per line. The Go builder must produce the same bytes.
`bun tick/testdata/record.ts --dump <dir>/<story> <tick>` prints the line, to diff against a Go mismatch.

Canonical: no spaces, object keys sorted (UTF-16 code-unit order, equals byte order for ASCII), arrays in the order given, strings as JSON.stringify writes them
(non-ASCII raw), integers only (no floats anywhere), an `undefined` field left out, null never written.

    {"chain":{...},"view":{...},"why":{...}}

- `chain`: subject -> `whyChain` lines (`WhyStep.line`, ids not labels), for every item in the world, ended ones too.
  A subject with no chain gives `[]`.
- `why`: subject -> `{"lines":[..],"links":[..]}` (`whyCard`, no words, no claim entry), same subjects.
- `view`: present(world, log, {frac: 0}) with no words and no focus, minus `mode`, `fill` (rewritten), item `u` and
  `focused`. Keys:
  - `buttons`: ButtonView list in wish-link order: `armed`, `id`, `label`, `turn`, `why` (only when not armed), `wish`
    (`actor`, `key` only when set, `set` only when set, `target`).
  - `change`: bool.
  - `fill`: node id -> `[k, n]` (integers), for each wait When that counts and each Thing with a delay (waitFill's ids);
    the projector divides. `{}` when none.
  - `items`: sorted by `key` (UTF-16 code-unit order, equals byte order for ASCII); each: `chip` (`#<subject>`, never the version), `ending` (only when ended), `key`,
    `link` or `node` (exactly one), `parked` (bool, true when it has no link), `since` (the item's since), `slot`, `stack`
    (only when > 0).
  - `nodes`: reading order, not sorted; each: `caption`, `count` ("k/n", only when counted), `detail`, `gloss` (only when
    the words hold it: never in the goldens), `id`, `inputs` (gates only; `[]` for a gate with none; each `id`, `label`, `link`,
    `not`, `on`), `label`, `need` ("≥k", gates only), `needs` (integer, gates only; 0 is kept: a gate with no inputs
    gives `"need":"≥0","needs":0,"inputs":[]`), `pulse` (clocks only: `every`, `next`), `state`, `switch` (`{"on":bool}`, only
    for a switchable world-state Thing).
  - `order`: flow link id -> 1-based try order, only for a node with two or more guarded flows; `{}` when none.
  - `status`: the status line.
  - `tick`: the world's tick.
