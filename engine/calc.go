package engine

import (
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
)

// Families lists the NBO plot files in the order NBO writes them.
var Families = []struct{ Kind, Ext, Name string }{
	{"PNBO", "36", "Pre-orthogonal natural bond orbitals"}, {"NBO", "37", "Natural bond orbitals"},
	{"NLMO", "39", "Natural localized molecular orbitals"}, {"PNLMO", "38", "Pre-orthogonal NLMOs"},
	{"NHO", "35", "Natural hybrid orbitals"}, {"PNHO", "34", "Pre-orthogonal hybrids"},
	{"NAO", "33", "Natural atomic orbitals"}, {"PNAO", "32", "Pre-orthogonal NAOs"}, {"MO", "40", "Canonical molecular orbitals"}, {"NO", "41", "Natural orbitals"},
}

// Link is a drawn connection between two atoms.
type Link struct {
	A     int     `json:"a"` // 0-based
	B     int     `json:"b"`
	Order int     `json:"order"`
	Weak  bool    `json:"weak,omitempty"`
	W     float64 `json:"w,omitempty"` // Wiberg index
}

// Calc is an opened calculation.
type Calc struct {
	Path, Dir, Title string
	Files            map[string]string // kind -> path, plus "31", "46", "out", "molden"
	Basis            *Basis
	Report           *Report
	Labels           map[string][]string
	MOEnergy         []float64
	MOOcc            []float64
	Links            []Link
	Notes            []string

	mu   sync.Mutex
	sets map[string]*OrbitalSet
	orbs map[string]*Orbital
	grid map[string]*cached
	seq  int
}
type cached struct {
	g    *Grid
	low  float64
	used int
}

func exists(p string) bool { s, e := os.Stat(p); return e == nil && !s.IsDir() }

// Locate finds the files that belong together, starting from any one of them or
// from their folder.
func Locate(path string) (dir, stem string, files map[string]string, err error) {
	st, err := os.Stat(path)
	if err != nil {
		return "", "", nil, err
	}
	files = map[string]string{}
	dir = path
	pick := ""
	if !st.IsDir() {
		dir, pick = filepath.Dir(path), filepath.Base(path)
	}
	ents, err := os.ReadDir(dir)
	if err != nil {
		return "", "", nil, err
	}
	var names []string
	for _, e := range ents {
		if !e.IsDir() {
			names = append(names, e.Name())
		}
	}
	// candidate stems that own a .31
	var stems []string
	for _, n := range names {
		if strings.HasSuffix(n, ".31") {
			stems = append(stems, strings.TrimSuffix(n, ".31"))
		}
	}
	base := pick
	first := ""
	if pick == "" && len(stems) == 1 { // a folder: the output named like the plot files comes first
		first = stems[0]
	}
	for _, x := range []string{".molden.input", ".molden", ".gbw", filepath.Ext(pick)} {
		if x != "" && strings.HasSuffix(strings.ToLower(pick), x) {
			base = pick[:len(pick)-len(x)]
			break
		}
	}
	for _, s := range stems {
		if stem == "" || strings.EqualFold(s, base) {
			stem = s
		}
	}
	if stem != "" {
		files["31"] = filepath.Join(dir, stem+".31")
		for _, f := range Families {
			if p := filepath.Join(dir, stem+"."+f.Ext); exists(p) && !isDensity(p) {
				files[f.Kind] = p
			}
		}
		if p := filepath.Join(dir, stem+".46"); exists(p) {
			files["46"] = p
		}
	}
	// text output: the picked file, else the biggest .out/.log/.nbo that holds an NBO run
	if e := strings.ToLower(filepath.Ext(pick)); e == ".out" || e == ".log" || e == ".nbo" {
		files["out"] = filepath.Join(dir, pick)
	} else {
		type c struct {
			p string
			s int64
		}
		var cs []c
		for _, n := range names {
			if e := strings.ToLower(filepath.Ext(n)); (e == ".out" || e == ".log" || e == ".nbo") && !reAtomJob.MatchString(n) {
				if i, e := os.Stat(filepath.Join(dir, n)); e == nil {
					b := i.Size()
					if s := strings.TrimSuffix(n, filepath.Ext(n)); base != "" && strings.EqualFold(s, base) || strings.EqualFold(s, first) {
						b += 1 << 50
					}
					cs = append(cs, c{filepath.Join(dir, n), b})
				}
			}
		}
		sort.Slice(cs, func(i, j int) bool { return cs[i].s > cs[j].s })
		if len(cs) > 0 {
			files["out"] = cs[0].p
		}
	}
	if l := strings.ToLower(pick); strings.HasSuffix(l, ".molden") || strings.HasSuffix(l, ".molden.input") {
		files["molden"] = filepath.Join(dir, pick)
	} else {
		for _, n := range names {
			if strings.HasSuffix(strings.ToLower(n), ".molden.input") {
				files["molden"] = filepath.Join(dir, n)
			}
		}
		if files["molden"] == "" && stem == "" {
			for _, n := range names {
				if strings.HasSuffix(strings.ToLower(n), ".molden") {
					files["molden"] = filepath.Join(dir, n)
				}
			}
		}
	}
	// the wavefunction of ORCA: the one named like the rest, else the largest
	if out := files["out"]; out != "" && stem != "" || base == "" {
		base = strings.TrimSuffix(filepath.Base(out), filepath.Ext(out))
	}
	size := int64(0)
	for _, n := range names {
		if !strings.HasSuffix(strings.ToLower(n), ".gbw") || reAtomJob.MatchString(n) {
			continue
		}
		p := filepath.Join(dir, n)
		if strings.EqualFold(n[:len(n)-4], base) {
			files["gbw"] = p
			break
		}
		if i, e := os.Stat(p); pick == "" && e == nil && i.Size() > size {
			files["gbw"], size = p, i.Size()
		}
	}
	return
}

