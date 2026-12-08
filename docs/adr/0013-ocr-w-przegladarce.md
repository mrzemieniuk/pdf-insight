# ADR 0013: OCR skanów w przeglądarce

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

F-10 (COULD) chce odczytu PDF-ów bez warstwy tekstowej. W testowym dokumencie jest taka strona (str. 11, aneks nr 1 jako skan), a do tej pory kończyła się ostrzeżeniem `PAGES_WITHOUT_TEXT` i brakiem treści w wyniku. ADR 0003 przesądził, że plik PDF nie opuszcza przeglądarki, a do AI trafia tylko tekst. OCR nie powinien tego zmieniać.

## Rozważone podejścia

1. **Obraz strony do Gemini** (wywołanie multimodalne). Prosto, dobra jakość, ale obraz strony opuszcza przeglądarkę, więc zmienia się przepływ danych i informacja o prywatności, rośnie rozmiar żądania, a w budżecie 28 s dochodzi drugie wywołanie modelu.
2. **OCR w przeglądarce (tesseract.js).** Obraz zostaje w przeglądarce, backend dostaje zwykły tekst (cała weryfikacja kwot i dat działa tak samo), brak kosztu modelu za OCR. Cena: pobranie około 7 MB przy pierwszym skanie i czas na urządzeniu użytkownika.

Wybrane jest 2, bo zachowuje obietnicę z ADR 0003 i nie wymaga zmiany architektury backendu.

## Co sprawdziłem w dokumentacji i pakietach

Źródła: dokumentacja `tesseract.js` (`docs/local-installation.md`, `docs/api.md`) i pakiety w npm.

- `tesseract.js` 7.0.0 (Apache-2.0) wymaga `tesseract.js-core` `^7.0.0` (Apache-2.0). Tag `latest` rdzenia w npm wskazuje 6.1.2, więc zwykłe `npm install tesseract.js-core` dałoby niezgodną wersję; przypięty jest dokładnie 7.0.0, tak jak wymaga biblioteka.
- Dane języków: `@tesseract.js-data/pol` i `eng` 1.0.0 (MIT). Mają dwie wersje modeli; używamy `4.0.0_best_int` (kwantyzowane modele „best”: pol 2,6 MB, eng 3,0 MB), a nie pełnych `4.0.0` (8,4 i 10,9 MB).
- **Domyślnie biblioteka pobiera rdzeń i dane języków z CDN (jsDelivr).** To zewnętrzna zależność w czasie działania i naruszenie CSP, więc wszystko jest hostowane u nas: `workerPath`, `corePath` i `langPath` wskazują `<base>/ocr/`, a `workerBlobURL: false` ładuje worker z własnego adresu.
- Wtyczka Vite (`build/ocr-assets.ts`) kopiuje pliki z `node_modules` do `dist/ocr/` i serwuje je w `npm run dev`. W repozytorium nie ma żadnych tych plików (tylko zależności).
- Wersja 7 wybiera rdzeń według możliwości przeglądarki (relaxed SIMD, SIMD albo zwykły), więc kopiowane są trzy zbudowania „LSTM” (po około 3,9 MB, pobierane jest jedno). Starego silnika (Legacy) nie dołączamy: `oem` to `LSTM_ONLY`.
- Biblioteka ma skrypt `postinstall` (`opencollective-postinstall`, komunikat o finansowaniu). npm zgłosił go jako niezatwierdzony (`allowScripts`) i go nie uruchomił; nie jest nam potrzebny.

**Pobranie przy pierwszym skanie** (zmierzone na wdrożonej stronie): worker 34 KB, rdzeń około 1,5 MB, modele 2,6 MB i 3,0 MB, razem **około 7,1 MB**, ładowane leniwie tylko wtedy, gdy dokument ma strony bez tekstu. Pliki są mniejsze, niż wynikałoby z rozmiaru w pakietach (worker 109 KB, rdzeń 3,9 MB), bo GitHub Pages wysyła JavaScript skompresowany (`content-encoding: gzip`), a pliki modeli `.gz` oddaje jako surowy gzip (`content-type: application/gzip`, bez `content-encoding`), czyli tak, jak oczekuje biblioteka. Rozmiar `dist` rośnie o około 17 MB (wszystkie trzy rdzenie), ale użytkownik pobiera jeden.

## Decyzja

