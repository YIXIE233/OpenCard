use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::{self, Cursor, Read},
    path::{Path, PathBuf},
    process::Command,
};
use tar::{Archive, Builder};

const SDK: &str = r"C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64";

fn main() {
    if let Err(error) = run() {
        eprintln!("verify-release-clean: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    match args.first().and_then(|arg| arg.to_str()) {
        Some("sanitize-deb") if args.len() == 2 => {
            let path = PathBuf::from(&args[1]);
            sanitize_deb(&path)?;
            println!("verify-release-clean: sanitized {}", path.display());
        }
        Some("audit-app") if args.len() == 2 => {
            let root = PathBuf::from(&args[1]);
            let count = audit_app(&root)?;
            println!(
                "verify-release-clean: audited {count} generated app graph(s); no prohibited WebView crates"
            );
        }
        Some("audit-macos-app") if args.len() == 2 => {
            let root = PathBuf::from(&args[1]);
            audit_macos_app(&root)?;
            println!(
                "verify-release-clean: macOS bundle and static dependency checks passed (runtime not assessed)"
            );
        }
        Some("audit-deb") if args.len() == 2 => {
            let path = PathBuf::from(&args[1]);
            audit_deb(&path)?;
            println!("verify-release-clean: audited Debian desktop metadata and ELF linkage");
        }
        Some("stage-dxc") if args.len() == 2 || args.len() == 3 => {
            let (source, exe) = if args.len() == 3 {
                (PathBuf::from(&args[1]), PathBuf::from(&args[2]))
            } else {
                (PathBuf::from(SDK), PathBuf::from(&args[1]))
            };
            stage_dxc(&source, &exe)?;
            println!("verify-release-clean: DXC/DXIL staged and SHA-256 verified");
        }
        _ => {
            eprintln!(
                "Usage: verify-release-clean sanitize-deb FILE | audit-deb FILE | audit-app APP_ROOT \
                | audit-macos-app APP | stage-dxc [SDK_DIR] DEST_DIR_OR_EXE"
            );
            std::process::exit(2);
        }
    }
    Ok(())
}

fn verify_desktop_entry(text: &str) -> Result<(), Box<dyn std::error::Error>> {
    let fields = text
        .lines()
        .skip_while(|line| line.trim() != "[Desktop Entry]")
        .skip(1)
        .map(str::trim)
        .take_while(|line| !line.starts_with('['));
    if fields
        .clone()
        .filter_map(|line| line.strip_prefix("StartupWMClass="))
        .collect::<Vec<_>>()
        != ["OpenCard"]
    {
        return Err("desktop entry must declare StartupWMClass=OpenCard".into());
    }
    let mime_lines: Vec<_> = fields
        .filter_map(|line| line.strip_prefix("MimeType="))
        .collect();
    let [mime_line] = mime_lines.as_slice() else {
        return Err("expected one MimeType field".into());
    };
    for mime in [
        "application/vnd.opencard.card+json",
        "application/vnd.opencard.custom-block+json",
        "application/vnd.opencard.resource-package+zip",
        "application/vnd.opencard.project-template+zip",
    ] {
        if !mime_line.split(';').any(|item| item == mime) {
            return Err(format!("desktop entry is missing {mime}").into());
        }
    }
    Ok(())
}

fn verify_no_webkit_readelf(output: &str) -> Result<(), Box<dyn std::error::Error>> {
    if !output.contains("NEEDED") {
        return Err("missing ELF dynamic dependency evidence".into());
    }
    if output.to_ascii_lowercase().contains("webkit") {
        return Err("ELF dynamic section links WebKit".into());
    }
    Ok(())
}

fn audit_deb(path: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let members = parse_ar(&fs::read(path)?)?;
    let control = members
        .iter()
        .find(|m| m.name == "control.tar.gz")
        .ok_or("missing control.tar.gz")?;
    let mut archive = Archive::new(GzDecoder::new(control.data.as_slice()));
    let mut found = false;
    for item in archive.entries()? {
        let mut item = item?;
        if matches!(item.path()?.to_str(), Some("control" | "./control")) {
            let mut text = String::new();
            item.read_to_string(&mut text)?;
            if found
                || !text.lines().any(|line| line.starts_with("Package: "))
                || text.to_ascii_lowercase().contains("webkit")
            {
                return Err("invalid or WebKit-dependent Debian control".into());
            }
            found = true;
        }
    }
    if !found {
        return Err("control.tar.gz has no control file".into());
    }
    let data = members
        .iter()
        .find(|member| member.name.starts_with("data.tar"))
        .ok_or("Debian archive has no data tar member")?;
    let temp = tempfile::tempdir()?;
    let archive = temp.path().join("data.tar");
    fs::write(&archive, &data.data)?;
    let listing = Command::new("tar").arg("-tf").arg(&archive).output()?;
    if !listing.status.success() {
        return Err(String::from_utf8_lossy(&listing.stderr).into_owned().into());
    }
    let entries = String::from_utf8(listing.stdout)?;
    let desktop = entries
        .lines()
        .find(|entry| {
            entry
                .trim_start_matches("./")
                .starts_with("usr/share/applications/")
                && entry.ends_with(".desktop")
        })
        .ok_or("Debian payload has no .desktop entry")?;
    let desktop_output = Command::new("tar")
        .args(["-xOf"])
        .arg(&archive)
        .arg("--")
        .arg(desktop)
        .output()?;
    if !desktop_output.status.success() {
        return Err("cannot read desktop entry from data archive".into());
    }
    verify_desktop_entry(&String::from_utf8(desktop_output.stdout)?)?;

    let executable = entries
        .lines()
        .find(|entry| {
            let file = Path::new(entry)
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("");
            entry.trim_start_matches("./").starts_with("usr/bin/")
                && file.eq_ignore_ascii_case("opencard")
        })
        .ok_or("Debian payload has no OpenCard executable")?;
    let binary = Command::new("tar")
        .args(["-xOf"])
        .arg(&archive)
        .arg("--")
        .arg(executable)
        .output()?;
    if !binary.status.success() || !binary.stdout.starts_with(b"\x7fELF") {
        return Err("cannot read OpenCard ELF from data archive".into());
    }
    let binary_path = temp.path().join("OpenCard");
    fs::write(&binary_path, binary.stdout)?;
    let readelf = Command::new("readelf")
        .env("LC_ALL", "C")
        .arg("-d")
        .arg(&binary_path)
        .output()?;
    if !readelf.status.success() {
        return Err("readelf failed to inspect OpenCard ELF".into());
    }
    verify_no_webkit_readelf(&String::from_utf8_lossy(&readelf.stdout))
}

mod macos;
use macos::audit_macos_app;

fn audit_capabilities(root: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let manifest: Value = serde_json::from_slice(&fs::read(root.join("nsh.json"))?)?;
    if manifest
        .get("capabilities")
        .is_some_and(|value| value.to_string().to_lowercase().contains("webview"))
    {
        return Err("nsh.json declares the forbidden webview capability".into());
    }
    Ok(())
}

fn verify_tree(tree: &str) -> Result<(), Box<dyn std::error::Error>> {
    if tree.trim().is_empty() {
        return Err("empty Cargo graph".into());
    }
    for name in tree
        .lines()
        .filter_map(|line| line.split_whitespace().next())
    {
        if matches!(name, "webview2-com" | "webkit6" | "objc2-web-kit" | "wry") {
            return Err(format!("forbidden WebView crate: {name}").into());
        }
    }
    Ok(())
}

fn audit_app(root: &Path) -> Result<usize, Box<dyn std::error::Error>> {
    audit_capabilities(root)?;
    let cargo = env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
    let mut audited = 0;
    for entry in fs::read_dir(root.join(".nsh/rust"))? {
        let manifest = entry?.path().join("Cargo.toml");
        if !manifest.is_file()
            || !manifest
                .parent()
                .unwrap()
                .file_name()
                .unwrap()
                .to_string_lossy()
                .ends_with("-app")
        {
            continue;
        }
        let output = Command::new(&cargo)
            .args(["tree", "--manifest-path"])
            .arg(&manifest)
            .args([
                "-e",
                "normal",
                "--locked",
                "--no-default-features",
                "--prefix",
                "none",
            ])
            .output()?;
        if !output.status.success() {
            return Err(format!(
                "cargo tree failed for {}: {}",
                manifest.display(),
                String::from_utf8_lossy(&output.stderr)
            )
            .into());
        }
        let tree = String::from_utf8(output.stdout)?;
        audited += 1;
        verify_tree(&tree)?;
    }
    if audited == 0 {
        return Err("no generated .nsh/rust/*-app Cargo.toml files to audit".into());
    }
    Ok(audited)
}

fn stage_dxc(sdk: &Path, exe: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let destination = if exe.is_dir() {
        exe
    } else {
        exe.parent().ok_or("OpenCard.exe has no parent directory")?
    };
    for name in ["dxcompiler.dll", "dxil.dll"] {
        let source = sdk.join(name);
        let target = destination.join(name);
        if !source.is_file() {
            return Err(format!("missing SDK sidecar {}", source.display()).into());
        }
        let source_hash = sha_file(&source)?;
        fs::copy(&source, &target)?;
        if sha_file(&target)? != source_hash {
            return Err(format!("SHA-256 mismatch after copying {}", target.display()).into());
        }
    }
    Ok(())
}

fn sha_file(path: &Path) -> io::Result<Vec<u8>> {
    let mut file = fs::File::open(path)?;
    let mut digest = Sha256::new();
    let mut buffer = [0; 128 * 1024];
    loop {
        let bytes = file.read(&mut buffer)?;
        if bytes == 0 {
            break;
        }
        digest.update(&buffer[..bytes]);
    }
    Ok(digest.finalize().to_vec())
}

#[derive(Debug)]
struct Member {
    name: String,
    data: Vec<u8>,
}

fn parse_ar(input: &[u8]) -> io::Result<Vec<Member>> {
    if !input.starts_with(b"!<arch>\n") {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "not an ar archive",
        ));
    }
    let mut members = Vec::new();
    let mut offset = 8;
    while offset < input.len() {
        let header = input
            .get(offset..offset + 60)
            .ok_or_else(|| io::Error::new(io::ErrorKind::UnexpectedEof, "truncated ar header"))?;
        if &header[58..60] != b"`\n" {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "invalid ar header trailer",
            ));
        }
        let raw_name = std::str::from_utf8(&header[..16])
            .map_err(invalid_data)?
            .trim();
        let name = raw_name.strip_suffix('/').unwrap_or(raw_name).to_owned();
        let size = std::str::from_utf8(&header[48..58])
            .map_err(invalid_data)?
            .trim()
            .parse::<usize>()
            .map_err(invalid_data)?;
        offset += 60;
        let end = offset
            .checked_add(size)
            .filter(|end| *end <= input.len())
            .ok_or_else(|| io::Error::new(io::ErrorKind::UnexpectedEof, "truncated ar member"))?;
        if raw_name != "//" && !raw_name.starts_with('/') && !raw_name.starts_with("#1/") {
            members.push(Member {
                name,
                data: input[offset..end].to_vec(),
            });
        } else {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "unsupported extended ar member name",
            ));
        }
        offset = end + (size & 1);
    }
    Ok(members)
}

