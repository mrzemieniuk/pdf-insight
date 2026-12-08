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

## Znane ograniczenia

- Tekst dokumentu trafia do Gemini w Vertex AI. Google może logować prompty w celu wykrywania nadużyć (ADR 0002).
- Publiczny endpoint płaci za model (około 4 centów za analizę). Chronią go limit żądań na adres, `max-instances=2` i `concurrency=2` na Cloud Run oraz alerty budżetu. Alerty tylko powiadamiają, nie wyłączają usługi; przy trwałym ataku z wielu adresów koszt może sięgać kilkudziesięciu dolarów na godzinę (ADR 0007).
- Limit żądań działa w pamięci instancji, więc jest przybliżony.
- Odczyt tekstu z PDF działa w przeglądarce (pdf.js) i opiera się na kolejności, w jakiej plik zapisuje tekst. Gdy PDF zapisuje dwie kolumny wiersz po wierszu, a nie kolumna po kolumnie, tekst kolumn się przeplata. Czyszczenie nagłówków, stopek i przypisów to heurystyki sprawdzone na testowym dokumencie i PDF-ach generowanych w testach, nie na dowolnych układach (ADR 0008).
- Długie dokumenty (do 400 000 znaków, około 130 stron gęstego tekstu) analizuje jedno wywołanie modelu, bez dzielenia na fragmenty. Czas wywołania waha się od kilkunastu do około 25 s niezależnie od długości, więc przy złym trafie analiza kończy się błędem przekroczenia czasu. Dłuższy tekst jest odrzucany, nie obcinany po cichu (ADR 0010).
- Historia analiz (10 ostatnich) jest zapisana jawnym tekstem w `localStorage` przeglądarki i zawiera podsumowania oraz dane z dokumentów. Zostaje po zamknięciu karty, aż użytkownik ją usunie (przycisk przy każdym wpisie i „Wyczyść historię”). Nie synchronizuje się między urządzeniami (ADR 0011).
- Skany (PDF bez warstwy tekstowej) dają puste strony, które backend zgłasza ostrzeżeniem. OCR jest planowany na koniec (F-10). PDF chroniony hasłem jest odrzucany z komunikatem.
- Polityka CSP jest ustawiona przez `<meta>`, bo GitHub Pages nie pozwala na nagłówki HTTP. `<meta>` nie obsługuje `frame-ancestors`, więc strony nie da się zabezpieczyć przed osadzeniem w ramce (ADR 0009).
- Pozostałe ograniczenia uzupełniane w kolejnych etapach.

## Praca z AI

[AI_LOG.md](AI_LOG.md) i [CLAUDE.md](CLAUDE.md).
