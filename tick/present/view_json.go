package present

import (
	"maps"
	"slices"
	"strconv"

	"git.bnei.dev/MohammadBnei/tinker/graph"
	"git.bnei.dev/MohammadBnei/tinker/tick"
)

// field starts a member: the comma when it is not the first, the key and the colon.
func field(b []byte, k string) []byte {
	if b[len(b)-1] != '{' {
		b = append(b, ',')
	}
	return append(graph.AppendString(b, k), ':')
}

func str(b []byte, k, v string) []byte      { return graph.AppendString(field(b, k), v) }
func num(b []byte, k string, n int) []byte  { return strconv.AppendInt(field(b, k), int64(n), 10) }
func boo(b []byte, k string, v bool) []byte { return strconv.AppendBool(field(b, k), v) }

// list writes n items with write, as a JSON array.
func list(b []byte, n int, write func(b []byte, i int) []byte) []byte {
	b = append(b, '[')
	for i := 0; i < n; i++ {
		if i > 0 {
			b = append(b, ',')
		}
		b = write(b, i)
	}
	return append(b, ']')
}

// AppendView writes v as canonical JSON (tick/testdata/VIEW.md): no spaces, keys sorted, a field left out where
// the TS leaves it out, integers only.
func AppendView(b []byte, v View) []byte {
	b = append(b, '{')
	b = list(field(b, "buttons"), len(v.Buttons), func(b []byte, i int) []byte {
		x := v.Buttons[i]
		b = boo(append(b, '{'), "armed", x.Armed)
		b = str(b, "id", x.ID)
		b = str(b, "label", x.Label)
		b = boo(b, "turn", x.Turn)
		if x.Why != "" {
			b = str(b, "why", x.Why)
		}
		return append(tick.AppendWish(field(b, "wish"), x.Wish), '}')
	})
	b = boo(b, "change", v.Change)
	b = append(field(b, "fill"), '{')
	for i, id := range slices.Sorted(maps.Keys(v.Fill)) {
		if i > 0 {
			b = append(b, ',')
		}
		c := v.Fill[id]
		b = append(strconv.AppendInt(append(strconv.AppendInt(append(graph.AppendString(b, id), ":["...), int64(c[0]), 10), ','), int64(c[1]), 10), ']')
	}
	b = append(b, '}')
	b = list(field(b, "items"), len(v.Items), func(b []byte, i int) []byte {
		x := v.Items[i]
		b = str(append(b, '{'), "chip", x.Chip)
		if x.Ending != "" {
			b = str(b, "ending", x.Ending)
		}
		b = str(b, "key", x.Key)
		if x.Node == "" {
			b = str(b, "link", x.Link)
		} else {
			b = str(b, "node", x.Node)
		}
		b = boo(b, "parked", x.Parked)
		b = num(b, "since", x.Since)
		b = num(b, "slot", x.Slot)
		if x.Stack > 0 {
			b = num(b, "stack", x.Stack)
		}
		return append(b, '}')
	})
	b = list(field(b, "nodes"), len(v.Nodes), func(b []byte, i int) []byte {
		return appendNode(b, v.Nodes[i])
	})
	b = append(field(b, "order"), '{')
	for i, id := range slices.Sorted(maps.Keys(v.Order)) {
		if i > 0 {
			b = append(b, ',')
		}
		b = strconv.AppendInt(append(graph.AppendString(b, id), ':'), int64(v.Order[id]), 10)
	}
	b = append(b, '}')
	b = str(b, "status", v.Status)
	b = num(b, "tick", v.Tick)
	return append(b, '}')
}

func appendNode(b []byte, n NodeView) []byte {
	b = str(append(b, '{'), "caption", n.Caption)
	if n.Count != "" {
		b = str(b, "count", n.Count)
	}
	b = str(b, "detail", n.Detail)
	if fl := n.Flags &^ FlagSwitch; fl != 0 {
		b = field(b, "flags")
		var names []string
		for i, name := range Marks {
			if fl&(1<<i) != 0 {
				names = append(names, name)
			}
		}
		b = list(b, len(names), func(b []byte, i int) []byte { return graph.AppendString(b, names[i]) })
	}
	if n.HasGloss {
		b = str(b, "gloss", n.Gloss)
	}
	b = str(b, "id", n.ID)
	if n.Gate {
		b = list(field(b, "inputs"), len(n.Inputs), func(b []byte, i int) []byte {
			x := n.Inputs[i]
			b = str(append(b, '{'), "id", x.ID)
			b = str(b, "label", x.Label)
			b = str(b, "link", x.Link)
			b = boo(b, "not", x.Not)
			return append(boo(b, "on", x.On), '}')
		})
	}
	b = str(b, "label", n.Label)
	if n.Gate {
		b = str(b, "need", n.Need)
		b = num(b, "needs", n.Needs)
	}
	if n.Pulse.Every > 0 {
		b = num(append(field(b, "pulse"), '{'), "every", n.Pulse.Every)
		b = append(num(b, "next", n.Pulse.Next), '}')
	}
	b = str(b, "state", n.State)
	if n.Switch {
		b = append(boo(append(field(b, "switch"), '{'), "on", n.On), '}')
	}
	return append(b, '}')
}
