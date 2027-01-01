package engine

import (
	"bytes"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// ReadMolden parses a Molden file and returns the basis and its orbitals.
// Programs disagree on whether contraction coefficients include the primitive
// norm; the convention that makes the shells normalised is the one used.
func ReadMolden(path string) (*Basis, *OrbitalSet, []float64, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, nil, nil, err
	}
	name := filepath.Base(path)
	head := strings.ToLower(string(raw[:min(len(raw), 3000)]))
	orca := strings.Contains(head, "orca")
	sph := map[int]bool{}
	low := bytes.ToLower(raw)
	for _, t := range []struct {
		tag string
		l   []int
	}{{"[5d]", []int{2, 3}}, {"[5d7f]", []int{2, 3}}, {"[5d10f]", []int{2}}, {"[7f]", []int{3}}, {"[9g]", []int{4}}} {
		if bytes.Contains(low, []byte("\n"+t.tag)) {
			for _, l := range t.l {
				sph[l] = true
			}
		}
	}
	lines := strings.Split(strings.ReplaceAll(string(raw), "\r", ""), "\n")
	b := &Basis{Title: strings.TrimSuffix(strings.TrimSuffix(name, ".input"), ".molden")}
	sec, ang, cur, need := "", false, -1, 0
	type rsh struct {
		atom, l int
		a, c    []float64
	}
	var rs []rsh
	o := &OrbitalSet{Kind: "MO"}
	var en []float64
	first := true
	var row []float32
	setup := func() error {
		for _, s := range rs {
			var labs []int
			switch {
			case s.l == 0:
				labs = []int{1}
			case s.l == 1:
				labs = []int{101, 102, 103}
			case s.l == 2 && sph[2]:
				labs = []int{255, 252, 253, 254, 251}
			case s.l == 3 && sph[3]:
				labs = []int{351, 352, 353, 354, 355, 356, 357}
			case s.l == 4 && sph[4]:
				labs = []int{451, 452, 453, 454, 455, 456, 457, 458, 459}
			case s.l == 2:
				labs = []int{201, 204, 206, 202, 203, 205}
			default:
				return fmt.Errorf("%s: cartesian %c functions are not supported", name, "spdfg"[s.l])
			}
			sh := shell{atom: s.atom, l: s.l, first: b.N, alpha: s.a}
			for _, l := range labs {
				a := angularByLabel[l]
				if orca && orcaFlipped[l] {
					a = a.scaled(-1)
				}
				sh.ang = append(sh.ang, a)
			}
			sh.coef = normalised(s.a, s.c, s.l)
			b.N += len(labs)
			b.shells = append(b.shells, sh)
		}
		b.finish()
		o.N = b.N
		return nil
	}
	flush := func() {
		if row != nil {
			o.C = append(o.C, row...)
			o.NOrb++
		}
		row = nil
	}
	for n, l := range lines {
		t := strings.TrimSpace(l)
		if strings.HasPrefix(t, "[") {
			lt := strings.ToLower(t)
			sec = lt
			if i := strings.IndexByte(lt, ']'); i > 0 {
				sec = lt[:i+1]
			}
			if sec == "[atoms]" {
				ang = strings.Contains(lt, "angs")
			}
			continue
		}
		f := strings.Fields(t)
		switch sec {
		case "[atoms]":
			if len(f) < 6 {
				continue
			}
			z, _ := strconv.Atoi(f[2])
			a := Atom{Z: z, Symbol: Symbol(z)}
			if n := Number(strings.TrimRight(f[0], "0123456789")); n > 0 {
				a.Z, a.Symbol = n, Symbol(n)
			}
			for k := 0; k < 3; k++ {
				v, e := atof(f[3+k])
				if e != nil {
					return nil, nil, nil, fmt.Errorf("%s, line %d: %v", name, n+1, e)
				}
				if ang {
					a.PosAng[k], a.Pos[k] = v, v*BohrPerAng
				} else {
					a.Pos[k], a.PosAng[k] = v, v/BohrPerAng
				}
			}
			b.Atoms = append(b.Atoms, a)
		case "[gto]":
			switch {
			case need > 0 && len(f) >= 2:
				a, e1 := atof(f[0])
				c, e2 := atof(f[1])
				if e1 != nil || e2 != nil {
					return nil, nil, nil, fmt.Errorf("%s, line %d: bad primitive %q", name, n+1, l)
				}
				s := &rs[len(rs)-1]
				s.a, s.c = append(s.a, a), append(s.c, c)
				need--
			case len(f) >= 2 && strings.Contains("spdfg", strings.ToLower(f[0])) && len(f[0]) == 1:
				need, _ = strconv.Atoi(f[1])
				rs = append(rs, rsh{atom: cur, l: strings.Index("spdfg", strings.ToLower(f[0]))})
			case len(f) >= 1:
				if v, e := strconv.Atoi(f[0]); e == nil {
					cur = v - 1
				}
				if cur < 0 || cur >= len(b.Atoms) {
					return nil, nil, nil, fmt.Errorf("%s, line %d: basis for an unknown atom", name, n+1)
				}
			}
		case "[mo]":
			if first {
				if err := setup(); err != nil {
					return nil, nil, nil, err
				}
				first = false
			}
			if i := strings.IndexByte(t, '='); i > 0 {
				k, v := strings.ToLower(strings.TrimSpace(t[:i])), strings.TrimSpace(t[i+1:])
				if len(row) > 0 { // a new orbital starts, whichever of Sym, Ene, Spin, Occup the file gives
					flush()
				}
				switch k {
				case "ene":
					x, _ := atof(v)
					en = append(en, x)
				case "spin":
					if strings.EqualFold(v, "beta") && o.Beta == 0 {
						o.Beta = o.NOrb
					}
				case "occup":
					x, _ := atof(v)
					o.Occ = append(o.Occ, x)
				}
			} else if len(f) == 2 {
				i, e := strconv.Atoi(f[0])
				v, e2 := atof(f[1])
				if e != nil || e2 != nil || i < 1 || i > b.N {
					return nil, nil, nil, fmt.Errorf("%s, line %d: bad coefficient line %q", name, n+1, l)
				}
				if row == nil {
					row = make([]float32, b.N)
				}
				row[i-1] = float32(v)
			}
		}
	}
	flush()
	if len(b.Atoms) == 0 || o.NOrb == 0 {
		return nil, nil, nil, fmt.Errorf("%s has no usable [Atoms], [GTO] and [MO] sections", name)
	}
	return b, o, en, nil
}

// normalised turns contraction coefficients into factors of bare Gaussians, for a
// shell of norm 1. The coefficients may refer to normalised primitives, or already
// hold their norm: the reading closest to a normalised shell is the right one.
func normalised(a, c []float64, l int) []float64 {
	self := func(c []float64) float64 { // <R|R> with (2l-1)!!-normalised angular part
		t := 0.0
		for i := range c {
			for j := range c {
				t += c[i] * c[j] * math.Pow(2*math.Sqrt(a[i]*a[j])/(a[i]+a[j]), float64(l)+1.5)
			}
		}
		return t
	}
	cb := make([]float64, len(c))
	for i := range c {
		cb[i] = c[i] / primNorm(a[i], l)
	}
	A, B := self(c), self(cb)
	if math.Abs(math.Log(B+1e-300)) < math.Abs(math.Log(A+1e-300)) {
		c, A = cb, B
	}
	o := make([]float64, len(c))
	for i := range c {
		o[i] = c[i] / math.Sqrt(A) * primNorm(a[i], l)
	}
	return o
}

func primNorm(a float64, l int) float64 {
	return math.Pow(2*a/math.Pi, .75) * math.Pow(4*a, float64(l)/2) / dfNorm[l]
}
