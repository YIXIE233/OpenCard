mod assets;
use crate::ReadTicket;
use crate::address::{AddressError, guarded_path, normalize_project_path};
use image::DynamicImage;
use oc_domain::{
    OcError,
    project::{
        CustomBlockEntry, FontRegistryDocument, ProjectDictionary, ProjectFontComposition,
        RemoteResources, host_allowed, resolve_project_dictionary,
    },
    project_json::{
        parse_custom_block_registry_json, parse_font_registry_json, parse_locale_registry_json,
    },
};
use oc_host::{FileService, GitService, PackageService, StdFileService};
use oc_render::{FontAssetRef, ImageAssetRef, RenderResourcePort, RgbaImage};
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CropRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum IconSampling {
    #[default]
    Smooth,
    Pixelated,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct IconTransform {
    pub crop: Option<CropRect>,
    pub tint: Option<[u8; 4]>,
    pub sampling: IconSampling,
}

#[derive(Clone)]
pub struct ProjectResourceEnv {
    pub custom_block_limits: oc_render::scene::CustomBlockLimits,
    root: Arc<PathBuf>,
    files: Arc<dyn FileService>,
    packages: Arc<dyn PackageService>,
    git: Option<Arc<dyn GitService>>,
    revision: Option<String>,
    remote_policy: RemoteResources,
    remote: std::collections::BTreeMap<String, Arc<[u8]>>,
    mounts: std::collections::BTreeMap<String, String>,
    ticket: Option<Arc<Mutex<ReadTicket>>>,
}

impl ProjectResourceEnv {
    /// Explicit loading keeps construction with injected services free of disk
    /// reads. Projects without metadata default to deny.
    pub fn open(root: impl Into<PathBuf>) -> Result<Self, OcError> {
        let mut env = Self::new(root);
        let profile = oc_domain::project::PROJECT_PROFILE_PATH;
        if guarded_path(env.root(), profile)
            .map_err(address_error)?
            .is_file()
        {
            let doc = env.read_project_path(profile)?;
            let profile = oc_domain::project_json::parse_project_profile_json(
                std::str::from_utf8(&doc).map_err(error)?,
            )
            .ok_or_else(|| error("invalid project profile"))?;
            env.remote_policy = profile.remote_resources.unwrap_or(RemoteResources::Deny);
        }
        let packages = guarded_path(env.root(), ".opencard/packages").map_err(address_error)?;
        if packages.is_dir() {
            let mut paths = vec![];
            for entry in std::fs::read_dir(packages).map_err(error)? {
                let file = entry.map_err(error)?;
                let name = file.file_name().to_string_lossy().into_owned();
                if file.file_type().map_err(error)?.is_file() && name.ends_with(".ocpack") {
                    paths.push(format!(".opencard/packages/{name}"))
                }
            }
            paths.sort();
            for path in paths {
                env.mount_package(&path)?;
            }
        }
        Ok(env)
    }

    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self {
            root: Arc::new(root.into()),
            files: Arc::new(StdFileService::default()),
            packages: Arc::new(oc_host::OcPackMmapVfs::new()),
            git: None,
            revision: None,
            remote_policy: RemoteResources::Deny,
            custom_block_limits: Default::default(),
            remote: Default::default(),
            mounts: Default::default(),
            ticket: None,
        }
    }

    pub fn with_services(
        mut self,
        files: Arc<dyn FileService>,
        packages: Arc<dyn PackageService>,
    ) -> Self {
        self.files = files;
        self.packages = packages;
        self
    }

    pub fn with_git_snapshot(mut self, service: Arc<dyn GitService>, revision: String) -> Self {
        self.git = Some(service);
        self.revision = Some(revision);
        self
    }

    pub fn with_remote_policy(mut self, policy: RemoteResources) -> Self {
        self.remote_policy = policy;
        self
    }

    pub fn root(&self) -> &Path {
        self.root.as_path()
    }

    pub fn allows_remote_url(&self, url: &str) -> bool {
        let Ok(parsed) = url::Url::parse(url) else {
            return false;
        };
        parsed.scheme() == "https"
            && parsed.username().is_empty()
            && parsed.password().is_none()
            && parsed
                .host_str()
                .is_some_and(|host| host_allowed(Some(&self.remote_policy), host))
    }

    /// A per-fragment port. Register successes *and* failed probes (including
    /// alternate registry locations) without sharing tickets between fragments.
    pub fn recording(&self, ticket: Arc<Mutex<ReadTicket>>) -> Self {
        Self {
            ticket: Some(ticket),
            ..self.clone()
        }
    }

    /// Only asynchronous host work may fetch bytes. Render threads never do I/O
    /// over the network and re-check policy even for a cache hit.
    pub async fn fetch_remote(&mut self, url: &str, cache: &Path) -> Result<(), OcError> {
        if !self.allows_remote_url(url) {
            return Err(error("remote resource denied"));
        }
        let temp = tempfile::Builder::new()
            .suffix(".download")
            .tempfile_in(cache)
            .map_err(error)?
            .into_temp_path();
        oc_host::network_resource::download_network_resource(
            url.into(),
            temp.to_string_lossy().into_owned(),
            cache.to_string_lossy().into_owned(),
            |_| {},
        )
        .await
        .map_err(error)?;
        self.remote
            .insert(url.into(), self.files.read(&temp)?.into());
        Ok(())
    }

    pub fn read_project_path(&self, relative: &str) -> Result<Arc<[u8]>, OcError> {
        let result = self.lookup(relative);
        if let Some(ticket) = &self.ticket {
            let mut ticket = ticket.lock().unwrap();
            if let Some((pkg, _)) = relative.split_once('#')
                && !pkg.is_empty()
            {
                ticket.resource(
                    self.mounts.get(pkg).map(String::as_str).unwrap_or(pkg),
                    result.is_ok(),
                )
            }
            ticket.resource(relative, result.is_ok())
        }
        result
    }

    fn lookup(&self, relative: &str) -> Result<Arc<[u8]>, OcError> {
        if relative.contains("://") {
            if !self.allows_remote_url(relative) {
                return Err(error("remote resource denied"));
            }
            return self
                .remote
                .get(relative)
                .cloned()
                .ok_or_else(|| error("remote asset not prefetched"));
        }
        let relative = relative.strip_prefix('#').unwrap_or(relative);
        let (normalized, package_entry) = match relative.split_once('#') {
            Some((package, entry)) => (
                normalize_project_path(
                    self.mounts
                        .get(package)
                        .map(String::as_str)
                        .unwrap_or(package),
                )
                .map_err(address_error)?,
                Some(
                    normalize_project_path(entry.strip_prefix('/').unwrap_or(entry))
                        .map_err(address_error)?,
                ),
            ),
            None => (
                normalize_project_path(relative).map_err(address_error)?,
                None,
            ),
        };
        if let Some(entry) = package_entry {
            if !normalized.starts_with(".opencard/packages/") || !normalized.ends_with(".ocpack") {
                return Err(error("package archive must be under .opencard/packages"));
            }
            if let (Some(git), Some(revision)) = (&self.git, &self.revision) {
                // A Git blob has no path for mmap. Stage only the compressed
                // archive, never unpack it or fall back to a live package.
                use std::io::Write;
                let archive = git.read_revision(&self.root, revision, Path::new(&normalized))?;
                let mut temp = tempfile::Builder::new()
                    .suffix(".ocpack")
                    .tempfile()
                    .map_err(error)?;
                temp.write_all(&archive).map_err(error)?;
                return oc_host::OcPackMmapVfs::new()
                    .read_entry(temp.path(), &entry)
                    .map(Arc::from);
            }
            let package_path = guarded_path(&self.root, &normalized).map_err(address_error)?;
            return self
                .packages
                .read_entry(&package_path, &entry)
                .map(Arc::from);
        }
        if normalized
            .to_ascii_lowercase()
            .starts_with(".opencard/packages/")
        {
            return Err(error("package path requires an entry after '#'"));
        }
        if let (Some(git), Some(revision)) = (&self.git, &self.revision) {
            return git
                .read_revision(&self.root, revision, Path::new(&normalized))
                .map(Arc::from);
        }
        self.files
            .read(&guarded_path(&self.root, &normalized).map_err(address_error)?)
            .map(Arc::from)
    }

    pub fn read_composition(&self, relative: &str) -> Result<Arc<[u8]>, OcError> {
        self.read_project_path(relative)
    }

    pub fn font_registry(&self) -> Result<FontRegistryDocument, OcError> {
        let bytes = self
            .read_project_path(".opencard/fonts/fonts.json")
            .or_else(|_| self.read_project_path(".opencard/fonts.json"))?;
        let text = std::str::from_utf8(&bytes).map_err(error)?;
        parse_font_registry_json(text).ok_or_else(|| error("invalid project font registry"))
    }

    pub fn font_composition(&self, key: &str) -> Result<Option<ProjectFontComposition>, OcError> {
        Ok(self
            .font_registry()?
            .compositions
            .into_iter()
            .find(|item| item.key == key))
    }

    pub fn custom_block(
        &self,
        collection: &str,
        key: &str,
    ) -> Result<Option<CustomBlockEntry>, OcError> {
        let bytes = self
            .read_project_path(".opencard/blocks/blocks.json")
            .or_else(|_| self.read_project_path(".opencard/blocks.json"))?;
        let text = std::str::from_utf8(&bytes).map_err(error)?;
        let collections = parse_custom_block_registry_json(text)
            .ok_or_else(|| error("invalid custom-block registry"))?;
        Ok(collections
            .into_iter()
            .find(|item| item.key == collection)
            .and_then(|item| item.blocks.into_iter().find(|block| block.key == key)))
    }

    /// Resolves active locale, exact interface locale, then primary-language
    /// fallback; absent records fall back to the caller-provided key.
    pub fn localized_text(
        &self,
        key: &str,
        interface_language: Option<&str>,
    ) -> Result<String, OcError> {
        let bytes = self.read_project_path(".opencard/locale.json")?;
        let text = std::str::from_utf8(&bytes).map_err(error)?;
        let dictionary: ProjectDictionary = parse_locale_registry_json(text)
            .ok_or_else(|| error("invalid project locale registry"))?;
        let resolved = resolve_project_dictionary(&dictionary, interface_language);
        Ok(resolved
            .values
            .into_iter()
            .find(|(candidate, _)| candidate == key)
            .map(|(_, value)| value)
            .unwrap_or_else(|| key.to_owned()))
    }

    pub fn image_with_transform(
        &self,
        asset: &ImageAssetRef,
        transform: IconTransform,
    ) -> Result<RgbaImage, OcError> {
        let bytes = self.read_asset(&asset.scope, &asset.key)?;
        let decoded = assets::decode(&bytes)?;
        transform_image(decoded, transform)
    }

    fn read_asset(&self, scope: &str, key: &str) -> Result<Arc<[u8]>, OcError> {
        let path = if scope.is_empty() || matches!(scope, "project" | "current" | "host") {
            key.to_owned()
        } else if let Some(package) = scope.strip_prefix("package:") {
            format!("{package}#{key}")
        } else if scope.starts_with(".opencard/packages/") || scope.ends_with(".ocpack") {
            format!("{scope}#{key}")
        } else {
            format!("{scope}/{key}")
        };
        self.read_project_path(&path)
    }
}

