package engine

import (
	"math"
	"sort"
)

func vdw(z int) float64 {
	switch {
	case z == 1:
		return 2.1
	case z <= 10:
		return 3.1
	case z <= 18:
		return 3.5
	case z <= 36:
		return 3.7
	}
	return 4.0
}

// Fragments groups atoms that are connected by covalent bonds.
func Fragments(atoms []Atom, bonds [][2]int) [][]int {
	p := make([]int, len(atoms))
	for i := range p {
		p[i] = i
	}
	var f func(int) int
	f = func(i int) int {
		if p[i] != i {
			p[i] = f(p[i])
		}
		return p[i]
	}
	for _, b := range bonds {
		p[f(b[0])] = f(b[1])
	}
	m := map[int][]int{}
	for i := range p {
		m[f(i)] = append(m[f(i)], i)
	}
	var out [][]int
	for _, v := range m {
		out = append(out, v)
	}
	sort.Slice(out, func(a, b int) bool { return out[a][0] < out[b][0] })
	return out
}

// Overlap integrates psi_a psi_b on a grid around both orbitals: its sign tells
// whether two pre-orthogonal orbitals are drawn in phase.
func Overlap(a, b *Orbital) float64 {
	la, ha, ok1 := a.Bounds(.01)
	lb, hb, ok2 := b.Bounds(.01)
	if !ok1 || !ok2 {
		return 0
	}
	for k := range la {
		la[k], ha[k] = math.Max(la[k], lb[k])-.5, math.Min(ha[k], hb[k])+.5
		if ha[k] <= la[k] {
			return 0
		}
	}
	g, h := a.EvalGrid(la, ha, .3), b.EvalGrid(la, ha, .3)
	s := 0.0
	for i := range g.V {
		s += float64(g.V[i]) * float64(h.V[i])
	}
	return s * .027
}