// ORCA computes isolated atoms on the side: name_atom52.gbw, name_atom52.out
var reAtomJob = regexp.MustCompile(`_atom\d+\.\w+$`)

// isDensity: NBO 3.1 and 5 write the density matrix, not the natural orbitals, in FILE.41.
func isDensity(p string) bool {
	f, err := os.Open(p)
	if err != nil {
		return false
	}
	defer f.Close()
	b := make([]byte, 400)
	n, _ := f.Read(b)
	return strings.Contains(strings.ToLower(string(b[:n])), "density matrix")
}

// Open reads a calculation. Orbital files are only read when they are used.
func Open(path string) (*Calc, error) {
	dir, stem, files, err := Locate(path)
	if err != nil {
		return nil, err
	}
	c := &Calc{Path: path, Dir: dir, Files: files, sets: map[string]*OrbitalSet{}, orbs: map[string]*Orbital{}, grid: map[string]*cached{}, Notes: []string{}}
	low := strings.ToLower(path)
	wantMolden := strings.HasSuffix(low, ".molden") || strings.HasSuffix(low, ".molden.input")
	switch {
	case files["31"] != "":
		if c.Basis, err = ReadBasis(files["31"]); err != nil {
			return nil, err
		}
		if c.Basis.lost {
			if err = c.Basis.restore(files["out"]); err != nil {
				return nil, err
			}
		}
	case HasOrbitals(files["gbw"]) || files["molden"] != "":
		p := files["gbw"]
		if wantMolden || !HasOrbitals(p) {
			p = files["molden"]
		}
		b, o, en, e := readMO(p)
		if e != nil {
			return nil, e
		}
		c.Basis, c.sets["MO"], c.MOEnergy, c.MOOcc = b, o, en, o.Occ
		files["MO"] = p
		c.Notes = append(c.Notes, fmt.Sprintf("Molecular orbitals read from %s. There are no NBO plot files (.31 to .46) here: natural bond orbitals need them.", filepath.Base(p)))
	case files["gbw"] != "":
		return nil, fmt.Errorf("%s holds no orbitals, as after an xTB calculation, and there are no NBO plot files next to it", filepath.Base(files["gbw"]))
	case files["out"] != "":
		return nil, fmt.Errorf("no NBO plot files next to %s. Keep the files .31 to .46 of the calculation in the same folder", filepath.Base(files["out"]))
	default:
		return nil, errors.New("no NBO plot file (FILE.31) no .gbw and no Molden file here. Choose the output of ORCA or Gaussian, a FILE.31, a .gbw or a .molden.input")
	}
	if files["31"] != "" {
		any := false
		for _, f := range Families {
			any = any || files[f.Kind] != ""
		}
		// the orbitals of ORCA itself rather than the copy NBO made of them
		for _, k := range []string{"gbw", "molden"} {
			if p := files[k]; p != "" && (k == "gbw" && HasOrbitals(p) || k == "molden" && files["MO"] == "") && c.fromORCA(p) == nil {
				files["MO"], any = p, true
				break
			}
		}
		if !any {
			return nil, fmt.Errorf("found %s but none of the orbital files %s.32 to %s.41", filepath.Base(files["31"]), stem, stem)
		}
	}
	if p := files["46"]; p != "" {
		if c.Labels, err = ReadLabels(p); err != nil {
			c.Notes = append(c.Notes, "FILE.46: "+err.Error())
		}
	}
	if p := files["out"]; p != "" {
		r, e := ReadReport(p)
		if e != nil {
			if files["31"] != "" {
				c.Notes = append(c.Notes, e.Error())
			}
		} else {
			c.Report = r
			c.Notes = append(c.Notes, r.Notes...)
			if len(r.NPA) == len(c.Basis.Atoms) {
				for i := range r.NPA {
					q := r.NPA[i].Q
					c.Basis.Atoms[i].Charge = &q
				}
			} else if len(r.NPA) > 0 {
				c.Notes = append(c.Notes, fmt.Sprintf("%s lists %d atoms, the plot files %d: the output belongs to another calculation, its tables are ignored.", filepath.Base(p), len(r.NPA), len(c.Basis.Atoms)))
				c.Report = nil
			}
		}
		if c.MOEnergy == nil {
			c.MOEnergy, c.MOOcc = OrbitalEnergies(p)
		}
		if c.Labels["NAO"] == nil && c.Report != nil {
			if n := naoNames(p); len(n) > 0 {
				if c.Labels == nil {
					c.Labels = map[string][]string{}
				}
				c.Labels["NAO"] = n
			}
		}
	}
	c.Title = strings.TrimSpace(strings.TrimPrefix(c.Basis.Title, "ORCA Job:"))
	if c.Title == "" {
		c.Title = filepath.Base(dir)
	}
	c.link()
	return c, nil
}

