package engine

import (
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestFolder checks real calculations. None is distributed with the program: set
// NBOVIEWER_TEST_DATA to a folder that holds some, one per subfolder.
//
//	NBOVIEWER_TEST_DATA=~/calculations go test -v -run Folder ./engine
func TestFolder(t *testing.T) {
	root := os.Getenv("NBOVIEWER_TEST_DATA")
	if root == "" {
		t.Skip("NBOVIEWER_TEST_DATA is not set")
	}
	n := 0
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(p, ".31") {
			return nil
		}
		n++
		t.Run(filepath.Base(filepath.Dir(p)), func(t *testing.T) { checkCalculation(t, p) })
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if n == 0 {
		t.Fatalf("no .31 file below %s", root)
	}
}

func checkCalculation(t *testing.T, p string) {
	c, err := Open(p)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("%s, %d functions, %d links, notes %v", c.Title, c.Basis.N, len(c.Links), c.Notes)
	stem := strings.TrimSuffix(p, ".31")
	if exists(stem + ".47") {
		if w, err := CheckArchive(c.Basis, stem+".47"); err != nil || w > 1e-5 {
			t.Errorf("overlap against the .47: %.1e, %v", w, err)
		}
	}
	S := OverlapMatrix(c.Basis)
	for _, k := range []string{"NBO", "NLMO", "MO"} {
		if o, err := c.Set(k); err == nil {
			if dg, of := CheckNorms(c.Basis, S, o, 120); dg > 1e-4 || of > 1e-3 {
				t.Errorf("%s: norm off by %.1e, overlap between orbitals %.1e", k, dg, of)
			}
		}
	}
	if r := c.Report; r != nil && len(r.NPA) > 0 && r.Charge != nil {
		q := 0.0
		for _, a := range r.NPA {
			q += a.Q
		}
		if math.Abs(q-float64(*r.Charge)) > 2e-3 {
			t.Errorf("natural charges add up to %.4f, the charge is %d", q, *r.Charge)
		}
	}
	if g := c.Files["gbw"]; g != "" && HasOrbitals(g) && exists(stem+".40") {
		if w, err := CompareMO(c.Dir, stem+".40"); err != nil || w > 1e-5 {
			t.Errorf(".gbw against the .40: %.1e, %v", w, err)
		}
	}
}
