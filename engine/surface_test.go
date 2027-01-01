package engine

import (
	"math"
	"testing"
)

// madeOrbital is a normalised orbital on the fabricated basis of gaussian_test.go:
// s, p and d functions of both atoms, no symmetry.
func madeOrbital(t *testing.T) *Orbital {
	t.Helper()
	b, err := ReadBasis(put(t, t.TempDir(), "a.31", gaussianBasis("0.000000000", [5]float64{1, 1, 1, 1, 1})))
	if err != nil {
		t.Fatal(err)
	}
	c := make([]float32, b.N)
	copy(c, []float32{.35, .5, -.4, .3, .25, .3, .2, -.3, .1, .2, -.1, .15, .1, .05, .2})
	S, n := OverlapMatrix(b), 0.0
	for i, x := range c {
		for j, y := range c {
			n += float64(x) * float64(y) * S[i*b.N+j]
		}
	}
	for i := range c {
		c[i] /= float32(math.Sqrt(n))
	}
	return NewOrbital(b, c)
}

// The norm on a grid, the analytic gradient against finite differences, and the
// vertices of a surface against the exact isovalue.
func TestGridGradientSurface(t *testing.T) {
	o := madeOrbital(t)
	lo, hi, _ := o.Bounds(.02)
	for k := range lo {
		lo[k] -= 4
		hi[k] += 4
	}
	const h = .15
	g := o.EvalGrid(lo, hi, h)
	s := 0.0
	for _, v := range g.V {
		s += float64(v) * float64(v)
	}
	if s *= h * h * h; math.Abs(s-1) > .01 {
		t.Errorf("norm on the grid: %.4f", s)
	}
	for i := 0; i < 200; i++ {
		p := [3]float64{2 * math.Sin(float64(i)*1.3), 1 + 2*math.Sin(float64(i)*2.1), 2 * math.Sin(float64(i)*.7)}
		_, gr := o.At(p[0], p[1], p[2])
		for k := range p {
			q, r := p, p
			q[k] += 1e-4
			r[k] -= 1e-4
			a, _ := o.At(q[0], q[1], q[2])
			b, _ := o.At(r[0], r[1], r[2])
			if d := math.Abs((a-b)/2e-4 - gr[k]); d > 1e-6 {
				t.Fatalf("gradient off by %.1e at %v", d, p)
			}
		}
	}
	m := Surface(g, o.At, .05, 1, 2)
	if len(m.Idx) < 300 {
		t.Fatalf("%d indices", len(m.Idx))
	}
	for q := 0; q < len(m.Pos); q += 3 {
		v, _ := o.At(float64(m.Pos[q])*BohrPerAng, float64(m.Pos[q+1])*BohrPerAng, float64(m.Pos[q+2])*BohrPerAng)
		if d := math.Abs(v - .05); d > 1e-4 {
			t.Fatalf("a vertex is off the isovalue by %.1e", d)
		}
	}
}

// The dots inside an isosurface are the dots of the whole cloud that lie there,
// and their share is the density that the isosurface holds.
func TestCloudInside(t *testing.T) {
	o := madeOrbital(t)
	const n = 14000
	all, in := o.Cloud(n, 0), o.Cloud(n, .1)
	if k := (len(all[0]) + len(all[1])) / 3; k != n {
		t.Fatalf("%d dots for %d", k, n)
	}
	seen := map[[3]float32]bool{}
	for w := range all {
		for i := 0; i < len(all[w]); i += 3 {
			seen[[3]float32(all[w][i:i+3])] = true
		}
	}
	for w := range in {
		for i := 0; i < len(in[w]); i += 3 {
			p := [3]float32(in[w][i : i+3])
			v, _ := o.At(float64(p[0])*BohrPerAng, float64(p[1])*BohrPerAng, float64(p[2])*BohrPerAng)
			if !seen[p] || math.Abs(v) < .0999 || (v < 0) != (w == 1) {
				t.Fatalf("dot %v: value %g", p, v)
			}
		}
	}
	f := float64(len(in[0])+len(in[1])) / 3 / n
	if iso := o.IsoForFraction(f); math.Abs(iso-.1) > .006 {
		t.Fatalf("%.3f of the dots are inside, whose isovalue should be %.4f", f, iso)
	}
}
