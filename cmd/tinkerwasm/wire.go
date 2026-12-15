package main

import (
	"errors"
	"math"
	"unicode/utf8"
)

// The In wire is a tagged value, little-endian: 0 null, 1 false, 2 true, 3 f64 (8 bytes), 4 string (u32 length,
// UTF-8), 5 array (u32 n, the values), 6 object (u32 n, then n pairs of string key and value). readWire gives exactly
// what json.Unmarshal into any gives: nil, bool, float64, string, []any, map[string]any.

const maxDepth = 64

var errWire = errors.New("bad wire value")

type reader struct {
	b []byte
	p int
}

func (r *reader) take(n uint64) ([]byte, error) {
	if n > uint64(len(r.b)-r.p) { //nolint:gosec // G115: len(r.b)-r.p is never negative
		return nil, errWire
	}
	s := r.b[r.p : r.p+int(n)] //nolint:gosec // G115: n <= len(r.b)-r.p, checked at :23
	r.p += int(n)              //nolint:gosec // G115: n <= len(r.b)-r.p, checked at :23
	return s, nil
}

func (r *reader) u32() (uint64, error) {
	s, err := r.take(4)
	if err != nil {
		return 0, err
	}
	return uint64(s[0]) | uint64(s[1])<<8 | uint64(s[2])<<16 | uint64(s[3])<<24, nil
}

func (r *reader) str() (string, error) {
	n, err := r.u32()
	if err != nil {
		return "", err
	}
	s, err := r.take(n)
	if err != nil || !utf8.Valid(s) {
		return "", errWire
	}
	return string(s), nil
}

func (r *reader) value(depth int) (any, error) {
	tag, err := r.take(1)
	if err != nil || depth > maxDepth {
		return nil, errWire
	}
	switch tag[0] {
	case 0:
		return nil, nil //nolint:nilnil // tag 0 is JSON null: nil is the value, not a miss
	case 1:
		return false, nil
	case 2:
		return true, nil
	case 3:
		s, err := r.take(8)
		if err != nil {
			return nil, err
		}
		var u uint64
		for i := 7; i >= 0; i-- {
			u = u<<8 | uint64(s[i])
		}
		f := math.Float64frombits(u)
		if math.IsNaN(f) || math.IsInf(f, 0) {
			return nil, errWire
		}
		return f, nil
	case 4:
		return r.str()
	case 5, 6:
		n, err := r.u32()
		// every element takes at least a byte
		if err != nil || n > uint64(len(r.b)-r.p) { //nolint:gosec // G115: len(r.b)-r.p is never negative
			return nil, errWire
		}
		if tag[0] == 5 {
			a := make([]any, n)
			for i := range a {
				if a[i], err = r.value(depth + 1); err != nil {
					return nil, err
				}
			}
			return a, nil
		}
		o := make(map[string]any, n)
		for ; n > 0; n-- {
			k, err := r.str()
			if err != nil {
				return nil, err
			}
			if o[k], err = r.value(depth + 1); err != nil {
				return nil, err
			}
		}
		return o, nil
	}
	return nil, errWire
}

// readWire decodes one value that fills b.
func readWire(b []byte) (any, error) {
	r := &reader{b: b}
	v, err := r.value(0)
	if err == nil && r.p != len(b) {
		err = errWire
	}
	return v, err
}
