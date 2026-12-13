package corpus

import (
	"cmp"
	"slices"
	"strings"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// Corpus is a system written in the v0 language.
type Corpus struct {
	Name, Title string
	Claims      []Claim
}

// Claim is one claim: an element (Form), a container (Container) or a link (Link). Keys lists the JSON field names the
// claim carried, sorted, because a field being present is a fact of its own (clears: false on a flow is still a bad
// use); the typed fields hold the value, "" or false when absent. A sign field that was not a JSON string holds its
// JSON text, which names no sign.
type Claim struct {
	Keys                          []string
	ID, Say, Label                string
	Form, Container, Link         string
	Rule, Status, Evidence        string
	Key, Duration, Period, Reason string
	From, To                      string
	Aspects, GroupBy              []string
	Members, Ports                []string
	Clears, Loop                  bool
	// Capacity is the integer a flow's capacity carries; 0 when absent, or present and not an integer of at least 1.
	Capacity int
}

// Has reports whether the claim carried the JSON field name.
func (c Claim) Has(key string) bool { return slices.Contains(c.Keys, key) }

// Fault codes: the 16 of validate.ts, a corpus's documented contract.
const (
	CodeShape          = "shape"
	CodeUnknownField   = "unknown-field"
	CodeUnknownSign    = "unknown-sign"
	CodeDuplicateID    = "duplicate-id"
	CodeUnknownRef     = "unknown-ref"
	CodeSelfLink       = "self-link"
	CodeBadParam       = "bad-param"
	CodeLinkHue        = "link-hue"
	CodeExpiredNotWish = "expired-not-wish"
	CodeTwoParents     = "two-parents"
	CodeNesting        = "nesting"
	CodeCauseTarget    = "cause-target"
	CodeWishTarget     = "wish-target"
	CodeHeldNeedsClear = "held-needs-clear"
	CodeBlockPort      = "block-port"
	CodeCycleNoWait    = "cycle-without-wait"
)

var (
	elementKeys   = []string{"id", "say", "form", "label", "rule", "aspects", "status", "evidence", "key", "groupBy", "duration", "period", "reason"}
	containerKeys = []string{"id", "say", "container", "label", "members", "ports", "loop", "period", "duration", "status"}
	zoneKeys      = []string{"id", "say", "container", "label", "members"}
	linkKeys      = []string{"id", "say", "link", "from", "to", "clears", "capacity", "status"}
)

func knownKey(k string) bool {
	return slices.Contains(elementKeys, k) || slices.Contains(containerKeys, k) || slices.Contains(linkKeys, k)
}

func isSign(name, kind string) bool {
	for _, s := range Signs {
		if s.Name == name {
			return s.Kind == kind
		}
	}
	return false
}

func (c Claim) hasState() bool { return slices.Contains(c.Aspects, "state") }

func (c Claim) isWait() bool { return c.Form == "When" && c.Rule == "wait" }

// Validate returns every way the corpus breaks the v0 language, sorted by code, then at. Claims must be shape-sound: the decoder reports the others as
// shape faults and drops them. Go is no stricter than validate.ts: the codes, and the ids they sit at,
// are the same for every input. One thing graph.New refuses that this accepts: a repeated link between the same ends
// (dup-edge). Sorting is by byte order, which equals validate.ts's UTF-16 order for BMP ids.
func Validate(c Corpus) []graph.Fault {
	var out []graph.Fault
	push := func(code, at, say string) { out = append(out, graph.Fault{Code: code, At: at, Say: say}) }

	// Rules 2 to 4: field names, sign names and duplicate ids.
	const (
		element = iota + 1
		container
		link
	)
	type entry struct {
		c    Claim
		tag  int
		zone bool
	}
	var classified []entry
	seenIDs := map[string]bool{}
	reported := map[string]bool{}
	for _, cl := range c.Claims {
		id := cl.ID
		for _, k := range cl.Keys {
			if !knownKey(k) {
				push(CodeUnknownField, id, "unknown field "+k)
			}
		}
		tag := 0
		switch {
		case cl.Has("form"):
			if isSign(cl.Form, "form") {
				tag = element
			} else {
				push(CodeUnknownSign, id, "unknown form "+cl.Form)
			}
		case cl.Has("container"):
			if isSign(cl.Container, "container") {
				tag = container
			} else {
				push(CodeUnknownSign, id, "unknown container "+cl.Container)
			}
		case cl.Has("link"):
			if isSign(cl.Link, "link") {
				tag = link
			} else {
				push(CodeUnknownSign, id, "unknown link "+cl.Link)
			}
		}
		for _, a := range cl.Aspects {
			if !isSign(a, "aspect") {
				push(CodeUnknownSign, id, "unknown aspect "+a)
			}
		}
		if cl.Has("status") && !isSign(cl.Status, "status") {
			push(CodeUnknownSign, id, "unknown status "+cl.Status)
		}
		if cl.Has("evidence") && !isSign(cl.Evidence, "evidence") {
			push(CodeUnknownSign, id, "unknown evidence "+cl.Evidence)
		}
		if cl.Has("rule") && !slices.Contains(Rules, cl.Rule) {
			push(CodeUnknownSign, id, "unknown rule "+cl.Rule)
		}
		if seenIDs[id] && !reported[id] {
			push(CodeDuplicateID, id, "id "+id+" is used twice")
			reported[id] = true
		}
		seenIDs[id] = true
		if tag != 0 {
			classified = append(classified, entry{cl, tag, tag == container && cl.Container == "Zone"})
		}
	}

	// Index the classified claims. The first claim wins a repeated id; the id slices keep claim order.
	elements := map[string]Claim{}
	containers := map[string]Claim{}
	blocks := map[string]Claim{}
	var elementOrder, containerOrder, blockOrder []string
	var links []Claim
	for _, e := range classified {
		id := e.c.ID
		switch e.tag {
		case element:
			if _, ok := elements[id]; !ok {
				elements[id] = e.c
				elementOrder = append(elementOrder, id)
			}
		case container:
			if _, ok := containers[id]; !ok {
				containers[id] = e.c
				containerOrder = append(containerOrder, id)
			}
			if !e.zone {
				if _, ok := blocks[id]; !ok {
					blocks[id] = e.c
					blockOrder = append(blockOrder, id)
				}
			}
		default:
			links = append(links, e.c)
		}
	}
	isElement := func(id string) bool { _, ok := elements[id]; return ok }
	isBlock := func(id string) bool { _, ok := blocks[id]; return ok }

	deep := func(blockID string) map[string]bool {
		out := map[string]bool{}
		seen := map[string]bool{}
		var walk func(string)
		walk = func(id string) {
			if seen[id] {
				return
			}
			seen[id] = true
			for _, m := range blocks[id].Members {
				if isBlock(m) {
					walk(m)
				} else if isElement(m) {
					out[m] = true
				}
			}
		}
		walk(blockID)
		return out
	}

	// Rule 5: unknown-ref.
	for _, l := range links {
		for _, end := range []string{l.From, l.To} {
			if !isElement(end) {
				push(CodeUnknownRef, l.ID, "link end "+end+" is not an element")
			}
		}
	}
	for _, id := range containerOrder {
		for _, m := range containers[id].Members {
			if !isElement(m) && !isBlock(m) {
				push(CodeUnknownRef, id, "member "+m+" is not an element or a Block")
			}
		}
	}
	for _, id := range blockOrder {
		d := deep(id)
		for _, p := range blocks[id].Ports {
			if !d[p] {
				push(CodeUnknownRef, id, "port "+p+" is not a deep member")
			}
		}
	}

	// Rule 6: self-link.
	for _, l := range links {
		if l.From == l.To {
			push(CodeSelfLink, l.ID, "a link cannot point at itself")
		}
	}

	// Rule 7: bad-param.
	for _, e := range classified {
		cl := e.c
		flagged := map[string]bool{}
		bad := func(field string) {
			if !flagged[field] {
				flagged[field] = true
				push(CodeBadParam, cl.ID, "bad use of "+field)
			}
		}
		allowed := zoneKeys
		switch {
		case e.tag == element:
			allowed = elementKeys
		case e.tag == link:
			allowed = linkKeys
		case !e.zone:
			allowed = containerKeys
		}
		for _, k := range cl.Keys {
			if knownKey(k) && !slices.Contains(allowed, k) {
				bad(k)
			}
		}
		switch {
		case e.tag == element:
			if cl.Has("rule") && cl.Form != "When" {
				bad("rule")
			}
			if cl.Has("key") && cl.Form == "When" {
				bad("key")
			}
			if cl.Has("groupBy") && (cl.Form != "Store" || !cl.Has("key")) {
				bad("groupBy")
			}
			if cl.Has("duration") && !(cl.Form == "When" && cl.Rule == "wait") {
				bad("duration")
			}
			if cl.Has("period") && !(cl.Form == "When" && cl.Rule == "clock") {
				bad("period")
			}
			if cl.Has("reason") && !cl.hasState() {
				bad("reason")
			}
		case e.tag == container && !e.zone:
			if cl.Loop && !cl.Has("period") {
				bad("loop")
			}
			if cl.Has("period") && !cl.Loop {
				bad("period")
			}
		case e.tag == link:
			if cl.Has("capacity") && !(cl.Link == "flow" && cl.Capacity >= 1) {
				bad("capacity")
			}
			if cl.Has("clears") && cl.Link != "cause" {
				bad("clears")
			}
		}
	}

	// Rule 8: link-hue. Rule 9: expired-not-wish.
	for _, l := range links {
		if l.Has("status") && l.Link != "wish" {
			push(CodeLinkHue, l.ID, "only a wish link may carry a status")
		}
	}
	for _, e := range classified {
		if e.tag != link && !e.zone && e.c.Status == "expired" {
			push(CodeExpiredNotWish, e.c.ID, "expired is valid only on a wish")
		}
	}

	// Rule 10: two-parents, counted per listing, so a member listed twice in one container counts twice.
	blockParents := map[string]int{}
	zoneParents := map[string]int{}
	var members []string
	for _, id := range containerOrder {
		counts := zoneParents
		if isBlock(id) {
			counts = blockParents
		}
		for _, m := range containers[id].Members {
			if blockParents[m] == 0 && zoneParents[m] == 0 {
				members = append(members, m)
			}
			counts[m]++
		}
	}
	for _, m := range members {
		if blockParents[m] >= 2 || zoneParents[m] >= 2 {
			push(CodeTwoParents, m, m+" has two parents of the same kind")
		}
	}

	// Rule 11: nesting.
	blockParent := map[string]string{}
	for _, pid := range blockOrder {
		for _, m := range blocks[pid].Members {
			if _, ok := blockParent[m]; isBlock(m) && !ok {
				blockParent[m] = pid
			}
		}
	}
	for _, id := range blockOrder {
		depth := 1
		seen := map[string]bool{id: true}
		p, ok := blockParent[id]
		for ok && !seen[p] {
			depth++
			seen[p] = true
			p, ok = blockParent[p]
		}
		if depth >= 3 {
			push(CodeNesting, id, "a Block is nested three deep")
		}
	}

	// Rules 12 to 16 look only at valid links: both ends existing elements, and not a self-link.
	var valid []Claim
	for _, l := range links {
		if l.From != l.To && isElement(l.From) && isElement(l.To) {
			valid = append(valid, l)
		}
	}

	// Rules 12 and 13: cause-target, wish-target.
	for _, l := range valid {
		t := elements[l.To]
		switch l.Link {
		case "cause":
			if t.Form != "When" && !t.hasState() {
				push(CodeCauseTarget, l.ID, "a cause must point at a When or an element with state")
			} else if l.Clears && !t.hasState() {
				push(CodeCauseTarget, l.ID, "a clearing cause must point at an element with state")
			}
		case "wish":
			if t.Form != "Thing" {
				push(CodeWishTarget, l.ID, "a wish must point at a Thing")
			}
		}
	}

	// Rule 14: held-needs-clear.
	cleared := map[string]bool{}
	for _, l := range valid {
		if l.Link == "cause" && l.Clears {
			cleared[l.To] = true
		}
	}
	for _, id := range elementOrder {
		if elements[id].hasState() && !cleared[id] {
			push(CodeHeldNeedsClear, id, "a held state needs an incoming clearing cause")
		}
	}

	// Rule 15: block-port.
	for _, bid := range blockOrder {
		d := deep(bid)
		for _, l := range valid {
			fromIn, toIn := d[l.From], d[l.To]
			if fromIn == toIn {
				continue
			}
			inside := l.To
			if fromIn {
				inside = l.From
			}
			if !slices.Contains(blocks[bid].Ports, inside) {
				push(CodeBlockPort, l.ID, inside+" is inside "+bid+" but is not one of its ports")
			}
		}
	}

	// Rule 16: cycle-without-wait, the strongly connected components (Tarjan) of cause and flow among non-Waits.
	var nodes []string
	for _, id := range elementOrder {
		if !elements[id].isWait() {
			nodes = append(nodes, id)
		}
	}
	adj := map[string][]string{}
	for _, l := range valid {
		if (l.Link == "cause" || l.Link == "flow") && !elements[l.From].isWait() && !elements[l.To].isWait() {
			adj[l.From] = append(adj[l.From], l.To)
		}
	}
	for _, comp := range components(nodes, adj) {
		if len(comp) < 2 {
			continue
		}
		slices.Sort(comp)
		push(CodeCycleNoWait, comp[0], "the loop "+strings.Join(comp, ", ")+" does not pass through a Wait")
	}

	slices.SortStableFunc(out, func(x, y graph.Fault) int {
		if r := cmp.Compare(x.Code, y.Code); r != 0 {
			return r
		}
		return cmp.Compare(x.At, y.At)
	})
	return out
}

// components are the strongly connected components of a directed graph, each a list of node ids.
func components(nodes []string, adj map[string][]string) [][]string {
	index := 0
	indexOf := map[string]int{}
	low := map[string]int{}
	onStack := map[string]bool{}
	var stack []string
	var out [][]string
	var visit func(string)
	visit = func(n string) {
		indexOf[n], low[n] = index, index
		index++
		stack = append(stack, n)
		onStack[n] = true
		for _, next := range adj[n] {
			if _, seen := indexOf[next]; !seen {
				visit(next)
				low[n] = min(low[n], low[next])
			} else if onStack[next] {
				low[n] = min(low[n], indexOf[next])
			}
		}
		if low[n] == indexOf[n] {
			var comp []string
			for {
				p := stack[len(stack)-1]
				stack = stack[:len(stack)-1]
				onStack[p] = false
				comp = append(comp, p)
				if p == n {
					break
				}
			}
			out = append(out, comp)
		}
	}
	for _, n := range nodes {
		if _, seen := indexOf[n]; !seen {
			visit(n)
		}
	}
	return out
}

// SignsOf are the sign names the corpus uses, in Signs order, without repeats. It runs over decoded claims, so it differs
// from validate.ts only on corpora with shape faults.
func SignsOf(c Corpus) []string {
	used := map[string]bool{}
	for _, cl := range c.Claims {
		for _, s := range []string{cl.Form, cl.Container, cl.Link, cl.Status, cl.Evidence} {
			used[s] = true
		}
		for _, a := range cl.Aspects {
			used[a] = true
		}
		for _, p := range []string{"key", "groupBy", "capacity", "duration", "period", "reason"} {
			if cl.Has(p) {
				used[p] = true
			}
		}
		used["clears"] = used["clears"] || cl.Clears
		if cl.Container == "Block" && cl.Loop {
			used["loop"] = true
		}
		if cl.Container == "Block" && len(cl.Ports) > 0 {
			used["port"] = true
		}
	}
	var out []string
	for _, s := range Signs {
		if used[s.Name] {
			out = append(out, s.Name)
		}
	}
	return out
}

// LeaksOf are the names in SignsOf(c) whose sign has Motion or Hue, in Signs order.
func LeaksOf(c Corpus) []string {
	used := SignsOf(c)
	var out []string
	for _, s := range Signs {
		if (s.Motion || s.Hue) && slices.Contains(used, s.Name) {
			out = append(out, s.Name)
		}
	}
	return out
}
