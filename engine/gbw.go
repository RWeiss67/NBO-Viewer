package engine

import (
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
)

var errGBW = errors.New("this .gbw is not laid out as those of ORCA 5 and 6. Convert it with: orca_2mkl name -molden")

// Order of the functions of a shell in ORCA, as labels of NBO.
var orcaOrder = [][]int{{1}, {103, 101, 102}, {255, 252, 253, 254, 251}, {351, 352, 353, 354, 355, 356, 357}, {451, 452, 453, 454, 455, 456, 457, 458, 459}}

// ReadGBW reads geometry, basis and Kohn-Sham (or Hartree-Fock) orbitals straight
// from the binary file of ORCA. Layout found by comparing files of ORCA 6.1 with
// the Molden files of the same calculations:
//
//	offsets  8-byte integers: internal data, geometry, basis, orbitals, ECP
//	geometry int n; n records of 56 bytes: x y z (bohr), charge
//	         less that of a core potential, ..., int Z at byte 48, int fragment
//	basis    int, int n; per atom int index, int shells; per shell int l, first,
//	         primitives, 0, then 37 exponents and 37 coefficients
//	orbitals int sets, int N, int 0; per set N x N coefficients (a row is a basis
//	         function), N occupancies, N energies, 2 N integers
func ReadGBW(path string) (b *Basis, o *OrbitalSet, en []float64, err error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, nil, nil, err
	}
	defer func() { // a file of another kind points anywhere
		if r := recover(); r != nil {
			b, o, en, err = nil, nil, nil, fmt.Errorf("%s: %w", filepath.Base(path), errGBW)
		}
	}()
	le := binary.LittleEndian
	i32 := func(p int) int { return int(int32(le.Uint32(raw[p:]))) }
	i64 := func(p int) int { return int(int64(le.Uint64(raw[p:]))) }
	f64 := func(p int) float64 { return math.Float64frombits(le.Uint64(raw[p:])) }
	must := func(ok bool) {
		if !ok {
			panic("layout")
		}
	}
	h := 0
	if i64(0) == -1 { // ORCA 6.1 starts with a mark and a version
		h = 24
	}
	pg, pb, pm := i64(h+8), i64(h+16), i64(h+24)
	n := i32(pg)
	must(n > 0 && n < 5000)
	b = &Basis{Title: strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))}
	for i := 0; i < n; i++ {
		p := pg + 4 + 56*i
		z, eff := i32(p+48), f64(p+24) // the charge at +24 leaves out the electrons of a core potential
		must(z > 0 && z < 119 && eff >= 0 && eff <= float64(z)+1e-6)
		a := Atom{Z: z, Symbol: Symbol(z)}
		for k := range a.Pos {
			a.Pos[k] = f64(p + 8*k)
			must(math.Abs(a.Pos[k]) < 1e5)
			a.PosAng[k] = a.Pos[k] / BohrPerAng
		}
		b.Atoms = append(b.Atoms, a)
	}
	const np = 37
	must(i32(pb+4) == n)
	p := pb + 8
	for i := 0; i < n; i++ {
		at, ns := i32(p), i32(p+4)
		p += 8
		must(at >= 0 && at < n && ns >= 0 && ns < 500)
		for s := 0; s < ns; s++ {
			l, first, k := i32(p), i32(p+4), i32(p+8)
			must(l >= 0 && l < 12 && first == b.N && k > 0 && k <= np)
			if l >= len(orcaOrder) {
				return nil, nil, nil, fmt.Errorf("%s holds functions of angular momentum %d; up to g is supported", filepath.Base(path), l)
			}
			sh := shell{atom: at, l: l, first: first}
			c := make([]float64, k)
			for j := 0; j < k; j++ {
				sh.alpha = append(sh.alpha, f64(p+16+8*j))
				c[j] = f64(p + 16 + 8*(np+j))
				must(sh.alpha[j] > 0)
			}
			sh.coef = normalised(sh.alpha, c, l)
			for _, lab := range orcaOrder[l] {
				a := angularByLabel[lab]
				if orcaFlipped[lab] {
					a = a.scaled(-1)
				}
				sh.ang = append(sh.ang, a)
			}
			b.N += 2*l + 1
			b.shells = append(b.shells, sh)
			p += 16 + 16*np
		}
	}
	sets, N := i32(pm), i32(pm+4)
	must(N == b.N && (sets == 1 || sets == 2))
	b.finish()
	o = &OrbitalSet{Kind: "MO", N: N}
	p = pm + 12
	for s := 0; s < sets; s++ {
		occ, e := p+8*N*N, p+8*N*N+8*N
		last := N
		for last > 1 && f64(e+8*(last-1)) == 0 && f64(occ+8*(last-1)) == 0 { // removed for linear dependence
			last--
		}
		if s == 1 {
			o.Beta = o.NOrb
		}
		for m := 0; m < last; m++ {
			for i := 0; i < N; i++ {
				o.C = append(o.C, float32(f64(p+8*(i*N+m))))
			}
			o.Occ, en = append(o.Occ, f64(occ+8*m)), append(en, f64(e+8*m))
		}
		o.NOrb += last
		p = e + 8*N + 8*N
	}
	return b, o, en, nil
}

