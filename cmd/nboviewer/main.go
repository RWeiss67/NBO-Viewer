// NBO Viewer: natural bond orbitals, exactly as NBO 7 writes them.
package main

import (
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
)

const (
	appName = "NBO Viewer"
	version = "5.3.2"
	// settings and log, apart from those of NBO Viewer 4
	settings = "NBO Viewer 5"
)

func main() {
	browser := flag.Bool("browser", false, "open in the default web browser instead of a window")
	serve := flag.String("serve", "", "only serve the interface on this address, for example 127.0.0.1:8137")
	flag.Usage = func() {
		fmt.Fprintf(os.Stderr, "%s %s\n\nUsage: nboviewer [options] [ORCA or Gaussian output, FILE.31, .molden.input or folder]\n\n", appName, version)
		flag.PrintDefaults()
	}
	flag.Parse()
	logf, err := os.OpenFile(filepath.Join(configDir(), "nboviewer.log"), os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err == nil {
		log.SetOutput(logf)
	}
	log.Printf("%s %s, %s/%s, %d threads", appName, version, runtime.GOOS, runtime.GOARCH, runtime.NumCPU())
	first := ""
	if flag.NArg() > 0 {
		first, _ = filepath.Abs(flag.Arg(0))
	}
	s, err := newServer(*serve, first)
	if err != nil {
		fatal(err.Error())
	}
	if *serve != "" {
		fmt.Println(s.url())
		select {}
	}
	if *browser {
		openBrowser(s.url())
		s.waitIdle()
		return
	}
	runWindow(s)
	s.savePrefs()
}

func configDir() string {
	d, err := os.UserConfigDir()
	if err != nil {
		d = os.TempDir()
	}
	d = filepath.Join(d, settings)
	_ = os.MkdirAll(d, 0o755)
	return d
}
