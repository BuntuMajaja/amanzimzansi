"""Clean field photos for publication.

Usage: python pipeline/prepare_photos.py <raw_folder> [out_folder]

For every entry in pipeline/photos.json it: applies the privacy crop,
resizes to 1200 px on the long side, and saves a fresh JPEG with no
EXIF or other metadata. Video entries take one still frame (needs ffmpeg).
Raw files never enter the repo.
"""
import json, os, subprocess, sys, tempfile
from PIL import Image, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
raw = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "..", "site", "photos")
os.makedirs(out, exist_ok=True)
cfg = json.load(open(os.path.join(HERE, "photos.json"), encoding="utf-8"))

for p in cfg["photos"]:
    src = os.path.join(raw, p["src"])
    if src.endswith(".mp4"):
        tmp = os.path.join(tempfile.gettempdir(), "amanzi_frame.png")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(p["frame_s"]), "-i", src,
                        "-frames:v", "1", tmp], check=True)
        src = tmp
    im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
    l, t, r, b = p["crop"]
    W, H = im.size
    im = im.crop((int(l * W), int(t * H), int(r * W), int(b * H)))
    im.thumbnail((1200, 1200))
    clean = Image.new("RGB", im.size)
    clean.paste(im)  # copy pixels only: no EXIF, GPS, ICC or maker notes
    clean.save(os.path.join(out, p["out"]), "JPEG", quality=82, optimize=True)
    print("ok", p["out"], clean.size)
