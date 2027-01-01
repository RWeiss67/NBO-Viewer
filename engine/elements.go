package engine

import "strings"

var symbols = strings.Fields("X H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og")

// Symbol returns the element symbol for an atomic number.
func Symbol(z int) string {
	if z < 0 || z >= len(symbols) {
		return "X"
	}
	return symbols[z]
}

// Number returns the atomic number for a symbol, 0 when unknown.
func Number(s string) int {
	for i, x := range symbols {
		if strings.EqualFold(x, s) && i > 0 {
			return i
		}
	}
	return 0
}
