//! NSH's Debian payload: inspect the packaged file, never follow archive links on disk.
use super::{invalid_data, verify_desktop_entry, verify_no_webkit_readelf};
use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use std::{
    io::{self, Read, Write},
    path::{Component, Path},
    process::{Command, Stdio},
};
use tar::{Archive, Builder};

const DESKTOP: &str = "usr/share/applications/per.yiguwang.opencard.desktop";
const BIN: &str = "usr/bin/OpenCard";
const LINK: &str = "../lib/per.yiguwang.opencard/OpenCard";
const ELF: &str = "usr/lib/per.yiguwang.opencard/OpenCard";
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

// Debian's md5sums file uses the uncompressed bytes. This is a packaging checksum,
// not a substitute for the release archive's SHA-256.
fn md5(bytes: &[u8]) -> io::Result<String> {
    let mut child = Command::new("md5sum")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    child.stdin.take().unwrap().write_all(bytes)?;
    let output = child.wait_with_output()?;
    let digest = output
        .stdout
        .get(..32)
        .ok_or_else(|| invalid_data("missing MD5"))?;
    if !output.status.success() || !digest.iter().all(u8::is_ascii_hexdigit) {
        return Err(invalid_data("md5sum failed"));
    }
    Ok(String::from_utf8(digest.to_vec()).map_err(invalid_data)?)
}

pub(super) struct DesktopHash {
    old: String,
    new: String,
}

impl DesktopHash {
    pub(super) fn update(&self, bytes: &[u8]) -> io::Result<Vec<u8>> {
        let text = std::str::from_utf8(bytes).map_err(invalid_data)?;
        let mut found = false;
        let mut out = String::with_capacity(text.len());
        for line in text.split_inclusive('\n') {
            if line.split_whitespace().nth(1) == Some(DESKTOP) {
                if found || line.trim_end() != format!("{}  {DESKTOP}", self.old) {
                    return Err(invalid_data("duplicate or incorrect desktop MD5"));
                }
                found = true;
                out.push_str(&self.new);
                out.push_str(&line[32..]);
            } else {
                out.push_str(line);
            }
        }
        if !found {
            return Err(invalid_data("missing desktop MD5"));
        }
        Ok(out.into_bytes())
    }
}

fn normalized(path: &Path) -> io::Result<&Path> {
    let path = path.strip_prefix(".").unwrap_or(path);
    if path
        .components()
        .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err(invalid_data("unexpected Debian payload path"));
    }
    Ok(path)
}

fn desktop_entry(text: &str) -> Result<String> {
    let mut output = String::new();
    let mut main = false;
    for line in text.split_inclusive('\n') {
        if line.starts_with('[') {
            main = line.trim_end() == "[Desktop Entry]";
        }
        if main && line.trim_end() == "StartupWMClass=per.yiguwang.opencard" {
            output.push_str("StartupWMClass=OpenCard\n");
        } else {
            output.push_str(line);
        }
    }
    verify_desktop_entry(&output)?;
    Ok(output)
}

pub(super) fn rewrite_payload(gzip: &[u8]) -> Result<(Vec<u8>, DesktopHash)> {
    let mut input = Archive::new(GzDecoder::new(gzip));
    let mut output = Builder::new(GzEncoder::new(Vec::new(), Compression::default()));
    let mut digest = None;
    // Preserve extended headers, symlinks, permissions and order, including long asset names.
    for item in input.entries()?.raw(true) {
        let mut item = item?;
        let mut header = item.header().clone();
        if normalized(&item.path()?)? == Path::new(DESKTOP) {
            if digest.is_some() || !header.entry_type().is_file() {
                return Err("duplicate or non-regular desktop file".into());
            }
            let mut original = String::new();
            item.read_to_string(&mut original)?;
            let updated = desktop_entry(&original)?;
            digest = Some(DesktopHash {
                old: md5(original.as_bytes())?,
                new: md5(updated.as_bytes())?,
            });
            header.set_size(updated.len() as u64);
            header.set_cksum();
            output.append(&header, updated.as_bytes())?;
        } else {
            output.append(&header, item)?;
        }
    }
    Ok((
        output.into_inner()?.finish()?,
        digest.ok_or("missing OpenCard desktop file")?,
    ))
}

fn verify_sums(control: &[u8], digest: String) -> Result<()> {
    let hash = DesktopHash {
        old: digest.clone(),
        new: digest,
    };
    let mut found = false;
    for entry in Archive::new(GzDecoder::new(control)).entries()? {
        let mut entry = entry?;
        if normalized(&entry.path()?)? == Path::new("md5sums") {
            if found || !entry.header().entry_type().is_file() {
                return Err("invalid md5sums".into());
            }
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes)?;
            hash.update(&bytes)?;
            found = true;
        }
    }
    if !found {
        return Err("missing NSH md5sums".into());
    }
    Ok(())
}

