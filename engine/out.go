package engine

import (
	"bytes"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// NBO describes one line of the NBO summary, completed by the hybrid analysis.
type NBO struct {
	I       int      `json:"i"` // 1-based number printed by NBO
	Type    string   `json:"type"`
	Kind    int      `json:"kind"`
	Atoms   []int    `json:"atoms"` // 1-based
	Occ     float64  `json:"occ"`
	E       *float64 `json:"e"`
	Unit    int      `json:"unit"`
	Hybrids []Hybrid `json:"hyb,omitempty"`
	Spin    string   `json:"spin,omitempty"`
}

// Hybrid is one atomic contribution to an NBO.
type Hybrid struct {
	Atom   int        `json:"atom"`
	Weight float64    `json:"w"`    // percent
	Coef   float64    `json:"coef"` // polarisation coefficient
	SPDF   [4]float64 `json:"spdf"` // percent
	Ratio  [4]float64 `json:"sp"`   // as printed: p, d and f relative to s
}

// E2 is one second-order perturbation entry.
type E2 struct {
	Donor    int     `json:"d"`
	Acceptor int     `json:"a"`
	E        float64 `json:"e"`  // kcal/mol
	DE       float64 `json:"de"` // a.u.
	F        float64 `json:"f"`  // a.u.
	Inter    bool    `json:"inter,omitempty"`
	Spin     string  `json:"spin,omitempty"`
}

// Bond is a Wiberg bond index in the NAO basis.
type Bond struct {
	A int     `json:"a"`
	B int     `json:"b"`
	W float64 `json:"w"`
}

// NPA is one line of the natural population analysis.
type NPA struct {
	Q    float64 `json:"q"`
	Core float64 `json:"core"`
	Val  float64 `json:"val"`
	Ryd  float64 `json:"ryd"`
	Tot  float64 `json:"tot"`
	Spin float64 `json:"spin,omitempty"`
	Conf string  `json:"conf,omitempty"`
}

// NLMO is a localised orbital: its parent NBO, and how much of it lies on each atom.
type NLMO struct {
	I     int          `json:"i"`
	Type  string       `json:"type"`
	Kind  int          `json:"kind"`
	Atoms []int        `json:"atoms"`
	Pct   float64      `json:"pct"` // percent from the parent NBO
	On    [][2]float64 `json:"on"`  // atom, percent
}

// Bend is the angle between a hybrid and the line of the nuclei, degrees.
type Bend struct {
	I  int      `json:"i"`
	D1 *float64 `json:"d1"`
	D2 *float64 `json:"d2"`
}

// Report is everything read from the text output.
type Report struct {
	Program  string    `json:"program"`
	Method   string    `json:"method"`
	NBOVers  string    `json:"nbo"`
	Charge   *int      `json:"charge"`
	Mult     *int      `json:"mult"`
	Energy   *float64  `json:"energy"`
	Finished bool      `json:"finished"`
	Open     bool      `json:"open"`
	NBOs     []NBO     `json:"nbos"`
	E2       []E2      `json:"e2"`
	E2Min    float64   `json:"e2min"`
	NPA      []NPA     `json:"npa"`
	WTot     []float64 `json:"-"`
	Wiberg   []Bond    `json:"wiberg"`
	Units    []string  `json:"units"`
	NLMOs    []NLMO    `json:"nlmos,omitempty"`
	Net      []Bond    `json:"net,omitempty"`   // net linear NLMO/NPA bond orders
	Mayer    []Bond    `json:"mayer,omitempty"` // as ORCA prints them
	Bends    []Bend    `json:"bends,omitempty"`
	Lewis    float64   `json:"lewis"` // percent of the electrons in the Lewis structure
	Notes    []string  `json:"notes"`
}

const at1 = `([A-Z][a-z]?)\s*(\d+)`
const center = at1 + `(?:\s*-\s*` + at1 + `)?(?:\s*-\s*` + at1 + `)?`
const kind = `(\d+)\.\s+(CR|LP\*|LP|LV|BD\*|BD|RY\*|RY|3Cn|3C\*|3C)\s*\(\s*(\d+)\)\s*`

var (
	reSum    = regexp.MustCompile(`^\s*` + kind + center + `\s+(-?\d+\.\d+)(?:\s+(-?\d+\.\d+))?`)
	reE2     = regexp.MustCompile(`^\s*` + kind + center + `\s*(?:/\s*|\s)` + kind + center + `\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)`)
	reNPA    = regexp.MustCompile(`^\s*` + at1 + `\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)\s+(-?\d+\.\d+)(?:\s+(-?\d+\.\d+))?\s*$`)
	reConf   = regexp.MustCompile(`^\s*` + at1 + `\s+(\[core\].*|\d[spdfgSPDFG]\(.*)$`)
	reHyb    = regexp.MustCompile(`^\s*(\d+)\.\s+\(\s*(-?\d+\.\d+)\)\s+(CR|LP\*|LP|LV|BD\*|BD|RY\*|RY|3Cn|3C\*|3C)\s*\(\s*(\d+)\)\s*` + center + `(.*)$`)
	reContr  = regexp.MustCompile(`^\s*\(\s*(\d+\.\d+)%\)\s+(-?\d+\.\d+)\*\s*` + at1 + `\s+(s\(.*)$`)
	reAng    = regexp.MustCompile(`([spdfg])\s*(?:\d+\.\d+)?\(\s*(\d+\.\d+)%\)`)
	reUnit   = regexp.MustCompile(`^\s*(?:[Mm]olecular u|U)nit\s+(\d+)\s+\((.*)\)`)
	reWithin = regexp.MustCompile(`^\s*from unit\s+(\d+)\s+to unit\s+(\d+)`)
	reWHead  = regexp.MustCompile(`^\s*Atom\s+(\d+(?:\s+\d+)*)\s*$`)
	reNLMO   = regexp.MustCompile(`^\s*(\d+)\.\s+\(\d\.\d+\)\s+(\d+\.\d+)%\s*(CR|LP\*|LP|LV|BD|3Cn|3C)\s*\(\s*(\d+)\)\s*` + center)
	reOn     = regexp.MustCompile(`^\s*(\d+\.\d+)%\s+([A-Z][a-z]?)\s*(\d+)\s+s\(`)
	reBend   = regexp.MustCompile(`^\s*(\d+)\.\s+(?:LP\*|LP|LV|BD\*|BD|3Cn|3C)\s*\(\s*\d+\)\s*(?:` + at1 + `(?:\s*-\s*` + at1 + `){0,2})\s+(.*)$`)
	reMayer  = regexp.MustCompile(`B\(\s*(\d+)-[A-Z][a-z]?\s*,\s*(\d+)-[A-Z][a-z]?\s*\)\s*:\s*(-?\d+\.\d+)`)
	reWRow   = regexp.MustCompile(`^\s*(\d+)\.\s+[A-Z][a-z]?\s+(.*)$`)
)

func num(s string) float64 { v, _ := strconv.ParseFloat(s, 64); return v }
func pnum(s string) *float64 {
	if s == "" {
		return nil
	}
	v := num(s)
	return &v
}
func atomsOf(m []string) (a []int) {
	for i := 1; i < len(m); i += 2 {
		if m[i] != "" {
			n, _ := strconv.Atoi(m[i])
			a = append(a, n)
		}
	}
	return
}

// ReadReport parses an ORCA or Gaussian output holding an NBO analysis (NBO 3.1 of Gaussian, NBO 5 to 7).
// The last complete NBO run of the file is used.
func ReadReport(path string) (*Report, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	r := &Report{Notes: []string{}, NBOs: []NBO{}, E2: []E2{}, Wiberg: []Bond{}, NPA: []NPA{}, Units: []string{}}
	r.header(raw)
	start := -1
	for _, tag := range []string{" NATURAL POPULATIONS:", "NATURAL ATOMIC ORBITAL AND"} {
		if i := bytes.LastIndex(raw, []byte(tag)); i > start && start < 0 {
			start = i
		}
	}
	if start < 0 {
		return nil, fmt.Errorf("%s contains no NBO analysis", filepath.Base(path))
	}
	r.Method = level(path, raw[:start])
	// open-shell outputs repeat the whole analysis for alpha and beta spins: go
	// back to the banner of the run so that all of it is read
	if all := reBanner.FindAllIndex(raw[:start], -1); len(all) > 0 {
		start = all[len(all)-1][0]
	}
	if m := regexp.MustCompile(`NBO (?:Version )?(\d\.\d+\.\d+|\d\.\d+|\d\.G)`).FindSubmatch(raw[max(0, start-40):min(len(raw), start+4000)]); m != nil {
		r.NBOVers = string(m[1])
	}
	if i := bytes.LastIndex(raw[:start], []byte("Mayer bond orders larger than")); i >= 0 {
		for _, m := range reMayer.FindAllSubmatch(raw[i:start], -1) {
			a, _ := strconv.Atoi(string(m[1]))
			b, _ := strconv.Atoi(string(m[2]))
			r.Mayer = append(r.Mayer, Bond{a + 1, b + 1, num(string(m[3]))})
		}
	}
	r.nbo(strings.Split(strings.ReplaceAll(string(raw[start:]), "\r", ""), "\n"))
	if len(r.NBOs) == 0 {
		r.Notes = append(r.Notes, "No NBO summary in the output: names come from the plot files, energies are missing.")
	}
	if len(r.E2) == 0 {
		r.Notes = append(r.Notes, "No second-order E(2) table in the output.")
	}
	if len(r.NPA) == 0 {
		r.Notes = append(r.Notes, "No natural charges in the output.")
	}
	return r, nil
}

func (r *Report) header(raw []byte) {
	last := func(re string) string {
		all := regexp.MustCompile(re).FindAllSubmatch(raw, -1)
		if len(all) == 0 {
			return ""
		}
		return string(all[len(all)-1][1])
	}
	if v := last(`Program Version\s+(\S+)`); v != "" {
		r.Program = "ORCA " + v
	}
	if v := last(`(?m)Total Charge\s+Charge\s+\.*\s+(-?\d+)`); v != "" {
		n, _ := strconv.Atoi(v)
		r.Charge = &n
	}
	if v := last(`(?m)Multiplicity\s+Mult\s+\.*\s+(\d+)`); v != "" {
		n, _ := strconv.Atoi(v)
		r.Mult = &n
	}
	if v := last(`FINAL SINGLE POINT ENERGY\s+(-?\d+\.\d+)`); v != "" {
		r.Energy = pnum(v)
	}
	r.Finished = bytes.Contains(raw, []byte("ORCA TERMINATED NORMALLY"))
	if r.Program == "" {
		r.gaussian(raw)
	}
}

func (r *Report) nbo(lines []string) {
	const (
		none = iota
		npa
		conf
		wib
		hyb
		e2
		sum
		bend
		nlmo
		net
		wtot
		spinPop
	)
	sec, spin, unit, cur := none, "", 1, -1
	inter := false
	hybs := map[string][]Hybrid{}
	occs := map[string]float64{}
	var cols []int
	npaDone, wibDone := false, false
	pop := map[string][]float64{} // natural populations of each spin
	key := func(i int) string { return spin + strconv.Itoa(i) }
	for _, l := range lines {
		t := strings.TrimSpace(l)
		if t == "" {
			continue
		}
		// NBO 5 to 7 print these headings in capitals, the NBO 3.1 of Gaussian does not
		up := strings.Join(strings.Fields(strings.ToUpper(t)), " ")
		switch {
		case strings.Contains(up, "ALPHA SPIN ORBITALS"):
			spin, r.Open, sec = "α", true, none
			continue
		case strings.Contains(up, "BETA SPIN ORBITALS"):
			spin, r.Open, sec = "β", true, none
			continue
		case strings.HasPrefix(up, "SUMMARY OF NATURAL POPULATION ANALYSIS"):
			sec = none
			if spin != "" {
				sec, pop[spin] = spinPop, nil
			} else if !npaDone {
				sec, r.NPA = npa, []NPA{}
			}
			continue
		case strings.HasPrefix(up, "ATOM NO") && strings.Contains(up, "ELECTRON CONFIGURATION"):
			sec = none
			if len(r.NPA) > 0 && r.NPA[0].Conf == "" {
				sec = conf
			}
			continue
		case strings.HasPrefix(up, "WIBERG BOND INDEX MATRIX"):
			sec = none
			if !wibDone {
				sec, wibDone = wib, true
			}
			continue
		case strings.HasPrefix(up, "WIBERG BOND INDEX, TOTALS"):
			sec = none
			if len(r.WTot) == 0 {
				sec = wtot
			}
			continue
		case strings.HasPrefix(up, "NATURAL BOND ORBITAL ANALYSIS"), strings.HasPrefix(up, "$CHOOSE"):
			sec = none
		case strings.HasPrefix(up, "(OCCUPANCY)"):
			sec, cur = hyb, -1
			continue
		case strings.HasPrefix(up, "NHO DIRECTIONALITY"):
			sec = bend
			continue
		case strings.HasPrefix(up, "NLMO / OCCUPANCY / PERCENT FROM PARENT NBO"):
			sec = nlmo
			continue
		case strings.HasPrefix(up, "ATOM-ATOM NET LINEAR NLMO/NPA BOND ORDERS"):
			sec = net
			continue
		case strings.HasPrefix(up, "LINEAR NLMO/NPA BOND ORDERS, TOTALS"), strings.HasPrefix(up, "INDIVIDUAL LMO BOND ORDERS"), strings.HasPrefix(up, "NATURAL LOCALIZED MOLECULAR ORBITAL"), strings.HasPrefix(up, "NATURAL RESONANCE THEORY"):
			sec = none
		case strings.HasPrefix(up, "SECOND ORDER PERTURBATION THEORY"):
			sec, inter = e2, false
			continue
		case strings.HasPrefix(up, "NATURAL BOND ORBITALS (SUMMARY)"):
			sec, unit = sum, 1
			continue
		case strings.HasPrefix(up, "TOTAL LEWIS") && r.Lewis == 0:
			if m := regexp.MustCompile(`\(\s*(\d+\.\d+)%`).FindStringSubmatch(t); m != nil {
				r.Lewis = num(m[1])
			}
		}
		switch sec {
		case npa:
			if strings.HasPrefix(t, "* Total *") {
				sec, npaDone = none, true
				continue
			}
			if m := reNPA.FindStringSubmatch(l); m != nil {
				if n, _ := strconv.Atoi(m[2]); n == len(r.NPA)+1 {
					r.NPA = append(r.NPA, NPA{Q: num(m[3]), Core: num(m[4]), Val: num(m[5]), Ryd: num(m[6]), Tot: num(m[7]), Spin: num(m[8])})
				}
			}
		case spinPop:
			if strings.HasPrefix(t, "* Total *") {
				sec = none
			} else if m := reNPA.FindStringSubmatch(l); m != nil {
				if n, _ := strconv.Atoi(m[2]); n == len(pop[spin])+1 {
					pop[spin] = append(pop[spin], num(m[7]))
				}
			}
		case conf:
			if m := reConf.FindStringSubmatch(l); m != nil {
				if n, _ := strconv.Atoi(m[2]); n >= 1 && n <= len(r.NPA) {
					r.NPA[n-1].Conf = strings.ReplaceAll(m[3], "( ", "(")
				}
			}
		case wib:
			if m := reWHead.FindStringSubmatch(l); m != nil {
				cols = cols[:0]
				for _, c := range strings.Fields(m[1]) {
					n, _ := strconv.Atoi(c)
					cols = append(cols, n)
				}
			} else if m := reWRow.FindStringSubmatch(l); m != nil {
				row, _ := strconv.Atoi(m[1])
				v := strings.Fields(m[2])
				if len(v) != len(cols) {
					continue
				}
				for i, c := range cols {
					if w := num(v[i]); c < row && w >= 0.005 {
						r.Wiberg = append(r.Wiberg, Bond{c, row, w})
					}
				}
			}
		case wtot:
			if m := reWRow.FindStringSubmatch(l); m != nil {
				if n, _ := strconv.Atoi(m[1]); n == len(r.WTot)+1 {
					r.WTot = append(r.WTot, num(strings.Fields(m[2])[0]))
				}
			}
		case net:
			if m := reWHead.FindStringSubmatch(l); m != nil {
				cols = cols[:0]
				for _, c := range strings.Fields(m[1]) {
					n, _ := strconv.Atoi(c)
					cols = append(cols, n)
				}
			} else if m := reWRow.FindStringSubmatch(l); m != nil {
				row, _ := strconv.Atoi(m[1])
				if v := strings.Fields(m[2]); len(v) == len(cols) {
					for i, c := range cols {
						if w := num(v[i]); c < row && math.Abs(w) >= 0.005 {
							r.Net = append(r.Net, Bond{c, row, w})
						}
					}
				}
			}
		case nlmo:
			if m := reNLMO.FindStringSubmatch(l); m != nil {
				i, _ := strconv.Atoi(m[1])
				k, _ := strconv.Atoi(m[4])
				r.NLMOs = append(r.NLMOs, NLMO{I: i, Pct: num(m[2]), Type: m[3], Kind: k, Atoms: atomsOf(m[5:11])})
			} else if m := reOn.FindStringSubmatch(l); m != nil && len(r.NLMOs) > 0 {
				if w := num(m[1]); w >= .05 {
					n := &r.NLMOs[len(r.NLMOs)-1]
					n.On = append(n.On, [2]float64{num(m[3]), w})
				}
			}
		case bend:
			if m := reBend.FindStringSubmatch(l); m != nil {
				f := strings.Fields(m[6])
				if i, _ := strconv.Atoi(m[1]); len(f) == 8 {
					b := Bend{I: i}
					if f[4] != "--" {
						b.D1 = pnum(f[4])
					}
					if f[7] != "--" {
						b.D2 = pnum(f[7])
					}
					if b.D1 != nil || b.D2 != nil {
						r.Bends = append(r.Bends, b)
					}
				}
			}
		case hyb:
			if m := reHyb.FindStringSubmatch(l); m != nil {
				cur, _ = strconv.Atoi(m[1])
				occs[key(cur)] = num(m[2])
				if a := atomsOf(m[5:11]); len(a) == 1 && strings.Contains(m[11], "s(") {
					hybs[key(cur)] = []Hybrid{{Atom: a[0], Weight: 100, Coef: 1, SPDF: spdf(m[11]), Ratio: ratios(m[11])}}
				}
			} else if m := reContr.FindStringSubmatch(l); m != nil && cur > 0 {
				a, _ := strconv.Atoi(m[4])
				hybs[key(cur)] = append(hybs[key(cur)], Hybrid{Atom: a, Weight: num(m[1]), Coef: num(m[2]), SPDF: spdf(m[5]), Ratio: ratios(m[5])})
			} else if cur > 0 && regexp.MustCompile(`^f\s*\d`).MatchString(t) && len(hybs[key(cur)]) > 0 {
				h := hybs[key(cur)]
				h[len(h)-1].SPDF[3] = spdf(t)[3]
			}
		case e2:
			if m := reWithin.FindStringSubmatch(l); m != nil {
				inter = m[1] != m[2]
			} else if strings.HasPrefix(t, "within unit") {
				inter = false
			} else if strings.HasPrefix(t, "Threshold for printing") {
				if m := regexp.MustCompile(`(\d+\.\d+)`).FindString(t); m != "" {
					r.E2Min = num(m)
				}
			} else if m := reE2.FindStringSubmatch(l); m != nil {
				d, _ := strconv.Atoi(m[1])
				a, _ := strconv.Atoi(m[10])
				r.E2 = append(r.E2, E2{Donor: d, Acceptor: a, E: num(m[19]), DE: num(m[20]), F: num(m[21]), Inter: inter, Spin: spin})
			}
		case sum:
			if m := reUnit.FindStringSubmatch(l); m != nil {
				unit, _ = strconv.Atoi(m[1])
				if unit == len(r.Units)+1 {
					r.Units = append(r.Units, m[2])
				}
			} else if m := reSum.FindStringSubmatch(l); m != nil {
				i, _ := strconv.Atoi(m[1])
				k, _ := strconv.Atoi(m[3])
				r.NBOs = append(r.NBOs, NBO{I: i, Type: newer(m[2]), Kind: k, Atoms: atomsOf(m[4:10]), Occ: num(m[10]), E: pnum(m[11]), Unit: unit, Spin: spin, Hybrids: hybs[key(i)]})
			}
		}
	}
	// NBO 5 to 7 print the spin density of each atom, NBO 3.1 only the two populations it comes from
	if a, b := pop["α"], pop["β"]; len(a) == len(r.NPA) && len(b) == len(a) {
		printed := false
		for _, n := range r.NPA {
			printed = printed || n.Spin != 0
		}
		for i := range r.NPA {
			if !printed {
				r.NPA[i].Spin = a[i] - b[i]
			}
		}
	}
	// the summary is printed unit by unit: put it back in NBO order
	byKey := map[string]NBO{}
	mx := 0
	for _, n := range r.NBOs {
		byKey[n.Spin+strconv.Itoa(n.I)] = n
		mx = max(mx, n.I)
	}
	out := r.NBOs[:0:0]
	for _, s := range []string{"", "α", "β"} {
		for i := 1; i <= mx; i++ {
			if n, ok := byKey[s+strconv.Itoa(i)]; ok {
				out = append(out, n)
			}
		}
	}
	r.NBOs = out
	r.modern()
}

func spdf(s string) (o [4]float64) {
	for _, m := range reAng.FindAllStringSubmatch(s, -1) {
		if i := strings.Index("spdf", m[1]); i >= 0 {
			o[i] = num(m[2])
		}
	}
	return
}

var reRatio = regexp.MustCompile(`([pdf])\s*(\d+\.\d+)\s*\(`)

func ratios(s string) (o [4]float64) {
	for _, m := range reRatio.FindAllStringSubmatch(s, -1) {
		o[strings.Index("spdf", m[1])] = num(m[2])
	}
	return
}

// ReadLabels parses FILE.46: the names of the orbitals of every family.
func ReadLabels(path string) (map[string][]string, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	out := map[string][]string{}
	name, left := "", 0
	head := regexp.MustCompile(`^\s*(AO|NAO|PNAO|NHO|PNHO|NBO|PNBO|NLMO|PNLMO|MO|NO)\s+(?:(?:ALPHA|BETA)\s+)?(\d+)\s*$`)
	for _, l := range strings.Split(strings.ReplaceAll(string(raw), "\r", ""), "\n") {
		if m := head.FindStringSubmatch(l); m != nil && left <= 0 {
			name = m[1]
			left, _ = strconv.Atoi(m[2])
			continue
		}
		if left > 0 && (name == "NAO" || name == "PNAO") {
			for _, m := range reNAO.FindAllString(l, -1) {
				out[name] = append(out[name], m)
				left--
			}
			continue
		}
		for i := 1; left > 0 && i < len(l); i += 10 { // NBO writes 1X,7A10: the first column is blank
			s := strings.TrimSpace(l[i:min(len(l), i+10)])
			if s == "" {
				continue
			}
			out[name] = append(out[name], s)
			left--
		}
	}
	return out, nil
}

var reNAO = regexp.MustCompile(`[A-Z][a-z]?\s*\d+\([^)]*\)`)
