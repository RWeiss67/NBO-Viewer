# Files

Generate the NBO plot files, `.31` to `.46`, with the ORCA or Gaussian calculation, and keep them in the same folder as the output.

| File | Used for |
|---|---|
| `.out`, `.log` | energies, occupancies, hybrids, E(2), charges, spin densities, Wiberg indices |
| `.31` | geometry and basis set, required for the NBOs |
| `.36`, `.37` | PNBOs and NBOs |
| `.39` | NLMOs |
| `.33`, `.41` | NAOs and natural orbitals, when present |
| `.gbw` | Kohn–Sham orbitals of ORCA, with their energies |
| `.40` | molecular orbitals, with Gaussian or without a `.gbw` |
| `.46` | orbital names, when there is no output |
| `.molden`, `.molden.input` | molecular orbitals, without NBO |

A calculation without NBO opens on its `.gbw` or its Molden file alone, and shows its molecular orbitals. After xTB, the `.gbw` holds no orbitals.

---

← [Quickstart](quickstart.md) · [Contents](README.md) · [Explore](explore.md) →
