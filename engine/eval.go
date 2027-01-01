package engine

import (
	"math"
	"runtime"
	"sort"
	"sync"
)

// a shell with its angular functions already contracted with one orbital
type active struct {
	c      [3]float64
	alpha  []float64
	coef   []float64
	poly   angular
	extent float64
}

// Orbital is one orbital ready to be evaluated anywhere in space.
type Orbital struct {
	basis *Basis
	sh    []active
}

// NewOrbital prepares the orbital whose AO coefficients are c.
func NewOrbital(b *Basis, c []float32) *Orbital {
	o := &Orbital{basis: b}
	for _, s := range b.shells {
		m, mx := map[[3]int]float64{}, 0.0
		for k, a := range s.ang {
			v := float64(c[s.first+k])
			mx = math.Max(mx, math.Abs(v))
			for _, t := range a {
				m[[3]int{t.i, t.j, t.k}] += t.c * v
			}
		}
		if mx < 1e-7 {
			continue
		}
		var p angular
		for e, v := range m {
			if v != 0 {
				p = append(p, term{v, e[0], e[1], e[2]})
			}
		}
		if len(p) == 0 {
			continue
		}
		// this orbital's own extent
		r := 0.5
		for ; r < s.extent; r += .25 {
			v := 0.0
			for q, a := range s.alpha {
				v += math.Abs(s.coef[q]) * math.Exp(-a*r*r)
			}
			if v*math.Pow(r, float64(s.l))*4*mx < 2e-7 {
				break
			}
		}
		o.sh = append(o.sh, active{b.Atoms[s.atom].Pos, s.alpha, s.coef, p, r})
	}
	return o
}

// At returns the amplitude and its exact gradient (bohr units).
func (o *Orbital) At(x, y, z float64) (v float64, g [3]float64) {
	var px, py, pz [6]float64
	for i := range o.sh {
		s := &o.sh[i]
		dx, dy, dz := x-s.c[0], y-s.c[1], z-s.c[2]
		r2 := dx*dx + dy*dy + dz*dz
		if r2 > s.extent*s.extent {
			continue
		}
		R, D := 0.0, 0.0
		for q, a := range s.alpha {
			e := s.coef[q] * math.Exp(-a*r2)
			R += e
			D -= 2 * a * e
		}
		px[0], py[0], pz[0] = 1, 1, 1
		for k := 1; k < 5; k++ {
			px[k], py[k], pz[k] = px[k-1]*dx, py[k-1]*dy, pz[k-1]*dz
		}
		A, gx, gy, gz := 0.0, 0.0, 0.0, 0.0
		for _, t := range s.poly {
			A += t.c * px[t.i] * py[t.j] * pz[t.k]
			if t.i > 0 {
				gx += t.c * float64(t.i) * px[t.i-1] * py[t.j] * pz[t.k]
			}
			if t.j > 0 {
				gy += t.c * float64(t.j) * px[t.i] * py[t.j-1] * pz[t.k]
			}
			if t.k > 0 {
				gz += t.c * float64(t.k) * px[t.i] * py[t.j] * pz[t.k-1]
			}
		}
		v += A * R
		g[0] += gx*R + A*D*dx
		g[1] += gy*R + A*D*dy
		g[2] += gz*R + A*D*dz
	}
	return
}

// Grid is a regular box of amplitudes, z fastest.
type Grid struct {
	Origin [3]float64
	Step   float64
	N      [3]int
	V      []float32
}

// workers leaves two processors to the window and to the graphics driver: the interface stays fluid while surfaces are computed.
func workers() int {
	n := runtime.NumCPU()
	if n > 4 {
		n -= 2
	} else if n > 2 {
		n--
	}
	return n
}

func parallel(n int, f func(i int)) {
	w := workers()
	var wg sync.WaitGroup
	ch := make(chan int, n)
	for i := 0; i < n; i++ {
		ch <- i
	}
	close(ch)
	for k := 0; k < w; k++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range ch {
				f(i)
			}
		}()
	}
	wg.Wait()
}