fn pack_ar(members: &[Member]) -> io::Result<Vec<u8>> {
    let mut output = b"!<arch>\n".to_vec();
    for member in members {
        if member.name.len() > 15 || member.name.bytes().any(|byte| byte.is_ascii_whitespace()) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "unsupported ar member name",
            ));
        }
        let header = format!(
            "{:<16}{:<12}{:<6}{:<6}{:<8}{:<10}`\n",
            format!("{}/", member.name),
            0,
            0,
            0,
            format!("{:o}", 0o100644),
            member.data.len()
        );
        if header.len() != 60 {
            return Err(io::Error::other("invalid generated ar header"));
        }
        output.extend_from_slice(header.as_bytes());
        output.extend_from_slice(&member.data);
        if member.data.len() & 1 != 0 {
            output.push(b'\n')
        }
    }
    Ok(output)
}

fn strip_webkit_depends(control: &[u8]) -> io::Result<Vec<u8>> {
    let text = std::str::from_utf8(control).map_err(invalid_data)?;
    let mut output = Vec::with_capacity(text.len());
    let mut pending: Option<(String, String)> = None;
    let flush = |output: &mut Vec<u8>, field: Option<(String, String)>| {
        if let Some((key, value)) = field {
            let kept: Vec<_> = value
                .split(',')
                .filter_map(|dependency| {
                    let alternatives: Vec<_> = dependency
                        .split('|')
                        .map(str::trim)
                        .filter(|alternative| {
                            alternative
                                .split_whitespace()
                                .next()
                                .and_then(|name| name.split(':').next())
                                != Some("libwebkitgtk-6.0-4")
                        })
                        .collect();
                    (!alternatives.is_empty()).then(|| alternatives.join(" | "))
                })
                .collect();
            output.extend_from_slice(format!("{key}: {}", kept.join(", ")).as_bytes());
            output.push(b'\n');
        }
    };
    for line in text.lines() {
        if line.starts_with(' ') || line.starts_with('\t') {
            if let Some((_, value)) = &mut pending {
                value.push(' ');
                value.push_str(line.trim());
            } else {
                output.extend_from_slice(line.as_bytes());
                output.push(b'\n');
            }
            continue;
        }
        flush(&mut output, pending.take());
        if let Some((key, value)) = line.split_once(':') {
            if key.eq_ignore_ascii_case("Depends") {
                pending = Some((key.into(), value.trim().into()));
                continue;
            }
        }
        output.extend_from_slice(line.as_bytes());
        output.push(b'\n');
    }
    flush(&mut output, pending);
    Ok(output)
}

