//! Per-paragraph layout cache for dirty-edit redraws.
//!
//! The painter lays out unchanged paragraphs through
//! [super::rich::layout_rich_paragraph] and stores the result here keyed by
//! [paragraph_key]: a blake3 hash of the paragraph AST and the layout input,
//! plus the box size and a caller-owned epoch. Bumping the epoch (theme,
//! font vault or asset change) invalidates every entry without clearing;
//! editing one paragraph only misses that paragraph's key, so clean
//! paragraphs keep their cached layout and bitmap.

use super::rich::{RichLayoutInput, RichParagraphLayout};
use lru::LruCache;
use oc_domain::markup::Paragraph;
use std::num::NonZeroUsize;

/// Identity of one paragraph layout: content hash, box size, cache epoch.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct ParagraphKey {
    pub hash: [u8; 32],
    pub width_bits: u32,
    pub height_bits: u32,
    pub epoch: u64,
}

/// Key for storing the layout of para under input at the given epoch.
/// Deterministic for equal AST + input, so a repaint after an unrelated
/// edit still hits.
pub fn paragraph_key(para: &Paragraph, input: &RichLayoutInput, epoch: u64) -> ParagraphKey {
    let mut hasher = blake3::Hasher::new();
    hasher.update(format!("{para:?}").as_bytes());
    hasher.update(format!("{input:?}").as_bytes());
    hasher.update(&epoch.to_le_bytes());
    ParagraphKey {
        hash: *hasher.finalize().as_bytes(),
        width_bits: input.box_width.to_bits(),
        height_bits: input.box_height.to_bits(),
        epoch,
    }
}

/// Bounded LRU store with hit/miss counters. Generic over the cached value:
/// paragraph layouts, or painter-side glyph bitmaps keyed the same way.
pub struct ParagraphCache<V> {
    inner: LruCache<ParagraphKey, V>,
    hits: u64,
    misses: u64,
}

impl<V> ParagraphCache<V> {
    pub fn new(capacity: usize) -> Self {
        Self {
            inner: LruCache::new(NonZeroUsize::new(capacity.max(1)).unwrap()),
            hits: 0,
            misses: 0,
        }
    }

    /// Lookup that refreshes recency and counts hit/miss.
    pub fn get(&mut self, key: &ParagraphKey) -> Option<&V> {
        match self.inner.get(key) {
            Some(hit) => {
                self.hits += 1;
                Some(hit)
            }
            None => {
                self.misses += 1;
                None
            }
        }
    }

    /// Lookup without recency or counter effects.
    pub fn peek(&self, key: &ParagraphKey) -> Option<&V> {
        self.inner.peek(key)
    }

    pub fn insert(&mut self, key: ParagraphKey, value: V) -> Option<V> {
        self.inner.put(key, value)
    }

    pub fn remove(&mut self, key: &ParagraphKey) -> Option<V> {
        self.inner.pop(key)
    }

    pub fn clear(&mut self) {
        self.inner.clear();
    }

    pub fn len(&self) -> usize {
        self.inner.len()
    }

    pub fn is_empty(&self) -> bool {
        self.inner.is_empty()
    }

    pub fn capacity(&self) -> usize {
        self.inner.cap().get()
    }

    /// (hits, misses) since creation; clear() does not reset them.
    pub fn stats(&self) -> (u64, u64) {
        (self.hits, self.misses)
    }

    /// Cached value for key, computing and storing it on miss.
    pub fn get_or_insert_with<F: FnOnce() -> V>(&mut self, key: ParagraphKey, make: F) -> &V {
        if self.inner.get(&key).is_some() {
            self.hits += 1;
        } else {
            self.misses += 1;
            self.inner.put(key.clone(), make());
        }
        self.inner.get(&key).expect("value present after insert")
    }
}

/// Painter-side bitmap cache keyed by the same paragraph keys.
pub type BitmapCache<V> = ParagraphCache<V>;

/// Cache of paragraph-local rich layouts, the dirty-edit redraw unit.
pub type ParagraphLayoutCache = ParagraphCache<RichParagraphLayout>;

use super::rich::{ListMarkerSpec, RichResolvers, layout_rich_paragraph_with_marker};
use std::sync::Arc;
use tiny_skia::{Pixmap, Transform};

/// One independently reusable editor strip, positioned relative to the paragraph.
#[derive(Clone)]
pub struct ParagraphRaster {
    pub layout: Arc<RichParagraphLayout>,
    pub bitmap: Arc<Pixmap>,
    pub left_px: i32,
    pub top_px: i32,
}

/// Keep vector layout across zoom changes. The editor owns the font/resource
/// epoch; only glyph or style changes (not cursor movement) require a new key.
pub struct ParagraphPainter {
    layouts: ParagraphCache<Arc<RichParagraphLayout>>,
    rasters: BitmapCache<ParagraphRaster>,
}

impl ParagraphPainter {
    pub fn new(capacity: usize) -> Self {
        Self {
            layouts: ParagraphCache::new(capacity),
            rasters: BitmapCache::new(capacity),
        }
    }
    pub fn stats(&self) -> ((u64, u64), (u64, u64)) {
        (self.layouts.stats(), self.rasters.stats())
    }

