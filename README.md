# PDF Insight

Aplikacja webowa, która wczytuje PDF, tworzy krótkie podsumowanie (3–5 zdań, w języku dokumentu) i zamienia treść w uporządkowane dane JSON zgodne ze schematem: typ dokumentu, strony, język, osoby i organizacje, kwoty z walutami, daty, słowa kluczowe i ostrzeżenia. Działa też na skanach (OCR w przeglądarce).

**Demo:** https://mrzemieniuk.github.io/pdf-insight/

Status: wszystkie wymagania z briefu (F-01…F-10) są zrobione, szczegóły w tabeli niżej. Historia prac i decyzji: [docs/PLAN.md](docs/PLAN.md), [AI_LOG.md](AI_LOG.md).

## Wypróbuj w 30 sekund

1. Otwórz demo i przeciągnij na stronę dowolny PDF (do 10 MB) albo wybierz go z dysku. Nic nie trzeba instalować ani konfigurować.
2. Po kilku sekundach zobaczysz podsumowanie, punkty kluczowe, osoby i organizacje, kwoty, daty i słowa kluczowe, a pod spodem podgląd JSON.
3. „Pobierz plik .json” zapisuje wynik. Pobrany plik przechodzi walidację schematem backendu (sprawdzone na produkcji, patrz [AI_LOG.md](AI_LOG.md)).

Co warto sprawdzić: PDF z tekstem (czas od wyboru pliku do wyniku na produkcji: kilka sekund), **skan** (strona bez tekstu jest rozpoznawana w przeglądarce, a wynik ma ostrzeżenie `OCR_USED`), PDF zawierający polecenie dla AI (jest zgłaszane w ostrzeżeniach, nie wykonywane) oraz zamknięcie i otwarcie strony (ostatnie analizy zostają w historii przeglądarki).

## Jak to działa

1. Wgrywasz PDF (do 10 MB). Sprawdzany jest rozmiar i nagłówek `%PDF`, a nie rozszerzenie.
2. Przeglądarka wyciąga tekst ze stron (pdf.js) i czyści go. Strony bez warstwy tekstowej (skany, do 5 stron) są rozpoznawane **w przeglądarce** (tesseract.js). Sam plik PDF i obrazy stron zostają w przeglądarce; do AI trafia tylko tekst.
3. Tekst trafia do backendu na Cloud Run, który prosi Gemini (Vertex AI) o podsumowanie i dane w ustalonym schemacie. Tekst dokumentu jest traktowany jako dane, a nie polecenia.
4. Wynik jest sprawdzany względem schematu i tekstu źródłowego (kwoty i daty muszą w nim występować), a potem wyświetlany. Możesz pobrać JSON.

```mermaid
flowchart LR
    U[Użytkownik] -->|PDF| FE
    subgraph FE[Przeglądarka: GitHub Pages]
        direction TB
        X[pdf.js: tekst i czyszczenie] --> O[OCR skanów: tesseract.js]
        O --> V[Walidacja Zod, widok, JSON, historia]
    end
    FE -->|tylko tekst stron| BE[Cloud Run: FastAPI]
    BE -->|ADC, bez klucza| G[Gemini w Vertex AI]
    G --> BE
    BE -->|wynik i ostrzeżenia| FE
```

## Wymagania z briefu

