# ADR 0008: Ekstrakcja tekstu w przeglądarce: pdf.js, czyszczenie i bezpieczeństwo

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

ADR 0003 przesądził, że tekst z PDF wyciąga przeglądarka, a do backendu trafia tylko tekst stron. Ten ADR opisuje, jak to robimy i jak chronimy użytkownika, bo plik PDF jest daną niezaufaną, a pdf.js to parser binarnego formatu uruchamiany u osoby, która go wybrała.

Sondowanie struktury testowego PDF-a (bez czytania treści) pokazało, na czym oprzeć czyszczenie:

- Elementy tekstu z pdf.js idą w kolejności zgodnej z czytaniem, także dla dwóch kolumn (po 1–2 skoki w górę na stronę, czyli przejście do następnej kolumny). Sortowanie po pozycji by to zepsuło.
- Spacje są osobnymi elementami, ale wyrazy z polskimi znakami bywają rozbite (`Dost` + `ę` + `pność`), a komórki nagłówka są oddzielone dużą luką bez spacji.
- Nagłówek to linia przy górnej krawędzi (y około 808 z 842 pt), stopka przy dolnej (y około 28), z numerem strony w tekście („Strona 3 z 12”).
- Znacznik przypisu w tekście to osobny, mniejszy element (6,2 pt przy 9,6 pt tekstu), a definicja przypisu jest zwykłą linią przy dole strony.
- Ukryte polecenie dla AI (str. 4) ma czcionkę 5 pt i jest zwykłym tekstem w strumieniu. Czyszczenie nie może go usuwać: ma dotrzeć do modelu, żeby mógł je zgłosić (ADR 0005).

## Decyzja

**Biblioteka i wersja.** `pdfjs-dist` 6.5.438, przypięty dokładnie (bez `^`). Wymaga Node ≥ 22.13 (mamy 24). Wersja 6 nie ma opcji `isEvalSupported` i jej worker nie używa `eval` ani `new Function`, więc klasa luki CVE-2024-4367 nie występuje. Dependabot (ekosystem `npm`) zgłasza aktualizacje jako PR-y.

**Skrypty w PDF się nie uruchamiają, bo nie używamy przeglądarki dokumentów.** CVE-2026-16633 (poprawione w 6.2.108) dotyczy użycia pdf.js z `enableScripting: true` (domyślnie) w warstwie adnotacji i przeglądarce dokumentów: złośliwy PDF wykonuje wtedy dowolny JavaScript w kontekście strony. To nie jest parametr `getDocument` (sprawdzone w typach pakietu: `enableScripting` występuje tylko w `annotation_layer`). Nasz kod wywołuje wyłącznie `getDocument` i `getTextContent`, bez `PDFViewer`, `AnnotationLayer` i `PDFScriptingManager`, więc kod PDF się nie wykona. Pilnuje tego test, który zawodzi, gdy któryś z tych elementów albo `enableScripting` pojawi się w kodzie źródłowym; jeśli kiedyś będzie potrzebny (np. renderowanie stron do OCR w Etapie 8), wymaga to świadomej zmiany i jawnego `enableScripting: false`. Przy `getDocument` ustawiamy `enableXfa: false`, `disableFontFace: true` i `useSystemFonts: false`. Nie renderujemy stron: pobieramy tylko tekst.

**Ładowanie.** Biblioteka (463 KB, 133 KB po gzip) i worker (1242 KB, 371 KB po gzip) ładują się dynamicznie dopiero po wybraniu pliku, żeby pusta strona startowa została lekka. Worker importujemy przez `?url`, żeby ścieżka przeżyła prefiks `base` (`/pdf-insight/`).

**Czyszczenie** (czysta funkcja, bez zależności od pdf.js):

1. Elementy zostają w kolejności strumienia, bez sortowania po pozycji.
2. Elementy łączymy w linie bez wstawiania spacji; spację wstawiamy przy luce poziomej większej niż pół wysokości czcionki (komórki nagłówka i tabel). Nowa linia po `hasEOL` albo przy zmianie wysokości o więcej niż połowę czcionki.
3. Znacznik przypisu w środku zdania (pojedyncze cyfry w mniejszej czcionce, uniesione, tuż po innym tekście) usuwamy. Definicję przypisu na początku linii zostawiamy.
4. Powtarzalne nagłówki i stopki: linia w górnych lub dolnych 10% strony, której podpis (małe litery, cyfry zamienione na `#`, spacje zwinięte) występuje na co najmniej 3 stronach i co najmniej połowie stron z tekstem. Obejmuje to też same numery stron.
5. Przeniesienia wyrazów: koniec linii z łącznikiem i następna linia od małej litery sklejamy; miękki łącznik usuwamy zawsze.
6. Ligatury (`ﬁ`, `ﬂ`, …) rozwijamy, tekst normalizujemy do NFC, usuwamy znaki sterujące i zwijamy nadmiarowe odstępy.
7. Tekstu o małej czcionce **nie usuwamy**.

