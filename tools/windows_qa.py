"""Verify NSH Windows screenshots or rebuild and inspect the SDK-staged release ZIP."""

import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def images(folder):
    from PIL import Image, ImageStat

    seen = set()
    for n, label in enumerate(("welcome-dark", "welcome-light", "card-designer", "transposed-grid",
                               "richtext-editor", "pdf-preview", "settings-appearance", "code-minimap-git",
                               "font-diff", "card-designer-dark"), 1):
        path = folder / f"{n:02}-{label}.png"
        with Image.open(path) as raw:
            require(raw.format == "PNG", f"Not a PNG: {path}")
            rgb = raw.convert("RGB")
        w, h = rgb.size
        require(w >= 1440 and h >= 900 and abs(w / h - 1.6) < 0.01, f"Wrong aspect or resolution: {path}")
        stats = ImageStat.Stat(rgb.convert("L"))
        require(stats.stddev[0] > 5, f"Blank capture: {path}")
        if n == 1:
            require(stats.mean[0] < 125, "Expected a dark welcome screen")
        elif n == 2:
            require(stats.mean[0] > 135, "Theme switch did not produce a light welcome screen")
        elif n == 8:
            require(stats.mean[0] > 135, "Expected light code and minimap")
        elif n == 10:
            require(stats.mean[0] < 125, "Expected dark card designer and grid")
        key = digest(rgb.tobytes())
        require(key not in seen, f"Duplicate capture: {path}")
        seen.add(key)
        print(f"{path.name} {w}x{h} luma={stats.mean[0]:.1f} std={stats.stddev[0]:.1f} pixels={key}")


def explorer(folder, reference):
    """Compare the initial tutorial and its subregions. Never scale, shift or mask pixels."""
    from PIL import Image, ImageChops

    sample = folder / "explorer-tutorial-light.png"
    require(reference.resolve() != sample.resolve(), "Supply an independent reference")
    metadata = json.loads(reference.with_suffix(".json").read_text(encoding="utf-8"))
    require((metadata["w"], metadata["h"], metadata["dpr"]) == (1440, 900, 1.5), "Reference is not the 150% tutorial")
    require("属性\n文档\n常规" in metadata["text"], "Use the initial document, not a selected layer")
    frames = []
    for path in (reference, sample):
        with Image.open(path) as source:
            require(source.format == "PNG" and source.size == (2160, 1350), f"Wrong physical grid: {path}")
            frames.append(source.convert("RGB"))
        print(path, "sha256", digest(path.read_bytes()))

    def bounds(name, label=""):
        rows = [row for row in metadata["elems"] if row[1] == name and row[2].startswith(label)]
        require(len(rows) == 1, f"Missing or ambiguous original region: {name} {label}")
        x, y, w, h = rows[0][3:7]
        return tuple(round(edge * metadata["dpr"]) for edge in (x, y, x + w, y + h))

    regions = {
        "frame": (0, 0, 2160, 1350),
        "rail": bounds("shell-space-rail"), "sidebar": bounds("shell-sidebar"),
        "management": bounds("shell-sidebar-list", "项目管理"), "files": bounds("shell-sidebar-list", "新手教程"),
        "cards": bounds("oc-dock oc-dock--left"), "structure": bounds("oc-dock oc-dock--right"),
    }
    red, green, blue = ImageChops.difference(*frames).split()
    delta = ImageChops.lighter(red, ImageChops.lighter(green, blue))
    for name, (x1, y1, x2, y2) in regions.items():
        require(0 <= x1 < x2 <= 2160 and 0 <= y1 < y2 <= 1350, f"Unexpected bounds: {name}")
        region = delta.crop((x1, y1, x2, y2))
        area = (x2 - x1) * (y2 - y1)
        different = area - region.histogram()[0]
        print(f"{name}: {different}/{area} RGB pixels differ; max channel delta={region.getextrema()[1]}")
    return int(delta.getbbox() is not None)


def release(folder, sdk):
    import pefile

    exe = folder / "OpenCard.exe"
    require(exe.is_file(), f"Missing {exe}")
    target = folder.with_suffix(".zip")
    temp = target.with_suffix(".zip.tmp")
    with ZipFile(temp, "w", compression=ZIP_DEFLATED) as archive:
        for file in sorted(folder.rglob("*")):
            if file.is_file():
                archive.write(file, file.relative_to(folder.parent))
    forbidden = "webview2loader.dll"
    with ZipFile(temp) as archive:
        require(archive.testzip() is None, "Corrupt ZIP")
        for dll in ("dxcompiler.dll", "dxil.dll"):
            key = digest(archive.read(folder.name + "/" + dll))
            require(key == digest((sdk / dll).read_bytes()), "SDK hash mismatch: " + dll)
            print(dll, key)
        for path in archive.namelist():
            require(Path(path).name.lower() != forbidden, f"Forbidden library: {path}")
            if not path.lower().endswith((".dll", ".exe")):
                continue
            with pefile.PE(data=archive.read(path), fast_load=True) as pe:
                tables = ["IMAGE_DIRECTORY_ENTRY_IMPORT", "IMAGE_DIRECTORY_ENTRY_DELAY_IMPORT"]
                pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY[k] for k in tables])
                imports = {item.dll.decode("ascii").lower() for k in tables
                           for item in getattr(pe, k.removeprefix("IMAGE_"), [])}
                require(imports and forbidden not in imports, f"Invalid imports: {path} {imports}")
                print(path, len(imports), "normal + delay imports; 0 WebView2Loader.dll")
    temp.replace(target)
    print(target, target.stat().st_size, "bytes", digest(target.read_bytes()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="Screenshot folder, or staged OpenCard folder with --sdk")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--sdk", type=Path, help="x64 Windows SDK directory used by stage-dxc")
    mode.add_argument("--explorer-reference", type=Path, help="Tutorial orig-initial.png with sibling DOM JSON; exit 1 on any drift")
    args = parser.parse_args()
    if args.sdk:
        release(args.folder, args.sdk)
    elif args.explorer_reference:
        raise SystemExit(explorer(args.folder, args.explorer_reference))
    else:
        images(args.folder)
