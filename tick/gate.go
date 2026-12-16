package tick

import (
	"slices"
	"strconv"
	"strings"
)

// attempt is one wish walking its gates; the gates resolve its fields as they pass (target, link, key, subject, version).
type attempt struct {
	wish    Wish
	target  *NodeInfo
	link    *LinkInfo
	key     string
	subject string
	version int
}

// gate checks one rule. "" passes; any other text refuses the wish with that reason. A gate may resolve fields.
type gate func(s *tickRun, a *attempt) string

// commonGates run for every wish, in order; then the target kind's own gates. gateTarget owns the four refusals of
// (wish form, kind): a set wish on a derived kind, on a non-state, a press on a state, and a press that cannot be.
var commonGates = []gate{gateAllow, gateTarget}

var switchGates = []gate{gateWorldState}                               // "is an item's state"; a switch equal to t-1 is no input
var sourceGates = []gate{gateWishLink, gateSubjectNamed, gateNotRisen} // a wish-fed source names a subject
var buttonGates = []gate{
	gateWishLink,     // the actor has a wish link to it
	gateKeyFitsScope, // a world button takes no key; an item button names one, unless the link has authority
	gateKeyParses,    // subject or subject@version
	gateAuthorityOne, // no key + authority: exactly one item parked there ("nothing is at", "which one")
	gateItemLive,     // in this order: "no item #<raw key>", replaced, ended
	gateAtAuthority,  // the named item is parked at the authority
}

// ingest runs each wish, in (target, key, actor) order, through its gates: the first refusal is logged, a wish that
// passes becomes an input (a press, a switch or a rise). The sort is stable: ties keep input order.
func (s *tickRun) ingest(wishes []Wish) {
	sorted := slices.Clone(wishes)
	slices.SortStableFunc(sorted, byWish)
	for _, wish := range sorted {
		a := &attempt{wish: wish}
		reason := walkGates(s, a)
		if reason == "" {
			kinds[a.target.Kind].effect(s, a)
			continue
		}
		s.events = append(s.events, Event{T: "refused", Tick: s.t, Wish: wish, Reason: reason})
	}
}

// walkGates runs a wish's common gates, then the target kind's own gates, and returns the first refusal text.
func walkGates(s *tickRun, a *attempt) string {
	for _, g := range commonGates {
		if r := g(s, a); r != "" {
			return r
		}
	}
	for _, g := range kinds[a.target.Kind].gates {
		if r := g(s, a); r != "" {
			return r
		}
	}
	return ""
}

// effectSwitch is a state's switch: an input when it differs from t-1, the first differing in wish order. A world
// state has one claim (no key).
func effectSwitch(s *tickRun, a *attempt) {
	if _, ok := s.in.switches[a.target.ID]; ok {
		return
	}
	on := slices.ContainsFunc(s.m.Claims, func(c Claim) bool { return c.Node == a.target.ID && c.Key == "" })
	if on != *a.wish.Set {
		s.in.switches[a.target.ID] = switchIn{on: *a.wish.Set, actor: a.wish.Actor}
	}
}

// effectRise is a source's rise, by the actor's wish.
func effectRise(s *tickRun, a *attempt) {
	s.rise(a.target.ID, a.key, s.actor(a.wish.Actor))
}

// effectPress is a button's press. A world button has one claim (no key), an item button one per key.
func effectPress(s *tickRun, a *attempt) {
	if _, ok := s.in.presses[a.target.ID+"|"+a.key]; !ok {
		s.in.presses[a.target.ID+"|"+a.key] = a.wish.Actor
	}
}

// gateAllow is the host's check, on a copy of the wish: the hook must not change it.
func gateAllow(s *tickRun, a *attempt) string {
	if s.allow == nil {
		return ""
	}
	cp := a.wish
	if a.wish.Set != nil {
		v := *a.wish.Set
		cp.Set = &v
	}
	if a.wish.Key != nil {
		k := *a.wish.Key
		cp.Key = &k
	}
	return s.allow(cp)
}

// gateTarget resolves the target and refuses a wish of the wrong form: a switch of a non-state (or of a derived
// kind), a press on a state (which says set), and a press on anything that is not a button or a source.
func gateTarget(s *tickRun, a *attempt) string {
	a.target = s.w.Node(a.wish.Target)
	if a.wish.Set != nil {
		switch {
		case a.target == nil:
			return a.wish.Target + " is not a state"
		case IsWhen(a.target.Kind):
			return a.wish.Target + " is derived; switch a state"
		case a.target.Kind != KindState:
			return a.wish.Target + " is not a state"
		}
		return ""
	}
	if a.target != nil && a.target.Kind == KindState {
		return a.wish.Target + " is a state: say set"
	}
	if a.target == nil || (a.target.Kind != KindButton && a.target.Kind != KindSource) {
		return a.wish.Target + " cannot be pressed"
	}
	return ""
}

