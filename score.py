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
TOPIQ_MODEL = "topiq_iaa_res50"
MUSIQ_MODEL = "musiq-spaq"
MUSIQ_MAX_SIDE = 1280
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


class IQAPredictor:
    def __init__(self, model, device="cpu"):
        import torch
        from torchvision.transforms.functional import to_tensor

        try:
            import pyiqa
        except ModuleNotFoundError as error:
            raise RuntimeError("Brakuje zależności modeli TOPIQ/MUSIQ. Uruchom setup.ps1.") from error

        if model == TOPIQ_MODEL:
            filename = "cfanet_iaa_ava_res50-3cd62bb3.pth"
            expected_hash = "3cd62bb33f9933ed7c6e3d5e79129e81c898eba78b7a2af516a0b0b974616975"
            options = {"backbone_pretrain": False}
        elif model == MUSIQ_MODEL:
            filename = "musiq_spaq_ckpt-358bb6af.pth"
            expected_hash = "358bb6af275e28ea56821d44fb55c6cb83645db11f394d3ad65b2d149965ab50"
            options = {}
        else:
            raise ValueError(f"Nieobsługiwany model IQA: {model}")

        weights = ROOT / ".cache" / filename
        if not weights.is_file():
            raise FileNotFoundError(f"Brakuje wag {filename}. Uruchom setup.ps1.")
        with weights.open("rb") as checkpoint:
            if hashlib.file_digest(checkpoint, "sha256").hexdigest() != expected_hash:
                raise ValueError(f"Suma SHA-256 wag {filename} jest nieprawidłowa. Uruchom setup.ps1.")
        torch.set_num_threads(min(4, os.cpu_count() or 1))
        self.torch = torch
        self.to_tensor = to_tensor
        self.model = model
        self.metric = pyiqa.create_metric(model, device=device, pretrained_model_path=str(weights), **options)

    def predict(self, image: Image.Image) -> float:
        image = image.convert("RGB")
        # Bound the native-resolution patch sequence while preserving the full frame.
        if self.model == MUSIQ_MODEL:
            image.thumbnail((MUSIQ_MAX_SIDE, MUSIQ_MAX_SIDE), Image.Resampling.LANCZOS)
        with self.torch.inference_mode():
            return self.metric(self.to_tensor(image).unsqueeze(0)).item()

    def score_file(self, path: str | Path) -> float:
        with Image.open(path) as source:
            return self.predict(ImageOps.exif_transpose(source))


MODEL_SPECS = (
    ("score", "nima_device", "model", MODEL, Nima),
    ("siglip_score", "siglip_device", "comparison_model", SIGLIP_MODEL, AestheticPredictor),
    ("topiq_score", "topiq_device", "topiq_model", TOPIQ_MODEL, partial(IQAPredictor, TOPIQ_MODEL)),
    ("musiq_score", "musiq_device", "musiq_model", f"{MUSIQ_MODEL}-{MUSIQ_MAX_SIDE}px",
     partial(IQAPredictor, MUSIQ_MODEL)),
)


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
    cached = {row["id"]: row for row in saved.get("photos", [])} if saved.get("folder") == str(folder) else {}
    results = []
    scorers = {}
    inference_device = None
    for index, path in enumerate(images, start=1):
        row = {"name": path.name, "id": None, "thumbnail": None, "preview": None}
        row.update({field: None for field, *_ in MODEL_SPECS})
        try:
            stat = path.stat()
            key = hashlib.sha256(f"{path}\0{stat.st_size}\0{stat.st_mtime_ns}".encode()).hexdigest()[:24]
            row["id"] = key
            preview = previews / f"{key}.jpg"
            thumbnail = previews / f"{key}-small.jpg"
            row.update(cached.get(key, {}))
            row.pop("error", None)
            for field, device_field, model_key, model_id, _ in MODEL_SPECS:
                if saved.get(model_key) != model_id:
                    row[field] = None
                    row.pop(device_field, None)
            if row["score"] is not None:
                # The original NIMA-only reports were generated on CPU.
                row.setdefault("nima_device", "cpu")
            else:
                row.pop("rating_distribution", None)
            missing = [spec for spec in MODEL_SPECS if row[spec[0]] is None]
            has_previews = preview.is_file() and thumbnail.is_file()
            if missing or not has_previews:
                with Image.open(path) as source:
                    image = ImageOps.exif_transpose(source).convert("RGB")
            else:
                results.append(row)
                continue
        except (OSError, ValueError, Image.DecompressionBombError) as error:
            row["error"] = str(error)
        else:
            if inference_device is None and missing:
                inference_device = select_device(device)
            for field, device_field, _, model_id, factory in missing:
                if field not in scorers:
                    print(f"Ładowanie modelu {model_id} ({inference_device})…", flush=True)
                    scorers[field] = factory(inference_device)
                prediction = scorers[field].predict(image)
                row.update(prediction if isinstance(prediction, dict) else {field: prediction})
                if not math.isfinite(row[field]):
                    raise ValueError(f"Model {model_id} zwrócił nieprawidłowy wynik dla {path.name}")
                row[device_field] = inference_device
            if not has_previews:
                image.thumbnail((1440, 1440))
                image.save(preview, quality=86)
                image.thumbnail((430, 430))
                image.save(thumbnail, quality=82)
            row.update(thumbnail=f"previews/{thumbnail.name}", preview=f"previews/{preview.name}")
        results.append(row)
        if index % 20 == 0 or index == len(images):
            print(f"Przeanalizowano {index}/{len(images)}", flush=True)

    payload = {model_key: model_id for _, _, model_key, model_id, _ in MODEL_SPECS}
    payload.update(folder=str(folder), photos=results)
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
    parser = argparse.ArgumentParser(description="Lokalny ranking zdjęć: NIMA, SigLIP, TOPIQ i MUSIQ")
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
    scored = sum(all(photo[field] is not None for field, *_ in MODEL_SPECS) for photo in result["photos"])
    print(f"Oceniono czterema modelami {scored}/{len(result['photos'])} zdjęć. Wyniki: {output / 'results.json'}", flush=True)
    if args.scan_only:
        return
    for asset in ("index.html", "app.js", "comparison.js", "visualizations.js", "photo-analysis.js", "style.css"):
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
