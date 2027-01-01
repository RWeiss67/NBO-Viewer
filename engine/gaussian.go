package engine

import (
	"bytes"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// What is particular to Gaussian: the head of its output, the energies of its
// orbitals, and the older NBO 3.1 that is built in.

var (
	reBanner = regexp.MustCompile(`\*{5,}\s*(?:Gaussian )?NBO (?:Version )?\d\.`)
	reRoute  = regexp.MustCompile(`(?m)^ -{4,}\r?\n ?(#[\s\S]*?)\r?\n -{4,}`)
	reVers   = regexp.MustCompile(`Gaussian (\d\d), +Revision ([A-Z]\.\d\d)|(?m)^ Gaussian (\d\d):(?:\s+\S*?Rev([A-Z]\.\d\d))?|Version=\S*-?G(\d\d)Rev([A-Z]\.\d\d)`)
	reCharge = regexp.MustCompile(`(?m)^ +Charge = +(-?\d+) +Multiplicity = +(\d+)\s*$`)
	reSCF    = regexp.MustCompile(`SCF Done: +E\(([^)]*)\) = +(-?\d+\.\d+(?:D[+-]\d+)?)`)
	reMP2    = regexp.MustCompile(`EUMP2 = +(-?\d*\.\d+D[+-]\d+)`)
	reCC     = regexp.MustCompile(`CCSD\(T\)= +(-?\d*\.\d+D[+-]\d+)`)
	reElec   = regexp.MustCompile(`(?m)^ +(\d+) alpha electrons +(\d+) beta electrons`)
	reEigen  = regexp.MustCompile(`^ *(Alpha|Beta) +(occ|virt)\. +eigenvalues --(.*)$`)
)

func (r *Report) gaussian(raw []byte) {
	if !bytes.Contains(raw, []byte("Gaussian")) {
		return
	}
	if m := reVers.FindSubmatch(raw); m != nil {
		r.Program = "Gaussian " + string(m[1]) + string(m[3]) + string(m[5])
		if v := string(m[2]) + string(m[4]) + string(m[6]); v != "" {
			r.Program += " " + v
		}
	} else if !bytes.Contains(raw, []byte("Entering Gaussian System")) && !bytes.Contains(raw, []byte("termination of Gaussian")) {
		return
	} else {
		r.Program = "Gaussian"
	}
	if all := reCharge.FindAllSubmatch(raw, -1); len(all) > 0 {
		m := all[len(all)-1]
		q, _ := strconv.Atoi(string(m[1]))
		u, _ := strconv.Atoi(string(m[2]))
		r.Charge, r.Mult = &q, &u
	}
	if all := reSCF.FindAllSubmatch(raw, -1); len(all) > 0 {
		if v, e := atof(string(all[len(all)-1][2])); e == nil {
			r.Energy = &v
		}
	}
	low := strings.ToLower(r.Method)
	for _, x := range []struct {
		word string
		re   *regexp.Regexp
	}{{"mp2", reMP2}, {"ccsd(t)", reCC}} {
		if all := x.re.FindAllSubmatch(raw, -1); len(all) > 0 && strings.HasPrefix(strings.TrimLeft(low, "ru"), x.word) {
			if v, e := atof(string(all[len(all)-1][1])); e == nil {
				r.Energy = &v
			}
		}
	}
	r.Finished = bytes.Contains(raw, []byte("Normal termination of Gaussian"))
}

// methodName drops the R of a restricted closed shell: RB3LYP is B3LYP.
func methodName(m string) string {
	m = strings.ToUpper(m)
	if x := strings.TrimPrefix(m, "R"); x != m && reMeth.MatchString(x) && !strings.HasPrefix(m, "REV") {
		return x
	}
	return m
}

func basisName(b string) string {
	l := strings.ToLower(b)
	switch {
	case l != "" && l[0] >= '0' && l[0] <= '9', strings.HasPrefix(l, "sto-"): // 6-311++G(d,p)
		if i := strings.IndexByte(l, '('); i > 0 {
			return strings.ToUpper(l[:i]) + l[i:]
		}
		return strings.ToUpper(l)
	case strings.HasPrefix(l, "def2"):
		return "def2-" + strings.ToUpper(strings.TrimPrefix(l[4:], "-"))
	case strings.Contains(l, "cc-p"):
		i := strings.Index(l, "cc-p") + 4
		return l[:i] + strings.ToUpper(l[i:])
	}
	return strings.ToUpper(b)
}

// Names of NBO 3.1 and 5 in those of NBO 6 and 7.
func newer(t string) string {
	switch t {
	case "RY*":
		return "RY"
	case "LP*":
		return "LV"
	}
	return t
}

// modern leaves out the E(2) lines whose donor is an antibond or a Rydberg orbital.
// NBO 3.1 prints them; later versions keep to the donors of the Lewis structure.
func (r *Report) modern() {
	typ := map[string]string{}
	for _, n := range r.NBOs {
		typ[n.Spin+strconv.Itoa(n.I)] = n.Type
	}
	keep, cut := r.E2[:0:0], 0
	for _, e := range r.E2 {
		switch typ[e.Spin+strconv.Itoa(e.Donor)] {
		case "BD*", "RY", "3C*", "LV":
			cut++
		default:
			keep = append(keep, e)
		}
	}
	if cut > 0 {
		r.E2 = append([]E2{}, keep...)
		r.Notes = append(r.Notes, fmt.Sprintf("%d lines of the E(2) table have an antibond, a Rydberg orbital or a lone vacancy as donor: NBO %s prints them, NBO 6 and 7 do not. They are left out.", cut, r.NBOVers))
	}
}

// gaussianEnergies reads the last list of orbital energies of a Gaussian output:
// alpha, then beta. The columns are 10 characters wide and may touch.
func gaussianEnergies(raw []byte) (en, occ []float64) {
	i := bytes.LastIndex(raw, []byte("Alpha  occ. eigenvalues"))
	if i < 0 { // no list, as with POP=None: the number of electrons still tells the occupied ones
		if all := reElec.FindAllSubmatch(raw, -1); len(all) > 0 {
			a, _ := strconv.Atoi(string(all[len(all)-1][1]))
			b, _ := strconv.Atoi(string(all[len(all)-1][2]))
			if a == b {
				for i := 0; i < a; i++ {
					occ = append(occ, 2)
				}
			}
		}
		return
	}
	// back to the first line of that list
	lines := strings.Split(strings.ReplaceAll(string(raw[max(0, i-200000):]), "\r", ""), "\n")
	last := -1
	for k, l := range lines {
		if strings.Contains(l, "Alpha  occ. eigenvalues") {
			last = k
		}
	}
	for last > 0 && reEigen.MatchString(lines[last-1]) && strings.Contains(lines[last-1], "Alpha  occ.") {
		last--
	}
	type one struct{ e, o float64 }
	var a, b []one
	for ; last >= 0 && last < len(lines); last++ {
		m := reEigen.FindStringSubmatch(lines[last])
		if m == nil {
			break
		}
		o := 0.0
		if m[2] == "occ" {
			o = 1
		}
		s := strings.TrimRight(m[3], " ")
		for s = s[len(s)%10:]; len(s) > 0; {
			if v, e := atof(strings.TrimSpace(s[:10])); e == nil {
				if m[1] == "Alpha" {
					a = append(a, one{v, o})
				} else {
					b = append(b, one{v, o})
				}
			} else {
				return nil, nil
			}
			s = s[10:]
		}
	}
	for _, x := range a {
		if len(b) == 0 {
			x.o *= 2
		}
		en, occ = append(en, x.e), append(occ, x.o)
	}
	for _, x := range b {
		en, occ = append(en, x.e), append(occ, x.o)
	}
	return
}

// restore finds the coordinates that FILE.31 shows as **** in the output: the last
// geometry whose other coordinates are the same.
func (b *Basis) restore(out string) error {
	raw, err := os.ReadFile(out)
	if out == "" || err != nil {
		return errors.New("some coordinates of the .31 file are printed as ******, too long for the NBO 3.1 of Gaussian. Keep the Gaussian output in the same folder: they are read from it")
	}
	lines := strings.Split(strings.ReplaceAll(string(raw), "\r", ""), "\n")
	var best [][3]float64
	for i := range lines {
		if !strings.Contains(lines[i], "orientation:") {
			continue
		}
		var x [][3]float64
		for k := i + 5; k < len(lines); k++ {
			f := strings.Fields(lines[k])
			if len(f) != 6 {
				break
			}
			var p [3]float64
			for q := range p {
				p[q], _ = atof(f[3+q])
			}
			x = append(x, p)
		}
		if len(x) != len(b.Atoms) {
			continue
		}
		ok := true
		for a := range x {
			for q := range x[a] {
				if v := b.Atoms[a].PosAng[q]; !math.IsNaN(v) && math.Abs(v-x[a][q]) > 2e-4 {
					ok = false
				}
			}
		}
		if ok {
			best = x
		}
	}
	if best == nil {
		return fmt.Errorf("some coordinates of the .31 file are printed as ******, and no geometry of %s matches the others", filepath.Base(out))
	}
	for a := range best {
		for q, v := range best[a] {
			if math.IsNaN(b.Atoms[a].PosAng[q]) {
				b.Atoms[a].PosAng[q], b.Atoms[a].Pos[q] = v, v*BohrPerAng
			}
		}
	}
	b.lost = false
	return nil
}

var reNAOLine = regexp.MustCompile(`^\s*(\d+)\s+([A-Z][a-z]?)\s+(\d+)\s+(\S+)\s+(?:Cor|Val|Ryd)\(\s*(\d+)([a-zA-Z])\)`)

// naoNames gives the natural atomic orbitals their names from the output, for the
// NBO 3.1 of Gaussian that writes no FILE.46.
func naoNames(out string) (names []string) {
	raw, err := os.ReadFile(out)
	if err != nil {
		return nil
	}
	i := bytes.LastIndex(raw, []byte("NATURAL POPULATIONS:"))
	if all := reBanner.FindAllIndex(raw[:max(i, 0)], -1); len(all) > 0 { // an open shell repeats the table for each spin
		s := all[len(all)-1][0]
		i = s + bytes.Index(raw[s:], []byte("NATURAL POPULATIONS:"))
	}
	if i < 0 {
		return nil
	}
	for _, l := range strings.Split(strings.ReplaceAll(string(raw[i:]), "\r", ""), "\n") {
		if m := reNAOLine.FindStringSubmatch(l); m != nil {
			if n, _ := strconv.Atoi(m[1]); n != len(names)+1 {
				return
			}
			t := strings.ToLower(m[4])
			names = append(names, fmt.Sprintf("%s%s(%s%s)", m[2], m[3], m[5], t))
		} else if strings.Contains(l, "Summary of Natural Population") {
			break
		}
	}
	return
}