// gateWorldState refuses a switch of a state that is an item's, not the world's (R6).
func gateWorldState(s *tickRun, a *attempt) string {
	if !s.w.Switchable(a.target.ID, s.scope) {
		return a.wish.Target + " is an item's state"
	}
	return ""
}

// gateWishLink resolves the first wish link actor->target, in link order, or refuses the press.
func gateWishLink(s *tickRun, a *attempt) string {
	for i := range s.w.Links {
		if l := &s.w.Links[i]; l.Kind == EdgeWish && l.A == a.wish.Actor && l.B == a.wish.Target {
			a.link = l
			return ""
		}
	}
	return a.wish.Actor + " cannot press " + a.target.Label
}

// gateSubjectNamed resolves a press on a source to its subject: the wish's key, or the next free number, which scans
// this tick's items (so a spawn this tick takes the next number).
func gateSubjectNamed(s *tickRun, a *attempt) string {
	if a.wish.Key != nil && !SubjectOK(*a.wish.Key) {
		return "a press on a source names a subject"
	}
	a.key = deref(a.wish.Key)
	for n := 1; a.wish.Key == nil && a.key == ""; n++ {
		if v := strconv.Itoa(n); !slices.ContainsFunc(s.items, func(i Item) bool { return i.Subject == v }) {
			a.key = v
		}
	}
	return ""
}

// gateNotRisen refuses a source press whose subject already rose this tick, from any source.
func gateNotRisen(s *tickRun, a *attempt) string {
	if s.arb.risen[a.key] {
		return "#" + a.key + " already rose this tick"
	}
	return ""
}

// gateKeyFitsScope refuses the key a button's scope cannot take: a world button takes none, an item button names one
// unless its wish link carries an authority.
func gateKeyFitsScope(s *tickRun, a *attempt) string {
	if s.scope[a.target.ID] == ScopeWorld && a.wish.Key != nil {
		return "a press on " + a.target.Label + " takes no key"
	}
	if s.scope[a.target.ID] == ScopeItem && a.wish.Key == nil && a.link.Authority == "" {
		return "a press on " + a.target.Label + " names an item"
	}
	return ""
}

// gateKeyParses resolves a given key into a subject and version.
func gateKeyParses(s *tickRun, a *attempt) string {
	if a.wish.Key == nil {
		return ""
	}
	subject, version, ok := ParseKey(*a.wish.Key)
	if !ok {
		return "a key is a subject, or subject@version"
	}
	a.subject, a.version = subject, version
	return ""
}

// gateAuthorityOne resolves a press that names no key through its link's authority: exactly one item must be parked
// there, and its key is the one the press takes.
func gateAuthorityOne(s *tickRun, a *attempt) string {
	if a.wish.Key != nil || a.link.Authority == "" {
		return ""
	}
	here := s.w.parkedAt(s.m, a.link.Authority)
	if len(here) == 0 {
		return "nothing is at " + s.label(a.link.Authority)
	}
	if len(here) > 1 {
		names := make([]string, len(here))
		for i, it := range here {
			names[i] = "#" + it.Subject
		}
		slices.Sort(names)
		return "which one: " + strings.Join(names, " or ") + "?"
	}
	a.key = KeyOf(here[0])
	return ""
}

// gateItemLive resolves a given key to the item's key, or refuses: no such item, a version replaced by a newer one,
// or an item that has ended.
func gateItemLive(s *tickRun, a *attempt) string {
	if a.wish.Key == nil {
		return ""
	}
	// The subject's latest version is its item's version: items are never deleted.
	ix := slices.IndexFunc(s.m.Items, func(i Item) bool { return i.Subject == a.subject })
	v := a.version // ParseKey: 0 is no version, MaxInt one too big for an int
	if ix >= 0 && v == 0 {
		v = s.m.Items[ix].Version
	}
	if ix < 0 || v > s.m.Items[ix].Version {
		return "no item #" + *a.wish.Key
	}
	item := s.m.Items[ix]
	if v < item.Version {
		return "#" + a.subject + "@" + strconv.Itoa(v) + " was replaced by @" + strconv.Itoa(item.Version)
	}
	a.key = KeyOf(item)
	if item.Ending != "" {
		return "#" + a.subject + " has ended"
	}
	return ""
}

// gateAtAuthority refuses a named press whose item is not parked at the link's authority.
func gateAtAuthority(s *tickRun, a *attempt) string {
	if a.wish.Key == nil || a.link.Authority == "" {
		return ""
	}
	if slices.ContainsFunc(s.w.parkedAt(s.m, a.link.Authority), func(i Item) bool { return i.Subject == a.subject }) {
		return ""
	}
	return "#" + a.subject + " is not at " + s.label(a.link.Authority)
}
