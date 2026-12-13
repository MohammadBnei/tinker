package tick

import "strconv"

// RefText is a ref as an event line prints it: node, (key) when not the claim's, @tick when not t-1; or "ended".
func RefText(r Ref, tick int, key string) string {
	if r.Node == "" {
		return "ended"
	}
	s := r.Node
	if r.Key != "" && r.Key != key {
		s += "(" + r.Key + ")"
	}
	if r.Tick != tick-1 {
		s += "@" + strconv.Itoa(r.Tick)
	}
	return s
}

// EventLine is one line per event, starting with its tick (the Events table of the spec).
func EventLine(e Event) string {
	t := strconv.Itoa(e.Tick) + " "
	switch e.T {
	case "refused":
		s := t + "refused " + e.Wish.Target
		if e.Wish.Key != nil {
			s += " " + *e.Wish.Key
		}
		return s + ": " + e.Reason
	case "spawned":
		again := ""
		if e.Again {
			again = " again"
		}
		return t + e.Key + " spawned" + again + " at " + e.At + " by " + RefText(e.By, e.Tick, e.Key)
	case "arrived":
		return t + e.Key + " at " + e.At
	case "ended":
		return t + e.Key + " ended " + e.Outcome
	case "claim":
		s := t + e.Node
		if e.Key != "" {
			s += "(" + e.Key + ")"
		}
		if e.On {
			s += " on"
		} else {
			s += " off"
		}
		for i, r := range e.Refs {
			if i == 0 {
				s += " by "
			} else {
				s += ", "
			}
			s += RefText(r, e.Tick, e.Key)
		}
		return s
	case "departed":
		return t + e.Key + " departs " + e.Link
	case "revoked":
		s := t + "revoked " + e.Subject + "@" + strconv.Itoa(e.Version) + ": "
		if len(e.Claims) == 0 {
			return s + "no claims"
		}
		for i, c := range e.Claims {
			if i > 0 {
				s += ", "
			}
			s += c
		}
		return s
	}
	return t + e.T
}
