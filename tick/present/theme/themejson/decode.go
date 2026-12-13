// Package themejson decodes a Theme from JSON (the shape theme.ts's SANDBOX_THEME writes). It is outside the core
// because it needs encoding/json.
package themejson

import (
	"bytes"
	"encoding/json"

	"git.bnei.dev/MohammadBnei/tinker/tick/present/theme"
)

// Decode reads one Theme, refusing a field the Theme does not have.
func Decode(b []byte) (theme.Theme, error) {
	var t theme.Theme
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	err := d.Decode(&t)
	return t, err
}
