package engine

import (
	"math"
	"math/rand/v2"
	"sort"
)

// Cloud draws n points with the probability density |psi|^2 and returns them in
// angstrom, split by the sign of psi. The seed is fixed: same orbital, same dots.
// Only the points with |psi| >= iso are returned (0: all of them). Nothing is
// drawn again in their place: a dot always stands for the same share 1/n of the
// density, the dots inside do not move when iso changes, and their number over n
// is the part of the density that the isosurface holds.
func (o *Orbital) Cloud(n int, iso float64) [2][]float32 {
	var out [2][]float32
	lo, hi, ok := o.Bounds(0.004)
	if !ok {
		return out
	}
	for k := range lo {
		lo[k] -= .6
		hi[k] += .6
	}
	const st = .25
	g := o.EvalGrid(lo, hi, st)
	cum := make([]float64, len(g.V))
	s := 0.0
	for i, v := range g.V {
		s += float64(v) * float64(v)
		cum[i] = s
	}
	r := rand.New(rand.NewPCG(7, 11))
	pts := make([][3]float64, 0, n)
	for q := 0; q < n; q++ {
		i := sort.SearchFloat64s(cum, r.Float64()*s)
		if i >= len(cum) {
			continue
		}
		k := i % g.N[2]
		j := i / g.N[2] % g.N[1]
		x := i / g.N[2] / g.N[1]
		p := [3]float64{float64(x), float64(j), float64(k)}
		for c := range p {
			p[c] = lo[c] + st*(p[c]+r.Float64()-.5)
		}
		pts = append(pts, p)
	}
	val := make([]float64, len(pts)) // the exact value at each point: the grid is too coarse near a node or a contour
	const lot = 256
	parallel((len(pts)+lot-1)/lot, func(k int) {
		for i := k * lot; i < min(len(pts), (k+1)*lot); i++ {
			val[i], _ = o.At(pts[i][0], pts[i][1], pts[i][2])
		}
	})
	for i, p := range pts {
		if math.Abs(val[i]) < iso {
			continue
		}
		w := 0
		if val[i] < 0 {
			w = 1
		}
		for c := range p {
			out[w] = append(out[w], float32(p[c]/BohrPerAng))
		}
	}
	return out
}