// HasOrbitals tells whether a .gbw holds a basis and orbitals; after xTB it does not.
func HasOrbitals(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	h := make([]byte, 64)
	if _, err = f.ReadAt(h, 0); err != nil {
		return false
	}
	k := 0
	if int64(binary.LittleEndian.Uint64(h)) == -1 {
		k = 24
	}
	return binary.LittleEndian.Uint64(h[k+16:]) > 0 && binary.LittleEndian.Uint64(h[k+24:]) > 0
}

func readMO(path string) (*Basis, *OrbitalSet, []float64, error) {
	if strings.HasSuffix(strings.ToLower(path), ".gbw") {
		return ReadGBW(path)
	}
	return ReadMolden(path)
}

// fromORCA reads the orbitals ORCA saved and writes them in the basis in use, that
// of FILE.31: the same functions, in another order and sometimes of opposite sign.
func (c *Calc) fromORCA(path string) error {
	b, o, en, err := readMO(path)
	if err != nil {
		return err
	}
	if b.N != c.Basis.N || len(b.Atoms) != len(c.Basis.Atoms) {
		return fmt.Errorf("%s belongs to another calculation than FILE.31", filepath.Base(path))
	}
	for i := range b.Atoms {
		for k := range b.Atoms[i].Pos {
			if math.Abs(b.Atoms[i].Pos[k]-c.Basis.Atoms[i].Pos[k]) > 2e-3 {
				return fmt.Errorf("%s has another geometry than FILE.31", filepath.Base(path))
			}
		}
	}
	to, sign := make([]int, b.N), make([]float32, b.N)
	used := make([]bool, len(b.shells))
	for _, d := range c.Basis.shells {
		found := false
		for j, s := range b.shells {
			if used[j] || s.atom != d.atom || s.l != d.l || len(s.alpha) != len(d.alpha) || math.Abs(s.alpha[0]/d.alpha[0]-1) > 1e-6 || math.Abs(math.Abs(s.coef[0]/d.coef[0])-1) > 1e-3 {
				continue
			}
			flip := float32(1)
			if s.coef[0]*d.coef[0] < 0 {
				flip = -1
			}
			n := 0
			for q, x := range d.ang {
				for r, y := range s.ang {
					if g := same(x, y); g != 0 {
						to[d.first+q], sign[d.first+q] = s.first+r, float32(g)*flip
						n++
					}
				}
			}
			if n == len(d.ang) {
				used[j], found = true, true
				break
			}
		}
		if !found {
			return fmt.Errorf("%s has another basis than FILE.31", filepath.Base(path))
		}
	}
	C := make([]float32, len(o.C))
	for m := 0; m < o.NOrb; m++ {
		x, y := o.Row(m), C[m*b.N:]
		for i := range to {
			y[i] = sign[i] * x[to[i]]
		}
	}
	o.C = C
	c.sets["MO"], c.MOEnergy, c.MOOcc = o, en, o.Occ
	return nil
}

// same compares two polynomials: 1 equal, -1 opposite, 0 different.
func same(a, b angular) int {
	if len(a) != len(b) {
		return 0
	}
	s := 0
	for _, p := range a {
		ok := false
		for _, q := range b {
			if p.i == q.i && p.j == q.j && p.k == q.k && math.Abs(math.Abs(p.c)-math.Abs(q.c)) < 1e-9 {
				g := 1
				if p.c*q.c < 0 {
					g = -1
				}
				if s != 0 && s != g {
					return 0
				}
				s, ok = g, true
			}
		}
		if !ok {
			return 0
		}
	}
	return s
}

// CompareMO gives the largest difference between the coefficients the program uses
// for a folder, read from ORCA, and those of FILE.40, one sign per orbital aside.
// Orbitals of equal energy may mix and are left out.
func CompareMO(dir, file40 string) (float64, error) {
	c, err := Open(dir)
	if err != nil {
		return 0, err
	}
	if c.Files["MO"] == file40 {
		return 0, errors.New("FILE.40 itself is used")
	}
	o, err := c.Set("MO")
	if err != nil {
		return 0, err
	}
	r, err := ReadOrbitals(file40, "MO", c.Basis.N)
	if err != nil {
		return 0, err
	}
	w := 0.0
	for i := 0; i < min(o.NOrb, r.NOrb); i++ {
		x, y, big, s := o.Row(i), r.Row(i), 0.0, float32(1)
		if i > 0 && math.Abs(c.MOEnergy[i]-c.MOEnergy[i-1]) < 1e-6 || i+1 < len(c.MOEnergy) && math.Abs(c.MOEnergy[i]-c.MOEnergy[i+1]) < 1e-6 {
			continue
		}
		for k := range x {
			if v := math.Abs(float64(x[k])); v > big {
				if big, s = v, 1; x[k]*y[k] < 0 {
					s = -1
				}
			}
		}
		for k := range x {
			w = math.Max(w, math.Abs(float64(x[k]-s*y[k])))
		}
	}
	return w, nil
}
