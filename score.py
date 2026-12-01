import argparse
import hashlib
import json
import math
import os
import shutil
import sys
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import NamedTemporaryFile

from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parent
DEFAULT_FOLDER = Path.home() / "Pictures" / "score_test"
MODEL = "nima-vgg16-ava"
SIGLIP_MODEL = "aesthetic-predictor-v2-5"
SIGLIP_ENCODER = ROOT / ".cache" / "siglip"
SIGLIP_WEIGHTS = ROOT / ".cache" / "aesthetic_predictor_v2_5.pth"
SIGLIP_WEIGHTS_SHA256 = "a6caf256b3dc434273c98dcb12f6bf17c5d4fc647d8df11f038386923dd06220"
WEIGHTS = ROOT / ".cache" / "NIMA_VGG16_ava-dc4e8265.pth"
WEIGHTS_SHA256 = "dc4e8265bee9475027f321adcb4241bb0ec15722c955d53e3869492b7f33ab34"
FORMATS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}


class Nima:
    def __init__(self, device="cpu"):
        import torch
        from torch import nn
        from torchvision.models.vgg import cfgs, make_layers
        from torchvision.transforms import CenterCrop, Compose, Normalize, Resize, ToTensor

        with WEIGHTS.open("rb") as weights:
            if hashlib.file_digest(weights, "sha256").hexdigest() != WEIGHTS_SHA256:
                raise ValueError("Suma SHA-256 wag NIMA jest nieprawidłowa.")

        torch.set_num_threads(min(4, os.cpu_count() or 1))
        self.torch = torch
        self.device = device
        # IQA-PyTorch's NIMA uses VGG16 features, global average pooling and a 10-bin classifier.
        self.features = make_layers(cfgs["D"]).eval()
        self.classifier = nn.Linear(512, 10).eval()
        checkpoint = torch.load(WEIGHTS, map_location="cpu", weights_only=True)["params"]
        self.features.load_state_dict({
            name.removeprefix("base_model.features_"): value
            for name, value in checkpoint.items() if name.startswith("base_model.features_")
        })
        self.classifier.load_state_dict({
            name.removeprefix("classifier.2."): value
            for name, value in checkpoint.items() if name.startswith("classifier.2.")
        })
        self.preprocess = Compose([
            ToTensor(), Resize(224), CenterCrop(224),
            Normalize(mean=(0.485, 0.456, 0.406), std=(0.229, 0.224, 0.225)),
        ])
        self.features.to(device)
        self.classifier.to(device)
        self.rating_bins = torch.arange(1, 11, dtype=torch.float32, device=device)

    def predict(self, image: Image.Image) -> dict:
        with self.torch.inference_mode():
            if image.mode != "RGB":
                image = image.convert("RGB")
            features = self.features(self.preprocess(image).unsqueeze(0).to(self.device))
            distribution = self.classifier(features.mean(dim=(2, 3)))[0].softmax(dim=0)
            return {
                "score": distribution.dot(self.rating_bins).item(),
                "rating_distribution": distribution.tolist(),
            }

    def score_file(self, path: str | Path) -> float:
        with Image.open(path) as source:
            return self.predict(ImageOps.exif_transpose(source))["score"]


class AestheticPredictor:
    def __init__(self, device="cpu"):
        import torch
        from aesthetic_predictor_v2_5 import AestheticPredictorV2_5Model, AestheticPredictorV2_5Processor

        torch.set_num_threads(min(4, os.cpu_count() or 1))
        self.torch = torch
        self.device = device
        self.dtype = torch.bfloat16 if device == "cuda" and torch.cuda.is_bf16_supported() else torch.float32
        with SIGLIP_WEIGHTS.open("rb") as weights:
            if hashlib.file_digest(weights, "sha256").hexdigest() != SIGLIP_WEIGHTS_SHA256:
                raise ValueError("Suma SHA-256 wag Aesthetic Predictor V2.5 jest nieprawidłowa.")
        self.model = AestheticPredictorV2_5Model.from_pretrained(
            SIGLIP_ENCODER, local_files_only=True, use_safetensors=True,
            torch_dtype=self.dtype, low_cpu_mem_usage=True,
        )
        weights = torch.load(SIGLIP_WEIGHTS, map_location="cpu", weights_only=True)
        self.model.layers.load_state_dict(weights)
        self.model.to(device).eval()
        self.processor = AestheticPredictorV2_5Processor.from_pretrained(SIGLIP_ENCODER, local_files_only=True)

    def predict(self, image: Image.Image) -> float:
        if image.mode != "RGB":
            image = image.convert("RGB")
        pixels = self.processor(images=image, return_tensors="pt").pixel_values
        with self.torch.inference_mode():
            return self.model(pixels.to(device=self.device, dtype=self.dtype)).logits.float().item()

    def score_file(self, path: str | Path) -> float:
        with Image.open(path) as source:
            return self.predict(ImageOps.exif_transpose(source))


