// Package engine reads NBO 7 plot files and evaluates natural orbitals exactly.
//
// Every orbital is a finite sum of contracted Gaussians, so amplitudes and
// gradients are computed analytically: no smoothing, no core masking, no
// re-normalisation of the data is ever applied.
package engine

import (
	"fmt"
	"math"
)

// BohrPerAng is the CODATA 2018 conversion.
const BohrPerAng = 1.0 / 0.529177210903

// Atom positions are kept in bohr.
type Atom struct {
	Z       int        `json:"z"`
	Symbol  string     `json:"symbol"`
	Pos     [3]float64 `json:"-"`
	PosAng  [3]float64 `json:"pos"`
	Charge  *float64   `json:"npa,omitempty"`
	Core    *float64   `json:"-"`
	Valence *float64   `json:"-"`
	Rydberg *float64   `json:"-"`
}

type term struct {
	c       float64
	i, j, k int
}

// angular is a real solid harmonic (or cartesian monomial) written as a polynomial.
type angular []term

func (a angular) scaled(f float64) angular {
	o := append(angular{}, a...)
	for i := range o {
		o[i].c *= f
	}
	return o
}

type shell struct {
	atom   int // 0-based
	l      int
	first  int // index of its first basis function
	ang    []angular
	alpha  []float64
	coef   []float64 // contraction coefficient times primitive norm
	extent float64   // radius (bohr) beyond which every function is < cutoff
}

// Basis is the contracted Gaussian basis of a FILE.31.
type Basis struct {
	Title  string
	Atoms  []Atom
	shells []shell
	N      int  // number of basis functions
	lost   bool // some coordinates were printed as ****: see gaussian.go
}

var sq = math.Sqrt

// Polynomials for the NBO basis-function labels, in the usual racah-free
// normalisation: each function times the radial norm of (2l-1)!! integrates to 1.
var angularByLabel = map[int]angular{
	1:   {{1, 0, 0, 0}},
	101: {{1, 1, 0, 0}},
	102: {{1, 0, 1, 0}},
	103: {{1, 0, 0, 1}},
	// spherical d
	251: {{sq(3), 1, 1, 0}},
	252: {{sq(3), 1, 0, 1}},
	253: {{sq(3), 0, 1, 1}},
	254: {{sq(3) / 2, 2, 0, 0}, {-sq(3) / 2, 0, 2, 0}},
	255: {{1, 0, 0, 2}, {-.5, 2, 0, 0}, {-.5, 0, 2, 0}},
	// spherical f
	351: {{1, 0, 0, 3}, {-1.5, 2, 0, 1}, {-1.5, 0, 2, 1}},
	352: {{sq(6), 1, 0, 2}, {-sq(6) / 4, 3, 0, 0}, {-sq(6) / 4, 1, 2, 0}},
	353: {{sq(6), 0, 1, 2}, {-sq(6) / 4, 2, 1, 0}, {-sq(6) / 4, 0, 3, 0}},
	354: {{sq(15) / 2, 2, 0, 1}, {-sq(15) / 2, 0, 2, 1}},
	355: {{sq(15), 1, 1, 1}},
	356: {{sq(10) / 4, 3, 0, 0}, {-3 * sq(10) / 4, 1, 2, 0}},
	357: {{3 * sq(10) / 4, 2, 1, 0}, {-sq(10) / 4, 0, 3, 0}},
	// cartesian d (normalised one by one)
	201: {{1, 2, 0, 0}}, 202: {{sq(3), 1, 1, 0}}, 203: {{sq(3), 1, 0, 1}},
	204: {{1, 0, 2, 0}}, 205: {{sq(3), 0, 1, 1}}, 206: {{1, 0, 0, 2}},
	// cartesian f
	301: {{1, 3, 0, 0}}, 302: {{sq(5), 2, 1, 0}}, 303: {{sq(5), 2, 0, 1}}, 304: {{sq(5), 1, 2, 0}}, 305: {{sq(15), 1, 1, 1}},
	306: {{sq(5), 1, 0, 2}}, 307: {{1, 0, 3, 0}}, 308: {{sq(5), 0, 2, 1}}, 309: {{sq(5), 0, 1, 2}}, 310: {{1, 0, 0, 3}},
	// cartesian g
	401: {{1, 4, 0, 0}}, 402: {{sq(7), 3, 1, 0}}, 403: {{sq(7), 3, 0, 1}}, 404: {{sq(35. / 3), 2, 2, 0}}, 405: {{sq(35), 2, 1, 1}},
	406: {{sq(35. / 3), 2, 0, 2}}, 407: {{sq(7), 1, 3, 0}}, 408: {{sq(35), 1, 2, 1}}, 409: {{sq(35), 1, 1, 2}}, 410: {{sq(7), 1, 0, 3}},
	411: {{1, 0, 4, 0}}, 412: {{sq(7), 0, 3, 1}}, 413: {{sq(35. / 3), 0, 2, 2}}, 414: {{sq(7), 0, 1, 3}}, 415: {{1, 0, 0, 4}},
}

