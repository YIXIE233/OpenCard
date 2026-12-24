use nsh_core::{element::ImageSrc, prelude::*};
use std::{cell::RefCell, collections::HashMap};

/// tiny-skia stores premultiplied ink, whereas NSH expects straight RGBA.
/// Round identically for both the editor sheet and the card viewport.
pub(crate) fn straighten(premultiplied: &[u8]) -> Vec<u8> {
    let mut out = premultiplied.to_vec();
    for pixel in out.chunks_exact_mut(4) {
        match u32::from(pixel[3]) {
            0 => pixel.fill(0),
            255 => {}
            alpha => {
                for c in &mut pixel[..3] {
                    *c = ((u32::from(*c) * 255 + alpha / 2) / alpha).min(255) as u8;
                }
            }
        }
    }
    out
}

#[derive(Default)]
struct Frames {
    next: u32,
    sources: HashMap<u32, ImageSrc>,
}

thread_local! {
    static FRAMES: RefCell<Frames> = RefCell::new(Frames::default());
}

/// Keep the source (including its raw RGBA bytes) in the engine, not in JS.
/// The last mounted image can still paint its own clone after owner eviction.
pub(crate) struct NativeFrame(u32);

impl NativeFrame {
    pub(crate) fn new(src: ImageSrc) -> Self {
        FRAMES.with_borrow_mut(|frames| {
            loop {
                frames.next = frames.next.wrapping_add(1).max(1);
                if !frames.sources.contains_key(&frames.next) {
                    break;
                }
            }
            frames.sources.insert(frames.next, src);
            Self(frames.next)
        })
    }

    pub(crate) fn id(&self) -> u32 {
        self.0
    }
}

impl Drop for NativeFrame {
    fn drop(&mut self) {
        let _ = FRAMES.try_with(|frames| frames.borrow_mut().sources.remove(&self.0));
    }
}

#[derive(Clone, Copy, PartialEq, Props)]
pub struct FrameProps {
    /// Opaque handle to an image owned by a native session.
    pub frame: Prop<u32>,
}

fn source(props: FrameProps) -> ImageSrc {
    let frame = props.frame.get();
    FRAMES.with_borrow(|frames| frames.sources.get(&frame).cloned()).unwrap_or_else(|| ImageSrc::rgba(1, 1, [0u8; 4]))
}

#[component]
/// Display a native frame stretched to the parent without copying pixels into JS.
pub fn OcNativeImage(props: FrameProps) -> impl IntoElement {
    image(move || source(props))
        .object_fit(nsh_core::ResizeMode::Stretch)
        .w_full()
        .h_full()
        .pointer_events(PointerEvents::None)
}

#[component]
/// Preserve aspect ratio and crop the edges like the original album's image cover.
pub fn OcNativeCover(props: FrameProps) -> impl IntoElement {
    image(move || source(props))
        .object_fit(nsh_core::ResizeMode::Cover)
        .w_full()
        .h_full()
        .pointer_events(PointerEvents::None)
}

#[component]
/// As OcNativeImage, but nearest-sampled during transforms.
pub fn OcNativeNearestImage(props: FrameProps) -> impl IntoElement {
    image(move || source(props))
        .object_fit(nsh_core::ResizeMode::Stretch)
        .image_rendering(nsh_core::ImageRendering::Pixelated)
        .w_full()
        .h_full()
        .pointer_events(PointerEvents::None)
}

#[test]
fn frame_lifetime_tracks_native_owner() {
    let frame = NativeFrame::new(ImageSrc::rgba(1, 1, [0u8; 4]));
    let id = frame.id();
    assert!(FRAMES.with_borrow(|f| f.sources.contains_key(&id)));
    drop(frame);
    assert!(!FRAMES.with_borrow(|f| f.sources.contains_key(&id)));
}
