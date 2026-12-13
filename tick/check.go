package tick

import (
	"errors"
	"math"
	"sort"
	"strconv"
	"strings"
	"unicode"

	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// Fault codes of Check and Load, on top of graph's. Each is one v5 rule (world.ts parseWorld) a Schema cannot state.
const (
	CodeID        = "id"          // an id outside [A-Za-z0-9][A-Za-z0-9:._-]*
	CodeOrd       = "ord"         // ord missing, not a canonical integer >= 0, or used twice (nodes and edges count apart)
	CodeOwner     = "owner"       // owner is a plain Thing
	CodeRequired  = "required"    // label, x or z missing
	CodeNumber    = "number"      // x or z is not canonical JS number text
	CodeParam     = "param"       // a param missing, not an integer, or out of range
	CodeOutcome   = "outcome"     // outcome is win or fail, with no capacity or delay
	CodeRoute     = "route"       // route is not one of Routes
	CodeStart     = "start"       // start is on, on a world-scope state
	CodeWhen      = "when"        // a flow guard term names no told node
	CodeFrom      = "from"        // from names no source
	CodeBump      = "bump"        // bump is true
	CodeNot       = "not"         // not is true, into an any or all, or into a wait from a world fact
	CodeCauseTo   = "cause-scope" // a cause into a source starts at a world node
	CodeRest      = "rest"        // a cause out of a place needs its items to rest there
	CodeWish      = "wish"        // a wish to a source needs a source with no subject
	CodeAuthority = "authority"   // authority names a node that holds items, on a wish to a button
	CodeK         = "k"           // k is 1..in-degree
	CodeSubject   = "subject"     // subject text, and only on a cause-fed source, which needs one
	CodeFeed      = "feed"        // a source is wish-fed or cause-fed, not both
	CodePrompt    = "prompt"      // prompt is text, on a node some wish names as its authority
	CodeMarking   = "marking"     // tick, seq or tickSeconds out of range
	CodeItem      = "item"
	CodeClaim     = "claim"
	CodeFell      = "fell"
	CodeMem       = "mem"
)

// Routes are the route attr values (the rule behind each is Step's).
var Routes = []string{"first-fit", "least-loaded"}

// DelayMax is the longest delay and clock period: one hour at 10 s a tick.
const DelayMax = 360

// holds reports a kind items can be at: a plain Thing, a source or a queue. Every other kind is told (keeps claims).
func holds(kind string) bool { return kind == KindThing || kind == KindSource || kind == KindQueue }

// LinkID is an edge's v5 link id, derived: flow a>b, cause a~b, wish a!b.
func LinkID(e graph.Edge) string {
	sep := "?"
	switch e.Kind {
	case EdgeFlow:
		sep = ">"
	case EdgeCause:
		sep = "~"
	case EdgeWish:
		sep = "!"
	}
	return e.A + sep + e.B
}

// JSNum is the text JSON.stringify writes for f. It refuses NaN, Inf and what JS writes with an exponent.
func JSNum(f float64) (string, bool) {
	a := math.Abs(f)
	if a != a || a > math.MaxFloat64 || a >= 1e21 || (a != 0 && a < 1e-6) {
		return "", false
	}
	if f == 0 {
		return "0", true // also -0
	}
	return strconv.FormatFloat(f, 'f', -1, 64), true
}

func canonNum(s string) bool {
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return false
	}
	t, ok := JSNum(f)
	return ok && t == s
}

func intAttr(s string) (int, bool) {
	v, err := strconv.Atoi(s)
	return v, err == nil && strconv.Itoa(v) == s
}

func idOK(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		alnum := c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z'
		if !alnum && (i == 0 || !strings.ContainsRune(":._-", rune(c))) {
			return false
		}
	}
	return s != ""
}

// jsSpace is the ECMAScript WhiteSpace and LineTerminator set, which is what JS's \s matches (Go's regexp \s is narrower).
func jsSpace(r rune) bool {
	switch r {
	case '\t', '\n', '\v', '\f', '\r', ' ', 0xa0, 0xfeff, 0x2028, 0x2029:
		return true
	}
	return unicode.Is(unicode.Zs, r)
}

// SubjectOK is world.ts SUBJECT, /^[^@\s]+$/, by hand.
func SubjectOK(s string) bool {
	for _, r := range s {
		if r == '@' || jsSpace(r) {
			return false
		}
	}
	return s != ""
}

// ParseKey is world.ts KEY, /^([^@\s]+)(?:@([1-9]\d*))?$/, by hand: a subject and an optional version (0: none). A
// version too big for an int comes back as math.MaxInt, which names no item, as v5's float does.
func ParseKey(s string) (subject string, version int, ok bool) {
	subject = s
	if i := strings.IndexByte(s, '@'); i >= 0 {
		subject = s[:i]
		v := s[i+1:]
		if v == "" || v[0] == '0' {
			return "", 0, false
		}
		for j := 0; j < len(v); j++ {
			if v[j] < '0' || v[j] > '9' {
				return "", 0, false
			}
		}
		n, err := strconv.Atoi(v)
		if err != nil {
			n = math.MaxInt
		}
		version = n
	}
	return subject, version, SubjectOK(subject)
}

