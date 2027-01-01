package main

import (
	"bytes"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"math"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"nboviewer/engine"
)

type server struct {
	token string
	addr  string
	first string

	mu     sync.Mutex
	calcs  map[string]*engine.Calc
	stamps map[string]string // size and time of the files of each calculation when it was read
	order  []string
	prefs  map[string]json.RawMessage
	seen   atomic.Int64
}

func newServer(addr, first string) (*server, error) {
	if addr == "" {
		addr = "127.0.0.1:0"
	}
	l, err := net.Listen("tcp", addr)
	if err != nil {
		return nil, err
	}
	b := make([]byte, 16)
	if _, err = rand.Read(b); err != nil {
		return nil, err
	}
	s := &server{token: hex.EncodeToString(b), addr: l.Addr().String(), first: first, calcs: map[string]*engine.Calc{}, prefs: map[string]json.RawMessage{}}
	if raw, e := os.ReadFile(s.prefsPath()); e == nil {
		if json.Unmarshal(raw, &s.prefs) != nil {
			s.prefs = map[string]json.RawMessage{}
		}
	}
	s.seen.Store(time.Now().Unix())
	go func() { log.Println(http.Serve(l, s.routes())) }()
	return s, nil
}

func (s *server) url() string { return "http://" + s.addr + "/?k=" + s.token }

func (s *server) prefsPath() string { return filepath.Join(configDir(), "settings.json") }

func (s *server) savePrefs() {
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, _ := json.MarshalIndent(s.prefs, "", " ")
	tmp := s.prefsPath() + ".tmp"
	if os.WriteFile(tmp, raw, 0o644) == nil {
		_ = os.Rename(tmp, s.prefsPath())
	}
}

func (s *server) waitIdle() {
	for {
		time.Sleep(5 * time.Second)
		if time.Now().Unix()-s.seen.Load() > 40 {
			return
		}
	}
}

type handler func(w http.ResponseWriter, r *http.Request) (any, error)

func (s *server) routes() http.Handler {
	mux := http.NewServeMux()
	sub, _ := fs.Sub(uiFiles, "ui")
	files := http.FileServerFS(sub)
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("k") == s.token {
			http.SetCookie(w, &http.Cookie{Name: "nbov", Value: s.token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' data: blob:")
		files.ServeHTTP(w, r)
	})
	api := func(p string, h handler) {
		mux.HandleFunc(p, func(w http.ResponseWriter, r *http.Request) {
			s.seen.Store(time.Now().Unix())
			c, err := r.Cookie("nbov")
			// a page of another local port carries the cookie: only this server's own pages may call
			if o := r.Header.Get("Origin"); o != "" && o != "http://"+s.addr {
				http.Error(w, `{"error":"not allowed"}`, http.StatusForbidden)
				return
			}
			if f := r.Header.Get("Sec-Fetch-Site"); f != "" && f != "same-origin" && f != "none" {
				http.Error(w, `{"error":"not allowed"}`, http.StatusForbidden)
				return
			}
			if err != nil || c.Value != s.token || r.Host != s.addr {
				http.Error(w, `{"error":"not allowed"}`, http.StatusForbidden)
				return
			}
			defer func() {
				if x := recover(); x != nil {
					log.Printf("%s: %v\n%s", r.URL.Path, x, debug.Stack())
					w.WriteHeader(500)
					_ = json.NewEncoder(w).Encode(map[string]string{"error": fmt.Sprintf("Internal error: %v", x)})
				}
			}()
			v, err := h(w, r)
			if err != nil {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusUnprocessableEntity)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
				return
			}
			if v != nil {
				w.Header().Set("Content-Type", "application/json")
				_ = json.NewEncoder(w).Encode(v)
			}
		})
	}
	api("GET /api/state", s.state)
	api("POST /api/prefs", s.setPrefs)
	api("GET /api/presets", s.presets)
	api("POST /api/presets", s.savePreset)
	api("POST /api/presets/delete", s.dropPreset)
	api("POST /api/open", s.open)
	api("POST /api/drop", s.drop)
	api("POST /api/dialog", s.dialog)
	api("GET /api/scan", s.scan)
	api("GET /api/browse", s.browse)
	api("GET /api/list", s.list)
	api("GET /api/report", s.report)
	api("GET /api/surface", s.surface)
	api("GET /api/phase", s.phase)
	// the page says that it is still there
	api("GET /api/alive", func(http.ResponseWriter, *http.Request) (any, error) {
		return true, nil
	})
	api("GET /api/cube", s.cube)
	api("POST /api/save", s.save)
	api("POST /api/reveal", s.reveal)
	return mux
}