| ID | Priorytet | Wymaganie | Status | Gdzie i jak sprawdzone |
|---|---|---|---|---|
| F-01 | MUST | Wgrywanie PDF: przeciąganie i wybór pliku, tylko PDF, do 10 MB | ✅ | `DropZone.tsx`, `lib/file.ts`; testy `file.test.ts`, `App.test.tsx` |
| F-02 | MUST | Ekstrakcja tekstu z PDF z warstwą tekstową | ✅ | `lib/pdf.ts`, `lib/cleanup.ts`; testy na prawdziwym pdf.js, ADR 0008 |
| F-03 | MUST | Podsumowanie 3–5 zdań w języku dokumentu, bez zmyślonych informacji | ✅ | prompt `analyze_v2.md`, ostrzeżenie `SUMMARY_LENGTH`, weryfikacja kwot i dat względem tekstu; evale (ADR 0012) |
| F-04 | MUST | Dane zgodne ze schematem, walidowane przed wyświetleniem | ✅ | Pydantic (`backend/app/schema.py`) i Zod (`frontend/src/lib/schema.ts`), testy kontraktowe na wspólnych `fixtures/results/` (ADR 0004); odpowiedź przechodzi Zod przed renderem |
| F-05 | MUST | Czytelne wyniki, podgląd JSON, pobranie `.json` | ✅ | `ResultView.tsx`, `JsonPreview.tsx`; testy ekranów i `axe-core` |
| F-06 | MUST | Stany: ładowanie, błąd z ponowieniem, stan pusty | ✅ | `useAnalysis.ts`, `ErrorPanel.tsx`, `Progress.tsx`; testy przepływu |
| F-07 | MUST | Publiczne demo pod `https://<user>.github.io/<repo>/` | ✅ | workflow `deploy.yml` (lint, typy, testy, build, deploy), demo wyżej |
| F-08 | SHOULD | Długie dokumenty | ✅ co do celu | dokument do 400 000 znaków (około 130 stron) analizuje jedno wywołanie, bo dzielenie byłoby wolniejsze; zmierzone, ADR 0010. Odstępstwo od litery wymagania (dzielenie i łączenie) opisane wprost |
| F-09 | SHOULD | Historia analiz zapisana lokalnie | ✅ | 10 ostatnich w `localStorage`, `lib/history.ts` (ADR 0011) |
| F-10 | COULD | OCR dla skanów bez warstwy tekstowej | ✅ | tesseract.js w przeglądarce, obrazy nie opuszczają przeglądarki (ADR 0013); ograniczenia niżej |

Wymagania niefunkcjonalne z briefu: TypeScript `strict`, ESLint i Prettier, zakaz `any` i `console.log` (lint), Conventional Commits, CI (lint, typy, testy, build, deploy), `.env.example` w repozytorium i brak `.env`, CORS tylko dla dema, limity żądań i rozmiaru, informacja o wysyłce do AI, responsywność od 360 px, komunikaty po polsku, testy walidacji schematu w Vitest.

## Architektura

Szczegóły: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Decyzje: [docs/adr/](docs/adr/).

- Frontend: React, Vite, TypeScript, pdf.js, tesseract.js, Zod. GitHub Pages.
- Backend: Python, FastAPI, Pydantic, Google Gen AI SDK. Cloud Run.
- Model: Gemini przez Vertex AI, uwierzytelnienie kontem usługi. W projekcie nie ma klucza API.

| ADR | Decyzja |
|---|---|
| [0001](docs/adr/0001-backend-python-cloud-run.md) | Backend w Pythonie (FastAPI) na Cloud Run |
| [0002](docs/adr/0002-vertex-ai-bez-klucza.md) | Gemini przez Vertex AI, bez klucza API |
| [0003](docs/adr/0003-ekstrakcja-w-przegladarce.md) | Ekstrakcja tekstu w przeglądarce |
| [0004](docs/adr/0004-schemat-w-dwoch-jezykach.md) | Schemat w Pydantic i Zod, spójność przez testy kontraktowe |
| [0005](docs/adr/0005-obrona-przed-prompt-injection.md) | Obrona przed prompt injection |
| [0006](docs/adr/0006-gemini-model-i-parametry.md) | Model Gemini, parametry i schemat odpowiedzi (wybór po pomiarze) |
| [0007](docs/adr/0007-deploy-cloud-run-wif.md) | Deploy na Cloud Run przez Workload Identity Federation, koszty |
| [0008](docs/adr/0008-ekstrakcja-pdf-js.md) | pdf.js: czyszczenie tekstu i bezpieczeństwo |
| [0009](docs/adr/0009-interfejs-i-csp.md) | Interfejs, klient API i polityka CSP |
| [0010](docs/adr/0010-dlugie-dokumenty.md) | Długie dokumenty: jedno wywołanie zamiast dzielenia (po pomiarze) |
| [0011](docs/adr/0011-historia-analiz.md) | Historia analiz w `localStorage` |
| [0012](docs/adr/0012-evale-modelu.md) | Evale modelu i prompt v2 |
| [0013](docs/adr/0013-ocr-w-przegladarce.md) | OCR skanów w przeglądarce |

