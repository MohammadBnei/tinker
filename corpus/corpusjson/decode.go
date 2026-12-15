// Package corpusjson reads a corpus from JSON: the shape check (corpus/validate.go's rule 1) and the typed claims. It uses
// encoding/json, so it sits outside corpus's TinyGo fence, as tick/v5json does.
package corpusjson

import (
	"encoding/json"
	"math"
	"slices"
	"strconv"

	"git.bnei.dev/MohammadBnei/tinker/corpus"
	"git.bnei.dev/MohammadBnei/tinker/graph"
)

// Decode reads a corpus. A claim of the wrong shape is dropped and reported as a shape fault at its id (or "#i", its
// place); an input that is no corpus at all gives one shape fault at "". Validate runs over what is left.
func Decode(b []byte) (corpus.Corpus, []graph.Fault) {
	var in any
	var c corpus.Corpus
	_ = json.Unmarshal(b, &in) // invalid JSON leaves in nil: no corpus
	root, _ := in.(map[string]any)
	claims, _ := root["claims"].([]any)
	c.Name, _ = root["name"].(string)
	c.Title, _ = root["title"].(string)
	if c.Name == "" || c.Title == "" || len(claims) == 0 {
		return corpus.Corpus{}, []graph.Fault{{Code: corpus.CodeShape, At: "", Say: "the input must be an object with a non-empty name, title and claims array"}}
	}
	var faults []graph.Fault
	for i, raw := range claims {
		m, _ := raw.(map[string]any)
		cl, ok := claim(m)
		if !ok {
			at := "#" + strconv.Itoa(i)
			if id, _ := m["id"].(string); id != "" {
				at = id
			}
			faults = append(faults, graph.Fault{Code: corpus.CodeShape, At: at, Say: "the claim has a bad shape"})
			continue
		}
		c.Claims = append(c.Claims, cl)
	}
	return c, faults
}

// claim types one JSON object, false when it is not a sound claim (corpus/validate.go's shape check).
func claim(m map[string]any) (corpus.Claim, bool) {
	var c corpus.Claim
	if m == nil {
		return c, false
	}
	for k := range m {
		c.Keys = append(c.Keys, k)
	}
	slices.Sort(c.Keys)
	tags := 0
	for _, k := range []string{"form", "container", "link"} {
		if _, ok := m[k]; ok {
			tags++
		}
	}
	if tags != 1 {
		return c, false
	}
	ok := true
	str := func(k string) string { // a non-empty string, or a failure
		if _, has := m[k]; !has {
			return ""
		}
		s, isStr := m[k].(string)
		ok = ok && isStr && s != ""
		return s
	}
	sign := func(k string) string { // any value: a non-string is its JSON text, which names no sign
		v, has := m[k]
		if !has {
			return ""
		}
		if s, isStr := v.(string); isStr {
			return s
		}
		return marshalSign(v, &ok)
	}
	strs := func(k string) []string {
		v, has := m[k]
		if !has {
			return nil
		}
		list, isList := v.([]any)
		ok = ok && isList
		var out []string
		for _, e := range list {
			s, isStr := e.(string)
			ok = ok && isStr
			out = append(out, s)
		}
		return out
	}
	flag := func(k string) bool {
		v, has := m[k]
		if !has {
			return false
		}
		b, isBool := v.(bool)
		ok = ok && isBool
		return b
	}
	c.ID, c.Say = str("id"), str("say")
	if _, has := m["id"]; !has {
		ok = false
	}
	if _, has := m["say"]; !has {
		ok = false
	}
	c.Form, c.Container, c.Link = sign("form"), sign("container"), sign("link")
	c.Rule, c.Status, c.Evidence = sign("rule"), sign("status"), sign("evidence")
	c.Key, c.Duration, c.Period, c.Reason = str("key"), str("duration"), str("period"), str("reason")
	c.Aspects, c.GroupBy, c.Ports = strs("aspects"), strs("groupBy"), strs("ports")
	if _, isContainer := m["container"]; isContainer { // corpus/validate.go reads members only on a container
		c.Members = strs("members")
	}
	c.Clears, c.Loop = flag("clears"), flag("loop")
	if _, isLink := m["link"]; isLink {
		from, fromOK := m["from"].(string)
		to, toOK := m["to"].(string)
		ok = ok && fromOK && toOK
		c.From, c.To = from, to
	} else {
		c.Label = str("label")
		if c.Label == "" {
			ok = false
		}
		if _, isContainer := m["container"]; isContainer && len(c.Members) == 0 {
			ok = false
		}
	}
	// ponytail: capacity is typed here and nowhere else; a bad one reads as 0, which Validate refuses as bad-param.
	if f, isNum := m["capacity"].(float64); isNum && f >= 1 && f == math.Trunc(f) {
		c.Capacity = int(min(f, 1<<30))
	}
	return c, ok
}

// marshalSign returns v's JSON text and clears ok when it cannot be marshalled (it cannot: v came from json.Unmarshal).
// It lives outside claim so the error check does not grow a function the ratchet has frozen.
func marshalSign(v any, ok *bool) string {
	raw, err := json.Marshal(v)
	if err != nil {
		*ok = false
		return ""
	}
	return string(raw)
}
