package engine

import (
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// The level of theory: method and basis set, from the output, then from the input
// kept beside it. What is not certain is left out.

var (
	reEcho   = regexp.MustCompile(`(?m)^\|\s*\d+>(.*)$`)
	reNewJob = regexp.MustCompile(`(?im)^\s*\$new_job\b.*$`)
	reJobNo  = regexp.MustCompile(`JOB NUMBER\s+(\d+)`)
	reUses   = regexp.MustCompile(`(?m)^Your calculation utilizes the basis:\s*(\S+)`)
	reMixed  = regexp.MustCompile(`(?i)\b(newgto|addgto|gtoname|readfragbasis)\b`)
	reInBas  = regexp.MustCompile(`(?im)^\s*(?:%basis\s+)?(?:basis|orbital)\s+"([^"]+)"`)
	reInFun  = regexp.MustCompile(`(?im)^\s*(?:%method\s+)?functional\s+"?([\w-]+)"?`)
	reRemark = regexp.MustCompile(`#[^#\n]*(?:#|$)`)
	reGBasis = regexp.MustCompile(`(?m)^ (Standard basis|General basis read from cards|Basis read from chk): *(\S*)`)

	reBasis = regexp.MustCompile(`(?i)^((ma-)?(def2|def)-?(SV|TZV|QZV|mSVP|mTZV)|(\d-\d+\+*G)|((aug|jul|jun|may|apr|spaug|dAug|s|heavy-aug)-)?cc-p|(aug-)?pc(seg|Sseg|J)?-\d|(old-)?(ZORA|DKH|X2C|SARC|ANO)\S*-|ANO-|STO-\dG|(ma-)?m?(SV|DZV|TZV|QZV)P*(\(|$)|(DGDZVP|DGTZVP|D95)|MIDIX?|LANL|SDD|CEP-|EPR-|IGLO-|vDZP)`)
	reMeth  = regexp.MustCompile(`(?i)^(RI-|DLPNO-|LPNO-|SCS-|SOS-|OO-|F12-)*(RO|R|U|Q)?(` +
		`HF|B3LYP|B3P86?|B3PW(91)?|B1LYP|B1P(86)?|B1B95|BP86|BP|BVP86|BLYP|B97|B98|BMK|BHandH|BHLYP|B2|` +
		`PBE|revPBE|RPBE|PW91|PWP|PW6B95|PWPB95|PWLDA|mPW|OLYP|OPBE|O3LYP|X3LYP|XLYP|GLYP|G96LYP|` +
		`LDA|LSD|SVWN|VWN|HFS|XAlpha|M05|M06|M08|M11|MN1|wB97|wB88|wB2|CAM-?B3LYP|CAMh|LC-|LC_|HSE|HISS|N12|SOGGA|` +
		`TPSS|revTPSS|t?HCTH|VSXC|tau|SCAN|rSCAN|r2SCAN|r\+\+SCAN|revM06|APF|ohse|DSD-|PBEh|` +
		`MP2|MP3|MP4|CCSD|CCD|CISD|CID|QCISD|BD\(|CEPA|NCPF|NEVPT2|SC-NEVPT2|CASPT2|CASSCF|HFLD)[\w+()*,-]*$`)
	// words of an input that look like a method
	reNotMeth = regexp.MustCompile(`(?i)^(HFTyp|PBEh-3c-\S+|\S*(opt|freq|scf|gcp|print|pop|guess)$)`)
	reBareHF  = regexp.MustCompile(`(?i)^(RO|R|U)?HF$`)
	reComp    = regexp.MustCompile(`(?i)-3c$`)
)

func level(path string, raw []byte) string {
	s := strings.ReplaceAll(string(raw), "\r", "")
	var m, b string
	mixed := false
	gauss := strings.Contains(s, "Entering Gaussian System") || reVers.MatchString(s)
	if gauss {
		m, b, mixed = gaussianLevel(s)
	} else {
		m, b, mixed = orcaOutput(s)
	}
	if m == "" || b == "" && !mixed && !reComp.MatchString(m) {
		stem := strings.TrimSuffix(path, filepath.Ext(path))
		for _, x := range []string{".inp", ".gjf", ".com"} {
			if gauss == (x == ".inp") {
				continue
			}
			in, err := os.ReadFile(stem + x)
			if err != nil {
				continue
			}
			t := strings.ReplaceAll(string(in), "\r", "")
			var m2, b2 string
			var mix2 bool
			if x == ".inp" {
				m2, b2, mix2 = orcaInput(reNewJob.Split(t, -1))
			} else {
				m2, b2, mix2 = gaussianInput(t)
			}
			// an input of another method is not the input of this output
			if m2 == "" || m != "" && !strings.EqualFold(strings.TrimPrefix(m, "U"), strings.TrimPrefix(m2, "U")) {
				continue
			}
			if m == "" {
				m = m2
			}
			if b == "" && !mix2 {
				b = b2
			}
			break
		}
	}
	if m == "" {
		return "" // a basis set alone would be read as the method
	}
	return strings.TrimSpace(m + " " + b)
}

func orcaOutput(s string) (m, b string, mixed bool) {
	var in strings.Builder
	for _, l := range reEcho.FindAllStringSubmatch(s, -1) {
		if strings.Contains(l[1], "****END OF INPUT****") {
			break
		}
		in.WriteString(l[1] + "\n")
	}
	jobs := reNewJob.Split(in.String(), -1)
	n := 1
	if all := reJobNo.FindAllStringSubmatch(s, -1); len(all) > 0 {
		n, _ = strconv.Atoi(all[len(all)-1][1])
	}
	m, b, mixed = orcaInput(jobs[:max(1, min(n, len(jobs)))])
	if mixed || reComp.MatchString(m) {
		return m, "", mixed
	}
	if all := reUses.FindAllStringSubmatch(s, -1); len(all) > 0 { // what ORCA says it used
		b = all[len(all)-1][1]
	}
	return
}

// orcaInput reads the last of the jobs of an input; what it does not say comes from the job before.
func orcaInput(jobs []string) (m, b string, mixed bool) {
	for i := len(jobs) - 1; i >= 0 && (m == "" || b == ""); i-- {
		t := reRemark.ReplaceAllString(strings.ReplaceAll(jobs[i], "\n", " \n"), "")
		var ms, bs []string
		for _, l := range strings.Split(t, "\n") {
			l = strings.TrimSpace(l)
			if !strings.HasPrefix(l, "!") {
				continue
			}
			for _, w := range strings.Fields(strings.ReplaceAll(l, "!", " ")) {
				if reBasis.MatchString(w) && !strings.Contains(w, "/") {
					bs = add(bs, w)
				} else if reMeth.MatchString(w) && !reNotMeth.MatchString(w) {
					ms = add(ms, w)
				}
			}
		}
		if x := reInFun.FindStringSubmatch(t); x != nil {
			ms = []string{x[1]}
		}
		if x := reInBas.FindStringSubmatch(t); x != nil {
			bs = []string{x[1]}
		}
		mixed = mixed || reMixed.MatchString(t)
		if m == "" {
			m = only(ms)
		}
		if b == "" {
			b = only(bs)
		}
		if len(ms) > 0 && m == "" { // two methods: do not choose
			break
		}
	}
	if mixed || reComp.MatchString(m) {
		b = ""
	}
	return
}

func add(l []string, w string) []string {
	for _, x := range l {
		if strings.EqualFold(x, w) {
			return l
		}
	}
	return append(l, w)
}

// only returns the one word of the list. HF beside another method is its reference.
func only(l []string) string {
	if len(l) > 1 {
		k := []string{}
		for _, w := range l {
			if !reBareHF.MatchString(w) {
				k = append(k, w)
			}
		}
		l = k
	}
	if len(l) != 1 {
		return ""
	}
	return l[0]
}

func gaussianLevel(s string) (m, b string, mixed bool) {
	all := reRoute.FindAllStringSubmatch(s, -1)
	// later steps of a job (opt then freq) say "Geom=AllCheck Guess=TCheck": the method is still written there
	for i := len(all) - 1; i >= 0 && m == ""; i-- {
		// long routes are cut at column 71, in the middle of words: each line starts with one blank
		var b2 string
		m, b2, mixed = route(strings.ReplaceAll(all[i][1], "\n ", ""))
		for j := i - 1; j >= 0 && b2 == "" && !mixed; j-- {
			_, b2, mixed = route(strings.ReplaceAll(all[j][1], "\n ", ""))
		}
		b = b2
	}
	// what Gaussian says it used; a basis read from the checkpoint file is the one of the step before
	said := reGBasis.FindAllStringSubmatch(s, -1)
	for i := len(said) - 1; i >= 0; i-- {
		if strings.HasPrefix(said[i][1], "Basis") {
			continue
		}
		if strings.HasPrefix(said[i][1], "General") {
			b, mixed = "", true
		} else if reBasis.MatchString(said[i][2]) {
			b, mixed = basisName(said[i][2]), false
		}
		break
	}
	if mixed {
		b = ""
	}
	// "hf" for a radical is run as UHF: the energy line says so
	if e := reSCF.FindAllStringSubmatch(s, -1); len(e) > 0 && strings.HasPrefix(e[len(e)-1][1], "U") && m != "" && !strings.HasPrefix(m, "U") && !strings.HasPrefix(m, "RO") {
		m = "U" + m
	}
	return
}

func gaussianInput(s string) (m, b string, mixed bool) {
	for _, step := range regexp.MustCompile(`(?im)^\s*--link1--\s*$`).Split(s, -1) {
		in, t := false, ""
		for _, l := range strings.Split(step, "\n") {
			l = strings.TrimSpace(l)
			in = in || strings.HasPrefix(l, "#")
			if in && l == "" {
				break
			}
			if in {
				t += " " + l
			}
		}
		m2, b2, mix2 := route(t)
		if m2 != "" {
			m = m2
		}
		if b2 != "" || mix2 {
			b, mixed = b2, mix2
		}
	}
	return
}

// route reads the method and the basis set of a route section, in any order. mixed tells
// that the basis set is given by hand, atom by atom (Gen, GenECP, ExtraBasis).
func route(s string) (m, b string, mixed bool) {
	s = strings.TrimSpace(s)
	if i := strings.IndexAny(s, " \t"); strings.HasPrefix(s, "#") && i > 0 && i <= 2 {
		s = s[i:]
	}
	s = strings.TrimPrefix(s, "#")
	// words end at blanks and commas, but not inside brackets
	deep := 0
	words := strings.FieldsFunc(s, func(c rune) bool {
		switch c {
		case '(':
			deep++
		case ')':
			deep--
		}
		return deep <= 0 && (c == ' ' || c == '\t' || c == ',')
	})
	var ms, bs []string
	basis := func(w string) {
		l := strings.ToLower(w)
		switch {
		case strings.HasPrefix(l, "gen"), strings.HasPrefix(l, "extrabas"):
			mixed = true
		case reBasis.MatchString(w):
			bs = add(bs, basisName(w))
		}
	}
	for _, w := range words {
		l := strings.ToLower(w)
		if strings.HasPrefix(l, "oniom") { // several levels
			return "", "", true
		}
		cut := strings.IndexByte(w, '/')
		if k := strings.IndexAny(w, "=("); k >= 0 && k < cut && !reMeth.MatchString(w[:cut]) {
			continue // iop(3/33=1), scrf=(...)
		}
		if cut > 0 {
			p := strings.Split(w, "/") // method/basis/density fitting set, method/basis//of the geometry
			if x := strings.IndexByte(p[0], '='); x < 0 {
				m, bs = methodName(p[0]), nil
				basis(p[1])
				return m, only(bs), mixed
			}
			continue
		}
		if l == "gen" || l == "genecp" || strings.HasPrefix(l, "extrabas") || reBasis.MatchString(w) {
			basis(w)
		} else if reMeth.MatchString(w) {
			ms = add(ms, methodName(w))
		}
	}
	return only(ms), only(bs), mixed
}