// OrbitalEnergies reads the last table of orbital energies of an ORCA or Gaussian output.
func OrbitalEnergies(p string) (en, occ []float64) {
	raw, err := os.ReadFile(p)
	if err != nil {
		return
	}
	s := string(raw)
	i := strings.LastIndex(s, "\nORBITAL ENERGIES")
	if i < 0 {
		return gaussianEnergies(raw)
	}
	for n, l := range strings.Split(s[i+1:], "\n") {
		f := strings.Fields(l)
		if len(f) == 4 {
			k, e := strconv.Atoi(f[0])
			if e == nil && k == len(en) {
				occ, en = append(occ, num(f[1])), append(en, num(f[2]))
				continue
			}
		}
		if len(en) > 0 || n > 12 {
			break
		}
	}
	return
}

var covalent = map[int]float64{1: .31, 2: .28, 3: 1.28, 4: .96, 5: .84, 6: .76, 7: .71, 8: .66, 9: .57, 10: .58, 11: 1.66, 12: 1.41, 13: 1.21, 14: 1.11, 15: 1.07, 16: 1.05, 17: 1.02, 18: 1.06, 19: 2.03, 20: 1.76, 21: 1.7, 22: 1.6, 23: 1.53, 24: 1.39, 25: 1.39, 26: 1.32, 27: 1.26, 28: 1.24, 29: 1.32, 30: 1.22, 31: 1.22, 32: 1.2, 33: 1.19, 34: 1.2, 35: 1.2, 36: 1.16, 42: 1.54, 44: 1.46, 45: 1.42, 46: 1.39, 47: 1.45, 48: 1.44, 49: 1.42, 50: 1.39, 51: 1.39, 52: 1.38, 53: 1.39, 54: 1.4, 74: 1.62, 75: 1.51, 76: 1.44, 77: 1.41, 78: 1.36, 79: 1.36, 80: 1.32, 81: 1.45, 82: 1.46, 83: 1.48}