fn rewrite_control_tar(gzip: &[u8]) -> io::Result<Vec<u8>> {
    let mut archive = Archive::new(GzDecoder::new(gzip));
    let mut output = Vec::new();
    {
        let encoder = GzEncoder::new(&mut output, Compression::default());
        let mut builder = Builder::new(encoder);
        for entry in archive.entries()? {
            let mut entry = entry?;
            let mut header = entry.header().clone();
            let path = entry.path()?.into_owned();
            let mut data = Vec::new();
            entry.read_to_end(&mut data)?;
            if path == Path::new("./control") || path == Path::new("control") {
                data = strip_webkit_depends(&data)?;
            }
            header.set_size(data.len() as u64);
            header.set_cksum();
            builder.append(&header, Cursor::new(data))?;
        }
        let encoder = builder.into_inner()?;
        encoder.finish()?;
    }
    Ok(output)
}

fn sanitize_deb(path: &Path) -> Result<(), Box<dyn std::error::Error>> {
    use std::io::Write;
    let packed = sanitized_archive(&fs::read(path)?)?;
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))?;
    temp.write_all(&packed)?;
    temp.as_file().sync_all()?;
    audit_deb(temp.path())?;
    temp.persist(path)?;
    Ok(())
}

fn sanitized_archive(bytes: &[u8]) -> Result<Vec<u8>, Box<dyn std::error::Error>> {
    let members = parse_ar(bytes)?;
    let mut found_control = false;
    let mut rewritten = Vec::with_capacity(members.len());
    for mut member in members {
        if member.name == "control.tar.gz" {
            member.data = rewrite_control_tar(&member.data)?;
            found_control = true;
        }
        rewritten.push(member);
    }
    if !found_control {
        return Err("Debian archive has no control.tar.gz".into());
    }
    Ok(pack_ar(&rewritten)?)
}

