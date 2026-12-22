use nsh_core::prelude::*;

mod event_stream;
#[cfg(windows)]
mod windows;

pub use event_stream::OcEventStream;

#[native_module("opencard-native")]
fn register(registry: &mut Registry) {
    #[cfg(windows)]
    windows::init();
    registry.module::<OpenCardNative>().class::<OcEventStream>();
}

#[module]
/// OpenCard's narrow native bridge.
pub struct OpenCardNative;

#[module]
impl OpenCardNative {
    /// Package version compiled into the native extension.
    pub fn version() -> String {
        env!("CARGO_PKG_VERSION").into()
    }

    /// Create one single-consumer, Waker-driven event stream.
    pub fn create_event_stream() -> Instance<OcEventStream> {
        Instance::new(OcEventStream::new())
    }

    /// Start the bounded, finite Wave 0 diagnostic producer.
    /// Start the bounded, finite Wave 0 diagnostic producer.
    pub fn push_test_burst(stream: Instance<OcEventStream>) -> Result<(), String> {
        stream.with_mut(OcEventStream::start_probe)
    }

    /// Report the current native window backdrop and verified DXC directory.
    pub fn window_backdrop_info() -> String {
        #[cfg(windows)]
        return windows::backdrop_info();
        #[cfg(not(windows))]
        serde_json::json!({"hwnd": false, "backdrop": null, "dxc": "not-windows"}).to_string()
    }
}
