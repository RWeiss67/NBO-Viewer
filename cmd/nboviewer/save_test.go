//go:build !windows

package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWithExt(t *testing.T) {
	d := t.TempDir()
	p := func(n string) string { return filepath.Join(d, n) }
	if err := os.WriteFile(p("old.png"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	for in, want := range map[string]string{"new": "new.png", "new.PNG": "new.PNG", "new.v2": "new.v2.png", "old": "old (2).png", "old.png": "old.png"} {
		if got := withExt(p(in), ".png"); got != p(want) {
			t.Errorf("%s: %s, not %s", in, got, p(want))
		}
	}
	if withExt("", ".png") != "" {
		t.Error("a cancelled dialog gives no path")
	}
}
