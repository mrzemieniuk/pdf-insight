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

Aplikacja działa pod `http://localhost:5173/pdf-insight/`. Pozostałe komendy: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run preview`.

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

`GET /healthz` działa od razu. `POST /api/analyze` waliduje żądanie, limity i wysyła tekst do Gemini. Potrzebne jest ADC (`gcloud auth application-default login`, najlepiej z `--impersonate-service-account` dla konta serwisowego z samą rolą Vertex AI User) oraz projekt z włączonym API Agent Platform (dawniej Vertex AI).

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

## Zmienne środowiskowe

Wzory: [frontend/.env.example](frontend/.env.example), [backend/.env.example](backend/.env.example).

## Znane ograniczenia

- Tekst dokumentu trafia do Gemini w Vertex AI. Google może logować prompty w celu wykrywania nadużyć (ADR 0002).
- Pozostałe ograniczenia uzupełniane w kolejnych etapach.

## Praca z AI

[AI_LOG.md](AI_LOG.md) i [CLAUDE.md](CLAUDE.md).
