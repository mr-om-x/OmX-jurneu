"""Crop the six equal atlas cells into small, offline-ready WebP landscapes."""
import sys
from pathlib import Path
from PIL import Image

names = ["striaton", "meadow", "forest", "pond", "cave", "nacrene"]
out = Path(__file__).resolve().parents[1] / "assets/scenery"
out.mkdir(parents=True, exist_ok=True)
with Image.open(sys.argv[1]) as atlas:
    width, height = atlas.size
    for index, name in enumerate(names):
        column, row = index % 3, index // 3
        bounds = (width*column//3+3, height*row//2+3, width*(column+1)//3-3, height*(row+1)//2-3)
        cell = atlas.crop(bounds)
        cell.thumbnail((640, 640), Image.Resampling.LANCZOS)
        cell.save(out / f"{name}.webp", quality=85, method=6)
