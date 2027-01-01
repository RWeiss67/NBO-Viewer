package engine

import (
	"bufio"
	"bytes"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// lineReader walks a byte slice line by line and remembers where it is, so that
// every error names a file and a line.
type lineReader struct {
	name string
	b    []byte
	n    int
}

func (r *lineReader) next() (string, error) {
	if len(r.b) == 0 {
		return "", fmt.Errorf("%s: unexpected end of file after line %d (truncated file?)", r.name, r.n)
	}
	r.n++
	i := bytes.IndexByte(r.b, '\n')
	var l []byte
	if i < 0 {
		l, r.b = r.b, nil
	} else {
		l, r.b = r.b[:i], r.b[i+1:]
	}
	return strings.TrimRight(string(l), "\r"), nil
}
func (r *lineReader) errf(f string, a ...any) error {
	return fmt.Errorf("%s, line %d: %s", r.name, r.n, fmt.Sprintf(f, a...))
}
func isRule(s string) bool { s = strings.TrimSpace(s); return len(s) > 8 && strings.Trim(s, "-") == "" }

func atof(s string) (float64, error) {
	v, err := strconv.ParseFloat(strings.Replace(strings.Replace(s, "D", "E", 1), "d", "e", 1), 64)
	if err == nil && (math.IsNaN(v) || math.IsInf(v, 0)) {
		return 0, fmt.Errorf("%q is not a finite number", s)
	}
	return v, err
}

// ORCA defines the m = +-3 and +-4 functions with the opposite phase, and NBO
// keeps the phase of the program that wrote the archive.
var orcaFlipped = map[int]bool{356: true, 357: true, 456: true, 457: true, 458: true, 459: true}

// ReadBasis parses a FILE.31.
func ReadBasis(path string) (*Basis, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	r := &lineReader{name: filepath.Base(path), b: raw}
	b := &Basis{}
	if b.Title, err = r.next(); err != nil {
		return nil, err
	}
	b.Title = strings.TrimSpace(b.Title)
	for {
		l, e := r.next()
		if e != nil {
			return nil, e
		}
		if isRule(l) {
			break
		}
	}
	l, err := r.next()
	if err != nil {
		return nil, err
	}
	f := strings.Fields(l)
	if len(f) < 3 {
		return nil, r.errf("expected the numbers of atoms, shells and exponents, got %q", l)
	}
	var na, ns, ne int
	for i, p := range []*int{&na, &ns, &ne} {
		if *p, err = strconv.Atoi(f[i]); err != nil || *p < 1 {
			return nil, r.errf("bad count %q", f[i])
		}
		if *p > len(raw)/2 { // every atom, shell and exponent takes at least a number and a space
			return nil, r.errf("count %s is larger than the file can hold", f[i])
		}
	}
	rule := func() error {
		l, e := r.next()
		if e != nil {
			return e
		}
		if !isRule(l) {
			return r.errf("expected a separator line, got %q", l)
		}
		return nil
	}
	if err = rule(); err != nil {
		return nil, err
	}
	for i := 0; i < na; i++ {
		if l, err = r.next(); err != nil {
			return nil, err
		}
		f := strings.Fields(l)
		if len(f) < 4 {
			return nil, r.errf("bad atom line %q", l)
		}
		a := Atom{}
		if a.Z, err = strconv.Atoi(f[0]); err != nil {
			return nil, r.errf("bad atomic number %q", f[0])
		}
		a.Symbol = Symbol(a.Z)
		for k := 0; k < 3; k++ {
			v, e := atof(f[k+1])
			if strings.Contains(f[k+1], "**") { // the NBO 3.1 of Gaussian has room for 12 characters: -12.345678901 does not fit
				v, e, b.lost = math.NaN(), nil, true
			}
			if e != nil {
				return nil, r.errf("bad coordinate: %v", e)
			}
			a.PosAng[k], a.Pos[k] = v, v*BohrPerAng
		}
		b.Atoms = append(b.Atoms, a)
	}
	if err = rule(); err != nil {
		return nil, err
	}
	orca := strings.HasPrefix(b.Title, "ORCA Job")
	type raws struct{ atom, nc, ptr, np int }
	var rs []raws
	for i := 0; i < ns; i++ {
		if l, err = r.next(); err != nil {
			return nil, err
		}
		f := strings.Fields(l)
		if len(f) != 4 {
			return nil, r.errf("bad shell header %q", l)
		}
		var v [4]int
		for k := range v {
			if v[k], err = strconv.Atoi(f[k]); err != nil {
				return nil, r.errf("bad shell header %q", l)
			}
		}
		if v[0] < 1 || v[0] > na || v[1] < 1 || v[2] < 1 || v[3] < 1 || v[2]-1+v[3] > ne {
			return nil, r.errf("shell %d points outside the atoms or exponents", i+1)
		}
		// Gaussian joins the s and p functions that share their exponents (sp shells
		// of 6-31G and the like): they are taken apart, one shell for each l
		var part []shell
		got := 0
		for got < v[1] {
			if l, err = r.next(); err != nil {
				return nil, err
			}
			for _, t := range strings.Fields(l) {
				lab, e := strconv.Atoi(t)
				if e != nil {
					return nil, r.errf("bad basis label %q", t)
				}
				ll, e := labelL(lab)
				if e != nil {
					return nil, r.errf("%v", e)
				}
				if n := len(part); n == 0 || part[n-1].l != ll {
					part = append(part, shell{atom: v[0] - 1, first: b.N + got, l: ll})
				}
				sh := &part[len(part)-1]
				ang := angular0(lab)
				if orca && orcaFlipped[lab] {
					ang = ang.scaled(-1)
				}
				sh.ang = append(sh.ang, ang)
				got++
			}
		}
		if got != v[1] {
			return nil, r.errf("shell %d: %d labels for %d functions", i+1, got, v[1])
		}
		b.N += v[1]
		for range part {
			rs = append(rs, raws{v[0], v[1], v[2], v[3]})
		}
		b.shells = append(b.shells, part...)
	}
	block := func(what string) ([]float64, error) {
		// a rule or a blank line separates the blocks
		if l, e := r.next(); e != nil {
			return nil, fmt.Errorf("%s block: %w", what, e)
		} else if strings.TrimSpace(l) != "" && !isRule(l) {
			return nil, r.errf("%s block: expected a separator, got %q", what, l)
		}
		out := make([]float64, 0, ne)
		for len(out) < ne {
			l, e := r.next()
			if e != nil {
				return nil, fmt.Errorf("%s block: %w", what, e)
			}
			for _, t := range strings.Fields(l) {
				v, e := atof(t)
				if e != nil {
					return nil, r.errf("%s block: %v", what, e)
				}
				out = append(out, v)
			}
		}
		return out[:ne], nil
	}
	exps, err := block("exponent")
	if err != nil {
		return nil, err
	}
	maxl := 0
	for _, s := range b.shells {
		maxl = max(maxl, s.l)
	}
	var cs [][]float64
	for l := 0; l <= maxl; l++ {
		c, e := block("spdfg"[l:l+1] + " coefficient")
		if e != nil {
			return nil, e
		}
		cs = append(cs, c)
	}
	for i := range b.shells {
		sh := &b.shells[i]
		for p := rs[i].ptr - 1; p < rs[i].ptr-1+rs[i].np; p++ {
			if exps[p] <= 0 {
				return nil, fmt.Errorf("%s: shell %d has a non-positive exponent", r.name, i+1)
			}
			sh.alpha = append(sh.alpha, exps[p])
			// NBO writes coefficients that already contain the primitive norm, for
			// polynomials divided by sqrt((2l-1)!!)
			sh.coef = append(sh.coef, cs[sh.l][p]/dfNorm[sh.l])
		}
	}
	b.convention()
	b.finish()
	return b, nil
}

// convention settles how the d and f coefficients are written. NBO keeps what the
// program gave it: ORCA includes sqrt((2l-1)!!), Gaussian does not, and NBO 7 from
// Gaussian 16 has yet another factor. The basis functions themselves are normalised
// in all of them, so a factor shared by all the shells of one l is that convention.
func (b *Basis) convention() {
	for l := range dfNorm {
		var f []float64
		for i := range b.shells {
			if s := &b.shells[i]; s.l == l {
				f = append(f, 1/math.Sqrt(s.norm()))
			}
		}
		if len(f) == 0 {
			continue
		}
		g := append([]float64{}, f...)
		sort.Float64s(g)
		m := g[len(g)/2]
		if math.IsNaN(m) || math.IsInf(m, 0) || math.Abs(m-1) < 1e-3 {
			continue
		}
		k := 0
		for i := range b.shells {
			if s := &b.shells[i]; s.l == l {
				x := m
				if math.Abs(f[k]/m-1) > 1e-3 && !math.IsInf(f[k], 0) { // not one factor for all: each shell by itself
					x = f[k]
				}
				for p := range s.coef {
					s.coef[p] *= x
				}
				k++
			}
		}
	}
}

// norm is the integral of the square of the first function of a shell.
func (s *shell) norm() float64 {
	v := 0.0
	for p, a := range s.alpha {
		for q, c := range s.alpha {
			for _, m := range s.ang[0] {
				for _, n := range s.ang[0] {
					v += s.coef[p] * s.coef[q] * m.c * n.c * s1d(m.i, n.i, a, c, 0, 0) * s1d(m.j, n.j, a, c, 0, 0) * s1d(m.k, n.k, a, c, 0, 0)
				}
			}
		}
	}
	return v
}

// OrbitalSet holds the coefficients of one orbital family (PNBO, NBO, NLMO, MO...).
type OrbitalSet struct {
	Kind string
	NOrb int
	N    int
	C    []float32 // NOrb x N, row major; 9 printed decimals fit a float32 plotting coefficient
	Occ  []float64 // occupancies when the file lists them
	Beta int       // index of the first beta orbital, 0 if closed shell
}

// Row returns the coefficients of orbital i (0-based).
func (o *OrbitalSet) Row(i int) []float32 { return o.C[i*o.N : (i+1)*o.N] }

// ReadOrbitals parses FILE.32 to FILE.41. The coefficient matrix is written with
// a decimal point in every number; the integer label tables that follow it in
// FILE.37 and FILE.39 have none, which is how the end of the data is recognised.
func ReadOrbitals(path, kind string, n int) (*OrbitalSet, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	name := filepath.Base(path)
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 1<<20), 1<<20)
	line, inData, tables := 0, false, false
	vals := make([]float32, 0, n*n)
	spinBreak := 0
	for sc.Scan() {
		line++
		b := sc.Bytes()
		if !inData {
			if t := bytes.TrimSpace(b); len(t) > 8 && len(bytes.Trim(t, "-")) == 0 {
				inData = true
			}
			continue
		}
		if len(bytes.TrimSpace(b)) == 0 {
			continue
		}
		if bytes.IndexByte(b, '.') < 0 {
			if bytes.Contains(bytes.ToUpper(b), []byte("SPIN")) {
				if bytes.Contains(bytes.ToUpper(b), []byte("BETA")) {
					spinBreak = len(vals)
				}
				tables = false
				continue
			}
			tables = true // integer tables: they close the file, or come before the beta orbitals
			continue
		}
		if tables {
			continue
		}
		for i := 0; i < len(b); {
			for i < len(b) && b[i] == ' ' {
				i++
			}
			j := i
			for j < len(b) && b[j] != ' ' && b[j] != '\r' {
				// Fortran columns may touch: "0.123-0.456"
				if j > i && b[j] == '-' && b[j-1] != 'E' && b[j-1] != 'e' && b[j-1] != 'D' {
					break
				}
				j++
			}
			if j == i {
				break
			}
			v, ok := fastFloat(b[i:j])
			if !ok {
				return nil, fmt.Errorf("%s, line %d: %q is not a number", name, line, b[i:j])
			}
			vals = append(vals, float32(v))
			i = j
		}
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	o := &OrbitalSet{Kind: kind, N: n}
	if len(vals) < n {
		return nil, fmt.Errorf("%s: only %d coefficients, less than one orbital of %d basis functions", name, len(vals), n)
	}
	// each spin: a matrix of k x n numbers, followed or not by k occupancies
	part := func(v []float32) bool {
		k := len(v) / n
		if len(v)%n != 0 || k > n {
			if len(v)%(n+1) != 0 {
				return false
			}
			k = len(v) / (n + 1)
			for _, x := range v[k*n:] {
				o.Occ = append(o.Occ, float64(x))
			}
		}
		if o.C == nil && spinBreak == 0 {
			o.C = v[:k*n]
		} else {
			o.C = append(o.C, v[:k*n]...)
		}
		o.NOrb += k
		return true
	}
	ok := false
	if spinBreak > 0 {
		if ok = part(vals[:spinBreak]); ok {
			o.Beta = o.NOrb
			ok = part(vals[spinBreak:]) && o.NOrb == 2*o.Beta
		}
	} else {
		ok = part(vals)
	}
	if !ok {
		return nil, fmt.Errorf("%s: %d numbers do not make whole orbitals of %d basis functions (truncated file, or it does not belong to this FILE.31)", name, len(vals), n)
	}
	return o, nil
}

// fastFloat reads plain fixed-point numbers without allocating and falls back to
// strconv for anything else.
func fastFloat(b []byte) (float64, bool) {
	i, neg := 0, false
	if i < len(b) && (b[i] == '-' || b[i] == '+') {
		neg = b[i] == '-'
		i++
	}
	var m uint64
	dec, digits := -1, 0
	for ; i < len(b); i++ {
		c := b[i]
		if c >= '0' && c <= '9' {
			m = m*10 + uint64(c-'0')
			digits++
		} else if c == '.' && dec < 0 {
			dec = digits
		} else {
			v, err := atof(string(b))
			return v, err == nil
		}
	}
	if digits == 0 || digits > 18 {
		v, err := atof(string(b))
		return v, err == nil
	}
	v := float64(m)
	if dec >= 0 {
		v /= pow10[digits-dec]
	}
	if neg {
		v = -v
	}
	return v, true
}

var pow10 = func() (p [32]float64) {
	p[0] = 1
	for i := 1; i < 32; i++ {
		p[i] = p[i-1] * 10
	}
	return
}()
