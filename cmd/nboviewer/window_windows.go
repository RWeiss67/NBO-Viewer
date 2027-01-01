package main

import (
	"errors"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"

	"github.com/wailsapp/go-webview2/pkg/edge"
	"github.com/wailsapp/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

var (
	user32   = windows.NewLazySystemDLL("user32.dll")
	kernel32 = windows.NewLazySystemDLL("kernel32.dll")
	ole32    = windows.NewLazySystemDLL("ole32.dll")
	shell32  = windows.NewLazySystemDLL("shell32.dll")
	dwm      = windows.NewLazySystemDLL("dwmapi.dll")
	gdi32    = windows.NewLazySystemDLL("gdi32.dll")

	pRegister   = user32.NewProc("RegisterClassExW")
	pCreate     = user32.NewProc("CreateWindowExW")
	pDef        = user32.NewProc("DefWindowProcW")
	pShow       = user32.NewProc("ShowWindow")
	pUpdate     = user32.NewProc("UpdateWindow")
	pGet        = user32.NewProc("GetMessageW")
	pTranslate  = user32.NewProc("TranslateMessage")
	pDispatch   = user32.NewProc("DispatchMessageW")
	pQuit       = user32.NewProc("PostQuitMessage")
	pDestroy    = user32.NewProc("DestroyWindow")
	pPost       = user32.NewProc("PostMessageW")
	pIcon       = user32.NewProc("LoadImageW")
	pCursor     = user32.NewProc("LoadCursorW")
	pBox        = user32.NewProc("MessageBoxW")
	pMetrics    = user32.NewProc("GetSystemMetrics")
	pDpi        = user32.NewProc("GetDpiForSystem")
	pDpiAware   = user32.NewProc("SetProcessDpiAwarenessContext")
	pSetPos     = user32.NewProc("SetWindowPos")
	pForeground = user32.NewProc("SetForegroundWindow")
	pBrush      = gdi32.NewProc("CreateSolidBrush")
	pModule     = kernel32.NewProc("GetModuleHandleW")
	pAppID      = shell32.NewProc("SetCurrentProcessExplicitAppUserModelID")
	pPackage    = kernel32.NewProc("GetCurrentPackageFullName")
	pAttr       = dwm.NewProc("DwmSetWindowAttribute")
	pCoInit     = ole32.NewProc("CoInitializeEx")
	pCoCreate   = ole32.NewProc("CoCreateInstance")
	pCoFree     = ole32.NewProc("CoTaskMemFree")
)

const wmApp = 0x8000 + 11

type rect struct{ l, t, r, b int32 }
type wndClass struct {
	size, style            uint32
	proc                   uintptr
	clsExtra, wndExtra     int32
	inst, icon, cur, brush uintptr
	menu, name             *uint16
	iconSm                 uintptr
}
type winMsg struct {
	hwnd    uintptr
	message uint32
	w, l    uintptr
	time    uint32
	x, y    int32
}

var (
	win   uintptr
	web   *edge.Chromium
	tasks = make(chan func(), 32)
)

func u16(s string) *uint16 { p, _ := windows.UTF16PtrFromString(s); return p }

func fatal(m string) {
	log.Println("fatal:", m)
	pBox.Call(win, uintptr(unsafe.Pointer(u16(m))), uintptr(unsafe.Pointer(u16(appName))), 0x10)
	os.Exit(1)
}

func openBrowser(u string) {
	_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
}

// onUI runs f on the window thread and waits for it.
func onUI(f func()) {
	done := make(chan struct{})
	tasks <- func() { defer close(done); f() }
	pPost.Call(win, wmApp, 0, 0)
	<-done
}

func proc(h, m, w, l uintptr) uintptr {
	switch m {
	case wmApp:
		select {
		case f := <-tasks:
			f()
		default:
		}
		return 0
	case 0x0005: // WM_SIZE
		if web != nil {
			web.Resize()
		}
		return 0
	case 0x0003, 0x0216: // WM_MOVE, WM_MOVING
		if web != nil {
			_ = web.NotifyParentWindowPositionChanged()
		}
	case 0x0006: // WM_ACTIVATE
		if web != nil && w&0xffff != 0 {
			web.Focus()
		}
	case 0x0024: // WM_GETMINMAXINFO
		mi := (*[10]int32)(unsafe.Pointer(l))
		mi[6], mi[7] = px(980), px(620)
		return 0
	case 0x02E0: // WM_DPICHANGED
		r := (*rect)(unsafe.Pointer(l))
		pSetPos.Call(h, 0, uintptr(r.l), uintptr(r.t), uintptr(r.r-r.l), uintptr(r.b-r.t), 0x14)
		return 0
	case 0x0010: // WM_CLOSE
		if web != nil {
			web.ShuttingDown()
		}
		pDestroy.Call(h)
		return 0
	case 0x0002: // WM_DESTROY
		pQuit.Call(0)
		return 0
	}
	r, _, _ := pDef.Call(h, m, w, l)
	return r
}

func px(v int32) int32 {
	d := uintptr(96)
	if pDpi.Find() == nil {
		d, _, _ = pDpi.Call()
	}
	return int32(uintptr(v) * d / 96)
}

// packaged tells whether Windows started the program from an MSIX package.
func packaged() bool {
	if pPackage.Find() != nil {
		return false
	}
	var n uint32
	r, _, _ := pPackage.Call(uintptr(unsafe.Pointer(&n)), 0)
	return r == 122 // ERROR_INSUFFICIENT_BUFFER: there is a name
}

func runWindow(s *server) {
	v, err := webviewloader.GetAvailableCoreWebView2BrowserVersionString("")
	log.Printf("WebView2 runtime %q %v", v, err)
	if err != nil || v == "" {
		edgeWindow(s)
		return
	}
	runtime.LockOSThread()
	if pDpiAware.Find() == nil {
		pDpiAware.Call(^uintptr(3)) // per monitor, v2
	}
	pCoInit.Call(0, 2)
	if !packaged() { // the Microsoft Store package brings its own name
		pAppID.Call(uintptr(unsafe.Pointer(u16("RobinWeiss.NBOViewer"))))
	}
	inst, _, _ := pModule.Call(0)
	big, _, _ := pIcon.Call(inst, 1, 1, uintptr(px(32)), uintptr(px(32)), 0)
	small, _, _ := pIcon.Call(inst, 1, 1, uintptr(px(16)), uintptr(px(16)), 0)
	cur, _, _ := pCursor.Call(0, 32512)
	brush, _, _ := pBrush.Call(0xFFFFFF)
	cls := u16("NBOViewerWindow")
	wc := wndClass{proc: syscall.NewCallback(proc), inst: inst, icon: big, iconSm: small, cur: cur, brush: brush, name: cls}
	wc.size = uint32(unsafe.Sizeof(wc))
	pRegister.Call(uintptr(unsafe.Pointer(&wc)))
	sw, _, _ := pMetrics.Call(0)
	sh, _, _ := pMetrics.Call(1)
	w, h := min(px(1480), int32(sw)-px(40)), min(px(940), int32(sh)-px(70))
	win, _, _ = pCreate.Call(0, uintptr(unsafe.Pointer(cls)), uintptr(unsafe.Pointer(u16(appName))), 0xCF0000,
		uintptr((int32(sw)-w)/2), uintptr(max(0, (int32(sh)-px(48)-h)/2)), uintptr(w), uintptr(h), 0, 0, inst, 0)
	if win == 0 {
		edgeWindow(s)
		return
	}
	if pAttr.Find() == nil { // title bar in the colour of the interface (Windows 11)
		c := uint32(0xFFFFFF)
		pAttr.Call(win, 35, uintptr(unsafe.Pointer(&c)), 4)
	}
	show := uintptr(1)
	if int32(sw) < px(1500) {
		show = 3
	}
	pShow.Call(win, show)
	pUpdate.Call(win)

	ch := edge.NewChromium()
	ch.DataPath = filepath.Join(configDir(), "window")
	ch.AdditionalBrowserArgs = []string{"--enable-features=msWebView2EnableDraggableRegions", "--force_high_performance_gpu", "--ignore-gpu-blocklist"}
	ch.SetErrorCallback(func(e error) {
		log.Println("window:", e)
		if web == nil { // could not start: keep the software usable
			edgeWindow(s)
			os.Exit(0)
		}
	})
	ch.MessageWithAdditionalObjectsCallback = func(m string, _ *edge.ICoreWebView2, a *edge.ICoreWebView2WebMessageReceivedEventArgs) {
		if m == "drop" {
			dropped(a)
		}
	}
	ch.Embed(win)
	web = ch
	if st, e := ch.GetSettings(); e == nil {
		_ = st.PutAreDefaultContextMenusEnabled(false)
		_ = st.PutIsStatusBarEnabled(false)
		_ = st.PutIsZoomControlEnabled(false)
		_ = st.PutAreDevToolsEnabled(os.Getenv("NBOVIEWER_DEBUG") != "")
	}
	web.Resize()
	web.Navigate(s.url())
	web.Focus()
	var m winMsg
	for {
		r, _, _ := pGet.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		pTranslate.Call(uintptr(unsafe.Pointer(&m)))
		pDispatch.Call(uintptr(unsafe.Pointer(&m)))
	}
}

// dropped passes the real paths of dropped files to the page.
func dropped(a *edge.ICoreWebView2WebMessageReceivedEventArgs) {
	objs, err := a.GetAdditionalObjects()
	if err != nil || objs == nil {
		return
	}
	defer objs.Release()
	n, err := objs.GetCount()
	if err != nil || n == 0 {
		return
	}
	var paths []string
	for i := uint32(0); i < n; i++ {
		o, e := objs.GetValueAtIndex(i)
		if e != nil || o == nil {
			continue
		}
		f := (*edge.ICoreWebView2File)(unsafe.Pointer(o))
		if p, e := f.GetPath(); e == nil {
			paths = append(paths, p)
		}
		_ = f.Release()
	}
	if len(paths) > 0 {
		web.Eval("window.nbovDropped&&window.nbovDropped(" + jsList(paths) + ")")
	}
}

func jsList(p []string) string {
	var b strings.Builder
	b.WriteByte('[')
	for i, s := range p {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteByte('"')
		for _, r := range s {
			switch {
			case r == '\\' || r == '"':
				b.WriteByte('\\')
				b.WriteRune(r)
			case r < 32 || r == 0x2028 || r == 0x2029:
			default:
				b.WriteRune(r)
			}
		}
		b.WriteByte('"')
	}
	b.WriteByte(']')
	return b.String()
}

// edgeWindow is used when WebView2 is missing: a plain Edge or Chrome window.
func edgeWindow(s *server) {
	for _, root := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LocalAppData")} {
		for _, p := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
			exe := filepath.Join(root, p)
			if _, err := os.Stat(exe); root == "" || err != nil {
				continue
			}
			c := exec.Command(exe, "--app="+s.url(), "--user-data-dir="+filepath.Join(configDir(), "edge"), "--no-first-run", "--window-size=1480,940")
			if c.Start() == nil {
				_ = c.Wait()
				s.waitIdle()
				return
			}
		}
	}
	openBrowser(s.url())
	s.waitIdle()
}