fn invalid_data(error: impl std::fmt::Display) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tar::Header;

    fn make_control_tar(control: &[u8]) -> Vec<u8> {
        let mut gzip = Vec::new();
        let encoder = GzEncoder::new(&mut gzip, Compression::default());
        let mut tar = Builder::new(encoder);
        let mut header = Header::new_gnu();
        header.set_path("./control").unwrap();
        header.set_size(control.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        tar.append(&header, Cursor::new(control)).unwrap();
        let encoder = tar.into_inner().unwrap();
        encoder.finish().unwrap();
        gzip
    }

    #[test]
    fn deb_control_rewriter_removes_only_webkit_dependency() {
        let control = b"Package: opencard\nDepends: libgtk-4-1, libwebkitgtk-6.0-4 (>= 2), libc6\nArchitecture: amd64\n";
        let members = vec![
            Member {
                name: "debian-binary".into(),
                data: b"2.0\n".to_vec(),
            },
            Member {
                name: "control.tar.gz".into(),
                data: make_control_tar(control),
            },
            Member {
                name: "data.tar.xz".into(),
                data: b"payload stays intact".to_vec(),
            },
        ];
        let temp = tempfile::tempdir().unwrap();
        let deb = temp.path().join("test.deb");
        fs::write(&deb, pack_ar(&members).unwrap()).unwrap();
        assert!(sanitize_deb(&deb).is_err()); // invalid payload must not replace the source
        assert_eq!(fs::read(&deb).unwrap(), pack_ar(&members).unwrap());
        let archive = parse_ar(&sanitized_archive(&fs::read(&deb).unwrap()).unwrap()).unwrap();
        assert_eq!(archive[0].data, b"2.0\n");
        assert_eq!(archive[2].data, b"payload stays intact");
        let rewritten_control = rewrite_control_tar(&archive[1].data).unwrap();
        let mut tar = Archive::new(GzDecoder::new(rewritten_control.as_slice()));
        let mut entry = tar.entries().unwrap().next().unwrap().unwrap();
        let mut output = String::new();
        entry.read_to_string(&mut output).unwrap();
        assert!(output.contains("libgtk-4-1"));
        assert!(output.contains("libc6"));
        assert!(!output.contains("libwebkitgtk-6.0-4"));
    }

    #[test]
    fn sdk_pair_is_verified_after_copying() {
        let temp = tempfile::tempdir().unwrap();
        let sdk = temp.path().join("sdk");
        let install = temp.path().join("install");
        fs::create_dir_all(&sdk).unwrap();
        fs::create_dir_all(&install).unwrap();
        let exe = install.join("OpenCard.exe");
        fs::write(&exe, b"stub").unwrap();
        for (name, bytes) in [
            ("dxcompiler.dll", b"compiler".as_slice()),
            ("dxil.dll", b"validator".as_slice()),
        ] {
            fs::write(sdk.join(name), bytes).unwrap();
        }
        stage_dxc(&sdk, &exe).unwrap();
        for name in ["dxcompiler.dll", "dxil.dll"] {
            assert_eq!(
                sha_file(&sdk.join(name)).unwrap(),
                sha_file(&install.join(name)).unwrap()
            );
        }
    }

    #[test]
    fn dependency_filter_preserves_other_entries_and_continuations() {
        let raw = b"Depends: libgtk-4-1, libwebkitgtk-6.0-4 | libgtk-webkit,\n libc6:any (>= 2)\n";
        let clean = strip_webkit_depends(raw).unwrap();
        assert_eq!(
            clean,
            b"Depends: libgtk-4-1, libgtk-webkit, libc6:any (>= 2)\n"
        );
    }

    #[test]
    fn desktop_entry_requires_class_and_four_registered_mime_types() {
        let desktop = concat!(
            "[Desktop Entry]\nStartupWMClass=OpenCard\n",
            "MimeType=application/vnd.opencard.card+json;application/vnd.opencard.custom-block+json;",
            "application/vnd.opencard.resource-package+zip;application/vnd.opencard.project-template+zip;\n"
        );
        assert!(verify_desktop_entry(desktop).is_ok());
        assert!(
            verify_desktop_entry(
                &desktop.replace("StartupWMClass=OpenCard", "StartupWMClass=wrong")
            )
            .is_err()
        );
        assert!(
            verify_desktop_entry(&desktop.replace("application/vnd.opencard.card+json;", ""))
                .is_err()
        );
    }

    #[test]
    fn readelf_audit_rejects_webkit_but_not_other_dynamic_dependencies() {
        assert!(verify_no_webkit_readelf("(NEEDED) Shared library: [libgtk-4.so]").is_ok());
        assert!(
            verify_no_webkit_readelf("(NEEDED) Shared library: [libwebkitgtk-6.0.so.4]").is_err()
        );
        assert!(verify_no_webkit_readelf("").is_err());
    }
}