func joinFaults(fs []*graph.Fault) error {
	sort.SliceStable(fs, func(i, j int) bool {
		a, b := fs[i], fs[j]
		if a.Code != b.Code {
			return a.Code < b.Code
		}
		if a.At != b.At {
			return a.At < b.At
		}
		return a.Say < b.Say
	})
	errs := make([]error, len(fs))
	for i, f := range fs {
		errs[i] = f
	}
	return errors.Join(errs...)
}

// scopes infers world.ts scopeOf: true is item scope. Places, sources, queues and gated buttons are item; a clock, an
// ungated button and a state with no inputs are world; any other node is item when one of its cause inputs is.
func scopes(g *graph.Graph) map[string]bool {
	gated := map[string]bool{}
	causeIn := map[string][]string{}
	for _, e := range g.Edges() {
		if _, ok := e.Attrs[AttrAuthority]; ok && e.Kind == EdgeWish {
			gated[e.B] = true
		}
		if e.Kind == EdgeCause {
			causeIn[e.B] = append(causeIn[e.B], e.A)
		}
	}
	item := map[string]bool{}
	for _, n := range g.Nodes() {
		item[n.ID] = holds(n.Kind) || n.Kind == KindButton && gated[n.ID]
	}
	for changed := true; changed; {
		changed = false
		for _, n := range g.Nodes() {
			if item[n.ID] || n.Kind == KindButton || n.Kind == KindClock {
				continue
			}
			for _, a := range causeIn[n.ID] {
				if item[a] {
					item[n.ID], changed = true, true
					break
				}
			}
		}
	}
	return item
}