func nativeDialogs() bool { return true }

// The common item dialog, called through its COM table.
type comObj struct{ vt *[64]uintptr }

// call invokes entry i of the table. The directive keeps the arguments alive
// and in place while Windows uses them.
//
//go:uintptrescapes
func (o *comObj) call(i int, a ...uintptr) uintptr {
	r, _, _ := syscall.SyscallN(o.vt[i], append([]uintptr{uintptr(unsafe.Pointer(o))}, a...)...)
	return r
}

type filterSpec struct{ name, spec *uint16 }

func fileDialog(save, folder bool, name string) (path string, err error) {
	clsid := windows.GUID{Data1: 0xDC1C5A9C, Data2: 0xE88A, Data3: 0x4DDE, Data4: [8]byte{0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7}}
	iid := windows.GUID{Data1: 0xD57C7288, Data2: 0xD4AD, Data3: 0x4768, Data4: [8]byte{0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60}}
	if save {
		clsid = windows.GUID{Data1: 0xC0B4E2F3, Data2: 0xBA21, Data3: 0x4773, Data4: [8]byte{0x8D, 0xBA, 0x33, 0x5E, 0xC9, 0x46, 0xEB, 0x8B}}
		iid = windows.GUID{Data1: 0x84BCCD23, Data2: 0x5FDE, Data3: 0x4CDB, Data4: [8]byte{0xAE, 0xA4, 0xAF, 0x64, 0xB8, 0x3D, 0x78, 0xAB}}
	}
	run := func() {
		pCoInit.Call(0, 2)
		var d *comObj
		if r, _, _ := pCoCreate.Call(uintptr(unsafe.Pointer(&clsid)), 0, 1, uintptr(unsafe.Pointer(&iid)), uintptr(unsafe.Pointer(&d))); r != 0 || d == nil {
			err = errors.New("Windows could not open the file dialog")
			return
		}
		defer d.call(2)
		var opt uint32
		d.call(10, uintptr(unsafe.Pointer(&opt)))
		opt |= 0x40 // file system only
		if folder {
			opt |= 0x20
		}
		d.call(9, uintptr(opt))
		title := "Open a calculation"
		if folder {
			title = "Open a folder of calculations"
		}
		var fl []filterSpec
		if save {
			title = "Save"
			ext := filepath.Ext(name)
			fl = []filterSpec{{u16(strings.ToUpper(strings.TrimPrefix(ext, ".")) + " file"), u16("*" + ext)}}
			d.call(15, uintptr(unsafe.Pointer(u16(name))))
			d.call(22, uintptr(unsafe.Pointer(u16(strings.TrimPrefix(ext, ".")))))
		} else if !folder {
			fl = []filterSpec{{u16("Calculations (*.out, *.31, *.gbw, *.molden, …)"), u16("*.out;*.log;*.nbo;*.gbw;*.31;*.32;*.33;*.34;*.35;*.36;*.37;*.38;*.39;*.40;*.41;*.46;*.molden;*.molden.input;*.input")}, {u16("All files"), u16("*.*")}}
		}
		if len(fl) > 0 {
			d.call(4, uintptr(len(fl)), uintptr(unsafe.Pointer(&fl[0])))
		}
		d.call(17, uintptr(unsafe.Pointer(u16(title))))
		if r := d.call(3, win); r != 0 {
			return // cancelled
		}
		var it *comObj
		if d.call(20, uintptr(unsafe.Pointer(&it))); it == nil {
			return
		}
		defer it.call(2)
		var p *uint16
		if it.call(5, 0x80058000, uintptr(unsafe.Pointer(&p))); p != nil {
			path = windows.UTF16PtrToString(p)
			pCoFree.Call(uintptr(unsafe.Pointer(p)))
		}
		runtime.KeepAlive(fl)
	}
	if win != 0 {
		onUI(run)
	} else {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		run()
	}
	return
}
func chooseFile(folder bool) (string, error) { return fileDialog(false, folder, "") }
func chooseSave(name string) (string, error) { return fileDialog(true, false, name) }

func revealWindows(p string) error {
	c := exec.Command("explorer.exe")
	c.SysProcAttr = &syscall.SysProcAttr{CmdLine: `explorer.exe /select,"` + p + `"`}
	return c.Start()
}