func (s *server) state(http.ResponseWriter, *http.Request) (any, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f := s.first
	s.first = ""
	home, _ := os.UserHomeDir()
	return map[string]any{"version": version, "os": runtime.GOOS, "native": nativeDialogs(), "home": home, "first": f, "prefs": s.prefs, "threads": runtime.NumCPU()}, nil
}

func (s *server) setPrefs(_ http.ResponseWriter, r *http.Request) (any, error) {
	var p map[string]json.RawMessage
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<20)).Decode(&p); err != nil {
		return nil, err
	}
	s.mu.Lock()
	for k, v := range p {
		if string(v) == "null" {
			delete(s.prefs, k)
		} else {
			s.prefs[k] = v
		}
	}
	s.mu.Unlock()
	s.savePrefs()
	return true, nil
}

type calcJSON struct {
	ID       string            `json:"id"`
	Path     string            `json:"path"`
	Dir      string            `json:"dir"`
	Title    string            `json:"title"`
	Atoms    []engine.Atom     `json:"atoms"`
	Links    []engine.Link     `json:"links"`
	Families []map[string]any  `json:"families"`
	Report   *engine.Report    `json:"report"`
	Notes    []string          `json:"notes"`
	Files    map[string]string `json:"files"`
	NBasis   int               `json:"nbasis"`
}

func (s *server) open(_ http.ResponseWriter, r *http.Request) (any, error) {
	var q struct{ Path string }
	if err := json.NewDecoder(r.Body).Decode(&q); err != nil {
		return nil, err
	}
	return s.openPath(q.Path)
}

func (s *server) openPath(path string) (any, error) {
	if path == "" {
		return nil, errors.New("no file chosen")
	}
	s.mu.Lock()
	var c *engine.Calc
	id := ""
	stamp := stampOf(path)
	for k, v := range s.calcs {
		if v.Path == path && s.stamps[k] == stamp { // files rewritten since: read again
			c, id = v, k
		}
	}
	s.mu.Unlock()
	if c == nil {
		t := time.Now()
		var err error
		if c, err = engine.Open(path); err != nil {
			return nil, err
		}
		log.Printf("opened %s in %v", path, time.Since(t))
		b := make([]byte, 6)
		_, _ = rand.Read(b)
		id = hex.EncodeToString(b)
		s.mu.Lock()
		s.calcs[id] = c
		if s.stamps == nil {
			s.stamps = map[string]string{}
		}
		s.stamps[id] = stamp
		s.order = append(s.order, id)
		if len(s.order) > 4 { // keep the last few calculations in memory
			delete(s.calcs, s.order[0])
			s.order = s.order[1:]
		}
		s.mu.Unlock()
	}
	fam := []map[string]any{}
	for _, f := range engine.Families {
		if c.Files[f.Kind] != "" {
			fam = append(fam, map[string]any{"kind": f.Kind, "name": f.Name, "file": filepath.Base(c.Files[f.Kind])})
		}
	}
	return calcJSON{ID: id, Path: path, Dir: c.Dir, Title: c.Title, Atoms: c.Basis.Atoms, Links: append([]engine.Link{}, c.Links...), Families: fam, Report: c.Report, Notes: c.Notes, Files: c.Files, NBasis: c.Basis.N}, nil
}

// stampOf tells whether the files of a calculation changed: sizes and times of what lies beside it.
func stampOf(path string) string {
	dir := path
	if st, err := os.Stat(path); err == nil && !st.IsDir() {
		dir = filepath.Dir(path)
	}
	l, _ := os.ReadDir(dir)
	var b strings.Builder
	for _, e := range l {
		if i, err := e.Info(); err == nil && !e.IsDir() {
			fmt.Fprintf(&b, "%s %d %d;", e.Name(), i.Size(), i.ModTime().UnixNano())
		}
	}
	return b.String()
}

