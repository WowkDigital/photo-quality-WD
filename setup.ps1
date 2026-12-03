param([ValidateSet('auto', 'cpu', 'cuda')][string]$Device = 'auto')

$ErrorActionPreference = 'Stop'
function Get-ModelFile($Url, $Path, $Sha256) {
    if ((Test-Path -LiteralPath $Path) -and (!$Sha256 -or (Get-FileHash -LiteralPath $Path).Hash -eq $Sha256)) {
        return
    }
    curl.exe --fail --location --retry 2 --output "$Path.download" $Url
    if ($LASTEXITCODE -ne 0) { throw "Nie udalo sie pobrac $Path." }
    if ($Sha256 -and (Get-FileHash -LiteralPath "$Path.download").Hash -ne $Sha256) { throw "Nieprawidlowa suma SHA-256 dla $Path." }
    Move-Item -LiteralPath "$Path.download" -Destination $Path -Force
}

Push-Location $PSScriptRoot
try {
    $python = Join-Path $PSScriptRoot '.venv/Scripts/python.exe'
    if (!(Test-Path -LiteralPath $python)) {
        python -m venv .venv
        if ($LASTEXITCODE -ne 0) { throw 'Nie udało się utworzyć środowiska Python.' }
    }
    $build = 'cpu'
    if ($Device -eq 'cuda' -or ($Device -eq 'auto' -and (Get-Command nvidia-smi -ErrorAction SilentlyContinue))) {
        $build = 'cu128'
    }
    & $python -m pip install "torch==2.11.0+$build" "torchvision==0.26.0+$build" --index-url "https://download.pytorch.org/whl/$build"
    if ($LASTEXITCODE -ne 0) { throw "Nie udalo sie zainstalowac PyTorch ($build)." }
    & $python -m pip install aesthetic-predictor-v2-5==2024.12.18.1 transformers==5.2.0 pyiqa==0.1.17
    if ($LASTEXITCODE -ne 0) { throw 'Nie udalo sie zainstalowac zaleznosci modeli.' }

    New-Item -ItemType Directory -Force .cache/siglip | Out-Null
    Get-ModelFile 'https://huggingface.co/chaofengc/IQA-PyTorch-Weights/resolve/7157faf5368ff888ea796a65377bad3701664f01/NIMA_VGG16_ava-dc4e8265.pth' '.cache/NIMA_VGG16_ava-dc4e8265.pth' 'dc4e8265bee9475027f321adcb4241bb0ec15722c955d53e3869492b7f33ab34'
    $iqa = 'https://huggingface.co/chaofengc/IQA-PyTorch-Weights/resolve/f480f1d8f73dfa374670097cb4098d4a13704165'
    Get-ModelFile "$iqa/cfanet_iaa_ava_res50-3cd62bb3.pth" '.cache/cfanet_iaa_ava_res50-3cd62bb3.pth' '3cd62bb33f9933ed7c6e3d5e79129e81c898eba78b7a2af516a0b0b974616975'
    Get-ModelFile "$iqa/musiq_spaq_ckpt-358bb6af.pth" '.cache/musiq_spaq_ckpt-358bb6af.pth' '358bb6af275e28ea56821d44fb55c6cb83645db11f394d3ad65b2d149965ab50'
    Get-ModelFile 'https://raw.githubusercontent.com/discus0434/aesthetic-predictor-v2-5/main/models/aesthetic_predictor_v2_5.pth' '.cache/aesthetic_predictor_v2_5.pth' 'a6caf256b3dc434273c98dcb12f6bf17c5d4fc647d8df11f038386923dd06220'
    $encoder = 'https://huggingface.co/google/siglip-so400m-patch14-384/resolve/9fdffc58afc957d1a03a25b10dba0329ab15c2a3'
    Get-ModelFile "$encoder/config.json" '.cache/siglip/config.json'
    Get-ModelFile "$encoder/preprocessor_config.json" '.cache/siglip/preprocessor_config.json'
    Get-ModelFile "$encoder/model.safetensors" '.cache/siglip/model.safetensors' 'ea2abad2b7f8a9c1aa5e49a244d5d57ffa71c56f720c94bc5d240ef4d6e1d94a'
} finally {
    Pop-Location
}