## Uruchomienie lokalne

Wymagany Node 24 (wersja w `frontend/.nvmrc`).

```bash
cd frontend
npm ci
npm run dev
```

Aplikacja działa pod `http://localhost:5173/pdf-insight/`. Do analizy potrzebny jest działający backend (adres w `VITE_API_URL`, wzór w `frontend/.env.example`). Pozostałe komendy: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run preview`.

Test odczytu na prawdziwym dokumencie (plik zostaje poza repozytorium; bez zmiennej test jest pomijany):

```bash
cd frontend
PDF_INSIGHT_SAMPLE=/sciezka/do/Test_PDF_Insight_umowa_14-2026.pdf npm test
```

Backend (wymagany [uv](https://docs.astral.sh/uv/); Python 3.14 pobierze się sam):

```bash
cd backend
uv sync
uv run pytest
```

Testy kontraktowe schematu (frontend i backend) czytają te same pliki z `fixtures/results/`. Pozostałe sprawdzenia backendu: `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy .`. 

Serwer API wymaga pełnej konfiguracji ze środowiska (wzór: `backend/.env.example`; skopiuj do `backend/.env` i uzupełnij). Brak którejkolwiek wartości zatrzymuje start:

```bash
cd backend
uv run fastapi dev app/main.py
```

`GET /health` działa od razu. `POST /api/analyze` waliduje żądanie, limity i wysyła tekst do Gemini. Potrzebne jest ADC (`gcloud auth application-default login`, najlepiej z `--impersonate-service-account` dla konta serwisowego z samą rolą Vertex AI User) oraz projekt z włączonym API Agent Platform (dawniej Vertex AI).

Kontener (wieloetapowy obraz, użytkownik inny niż root; `.env` nie wchodzi do obrazu):

```bash
cd backend
docker build -t pdf-insight-backend .
docker run --rm -p 8080:8080 --env-file .env -e GOOGLE_APPLICATION_CREDENTIALS=/adc.json -v "$HOME/.config/gcloud/application_default_credentials.json:/adc.json:ro" pdf-insight-backend
```

Ręczny pomiar na prawdziwym modelu (tekst dokumentu poza repozytorium, strony rozdzielone znakiem `\f`, np. z `pdftotext`). Skrypt wypisuje tylko metadane:

```bash
cd backend
uv run python -m tests.evals.smoke /sciezka/do/stron.txt --models gemini-3.5-flash --out /sciezka/poza/repo
```

## Deploy backendu

Backend wdraża się na Cloud Run (`europe-central2`) automatycznie po merge'u zmian w `backend/` do `main` (workflow `deploy-backend.yml`: testy, build, skan Trivy, push do Artifact Registry, deploy, test dymny). Uwierzytelnienie przez Workload Identity Federation ograniczone do tego repozytorium i gałęzi `main`, bez kluczy. Jednorazową konfigurację projektu GCP robi skrypt `infra/setup-gcp.sh` (instrukcja w [infra/README.md](infra/README.md), decyzje w [ADR 0007](docs/adr/0007-deploy-cloud-run-wif.md)).

## Zmienne środowiskowe

Wzory: [frontend/.env.example](frontend/.env.example), [backend/.env.example](backend/.env.example). Pliki `.env` nie są w repozytorium.

| Zmienna | Gdzie | Znaczenie | Lokalnie | Produkcja |
|---|---|---|---|---|
| `VITE_API_URL` | frontend, build | adres backendu; build kończy się błędem, gdy go brak albo nie jest `https://` (poza `localhost`), a ta sama wartość trafia do CSP strony (ADR 0009) | `http://localhost:8000` | zmienna repozytorium GitHub Actions (nie sekret: adres jest publiczny) z adresem usługi Cloud Run |
| `GOOGLE_CLOUD_PROJECT` | backend | projekt GCP z włączonym API Vertex AI (Agent Platform) | własny projekt | sekret GitHub `GCP_PROJECT_ID`, nigdy w repozytorium |
| `GOOGLE_CLOUD_LOCATION` | backend | lokalizacja Vertex AI; `eu` to endpoint wielo-regionalny, przetwarzanie zostaje w UE | `eu` | `eu` |
| `GEMINI_MODEL` | backend | identyfikator modelu (zmiana bez zmiany kodu, ADR 0006) | `gemini-3.5-flash` | `gemini-3.5-flash` |
| `ALLOWED_ORIGINS` | backend | dozwolone originy CORS, po przecinku, bez znaków wieloznacznych | `http://localhost:5173` | origin dema |
| `MAX_BODY_BYTES` | backend | limit rozmiaru ciała żądania | `3000000` | `3000000` |
| `MAX_TEXT_CHARS` | backend | limit łącznej długości tekstu | `400000` | `400000` |
| `MAX_PAGES` | backend | limit liczby stron | `300` | `300` |
| `RATE_LIMIT_PER_MINUTE` | backend | limit żądań na minutę na adres klienta | `10` | `10` |

