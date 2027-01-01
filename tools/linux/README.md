# NBO Viewer for Linux

NBO Viewer opens the results of an NBO analysis (ORCA or Gaussian) and turns them into pictures: orbitals in 3D, donor–acceptor
interactions, figures, delocalisation maps and tables. One file, nothing to install.

```
./nbo-viewer                    # or: ./nbo-viewer path/to/folder
./install.sh                    # optional: an entry in the menu of applications, for this account only
./install.sh remove             # takes it away; your settings are kept
```

- **Window**: that of an installed Chrome, Chromium, Edge or Brave. Without one of them, NBO Viewer opens in the default browser.
- **Choosing files**: `zenity` gives the usual dialogs. Without it, drop files on the window or choose them in the list of the program.
- **Graphics**: any driver with WebGL 2. Without a graphics card the processor draws, more slowly and without ray tracing.
  The first time a look is used, the card may need up to half a minute to get ready; the usual drawing is there meanwhile.
- **Which archive**: `x86_64` for Intel and AMD processors, `arm64` for ARM.

Licences of the components: THIRD-PARTY.md.
