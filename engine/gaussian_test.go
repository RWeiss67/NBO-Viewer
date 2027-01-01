package engine

import (
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const rule = " ---------------------------------------------------------------------------\n"

func put(t *testing.T, dir, name, s string) string {
	t.Helper()
	p := filepath.Join(dir, name)
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

// gaussianBasis: one carbon-like atom with an sp shell, the labels 51 and 151 of
// NBO 7, Cartesian and spherical functions. fac is what the program adds to the
// coefficients of l = 0 to 4, beyond the norm of the primitive.
func gaussianBasis(x string, fac [5]float64) string {
	var b strings.Builder
	b.WriteString(" title of the job\n Basis set information needed for plotting orbitals\n" + rule + "      2     8     8\n" + rule)
	fmt.Fprintf(&b, "    6  %s  1.000000000  2.000000000\n    1  0.500000000  0.000000000 -1.000000000\n%s", x, rule)
	for i, s := range []string{"1 101 102 103", "51", "151 152 153", "201 202 203 204 205 206", "251 252 253 254 255",
		"301 302 303 304 305 306 307 308 309 310", "351 352 353 354 355 356 357", "401 402 403 404 405 406 407 408 409 410 411 412 413 414 415"} {
		f := strings.Fields(s)
		at := 1
		if i == 1 {
			at = 2
		}
		fmt.Fprintf(&b, "  %d  %d  %d  1\n", at, len(f), i+1)
		for len(f) > 0 {
			n := min(10, len(f))
			b.WriteString("  " + strings.Join(f[:n], "  ") + "\n")
			f = f[n:]
		}
	}
	b.WriteString(rule)
	ex := []float64{.8, 1.1, .9, .8, .7, 1.2, .6, .9}
	for _, a := range ex {
		fmt.Fprintf(&b, "%18.9E", a)
	}
	b.WriteString("\n")
	for l, df := 0, []float64{1, 1, 3, 15, 105}; l < 5; l++ {
		b.WriteString("\n")
		for _, a := range ex { // norm of a primitive x^l
			c := math.Pow(2*a/math.Pi, .75) * math.Pow(4*a, float64(l)/2) / math.Sqrt(df[l]) * fac[l]
			fmt.Fprintf(&b, "%18.9E", c)
		}
		b.WriteString("\n")
	}
	return b.String()
}

func TestGaussianBasis(t *testing.T) {
	dir := t.TempDir()
	for k, fac := range [][5]float64{{1, 1, 1, 1, 1}, {1, 1, 1.7320508, 3.8729833, 10.246951}, {1, 1, .5, .5, .5}} {
		b, err := ReadBasis(put(t, dir, "a.31", gaussianBasis("0.000000000", fac)))
		if err != nil {
			t.Fatal(err)
		}
		if b.N != 4+1+3+6+5+10+7+15 {
			t.Fatalf("%d functions", b.N)
		}
		S := OverlapMatrix(b)
		for i := 0; i < b.N; i++ {
			if d := math.Abs(S[i*b.N+i] - 1); d > 1e-6 {
				t.Errorf("convention %d, function %d: norm off by %.1e", k, i+1, d)
			}
		}
	}
}

// NBO 3.1 prints **** for coordinates below -10 A: they come from the output.
func TestLostCoordinates(t *testing.T) {
	dir := t.TempDir()
	put(t, dir, "A.31", gaussianBasis("************", [5]float64{1, 1, 1, 1, 1}))
	n := 51
	m := " t\n MOs in the AO basis:\n" + rule
	for i := 0; i < n; i++ {
		for j := 0; j < n; j++ {
			v := 0.
			if i == j {
				v = 1
			}
			m += fmt.Sprintf("%15.9f", v)
		}
		m += "\n"
	}
	put(t, dir, "A.40", m)
	if _, err := Open(dir); err == nil || !strings.Contains(err.Error(), "******") {
		t.Fatalf("without the output: %v", err)
	}
	geo := func(x float64) string {
		return "                         Standard orientation:\n -----\n Center\n Number\n -----\n" +
			fmt.Sprintf("      1          6           0      %.6f    1.000000    2.000000\n      2          1           0        0.500000    0.000000   -1.000000\n -----\n", x)
	}
	put(t, dir, "a.log", " Entering Gaussian System\n"+geo(-11.5)+geo(-12.345678)+strings.Replace(geo(-13), "2.000000", "2.100000", 1)+" Normal termination of Gaussian 16\n")
	c, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if x := c.Basis.Atoms[0].PosAng[0]; x != -12.345678 {
		t.Fatalf("x = %v", x)
	}
}

const nbo31 = ` Entering Gaussian System, Link 0=g16
 Gaussian 16:  ES64L-G16RevC.01  3-Jul-2019
 ----------------------------------------------------------------------
 #p opt rb3lyp/6-311+g(d,p) empiricaldispersion=gd3bj scf=tight pop=nbo
 read
 ----------------------------------------------------------------------
 Charge =  0 Multiplicity = 1
 SCF Done:  E(RB3LYP) =  -100.123456789     A.U. after    9 cycles
 Alpha  occ. eigenvalues --  -19.19565-100.13911 -10.32364 -10.20055  -1.10413
 Alpha  occ. eigenvalues --   -1.01398
 Alpha virt. eigenvalues --    0.00979   0.07432
          Condensed to atoms (all electrons):
 ******************************Gaussian NBO Version 3.1******************************
             N A T U R A L   A T O M I C   O R B I T A L   A N D
 ******************************Gaussian NBO Version 3.1******************************
 NATURAL POPULATIONS:  Natural atomic orbital occupancies
     1    C    1  S      Cor( 1S)     2.00000     -10.14560
     2    C    1  px     Val( 2p)     1.00000      -0.39262

     3    C    2  dxy    Ryd( 3d)     0.81700       0.06189
 Summary of Natural Population Analysis:
    Atom  No    Charge         Core      Valence    Rydberg      Total
      C    1   -0.10000      2.00000     4.10000    0.00000     6.10000
      C    2    0.10000      2.00000     3.90000    0.00000     5.90000
   * Total *    0.00000      4.00000     8.00000    0.00000    12.00000
    Atom  No          Natural Electron Configuration
      C    1      [core]2S( 1.10)2p( 3.00)
      C    2      [core]2S( 1.00)2p( 2.90)
 NATURAL BOND ORBITAL ANALYSIS:
   Total Lewis              11.90000 ( 99.167% of  12)
       (Occupancy)   Bond orbital/ Coefficients/ Hybrids
     1. (1.95000) BD ( 1) C   1 - C   2
                ( 51.00%)   0.7141* C   1 s( 30.00%)p 2.33( 70.00%)
                ( 49.00%)   0.7000* C   2 s( 28.00%)p 2.57( 72.00%)
     2. (1.90000) LP ( 1) C   1           s( 40.00%)p 1.50( 60.00%)
     3. (0.20000) LP*( 1) C   2           s(  0.00%)p 1.00(100.00%)
     4. (0.01000) RY*( 1) C   2           s( 10.00%)p 9.00( 90.00%)
     5. (0.10000) BD*( 1) C   1 - C   2
                ( 49.00%)   0.7000* C   1 s( 30.00%)p 2.33( 70.00%)
                ( 51.00%)  -0.7141* C   2 s( 28.00%)p 2.57( 72.00%)
 NHO Directionality and "Bond Bending" (deviations from line of nuclear centers)
 Second Order Perturbation Theory Analysis of Fock Matrix in NBO Basis
     Threshold for printing:   0.50 kcal/mol
 within unit  1
   1. BD (   1) C   1 - C   2        /  4. RY*(   1) C   2                    1.25    1.73    0.033
   2. LP (   1) C   1                /  5. BD*(   1) C   1 - C   2           12.50    0.50    0.070
   5. BD*(   1) C   1 - C   2        /  3. LP*(   1) C   2                  250.00    0.01    0.080
 Natural Bond Orbitals (Summary):
 Molecular unit  1  (C2)
     1. BD (   1) C   1 - C   2          1.95000    -0.77653  4(g)
     2. LP (   1) C   1                  1.90000    -0.40000  5(g)
     3. LP*(   1) C   2                  0.20000     0.10000
     4. RY*(   1) C   2                  0.01000     0.95000
     5. BD*(   1) C   1 - C   2          0.10000     0.10000  3(v)
 Normal termination of Gaussian 16 at Tue Jan  1 00:00:00 2030.
`

func TestNBO31Output(t *testing.T) {
	p := put(t, t.TempDir(), "a.log", nbo31)
	r, err := ReadReport(p)
	if err != nil {
		t.Fatal(err)
	}
	got := fmt.Sprintf("%s|%s|%s|%d|%d|%.4f|%v|%v|%v", r.Program, r.Method, r.NBOVers, *r.Charge, *r.Mult, *r.Energy, r.Finished, r.Lewis, r.Units)
	if want := "Gaussian 16 C.01|B3LYP 6-311+G(d,p)|3.1|0|1|-100.1235|true|99.167|[C2]"; got != want {
		t.Errorf("head\n %s\n %s", got, want)
	}
	if len(r.NBOs) != 5 || r.NBOs[2].Type != "LV" || r.NBOs[3].Type != "RY" || len(r.NBOs[0].Hybrids) != 2 || *r.NBOs[1].E != -.4 {
		t.Errorf("NBOs %+v", r.NBOs)
	}
	if len(r.E2) != 2 || r.E2[1].Acceptor != 5 || r.E2[1].E != 12.5 || len(r.Notes) != 1 {
		t.Errorf("E2 %+v, notes %v", r.E2, r.Notes)
	}
	if len(r.NPA) != 2 || r.NPA[1].Q != .1 || r.NPA[0].Conf == "" {
		t.Errorf("NPA %+v", r.NPA)
	}
	if en, occ := OrbitalEnergies(p); len(en) != 8 || en[1] != -100.13911 || occ[5] != 2 || occ[6] != 0 {
		t.Errorf("energies %v %v", en, occ)
	}
	if n := naoNames(p); fmt.Sprint(n) != "[C1(1s) C1(2px) C2(3dxy)]" {
		t.Errorf("names %v", n)
	}
}

// An open shell: each spin has its matrix, its occupancies and its integer tables.
func TestOpenShellOrbitals(t *testing.T) {
	half := "  0.6  0.8\n  0.8 -0.6\n  1.0  0.1\n  1  2\n  0  0\n"
	o, err := ReadOrbitals(put(t, t.TempDir(), "a.37", " t\n NBOs in the AO basis:\n"+rule+" ALPHA SPIN\n"+half+" BETA  SPIN\n"+half), "NBO", 2)
	if err != nil {
		t.Fatal(err)
	}
	if o.NOrb != 4 || o.Beta != 2 || len(o.Occ) != 4 || o.Row(3)[1] != -.6 {
		t.Fatalf("%+v", o)
	}
}

// The report of an open shell: two sets of NBOs and of E(2) lines, a spin density that NBO 3.1 leaves
// to the reader, and bonds that both spins have to agree on before they are drawn double.
func TestOpenShellReport(t *testing.T) {
	head := " Entering Gaussian System\n Gaussian 16:  ES64L-G16RevC.01  3-Jul-2019\n ----------\n # hf/sto-3g pop=nbo\n ----------\n    Charge = 0 Multiplicity = 2\n SCF Done:  E(UHF) =  -1.5     A.U. after    9 cycles\n ******************************Gaussian NBO Version 3.1******************************\n NATURAL POPULATIONS:  Natural atomic orbital occupancies\n"
	pop := func(a, b string) string {
		return " Summary of Natural Population Analysis:\n      C    1    0.00000      0.00000     " + a + "    0.00000     " + a + "\n      C    2    0.00000      0.00000     " + b + "    0.00000     " + b + "\n   * Total *    0.0\n"
	}
	set := func(spin, second, e string) string {
		return " ***** " + spin + " spin orbitals *****\n" + map[string]string{"Alpha": pop("3.50000", "3.25000"), "Beta ": pop("2.75000", "3.00000")}[spin] +
			" Second Order Perturbation Theory Analysis of Fock Matrix in NBO Basis\n   1. BD (   1) C   1 - C   2        /  2. " + second + "   " + e + "    1.73    0.033\n" +
			" Natural Bond Orbitals (Summary):\n     1. BD (   1) C   1 - C   2          0.95000    -0.77653\n     2. " + second + "          0.90000    -0.40000\n"
	}
	r, err := ReadReport(put(t, t.TempDir(), "a.log", head+pop("6.25000", "6.25000")+set("Alpha", "BD (   2) C   1 - C   2", "1.25")+set("Beta ", "LP (   1) C   1        ", "2.50")))
	if err != nil {
		t.Fatal(err)
	}
	if !r.Open || r.Method != "UHF STO-3G" || r.Mult == nil || *r.Mult != 2 || len(r.NBOs) != 4 || len(r.E2) != 2 || r.E2[1].Spin != "β" || r.E2[1].E != 2.5 {
		t.Fatalf("%+v", r)
	}
	if r.NPA[0].Q != 0 || r.NPA[0].Tot != 6.25 || r.NPA[0].Spin != .75 || r.NPA[1].Spin != .25 {
		t.Errorf("spin densities %+v", r.NPA)
	}
}
