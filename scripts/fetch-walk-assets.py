"""Download the CC0 Poly Haven assets the /walk/ lab uses into public/walk/.

Run once (python3 scripts/fetch-walk-assets.py); the output is committed so
the build never touches the network. Every asset is CC0 from polyhaven.com,
credited in public/walk/CREDITS.md.

Model textures are re-encoded as JPEG (PNG kept only where the alpha channel
is used) and capped at 1024 px, so the whole lab stays a reasonable download.

Not fetched here: the lane's people (public/walk/models/people/sam.glb), a CC0
model from Innerscene that is downloaded by hand and optimised with
gltf-transform; see CREDITS.md. The street's surface sets are not assets at
all: src/walk/surfaces.ts generates them on the GPU at load.
"""
import io
import sys
import json
import shutil
import subprocess
from pathlib import Path

from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "public" / "walk"
API = "https://api.polyhaven.com/files/"

# The hard-surface props (air conditioner, shutters, bin, utility box, crate,
# bag, planters, pot) are built in code by src/walk/propgen.ts, and the plants
# by src/walk/plantgen.ts.
MODELS: list[str] = []


def get(url: str) -> bytes:
    return subprocess.check_output(["curl", "-sSfL", url])


def files(asset: str) -> dict:
    return json.loads(get(API + asset))


def shrink(data: bytes, keep_png: bool, cap: int = 1024) -> tuple[bytes, str]:
    image = Image.open(io.BytesIO(data))
    if max(image.size) > cap:
        image.thumbnail((cap, cap), Image.LANCZOS)
    buffer = io.BytesIO()
    if keep_png:
        image.save(buffer, "PNG", optimize=True)
        return buffer.getvalue(), "png"
    image.convert("RGB").save(buffer, "JPEG", quality=86, optimize=True)
    return buffer.getvalue(), "jpg"


def has_alpha(data: bytes) -> bool:
    image = Image.open(io.BytesIO(data))
    if image.mode not in ("RGBA", "LA"):
        return False
    return image.getchannel("A").getextrema()[0] < 250


def model(asset: str) -> None:
    entry = files(asset)["gltf"]["1k"]["gltf"]
    folder = OUT / "models" / asset
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    gltf = json.loads(get(entry["url"]))
    renamed: dict[str, str] = {}
    for path, include in entry.get("include", {}).items():
        data = get(include["url"])
        if path.lower().endswith((".png", ".jpg", ".jpeg")):
            data, ext = shrink(data, path.lower().endswith(".png") and has_alpha(data))
            name = Path(path).with_suffix("." + ext).name
            renamed[path] = name
            (folder / name).write_bytes(data)
        else:
            (folder / Path(path).name).write_bytes(data)
            renamed[path] = Path(path).name
    for image in gltf.get("images", []):
        image["uri"] = renamed[image["uri"]]
        image["mimeType"] = "image/png" if image["uri"].endswith(".png") else "image/jpeg"
    for buffer in gltf.get("buffers", []):
        buffer["uri"] = renamed[buffer["uri"]]
    (folder / "model.gltf").write_text(json.dumps(gltf))
    print("model", asset, sum(p.stat().st_size for p in folder.iterdir()) // 1024, "KiB")


if __name__ == "__main__":
    # With names given, fetch only those models (to add to an existing set).
    if len(sys.argv) > 1:
        for name in sys.argv[1:]:
            model(name)
        raise SystemExit
    for name in MODELS:
        model(name)
