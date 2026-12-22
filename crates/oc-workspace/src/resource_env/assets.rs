use super::*;
use oc_domain::{
    project::{FontStyle, FontWeight, IconTint, is_key_slug, parse_package_qualifier},
    project_json::parse_icon_set_manifest_json,
};
use resvg::{tiny_skia, usvg};

impl ProjectResourceEnv {
    /// Bind by the archive's declared coordinate, not its filename.
    pub fn mount_package(&mut self, path: &str) -> Result<String, OcError> {
        let manifest = self.read_project_path(&format!("{path}#.opencard/manifest.json"))?;
        let doc: serde_json::Value = serde_json::from_slice(&manifest).map_err(error)?;
        let part = |k: &str| {
            doc[k]
                .as_str()
                .ok_or_else(|| error("missing package identity"))
        };
        let name = format!("{}/{}", part("author")?, part("name")?);
        let qualified = format!("{name}@{}", part("version")?);
        parse_package_qualifier(&qualified).ok_or_else(|| error("invalid package identity"))?;
        if self.mounts.get(&qualified).is_some_and(|p| p != path) {
            return Err(error("duplicate package coordinate"));
        }
        self.mounts.insert(qualified.clone(), path.into());
        self.mounts.entry(name).or_insert_with(|| path.into());
        Ok(qualified)
    }

    pub fn font_sources(
        &self,
        key: &str,
        weight: FontWeight,
        style: FontStyle,
        codepoint: Option<char>,
    ) -> Result<Vec<String>, OcError> {
        let registry = self.font_registry()?;
        let families: Vec<_> =
            if let Some(composition) = registry.compositions.iter().find(|c| c.key == key) {
                composition
                    .members
                    .iter()
                    .filter(|m| {
                        m.ranges.as_ref().is_none_or(|ranges| {
                            codepoint.is_none_or(|ch| {
                                ranges
                                    .iter()
                                    .any(|r| (r.start..=r.end).contains(&(ch as u32)))
                            })
                        })
                    })
                    .map(|m| m.font_key.as_str())
                    .collect()
            } else {
                vec![key]
            };
        let mut paths = vec![];
        for family in families {
            if let Some(f) = registry.families.iter().find(|f| f.key == family) {
                let best = f.file_entries().into_iter().min_by_key(|(w, s, _)| {
                    (*s != style, w.css_value().abs_diff(weight.css_value()))
                });
                if let Some((_, _, src)) = best {
                    paths.push(src)
                }
            }
        }
        Ok(paths)
    }

    pub fn block_bytes(&self, collection: &str, key: &str) -> Result<Arc<[u8]>, OcError> {
        let entry = self
            .custom_block(collection, key)?
            .ok_or_else(|| error("unknown custom block"))?;
        self.read_project_path(&entry.source)
    }

    pub fn icon(
        &self,
        scope: &str,
        set: &str,
        key: &str,
        context_color: Option<[u8; 4]>,
        size: Option<(u32, u32)>,
    ) -> Result<RgbaImage, OcError> {
        if !is_key_slug(set) {
            return Err(error("invalid icon set"));
        }
        let manifest = self.read_asset(scope, &format!(".opencard/icons/{set}/icon-set.json"))?;
        let icons =
            parse_icon_set_manifest_json(set, std::str::from_utf8(&manifest).map_err(error)?)
                .ok_or_else(|| error("bad icon manifest"))?;
        let icon = icons
            .icons
            .into_iter()
            .find(|i| i.icon_key == key)
            .ok_or_else(|| error("unknown icon"))?;
        let mut image = decode(&self.read_asset(scope, &icon.source)?)?;
        if let Some(c) = icon.crop {
            if c.x.saturating_add(c.w) > image.width() || c.y.saturating_add(c.h) > image.height() {
                return Err(error("crop outside icon"));
            }
            image = image.crop_imm(c.x, c.y, c.w, c.h);
        }
        if icon.tint == IconTint::Context
            && let Some(color) = context_color
        {
            let mut rgba = image.into_rgba8();
            for p in rgba.pixels_mut() {
                let alpha = ((u16::from(p[3]) * u16::from(color[3]) + 127) / 255) as u8;
                *p = image::Rgba([color[0], color[1], color[2], alpha]);
            }
            image = DynamicImage::ImageRgba8(rgba);
        }
        let sampling = if icon.pixelated == Some(true) {
            IconSampling::Pixelated
        } else {
            IconSampling::Smooth
        };
        let native = transform_image(image, IconTransform::default())?;
        if let Some((w, h)) = size {
            scale(native, w, h, sampling)
        } else {
            Ok(native)
        }
    }