func cov(z int) float64 {
	if r, ok := covalent[z]; ok {
		return r
	}
	return 1.5
}

// link combines three sources: the bonds of the NBO Lewis structure (with their
// multiplicity), covalent distances, and weak contacts seen by the Wiberg index.
func (c *Calc) link() {
	type k [2]int
	key := func(a, b int) k {
		if a > b {
			a, b = b, a
		}
		return k{a, b}
	}
	m := map[k]*Link{}
	at := c.Basis.Atoms
	dist := func(a, b int) float64 {
		s := 0.0
		for q := 0; q < 3; q++ {
			d := at[a].PosAng[q] - at[b].PosAng[q]
			s += d * d
		}
		return math.Sqrt(s)
	}
	tol := 1.15 // without NBO's bonds, only clear covalent distances count
	if c.Report != nil {
		tol = 1.22
	}
	for a := range at {
		for b := a + 1; b < len(at); b++ {
			if d := dist(a, b); d < tol*(cov(at[a].Z)+cov(at[b].Z)) && d > .4 && !(at[a].Z == 1 && at[b].Z == 1 && d > .9) {
				m[key(a, b)] = &Link{A: a, B: b, Order: 1}
			}
		}
	}
	if r := c.Report; r != nil {
		// an open shell has one set of bonds for each spin, not always the same: the order is their mean,
		// rounded down, so that a double bond is drawn only where both spins have it
		n, half := map[k]int{}, map[k]int{}
		for _, o := range r.NBOs {
			if o.Type == "BD" && len(o.Atoms) == 2 {
				q := key(o.Atoms[0]-1, o.Atoms[1]-1)
				if o.Spin == "" {
					half[q]++
				}
				half[q]++
			}
		}
		for q, v := range half {
			n[q] = max(1, v/2)
		}
		for q, v := range n {
			if l := m[q]; l != nil {
				l.Order = min(v, 3)
			} else {
				m[q] = &Link{A: q[0], B: q[1], Order: min(v, 3)}
			}
		}
		for _, w := range r.Wiberg {
			q := key(w.A-1, w.B-1)
			if l := m[q]; l != nil {
				l.W = w.W
			}
		}
		// close, but NBO sees no bond there: a contact
		if len(n) > 0 {
			for q, l := range m {
				if n[q] == 0 && l.W < .5 {
					l.Weak = true
				}
			}
		}
		// contacts between separate molecules
		var pairs [][2]int
		for q, l := range m {
			if !l.Weak {
				pairs = append(pairs, q)
			}
		}
		frag := make([]int, len(at))
		for i, f := range Fragments(at, pairs) {
			for _, a := range f {
				frag[a] = i
			}
		}
		for _, w := range r.Wiberg {
			a, b := w.A-1, w.B-1
			if m[key(a, b)] == nil && frag[a] != frag[b] && w.W >= .015 && dist(a, b) < .92*(vdw(at[a].Z)+vdw(at[b].Z))/BohrPerAng {
				m[key(a, b)] = &Link{A: a, B: b, Order: 1, Weak: true, W: w.W}
			}
		}
	}
	for _, l := range m {
		c.Links = append(c.Links, *l)
	}
	sort.Slice(c.Links, func(i, j int) bool {
		return c.Links[i].A*10000+c.Links[i].B < c.Links[j].A*10000+c.Links[j].B
	})
}

