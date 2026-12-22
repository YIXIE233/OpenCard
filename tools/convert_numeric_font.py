#!/usr/bin/env python3
"""Convert the bundled WOFF2 numeric UI font to a standalone TrueType file."""

from pathlib import Path

from fontTools.ttLib import TTFont


root = Path(__file__).resolve().parents[1]
source = root / "assets/fonts/JetBrainsMono-numeric.woff2"
target = root / "assets/fonts/JetBrainsMono-numeric.ttf"
font = TTFont(source)
font.flavor = None
for name_id, value in {
    1: "OpenCard Numeric",
    2: "Regular",
    4: "OpenCard Numeric",
    6: "OpenCardNumeric",
    16: "OpenCard Numeric",
    17: "Regular",
}.items():
    font["name"].setName(value, name_id, 3, 1, 0x409)
font.save(target)
print(f"converted {source.name} -> {target.relative_to(root)}")