fn error(message: impl std::fmt::Display) -> OcError {
    OcError {
        code: "oc-workspace/resource",
        message: message.to_string(),
    }
}

fn address_error(issue: AddressError) -> OcError {
    error(format!("invalid project-relative resource path: {issue:?}"))
}

fn transform_image(image: DynamicImage, transform: IconTransform) -> Result<RgbaImage, OcError> {
    let mut rgba = image.to_rgba8();
    if let Some(crop) = transform.crop {
        if !crop.x.is_finite()
            || !crop.y.is_finite()
            || !crop.width.is_finite()
            || !crop.height.is_finite()
            || crop.x < 0.0
            || crop.y < 0.0
            || crop.width <= 0.0
            || crop.height <= 0.0
        {
            return Err(error("invalid icon crop rectangle"));
        }
        let x = (crop.x * rgba.width() as f32)
            .floor()
            .clamp(0.0, rgba.width() as f32) as u32;
        let y = (crop.y * rgba.height() as f32)
            .floor()
            .clamp(0.0, rgba.height() as f32) as u32;
        let right = ((crop.x + crop.width) * rgba.width() as f32)
            .ceil()
            .clamp(x as f32, rgba.width() as f32) as u32;
        let bottom = ((crop.y + crop.height) * rgba.height() as f32)
            .ceil()
            .clamp(y as f32, rgba.height() as f32) as u32;
        if right == x || bottom == y {
            return Err(error("icon crop is empty"));
        }
        rgba = image::imageops::crop_imm(&rgba, x, y, right - x, bottom - y).to_image();
    }
    if let Some(tint) = transform.tint {
        for pixel in rgba.pixels_mut() {
            for channel in 0..3 {
                pixel[channel] =
                    ((u16::from(pixel[channel]) * u16::from(tint[channel]) + 127) / 255) as u8;
            }
            pixel[3] = ((u16::from(pixel[3]) * u16::from(tint[3]) + 127) / 255) as u8;
        }
    }
    // Nearest-neighbour is a scaling policy; never downsample a native-size icon.
    let (width, height) = rgba.dimensions();
    Ok(RgbaImage {
        width,
        height,
        pixels: Arc::from(rgba.into_raw()),
    })
}