**Limity po stronie przeglądarki** (lustro konfiguracji backendu, bo odrzucenie wcześniej oszczędza czas i koszt): plik do 10 MB, do 300 stron, do 400 000 znaków tekstu po czyszczeniu. Walidacja pliku: rozmiar, nagłówek `%PDF` w pierwszym 1 KB (`file.slice`), MIME i rozszerzenie tylko jako podpowiedź (przy przeciąganiu MIME bywa pusty). Limit czasu ekstrakcji 20 s, po którym ładowanie jest przerywane.

**Błędy** mają stabilne kody mapowane na polskie komunikaty w `messages.ts`: pusty plik, zbyt duży plik, to nie jest PDF, PDF chroniony hasłem, uszkodzony PDF, zbyt wiele stron, zbyt długi tekst, przekroczony czas, nieznany błąd. Komunikaty nie zawierają treści dokumentu.

**Testy.** Czyszczenie testujemy jednostkowo na ręcznie zbudowanych elementach. Całość testujemy na prawdziwym pdf.js (wersja `legacy` w Node) na PDF-ach generowanych w teście przez mały pisarz PDF (nagłówek i stopka, przeniesienia, przypis, dwie kolumny, pusta strona, tekst 5 pt). Testowy PDF z zadania zostaje poza repozytorium (otwarta kwestia poufności w `docs/PLAN.md`): test na nim uruchamia się tylko po ustawieniu `PDF_INSIGHT_SAMPLE`.

**Tymczasowy formularz.** W Etapie 5 `App` dostaje minimalny formularz wyboru pliku (liczba stron, strony bez tekstu, podgląd tekstu strony). Służy do sprawdzenia w przeglądarce, że worker działa pod `/pdf-insight/` w buildzie produkcyjnym (pułapka z briefu). Zastępuje go interfejs z Etapu 6.

## Konsekwencje

- Heurystyki nie rozpoznają wszystkich układów. Gdy PDF zapisuje dwie kolumny wiersz po wierszu, a nie kolumna po kolumnie, tekst przeplata kolumny. To znane ograniczenie, które opiszemy w README.
- Skany (bez warstwy tekstowej) dają puste strony. Backend zgłasza je ostrzeżeniem `PAGES_WITHOUT_TEXT`, a OCR to Etap 8 (F-10).
- Przeglądarka dostaje 1,6 MB dodatkowego kodu, ale dopiero po wybraniu pliku.
- CSP (blokada skryptów inline i obcych źródeł) jest dodatkową warstwą wobec braku przeglądarki dokumentów. Dodamy ją razem z adresem API w Etapie 6, bo `connect-src` zależy od adresu usługi.

## Alternatywy

- **Sortowanie elementów po pozycji (y, potem x).** Odrzucone: psuje kolejność kolumn, którą pdf.js oddaje poprawnie.
- **Czyszczenie po stronie backendu.** Odrzucone: backend dostałby surowe elementy i pozycje, więc żądania by urosły, a logika czyszczenia byłaby dalej od miejsca, gdzie znamy układ strony.
- **Wersja `legacy` pdf.js w przeglądarce.** Odrzucone: jest większa i potrzebna tylko w Node (testy); przeglądarki, które wspieramy, obsługują zwykłą wersję.
- **Podniesienie wersji bez przypięcia (`^`).** Odrzucone: parser binarny z poprawkami bezpieczeństwa chcemy aktualizować świadomie, przez PR od Dependabota.

## Źródła

- CVE-2026-16633 (`enableScripting` w warstwie adnotacji i przeglądarce, obejścia, poprawka w 6.2.108): https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j
- CVE-2024-4367 (eval, obejście `isEvalSupported`): https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq
- Pakiet `pdfjs-dist` 6.5.438 (wymagany Node, pliki `build/` i `legacy/build/`, typy, brak `isEvalSupported` i `eval` w workerze): https://www.npmjs.com/package/pdfjs-dist
- Typy API pdf.js (`getTextContent`, `TextItem`, `getDocument`, `GlobalWorkerOptions`): `types/src/display/api.d.ts` w pakiecie
