//go:build !windows

package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
)

func fatal(m string) { fmt.Fprintln(os.Stderr, appName+": "+m); os.Exit(1) }

func openBrowser(u string) {
	c := "xdg-open"
	if runtime.GOOS == "darwin" {
		c = "open"
	}
	if exec.Command(c, u).Start() != nil {
		fmt.Println("Open this address in a browser:", u)
	}
}

// runWindow uses an installed Chromium-family browser as a plain window, with
// its own profile; otherwise the default browser. Drivers on the blocklist are
// tried all the same, and without a graphics card the processor draws: the window
// shows nothing but this program.
func runWindow(s *server) {
	var c []string
	if runtime.GOOS == "darwin" {
		for _, n := range []string{"Google Chrome", "Microsoft Edge", "Chromium", "Brave Browser"} {
			c = append(c, "/Applications/"+n+".app/Contents/MacOS/"+n)
		}
	} else {
		for _, n := range []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"} {
			if p, err := exec.LookPath(n); err == nil {
				c = append(c, p)
			}
		}
	}
	for _, p := range c {
		if _, err := os.Stat(p); err == nil {
			cmd := exec.Command(p, "--app="+s.url(), "--user-data-dir="+filepath.Join(configDir(), "window"), "--no-first-run", "--no-default-browser-check", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader", "--window-size=1440,900")
			if cmd.Run() == nil {
				return
			}
		}
	}
	openBrowser(s.url())
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt)
	go func() { <-sig; s.savePrefs(); os.Exit(0) }()
	s.waitIdle()
}

func nativeDialogs() bool {
	if runtime.GOOS == "darwin" {
		return true
	}
	_, err := exec.LookPath("zenity")
	return err == nil && (os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != "")
}
func run(n string, a ...string) (string, error) {
	b, err := exec.Command(n, a...).Output()
	var x *exec.ExitError
	if errors.As(err, &x) {
		return "", nil // cancelled
	}
	return strings.TrimRight(string(b), "\n"), err
}
func chooseFile(folder bool) (string, error) {
	if runtime.GOOS == "darwin" {
		if folder {
			return run("osascript", "-e", "POSIX path of (choose folder)")
		}
		return run("osascript", "-e", "POSIX path of (choose file)")
	}
	a := []string{"--file-selection", "--title=Open a calculation"}
	if folder {
		a = append(a, "--directory")
	}
	return run("zenity", a...)
}
func chooseSave(name string) (string, error) {
	if runtime.GOOS == "darwin" {
		return run("osascript", "-e", fmt.Sprintf("POSIX path of (choose file name default name %q)", name))
	}
	// zenity 4.0 leaves the name empty: the title tells it, and the extension is added when it is not typed
	p, err := run("zenity", "--file-selection", "--save", "--confirm-overwrite", "--title=Save "+name, "--filename="+name)
	return withExt(p, filepath.Ext(name)), err
}

// withExt adds the extension to a path without one. The dialog has not seen that
// name: a file that has it already is kept, and the new one gets a number.
func withExt(path, ext string) string {
	if path == "" || ext == "" || strings.EqualFold(filepath.Ext(path), ext) {
		return path
	}
	out := path + ext
	for k := 2; ; k++ {
		if _, err := os.Stat(out); err != nil {
			return out
		}
		out = fmt.Sprintf("%s (%d)%s", path, k, ext)
	}
}

func revealWindows(string) error { return nil }