func wanted(name string) bool {
	e := strings.ToLower(filepath.Ext(name))
	if e == ".out" || e == ".log" || e == ".nbo" || e == ".gbw" || e == ".molden" || strings.HasSuffix(strings.ToLower(name), ".molden.input") {
		return true
	}
	n, err := strconv.Atoi(strings.TrimPrefix(e, "."))
	return err == nil && n >= 31 && n <= 46
}

// drop receives the content of files dropped on the window when their location
// is not known.
func (s *server) drop(_ http.ResponseWriter, r *http.Request) (any, error) {
	m, err := r.MultipartReader()
	if err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp("", "nboviewer-")
	if err != nil {
		return nil, err
	}
	n, last := 0, ""
	for {
		p, e := m.NextPart()
		if e == io.EOF {
			break
		}
		if e != nil {
			return nil, e
		}
		name := filepath.Base(filepath.Clean("/" + p.FileName()))
		if !wanted(name) {
			continue
		}
		f, e := os.Create(filepath.Join(dir, name))
		if e != nil {
			return nil, e
		}
		_, e = io.Copy(f, p)
		if c := f.Close(); e == nil {
			e = c
		}
		if e != nil {
			return nil, e
		}
		n++
		last = f.Name()
	}
	if n == 0 {
		return nil, errors.New("none of these files can be opened. Drop the output of ORCA or Gaussian, the FILE.31 to FILE.46 plot files, a .gbw or a .molden.input, or the whole folder")
	}
	if n == 1 {
		return s.openPath(last)
	}
	return s.openPath(dir)
}

func (s *server) dialog(_ http.ResponseWriter, r *http.Request) (any, error) {
	var q struct{ Kind string }
	if err := json.NewDecoder(r.Body).Decode(&q); err != nil {
		return nil, err
	}
	p, err := chooseFile(q.Kind == "folder")
	return map[string]string{"path": p}, err
}

type entry struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Dir  bool   `json:"dir"`
	NBO  bool   `json:"nbo,omitempty"`
	MO   bool   `json:"mo,omitempty"`
	Out  bool   `json:"out,omitempty"`
	Sub  string `json:"sub,omitempty"`
	Time int64  `json:"time,omitempty"`
}

// scan lists every calculation below a folder.
func (s *server) scan(_ http.ResponseWriter, r *http.Request) (any, error) {
	root := r.URL.Query().Get("path")
	if st, err := os.Stat(root); err != nil {
		return nil, err
	} else if !st.IsDir() {
		root = filepath.Dir(root)
	}
	out := []entry{}
	stop := time.Now().Add(6 * time.Second)
	sub := func(e *entry, p string) {
		if rel, er := filepath.Rel(root, filepath.Dir(p)); er == nil && rel != "." && !strings.HasPrefix(rel, "..") {
			e.Sub = rel
		}
	}
	var walk func(dir string, depth int)
	walk = func(dir string, depth int) {
		if len(out) >= 2000 || time.Now().After(stop) {
			return
		}
		es, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		e := entry{Name: filepath.Base(dir), Path: dir}
		var subs, gbw []string
		for _, f := range es {
			n := strings.ToLower(f.Name())
			switch {
			case f.IsDir():
				if !strings.HasPrefix(n, ".") && n != "node_modules" {
					subs = append(subs, f.Name())
				}
			case strings.HasSuffix(n, ".31"):
				e.NBO = true
				if i, er := f.Info(); er == nil {
					e.Time = i.ModTime().Unix()
				}
			case strings.HasSuffix(n, ".molden.input"), strings.HasSuffix(n, ".molden"):
				e.MO = true
			case strings.HasSuffix(n, ".gbw") && !strings.Contains(n, "_atom"):
				if engine.HasOrbitals(filepath.Join(dir, f.Name())) {
					gbw = append(gbw, f.Name())
				}
			case strings.HasSuffix(n, ".out"):
				e.Out = true
			}
		}
		if e.NBO || e.MO {
			sub(&e, dir)
			out = append(out, e)
		} else if len(gbw) == 1 {
			e.MO = true
			sub(&e, dir)
			out = append(out, e)
		} else { // several calculations side by side: one line each
			for _, n := range gbw {
				x := entry{Name: strings.TrimSuffix(n, filepath.Ext(n)), Path: filepath.Join(dir, n), MO: true}
				if sub(&x, filepath.Join(dir, n)); x.Sub == "" {
					x.Sub = filepath.Base(dir)
				}
				out = append(out, x)
			}
		}
		if depth < 5 {
			for _, d := range subs {
				walk(filepath.Join(dir, d), depth+1)
			}
		}
	}
	walk(root, 0)
	sort.SliceStable(out, func(i, j int) bool { return natural(out[i].Sub+"/"+out[i].Name, out[j].Sub+"/"+out[j].Name) })
	return map[string]any{"root": root, "name": filepath.Base(root), "calcs": out}, nil
}

