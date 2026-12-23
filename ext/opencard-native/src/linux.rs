use libloading::os::unix::Library;
use std::ffi::{CStr, c_char, c_void};

// Only change the standalone OpenCard X11 identity. GTK uses the GLib program name
// for res_name and the display's program class for res_class. Leave the GApplication
// id (D-Bus, single-instance forwarding and Wayland) alone.
pub(super) fn set_window_class() {
    let gtk = Library::this();
    // SAFETY: the Linux native-components hook runs on GTK's owning thread. Only use
    // functions exported by the running host; no new GTK version is loaded. The default
    // display is borrowed for this call and checked for X11 before the X11-only setter.
    unsafe {
        let (Ok(name), Ok(display), Ok(x11), Ok(is_a), Ok(set_name), Ok(set_class)) = (
            gtk.get::<unsafe extern "C" fn() -> *const c_char>(b"g_get_prgname"),
            gtk.get::<unsafe extern "C" fn() -> *mut c_void>(b"gdk_display_get_default"),
            gtk.get::<unsafe extern "C" fn() -> usize>(b"gdk_x11_display_get_type"),
            gtk.get::<unsafe extern "C" fn(*mut c_void, usize) -> i32>(
                b"g_type_check_instance_is_a",
            ),
            gtk.get::<unsafe extern "C" fn(*const c_char)>(b"g_set_prgname"),
            gtk.get::<unsafe extern "C" fn(*mut c_void, *const c_char)>(
                b"gdk_x11_display_set_program_class",
            ),
        ) else {
            return;
        };
        let name = name();
        if name.is_null() || CStr::from_ptr(name) != c"per.yiguwang.opencard" {
            return;
        }
        let display = display();
        if !display.is_null() && is_a(display, x11()) != 0 {
            set_name(c"OpenCard".as_ptr());
            set_class(display, c"OpenCard".as_ptr());
        }
    }
}
