package main

import "embed"

// dist is filled by the image build (bun run build into cmd/site/dist); a
// checkout holds only dist/.gitkeep so go vet and go test work without a build.
//
//go:embed all:dist
var dist embed.FS
