/** colours close to the CPK convention and covalent radii (angstrom, Cordero et al. 2008) */
const T: Record<string, [string, number, number]> = {
  H: ['#f2f3f5', .31, 1.1], He: ['#d9ffff', .28, 1.4], Li: ['#b07fe8', 1.28, 1.8], Be: ['#b9e600', .96, 1.5], B: ['#f2a7a0', .84, 1.9], C: ['C', .76, 1.7], N: ['#3557e0', .71, 1.55], O: ['#e23b2e', .66, 1.52], F: ['#6fcf57', .57, 1.47], Ne: ['#b3e3f5', .58, 1.54],
  Na: ['#9a5ce0', 1.66, 2.27], Mg: ['#7ed321', 1.41, 1.73], Al: ['#b9a3a3', 1.21, 1.84], Si: ['#dfb98a', 1.11, 2.1], P: ['#f08a24', 1.07, 1.8], S: ['#e8c62e', 1.05, 1.8], Cl: ['#35b84b', 1.02, 1.75], Ar: ['#80d1e3', 1.06, 1.88], K: ['#8a40d0', 2.03, 2.75], Ca: ['#5fd32a', 1.76, 2.31],
  Fe: ['#d9682f', 1.32, 2], Co: ['#e58aa0', 1.26, 2], Ni: ['#58c958', 1.24, 1.63], Cu: ['#c07a3a', 1.32, 1.4], Zn: ['#7c80b0', 1.22, 1.39], Ga: ['#c28f8f', 1.22, 1.87], Ge: ['#668f8f', 1.2, 2.11], As: ['#b27fe0', 1.19, 1.85], Se: ['#e09a1a', 1.2, 1.9], Br: ['#a5402f', 1.2, 1.85],
  Ru: ['#2f8f8f', 1.46, 2], Rh: ['#1f8096', 1.42, 2], Pd: ['#1f7088', 1.39, 1.63], Ag: ['#b9bfc7', 1.45, 1.72], Cd: ['#e6cf7a', 1.44, 1.58], In: ['#a67573', 1.42, 1.93], Sn: ['#668089', 1.39, 2.17], Sb: ['#9a63b5', 1.39, 2.06], Te: ['#b98a4e', 1.38, 2.06], I: ['#8a2fa0', 1.39, 1.98], Xe: ['#429eb0', 1.4, 2.16],
  Ir: ['#175487', 1.41, 2], Pt: ['#c0c3cc', 1.36, 1.75], Au: ['#e8b923', 1.36, 1.66], Hg: ['#b8b8d0', 1.32, 1.55], Tl: ['#a6544d', 1.45, 1.96], Pb: ['#575961', 1.46, 2.02], Bi: ['#9e4fb5', 1.48, 2.07],
};
export const element = (s: string) => { const e = T[s] ?? ['#d96fb0', 1.4, 2]; return { color: e[0], cov: e[1], vdw: e[2] }; };
/** drawing radius before the look's atom scale: between covalent and van der Waals */
export const drawRadius = (s: string) => { const e = element(s); return s === 'H' ? .92 : .55 * e.vdw + .75 * e.cov; };
