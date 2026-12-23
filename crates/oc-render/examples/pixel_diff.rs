//! Compare orig-<scene>.png and ours-<scene>.png. No resizing, alignment, mask or tolerance.
//! cargo run -p oc-render --example pixel_diff -- REFS CAPTURES OUT welcome-dark designer ...
//! Add --stable before REFS to require independent -repeat.png frames from both sides.
//! Exit 0: identical RGBA8, 1: differences, 2: missing/incompatible evidence or I/O error.
use image::{Rgb, RgbImage, Rgba, RgbaImage};
use std::error::Error;
use std::path::Path;
use std::process::ExitCode;

fn compare(a: &RgbaImage, b: &RgbaImage) -> Result<(RgbaImage, RgbImage, u64, u8), String> {
    if a.dimensions() != b.dimensions() {
        return Err(format!(
            "size mismatch: {:?} vs {:?}",
            a.dimensions(),
            b.dimensions()
        ));
    }
    let (w, h) = a.dimensions();
    let mut overlay = RgbaImage::new(w, h);
    let mut heat = RgbImage::new(w, h);
    let mut changed = 0;
    let mut peak = 0;
    for (i, (left, right)) in a.pixels().zip(b.pixels()).enumerate() {
        let delta = (0..4).map(|c| left[c].abs_diff(right[c])).max().unwrap();
        let x = (i % w as usize) as u32;
        let y = (i / w as usize) as u32;
        let mean = std::array::from_fn(|c| ((left[c] as u16 + right[c] as u16) / 2) as u8);
        overlay.put_pixel(x, y, Rgba(mean));
        if delta > 0 {
            changed += 1;
            peak = peak.max(delta);
            // Even a one-level difference is visible; unchanged pixels stay black.
            heat.put_pixel(x, y, Rgb([delta.saturating_add(80), delta, 0]));
        }
    }
    Ok((overlay, heat, changed, peak))
}

fn capture(path: &Path) -> Result<(RgbaImage, blake3::Hash), Box<dyn Error>> {
    let bytes = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let image = image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)?;
    if !matches!(
        image.color(),
        image::ColorType::Rgb8 | image::ColorType::Rgba8
    ) {
        return Err(format!("{}: expected an RGB8 or RGBA8 screenshot", path.display()).into());
    }
    Ok((image.into_rgba8(), blake3::hash(&bytes)))
}

fn stable_frame(first: &RgbaImage, path: &Path) -> Result<blake3::Hash, Box<dyn Error>> {
    let (repeat, hash) = capture(path)?;
    if first.dimensions() != repeat.dimensions() {
        return Err(format!("{}: repeat size changed", path.display()).into());
    }
    let changed = first
        .pixels()
        .zip(repeat.pixels())
        .filter(|(a, b)| a != b)
        .count();
    if changed != 0 {
        return Err(format!(
            "{}: unstable capture ({changed} pixels changed)",
            path.display()
        )
        .into());
    }
    Ok(hash)
}

fn run(args: &[String]) -> Result<ExitCode, Box<dyn Error>> {
    let stable = args.first().is_some_and(|s| s == "--stable");
    let args = if stable { &args[1..] } else { args };
    let [refs, captures, out, scenes @ ..] = args else {
        return Err("usage: pixel_diff [--stable] REFS CAPTURES OUT SCENE ...".into());
    };
    if scenes.is_empty()
        || scenes.iter().any(|s| {
            s.is_empty()
                || !s
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        })
    {
        return Err("pass explicit scene names (letters, digits, hyphen or underscore)".into());
    }
    let out = Path::new(out);
    std::fs::create_dir_all(out)?;
    let mut report =
        String::from("scene,width,height,changed,total,peak,original_blake3,capture_blake3");
    if stable {
        report.push_str(",original_repeat_blake3,capture_repeat_blake3");
    }
    report.push('\n');
    let mut equal = true;
    for scene in scenes {
        let (a, hash_a) = capture(&Path::new(refs).join(format!("orig-{scene}.png")))?;
        let (b, hash_b) = capture(&Path::new(captures).join(format!("ours-{scene}.png")))?;
        let repeat = if stable {
            let left = stable_frame(
                &a,
                &Path::new(refs).join(format!("orig-{scene}-repeat.png")),
            )?;
            let right = stable_frame(
                &b,
                &Path::new(captures).join(format!("ours-{scene}-repeat.png")),
            )?;
            format!(",{left},{right}")
        } else {
            String::new()
        };
        let (overlay, heat, changed, peak) =
            compare(&a, &b).map_err(|e| format!("{scene}: {e}"))?;
        overlay.save(out.join(format!("overlay-{scene}.png")))?;
        heat.save(out.join(format!("heat-{scene}.png")))?;
        let (w, h) = a.dimensions();
        let total = u64::from(w) * u64::from(h);
        report.push_str(&format!(
            "{scene},{w},{h},{changed},{total},{peak},{hash_a},{hash_b}{repeat}\n"
        ));
        println!("{scene}: {changed}/{total} changed, max channel delta {peak}");
        equal &= changed == 0;
    }
    std::fs::write(out.join("pixels.csv"), report)?;
    Ok(if equal {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    })
}

fn main() -> ExitCode {
    run(&std::env::args().skip(1).collect::<Vec<_>>()).unwrap_or_else(|error| {
        eprintln!("pixel_diff: {error}");
        ExitCode::from(2)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_level_and_alpha_are_not_rounded_away() {
        let a = RgbaImage::from_pixel(3, 1, Rgba([100, 0, 0, 255]));
        let mut b = a.clone();
        assert_eq!(compare(&a, &b).unwrap().2, 0);
        b[(0, 0)][1] = 1;
        b[(1, 0)][3] = 55;
        let (overlay, heat, changed, peak) = compare(&a, &b).unwrap();
        assert_eq!((changed, peak), (2, 200));
        assert_eq!(overlay[(1, 0)][3], 155);
        assert_ne!(heat[(0, 0)], Rgb([0; 3]));
        assert_eq!(heat[(2, 0)], Rgb([0; 3]));
    }

    #[test]
    fn unstable_or_missing_repeat_cannot_pass_even_with_identical_first_frames() {
        let dir = std::env::temp_dir().join(format!("oc-repeat-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let name = dir.to_string_lossy().into_owned();
        let args = [
            "--stable".into(),
            name.clone(),
            name.clone(),
            name,
            "x".into(),
        ];
        let mut frame = RgbaImage::from_pixel(1, 1, Rgba([240, 2, 0, 255]));
        for file in ["orig-x.png", "ours-x.png", "orig-x-repeat.png"] {
            frame.save(dir.join(file)).unwrap();
        }
        assert!(run(&args).is_err());
        frame.save(dir.join("ours-x-repeat.png")).unwrap();
        assert_eq!(run(&args).unwrap(), ExitCode::SUCCESS);
        frame[(0, 0)][3] -= 1;
        frame.save(dir.join("ours-x-repeat.png")).unwrap();
        assert!(run(&args).unwrap_err().to_string().contains("unstable"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_geometry_mismatch_or_empty_suite_is_not_a_pass() {
        assert!(compare(&RgbaImage::new(2, 1), &RgbaImage::new(1, 2)).is_err());
        assert!(run(&["refs".into(), "captures".into(), "out".into()]).is_err());
    }
}
