"""Builds the Windows resource (icon, manifest, version) linked into the .exe."""
import struct, sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent; VER = sys.argv[1]; v = [int(x) for x in VER.split('.')] + [0]
u = lambda s: s.encode('utf-16le')
png = {n: (root/f'assets/icon-{n}.png').read_bytes() for n in (16,20,24,32,40,48,64,128,256)}
res = {}  # type -> id -> bytes
res[3] = {i+1: d for i, d in enumerate(png.values())}
res[14] = {1: struct.pack('<HHH', 0, 1, len(png)) + b''.join(struct.pack('<BBBBHHIH', n % 256, n % 256, 0, 0, 1, 32, len(d), i+1) for i, (n, d) in enumerate(png.items()))}
(root/'assets/icon.ico').write_bytes(struct.pack('<HHH', 0, 1, len(png)) + b''.join(struct.pack('<BBBBHHII', n % 256, n % 256, 0, 0, 1, 32, len(d), 6+16*len(png)+sum(len(x) for x in list(png.values())[:i])) for i, (n, d) in enumerate(png.items())) + b''.join(png.values()))
res[24] = {1: b'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?><assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><assemblyIdentity type="win32" name="RobinWeiss.NBOViewer" version="%d.%d.%d.0" processorArchitecture="*"/><dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/></dependentAssembly></dependency><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo><compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility><application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware><dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness><longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware></windowsSettings></application></assembly>''' % tuple(v[:3])}
pad = lambda b: b + b'\0' * (-len(b) % 4)
def node(key, val=b'', kids=b'', text=False):
    h = pad(b'\0'*6 + u(key) + b'\0\0')[6:]; body = pad(val) if kids else val
    return pad(struct.pack('<HHH', 6+len(h)+len(body)+len(kids), len(val)//2 if text else len(val), 1 if text else 0) + h + body + kids)
fixed = struct.pack('<13I', 0xFEEF04BD, 0x10000, v[0]<<16|v[1], v[2]<<16, v[0]<<16|v[1], v[2]<<16, 0x3F, 0, 0x40004, 1, 0, 0, 0)
S = {'CompanyName': 'Robin Weiss', 'FileDescription': 'NBO Viewer', 'FileVersion': VER, 'InternalName': 'NBO Viewer', 'LegalCopyright': 'Robin Weiss', 'OriginalFilename': 'NBO Viewer.exe', 'ProductName': 'NBO Viewer', 'ProductVersion': VER}
res[16] = {1: node('VS_VERSION_INFO', fixed, node('StringFileInfo', b'', node('040904B0', b'', b''.join(node(k, u(x)+b'\0\0', text=True) for k, x in S.items()), True), True) + node('VarFileInfo', b'', node('Translation', struct.pack('<HH', 0x409, 1200)), True))}
# directory tree: type / id / language
types = sorted(res); leaves = [(t, i) for t in types for i in sorted(res[t])]
o1 = 16+8*len(types); o2 = {}; p = o1
for t in types: o2[t] = p; p += 16+8*len(res[t])
o3 = {}
for l in leaves: o3[l] = p; p += 24
od = {}
for l in leaves: od[l] = p; p += 16
dat = {}; blob = b''; base = p
for l in leaves:
    blob += b'\0' * (-(base+len(blob)) % 8); dat[l] = base+len(blob); blob += res[l[0]][l[1]]
d = lambda n: struct.pack('<IIHHHH', 0, 0, 0, 0, 0, n)
out = d(len(types)) + b''.join(struct.pack('<II', t, 0x80000000 | o2[t]) for t in types)
for t in types: out += d(len(res[t])) + b''.join(struct.pack('<II', i, 0x80000000 | o3[t, i]) for i in sorted(res[t]))
for l in leaves: out += d(1) + struct.pack('<II', 0x409, od[l])
for l in leaves: out += struct.pack('<IIII', dat[l], len(res[l[0]][l[1]]), 0, 0)
assert len(out) == base; out += blob; out += b'\0' * (-len(out) % 4)
for arch, mach, rel in (('amd64', 0x8664, 3), ('arm64', 0xAA64, 2)):
    rp = 20+40+len(out); sp = rp + 10*len(leaves)
    f = struct.pack('<HHIIIHH', mach, 1, 0, sp, 1, 0, 0) + struct.pack('<8sIIIIIIHHI', b'.rsrc', 0, 0, len(out), 60, rp, 0, len(leaves), 0, 0x40000040) + out
    f += b''.join(struct.pack('<IIH', od[l], 0, rel) for l in leaves) + struct.pack('<8sIhHBB', b'.rsrc', 0, 1, 0, 3, 0) + struct.pack('<I', 4)
    (root/f'cmd/nboviewer/rsrc_windows_{arch}.syso').write_bytes(f)