fn check_launcher(target: Option<&Path>) -> Result<()> {
    if target != Some(Path::new(LINK)) {
        return Err("unexpected OpenCard launcher target".into());
    }
    Ok(())
}

pub(super) fn audit_payload(gzip: &[u8], control: &[u8]) -> Result<()> {
    let mut launcher = false;
    let mut binary = None;
    let mut desktop = None;
    let mut seen = std::collections::HashSet::new();
    for item in Archive::new(GzDecoder::new(gzip)).entries()? {
        let mut item = item?;
        let raw = item.path()?.into_owned();
        let path = normalized(&raw)?;
        if !seen.insert(path.to_owned()) {
            return Err(format!("duplicate payload path: {}", path.display()).into());
        }
        let kind = item.header().entry_type();
        if kind.is_symlink() && path == Path::new(BIN) {
            check_launcher(item.link_name()?.as_deref())?;
            launcher = true;
        } else if !kind.is_dir() && !kind.is_file() {
            return Err(format!(
                "unexpected payload link or special file: {}",
                path.display()
            )
            .into());
        } else if path == Path::new(DESKTOP) && kind.is_file() {
            let mut text = String::new();
            item.read_to_string(&mut text)?;
            verify_desktop_entry(&text)?;
            desktop = Some(md5(text.as_bytes())?);
        } else if path == Path::new(ELF) || path == Path::new(BIN) {
            if !kind.is_file() || item.header().mode()? & 0o111 == 0 || binary.is_some() {
                return Err("invalid or ambiguous OpenCard executable".into());
            }
            let mut magic = [0; 4];
            item.read_exact(&mut magic)?;
            if &magic != b"\x7fELF" {
                return Err("not an OpenCard ELF".into());
            }
            let mut file = tempfile::NamedTempFile::new()?;
            file.write_all(&magic)?;
            io::copy(&mut item, &mut file)?;
            binary = Some((file, path == Path::new(ELF)));
        }
    }
    let (file, in_lib) = binary.ok_or("missing OpenCard binary")?;
    if launcher != in_lib {
        return Err("missing or mismatched OpenCard launcher".into());
    }
    verify_sums(control, desktop.ok_or("missing desktop file")?)?;
    let result = Command::new("readelf")
        .env("LC_ALL", "C")
        .arg("-d")
        .arg(file.path())
        .output()?;
    if !result.status.success() {
        return Err("cannot inspect OpenCard ELF".into());
    }
    verify_no_webkit_readelf(&String::from_utf8_lossy(&result.stdout))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launcher_must_point_to_the_exact_bundled_binary() {
        assert!(check_launcher(Some(Path::new(LINK))).is_ok());
        for name in [
            "/usr/bin/OpenCard",
            "../../outside",
            "../lib/other/OpenCard",
        ] {
            assert!(check_launcher(Some(Path::new(name))).is_err());
        }
        assert!(normalized(Path::new("usr/bin/../OpenCard")).is_err());
        assert!(normalized(Path::new("/usr/bin/OpenCard")).is_err());
    }

    #[test]
    fn desktop_rewrite_is_scoped_and_idempotent() {
        let text = concat!(
            "[Desktop Entry]\nStartupWMClass=per.yiguwang.opencard\n",
            "MimeType=application/vnd.opencard.card+json;application/vnd.opencard.custom-block+json;",
            "application/vnd.opencard.resource-package+zip;application/vnd.opencard.project-template+zip;\n",
            "[Desktop Action other]\nStartupWMClass=per.yiguwang.opencard\n"
        );
        let revised = desktop_entry(text).unwrap();
        assert_eq!(
            revised,
            text.replacen("per.yiguwang.opencard", "OpenCard", 1)
        );
        assert_eq!(desktop_entry(&revised).unwrap(), revised);
        assert!(desktop_entry(&text.replace("per.yiguwang.opencard", "unknown")).is_err());
    }

    #[test]
    fn desktop_md5_is_verified_before_replacing_only_one_record() {
        let hash = DesktopHash {
            old: "a".repeat(32),
            new: "b".repeat(32),
        };
        let raw = format!("{}  {DESKTOP}\n{}  {ELF}\n", hash.old, hash.old);
        let next = hash.update(raw.as_bytes()).unwrap();
        assert_eq!(next, raw.replacen(&hash.old, &hash.new, 1).as_bytes());
        assert!(hash.update(&next).is_err());
        assert!(hash.update(raw.repeat(2).as_bytes()).is_err());
        assert!(hash.update(b"").is_err());
    }
}