    pub fn paint(
        &mut self,
        para: &Paragraph,
        marker: Option<ListMarkerSpec>,
        input: &RichLayoutInput,
        resolvers: &mut RichResolvers<'_>,
        port: &dyn crate::RenderResourcePort,
        scope: &str,
        epoch: u64,
        scale: f32,
    ) -> Result<ParagraphRaster, String> {
        if !scale.is_finite() || scale <= 0.0 {
            return Err("invalid raster scale".into());
        }
        let mut key = paragraph_key(para, input, epoch);
        let mut hash = blake3::Hasher::new();
        hash.update(&key.hash);
        hash.update(format!("{marker:?}").as_bytes());
        hash.update(scope.as_bytes());
        key.hash = *hash.finalize().as_bytes();
        let layout = if let Some(value) = self.layouts.get(&key) {
            value.clone()
        } else {
            let value = Arc::new(layout_rich_paragraph_with_marker(
                para, marker, input, resolvers,
            )?);
            self.layouts.insert(key.clone(), value.clone());
            value
        };
        hash.update(&scale.to_bits().to_le_bytes());
        key.hash = *hash.finalize().as_bytes();
        if let Some(hit) = self.rasters.get(&key) {
            return Ok(hit.clone());
        }
        let mut left = f32::INFINITY;
        let mut top = f32::INFINITY;
        let mut right = f32::NEG_INFINITY;
        let mut bottom = f32::NEG_INFINITY;
        for (x, y, w, h, s) in layout
            .glyphs
            .iter()
            .map(|g| (g.x, g.y, g.width, g.height, &g.style))
            .chain(
                layout
                    .atoms
                    .iter()
                    .map(|g| (g.x, g.y, g.width, g.height, &g.style)),
            )
        {
            let pad = s.font_size * 0.5
                + s.stroke.as_ref().map_or(0.0, |s| s.width)
                + s.shadow.as_ref().map_or(0.0, |s| {
                    s.blur * 1.5 + s.offset_x.abs().max(s.offset_y.abs())
                });
            left = left.min(x - pad);
            top = top.min(y - pad);
            right = right.max(x + w + pad);
            bottom = bottom.max(y + h + pad);
        }
        if !left.is_finite() {
            left = 0.0;
            top = 0.0;
            right = 0.0;
            bottom = 0.0;
        }
        let x = (left * scale).floor() - 1.0;
        let y = (top * scale).floor() - 1.0;
        let w = ((right * scale).ceil() - x + 1.0) as u32;
        let h = ((bottom * scale).ceil() - y + 1.0) as u32;
        if w > 8192 || h > 8192 || w * h > 20_000_000 {
            return Err("paragraph exceeds pixel budget".into());
        }
        let mut bitmap = Pixmap::new(w, h).ok_or("invalid paragraph size")?;
        let transform = Transform::from_scale(scale, scale).post_translate(-x, -y);
        crate::paint_text_block(&mut bitmap, transform, &layout, port, scope, "");
        let raster = ParagraphRaster {
            layout,
            bitmap: Arc::new(bitmap),
            left_px: x as i32,
            top_px: y as i32,
        };
        self.rasters.insert(key, raster.clone());
        Ok(raster)
    }
}

#[cfg(test)]
mod tests {
    use super::super::rich::RichBaseStyle;
    use super::*;
    use oc_domain::markup::Inline;

    fn input(width: f32) -> RichLayoutInput {
        RichLayoutInput::new(RichBaseStyle::new("Arial", 10.0, "#000000"), width, 100.0)
    }

    fn para(text: &str) -> Paragraph {
        Paragraph {
            align: None,
            children: vec![Inline::Text { value: text.into() }],
        }
    }

    #[test]
    fn key_changes_with_content_dims_and_epoch() {
        let a = paragraph_key(&para("one"), &input(200.0), 0);
        assert_eq!(a, paragraph_key(&para("one"), &input(200.0), 0));
        assert_ne!(a.hash, paragraph_key(&para("two"), &input(200.0), 0).hash);
        assert_ne!(
            a.width_bits,
            paragraph_key(&para("one"), &input(201.0), 0).width_bits
        );
        assert_ne!(a, paragraph_key(&para("one"), &input(200.0), 1));
    }

    #[test]
    fn lru_evicts_least_recent() {
        let mut cache = ParagraphCache::new(2);
        let (ka, kb, kc) = (
            paragraph_key(&para("a"), &input(200.0), 0),
            paragraph_key(&para("b"), &input(200.0), 0),
            paragraph_key(&para("c"), &input(200.0), 0),
        );
        cache.insert(ka.clone(), 1);
        cache.insert(kb.clone(), 2);
        assert_eq!(cache.get(&ka), Some(&1));
        cache.insert(kc, 3);
        assert_eq!(cache.peek(&kb), None);
        assert_eq!(cache.peek(&ka), Some(&1));
        assert_eq!(cache.len(), 2);
    }

    #[test]
    fn get_or_insert_caches_and_counts() {
        let mut cache = ParagraphCache::new(4);
        let key = paragraph_key(&para("x"), &input(200.0), 0);
        let computes = std::cell::Cell::new(0);
        for _ in 0..2 {
            let v = cache.get_or_insert_with(key.clone(), || {
                computes.set(computes.get() + 1);
                7
            });
            assert_eq!(*v, 7);
        }
        assert_eq!(computes.get(), 1);
        assert_eq!(cache.stats(), (1, 1));
    }
}
