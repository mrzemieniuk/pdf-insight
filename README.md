# PDF Insight

Aplikacja webowa, która wczytuje PDF, tworzy krótkie podsumowanie i zamienia treść w uporządkowane dane JSON.

**Demo:** https://mrzemieniuk.github.io/pdf-insight/

> Status: w trakcie realizacji. Plan i postęp: [docs/PLAN.md](docs/PLAN.md).

## Jak to działa

1. Wgrywasz PDF (do 10 MB).
2. Przeglądarka wyciąga tekst ze stron. Sam plik PDF zostaje w przeglądarce; do AI trafia wyciągnięty tekst.
3. Tekst trafia do backendu na Cloud Run, który prosi Gemini (Vertex AI) o podsumowanie i dane w ustalonym schemacie.
4. Wynik jest sprawdzany względem schematu i tekstu źródłowego, a potem wyświetlany. Możesz pobrać JSON.

## Architektura

Szczegóły: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Decyzje: [docs/adr/](docs/adr/).

- Frontend: React, Vite, TypeScript, pdf.js, Zod. GitHub Pages.
- Backend: Python, FastAPI, Pydantic, Google Gen AI SDK. Cloud Run.
- Model: Gemini przez Vertex AI, uwierzytelnienie kontem usługi. W projekcie nie ma klucza API.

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

Wzory: [frontend/.env.example](frontend/.env.example), [backend/.env.example](backend/.env.example).

`VITE_API_URL` (frontend) to adres backendu. Na produkcji to zmienna repozytorium GitHub Actions (nie sekret, adres jest publiczny), czytana przy budowaniu strony. Build kończy się błędem, gdy jej brakuje albo nie jest adresem `https://` (poza `localhost`), a ta sama wartość trafia do polityki CSP strony (ADR 0009).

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
- **OCR skanów (F-10) działa w przeglądarce** (tesseract.js, polski i angielski; obrazy stron nie opuszczają przeglądarki, do AI trafia tylko rozpoznany tekst). Ograniczenia: do 5 stron bez tekstu na dokument (reszta zostaje pominięta z ostrzeżeniem), pierwszy skan pobiera około 10 MB, czas zależy od urządzenia, próby tylko na syntetycznych skanach, a pisma ręcznego i słabych zdjęć nie należy się spodziewać. Strony przeczytane z obrazu dostają w wyniku ostrzeżenie `OCR_USED`, bo liczby i daty z nich mogą zawierać błędy rozpoznania (ADR 0013). PDF chroniony hasłem jest odrzucany z komunikatem.
- Polityka CSP jest ustawiona przez `<meta>`, bo GitHub Pages nie pozwala na nagłówki HTTP. `<meta>` nie obsługuje `frame-ancestors`, więc strony nie da się zabezpieczyć przed osadzeniem w ramce (ADR 0009).
- Pozostałe ograniczenia uzupełniane w kolejnych etapach.

## Praca z AI

[AI_LOG.md](AI_LOG.md) i [CLAUDE.md](CLAUDE.md).
