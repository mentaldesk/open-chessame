# /// script
# requires-python = ">=3.12"
# dependencies = ["mflux==0.23.0", "numpy==2.5.5", "pillow==12.3.0", "scipy==1.18.1"]
# ///
"""Paints opponent and guardian portraits and nav icons with FLUX.2 [klein] 4B, on an Apple Silicon Mac.

uv run art/paint.py sea-13                 paints sea-13 from art/opponents.json into static/theme/opponents/
uv run art/paint.py sea-italian            paints sea-italian from art/guardians.json into static/theme/guardians/
uv run art/paint.py campaign               paints campaign from art/icons.json into static/theme/icons/, cut out of its white background
uv run art/paint.py sea-13 --seeds 1 2 3   paints candidates into art/out/ to choose a seed from
"""

import argparse
import json
from pathlib import Path

import numpy as np

from huggingface_hub import snapshot_download
from mflux.models.common.resolution.model_revisions import ModelRevisions
from mflux.models.flux2 import Flux2Klein
from mflux.models.flux2.weights.flux2_weight_definition import Flux2KleinWeightDefinition
from PIL import Image, ImageFilter
from scipy import ndimage

MODEL = "black-forest-labs/FLUX.2-klein-4B"
ART = Path(__file__).resolve().parent
ROSTERS = {roster: ART.parent / "static" / "theme" / roster for roster in ("opponents", "guardians", "icons")}
CANDIDATES = ART / "out"

parser = argparse.ArgumentParser()
parser.add_argument("names", nargs="+")
parser.add_argument("--seeds", nargs="+", type=int)
args = parser.parse_args()

portraits = {name: (entry, folder) for roster, folder in ROSTERS.items() for name, entry in json.loads((ART / f"{roster}.json").read_text()).items()}
model = snapshot_download(MODEL, revision=ModelRevisions.get(MODEL), allow_patterns=Flux2KleinWeightDefinition.get_download_patterns())
flux = Flux2Klein(quantize=8, model_path=model)


def paint(prompt: str, seed: int) -> Image.Image:
    return flux.generate_image(seed=seed, prompt=prompt, num_inference_steps=4, width=640, height=640).image.convert("RGB")


def cutout(image: Image.Image) -> Image.Image:
    rgb = np.asarray(image).astype(int)
    light = (rgb.min(2) > 212) & (rgb.max(2) - rgb.min(2) < 30)
    labels, _ = ndimage.label(light)
    edge = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))) - {0}
    background = np.isin(labels, list(edge))
    pure = (rgb.min(2) > 236) & (rgb.max(2) - rgb.min(2) < 12)
    holes, n = ndimage.label(pure & ~background)
    sizes = ndimage.sum(np.ones_like(holes), holes, range(1, n + 1))
    background |= np.isin(holes, [i + 1 for i, size in enumerate(sizes) if size > 150])
    icon = image.convert("RGBA")
    icon.putalpha(Image.fromarray(np.where(background, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)))
    return icon.crop(icon.getbbox())


for name in args.names:
    entry, folder = portraits[name]
    prompt = entry["prompt"]
    if args.seeds:
        CANDIDATES.mkdir(exist_ok=True)
        for seed in args.seeds:
            paint(prompt, seed).save(CANDIDATES / f"{name}-{seed}.png")
            print(f"painted {CANDIDATES / f'{name}-{seed}.png'}", flush=True)
        continue
    image = paint(prompt, entry["seed"])
    if folder.name == "icons":
        image = cutout(image)
        image.thumbnail((160, 160), Image.Resampling.LANCZOS)
    else:
        image.thumbnail((320, 320), Image.Resampling.LANCZOS)
    folder.mkdir(exist_ok=True)
    image.save(folder / f"{name}.webp", quality=entry.get("quality", 80))
    print(f"painted {folder / f'{name}.webp'}", flush=True)
