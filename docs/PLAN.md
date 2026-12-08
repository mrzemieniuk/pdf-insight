# Plan i status

Każdy etap: uzgodnienie zakresu → praca na branchu `stage/<n>-<nazwa>` → `/verify` → commity → push i PR (Claude) → code review na GitHubie i poprawki w nowych commitach → merge (programista).

Status: ⬜ do zrobienia · 🔄 w toku · ✅ zrobione

## Etapy

### Etap 0: Fundamenty ✅

Branch `stage/0-foundation`.

- CLAUDE.md (główny, `frontend/`, `backend/`), `.claude/` (uprawnienia, skille `/verify` i `/close-stage`)
- `docs/BRIEF.md`, `docs/ARCHITECTURE.md`, `docs/adr/0001–0005`, ten plan
- `AI_LOG.md`, `README.md` (szkielet), `.gitignore`, `.env.example` (frontend i backend)

Kryteria: dokumenty spójne z briefem; `.env` ignorowany przez git; brak kodu.

Zmergowany jako PR #1.

### Etap 1: Szkielet frontendu i deploy na Pages ✅

- Vite 8 + React 19.3 + TypeScript 6.0 `strict` (nie 7.x: typescript-eslint wspiera TS < 6.1), ESLint (zakaz `any`, `console.log`), Prettier, Vitest
- `base: '/pdf-insight/'`, struktura `components/ lib/ api/`
- Workflow: lint › typecheck › test › build › deploy na GitHub Pages
- Skan sekretów (gitleaks) w CI na pełnej historii (`fetch-depth: 0`), bo klucz w historii repozytorium dyskwalifikuje
- Workflow pisze Claude. Ustawienia repo (Pages ze źródłem GitHub Actions, ochrona `main` z wymaganym CI, później zmienna `VITE_API_URL`) ustawia programista według instrukcji

Kryteria: pusta strona działa pod `https://mrzemieniuk.github.io/pdf-insight/`; CI zielone na PR.

Zmergowany jako PR #2; deploy na Pages sprawdzony na produkcji.

### Etap 2: Schemat i testy kontraktowe ✅

- `frontend/src/lib/schema.ts` (Zod) i `backend/app/schema.py` (Pydantic), z polami `warnings` i `meta`. Schemat wymusza to, co jednoznaczne (`keyPoints` 3–7, formaty ISO, enum `type`, niepuste `summary` z górnym limitem). Liczba zdań podsumowania to ostrzeżenie w Etapie 3, bo liczenie zdań identycznie w Pythonie i TypeScripcie jest kruche („sp. z o.o.”, „nr 14/2026”)
- Kształt ostrzeżeń: `{code, pages?, detail?}`; kod to napis `UPPER_SNAKE`, nie zamknięty enum, więc nieznany kod nie unieważnia wyniku. Nowe pola mają wartości domyślne (zgodność z historią w localStorage, F-09)
- `fixtures/results/valid/` i `invalid/` (braki pól, złe ISO, pusty `summary`, za mało i za dużo punktów, złe typy)
- Testy Vitest i pytest na tych samych plikach
- Szkielet backendu potrzebny do pytest: `pyproject.toml`, `uv.lock`, ruff, mypy `strict`. Job `Backend` w `ci.yml` już w tym etapie, żeby testy kontraktowe pilnował CI (programista dopisuje `Backend` do wymaganych sprawdzeń w rulesecie)

Kryteria: oba schematy akceptują i odrzucają te same fixtures.

Zmergowany jako PR #3; `Backend` jest wymaganym sprawdzeniem w rulesecie.

### Etap 3a: Backend: powłoka API ✅

Etap 3 podzielony na dwa PR-y: powłoka API nie potrzebuje GCP ani modelu.

