package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// The settings that the user names and saves: one readable file each, in a
// folder of the program, so that they follow it to another computer.
const presetFolder = "My settings"

type preset struct {
	Name string          `json:"name"`
	Data json.RawMessage `json:"data"`
}

// presetDirs lists the folder beside the program first; the second one serves
// when the program sits where nobody may write.
func presetDirs() []string {
	var l []string
	if exe, err := os.Executable(); err == nil {
		if p, e := filepath.EvalSymlinks(exe); e == nil {
			exe = p
		}
		l = append(l, filepath.Join(filepath.Dir(exe), presetFolder))
	}
	return append(l, filepath.Join(configDir(), presetFolder))
}

var badName = regexp.MustCompile(`[<>:"/\\|?*\x00-\x1f]+`)

func presetFile(name string) (string, error) {
	n := strings.Trim(strings.Join(strings.Fields(badName.ReplaceAllString(name, " ")), " "), " .")
	if n == "" {
		return "", errors.New("give a name to these settings")
	}
	if r := []rune(n); len(r) > 60 {
		n = string(r[:60])
	}
	if u := strings.ToUpper(n); regexp.MustCompile(`^(CON|PRN|AUX|NUL|COM\d|LPT\d)$`).MatchString(u) {
		n += " settings"
	}
	return n + ".json", nil
}

func (s *server) presets(http.ResponseWriter, *http.Request) (any, error) {
	out, seen := []preset{}, map[string]bool{}
	for _, d := range presetDirs() {
		l, _ := filepath.Glob(filepath.Join(d, "*.json"))
		for _, f := range l {
			raw, err := os.ReadFile(f)
			var p preset
			if err != nil || json.Unmarshal(raw, &p) != nil || len(p.Data) == 0 {
				log.Printf("settings %s: not readable", f)
				continue
			}
			p.Name = strings.TrimSuffix(filepath.Base(f), ".json")
			if !seen[p.Name] {
				seen[p.Name] = true
				out = append(out, p)
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out, nil
}

func (s *server) savePreset(_ http.ResponseWriter, r *http.Request) (any, error) {
	var p preset
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(&p); err != nil {
		return nil, err
	}
	f, err := presetFile(p.Name)
	if err != nil {
		return nil, err
	}
	p.Name = strings.TrimSuffix(f, ".json")
	raw, err := json.MarshalIndent(p, "", " ")
	if err != nil {
		return nil, err
	}
	for _, d := range presetDirs() {
		if err = os.MkdirAll(d, 0o755); err != nil {
			continue
		}
		path := filepath.Join(d, f)
		if err = os.WriteFile(path+".tmp", raw, 0o644); err != nil {
			continue
		}
		if err = os.Rename(path+".tmp", path); err == nil {
			return map[string]string{"name": p.Name, "path": path}, nil
		}
	}
	return nil, err
}

func (s *server) dropPreset(_ http.ResponseWriter, r *http.Request) (any, error) {
	var p preset
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&p); err != nil {
		return nil, err
	}
	f, err := presetFile(p.Name)
	if err != nil {
		return nil, err
	}
	for _, d := range presetDirs() {
		if e := os.Remove(filepath.Join(d, f)); e != nil && !os.IsNotExist(e) {
			err = e
		}
	}
	return true, err
}