// EvalGrid fills a box; the exponentials are separable on a regular grid, which
// makes this exact and fast.
func (o *Orbital) EvalGrid(lo, hi [3]float64, step float64) *Grid {
	g := &Grid{Origin: lo, Step: step}
	for k := range g.N {
		g.N[k] = int(math.Ceil((hi[k]-lo[k])/step)) + 1
	}
	nx, ny, nz := g.N[0], g.N[1], g.N[2]
	g.V = make([]float32, nx*ny*nz)
	type tab struct {
		ex, ey, ez [][]float64
		i0, i1     [3]int
	}
	tabs := make([]tab, len(o.sh))
	parallel(len(o.sh), func(s int) {
		sh, t := &o.sh[s], &tabs[s]
		for k := 0; k < 3; k++ {
			t.i0[k] = max(0, int(math.Ceil((sh.c[k]-sh.extent-lo[k])/step)))
			t.i1[k] = min(g.N[k]-1, int(math.Floor((sh.c[k]+sh.extent-lo[k])/step)))
			tb := make([][]float64, len(sh.alpha))
			for q, a := range sh.alpha {
				tb[q] = make([]float64, g.N[k])
				for i := t.i0[k]; i <= t.i1[k]; i++ {
					d := lo[k] + float64(i)*step - sh.c[k]
					tb[q][i] = math.Exp(-a * d * d)
				}
			}
			switch k {
			case 0:
				t.ex = tb
			case 1:
				t.ey = tb
			default:
				t.ez = tb
			}
		}
	})
	parallel(nx, func(ix int) {
		slab := make([]float64, ny*nz)
		rad := make([]float64, nz)
		for s := range o.sh {
			sh, t := &o.sh[s], &tabs[s]
			if ix < t.i0[0] || ix > t.i1[0] {
				continue
			}
			dx := lo[0] + float64(ix)*step - sh.c[0]
			for iy := t.i0[1]; iy <= t.i1[1]; iy++ {
				dy := lo[1] + float64(iy)*step - sh.c[1]
				h2 := sh.extent*sh.extent - dx*dx - dy*dy
				if h2 <= 0 {
					continue
				}
				h := math.Sqrt(h2)
				k0 := max(t.i0[2], int(math.Ceil((sh.c[2]-h-lo[2])/step)))
				k1 := min(t.i1[2], int(math.Floor((sh.c[2]+h-lo[2])/step)))
				if k1 < k0 {
					continue
				}
				r := rad[k0 : k1+1]
				clear(r)
				any := false
				for q := range sh.alpha {
					f := sh.coef[q] * t.ex[q][ix] * t.ey[q][iy]
					if math.Abs(f) < 1e-10 {
						continue
					}
					any = true
					ez := t.ez[q][k0 : k1+1]
					for i := range r {
						r[i] += f * ez[i]
					}
				}
				if !any {
					continue
				}
				var zc [5]float64
				for _, m := range sh.poly {
					zc[m.k] += m.c * ipow(dx, m.i) * ipow(dy, m.j)
				}
				row := slab[iy*nz+k0 : iy*nz+k1+1]
				z := lo[2] + float64(k0)*step - sh.c[2]
				for i := range r {
					row[i] += r[i] * (zc[0] + z*(zc[1]+z*(zc[2]+z*(zc[3]+z*zc[4]))))
					z += step
				}
			}
		}
		out := g.V[ix*ny*nz : (ix+1)*ny*nz]
		for i, v := range slab {
			out[i] = float32(v)
		}
	})
	return g
}

func ipow(x float64, n int) float64 {
	r := 1.0
	for ; n > 0; n-- {
		r *= x
	}
	return r
}

// Bounds returns the box that contains every point where |amplitude| > level.
func (o *Orbital) Bounds(level float64) (lo, hi [3]float64, ok bool) {
	const st, pad = 0.55, 9.0
	a, b := [3]float64{1e9, 1e9, 1e9}, [3]float64{-1e9, -1e9, -1e9}
	for _, at := range o.basis.Atoms {
		for k := 0; k < 3; k++ {
			a[k], b[k] = math.Min(a[k], at.Pos[k]-pad), math.Max(b[k], at.Pos[k]+pad)
		}
	}
	g := o.EvalGrid(a, b, st)
	lo, hi = [3]float64{1e9, 1e9, 1e9}, [3]float64{-1e9, -1e9, -1e9}
	for i := 0; i < g.N[0]; i++ {
		for j := 0; j < g.N[1]; j++ {
			for k := 0; k < g.N[2]; k++ {
				if v := g.V[(i*g.N[1]+j)*g.N[2]+k]; float64(max(v, -v)) > level {
					ok = true
					p := [3]float64{a[0] + st*float64(i), a[1] + st*float64(j), a[2] + st*float64(k)}
					for q := range p {
						lo[q], hi[q] = math.Min(lo[q], p[q]), math.Max(hi[q], p[q])
					}
				}
			}
		}
	}
	return
}

// IsoForFraction returns the isovalue whose surface encloses the given fraction
// of the orbital's own density.
func (o *Orbital) IsoForFraction(f float64) float64 {
	lo, hi, ok := o.Bounds(0.003)
	if !ok {
		return 0
	}
	for k := range lo {
		lo[k] -= 1
		hi[k] += 1
	}
	g := o.EvalGrid(lo, hi, 0.24)
	d := make([]float64, 0, len(g.V))
	for _, v := range g.V {
		if v2 := float64(v) * float64(v); v2 > 1e-9 {
			d = append(d, v2)
		}
	}
	sort.Sort(sort.Reverse(sort.Float64Slice(d)))
	// the orbital is normalised: total density is 1
	dv, s := g.Step*g.Step*g.Step, 0.0
	for _, v := range d {
		s += v * dv
		if s >= f {
			return math.Sqrt(v)
		}
	}
	if len(d) == 0 {
		return 0
	}
	return math.Sqrt(d[len(d)-1])
}
