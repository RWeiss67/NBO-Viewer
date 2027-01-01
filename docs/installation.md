# Installation

NBO Viewer runs on Windows 10 and 11, and on Linux. It is one file: there is nothing to install, no Python and no cube file.

## Windows

1. Download the zip file of the [latest release](../../../releases/latest) and unzip it.
2. Double-click **NBO Viewer.exe**.

The program is not signed. If Windows warns about an unknown publisher, choose *More info*, then *Run anyway*.

## Linux

1. Download the archive of the [latest release](../../../releases/latest): `x86_64` for Intel and AMD processors, `arm64` for ARM.
2. Unpack it and start the program:

```
tar xzf NBO-Viewer-5.3.2-linux-x86_64.tar.gz
cd nbo-viewer-5.3.2
./nbo-viewer
```

`./install.sh` adds an entry to the menu of applications, for your account only; `./install.sh remove` takes it away.
The window is that of an installed Chrome, Chromium, Edge or Brave. Without one of them, NBO Viewer opens in the default browser.
`zenity` gives the usual dialogs to choose a file; without it, drop the files on the window.

## Your data

Nothing leaves the computer: calculations are read where they are, and are never changed.

---

[Contents](README.md) · [Quickstart](quickstart.md) →
