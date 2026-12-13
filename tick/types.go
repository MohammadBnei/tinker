// Package tick is the tick's vocabulary over graph: its Schema (node and edge kinds as data), the Marking that
// moves through it, and the wishes and events around a step. The rules a Schema cannot state live in Check
// (slice 2, PR 3). The core never imports encoding/json, reflect, fmt, regexp or syscall/js (see schema_test.go).
package tick

// Attr names. Every node carries ord, label, x and z; ord is decimal text and orders nodes (and edges) as v5
// declares them, because graph sorts by id and key.
const (
	AttrOrd      = "ord"
	AttrLabel    = "label"
	AttrX        = "x"
	AttrZ        = "z"
	AttrCapacity = "capacity"
	AttrDelay    = "delay"
	AttrOutcome  = "outcome"
	AttrPrompt   = "prompt"
	AttrRoute    = "route"
	AttrSubject  = "subject"
	AttrStart    = "start"
	AttrK        = "k"
	AttrPeriod   = "period"
	AttrPhase    = "phase"
	AttrN        = "n"
	// link attrs
	AttrWhen      = "when" // comma-joined terms, "x,!y"
	AttrFrom      = "from"
	AttrBump      = "bump" // "true"
	AttrNot       = "not"  // "true"
	AttrAuthority = "authority"
)

// Node kinds: one per v5 (form, behaviour) pair.
const (
	KindThing  = "thing"
	KindSource = "source"
	KindState  = "state"
	KindQueue  = "queue"
	KindButton = "button"
	KindAny    = "any"
	KindAll    = "all"
	KindClock  = "clock"
	KindCount  = "count"
	KindWait   = "wait"
)

// Edge kinds.
const (
	EdgeFlow  = "flow"
	EdgeCause = "cause"
	EdgeWish  = "wish"
)

// Item is a token in the world. At is a node id (parked) or a flow's derived id "a>b" (in transit).
type Item struct {
	Subject   string
	Version   int
	At        string
	Since     int
	From      string
	Arrive    int    // 0: absent
	WaitUntil int    // 0: absent
	Ending    string // "", "win", "fail"
}

// Claim is a latched fact: Key "" is world scope.
type Claim struct {
	Node, Key string
	Since     int
}

// Marking is the tick's moving state. TickSeconds is a world constant kept here because graph has no graph-level attrs.
type Marking struct {
	Tick, Seq   int
	TickSeconds int
	Items       []Item
	Claims      []Claim
	Fell        []string       // "node|key"
	Mem         map[string]int // "count|subject", "off/node"
}

// Wish is a press. A nil Key differs from "": nil takes the next free number, "" is a key of its own (world.ts:511-516); Set non-nil is an owner switch.
type Wish struct {
	Target, Actor string
	Key           *string
	Set           *bool
}

// Ref names the cause of an event.
type Ref struct {
	Node, Key string
	Tick      int
}

// Event is one entry of the step log. T is one of refused, spawned, arrived, ended, claim, departed, revoked;
// the writer picks fields by T.
type Event struct {
	T         string
	Tick      int
	Wish      Wish     // refused
	Reason    string   // refused
	Key, At   string   // spawned, arrived, ended, departed (Key)
	By        Ref      // spawned
	Again     bool     // spawned
	Outcome   string   // ended
	Node      string   // claim
	On        bool     // claim
	Refs      []Ref    // claim; always written, as [] when empty
	Link      string   // departed
	Arrive    int      // departed
	Via, Past []string // departed; always written
	Subject   string   // revoked
	Version   int      // revoked
	Claims    []string // revoked; always written
}
