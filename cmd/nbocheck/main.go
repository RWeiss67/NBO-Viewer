// nbocheck opens every calculation below a folder and verifies what the viewer
// shows: basis against NBO's own overlap matrix, orbital norms, tables, surfaces.
package main

import (
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"nboviewer/engine"
)

var line = regexp.MustCompile(`^\s*\d+\.\s.*\s\d+\.\s.*\s-?\d+\.\d+\s+-?\d+\.\d+\s+-?\d+\.\d+\s*$`)

// waves reads every .gbw: orbitals orthonormal in their own basis, energies as
// printed in the output, coefficients as in NBO's FILE.40 when it is there.
func waves(root string) {
	n, none, bad := 0, 0, 0
	_ = filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".gbw") {
			return nil
		}
		if !engine.HasOrbitals(p) {
			none++
			return nil
		}
		n++
		b, o, en, err := engine.ReadGBW(p)
		if err != nil {
			fmt.Printf("%-44s %v\n", d.Name(), err)
			bad++
			return nil
		}
		dg, of := engine.CheckNorms(b, engine.OverlapMatrix(b), o, 120)
		de, k := 0.0, 0
		if e, _ := engine.OrbitalEnergies(strings.TrimSuffix(p, ".gbw") + ".out"); len(e) > 0 {
			for ; k < min(len(e), len(en)); k++ {
				de = math.Max(de, math.Abs(e[k]-en[k]))
			}
		}
		s := ""
		if raw, e := os.ReadFile(strings.TrimSuffix(p, ".gbw") + ".out"); e == nil { // the elements, against the coordinates printed last
			x := strings.Split(string(raw[max(0, strings.LastIndex(string(raw), "CARTESIAN COORDINATES (ANGSTROEM)")):]), "\n")
			for i, a := range b.Atoms {
				if i+2 >= len(x) || !strings.HasPrefix(strings.TrimSpace(x[i+2]), a.Symbol+" ") {
					s = "  <- elements"
					bad++
					break
				}
			}
		}
		if f := filepath.Join(filepath.Dir(p), "FILE.40"); filepath.Dir(p) != "" {
			if _, e := os.Stat(f); e == nil {
				w, e := engine.CompareMO(filepath.Dir(p), f)
				if s += fmt.Sprintf("  FILE.40 %.1e", w); e != nil || w > 1e-5 {
					s += fmt.Sprintf("  <- %v", e)
					bad++
				}
			}
		}
		if dg > 1e-4 || of > 1e-3 || de > 2e-6 {
			bad++
			s += "  <- check"
		}
		fmt.Printf("%-44s %5d bf %5d MO  norm %.1e  offdiag %.1e  energies %4d %.1e%s\n", d.Name(), b.N, o.NOrb, dg, of, k, de, s)
		return nil
	})
	fmt.Printf("%d files with orbitals, %d without, %d to look at\n", n, none, bad)
}

func main() {
	if len(os.Args) > 2 && os.Args[2] == "gbw" {
		waves(os.Args[1])
		return
	}
	bad, n := 0, 0
	fmt.Printf("%-34s %5s %9s %8s %8s %5s %9s %6s %7s %6s %s\n", "calculation", "bf", "overlap", "norm", "offdiag", "E(2)", "sum q", "open", "surface", "volume", "")
	_ = filepath.WalkDir(os.Args[1], func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".31") {
			return nil
		}
		n++
		dir := filepath.Dir(p)
		var why []string
		t := time.Now()
		c, err := engine.Open(dir)
		if err != nil {
			fmt.Printf("%-34s %v\n", filepath.Base(dir), err)
			bad++
			return nil
		}
		op := time.Since(t)
		no := func(ok bool, f string, a ...any) {
			if !ok {
				why = append(why, fmt.Sprintf(f, a...))
			}
		}
		worst := -1.0
		if q := strings.TrimSuffix(p, ".31") + ".47"; len(os.Args) < 3 {
			if worst, err = engine.CheckArchive(c.Basis, q); err != nil {
				no(false, "%v", err)
			}
			no(worst < 1e-5, "overlap")
		}
		S := engine.OverlapMatrix(c.Basis)
		dg, of := 0.0, 0.0
		for _, k := range []string{"NBO", "NLMO", "MO"} {
			o, e := c.Set(k)
			if e != nil {
				continue
			}
			a, b := engine.CheckNorms(c.Basis, S, o, 120)
			dg, of = math.Max(dg, a), math.Max(of, b)
		}
		no(dg < 1e-4 && of < 1e-3, "norms")
		q, ne := 0.0, 0
		var ms time.Duration
		vol := 0.0
		if r := c.Report; r == nil {
			no(false, "no report")
		} else {
			for _, a := range r.NPA {
				q += a.Q
			}
			no(r.Charge != nil && math.Abs(q-float64(*r.Charge)) < 2e-3, "charges")
			ne = len(r.E2)
			raw, _ := os.ReadFile(c.Files["out"])
			cnt := 0
			in := false
			for _, l := range strings.Split(string(raw), "\n") {
				if strings.Contains(l, "SECOND ORDER PERTURBATION") {
					in = true
				} else if strings.Contains(l, "NATURAL BOND ORBITALS (Summary)") {
					in = false
				} else if in && line.MatchString(l) {
					cnt++
				}
			}
			no(cnt == ne, "E(2) lines %d, read %d", cnt, ne)
			o, _ := c.Set("NBO")
			no(o != nil && len(r.NBOs) == o.NOrb, "NBO count")
			var b engine.E2
			for _, x := range r.E2 {
				if x.E > b.E {
					b = x
				}
			}
			if b.Donor > 0 {
				k := "PNBO"
				if c.Files[k] == "" {
					k = "NBO"
				}
				t = time.Now()
				for _, i := range []int{b.Donor, b.Acceptor} {
					m1, m2, _, e := c.SurfaceOf(k, i, .05, .2, false)
					no(e == nil && len(m1.Idx)+len(m2.Idx) > 300, "surface %d", i)
					if e == nil {
						vol += m1.Volume() + m2.Volume()
					}
				}
				ms = time.Since(t)
			}
		}
		for _, f := range engine.Families {
			if c.Files[f.Kind] != "" {
				l, e := c.List(f.Kind)
				no(e == nil && len(l) > 0, "%s: %v", f.Kind, e)
			}
		}
		if len(why) > 0 {
			bad++
		}
		fmt.Printf("%-34s %5d %9.1e %8.1e %8.1e %5d %9.5f %6d %7d %6.1f %s\n", filepath.Base(dir), c.Basis.N, worst, dg, of, ne, q, op.Milliseconds(), ms.Milliseconds(), vol, strings.Join(why, "; "))
		return nil
	})
	fmt.Printf("%d calculations, %d with a problem\n", n, bad)
	if bad > 0 {
		os.Exit(1)
	}
}