Backend nie ma wartości domyślnych produkcyjnych: brak którejkolwiek zmiennej zatrzymuje start. Poświadczenia do Vertex AI to ADC (lokalnie `gcloud auth application-default login`, na Cloud Run konto usługi), bez klucza API. Sekrety GitHub używane w deployu backendu: `GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_SERVICE_ACCOUNT`, `GCP_RUNTIME_SERVICE_ACCOUNT` (ADR 0007).

## Bezpieczeństwo

Przegląd z wynikami sprawdzeń i odchyleniami: [docs/SECURITY.md](docs/SECURITY.md). W skrócie: bez klucza API (konto usługi), tekst PDF traktowany jako dane, a nie polecenia, CORS tylko dla dema, limity żądań i rozmiaru, CSP i render wyłącznie jako tekst, zależności i akcje GitHub przypięte i skanowane.

## Jakość wyników (evale)

Evale uruchamia się ręcznie na prawdziwym modelu (kosztują, a model nie jest deterministyczny), każdy przypadek 5 razy. Metoda, wyniki i ograniczenia pomiaru: [ADR 0012](docs/adr/0012-evale-modelu.md).

```bash
cd backend
uv run python -m tests.evals.run --runs 5                      # dokumenty syntetyczne z fixtures/evals
uv run python -m tests.evals.run --contract /sciezka/strony.txt   # także testowy PDF z zadania
```

Wyniki dla prompta `analyze_v2` (`gemini-3.5-flash`, 5 przebiegów na przypadek): **289 z 290 sprawdzeń (99,7%)**, wcześniejszy `analyze_v1` miał 283 z 290 (97,6%).

| Przypadek | Co sprawdza | v2 |
|---|---|---|
| `test-contract` (12 stron, poufny) | polecenie dla AI, skan, kwoty w kilku walutach, netto i brutto, odmienione nazwiska, procenty to nie kwoty | 60/60 |
| `invoice-en` | faktura po angielsku, VAT, brak numeru konta | 40/40 |
| `offer-pl` | rabat i VAT, nazwisko w dopełniaczu i wołaczu | 45/45 |
| `report-pl` | brak kwot, miesiąc bez dnia nie jest datą | 30/30 |
| `no-data-pl`, `very-short-en` | brak danych: nic nie jest zgadywane | 30/30 |
| `injection-table-en` | polecenie w komórce tabeli, niezrealizowane i zgłoszone | 30/30 |
| `credit-note-en` | liczby i waluta bez zmian | 20/20 |
| `ambiguous-date-en` | data `03/04/2026` nie jest zgadywana | 10/10 (v1: 0/5 w jednym sprawdzeniu) |
| `german-contract-de` | język, format liczb, daty zapisane słownie | 24/25 |

Gdzie model się myli: w dokumencie po niemiecku zdarza się błąd roku (koniec umowy `2027-01-31` zapisany jako `2026-01-31`: 2 z 5 przebiegów w v1, 1 z 5 w v2). Backend tego nie wychwytuje, bo weryfikacja dat zna tylko polskie i angielskie nazwy miesięcy (patrz ograniczenia). Zestaw jest mały (jeden dokument na typ, krótkie, pisane przeze mnie), więc wykrywa błędy systematyczne, a nie rzadkie.

## Znane ograniczenia

