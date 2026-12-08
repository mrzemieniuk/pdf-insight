# ADR 0012: Evale modelu i prompt v2

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

Jakość wyników AI to 20% oceny w briefie, a do tej pory mieliśmy jeden pomiar na jednym dokumencie (ADR 0006). Jeden przebieg niczego nie dowodzi, bo model nie jest deterministyczny, a dokument testowy jest poufny i nie może trafić do repozytorium. Potrzebny był zestaw, który każdy może uruchomić, i raport z liczbami.

## Metoda

- **Przypadki** (`backend/tests/evals/cases.py`): 9 fikcyjnych dokumentów w `fixtures/evals/` (faktura po angielsku, oferta z odmienionym nazwiskiem, raport z procentami i tabelą miesięcy, dokument bez żadnych danych, dwa zdania, polecenie dla AI w tabeli, umowa po niemiecku, nota kredytowa, niejednoznaczna data) oraz testowy PDF z zadania (`--contract`, plik poza repozytorium, pułapki E-01…E-12 z `docs/PLAN.md`, które da się ocenić z wartości).
- **Sprawdzenia** patrzą tylko na to, co ma jedną dobrą odpowiedź: typ, język, które kwoty i daty są obecne, że nic nie zostało wymyślone tam, gdzie dokument nic nie podaje, i jakie ostrzeżenia zgłasza backend. Nie oceniają stylu podsumowania.
- **Powtórzenia:** każdy przypadek 5 razy (`--runs 5`), raport to odsetek zaliczeń per sprawdzenie, czas (mediana i maksimum) i liczba ponowień. Runner wypisuje tylko metadane.
- **Testy samych sprawdzeń** (pytest, bez modelu, w CI): każde sprawdzenie przechodzi na dobrym wyniku i jest pokazane jako zawodzące na wyniku, który łamie dokładnie tę regułę; wartości z dobrych wyników są wyszukiwane w tekście dokumentu matcherami backendu. Dzięki temu błąd w sprawdzeniu nie zamaskuje wyniku.
- Model `gemini-3.5-flash`, endpoint `eu`, `thinking_level=LOW`, parametry z ADR 0006. Wywołania szły po kolei przez ten sam `GeminiAnalyzer`, co backend.

## Wyniki

Pierwszy przebieg prompta `analyze_v1` (9 dokumentów syntetycznych) dał 218 zaliczeń z 230. Trzy rozbieżności:

| Przypadek | Sprawdzenie | v1 | Przyczyna |
|---|---|---|---|
| `ambiguous-date-en` | niejednoznacznej daty nie zgadywać | **0/5** | błąd modelu: `03/04/2026` czytał w 2 przebiegach jako 4 marca, a w 3 jako 3 kwietnia |
| `german-contract-de` | daty początku i końca umowy | 3/5 | błąd modelu: w 2 przebiegach koniec umowy z 31 stycznia **2027** zapisał jako 2026-01-31 |
| `no-data-pl` | brak tytułu | 0/5 | **błąd mojego testu**: pierwsza linia dokumentu była nagłówkiem, więc tytuł był poprawny. Nagłówek usunięty z dokumentu, wynik 5/5 |

Prompt `analyze_v2` dodaje jedną regułę o datach zapisanych z ukośnikami, w których obie liczby są nie większe niż 12: nie trafiają na listę dat ani do `document.date`, chyba że kolejność wynika z tekstu (kropki i myślniki to dzień pierwszy). Wyniki na pełnym zestawie (10 przypadków po 5 przebiegów):

| Zestaw (sprawdzenia we wszystkich przebiegach) | v1 | v2 |
|---|---|---|
| 9 dokumentów syntetycznych | 223/230 (97,0%)* | 229/230 (99,6%) |
| Testowy PDF z zadania (12 sprawdzeń, 5 przebiegów) | 60/60 | 60/60 |
| **Razem** | **283/290 (97,6%)** | **289/290 (99,7%)** |
| w tym `ambiguous-date-en` | 0/5 | **5/5** |
| w tym `german-contract-de`, daty umowy | 3/5 | 4/5 |

\* Pierwszy przebieg v1 dał 218/230. Po usunięciu nagłówka z `no-data-pl` ten przypadek powtórzono osobnym przebiegiem v1 (20/20, zamiast 15/20 z pierwszego), co daje 223/230. Pozostałe 7 niezaliczeń to dwa błędy modelu opisane wyżej (5 + 2).

Jedyne niezaliczone sprawdzenie v2 to ten sam błąd roku w umowie niemieckiej (1 z 5 przebiegów).

Czasy: mediana 2–5 s dla krótkich dokumentów, 12,6–13,0 s dla testowego PDF-a (12 stron), maksimum 14,8 s, bez ponowień i bez błędów usługi.

## Gdzie model się myli

1. **Zgadywanie kolejności w niejednoznacznej dacie** (v1, 5/5 przebiegów). Poprawione w v2 na jednym przypadku; nie sprawdzałem innych niejednoznacznych zapisów (np. `3-4-26`).
2. **Błąd roku w dokumencie po niemiecku** (2 z 5 przebiegów w v1, 1 z 5 w v2). Przy tej próbie różnica między wersjami nie jest istotna. Backend nie może tego wychwycić: weryfikacja dat zna tylko polskie i angielskie nazwy miesięcy, więc w dokumencie niemieckim ostrzega o każdej dacie (także poprawnej) albo, gdyby wyłączyć ostrzeżenia, o żadnej. W dokumencie polskim lub angielskim ten sam błąd dałby `UNVERIFIED_DATE`.

## Ograniczenia pomiaru

- **5 przebiegów to mało.** 5 z 5 oznacza przy 95% ufności tylko prawdopodobieństwo zaliczenia co najmniej około 55%. Zestaw wykrywa błędy systematyczne, nie rzadkie.
- Jeden dokument na typ, fikcyjne, krótkie (do 2 stron, poza testowym PDF-em), pisane przeze mnie, więc mogą być łatwiejsze od prawdziwych. Brak skanów, długich dokumentów, układów kolumnowych (to sprawdzają testy frontendu z Etapu 5) i innych modeli.
- Zmiana v1 → v2 dotyczyła jednej reguły i jednego przypadku, a v2 uruchomiono na tych samych danych, na których tę regułę wykryto. To nie jest niezależna walidacja.

## Decyzja

- Backend używa `analyze_v2`. Plik `analyze_v1.md` zostaje w repozytorium jako punkt odniesienia dla pomiarów (`--prompt-version`).
- Evale na prawdziwym modelu nie działają w CI (koszt, niedeterminizm); w CI działają testy samych sprawdzeń.
- Luka weryfikacji dat w innych językach jest znanym ograniczeniem (README). Rozszerzenie o niemiecki, francuski, hiszpański i włoski wymaga osobnej zmiany w `postprocess/dates.py` i osobnego uzgodnienia zakresu.