def select_device(requested):
    import torch

    if requested == "cpu":
        return "cpu"
    if torch.cuda.is_available():
        try:
            torch.ones(1, device="cuda").add_(1).item()
            return "cuda"
        except (RuntimeError, OSError) as error:
            if requested == "cuda":
                raise RuntimeError("CUDA wykryta, ale test obliczeń nie powiódł się.") from error
    if requested == "cuda":
        raise RuntimeError("CUDA niedostępna. Uruchom setup.ps1 -Device cuda.")
    return "cpu"


def scan(folder: Path, output: Path, device="cpu"):
    images = sorted(
        (path for path in folder.iterdir() if path.is_file() and path.suffix.lower() in FORMATS),
        key=lambda path: path.name.casefold(),
    )
    previews = output / "previews"
    previews.mkdir(parents=True, exist_ok=True)
    report = output / "results.json"
    try:
        saved = json.loads(report.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        saved = {}
    cached = {
        row["id"]: row for row in saved.get("photos", []) if row["score"] is not None
    } if saved.get("model") == MODEL and saved.get("folder") == str(folder) else {}
    reuse_siglip = saved.get("comparison_model") == SIGLIP_MODEL
    results = []
    scorer = None
    siglip = None
    inference_device = None
    for index, path in enumerate(images, start=1):
        row = {"name": path.name, "id": None, "score": None, "siglip_score": None, "thumbnail": None, "preview": None}
        try:
            stat = path.stat()
            key = hashlib.sha256(f"{path}\0{stat.st_size}\0{stat.st_mtime_ns}".encode()).hexdigest()[:24]
            row["id"] = key
            preview = previews / f"{key}.jpg"
            thumbnail = previews / f"{key}-small.jpg"
            row.update(cached.get(key, {}))
            if row["score"] is not None:
                # The original NIMA-only reports were generated on CPU.
                row.setdefault("nima_device", "cpu")
            if not reuse_siglip:
                row["siglip_score"] = None
                row.pop("siglip_device", None)
            has_previews = preview.is_file() and thumbnail.is_file()
            if row["score"] is None or row["siglip_score"] is None or not has_previews:
                with Image.open(path) as source:
                    image = ImageOps.exif_transpose(source).convert("RGB")
            else:
                results.append(row)
                continue
        except (OSError, ValueError, Image.DecompressionBombError) as error:
            row["error"] = str(error)
        else:
            if inference_device is None and (row["score"] is None or row["siglip_score"] is None):
                inference_device = select_device(device)
            if row["score"] is None:
                if scorer is None:
                    print(f"Ładowanie modelu {MODEL} ({inference_device})…", flush=True)
                    scorer = Nima(inference_device)
                row.update(scorer.predict(image), nima_device=inference_device)
            if row["siglip_score"] is None:
                if siglip is None:
                    print(f"Ładowanie modelu {SIGLIP_MODEL} ({inference_device})…", flush=True)
                    siglip = AestheticPredictor(inference_device)
                row.update(siglip_score=siglip.predict(image), siglip_device=inference_device)
            if not all(math.isfinite(row[key]) for key in ("score", "siglip_score")):
                raise ValueError(f"Model zwrócił nieprawidłowy wynik dla {path.name}")
            if not has_previews:
                image.thumbnail((1440, 1440))
                image.save(preview, quality=86)
                image.thumbnail((430, 430))
                image.save(thumbnail, quality=82)
            row.update(thumbnail=f"previews/{thumbnail.name}", preview=f"previews/{preview.name}")
        results.append(row)
        if index % 20 == 0 or index == len(images):
            print(f"Przeanalizowano {index}/{len(images)}", flush=True)

    payload = {"model": MODEL, "comparison_model": SIGLIP_MODEL, "folder": str(folder), "photos": results}
    with NamedTemporaryFile("w", dir=output, encoding="utf-8", delete=False) as handle:
        temporary = Path(handle.name)
        json.dump(payload, handle, ensure_ascii=False, indent=2)
    try:
        temporary.replace(report)
    finally:
        temporary.unlink(missing_ok=True)
    return payload


def main():
    sys.stdout.reconfigure(errors="backslashreplace")
    parser = argparse.ArgumentParser(description="Lokalny ranking zdjęć NIMA i SigLIP")
    parser.add_argument("folder", nargs="?", type=Path, default=DEFAULT_FOLDER)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--scan-only", action="store_true")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--device", choices=("auto", "cuda", "cpu"), default="auto")
    args = parser.parse_args()
    folder = args.folder.expanduser().resolve()
    if not folder.is_dir():
        parser.error(f"Nie znaleziono folderu: {folder}")
    session = hashlib.sha256(str(folder).encode()).hexdigest()[:16]
    output = ROOT / ".serve" / session
    result = scan(folder, output, args.device)
    scored = sum(photo["score"] is not None and photo["siglip_score"] is not None for photo in result["photos"])
    print(f"Oceniono oboma modelami {scored}/{len(result['photos'])} zdjęć. Wyniki: {output / 'results.json'}", flush=True)
    if args.scan_only:
        return
    for asset in ("index.html", "app.js", "comparison.js", "style.css"):
        shutil.copyfile(ROOT / "web" / asset, output / asset)
    handler = partial(SimpleHTTPRequestHandler, directory=output)
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(url, flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