// Check is the rest of v5's parseWorld, the rules a Schema cannot state: attr values and ranges, attrs that name nodes,
// rules across edges and rules that read the inferred scope. It reports every fault, joined, sorted by code and place.
// It is stricter than v5 in these ways: self-links and duplicate links are graph's refusals; ord is required; link ids
// are derived (LinkID); x and z must be canonical JS number text; a source's subject has no whitespace (SubjectOK), so
// its items' keys parse. It takes the graph only: the marking is Load's.
func Check(g *graph.Graph) error {
	var fs []*graph.Fault
	f := func(code, at, say string) { fs = append(fs, &graph.Fault{Code: code, At: at, Say: say}) }
	item := scopes(g)
	causes := map[string]int{}
	wished := map[string]bool{}
	authority := map[string]bool{}
	outFlows := map[string][]graph.Edge{}
	for _, e := range g.Edges() {
		switch e.Kind {
		case EdgeCause:
			causes[e.B]++
		case EdgeWish:
			wished[e.B] = true
			if au, ok := e.Attrs[AttrAuthority]; ok {
				authority[au] = true
			}
		case EdgeFlow:
			outFlows[e.A] = append(outFlows[e.A], e)
		}
	}

	ords := map[int]bool{}
	for _, n := range g.Nodes() {
		a := n.Attrs
		checkOrd(a, n.ID, ords, f)
		if !idOK(n.ID) {
			f(CodeID, n.ID, "an id is letters, digits and : . _ -, starting with a letter or digit")
		}
		if n.ID == "owner" && n.Kind != KindThing {
			f(CodeOwner, n.ID, "owner is a plain Thing")
		}
		for _, k := range []string{AttrLabel, AttrX, AttrZ} {
			if _, ok := a[k]; !ok {
				f(CodeRequired, n.ID, k+" is required")
			}
		}
		for _, k := range []string{AttrX, AttrZ} {
			if s, ok := a[k]; ok && !canonNum(s) {
				f(CodeNumber, n.ID, k+" must be canonical JS number text")
			}
		}
		var need []string
		switch n.Kind {
		case KindQueue:
			need = []string{AttrCapacity}
		case KindClock:
			need = []string{AttrPeriod, AttrPhase}
		case KindCount:
			need = []string{AttrN}
		case KindWait:
			need = []string{AttrDelay}
		}
		for _, k := range need {
			if _, ok := a[k]; !ok {
				f(CodeParam, n.ID, k+" is required")
			}
		}
		p := map[string]int{}
		for _, k := range []string{AttrCapacity, AttrDelay, AttrK, AttrPeriod, AttrPhase, AttrN} {
			if s, ok := a[k]; ok {
				if v, ok := intAttr(s); ok {
					p[k] = v
				} else {
					f(CodeParam, n.ID, k+" must be an integer")
				}
			}
		}
		if v, ok := p[AttrCapacity]; ok && v < 1 {
			f(CodeParam, n.ID, "capacity must be >= 1")
		}
		if v, ok := p[AttrDelay]; ok && (v < 1 || v > DelayMax) {
			f(CodeParam, n.ID, "delay must be 1..360")
		}
		if v, ok := p[AttrN]; ok && v < 1 {
			f(CodeParam, n.ID, "n must be >= 1")
		}
		if n.Kind == KindClock {
			per, okP := p[AttrPeriod]
			ph, okH := p[AttrPhase]
			if okP && (per < 1 || per > DelayMax) || okH && ph < 0 || okP && okH && ph >= per {
				f(CodeParam, n.ID, "a clock needs period 1..360 and 0 <= phase < period")
			}
		}
		if v, ok := p[AttrK]; ok && (v < 1 || v > causes[n.ID]) {
			f(CodeK, n.ID, "k must be 1..the number of cause inputs")
		}
		if o, ok := a[AttrOutcome]; ok {
			if o != "win" && o != "fail" {
				f(CodeOutcome, n.ID, "outcome must be win or fail")
			} else if _, c := a[AttrCapacity]; c {
				f(CodeOutcome, n.ID, "an outcome Thing takes no capacity or delay")
			} else if _, d := a[AttrDelay]; d {
				f(CodeOutcome, n.ID, "an outcome Thing takes no capacity or delay")
			}
		}
		if r, ok := a[AttrRoute]; ok && !contains(Routes, r) {
			f(CodeRoute, n.ID, "route must be first-fit or least-loaded")
		}
		if s, ok := a[AttrStart]; ok && (s != "on" || item[n.ID]) {
			f(CodeStart, n.ID, "start is on, on a state that is not an item's")
		}
		fed := n.Kind == KindSource && causes[n.ID] > 0
		if s, ok := a[AttrSubject]; ok && !(SubjectOK(s) && fed) {
			f(CodeSubject, n.ID, "subject is text without @ or spaces, on a source with cause inputs")
		}
		if _, ok := a[AttrSubject]; fed && !ok {
			f(CodeSubject, n.ID, "a cause-fed source needs a subject")
		}
		if fed && wished[n.ID] {
			f(CodeFeed, n.ID, "a source is wish-fed or cause-fed, not both")
		}
		if s, ok := a[AttrPrompt]; ok && !(s != "" && authority[n.ID]) {
			f(CodePrompt, n.ID, "prompt is text, on a node a wish link names as its authority")
		}
	}

	ords = map[int]bool{}
	for _, e := range g.Edges() {
		at, a := LinkID(e), e.Attrs
		checkOrd(a, at, ords, f)
		from, _ := g.Node(e.A)
		to, _ := g.Node(e.B)
		switch e.Kind {
		case EdgeFlow:
			if w, ok := a[AttrWhen]; ok {
				for _, t := range strings.Split(w, ",") {
					if n, ok := g.Node(strings.TrimPrefix(t, "!")); !ok || holds(n.Kind) {
						f(CodeWhen, at, "when is a list of x or !x, x a When or a state Thing")
						break
					}
				}
			}
			if s, ok := a[AttrFrom]; ok {
				if n, ok := g.Node(s); !ok || n.Kind != KindSource {
					f(CodeFrom, at, "from names a source")
				}
			}
			if s, ok := a[AttrBump]; ok && s != "true" {
				f(CodeBump, at, "bump is true")
			}
		case EdgeCause:
			if s, ok := a[AttrNot]; ok {
				if !(s == "true" && (to.Kind == KindAny || to.Kind == KindAll ||
					to.Kind == KindWait && !holds(from.Kind) && !item[from.ID])) {
					f(CodeNot, at, "not is true, into an any or all, or into a wait from a world fact")
				}
			}
			if to.Kind == KindSource && item[from.ID] {
				f(CodeCauseTo, at, "a cause into a source starts at a world node")
			}
			if holds(from.Kind) {
				rests := has(from.Attrs, AttrDelay)
				guarded := true
				for _, o := range outFlows[from.ID] {
					guarded = guarded && o.Attrs[AttrWhen] != ""
				}
				if !rests && !guarded {
					f(CodeRest, at, "a cause out of a place needs its items to rest there (a delay, or every out-flow guarded)")
				}
			}
		case EdgeWish:
			if to.Kind == KindSource && has(to.Attrs, AttrSubject) {
				f(CodeWish, at, "a wish joins a plain Thing to a button or a wish-fed source")
			}
			if s, ok := a[AttrAuthority]; ok {
				if n, ok := g.Node(s); to.Kind != KindButton || !ok || !holds(n.Kind) {
					f(CodeAuthority, at, "authority names a node that holds items, on a wish to a button")
				}
			}
		}
	}
	return joinFaults(fs)
}

func has(m map[string]string, k string) bool { _, ok := m[k]; return ok }

func contains(l []string, s string) bool {
	for _, x := range l {
		if x == s {
			return true
		}
	}
	return false
}

func checkOrd(a map[string]string, at string, seen map[int]bool, f func(code, at, say string)) {
	v, ok := intAttr(a[AttrOrd])
	switch {
	case !ok || v < 0:
		f(CodeOrd, at, "ord is an integer >= 0")
	case seen[v]:
		f(CodeOrd, at, "ord used twice")
	default:
		seen[v] = true
	}
}