// Set returns an orbital family, reading its file on first use.
func (c *Calc) Set(kind string) (*OrbitalSet, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if s := c.sets[kind]; s != nil {
		return s, nil
	}
	p := c.Files[kind]
	if p == "" {
		return nil, fmt.Errorf("this calculation has no %s file", kind)
	}
	var s *OrbitalSet
	var err error
	if x := strings.ToLower(p); kind == "MO" && (strings.HasSuffix(x, ".gbw") || strings.HasSuffix(x, ".molden") || strings.HasSuffix(x, ".molden.input")) {
		if err = c.fromORCA(p); err == nil {
			s = c.sets["MO"]
		}
	} else {
		s, err = ReadOrbitals(p, kind, c.Basis.N)
	}
	if err != nil {
		return nil, err
	}
	big := 0
	for k, v := range c.sets {
		big += len(v.C)
		if big > 60e6 { // keep memory bounded on large molecules
			delete(c.sets, k)
		}
	}
	c.sets[kind] = s
	return s, nil
}

// Orbital returns orbital i (1-based) of a family.
func (c *Calc) Orbital(kind string, i int) (*Orbital, error) {
	s, err := c.Set(kind)
	if err != nil {
		return nil, err
	}
	if i < 1 || i > s.NOrb {
		return nil, fmt.Errorf("%s %d does not exist: the file holds %d orbitals", kind, i, s.NOrb)
	}
	key := kind + strconv.Itoa(i)
	c.mu.Lock()
	defer c.mu.Unlock()
	if o := c.orbs[key]; o != nil {
		return o, nil
	}
	o := NewOrbital(c.Basis, s.Row(i-1))
	if len(c.orbs) > 200 {
		clear(c.orbs)
	}
	c.orbs[key] = o
	return o, nil
}

// SurfaceOf returns both phases of an orbital. The amplitudes are cached, so
// that moving the isovalue only re-extracts the surface.
func (c *Calc) SurfaceOf(kind string, i int, iso float64, step float64, inner bool) (pos, neg *Mesh, hidden int, err error) {
	o, err := c.Orbital(kind, i)
	if err != nil {
		return
	}
	key := fmt.Sprintf("%s%d/%.3f", kind, i, step)
	c.mu.Lock()
	g := c.grid[key]
	c.mu.Unlock()
	if g == nil || iso < g.low {
		low := iso * .55
		lo, hi, ok := o.Bounds(low * .8)
		if !ok {
			return &Mesh{}, &Mesh{}, 0, nil
		}
		st, mx := step, 0.0
		for k := range lo {
			lo[k] -= .9
			hi[k] += .9
			mx = math.Max(mx, hi[k]-lo[k])
		}
		if mx/st > 230 {
			st = mx / 230
		}
		g = &cached{g: o.EvalGrid(lo, hi, st), low: low}
		c.mu.Lock()
		c.grid[key] = g
		if len(c.grid) > 16 {
			old, ok := "", 1<<60
			for k, v := range c.grid {
				if v.used < ok && k != key {
					old, ok = k, v.used
				}
			}
			delete(c.grid, old)
		}
		c.mu.Unlock()
	}
	c.mu.Lock()
	c.seq++
	g.used = c.seq
	c.mu.Unlock()
	relax := 2
	if step > .3 {
		relax = 4
	}
	pos = Surface(g.g, o.At, iso, 1, relax)
	neg = Surface(g.g, o.At, iso, -1, relax)
	if !inner {
		r := func(z int) float64 { return math.Min(.62, .3+.45*cov(z)*.8) }
		hidden = pos.HideInner(c.Basis.Atoms, r) + neg.HideInner(c.Basis.Atoms, r)
	}
	return
}