- **Kiedy:** po odczycie tekstu strony bez tekstu są rozpoznawane, najwyżej **5 stron** (reszta zostaje w `PAGES_WITHOUT_TEXT`), limit **40 s na stronę**. Czas odczytu tekstu (20 s) nie obejmuje OCR.
- **Jak:** strona jest renderowana przez `pdf.js` do płótna (około 200 dpi, dłuższy bok najwyżej 2600 px) z `annotationMode: DISABLE`, więc nic w PDF-ie się nie wykonuje; płótno jest zwalniane po każdej stronie. Rozpoznawanie w workerze, języki `pol` i `eng`.
- **Błąd jednej strony nie zatrzymuje reszty.** Gdy silnika nie da się załadować, wynik powstaje jak dotąd (strony zostają bez tekstu), a nie jako błąd.
- **Tekst z OCR jest zwykłym tekstem dokumentu:** przechodzi czyszczenie, limity, a potem tę samą ścieżkę (znaczniki, weryfikacja kwot i dat względem tekstu).
- **Backend (mała, wsteczna zmiana):** strona ma opcjonalne `ocr: true`. Backend oznacza ją w wiadomości z dokumentem jako „text recognised by OCR, it may contain reading errors: copy figures as written” i dodaje ostrzeżenie **`OCR_USED`** ze stronami. Instrukcja systemowa i wersja promptu (`analyze_v2`) bez zmian, bo znacznik stoi w tekście dokumentu, nie w poleceniach. Strona, z której OCR nic nie odczytał, nie jest oznaczana.
- **Prywatność:** informacja w stanie pustym mówi, że skany są rozpoznawane w przeglądarce, ich obrazy nie są nigdzie wysyłane, a do AI trafia tylko rozpoznany tekst. Nie jest potrzebna osobna zgoda, bo nic nowego nie opuszcza przeglądarki.

## CSP

Nie zmieniałem polityki. Sprawdzone w przeglądarce na zbudowanej stronie z jej `<meta>` CSP: OCR działa, konsola bez błędów i bez naruszeń. Powód, który ustaliłem z działania, a nie z założeń: `worker-src 'self'` pozwala utworzyć worker z naszego adresu, a polityka z `<meta>` dotyczy dokumentu, nie skryptów ładowanych w workerze (te podlegają nagłówkom odpowiedzi, a GitHub Pages żadnego CSP nie wysyła). Dlatego kompilacja WebAssembly w workerze nie wymaga `'wasm-unsafe-eval'`. Konsekwencja do zapamiętania: worker nie jest ograniczony naszą CSP, więc jedyną ochroną przed jego złośliwym zachowaniem jest przypięcie wersji i audyt zależności.

## Wyniki sprawdzeń

W przeglądarce, na zbudowanej stronie, z lokalnym backendem i prawdziwym modelem (małe próby, nie evale):

| Skan | Rozmiar | Czas OCR | Wynik |
|---|---|---|---|
| Strona testowa (czysta, 1240×1754) | 83 KB | 0,6 s | trzy kwoty, data dokumentu i termin dokładnie, osoba z polskimi znakami (Żaneta Gąsiorowska), firma |
| Obrócona o 1,5°, szum, rozmycie, tło beżowe | 255 KB | 2,3 s | to samo, dokładnie |
| Niska rozdzielczość (620×877, JPEG 0,4) | 20 KB | 2,1 s | to samo, dokładnie |
| Testowy PDF z zadania, str. 11 (aneks) | n/d | 1,4 s | ostrzeżenie `OCR_USED[11]` zamiast `PAGES_WITHOUT_TEXT[11]`, abonament 13 100 zł od 1 kwietnia 2027 r. odczytany; całość od wyboru pliku do wyniku 15 s |

Oczekiwanie E-02 z `docs/PLAN.md` (abonament 13 100 zł od 2027-04-01, 135 użytkowników) spełnione częściowo: kwota i termin są w wyniku (w kontekście kwoty), ale data nie jest osobnym wpisem na liście dat (model wybrał 15 dat, na tyle pozwala limit), a liczba użytkowników nie trafiła do wyniku (brak pola na liczności, nie punkt kluczowy). To wybór modelu, nie błąd OCR.

## Ograniczenia

- Skany w próbach są **syntetyczne**: tekst narysowany na płótnie, nie zdjęcia telefonem. Prawdziwe skany (zgięcia, cienie, pismo ręczne, niski kontrast) rozpoznają się gorzej, a pisma ręcznego tesseract w ogóle nie czyta.
- Wyniki zależą od urządzenia: na słabym telefonie strona potrwa wielokrotnie dłużej niż na laptopie; limit 40 s na stronę kończy się pominięciem strony.
- Języki to polski i angielski. Skan w innym języku będzie czytany gorzej; dodanie języka to kolejny pakiet danych i kilka MB więcej do pobrania.
- Układ wielokolumnowy i tabele: kolejność tekstu wynika z analizy układu tesseract i może się przeplatać (jak w ADR 0008 dla warstwy tekstowej).
- Wpływu znacznika OCR w prompcie na zachowanie modelu nie mierzyłem evalami (zestaw z ADR 0012 nie ma stron z OCR). Weryfikacja kwot względem tekstu z OCR nie wykryje błędu rozpoznania, bo model i weryfikator widzą ten sam tekst; od tego jest ostrzeżenie `OCR_USED`.
- Czas pobrania na produkcji: moduł ściągnął się w około 1,4 s na łączu, z którego mierzyłem (skan wygenerowany na żywej stronie: 0,5 s OCR, 6,6 s od wyboru pliku do wyniku). Na wolnym łączu mobilnym 7 MB potrwa wielokrotnie dłużej; nie mierzyłem tego.
