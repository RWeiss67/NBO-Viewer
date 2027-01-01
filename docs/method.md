# Method

## What is read, and what is computed

*Read from the output, never recomputed:* energies, occupancies, hybrid compositions, E(2), natural charges, Wiberg indices.

*Computed from the plot files:* the orbitals themselves. Amplitudes and gradients are analytic, and each vertex of a surface is moved onto the exact isovalue: there is no smoothing and no interpolation between grid points.

Every piece of an isosurface is drawn. *Hide the small lobes inside atoms* leaves out the closed pieces within about 0.6 Å of a nucleus; say so in the caption when it is on.

σ and π labels come from the hybrids: a bond whose hybrids hold less than 3 % of s character is called π. This is a rule of this program, not of NBO.

## Limits

- NBO 3.1 also prints E(2) lines whose donor is an antibond, a Rydberg orbital or a lone vacancy; NBO 6 and 7 do not. They are left out, and their number is given in the notes of the calculation. RY\* and LP\* of NBO 3.1 and 5 are written RY and LV, as in NBO 6 and 7.
- Basis sets with h functions are not read.
- The phases of spherical g functions were not checked, with any program.
- `.fchk` and `.47` files are not opened.

---

← [Settings](settings.md) · [Contents](README.md) · [Troubleshooting](troubleshooting.md) →
