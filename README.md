# Ranking zdjęć NIMA i SigLIP

Lokalna galeria porównuje NIMA (VGG16, AVA) z Aesthetic Predictor V2.5 (SigLIP SO400M). Każde zdjęcie dostaje dwie oceny, widoczne na miniaturze i w podglądzie. Galerię można sortować po każdej z ocen, nazwie lub największej różnicy.

## Uruchomienie na Windows

W folderze projektu, w PowerShellu, z zainstalowanym Pythonem 3.11:

```powershell
.\setup.ps1 -Device auto
.\.venv\Scripts\python.exe .\score.py 'C:\Zdjecia\Sesja'
```

Setup pobiera wagi, a analiza działa offline. Przy wykrytym `nvidia-smi` setup domyślnie instaluje PyTorch z CUDA 12.8. Sam skaner sprawdza, czy CUDA wykonuje obliczenia, i w trybie `auto` przechodzi na CPU, jeśli test się nie powiedzie. Możesz wymusić `--device cuda` albo `--device cpu` przy uruchamianiu `score.py`. SigLIP używa BF16 na obsługującym je GPU oraz FP32 na CPU.

Po skanowaniu galeria otwiera się pod adresem `http://127.0.0.1:8765/`. Wyłączysz serwer przez Ctrl+C, jeśli został uruchomiony w terminalu. Podaj inną ścieżkę, aby ocenić kolejny folder. Skan obejmuje pliki JPEG, PNG, WebP, BMP i TIFF bezpośrednio w folderze. Zdjęcia źródłowe są odczytywane, a miniatury i wyniki zapisują się w `.serve`. Zmiana urządzenia wpływa na nowe obliczenia. Zapisane wyniki są wykorzystywane ponownie dla plików o tej samej ścieżce, rozmiarze i czasie modyfikacji.

## Porównanie modeli

Histogram pokazuje rozkład NIMA, SigLIP lub obu modeli na wspólnej osi. Wykres punktowy porównuje surowe oceny lub pozycje w rankingu wyrażone w percentylach. Kliknięcie punktu otwiera zdjęcie. Panel pokazuje też korelację rang Spearmana, średnie oceny, średnią bezwzględną różnicę, zdjęcia od 80. percentyla w obu modelach oraz 20 największych różnic pozycji. Remisy otrzymują średnią pozycję. Statystyki obejmują zdjęcia ocenione przez oba modele.

Kalibracja w panelu porównania przelicza SigLIP na skalę wyznaczoną przez średnią NIMA albo przez jej średnią i odchylenie standardowe. Współczynniki są liczone z par ocen bieżącego folderu. Korekta dotyczy wykresów ocen i podsumowania kalibracji.

Dodatkowe wykresy pokazują mediany i kwartyle, zgodność ocen metodą Blanda–Altmana, część wspólną czołówki obu rankingów oraz rozkład różnic percentyli. Przycisk **Powiększ** rozciąga kartę na całą szerokość panelu. Miniatury pokazują percentyle NIMA i SigLIP wśród zdjęć ocenionych przez oba modele. Sortowanie po średniej nadaje obu zapisanym ocenom tę samą wagę.

## Integracja

Użyj `--scan-only`, aby otrzymać plik `results.json` bez uruchamiania serwera. Program wypisuje jego ścieżkę. JSON zawiera surową ocenę NIMA w dotychczasowym polu `score`, ocenę SigLIP w polu `siglip_score` oraz `rating_distribution`, czyli dziesięć prawdopodobieństw ocen NIMA od 1 do 10. Problem z odczytem pliku jest opisany w polu `error`.

```python
from score import AestheticPredictor, Nima, select_device

device = select_device("auto")
nima = Nima(device)
siglip = AestheticPredictor(device)
print(nima.score_file("zdjecie.jpg"), siglip.score_file("zdjecie.jpg"))
```

Utwórz instancję modelu raz i używaj jej dla kolejnych obrazów.

Wagi pochodzą z IQA-PyTorch i są oznaczone licencją CC BY-NC-SA 4.0. [Karta i plik wag](https://huggingface.co/chaofengc/IQA-PyTorch-Weights/blob/7157faf5368ff888ea796a65377bad3701664f01/NIMA_VGG16_ava-dc4e8265.pth)

SigLIP używa opublikowanego predyktora V2.5 i enkodera Google. [Aesthetic Predictor V2.5](https://github.com/discus0434/aesthetic-predictor-v2-5) · [Enkoder SigLIP](https://huggingface.co/google/siglip-so400m-patch14-384)
