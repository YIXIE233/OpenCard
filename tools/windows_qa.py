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


def frame_delta(reference, sample, size):
    from PIL import Image, ImageChops

    require(reference.resolve() != sample.resolve(), "Supply an independent reference")
    frames = []
    for path in (reference, sample):
        with Image.open(path) as source:
            require(source.format == "PNG" and source.size == size, f"Wrong physical grid: {path}")
            frames.append(source.convert("RGB"))
        print(path, "sha256", digest(path.read_bytes()))
    red, green, blue = ImageChops.difference(*frames).split()
    return ImageChops.lighter(red, ImageChops.lighter(green, blue))


def tree_drag(folder):
    """Compare the two frozen-drag frames, not the independent 208 ms hold reference."""
    trace = json.loads((folder / "original-tree-drag.json").read_text(encoding="utf-8"))
    require(trace["commit"] == "f5b7b65fd3e76040e5a2c6621ae9fd2442dda6b2", "Original tree revision mismatch")
    require(trace["viewport"] == {"width": 500, "height": 480} and trace["dpr"] == 1.5, "Unexpected tree viewport")
    require(trace["point"] == {"x": 250, "y": 103}, "Unexpected press position")
    mismatch = False
    samples = set()
    for name, elapsed in (("release", 0), ("return", 110)):
        frame, = [f for f in trace["frames"] if f["name"] == name]
        require(frame["hold"] == 0 and frame["elapsed"] == elapsed, "Different hold or elapsed time")
        if name == "return":
            require(frame["raf"][-1] == 100, "Mismatched reference animation frame")
        require(frame["closing"] and frame["card"]["text"] == "Pressed2", "Wrong drag state")
        original = folder / f"original-tree-drag-{name}.png"
        require(digest(original.read_bytes()) == frame["sha256"], f"Stale original frame: {original}")
        sample = folder / f"tree-drag-{name}.png"
        samples.add(digest(sample.read_bytes()))
        delta = frame_delta(original, sample, (750, 720))
        different = 750 * 720 - delta.histogram()[0]
        print(f"{name} ({elapsed}ms): {different}/540000 RGB pixels differ; max channel delta={delta.getextrema()[1]}")
        mismatch |= different != 0
    require(len(samples) == 2, "No change during retraction")
    return int(mismatch)


def report_delta(delta, regions):
    for name, (x1, y1, x2, y2) in regions.items():
        require(0 <= x1 < x2 <= delta.width and 0 <= y1 < y2 <= delta.height, f"Unexpected bounds: {name}")
        region = delta.crop((x1, y1, x2, y2))
        area = (x2 - x1) * (y2 - y1)
        histogram = region.histogram()
        different = area - histogram[0]
        print(f"{name}: {different}/{area} RGB pixels differ; max channel delta={region.getextrema()[1]}; "
              f"of which delta=1: {histogram[1]}")
    return int(delta.getbbox() is not None)


def designer_preview(folder):
    """Compare like-for-like states after a table round trip and two preview wheels."""
    trace = json.loads((folder / "original-designer-preview.json").read_text(encoding="utf-8"))
    require(trace["commit"] == "f5b7b65fd3e76040e5a2c6621ae9fd2442dda6b2", "Original designer revision mismatch")
    require(trace["viewport"] == {"width": 1440, "height": 900} and trace["dpr"] == 1.5, "Unexpected designer grid")
    names = ["fit", "white", "black", "wheel", "zoom", "drag", "right", "down", "reset"]
    require([f["name"] for f in trace["frames"]] == names, "Incomplete preview journey")
    frames = dict(zip(names, trace["frames"]))
    for name, count in (("wheel", 30), ("zoom", 31)):
        frame = frames[name]
        require(frame["wheel"] == [486, 706, -240, 0] and len(frame["motion"]) == count, "Different wheel sequence")
    require(frames["fit"]["stage"] == frames["black"]["stage"] == frames["reset"]["stage"], "Fit mismatch")
    require(all(frames[name]["focused"] for name in ("drag", "right", "down")), "Lost navigation focus")
    mismatch = 0
    samples = set()
    for name, zoom, opacity, label in (("black", "194%", "0", "切换到棋盘格背景"), ("zoom", "399%", "1", "切换到纯白背景")):
        frame = frames[name]
        require((frame["zoom"], frame["opacity"], frame["next"]) == (zoom, opacity, label), "Unexpected preview state")
        require(frame["client"] == [1099, 828] and bool(frame["info"]) == (name == "black"), "Unexpected viewport or HUD")
        original = folder / f"original-designer-preview-{name}.png"
        require(digest(original.read_bytes()) == frame["sha256"], f"Stale original frame: {original}")
        sample = folder / f"designer-preview-{name}.png"
        samples.add(digest(sample.read_bytes()))
        delta = frame_delta(original, sample, (2160, 1350))
        x, y, w, h = frame["panel"]
        panel = tuple(round(edge * trace["dpr"]) for edge in (x, y, x + w, y + h))
        mismatch |= report_delta(delta, {name: (0, 0, 2160, 1350), name + "-preview": panel})
    require(len(samples) == 2, "Duplicate native preview frames")
    return mismatch


def explorer(folder, reference):
    """Compare the initial tutorial and its subregions. Never scale, shift or mask pixels."""
    sample = folder / "explorer-tutorial-light.png"
    metadata = json.loads(reference.with_suffix(".json").read_text(encoding="utf-8"))
    require((metadata["w"], metadata["h"], metadata["dpr"]) == (1440, 900, 1.5), "Reference is not the 150% tutorial")
    require("属性\n文档\n常规" in metadata["text"], "Use the initial document, not a selected layer")
    delta = frame_delta(reference, sample, (2160, 1350))

    def bounds(name, label=""):
        rows = [row for row in metadata["elems"] if row[1] == name and row[2].startswith(label)]
        require(len(rows) == 1, f"Missing or ambiguous original region: {name} {label}")
        x, y, w, h = rows[0][3:7]
        return tuple(round(edge * metadata["dpr"]) for edge in (x, y, x + w, y + h))

    glass = "oc-card oc-card--variant-glass oc-card--fill"
    padded = glass + " oc-card--padded"
    regions = {
        "frame": (0, 0, 2160, 1350),
        "rail": bounds("shell-space-rail"), "sidebar": bounds("shell-sidebar"),
        "management": bounds("shell-sidebar-list", "项目管理"), "files": bounds("shell-sidebar-list", "新手教程"),
        "cards": bounds("oc-dock oc-dock--left"), "structure": bounds("oc-dock oc-dock--right"),
        "card-tree": bounds(padded, "卡牌树"), "preview": bounds(glass, "预览"),
        "layer-tree": bounds(padded, "结构树"), "inspector": bounds(padded, "属性"),
    }
    return report_delta(delta, regions)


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
    mode.add_argument("--tree-drag", action="store_true", help="Compare native and original denied drop at release and +110ms")
    mode.add_argument("--designer-preview", action="store_true", help="Compare black background and zoomed designer previews")
    args = parser.parse_args()
    if args.sdk:
        release(args.folder, args.sdk)
    elif args.explorer_reference:
        raise SystemExit(explorer(args.folder, args.explorer_reference))
    elif args.tree_drag:
        raise SystemExit(tree_drag(args.folder))
    elif args.designer_preview:
        raise SystemExit(designer_preview(args.folder))
    else:
        images(args.folder)
