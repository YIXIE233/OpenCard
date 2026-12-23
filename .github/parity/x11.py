"""Capture the largest mapped top-level window on this app's private 24-bit Xvfb."""
import ctypes as c
import os
from pathlib import Path
import subprocess
import sys
import time

lib = c.CDLL('libX11.so.6')
cairo = c.CDLL('libcairo.so.2')
ptr, xid = c.c_void_p, c.c_ulong
lib.XOpenDisplay.restype = ptr
lib.XDefaultRootWindow.restype = xid
lib.XGetImage.restype = ptr
cairo.cairo_image_surface_create_for_data.restype = ptr
display = ptr(lib.XOpenDisplay(None))
assert display.value
root = xid(lib.XDefaultRootWindow(display))
name, exe = sys.argv[1:]
app = subprocess.Popen([exe], start_new_session=True)
try:
    time.sleep(10)
    assert app.poll() is None, app.returncode
    subprocess.run(['ps', '-p', str(app.pid), '-o', 'pid,rss,etime,comm'], check=True)
    if name == 'ours':
        maps = Path(f'/proc/{app.pid}/maps').read_text().splitlines()
        modules = sorted({s.split()[-1] for s in maps if '/' in s})
        Path('evidence/modules.txt').write_text('\n'.join(modules))
        assert not any('webkit' in m.lower() for m in modules)
    children = c.POINTER(xid)()
    n = c.c_uint()
    assert lib.XQueryTree(display, root, c.byref(xid()), c.byref(xid()), c.byref(children), c.byref(n))
    windows = []
    for i in range(n.value):
        win = xid(children[i])
        # XWindowAttributes begins with x,y,width,height; check the map state via XGetWindowAttributes.
        attrs = (c.c_int * 100)()
        if lib.XGetWindowAttributes(display, win, attrs) and attrs[2] >= 500 and attrs[3] >= 300:
            windows.append((attrs[2] * attrs[3], win.value, attrs[2], attrs[3]))
    print('X11 candidates', windows)
    _, wid, width, height = max(windows)
    image = ptr(lib.XGetImage(display, xid(wid), 0, 0, width, height, xid(-1), 2))
    assert image.value
    # XImage: four ints, data pointer, byte order, bitmap unit/order/pad, depth, bytes_per_line.
    class Image(c.Structure):
        _fields_ = [('header', c.c_int * 4), ('data', ptr), ('format', c.c_int * 5), ('stride', c.c_int)]
    img = c.cast(image, c.POINTER(Image)).contents
    assert img.stride == 4 * width
    surface = ptr(cairo.cairo_image_surface_create_for_data(ptr(img.data), 1, width, height, img.stride))
    assert cairo.cairo_surface_write_to_png(surface, f'evidence/{name}-linux-ci-startup.png'.encode()) == 0
finally:
    if app.poll() is None:
        os.killpg(app.pid, 15)