    pub fn scaled_image(
        &self,
        asset: &ImageAssetRef,
        transform: IconTransform,
        width: u32,
        height: u32,
    ) -> Result<RgbaImage, OcError> {
        scale(
            self.image_with_transform(asset, transform)?,
            width,
            height,
            transform.sampling,
        )
    }
}

fn check_size(w: u32, h: u32) -> Result<(), OcError> {
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > 64 * 1024 * 1024 {
        return Err(error("invalid resource dimensions"));
    }
    Ok(())
}
fn scale(image: RgbaImage, w: u32, h: u32, sampling: IconSampling) -> Result<RgbaImage, OcError> {
    check_size(w, h)?;
    let mode = match sampling {
        IconSampling::Pixelated => image::imageops::FilterType::Nearest,
        IconSampling::Smooth => image::imageops::FilterType::Triangle,
    };
    let pixels = image::ImageBuffer::<image::Rgba<u8>, _>::from_raw(
        image.width,
        image.height,
        image.pixels.as_ref(),
    )
    .ok_or_else(|| error("invalid buffer"))?;
    let scaled = image::imageops::resize(&pixels, w, h, mode);
    Ok(RgbaImage {
        width: w,
        height: h,
        pixels: scaled.into_raw().into(),
    })
}

pub(super) fn decode(bytes: &[u8]) -> Result<DynamicImage, OcError> {
    if image::guess_format(bytes).is_ok() {
        return image::load_from_memory(bytes).map_err(error);
    }
    // Sandboxed SVG: resolve inline data only, no paths relative to the process cwd.
    let mut options = usvg::Options::default();
    options.image_href_resolver.resolve_string = Box::new(|_, _| None);
    let tree = usvg::Tree::from_data(bytes, &options).map_err(error)?;
    let size = tree.size().to_int_size();
    let (w, h) = (size.width(), size.height());
    check_size(w, h)?;
    let mut pixmap = tiny_skia::Pixmap::new(w, h).ok_or_else(|| error("invalid svg size"))?;
    resvg::render(
        &tree,
        tiny_skia::Transform::identity(),
        &mut pixmap.as_mut(),
    );
    let pixels = image::RgbaImage::from_fn(w, h, |x, y| {
        let p = pixmap.pixels()[(y * w + x) as usize].demultiply();
        image::Rgba([p.red(), p.green(), p.blue(), p.alpha()])
    });
    Ok(DynamicImage::ImageRgba8(pixels))
}

