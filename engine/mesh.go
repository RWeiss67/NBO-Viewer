package engine

import "math"

// Mesh is an indexed triangle surface in angstrom with outward unit normals.
type Mesh struct {
	Pos, Nor []float32
	Idx      []uint32
	Comp     []uint16 // connected component of every vertex
	NComp    int
}

// Field is a scalar function with an exact gradient.
type Field func(x, y, z float64) (float64, [3]float64)

// Surface extracts {sign*v = iso} from a grid with naive surface nets, then puts
// every vertex on the exact surface with Newton steps along the true gradient.
func Surface(g *Grid, f Field, iso, sign float64, relax int) *Mesh {
	nx, ny, nz := g.N[0], g.N[1], g.N[2]
	at := func(i, j, k int) float64 { return sign*float64(g.V[(i*ny+j)*nz+k]) - iso }
	id := make([]int32, (nx-1)*(ny-1)*(nz-1))
	cell := func(i, j, k int) int { return (i*(ny-1)+j)*(nz-1) + k }
	type v3 = [3]float64
	var P []v3
	type cellID struct{ i, j, k int32 }
	parts := make([][]v3, nx-1)
	cells := make([][]cellID, nx-1)
	corner := [8][3]int{{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {1, 1, 0}, {0, 0, 1}, {1, 0, 1}, {0, 1, 1}, {1, 1, 1}}
	edges := [12][2]int{{0, 1}, {2, 3}, {4, 5}, {6, 7}, {0, 2}, {1, 3}, {4, 6}, {5, 7}, {0, 4}, {1, 5}, {2, 6}, {3, 7}}
	parallel(nx-1, func(i int) {
		for j := 0; j < ny-1; j++ {
			for k := 0; k < nz-1; k++ {
				var v [8]float64
				in := 0
				for c, o := range corner {
					v[c] = at(i+o[0], j+o[1], k+o[2])
					if v[c] > 0 {
						in++
					}
				}
				if in == 0 || in == 8 {
					continue
				}
				var s v3
				n := 0.0
				for _, e := range edges {
					a, b := v[e[0]], v[e[1]]
					if (a > 0) == (b > 0) {
						continue
					}
					t := a / (a - b)
					for q := 0; q < 3; q++ {
						s[q] += float64(corner[e[0]][q]) + t*float64(corner[e[1]][q]-corner[e[0]][q])
					}
					n++
				}
				idx := [3]float64{float64(i), float64(j), float64(k)}
				for q := range s {
					s[q] = g.Origin[q] + g.Step*(idx[q]+s[q]/n)
				}
				parts[i] = append(parts[i], s)
				cells[i] = append(cells[i], cellID{int32(i), int32(j), int32(k)})
			}
		}
	})
	for i := range parts {
		for q, c := range cells[i] {
			id[cell(int(c.i), int(c.j), int(c.k))] = int32(len(P)) + 1
			P = append(P, parts[i][q])
		}
	}
	m := &Mesh{}
	if len(P) == 0 {
		return m
	}
	quad := func(a, b, c, d int32, flip bool) {
		if a == 0 || b == 0 || c == 0 || d == 0 {
			return
		}
		a, b, c, d = a-1, b-1, c-1, d-1
		if flip {
			b, d = d, b
		}
		dist := func(p, q int32) float64 {
			s := 0.0
			for k := 0; k < 3; k++ {
				e := P[p][k] - P[q][k]
				s += e * e
			}
			return s
		}
		if dist(a, c) <= dist(b, d) {
			m.Idx = append(m.Idx, uint32(a), uint32(b), uint32(c), uint32(a), uint32(c), uint32(d))
		} else {
			m.Idx = append(m.Idx, uint32(b), uint32(c), uint32(d), uint32(b), uint32(d), uint32(a))
		}
	}
	for i := 1; i < nx-1; i++ {
		for j := 1; j < ny-1; j++ {
			for k := 1; k < nz-1; k++ {
				a := at(i, j, k) > 0
				if b := at(i+1, j, k) > 0; a != b {
					quad(id[cell(i, j-1, k-1)], id[cell(i, j, k-1)], id[cell(i, j, k)], id[cell(i, j-1, k)], !a)
				}
				if b := at(i, j+1, k) > 0; a != b {
					quad(id[cell(i-1, j, k-1)], id[cell(i-1, j, k)], id[cell(i, j, k)], id[cell(i, j, k-1)], !a)
				}
				if b := at(i, j, k+1) > 0; a != b {
					quad(id[cell(i-1, j-1, k)], id[cell(i, j-1, k)], id[cell(i, j, k)], id[cell(i-1, j, k)], !a)
				}
			}
		}
	}
	// vertex neighbours, for the tangential relaxation that evens the triangles out
	N := make([]v3, len(P))
	project := func(steps int) {
		if f == nil {
			gridNormals(g, P, N, sign)
			return
		}
		const block = 512
		parallel((len(P)+block-1)/block, func(b int) {
			for q := b * block; q < min(len(P), (b+1)*block); q++ {
				p := P[q]
				var gr v3
				for s := 0; ; s++ {
					v, d := f(p[0], p[1], p[2])
					gr = d
					g2 := d[0]*d[0] + d[1]*d[1] + d[2]*d[2]
					if s == steps || g2 < 1e-14 {
						break
					}
					t := (iso - sign*v) * sign / g2
					l := math.Abs(t) * math.Sqrt(g2)
					if mx := g.Step * .6; l > mx {
						t *= mx / l
					}
					for k := range p {
						p[k] += t * d[k]
					}
					if l < 1e-7 {
						break
					}
				}
				l := math.Sqrt(gr[0]*gr[0]+gr[1]*gr[1]+gr[2]*gr[2]) + 1e-30
				P[q] = p
				N[q] = v3{-sign * gr[0] / l, -sign * gr[1] / l, -sign * gr[2] / l}
			}
		})
	}
	project(3)
	for r := 0; r < relax; r++ {
		sum := make([]v3, len(P))
		cnt := make([]float64, len(P))
		for t := 0; t < len(m.Idx); t += 3 {
			for e := 0; e < 3; e++ {
				a, b := m.Idx[t+e], m.Idx[t+(e+1)%3]
				for k := 0; k < 3; k++ {
					sum[a][k] += P[b][k]
					sum[b][k] += P[a][k]
				}
				cnt[a]++
				cnt[b]++
			}
		}
		for q := range P {
			if cnt[q] == 0 {
				continue
			}
			var d v3
			dn := 0.0
			for k := range d {
				d[k] = sum[q][k]/cnt[q] - P[q][k]
				dn += d[k] * N[q][k]
			}
			for k := range d {
				P[q][k] += .7 * (d[k] - dn*N[q][k])
			}
		}
		project(2)
	}
	const toAng = 1 / BohrPerAng
	m.Pos, m.Nor = make([]float32, 3*len(P)), make([]float32, 3*len(P))
	for q := range P {
		for k := 0; k < 3; k++ {
			m.Pos[3*q+k] = float32(P[q][k] * toAng)
			m.Nor[3*q+k] = float32(N[q][k])
		}
	}
	m.components()
	return m
}

func (m *Mesh) components() {
	n := len(m.Pos) / 3
	par := make([]int32, n)
	for i := range par {
		par[i] = int32(i)
	}
	var find func(int32) int32
	find = func(a int32) int32 {
		for par[a] != a {
			par[a] = par[par[a]]
			a = par[a]
		}
		return a
	}
	for t := 0; t < len(m.Idx); t += 3 {
		a := find(int32(m.Idx[t]))
		for e := 1; e < 3; e++ {
			par[find(int32(m.Idx[t+e]))] = a
		}
	}
	m.Comp = make([]uint16, n)
	ids := map[int32]uint16{}
	for i := range par {
		r := find(int32(i))
		if _, ok := ids[r]; !ok {
			ids[r] = uint16(len(ids))
		}
		m.Comp[i] = ids[r]
	}
	m.NComp = len(ids)
}

// HideInner removes closed pieces that lie entirely inside radius(Z) of one
// nucleus: the inner nodes of heavy atoms. It only changes what is drawn.
func (m *Mesh) HideInner(atoms []Atom, radius func(z int) float64) int {
	if m.NComp == 0 {
		return 0
	}
	inside := make([]map[int]bool, m.NComp)
	n := len(m.Pos) / 3
	for i := 0; i < n; i++ {
		c := m.Comp[i]
		cur := map[int]bool{}
		cand := inside[c]
		if cand == nil {
			cand = map[int]bool{}
			for a := range atoms {
				cand[a] = true
			}
		} else if len(cand) == 0 {
			continue
		}
		for a := range cand {
			r := radius(atoms[a].Z)
			d := 0.0
			for k := 0; k < 3; k++ {
				e := float64(m.Pos[3*i+k]) - atoms[a].PosAng[k]
				d += e * e
			}
			if d < r*r {
				cur[a] = true
			}
		}
		inside[c] = cur
	}
	drop := 0
	for _, s := range inside {
		if len(s) > 0 {
			drop++
		}
	}
	if drop == 0 || drop == m.NComp {
		return 0
	}
	keep := m.Idx[:0]
	for t := 0; t < len(m.Idx); t += 3 {
		if len(inside[m.Comp[m.Idx[t]]]) == 0 {
			keep = append(keep, m.Idx[t], m.Idx[t+1], m.Idx[t+2])
		}
	}
	m.Idx = keep
	return drop
}

// gridNormals takes the normals from the sampled field, for fields without an
// analytic gradient.
func gridNormals(g *Grid, P, N [][3]float64, sign float64) {
	at := func(i, j, k int) float64 {
		return float64(g.V[(min(max(i, 0), g.N[0]-1)*g.N[1]+min(max(j, 0), g.N[1]-1))*g.N[2]+min(max(k, 0), g.N[2]-1)])
	}
	for q, p := range P {
		var c [3]int
		for k := range c {
			c[k] = int(math.Round((p[k] - g.Origin[k]) / g.Step))
		}
		d := [3]float64{at(c[0]+1, c[1], c[2]) - at(c[0]-1, c[1], c[2]), at(c[0], c[1]+1, c[2]) - at(c[0], c[1]-1, c[2]), at(c[0], c[1], c[2]+1) - at(c[0], c[1], c[2]-1)}
		l := math.Sqrt(d[0]*d[0]+d[1]*d[1]+d[2]*d[2]) + 1e-30
		N[q] = [3]float64{-sign * d[0] / l, -sign * d[1] / l, -sign * d[2] / l}
	}
}

// Volume enclosed by the surface, in cubic angstrom.
func (m *Mesh) Volume() float64 {
	v := 0.0
	p := func(i uint32) (x, y, z float64) {
		return float64(m.Pos[3*i]), float64(m.Pos[3*i+1]), float64(m.Pos[3*i+2])
	}
	for t := 0; t < len(m.Idx); t += 3 {
		ax, ay, az := p(m.Idx[t])
		bx, by, bz := p(m.Idx[t+1])
		cx, cy, cz := p(m.Idx[t+2])
		v += (ax*(by*cz-bz*cy) - ay*(bx*cz-bz*cx) + az*(bx*cy-by*cx)) / 6
	}
	return math.Abs(v)
}