// Cube writes an orbital as a Gaussian cube file.
func (c *Calc) Cube(kind string, i int, step float64) ([]byte, error) {
	o, err := c.Orbital(kind, i)
	if err != nil {
		return nil, err
	}
	lo, hi, ok := o.Bounds(.004)
	if !ok {
		return nil, errors.New("this orbital is zero everywhere")
	}
	for _, a := range c.Basis.Atoms {
		for k := range lo {
			lo[k], hi[k] = math.Min(lo[k], a.Pos[k]-3), math.Max(hi[k], a.Pos[k]+3)
		}
	}
	g := o.EvalGrid(lo, hi, step)
	var b strings.Builder
	fmt.Fprintf(&b, "%s %s %d\nNBO Viewer, exact amplitudes\n%5d%12.6f%12.6f%12.6f\n", c.Title, kind, i, len(c.Basis.Atoms), lo[0], lo[1], lo[2])
	for k := 0; k < 3; k++ {
		v := [3]float64{}
		v[k] = g.Step
		fmt.Fprintf(&b, "%5d%12.6f%12.6f%12.6f\n", g.N[k], v[0], v[1], v[2])
	}
	for _, a := range c.Basis.Atoms {
		fmt.Fprintf(&b, "%5d%12.6f%12.6f%12.6f%12.6f\n", a.Z, float64(a.Z), a.Pos[0], a.Pos[1], a.Pos[2])
	}
	for q, v := range g.V {
		fmt.Fprintf(&b, " %12.5E", v)
		if z := q % g.N[2]; z%6 == 5 || z == g.N[2]-1 {
			b.WriteByte('\n')
		}
	}
	return []byte(b.String()), nil
}

// OrbitalInfo is what the interface lists.
type OrbitalInfo struct {
	I     int      `json:"i"`
	N     int      `json:"n,omitempty"` // its number among the orbitals of its spin, open shells only
	Name  string   `json:"name"`
	Type  string   `json:"type,omitempty"`
	Atoms []int    `json:"atoms,omitempty"`
	Occ   *float64 `json:"occ,omitempty"`
	E     *float64 `json:"e,omitempty"`
	Unit  int      `json:"unit,omitempty"`
	Hyb   []Hybrid `json:"hyb,omitempty"`
	Spin  string   `json:"spin,omitempty"`
}

var reLab = regexp.MustCompile(`([A-Z][a-z]?)\s*(\d+)\s*\(\s*([^)]*?)\s*\)`)

