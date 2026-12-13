"""Download the CC0 Poly Haven assets the /walk/ lab uses into public/walk/.

Run once (python3 scripts/fetch-walk-assets.py); the output is committed so
the build never touches the network. Every asset is CC0 from polyhaven.com,
credited in public/walk/CREDITS.md.

Model textures are re-encoded as JPEG (PNG kept only where the alpha channel
is used) and capped at 1024 px, so the whole lab stays a reasonable download.

Not fetched here: the lane's people (public/walk/models/people/sam.glb), a CC0
model from Innerscene that is downloaded by hand and optimised with
gltf-transform; see CREDITS.md.
"""
import io
import sys
import json
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageEnhance

OUT = Path(__file__).resolve().parent.parent / "public" / "walk"
API = "https://api.polyhaven.com/files/"

MODELS = [
    "exterior_aircon_unit", "rollershutter_door",
    "metal_trash_can", "utility_box_01", "plastic_crate_01",
    "trashbag", "rollershutter_window_01",
    "potted_plant_02", "potted_plant_04", "fern_02", "planter_box_01", "planter_box_02", "planter_pot_clay",
]
# Surface sets: (asset, resolution).
SURFACES = [
    ("asphalt_02", "2k"), ("japanese_cedar_planks", "1k"), ("rectangular_facade_tiles", "1k"),
    ("corrugated_iron", "1k"), ("grey_plaster_02", "1k"),
]
# The plaster photographs warm; the street wants a cooler render.
DESATURATE = {"grey_plaster_02": 0.35}
HDRI = "qwantani_dusk_2_puresky"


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


def surface(asset: str, res: str) -> None:
    folder = OUT / "textures"
    folder.mkdir(parents=True, exist_ok=True)
    entry = files(asset)
    for key, suffix in (("Diffuse", "diff"), ("nor_gl", "nor"), ("Rough", "rough")):
        data = get(entry[key][res]["jpg"]["url"])
        image = Image.open(io.BytesIO(data)).convert("RGB")
        if suffix == "diff" and asset in DESATURATE:
            image = ImageEnhance.Color(image).enhance(DESATURATE[asset])
        image.save(folder / f"{asset}_{suffix}.jpg", "JPEG", quality=82, optimize=True)
    print("surface", asset)


def hdri(asset: str) -> None:
    folder = OUT / "sky"
    folder.mkdir(parents=True, exist_ok=True)
    entry = files(asset)
    (folder / f"{asset}_1k.hdr").write_bytes(get(entry["hdri"]["1k"]["hdr"]["url"]))
    # The sky over the rooftops: the tonemapped panorama at 4k.
    image = Image.open(io.BytesIO(get(entry["tonemapped"]["url"])))
    image.thumbnail((4096, 2048), Image.LANCZOS)
    image.convert("RGB").save(folder / f"{asset}_bg.jpg", "JPEG", quality=84, optimize=True)
    print("hdri", asset)


if __name__ == "__main__":
    # With names given, fetch only those models (to add to an existing set).
    if len(sys.argv) > 1:
        for name in sys.argv[1:]:
            model(name)
        raise SystemExit
    for name in MODELS:
        model(name)
    for name, res in SURFACES:
        surface(name, res)
    hdri(HDRI)
