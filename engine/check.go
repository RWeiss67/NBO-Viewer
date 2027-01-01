package engine

import (
	"bufio"
	"errors"
	"math"
	"os"
	"strings"
)

// exact 1-D overlap of x^i e^{-a(x-A)^2} and x^j e^{-b(x-B)^2}
func s1d(i, j int, a, b, A, B float64) float64 {
	p := a + b
	P := (a*A + b*B) / p
	bin := func(n, k int) float64 {
		r := 1.0
		for q := 1; q <= k; q++ {
			r = r * float64(n-k+q) / float64(q)
		}
		return r
	}
	s := 0.0
	for u := 0; u <= i; u++ {
		for v := 0; v <= j; v++ {
			if (u+v)%2 == 1 {
				continue
			}
			df := 1.0
			for k := u + v - 1; k > 1; k -= 2 {
				df *= float64(k)
			}
			s += bin(i, u) * bin(j, v) * math.Pow(P-A, float64(i-u)) * math.Pow(P-B, float64(j-v)) * df / math.Pow(2*p, float64(u+v)/2)
		}
	}
	return s * math.Sqrt(math.Pi/p) * math.Exp(-a*b/p*(A-B)*(A-B))
}

// OverlapMatrix is the analytic overlap of the basis functions.
func OverlapMatrix(b *Basis) []float64 {
	S := make([]float64, b.N*b.N)
	for _, s := range b.shells {
		for _, t := range b.shells {
			if t.first < s.first {
				continue
			}
			A, B := b.Atoms[s.atom].Pos, b.Atoms[t.atom].Pos
			for x, ax := range s.ang {
				for y, ay := range t.ang {
					v := 0.0
					for p, a := range s.alpha {
						for q, bb := range t.alpha {
							w := 0.0
							for _, m := range ax {
								for _, n := range ay {
									w += m.c * n.c * s1d(m.i, n.i, a, bb, A[0], B[0]) * s1d(m.j, n.j, a, bb, A[1], B[1]) * s1d(m.k, n.k, a, bb, A[2], B[2])
								}
							}
							v += s.coef[p] * t.coef[q] * w
						}
					}
					i, j := s.first+x, t.first+y
					S[i*b.N+j], S[j*b.N+i] = v, v
				}
			}
		}
	}
	return S
}

// CheckArchive compares the overlap matrix with the one NBO read (FILE.47): it
// proves that every basis function is placed, normalised and signed correctly.
func CheckArchive(b *Basis, path string) (worst float64, err error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	S := OverlapMatrix(b)
	r := bufio.NewReaderSize(f, 1<<20)
	in, i, j := false, 0, 0
	for {
		l, e := r.ReadString('\n')
		if strings.Contains(l, "$OVERLAP") {
			in = true
		} else if in {
			if strings.Contains(l, "$END") {
				break
			}
			for _, x := range strings.Fields(l) {
				v, e := atof(x)
				if e != nil || j >= b.N {
					return 0, errors.New("unexpected overlap matrix in " + path)
				}
				worst = math.Max(worst, math.Abs(S[i*b.N+j]-v))
				if i++; i > j {
					i, j = 0, j+1
				}
			}
		}
		if e != nil {
			break
		}
	}
	if j != b.N {
		return 0, errors.New("incomplete overlap matrix in " + path)
	}
	return worst, nil
}

// CheckNorms returns the worst |<i|i>-1| and |<i|j>| over the first n orbitals.
func CheckNorms(b *Basis, S []float64, o *OrbitalSet, n int) (diag, off float64) {
	if o.Beta > 0 && o.Beta < o.NOrb { // each spin by itself: α and β orbitals are not orthogonal
		x, y := *o, *o
		x.NOrb, x.Beta = o.Beta, 0
		y.NOrb, y.Beta, y.C = o.NOrb-o.Beta, 0, o.C[o.Beta*b.N:]
		d1, f1 := CheckNorms(b, S, &x, n)
		d2, f2 := CheckNorms(b, S, &y, n)
		return math.Max(d1, d2), math.Max(f1, f2)
	}
	n = min(n, o.NOrb)
	t := make([]float64, n*b.N)
	parallel(n, func(i int) {
		r := o.Row(i)
		for a, c := range r {
			if c != 0 {
				for q := 0; q < b.N; q++ {
					t[i*b.N+q] += float64(c) * S[a*b.N+q]
				}
			}
		}
	})
	for i := 0; i < n; i++ {
		for j := 0; j <= i; j++ {
			v := 0.0
			for q, c := range o.Row(j) {
				v += t[i*b.N+q] * float64(c)
			}
			if i == j {
				diag = math.Max(diag, math.Abs(v-1))
			} else {
				off = math.Max(off, math.Abs(v))
			}
		}
	}
	return
}