// List names the orbitals of a family.
func (c *Calc) List(kind string) ([]OrbitalInfo, error) {
	s, err := c.Set(kind)
	if err != nil {
		return nil, err
	}
	if kind != "MO" && kind != "NO" { // a plot file cut at the end of an orbital still reads: the other families betray it
		for _, f := range Families[:8] {
			if f.Kind == kind || c.Files[f.Kind] == "" {
				continue
			}
			if o, e := c.Set(f.Kind); e == nil && o.NOrb > s.NOrb {
				return nil, fmt.Errorf("%s holds %d orbitals where %s holds %d: the file is incomplete, run NBO again", filepath.Base(c.Files[kind]), s.NOrb, filepath.Base(c.Files[f.Kind]), o.NOrb)
			}
		}
	}
	out := make([]OrbitalInfo, s.NOrb)
	for i := range out {
		out[i] = OrbitalInfo{I: i + 1, Name: fmt.Sprintf("%s %d", kind, i+1)}
		if s.Beta > 0 && s.Beta < s.NOrb { // α, then β
			out[i].Spin, out[i].N = "α", i+1
			if i >= s.Beta {
				out[i].Spin, out[i].N = "β", i-s.Beta+1
			}
			out[i].Name = fmt.Sprintf("%s %d", kind, out[i].N)
		}
		if i < len(s.Occ) {
			v := s.Occ[i]
			out[i].Occ = &v
		}
	}
	sym := func(a []int) string {
		var p []string
		for _, x := range a {
			if x >= 1 && x <= len(c.Basis.Atoms) {
				p = append(p, fmt.Sprintf("%s%d", c.Basis.Atoms[x-1].Symbol, x))
			}
		}
		return strings.Join(p, "–")
	}
	switch kind {
	case "NBO", "PNBO", "NLMO", "PNLMO":
		if c.Report != nil && len(c.Report.NBOs) > 0 {
			for _, n := range c.Report.NBOs {
				i := n.I - 1
				if n.Spin == "β" {
					i += s.Beta
				}
				if i < 0 || i >= len(out) {
					continue
				}
				e := n.Occ
				out[i].Type, out[i].Atoms, out[i].E, out[i].Unit, out[i].Spin = n.Type, n.Atoms, n.E, n.Unit, n.Spin
				out[i].Name = fmt.Sprintf("%s(%d) %s", n.Type, n.Kind, sym(n.Atoms))
				if kind == "NBO" || kind == "PNBO" {
					out[i].Occ, out[i].Hyb = &e, n.Hybrids
				} else if kind == "PNLMO" {
					out[i].Occ = nil
				}
				if kind == "NLMO" || kind == "PNLMO" {
					out[i].E = nil
				}
			}
			return out, nil
		}
		lab := c.Labels["NBO"]
		for i := range out {
			if i < len(lab) {
				out[i].Name, out[i].Type, out[i].Atoms = nboLabel(lab[i])
			}
		}
	case "NHO", "PNHO", "NAO", "PNAO":
		lab := c.Labels[strings.TrimPrefix(kind, "P")]
		for i := range out {
			if i < len(lab) {
				out[i].Name = strings.Join(strings.Fields(lab[i]), " ")
				if m := reLab.FindStringSubmatch(lab[i]); m != nil {
					n, _ := strconv.Atoi(m[2])
					out[i].Atoms = []int{n}
					out[i].Name = m[1] + m[2] + " " + m[3]
				}
			}
		}
	case "MO":
		// one set of names for a closed shell; for an open shell the α and β orbitals are
		// numbered and named apart, each with its own highest occupied orbital
		sets := [][2]int{{0, len(out)}}
		if s.Beta > 0 && s.Beta < len(out) {
			sets = [][2]int{{0, s.Beta}, {s.Beta, len(out)}}
		}
		for k, r := range sets {
			spin := ""
			if len(sets) > 1 {
				spin = []string{"α", "β"}[k]
			}
			homo := -1
			for i := r[0]; i < r[1]; i++ {
				if i < len(c.MOEnergy) {
					e := c.MOEnergy[i]
					out[i].E = &e
				}
				if i < len(c.MOOcc) {
					o := c.MOOcc[i]
					out[i].Occ = &o
					if o > .5 {
						homo = i
					}
				}
				if spin != "" {
					out[i].Spin, out[i].Name = spin, fmt.Sprintf("MO %d%s", i-r[0]+1, spin)
				}
			}
			if homo < 0 {
				continue
			}
			for i := r[0]; i < r[1]; i++ {
				tag := ""
				switch d := i - homo; {
				case d == 0:
					tag = "HOMO"
				case d == 1:
					tag = "LUMO"
				case d < 0 && d >= -9:
					tag = fmt.Sprintf("HOMO−%d", -d)
				case d > 1 && d <= 10:
					tag = fmt.Sprintf("LUMO+%d", d-1)
				}
				if tag != "" {
					out[i].Name += " · " + tag
					if spin != "" {
						out[i].Name += " " + spin
					}
				}
			}
		}
	}
	return out, nil
}

var reBond = regexp.MustCompile(`^([A-Z][a-z]?)\s*(\d+)\s*-\s*([A-Z][a-z]?)\s*(\d+)(\*?)$`)

func nboLabel(l string) (string, string, []int) {
	if m := reBond.FindStringSubmatch(l); m != nil {
		a, _ := strconv.Atoi(m[2])
		b, _ := strconv.Atoi(m[4])
		return fmt.Sprintf("BD%s %s%s–%s%s", m[5], m[1], m[2], m[3], m[4]), "BD" + m[5], []int{a, b}
	}
	if m := reLab.FindStringSubmatch(l); m != nil {
		a, _ := strconv.Atoi(m[2])
		t := map[string]string{"cr": "CR", "lp": "LP", "lv": "LV", "ry": "RY", "lp*": "LV"}[strings.ToLower(m[3])]
		if t == "" {
			t = strings.ToUpper(m[3])
		}
		return fmt.Sprintf("%s %s%s", t, m[1], m[2]), t, []int{a}
	}
	return l, "", nil
}