// natural compares names so that 2 comes before 10.
func natural(a, b string) bool {
	a, b = strings.ToLower(a), strings.ToLower(b)
	for a != "" && b != "" {
		da, db := digits(a), digits(b)
		if da > 0 && db > 0 {
			x, _ := strconv.ParseFloat(a[:da], 64)
			y, _ := strconv.ParseFloat(b[:db], 64)
			if x != y {
				return x < y
			}
			a, b = a[da:], b[db:]
			continue
		}
		if a[0] != b[0] {
			return a[0] < b[0]
		}
		a, b = a[1:], b[1:]
	}
	return len(a) < len(b)
}
func digits(s string) int {
	i := 0
	for i < len(s) && s[i] >= '0' && s[i] <= '9' {
		i++
	}
	return i
}

// browse is the built-in file chooser, for systems without a native one.
func (s *server) browse(_ http.ResponseWriter, r *http.Request) (any, error) {
	dir := r.URL.Query().Get("path")
	if dir == "" {
		dir, _ = os.UserHomeDir()
	}
	es, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	out := []entry{}
	for _, e := range es {
		if strings.HasPrefix(e.Name(), ".") {
			continue
		}
		if e.IsDir() || wanted(e.Name()) {
			out = append(out, entry{Name: e.Name(), Path: filepath.Join(dir, e.Name()), Dir: e.IsDir()})
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Dir != out[j].Dir {
			return out[i].Dir
		}
		return natural(out[i].Name, out[j].Name)
	})
	return map[string]any{"path": dir, "parent": filepath.Dir(dir), "entries": out}, nil
}

func (s *server) calc(r *http.Request) (*engine.Calc, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.calcs[r.URL.Query().Get("id")]; c != nil {
		return c, nil
	}
	return nil, errors.New("this calculation is no longer open")
}
func f64(r *http.Request, k string, d float64) float64 {
	if v, err := strconv.ParseFloat(r.URL.Query().Get(k), 64); err == nil && !math.IsNaN(v) && !math.IsInf(v, 0) {
		return v
	}
	return d
}

// report reads the tables of a calculation without opening it in the window.
func (s *server) report(_ http.ResponseWriter, r *http.Request) (any, error) {
	path := r.URL.Query().Get("path")
	c, err := engine.Open(path)
	if err != nil {
		return nil, err
	}
	return calcJSON{Path: path, Dir: c.Dir, Title: c.Title, Atoms: c.Basis.Atoms, Links: append([]engine.Link{}, c.Links...), Report: c.Report, Notes: c.Notes, NBasis: c.Basis.N}, nil
}

func (s *server) list(_ http.ResponseWriter, r *http.Request) (any, error) {
	c, err := s.calc(r)
	if err != nil {
		return nil, err
	}
	return c.List(r.URL.Query().Get("kind"))
}

// pack writes a JSON header followed by raw little-endian arrays.
func pack(w http.ResponseWriter, head any, arrays ...any) error {
	h, err := json.Marshal(head)
	if err != nil {
		return err
	}
	for (4+len(h))%4 != 0 {
		h = append(h, ' ')
	}
	var b bytes.Buffer
	_ = binary.Write(&b, binary.LittleEndian, uint32(len(h)))
	b.Write(h)
	for _, a := range arrays {
		if err := binary.Write(&b, binary.LittleEndian, a); err != nil {
			return err
		}
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.Itoa(b.Len()))
	_, err = w.Write(b.Bytes())
	return err
}