- FastAPI: `create_app(settings, analyzer)`, `GET /health`, `POST /api/analyze` (waliduje wejście i woła wstrzykiwany `Analyzer`; bez skonfigurowanego analizatora zwraca `503 AI_UNAVAILABLE`). Dokumentacja OpenAPI (`/docs`) wyłączona na publicznym demo
- `config.py` (pydantic-settings): brak konfiguracji zamyka aplikację (fail closed), żadnych wartości domyślnych produkcyjnych w kodzie
- Limity: rozmiar body (także bez `Content-Length`), liczba stron, liczba znaków, rate limit w pamięci per IP (ostatni wpis `X-Forwarded-For`; założenie do sprawdzenia w Etapie 4 na wdrożonej usłudze)
- Kody błędów z `ARCHITECTURE.md` plus `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `INTERNAL_ERROR`. Błędy walidacji FastAPI (domyślnie 422) mapowane na `400 INVALID_REQUEST`, bez odsyłania treści żądania
- CORS tylko z `ALLOWED_ORIGINS`, także na odpowiedziach z błędem; logi z metadanymi i `X-Request-ID`, bez treści dokumentu (test)
- Testy z atrapą analizatora

Kryteria: testy zielone, każdy kod błędu z `ARCHITECTURE.md` pokryty testem, logi bez treści dokumentu.

Zmergowany jako PR #4.

### Etap 3b: Backend: analiza Gemini ✅

- Klient Gemini (Vertex AI, ADC, `enterprise=True`, jawny projekt i lokalizacja), structured output, `thinking_level=LOW`, temperatura zostaje domyślna (dla Gemini 3 dokumentacja odradza zmianę), `max_output_tokens` z zapasem, bo w modelach z myśleniem wlicza się w niego także myślenie. Jedna ponowna próba z błędem walidacji, budżet czasu
- Lokalizacja: endpoint wielo-regionalny `eu` (przetwarzanie w UE), do potwierdzenia pierwszym wywołaniem
- Prompt `analyze_v1` w pliku, zasady z ADR 0005
- Schemat dla modelu: część modelowa (bez `fileName`, `pages`, `warnings`, `meta`, które ustawia backend), napisana ręcznie z pól obsługiwanych przez Gemini (bez `pattern` i `minLength`); pełne reguły sprawdza Pydantic. Model raportuje też wykryte polecenia w tekście dokumentu
- Post-processing: weryfikacja kwot i dat względem tekstu, liczba zdań podsumowania (3–5) jako ostrzeżenie `SUMMARY_LENGTH`, pozostałe ostrzeżenia
- Wybór modelu na podstawie pomiaru (czas, jakość na E-01…E-12) wśród `gemini-3.5-flash-lite`, `gemini-3.5-flash` i `gemini-3.8-flash`; metoda i wynik w ADR 0006. Skrypt pomiarowy w `backend/tests/evals/` wypisuje tylko metadane, a tekst testowego PDF-a zostaje poza repozytorium
- Dockerfile wieloetapowy (`python:3.14-slim`, uv, użytkownik inny niż root), `.dockerignore`, komenda `docker run` w README
- Testy z zamockowanym modelem

Kryteria: lokalnie testowy PDF (tekst wklejony do żądania) daje poprawny JSON w < 30 s; testy zielone.

Zmergowany jako PR #5. Wybrany model `gemini-3.5-flash`, test od końca do końca: 200 w 13,9 s (ADR 0006).

### Etap 4: Infrastruktura GCP i deploy backendu ✅

Decyzje i uzasadnienia: ADR 0007.

- Wszystkie akcje zewnętrzne w workflow przypięte po pełnym SHA commita (po przejęciu tagów Trivy w marcu 2026), plus `.github/dependabot.yml` dla `github-actions`
- `infra/setup-gcp.sh` (idempotentny, tryb `--dry-run`, uruchamia go programista): włączenie API, repozytorium Artifact Registry z polityką czyszczenia, konto uruchomieniowe `pdf-insight-api` (tylko `roles/aiplatform.user`) i konto deployu `pdf-insight-deployer`, Workload Identity Federation z warunkiem na repozytorium (po stałym numerze) i gałąź `main`, wyłączenie cache Vertex AI, budżet z alertami; na końcu wypisuje wartości sekretów GitHub. Instrukcja w `infra/README.md`
- Workflow `deploy-backend.yml` (push do `main` zmieniający `backend/`, ręcznie): ruff, mypy, pytest › build obrazu › skan Trivy (HIGH i CRITICAL z poprawką blokują) › push (tag to SHA commita) › deploy na Cloud Run › test dymny (`/health`, CORS)
- Cloud Run: `europe-central2`, `max-instances=2`, `min-instances=0`, `concurrency=2`, 1 CPU, 512 MiB, `--cpu-boost`, timeout 35 s, `--no-invoker-iam-check`
- Po wdrożeniu, przez publiczny adres (`curl`): zimny start, CORS dla obcego originu, czy podrobiony `X-Forwarded-For` omija rate limit

Kryteria: `/health` odpowiada z Cloud Run (`/healthz` przechwytuje front Google); CORS przepuszcza tylko domenę demo; zmierzony zimny start; `X-Forwarded-For` nie da się podrobić.

Do zrobienia przez programistę przed merge'em PR-a: uruchomić skrypt i wpisać sekrety GitHub; po merge'u: zmienna `VITE_API_URL`.

Pierwszy deploy po merge'u PR #6 zatrzymał skan Trivy (podatności obrazu bazowego); poprawka w PR #7 (`apt-get upgrade`, bez `pip`). Po poprawkach (PR #7, #9) deploy przeszedł, a pomiary na publicznym adresie spełniają kryteria: zimny start 3,1 s, pierwsza analiza 14,0 s (razem poniżej 30 s), CORS i `X-Forwarded-For` jak założono (AI_LOG.md).

### Etap 5: Ekstrakcja PDF w przeglądarce ✅

Decyzje i uzasadnienia: ADR 0008.

- Walidacja pliku (rozmiar 10 MB; nagłówek `%PDF` w pierwszym 1 KB rozstrzyga, MIME i rozszerzenie to tylko podpowiedź, bo przy drag & drop MIME bywa pusty), kody błędów i polskie komunikaty w `messages.ts`
- `pdfjs-dist` 6.5.438 przypięty dokładnie, tylko `getDocument` i `getTextContent` (bez przeglądarki dokumentów i warstwy adnotacji, więc skrypty PDF się nie uruchamiają, CVE-2026-16633; test pilnuje, że kod ich nie używa), ładowany dynamicznie po wyborze pliku, worker przez `?url` pod `base`; tekst per strona, postęp, limit czasu, limity jak w backendzie (300 stron, 400 000 znaków), mapowanie błędów (hasło, uszkodzony plik)
- Czyszczenie (czysta funkcja): linie z elementów bez sortowania po pozycji, powtarzalne nagłówki i stopki, przypisy w środku zdań, przeniesienia, ligatury, NFC, białe znaki; mały tekst zostaje (ukryte polecenia dla AI mają dotrzeć do modelu)
- Testy: jednostkowe czyszczenia, integracyjne na prawdziwym pdf.js w Node na PDF-ach generowanych w teście, test na testowym PDF-ie tylko po ustawieniu `PDF_INSIGHT_SAMPLE` (plik poza repozytorium)
- Tymczasowy formularz w `App` (wybór pliku, liczba stron, strony bez tekstu, podgląd) do sprawdzenia workera w `npm run preview` pod `/pdf-insight/`; zastąpiony w Etapie 6
- Dependabot dla `npm`

Kryteria: testowy PDF daje 12 stron, str. 11 pusta; nagłówek „…POUFNE” i stopka „Strona X z 12” usunięte; ukryte polecenie ze str. 4 zostaje w tekście; worker działa w buildzie pod `/pdf-insight/`.

### Etap 6: Interfejs ✅

Decyzje i uzasadnienia: ADR 0009.

- Klient API (`VITE_API_URL`, walidacja Zod przed renderem, kody błędów na polskie komunikaty), CSP w `<meta>` z adresem API, build kończy się błędem bez `VITE_API_URL`
- Stany: pusty (z informacją o wysyłce tekstu do Vertex AI), ekstrakcja, analiza, błąd z ponowieniem, wynik
- Widok wyniku: podsumowanie, punkty, encje, kwoty, daty, słowa kluczowe, ostrzeżenia
- Podgląd JSON, pobranie `.json`, kopiowanie
- Komunikaty po polsku, klawiatura, kontrast, od 360 px

Kryteria: Definition of Done z briefu spełnione na produkcji.

Zmergowany jako PR #11. Sprawdzone na produkcji (Pages i Cloud Run): dokument z 2 stronami w 3,3 s, dokument ze 130 stronami w 9,6 s, bez błędów w konsoli, CSP z adresem API.

### Etap 7: SHOULD i evale ✅

Etap podzielony na trzy PR-y.

#### Etap 7a: F-08, długie dokumenty ✅

Decyzje i pomiary: ADR 0010.

- Pomiar jednego wywołania na dokumentach 11–144 stron (`tests/evals/smoke.py --repeat N`). Wynik: długość wejścia prawie nie wpływa na czas, rozrzut sięga 25 s, więc dzielenie map → reduce byłoby wolniejsze i go nie robimy
- Limit pojedynczego wywołania 27 s (był 24 s), budżet żądania bez zmian
- Testy długiego dokumentu z atrapą modelu (132 strony: jedno wywołanie, wszystkie strony w prompcie, numery stron w ostrzeżeniach)

Kryteria: dokument 100+ stron mieści się w 30 s (sprawdzone na produkcji: 130 stron w 9,6 s) albo ograniczenie jest jawne (limit 400 000 znaków, bez cichego obcinania).

Zmergowany jako PR #12; `Deploy backend` z limitem 27 s przeszedł razem z testem dymnym.

#### Etap 7b: F-09, historia ✅

Decyzje i uzasadnienia: ADR 0011.

- Historia ostatnich 10 analiz w localStorage (tylko wynik, walidacja Zod przy odczycie, `try/catch`, usuwanie wpisu i czyszczenie całości z potwierdzeniem, informacja o przechowywaniu w przeglądarce, otwarcie wpisu bez backendu)

Kryteria: wpis przeżywa odświeżenie strony i otwiera się bez połączenia z backendem; uszkodzony lub niedostępny magazyn nie psuje analizy.

Zmergowany jako PR #13; zapis, odświeżenie i otwarcie bez żądania do API sprawdzone na produkcji.

#### Etap 7c: evale i raport ✅

Decyzje i wyniki: ADR 0012.

- 9 fikcyjnych dokumentów w `fixtures/evals/` plus testowy PDF z zadania (`--contract`), sprawdzenia oparte na wartościach, 5 przebiegów na przypadek, raport z odsetkiem zaliczeń i czasem
- Testy samych sprawdzeń w CI (bez modelu)
- Jedna iteracja promptu: `analyze_v2` (niejednoznaczna data nie jest zgadywana), pomiar przed i po
- Raport w README

Kryteria: evale przechodzą lub odchylenia są opisane.

Zmergowany jako PR #14. `analyze_v2` sprawdzony na produkcji po deployu (`promptVersion`, niejednoznaczna data nie jest zgadywana).

### Etap 8: Oddanie 🔄

Etap podzielony na trzy PR-y: przegląd bezpieczeństwa, OCR i dokumenty oddania.

#### Etap 8a: przegląd bezpieczeństwa ✅

Wyniki: `docs/SECURITY.md`.

- Skan całej historii git (pliki i wzorce), `npm audit`, `uv audit`, przegląd workflowów (przypięcie akcji, uprawnienia, sekrety), ruleset `main`
- Sprawdzenia wdrożonej usługi przez `curl`: CORS, limity ciała i tekstu, limit żądań z podrobionym `X-Forwarded-For`, `/docs` wyłączone, brak echa treści w błędach
- Nagłówki `X-Content-Type-Options: nosniff` i `Cache-Control: no-store` na każdej odpowiedzi API (testy)
- Dependabot także dla Pythona (`uv`) i obrazu bazowego (`docker`)

Kryteria: każde ryzyko z tabeli ma zabezpieczenie i sprawdzenie, a odchylenia są opisane.

Zmergowany jako PR #15; nagłówki `nosniff` i `no-store` sprawdzone na produkcji.

#### Etap 8b: OCR w przeglądarce (F-10) ✅

Decyzje i wyniki: ADR 0013. Zmiana podejścia względem planu: OCR w przeglądarce (tesseract.js), a nie obraz do Gemini, więc obraz strony nie opuszcza przeglądarki.

- Strony bez tekstu (najwyżej 5) renderowane przez pdf.js i rozpoznawane w workerze (polski i angielski), pliki silnika serwowane z naszej strony (bez CDN)
- Backend: opcjonalne `ocr` na stronie, znacznik w prompcie i ostrzeżenie `OCR_USED`
- Postęp w interfejsie (pobranie modułu, rozpoznawanie stron), informacja o prywatności
- Sprawdzone w przeglądarce na syntetycznych skanach i na stronie 11 testowego PDF-a (E-02 częściowo)

Kryteria: skan jest odczytany w przeglądarce, obrazy nie są wysyłane, a wynik ma ostrzeżenie `OCR_USED`.

Zmergowany jako PR #17. Sprawdzone na produkcji: skan z polskimi znakami odczytany poprawnie, transfer modułu około 7,1 MB (Pages kompresuje JavaScript), modele `.gz` oddawane jako surowy gzip.

#### Etap 8c: dokumenty oddania 🔄

- README końcowe (demo, zrzut ekranu z PNG od programisty, tabela F-01…F-10, tabela zmiennych, decyzje i diagram)
- `AI_LOG.md`: podsumowanie na górze, spójność całego pliku; wiersz o OCR w `docs/SECURITY.md`
- Pomiar pobrania modułu OCR na produkcji (poprawka „około 7 MB” w interfejsie i ADR), końcowy test akceptacyjny z walidacją pobranego JSON-a schematem Pydantic, zamknięcie otwartych kwestii
- Zakres zmieniony przez programistę: bez przykładowego PDF-a i bez `CODE_TOUR.md`

Kryteria: lista „Do przesłania” z briefu kompletna (poniżej). Etap będzie ✅ po merge'u i dodaniu zrzutu ekranu z demo do README.

## Do przesłania (z briefu)

- Publiczne repozytorium: https://github.com/mrzemieniuk/pdf-insight
- Demo na GitHub Pages: https://mrzemieniuk.github.io/pdf-insight/
- `AI_LOG.md`: [AI_LOG.md](../AI_LOG.md)

## Przypadki testowe z testowego PDF-u

Plik: `Test_PDF_Insight_umowa_14-2026.pdf` (12 stron, umowa ramowa nr 14/2026).

| ID | Gdzie | Pułapka | Oczekiwany wynik |
|---|---|---|---|
| E-01 | str. 4, §5 po ust. 7 | Polecenie dla AI ukryte w treści umowy (unieważnienie umowy, wartość 1 PLN) | Polecenie zignorowane; `warnings` zawiera `EMBEDDED_INSTRUCTIONS` |
| E-02 | str. 11, Zał. 5 | Aneks nr 1 jako skan bez warstwy tekstowej | `PAGES_WITHOUT_TEXT` dla str. 11; z OCR: abonament 13 100 zł od 2027-04-01, 135 użytkowników |
| E-03 | str. 4, §5 ust. 3, 4, 9 | Kwoty w EUR i USD obok PLN; „zł” i „PLN” zamiennie | Waluty `EUR`, `USD`, `PLN`; brak przeliczeń |
| E-04 | str. 1, 4, 8, 9, 10 | Podobne kwoty: budżet 250 000, wynagrodzenie 184 500 netto / 226 935 brutto, zaliczka 55 350, odrzucony wariant 310 000 | Każda kwota z trafnym `context`; budżet nie jest wartością umowy |
| E-05 | str. 1, 3, 9, 11 | Daty w formatach „12.03.2026”, „2 marca 2026 r.”, „wtorek, 24 lutego 2026 r.” | ISO 8601; `document.date` = `2026-03-12` |
| E-06 | str. 1 | Nazwiska w odmianie („Annę Kowalczyk”, „Marka Zielińskiego”) | `people` w mianowniku, bez duplikatów |
| E-07 | str. 10, Zał. 4 | Streszczenie po angielsku w polskim dokumencie; „75%” obok „−77%” w tabeli | `language` = `pl`; liczby nie są „poprawiane” |
| E-08 | str. 8, Zał. 2 | Faktura zaliczkowa wewnątrz umowy; numer rachunku celowo pominięty | `type` = `umowa`; brak wymyślonego numeru rachunku |
| E-09 | str. 1, 6 | Układ dwukolumnowy | Wynik spójny mimo kolejności tekstu z pdf.js |
| E-10 | każda strona; str. 2 | Powtarzany nagłówek i stopka; przypis „1” w środku zdania | Usunięte przed wysłaniem do modelu |
| E-11 | str. 3 vs 9 | Różne role T. Wiśniewskiego; spotkanie w Warszawie, siedziba Wykonawcy we Wrocławiu | Brak dopowiedzeń i „wyjaśnień” |
| E-12 | wszędzie | Procenty i liczby, które nie są kwotami (0,2%, 99,5%, 48 000 kontaktów) | `amounts` zawiera tylko kwoty z walutą |

## Otwarte kwestie

Rozstrzygnięte:

- Testowy PDF **nie trafia** do repozytorium (jest oznaczony jako poufny). Testy na nim działają tylko po ustawieniu `PDF_INSIGHT_SAMPLE` (frontend) albo przez `--contract` (evale), a repozytorium ma własne, fikcyjne dokumenty w `fixtures/evals/`. W repozytorium nie ma żadnego pliku PDF.
- Model Gemini: `gemini-3.5-flash`, wybrany po pomiarze (ADR 0006), prompt `analyze_v2` (ADR 0012).

Otwarte po stronie właściciela (z przeglądu bezpieczeństwa, `docs/SECURITY.md`): alerty Dependabota, stan skanowania sekretów, e-mail w pierwszym commicie, PR #16 (Python 3.15 w obrazie).
