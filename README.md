# Ranking zdjęć

Lokalna galeria pokazuje trzy oceny estetyki (NIMA VGG16 AVA, Aesthetic Predictor V2.5 SigLIP SO400M, TOPIQ-IAA ResNet-50 AVA) oraz ocenę jakości technicznej MUSIQ-SPAQ. Każda ocena i percentyl są widoczne na miniaturze oraz w podglądzie.

## Uruchomienie na Windows

W folderze projektu, w PowerShellu, z zainstalowanym Pythonem 3.11:

```powershell
.\setup.ps1 -Device auto
.\.venv\Scripts\python.exe .\score.py 'C:\Zdjecia\Sesja'
```

Setup pobiera wagi, a analiza działa offline. Przy wykrytym `nvidia-smi` setup domyślnie instaluje PyTorch z CUDA 12.8. Sam skaner sprawdza, czy CUDA wykonuje obliczenia, i w trybie `auto` przechodzi na CPU, jeśli test się nie powiedzie. Możesz wymusić `--device cuda` albo `--device cpu` przy uruchamianiu `score.py`. SigLIP używa BF16 na obsługującym je GPU oraz FP32 na CPU. Dla MUSIQ dłuższy bok obrazu wejściowego jest ograniczony do 1280 px z zachowaniem proporcji, aby ograniczyć zużycie pamięci przy dużych zdjęciach.

Po skanowaniu galeria otwiera się pod adresem `http://127.0.0.1:8765/`. Wyłączysz serwer przez Ctrl+C, jeśli został uruchomiony w terminalu. Podaj inną ścieżkę, aby ocenić kolejny folder. Skan obejmuje pliki JPEG, PNG, WebP, BMP i TIFF bezpośrednio w folderze. Zdjęcia źródłowe są odczytywane, a miniatury i wyniki zapisują się w `.serve`. Zmiana urządzenia wpływa na nowe obliczenia. Zapisane wyniki są wykorzystywane ponownie dla plików o tej samej ścieżce, rozmiarze i czasie modyfikacji.

## Sortowanie galerii

Wybierz kryterium sortowania, modele i kierunek. Dla średniej lub różnicy percentyli wybierz co najmniej dwa modele. W obliczeniu uczestniczą wyłącznie zdjęcia ocenione przez wszystkie wybrane modele. Średnia nadaje każdemu taką samą wagę. Możesz uśredniać percentyle albo surowe oceny modeli estetyki. Jeśli wybierzesz MUSIQ, średnia korzysta z percentyli, ponieważ MUSIQ mierzy jakość techniczną w innej skali. Różnica percentyli to odległość między najwyższym a najniższym percentylem zdjęcia w wybranych modelach.

Percentyl wyświetlany na miniaturze jest obliczany wśród zdjęć ocenionych przez dany model. Przy sortowaniu łącznym percentyle są liczone na wspólnym zestawie zdjęć wybranych modeli. Remisy otrzymują średnią pozycję.

## Porównanie modeli

Zaznacz modele u góry panelu. Wspólny wykres nakłada ich wygładzone rozkłady. Każda krzywa ma szczyt na poziomie 100%, a odcinek pod nią pokazuje środkowe 90% ocen. Rozkłady i osie równoległe korzystają ze zdjęć ocenionych przez wszystkie zaznaczone modele. Tabela statystyk pokazuje surowe oceny. Wykresy zbiorcze pokazują też różnice percentyli i udział wspólnych zdjęć w czołówce.

Przy co najmniej trzech modelach dostępny jest obrotowy wykres 3D. Osie X, Y i Z pokazują percentyle, a dla czwartego modelu można włączyć kolor. Każdy punkt odpowiada jednemu zdjęciu. Percentyle na wykresie są liczone ze wspólnego zestawu zdjęć dla aktywnych osi i koloru.

Tabela par zawiera korelację rang Spearmana, medianę różnicy percentyli i część wspólną czołówki. Wybierz dowolną parę, aby otworzyć jej wykres punktowy, wykres różnic, wykres pudełkowy i tabelę zdjęć o największych rozbieżnościach. Kliknięcie punktu otwiera zdjęcie. Przycisk **Powiększ** rozciąga kartę na całą szerokość panelu.

Domyślna skala wyrównuje średnią i rozrzut do pierwszego zaznaczonego modelu. Dla wykresów pary punktem odniesienia jest pierwszy model pary. Przełącznik skali zmienia rozkłady i wykresy 2D. W trybie surowym osie równoległe oraz wykres punktowy pary z MUSIQ używają osobnych osi liczbowych.

## Podgląd zdjęcia

Pięć wygładzonych rozkładów pokazuje cztery oceny i średnią percentyli czterech modeli. Przełącznik skali jest zsynchronizowany z panelem porównania. Poza trybem percentyli średnia jest liniowo przeliczana z przedziału 0–100 na zakres ocen NIMA w danym folderze. Znacznik pokazuje pozycję zdjęcia w rozkładzie, a legenda podaje jego percentyl i pozwala ukrywać serie. Percentyl średniej jest liczony wśród zdjęć z wynikami wszystkich czterech modeli.

## Analiza zdjęć

Zakładka pokazuje zdjęcie obok pięciu rozkładów. Nawiguj z listy albo strzałkami w kolejności bieżącego sortowania galerii. Wybierz oś i przesuń suwak lub przeciągnij po wykresie, aby przejść do zdjęcia z najbliższym zapisanym wynikiem na tej osi. Pozostałe znaczniki pokazują oceny tego samego zdjęcia.

Wybierz zdjęcie bazowe z listy albo ustaw jako bazę bieżące zdjęcie. Kwadraty oznaczają bazę, a kółka bieżące zdjęcie. Tabela pokazuje różnicę bieżącego wyniku względem bazy na każdej z pięciu osi oraz różnicę percentyli.

## Integracja

Użyj `--scan-only`, aby otrzymać plik `results.json` bez uruchamiania serwera. Program wypisuje jego ścieżkę. JSON zawiera surowe oceny w polach `score` (NIMA), `siglip_score`, `topiq_score` i `musiq_score` oraz `rating_distribution`, czyli dziesięć prawdopodobieństw ocen NIMA od 1 do 10. Problem z odczytem pliku jest opisany w polu `error`.

```python
from score import IQAPredictor, MUSIQ_MODEL, TOPIQ_MODEL, select_device

device = select_device("auto")
topiq = IQAPredictor(TOPIQ_MODEL, device)
musiq = IQAPredictor(MUSIQ_MODEL, device)
print(topiq.score_file("zdjecie.jpg"), musiq.score_file("zdjecie.jpg"))
```

Utwórz instancję modelu raz i używaj jej dla kolejnych obrazów.

Wagi NIMA, TOPIQ i MUSIQ pochodzą z IQA-PyTorch. Repozytorium wag podaje licencję CC BY-NC-SA 4.0. [Repozytorium wag](https://huggingface.co/chaofengc/IQA-PyTorch-Weights)

SigLIP używa opublikowanego predyktora V2.5 i enkodera Google. [Aesthetic Predictor V2.5](https://github.com/discus0434/aesthetic-predictor-v2-5) · [Enkoder SigLIP](https://huggingface.co/google/siglip-so400m-patch14-384)