impl RenderResourcePort for ProjectResourceEnv {
    fn font_bytes(&self, asset: &FontAssetRef) -> Result<Arc<[u8]>, OcError> {
        let bytes = if asset.scope == "family" {
            use oc_domain::project::{FontStyle, FontWeight};
            let paths =
                self.font_sources(&asset.key, FontWeight::Normal, FontStyle::Upright, None)?;
            self.read_project_path(paths.first().ok_or_else(|| error("missing font family"))?)?
        } else {
            self.read_asset(&asset.scope, &asset.key)?
        };
        if assets::usable_font(&bytes, asset.face_index) {
            return Ok(bytes);
        }
        let repaired = oc_render::font::repair_truetype(&bytes).map_err(error)?;
        if !assets::usable_font(&repaired, asset.face_index) {
            return Err(error("unusable repaired font"));
        }
        Ok(Arc::from(repaired))
    }

    fn image(&self, asset: &ImageAssetRef) -> Result<RgbaImage, OcError> {
        if let Some(set) = asset.scope.strip_prefix("icon:") {
            return self.icon("project", set, &asset.key, None, None);
        }
        self.image_with_transform(asset, IconTransform::default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_policy_requires_https_and_matching_host() {
        let env = ProjectResourceEnv::new(".")
            .with_remote_policy(RemoteResources::Allowlist(vec!["*.example.com".into()]));
        assert!(env.allows_remote_url("https://img.example.com/a.png"));
        assert!(!env.allows_remote_url("http://img.example.com/a.png"));
        assert!(!env.allows_remote_url("https://example.com/a.png"));
        assert!(!env.allows_remote_url("https://img.example.com@evil.test/a.png"));
    }

    #[test]
    fn tint_is_applied_without_touching_source_storage() {
        let mut image = image::RgbaImage::new(2, 2);
        for pixel in image.pixels_mut() {
            *pixel = image::Rgba([255, 128, 0, 255]);
        }
        let output = transform_image(
            DynamicImage::ImageRgba8(image),
            IconTransform {
                tint: Some([128, 255, 255, 255]),
                ..IconTransform::default()
            },
        )
        .unwrap();
        assert_eq!(&output.pixels[..4], &[128, 128, 0, 255]);
    }

    #[test]
    fn locale_uses_primary_language_fallback_then_base_value() {
        let root = std::env::temp_dir().join(format!("oc-locale-{}", std::process::id()));
        let registry = root.join(".opencard/locale.json");
        std::fs::create_dir_all(registry.parent().unwrap()).unwrap();
        std::fs::write(
            &registry,
            "{\"base\":{\"title\":\"Base\"},\"languages\":{\"en-US\":{\"title\":\"Localized\"}}}",
        )
        .unwrap();
        let env = ProjectResourceEnv::new(&root);
        assert_eq!(
            env.localized_text("title", Some("en-GB")).unwrap(),
            "Localized"
        );
        assert_eq!(
            env.localized_text("missing", Some("en-GB")).unwrap(),
            "missing"
        );
        let _ = std::fs::remove_dir_all(root);
    }
}