// NBO accepts two labels for s and p: 1 and 51, 101 and 151. Gaussian 16 with NBO 7 writes the second.
func plain(lab int) int {
	if lab == 51 || lab >= 151 && lab <= 153 {
		return lab - 50
	}
	return lab
}
func angular0(lab int) angular { return angularByLabel[plain(lab)] }

func init() {
	// polynomial helpers for g: products with r^2
	mul := func(a, b angular) angular {
		m := map[[3]int]float64{}
		for _, p := range a {
			for _, q := range b {
				m[[3]int{p.i + q.i, p.j + q.j, p.k + q.k}] += p.c * q.c
			}
		}
		var out angular
		for e, c := range m {
			if math.Abs(c) > 1e-14 {
				out = append(out, term{c, e[0], e[1], e[2]})
			}
		}
		return out
	}
	add := func(a, b angular) angular { return mul(append(append(angular{}, a...), b...), angular{{1, 0, 0, 0}}) }
	sc := func(f float64, a angular) angular { return mul(a, angular{{f, 0, 0, 0}}) }
	r2 := angular{{1, 2, 0, 0}, {1, 0, 2, 0}, {1, 0, 0, 2}}
	z2 := angular{{1, 0, 0, 2}}
	xy := angular{{1, 1, 1, 0}}
	xz := angular{{1, 1, 0, 1}}
	yz := angular{{1, 0, 1, 1}}
	x2y2 := angular{{1, 2, 0, 0}, {-1, 0, 2, 0}}
	x3y := angular{{1, 2, 0, 0}, {-3, 0, 2, 0}} // x2-3y2
	y3x := angular{{3, 2, 0, 0}, {-1, 0, 2, 0}} // 3x2-y2
	angularByLabel[451] = sc(1./8, add(add(sc(35, mul(z2, z2)), sc(-30, mul(z2, r2))), sc(3, mul(r2, r2))))
	z7a := add(sc(7, z2), sc(-3, r2))
	z7b := add(sc(7, z2), sc(-1, r2))
	angularByLabel[452] = sc(sq(10)/4, mul(xz, z7a))
	angularByLabel[453] = sc(sq(10)/4, mul(yz, z7a))
	angularByLabel[454] = sc(sq(5)/4, mul(x2y2, z7b))
	angularByLabel[455] = sc(sq(5)/2, mul(xy, z7b))
	angularByLabel[456] = sc(sq(70)/4, mul(xz, x3y))
	angularByLabel[457] = sc(sq(70)/4, mul(yz, y3x))
	angularByLabel[458] = sc(sq(35)/8, add(mul(x2y2, x2y2), sc(-4, mul(xy, xy))))
	angularByLabel[459] = sc(sq(35)/2, mul(xy, x2y2))
}

func labelL(l int) (int, error) {
	l = plain(l)
	if l == 1 {
		return 0, nil
	}
	if _, ok := angularByLabel[l]; !ok {
		return 0, fmt.Errorf("basis-function label %d is not supported", l)
	}
	return l / 100, nil
}

// sqrt((2l-1)!!) for l = 0..4
var dfNorm = [5]float64{1, 1, math.Sqrt(3), math.Sqrt(15), math.Sqrt(105)}

// finish computes shell extents.
func (b *Basis) finish() {
	for s := range b.shells {
		sh := &b.shells[s]
		r := 0.5
		for ; r < 40; r += 0.25 {
			v := 0.0
			for p, a := range sh.alpha {
				v += math.Abs(sh.coef[p]) * math.Exp(-a*r*r)
			}
			if v*math.Pow(r, float64(sh.l))*4 < 1e-7 {
				break
			}
		}
		sh.extent = r
	}
}