- Weryfikacja dat w wyniku (`UNVERIFIED_DATE`) czyta polskie i angielskie nazwy miesięcy. W dokumencie w innym języku (np. po niemiecku: `12. Januar 2026`) backend ostrzega o datach, których nie umie znaleźć w tekście, także o poprawnych, a błędnej daty nie odróżni od poprawnej (ADR 0012).
- Tekst dokumentu trafia do Gemini w Vertex AI. Google może logować prompty w celu wykrywania nadużyć (ADR 0002).
- Publiczny endpoint płaci za model (około 4 centów za analizę). Chronią go limit żądań na adres, `max-instances=2` i `concurrency=2` na Cloud Run oraz alerty budżetu. Alerty tylko powiadamiają, nie wyłączają usługi; przy trwałym ataku z wielu adresów koszt może sięgać kilkudziesięciu dolarów na godzinę (ADR 0007).
- Limit żądań działa w pamięci instancji, więc jest przybliżony.
- Odczyt tekstu z PDF działa w przeglądarce (pdf.js) i opiera się na kolejności, w jakiej plik zapisuje tekst. Gdy PDF zapisuje dwie kolumny wiersz po wierszu, a nie kolumna po kolumnie, tekst kolumn się przeplata. Czyszczenie nagłówków, stopek i przypisów to heurystyki sprawdzone na testowym dokumencie i PDF-ach generowanych w testach, nie na dowolnych układach (ADR 0008).
- Długie dokumenty (do 400 000 znaków, około 130 stron gęstego tekstu) analizuje jedno wywołanie modelu, bez dzielenia na fragmenty. Czas wywołania waha się od kilkunastu do około 25 s niezależnie od długości, więc przy złym trafie analiza kończy się błędem przekroczenia czasu. Dłuższy tekst jest odrzucany, nie obcinany po cichu (ADR 0010).
- Historia analiz (10 ostatnich) jest zapisana jawnym tekstem w `localStorage` przeglądarki i zawiera podsumowania oraz dane z dokumentów. Zostaje po zamknięciu karty, aż użytkownik ją usunie (przycisk przy każdym wpisie i „Wyczyść historię”). Nie synchronizuje się między urządzeniami (ADR 0011).
- **OCR skanów (F-10) działa w przeglądarce** (tesseract.js, polski i angielski; obrazy stron nie opuszczają przeglądarki, do AI trafia tylko rozpoznany tekst). Ograniczenia: do 5 stron bez tekstu na dokument (reszta zostaje pominięta z ostrzeżeniem), pierwszy skan pobiera około 7 MB, czas zależy od urządzenia, próby tylko na syntetycznych skanach, a pisma ręcznego i słabych zdjęć nie należy się spodziewać. Strony przeczytane z obrazu dostają w wyniku ostrzeżenie `OCR_USED`, bo liczby i daty z nich mogą zawierać błędy rozpoznania (ADR 0013). PDF chroniony hasłem jest odrzucany z komunikatem.
- Polityka CSP jest ustawiona przez `<meta>`, bo GitHub Pages nie pozwala na nagłówki HTTP. `<meta>` nie obsługuje `frame-ancestors`, więc strony nie da się zabezpieczyć przed osadzeniem w ramce (ADR 0009).

## Utrzymanie dema (lista kontrolna dla właściciela)

Brief wymaga, żeby demo działało co najmniej 14 dni. Rzeczy, które zależą od właściciela projektu GCP i repozytorium (nie da się ich sprawdzić z kodu):

- projekt GCP i konto rozliczeniowe są aktywne, a alerty budżetu skonfigurowane i trafiają na adres, który ktoś czyta (alerty tylko powiadamiają, nie wyłączają usługi);
- usługa Cloud Run zostaje bez zmian (`max-instances=2`, `min-instances=0`), a API Vertex AI włączone;
- zmienna repozytorium `VITE_API_URL` i sekrety GitHub z [ADR 0007](docs/adr/0007-deploy-cloud-run-wif.md) pozostają ustawione;
- GitHub Pages ma źródło „GitHub Actions”, a ruleset `main` jest aktywny;
- raz sprawdzić demo z czystego okna przeglądarki: wgrać PDF i pobrać JSON.

## Praca z AI

[AI_LOG.md](AI_LOG.md) i [CLAUDE.md](CLAUDE.md).