func (s *server) surface(w http.ResponseWriter, r *http.Request) (any, error) {
	c, err := s.calc(r)
	if err != nil {
		return nil, err
	}
	kind, i := r.URL.Query().Get("kind"), int(f64(r, "i", 0))
	t := time.Now()
	iso := f64(r, "iso", .05)
	o, err := c.Orbital(kind, i)
	if err != nil {
		return nil, err
	}
	if f := f64(r, "frac", 0); f > 0 && f < 1 {
		iso = o.IsoForFraction(f)
	}
	iso = math.Max(.002, math.Min(iso, 1))
	step := .2
	switch r.URL.Query().Get("q") {
	case "draft":
		step = .34
	case "coarse":
		step = .42
	case "fine":
		step = .12
	}
	p, n, hidden, err := c.SurfaceOf(kind, i, iso, step, r.URL.Query().Get("inner") == "1")
	if err != nil {
		return nil, err
	}
	var cp, cn []float32
	if k := int(f64(r, "cloud", 0)); k > 0 {
		d := o.Cloud(min(k, 60000), iso)
		cp, cn = d[0], d[1]
	}
	return nil, pack(w, map[string]any{"iso": iso, "hidden": hidden, "ms": time.Since(t).Milliseconds(), "n": []int{len(p.Pos), len(p.Idx), len(n.Pos), len(n.Idx), len(cp), len(cn)}},
		p.Pos, p.Nor, p.Idx, n.Pos, n.Nor, n.Idx, cp, cn)
}

func (s *server) phase(_ http.ResponseWriter, r *http.Request) (any, error) {
	c, err := s.calc(r)
	if err != nil {
		return nil, err
	}
	kind := r.URL.Query().Get("kind")
	if c.Files["PNBO"] != "" && kind == "NBO" { // orthogonal orbitals have no overlap to compare
		kind = "PNBO"
	}
	a, err := c.Orbital(kind, int(f64(r, "a", 0)))
	if err != nil {
		return nil, err
	}
	b, err := c.Orbital(kind, int(f64(r, "b", 0)))
	if err != nil {
		return nil, err
	}
	return map[string]float64{"overlap": engine.Overlap(a, b)}, nil
}

func (s *server) cube(w http.ResponseWriter, r *http.Request) (any, error) {
	c, err := s.calc(r)
	if err != nil {
		return nil, err
	}
	b, err := c.Cube(r.URL.Query().Get("kind"), int(f64(r, "i", 0)), math.Max(.08, f64(r, "step", .2)))
	if err != nil {
		return nil, err
	}
	w.Header().Set("Content-Type", "text/plain")
	_, err = w.Write(b)
	return nil, err
}

// save writes an exported file where the user chooses, or in Downloads.
func (s *server) save(_ http.ResponseWriter, r *http.Request) (any, error) {
	name := filepath.Base(filepath.Clean("/" + r.URL.Query().Get("name")))
	data, err := io.ReadAll(io.LimitReader(r.Body, 1<<30))
	if err != nil {
		return nil, err
	}
	path := ""
	if nativeDialogs() {
		if path, err = chooseSave(name); err != nil {
			return nil, err
		}
		if path == "" {
			return map[string]string{"path": ""}, nil
		}
	} else {
		home, _ := os.UserHomeDir()
		dir := filepath.Join(home, "Downloads")
		if st, e := os.Stat(dir); e != nil || !st.IsDir() {
			dir = home
		}
		ext := filepath.Ext(name)
		path = filepath.Join(dir, name)
		for k := 2; ; k++ {
			if _, e := os.Stat(path); e != nil {
				break
			}
			path = filepath.Join(dir, fmt.Sprintf("%s (%d)%s", strings.TrimSuffix(name, ext), k, ext))
		}
	}
	return map[string]string{"path": path}, os.WriteFile(path, data, 0o644)
}

func (s *server) reveal(_ http.ResponseWriter, r *http.Request) (any, error) {
	var q struct{ Path string }
	if err := json.NewDecoder(r.Body).Decode(&q); err != nil {
		return nil, err
	}
	if _, err := os.Stat(q.Path); err != nil {
		return nil, err
	}
	switch runtime.GOOS {
	case "windows":
		return true, revealWindows(q.Path)
	case "darwin":
		return true, exec.Command("open", "-R", q.Path).Start()
	}
	return true, exec.Command("xdg-open", filepath.Dir(q.Path)).Start()
}
