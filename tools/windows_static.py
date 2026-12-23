"""Run the two reduced-motion tutorial diagnostics. Not a replacement for live E2E."""

import argparse
from pathlib import Path
import shutil
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
SCENES = ("grid", "collaboration")


def run(reference, output, executable):
    if not executable.is_file():
        raise ValueError(f"Missing comparator: {executable}")
    frames = [scene + suffix + ".png" for scene in SCENES for suffix in ("", "-repeat")]
    for frame in frames:
        original = reference / ("orig-" + frame)
        if not original.is_file():
            raise ValueError(f"Missing independent reference: {original}")
    output.mkdir(parents=True, exist_ok=False)
    # A skipped or filtered-out test must never reuse a previous run's screenshots.
    files = {name: ROOT / "artifacts/qa" / ("static-" + name) for name in frames}
    previous = {path: path.stat().st_mtime_ns for path in files.values() if path.exists()}
    with (output / "capture.log").open("wb") as log:
        subprocess.run(["nsh", "test", "App.e2e.test.tsx", "--target", "windows", "--headless",
                        "--filter", "Repeatability:"], cwd=ROOT, check=True, stdout=log, stderr=subprocess.STDOUT)
    for name, path in files.items():
        if not path.is_file() or path.stat().st_mtime_ns == previous.get(path):
            raise ValueError(f"Stale screenshot: {path}")
        shutil.copyfile(path, output / ("ours-" + name))
    # Run a private copy so cargo test can relink its own executable during comparison.
    comparator = output / "pixel_diff.exe"
    shutil.copyfile(executable, comparator)
    try:
        return subprocess.run([comparator, "--stable", reference, output, output / "diff", *SCENES]).returncode
    finally:
        comparator.unlink()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("reference", type=Path, help="Pinned orig-*.png and orig-*-repeat.png directory")
    parser.add_argument("output", type=Path, help="New evidence directory (must not already exist)")
    parser.add_argument("comparator", type=Path, help="Built oc-render pixel_diff.exe")
    args = parser.parse_args()
    try:
        sys.exit(run(args.reference.resolve(), args.output.resolve(), args.comparator.resolve()))
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f"{error}; evidence directory: {args.output}", file=sys.stderr)
        sys.exit(2)
