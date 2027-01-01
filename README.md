<p align="center"><img src="docs/banner.webp" width="900" alt="NBO Viewer. On the right, a molecule of acrylamide with three orbitals in green and dark blue: an opaque surface, a translucent surface and a mesh"></p>

# NBO Viewer: from NBO file to publication-quality figures

![Version](https://img.shields.io/badge/version-5.3.2-0f4a5f)
[![Licence](https://img.shields.io/badge/licence-MIT-2d7166)](LICENSE)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux-0f4a5f)
![Code](https://img.shields.io/badge/code-TypeScript%20%2F%20Go%20%2F%20CSS-2d7166)
![ORCA](https://img.shields.io/badge/ORCA-6.1-2d7166)
[![Manual](https://img.shields.io/badge/manual-read-0f4a5f)](docs/README.md)

![Explore: the lone pair of nitrogen and the π* orbital of formamide, with the list of orbitals and the choice of looks](docs/explore.webp)

NBO Viewer opens the results of a natural bond orbital (NBO) analysis made with ORCA or Gaussian and turns them into pictures and tables:
orbitals in 3D, donor–acceptor interactions, figures, delocalisation maps, and tables for a supporting information.
It is one file, for Windows and Linux. There is nothing to install and no cube file to prepare.

**What it does:**

- **Orbitals**: NBO, PNBO, NLMO, NAO, and the molecular orbitals of ORCA, Gaussian or a Molden file
- **Donor–acceptor pairs**: one click on a line of the E(2) table shows its two orbitals, in phase
- **Delocalisation map**: every interaction as arrows on the molecule, as arcs or as a matrix
- **Open shells**: α, β or both spins, in the lists, the map and the tables, with the spin density of each atom
- **Looks and palettes**: 20 looks, 19 palettes, 11 ways to draw the molecule
- **Ray tracing**: lobes, atoms and bonds shade and mirror each other, on the graphics card
- **Figures**: title, legend and arrows; the caption and the method are written for you
- **Tables for the SI**: one calculation or many, as Word, text, CSV or LaTeX
- **Export**: SVG, PNG at the width of a journal column, GLB for Blender and PowerPoint, cube

## Installation

**Windows 10 or 11**

1. Download the zip file of the [latest release](../../releases/latest) and unzip it.
2. Double-click **NBO Viewer.exe**. The program is not signed: if Windows shows a warning, choose *More info*, then *Run anyway*.
3. Drop an output, or the folder of a calculation, on the window.

**Linux** (x86_64 or arm64)

Unpack the archive of the [latest release](../../releases/latest) and run `./nbo-viewer`. Details are in the [manual](docs/installation.md#linux).

The strongest donor–acceptor interaction is shown straight away. The [manual](docs/README.md) explains the rest.

## Quick start

Generate the NBO plot files, `.31` to `.46`, with the ORCA or Gaussian calculation, and keep them in the same folder as the output.

The folder [`examples/formamide`](examples/README.md) holds a calculation to try: ORCA 6.1.1 with NBO 7.

Then open the output and press 1 to 4 to go from one workspace to the next: Explore, Figure, Map, Tables.

## Feature gallery

### Workspaces

| Figure | Map | Tables |
|---|---|---|
| ![Figure](docs/figure.webp) | ![Map](docs/map.webp) | ![Tables](docs/tables.webp) |

### Looks

| Veil | Full veil | Shiny | Studio | Film |
|:-:|:-:|:-:|:-:|:-:|
| <img src="web/public/looks/veil.webp" width="130" alt="Veil, a look"> | <img src="web/public/looks/veil2.webp" width="130" alt="Full veil, a look"> | <img src="web/public/looks/classic.webp" width="130" alt="Shiny, a look"> | <img src="web/public/looks/studio.webp" width="130" alt="Studio, a look"> | <img src="web/public/looks/film.webp" width="130" alt="Film, a look"> |

| Crystal | Opal | Glass | Porcelain | Softbox |
|:-:|:-:|:-:|:-:|:-:|
| <img src="web/public/looks/crystal.webp" width="130" alt="Crystal, a look"> | <img src="web/public/looks/opal.webp" width="130" alt="Opal, a look"> | <img src="web/public/looks/glass.webp" width="130" alt="Glass, a look"> | <img src="web/public/looks/porcelain.webp" width="130" alt="Porcelain, a look"> | <img src="web/public/looks/softbox.webp" width="130" alt="Softbox, a look"> |

| Matte clay | Silicone | Mesh | Cloud | Cel |
|:-:|:-:|:-:|:-:|:-:|
| <img src="web/public/looks/matte.webp" width="130" alt="Matte clay, a look"> | <img src="web/public/looks/silicone.webp" width="130" alt="Silicone, a look"> | <img src="web/public/looks/wire.webp" width="130" alt="Mesh, a look"> | <img src="web/public/looks/cloud.webp" width="130" alt="Cloud, a look"> | <img src="web/public/looks/cel.webp" width="130" alt="Cel, a look"> |

| Ink | Night | Classic 2D | Flat 2D | Ink 2D |
|:-:|:-:|:-:|:-:|:-:|
| <img src="web/public/looks/print.webp" width="130" alt="Ink, a look"> | <img src="web/public/looks/night.webp" width="130" alt="Night, a look"> | <img src="web/public/looks/fig-default.webp" width="130" alt="Classic 2D, a look"> | <img src="web/public/looks/fig-flat.webp" width="130" alt="Flat 2D, a look"> | <img src="web/public/looks/fig-ink.webp" width="130" alt="Ink 2D, a look"> |

### Molecules

| Tapered | Two lights | Stick | Ball |
|:-:|:-:|:-:|:-:|
| <img src="web/public/models/taper.webp" width="130" alt="Tapered, a way to draw the molecule"> | <img src="web/public/models/lamps.webp" width="130" alt="Two lights, a way to draw the molecule"> | <img src="web/public/models/stick.webp" width="130" alt="Stick, a way to draw the molecule"> | <img src="web/public/models/ball.webp" width="130" alt="Ball, a way to draw the molecule"> |

| Pale bonds | Line | Ball & Stick | Flat |
|:-:|:-:|:-:|:-:|
| <img src="web/public/models/pale.webp" width="130" alt="Pale bonds, a way to draw the molecule"> | <img src="web/public/models/wire.webp" width="130" alt="Line, a way to draw the molecule"> | <img src="web/public/models/bs.webp" width="130" alt="Ball & Stick, a way to draw the molecule"> | <img src="web/public/models/flat.webp" width="130" alt="Flat, a way to draw the molecule"> |

| Etched | Charcoal | Graphite |   |
|:-:|:-:|:-:|:-:|
| <img src="web/public/models/etched.webp" width="130" alt="Etched, a way to draw the molecule"> | <img src="web/public/models/charcoal.webp" width="130" alt="Charcoal, a way to draw the molecule"> | <img src="web/public/models/graphite.webp" width="130" alt="Graphite, a way to draw the molecule"> |   |

## Compatibility

| Program | Version | What is read |
|---|---|---|
| ORCA | 6.1 | output, NBO files, `.gbw` |
| Gaussian | 03, 09, 16 | output (from Gaussian 94), NBO files |
| Molden files | – | molecular orbitals, without NBO |
| NBO | 3.1, 5, 7.0 | analysis in the output; orbital files of NBO 5 and 7.0 |

Closed and open shells are read. Basis sets with h functions are not read yet.
See [which files it needs](docs/files.md).

## Build from source

Go 1.26, Node 20 or later, and Python 3:

```
./build.sh          # Windows: dist/NBO Viewer.exe
./build.sh all      # Linux and macOS too
tools/linux/pack.sh # the Linux archives, after build.sh all
go test ./engine    # tests, on fabricated files
```

`engine/` reads the files and computes; `web/` is the interface (TypeScript, Preact, WebGL 2); `tools/icons.mjs` draws the icons;
`cmd/nboviewer/` is the window and the local server that joins them; `cmd/nbocheck/` checks a folder of calculations.
Nothing leaves the computer: the server only answers its own window.

## Citation

If NBO Viewer is used in your work, please cite the program and its version:

> R. Weiss, *NBO Viewer*, version 5.3.2, CARMeN Institute, UMR CNRS 6064, Université de Caen Normandie, **2027**, https://github.com/RWeiss67/NBO-Viewer.

## Acknowledgements

NBO Viewer relies on the work of these open-source projects.

Key dependencies:

- [Go](https://go.dev/) and [golang.org/x/sys](https://pkg.go.dev/golang.org/x/sys): language and standard library of the program, and calls to the Windows system
- [go-webview2](https://github.com/wailsapp/go-webview2), by John Chadwick, Serge Zaitsev and the Wails project: the window of the Windows version
- [Preact](https://preactjs.com/) and [@preact/signals](https://github.com/preactjs/signals): the interface
- [Geist and Geist Mono](https://github.com/vercel/geist-font), by Vercel and basement.studio: the fonts, and the letters of the logo

Their licences are listed in [THIRD-PARTY.md](THIRD-PARTY.md); the full texts are in [`licenses/`](licenses).

## Licence and credits

[MIT](LICENSE), © 2026 Robin Weiss.

NBO Viewer is written by Robin Weiss, [Weiss Research Group](https://weisslab.eu/), CARMeN Institute, Caen, with the assistance of AI for the code.
Questions and bug reports are welcome in the [issues](../../issues).
NBO is a program of the Theoretical Chemistry Institute, University of Wisconsin. NBO Viewer is an independent program: it does not contain NBO,
is not NBOView, and is neither affiliated with nor endorsed by the authors of NBO. ORCA, Gaussian and the other programs named here belong to their owners.