pub(super) fn usable_font(bytes: &[u8], index: u32) -> bool {
    use read_fonts::{FontRef, TableProvider};
    let Ok(font) = FontRef::from_index(bytes, index) else {
        return false;
    };
    let Ok(metrics) = font.maxp() else {
        return false;
    };
    let count = metrics.num_glyphs();
    if count == 0
        || !font.hhea().is_ok_and(|h| h.number_of_h_metrics() <= count)
        || font.hmtx().is_err()
    {
        return false;
    }
    if font.glyf().is_ok()
        && !font
            .loca(None)
            .is_ok_and(|loca| loca.len() >= usize::from(count))
    {
        return false;
    }
    oc_render::font::vault::cmap_mappings(bytes, index).is_ok_and(|map| !map.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn corrupt_true_type_repaired_only_in_memory_and_resolved_by_family() {
        let dir = tempfile::tempdir().unwrap();
        let mut bytes =
            include_bytes!("../../../../assets/fonts/JetBrainsMono-numeric.ttf").to_vec();
        assert!(usable_font(&bytes, 0));
        let maxp = bytes[12..]
            .chunks_exact(16)
            .find(|entry| entry.starts_with(b"maxp"))
            .unwrap();
        let offset = u32::from_be_bytes(maxp[8..12].try_into().unwrap()) as usize;
        bytes[offset + 4..offset + 6].copy_from_slice(&u16::MAX.to_be_bytes());
        assert!(!usable_font(&bytes, 0));
        let file = dir.path().join("digits.ttf");
        std::fs::write(&file, &bytes).unwrap();
        std::fs::create_dir(dir.path().join(".opencard")).unwrap();
        std::fs::write(dir.path().join(".opencard/fonts.json"),concat!(
            r#"{"families":[{"key":"digits","name":"Digits","files":{"normal":{"upright":"digits.ttf"}}}],"#,
            r#""compositions":[{"key":"combo","name":"Combo","members":[{"fontKey":"digits","ranges":[{"start":48,"end":57}]}]}]}"#
        )).unwrap();
        let env = ProjectResourceEnv::open(dir.path()).unwrap();
        let path = |ch| {
            env.font_sources("combo", FontWeight::Normal, FontStyle::Upright, Some(ch))
                .unwrap()
        };
        assert_eq!(path('0'), ["digits.ttf"]);
        assert!(path('A').is_empty());
        let data = env
            .font_bytes(&FontAssetRef {
                scope: "family".into(),
                key: "combo".into(),
                face_index: 0,
            })
            .unwrap();
        assert!(usable_font(&data, 0));
        assert_eq!(std::fs::read(file).unwrap(), bytes);
    }
    #[test]
    fn real_mmap_package_and_recorded_misses() {
        let tmp = tempfile::tempdir().unwrap();
        let archive = ".opencard/packages/icons.ocpack";
        std::fs::create_dir_all(tmp.path().join(".opencard/packages")).unwrap();
        std::fs::copy(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../assets/resources/packages/game-icons.ocpack"),
            tmp.path().join(archive),
        )
        .unwrap();
        let ticket = Arc::new(Mutex::new(ReadTicket::default()));
        let mut env = ProjectResourceEnv::new(tmp.path()).recording(ticket.clone());
        let coordinate = env.mount_package(archive).unwrap();
        let image = env
            .image(&ImageAssetRef {
                scope: format!("package:{coordinate}"),
                key: ".opencard/icons/arimaa/camel-head.svg".into(),
            })
            .unwrap();
        assert!(image.pixels.chunks_exact(4).any(|p| p[3] > 0));
        assert!(env.read_project_path("missing.png").is_err());
        assert!(!ticket.lock().unwrap().reads.last().unwrap().found);
        assert!(!tmp.path().join(".opencard/icons").exists());
    }

    struct Revision;
    impl GitService for Revision {
        fn read_revision(&self, _: &Path, rev: &str, path: &Path) -> Result<Vec<u8>, OcError> {
            assert_eq!(rev, "prior");
            assert_eq!(path, Path::new("demo.txt"));
            Ok(b"older".to_vec())
        }
    }
    #[test]
    fn snapshot_and_policy_are_not_live_fallbacks() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("demo.txt"), "newer").unwrap();
        let env = ProjectResourceEnv::new(tmp.path())
            .with_git_snapshot(Arc::new(Revision), "prior".into());
        assert_eq!(
            env.read_project_path("demo.txt").unwrap().as_ref(),
            b"older"
        );
        assert!(env.read_project_path("https://example.com/foo").is_err());
        assert!(env.read_project_path("../foo").is_err());
        assert!(
            env.with_remote_policy(RemoteResources::AllowAll)
                .allows_remote_url("https://example.com/foo")
        );
    }
    #[test]
    fn context_svg_and_pixel_crop() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join(".opencard/icons/a");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("icon-set.json"),concat!(r#"{"name":"A","icons":[{"key":"a","name":"A","source":"a.svg"},"#,
            r#"{"key":"b","name":"B","source":"b.png","pixelated":true,"crop":{"x":1,"y":0,"w":1,"h":1}}]}"#)).unwrap();
        std::fs::write(
            dir.join("a.svg"),
            concat!(
                r#"<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2">"#,
                r#"<rect width="2" height="2"/></svg>"#
            ),
        )
        .unwrap();
        let mut png = image::RgbaImage::new(2, 1);
        png.put_pixel(1, 0, image::Rgba([1, 2, 3, 255]));
        png.save(dir.join("b.png")).unwrap();
        let env = ProjectResourceEnv::new(tmp.path());
        let image = env
            .icon("project", "a", "a", Some([54, 55, 56, 120]), None)
            .unwrap();
        assert_eq!(image.pixels.as_ref(), [54, 55, 56, 120].repeat(4));
        let image = env.icon("project", "a", "b", None, Some((3, 3))).unwrap();
        assert_eq!(image.pixels.as_ref(), [1, 2, 3, 255].repeat(9));
    }
}
