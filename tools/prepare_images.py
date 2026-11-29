"""Convert source images (from the user's repositories) into web-sized WebP files.
Usage: python -I tools/prepare_images.py   (Pillow required)"""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "research", "downloads")
JOBS = [
    # source, destination (under public/img), max width, quality
    ("work-img/alegotchi.jpg", "work/alegotchi.webp", 900, 78),
    ("perpetro-img/robot.png", "perpetro/robot.webp", 1400, 82),
    ("perpetro-img/robot.png", "perpetro/robot-800.webp", 800, 80),
    ("perpetro-img/circuit2.png", "perpetro/schematic.webp", 1400, 90),
    ("perpetro-img/Circuit.png", "perpetro/wiring.webp", 1400, 84),
    ("balance-img/statistics.jpg", "balance/statistics.webp", 1200, 84),
    ("balance-img/control.jpg", "balance/control.webp", 1200, 84),
    ("balance-img/signals.jpg", "balance/signals.webp", 1200, 84),
]
for src, dst, maxw, q in JOBS:
    p = os.path.join(D, src)
    if not os.path.exists(p):
        print("skip (missing)", src)
        continue
    im = Image.open(p)
    im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") else "RGB")
    if im.width > maxw:
        im = im.resize((maxw, round(im.height * maxw / im.width)), Image.LANCZOS)
    out = os.path.join(ROOT, "public", "img", dst)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    im.save(out, "WEBP", quality=q, method=6)
    print(f"{dst}: {im.width}x{im.height}, {os.path.getsize(out)//1024} KB")
