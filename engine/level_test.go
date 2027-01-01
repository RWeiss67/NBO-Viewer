package engine

import (
	"path/filepath"
	"strings"
	"testing"
)

// orcaOut is the head of an ORCA output: the echo of the input, then what ORCA says it uses.
func orcaOut(in, uses string) string {
	o := "Your calculation utilizes the basis: " + uses + "\n"
	if uses == "" {
		o = ""
	}
	for i, l := range strings.Split(in, "\n") {
		o += "|  " + string(rune('1'+i)) + "> " + l + "\n"
	}
	return o + "|  9>                          ****END OF INPUT****\n"
}

func TestOrcaLevel(t *testing.T) {
	for _, x := range [][3]string{
		{"! M062X D3ZERO def2-TZVP def2/J RIJCOSX DefGrid3 TightSCF TightOpt Freq PAL16 CPCM(CH2Cl2)", "def2-TZVP", "M062X def2-TZVP"},
		{"! Opt UKS D4 ma-def2-TZVP PBE0", "", "PBE0 ma-def2-TZVP"},
		{"! TightOpt\n! D3BJ def2/J\n! def2-SVP BP86", "", "BP86 def2-SVP"},
		{"! Opt RI-MP2 cc-pVTZ cc-pVTZ/C TightSCF", "cc-pVTZ", "RI-MP2 cc-pVTZ"},
		{"! UHF DLPNO-CCSD(T) cc-pVTZ cc-pVTZ/C TightPNO", "", "DLPNO-CCSD(T) cc-pVTZ"},
		{"! 6-311G(d,p) NBO wB97X-D3", "", "wB97X-D3 6-311G(d,p)"},
		{"! r2SCAN-3c TightSCF", "def2-mTZVPP", "r2SCAN-3c"},
		{"! NBO TightSCF B3LYP # def2-SVP is too small #\n%basis\n Basis \"def2-TZVP\"\nend", "", "B3LYP def2-TZVP"},
		{"! B3LYP def2-SVP\n%basis NewGTO Au \"SDD\" end end", "def2-SVP", "B3LYP"},
		{"! PBE0 BLYP def2-SVP", "def2-SVP", ""},
		{"! NBO TightSCF MYBASIS XYZFUNC", "", ""},
		{"! HF def2-TZVP KeepDens", "def2-TZVP", "HF def2-TZVP"},
		{"! BP86 def2-SVP Opt\n$new_job\n! B3LYP def2-TZVP NBO", "", "BP86 def2-SVP"},
	} {
		if got := level("none.out", []byte(orcaOut(x[0], x[1]))); got != x[2] {
			t.Errorf("%q: %q, not %q", x[0], got, x[2])
		}
	}
	two := orcaOut("! BP86 def2-SVP Opt\n$new_job\n! B3LYP def2-TZVP NBO", "") + "$$$$$  JOB NUMBER  2 $$$$$\n"
	if got := level("none.out", []byte(two)); got != "B3LYP def2-TZVP" {
		t.Errorf("second job: %q", got)
	}
}

func TestGaussianLevel(t *testing.T) {
	for _, x := range [][3]string{
		{"#p opt=(calcfc,ts) scrf=(smd,solvent=water) 6-31G(d) empiricaldispersion=gd3bj b3lyp", "", "B3LYP 6-31G(d)"},
		{"# iop(3/33=1,3/36=-1) pop=nboread rm062x/def2tzvp", "", "M062X def2-TZVP"},
		{"#p wB97XD/aug-cc-pVTZ opt freq", "", "WB97XD aug-cc-pVTZ"},
		{"# MP2/cc-pVTZ//HF/6-31G(d)", "", "MP2 cc-pVTZ"},
		{"# b3lyp/genecp opt pseudo=read", "General basis read from cards:  (5D, 7F)", "B3LYP"},
		{"# oniom(b3lyp/6-31g(d):uff) opt", "", ""},
		{"# b3lyp/chkbas geom=allcheck", "Standard basis: 6-311+G(d,p) (5D, 7F)\n Basis read from chk: \"a.chk\" (5D, 7F)", "B3LYP 6-311+G(d,p)"},
		{"# b3lyp/chkbas geom=allcheck", "", "B3LYP"},
		{"# bp86 TZVP pop=nbo", "Standard basis: TZVP (5D, 7F)", "BP86 TZVP"},
		{"# opt pop=(nbo, savenbo) pm6", "", ""},
	} {
		s := " Entering Gaussian System, Link 0=g16\n ------\n " + x[0] + "\n ------\n " + x[1] + "\n"
		if got := level("none.log", []byte(s)); got != x[2] {
			t.Errorf("%q: %q, not %q", x[0], got, x[2])
		}
	}
}

// The input beside the output gives what the output does not say, when both are of the same method.
func TestLevelFromInput(t *testing.T) {
	d := t.TempDir()
	put(t, d, "a.inp", "! NBO TightSCF def2-TZVP\n! PBE0\n* xyz 0 1\n")
	put(t, d, "b.gjf", "%chk=b.chk\n#p opt pop=nbo\n b3lyp/6-31+G(d)\n\ntitle\n\n0 1\n")
	put(t, d, "c.inp", "! BLYP def2-TZVP\n")
	for _, x := range [][3]string{
		{"a.out", "O R C A\n", "PBE0 def2-TZVP"},
		{"b.log", " Entering Gaussian System\n", "B3LYP 6-31+G(d)"},
		{"c.out", orcaOut("! PBE0 SomeBasis", ""), "PBE0"},
		{"d.out", "O R C A\n", ""},
	} {
		if got := level(filepath.Join(d, x[0]), []byte(x[1])); got != x[2] {
			t.Errorf("%s: %q, not %q", x[0], got, x[2])
		}
	}
}
