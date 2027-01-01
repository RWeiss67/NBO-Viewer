# Troubleshooting

- **Windows warns about an unknown publisher.** The program is not signed. Choose *More info*, then *Run anyway*.
- **There are no NBOs, only molecular orbitals.** The plot files, `.31` to `.46`, are missing or are not beside the output.
- **The E(2) list or the map is empty.** Both are read from the output: keep the `.out` or `.log` beside the plot files.
- **The tables are ignored.** The output has another number of atoms than the plot files: it belongs to another calculation.
- **Ray tracing says "Not on this computer".** The graphics card is missing or refused; the usual drawing is used. If the card returned an empty picture, *Try again* in the card *Ray tracing* makes another attempt.
- **The ray-traced picture comes late.** The first time a look is used, the graphics card may need up to half a minute to get ready. The next times it is immediate.

---

← [Method](method.md) · [Contents](README.md)
