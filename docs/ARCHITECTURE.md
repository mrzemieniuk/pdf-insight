# Architektura

## Przegląd

```mermaid
flowchart LR
    U[Użytkownik] -->|PDF| FE
    subgraph GH[GitHub Pages]
      FE[React SPA<br/>pdf.js, Zod]
    end
    subgraph GCP[Google Cloud]
      BE[FastAPI<br/>Cloud Run, europe-central2]
      SA([Service account<br/>roles/aiplatform.user])
      VX[Vertex AI<br/>Gemini]
    end
    FE -->|POST /api/analyze<br/>tekst stron, JSON| BE
    BE -.->|ADC, bez klucza| SA
    BE -->|structured output| VX
    BE -->|wynik + warnings| FE
```

Plik PDF nie opuszcza przeglądarki. Do backendu trafia tylko tekst stron.

## Przepływ

1. **Wgranie** (frontend). Drag & drop lub wybór pliku. Sprawdzenie rozmiaru (≤ 10 MB) i nagłówka `%PDF` w pierwszym 1 KB (`file.slice`, bez czytania całego pliku). Nagłówek rozstrzyga; MIME i rozszerzenie `.pdf` to tylko podpowiedź, bo przy drag & drop MIME bywa pusty.
2. **Ekstrakcja** (frontend, pdf.js). Tekst strona po stronie. Czyszczenie: powtarzalne nagłówki i stopki, numery stron, przeniesienia wyrazów, nadmiarowe białe znaki.
3. **Analiza** (backend). Walidacja żądania i limitów → podział na fragmenty, jeśli tekst jest długi → wywołanie Gemini ze schematem odpowiedzi → walidacja Pydantic → przy błędzie jedna ponowna próba → post-processing.
4. **Post-processing** (backend, deterministyczny). Kwoty i daty z wyniku muszą występować w tekście źródłowym; kody ISO; liczba zdań i punktów. Niezgodności trafiają do `warnings`, wartości nie są po cichu zmieniane.
5. **Wynik** (frontend). Walidacja Zod → widok, podgląd JSON, pobranie `.json`, zapis w historii (localStorage).

## Kontrakt API

### `POST /api/analyze`

Żądanie:

```json
{
  "fileName": "umowa.pdf",
  "pages": [
    { "number": 1, "text": "…" },
    { "number": 2, "text": "" }
  ]
}
```

Odpowiedź `200`: wynik zgodny ze schematem z `docs/BRIEF.md` plus pola dodatkowe:

```json
{
  "document": { "…": "…" },
  "summary": "…",
  "keyPoints": [],
  "entities": { "organizations": [], "people": [] },
  "amounts": [],
  "dates": [],
  "keywords": [],
  "warnings": [
    { "code": "PAGES_WITHOUT_TEXT", "pages": [11] },
    { "code": "EMBEDDED_INSTRUCTIONS", "pages": [4] }
  ],
  "meta": {
    "model": "…",
    "promptVersion": "analyze_v1",
    "processedAt": "2026-12-08T10:00:00Z",
    "durationMs": 8400,
    "chunks": 1,
    "attempts": 1
  }
}
```

Kody ostrzeżeń: `PAGES_WITHOUT_TEXT`, `EMBEDDED_INSTRUCTIONS`, `UNVERIFIED_AMOUNT`, `UNVERIFIED_DATE`, `TEXT_TRUNCATED`. Lista może rosnąć. Ostrzeżenia o wartościach (`UNVERIFIED_AMOUNT`, `UNVERIFIED_DATE`) niosą dodatkowo sprawdzaną wartość i strony; dokładny kształt ustalamy w Etapie 2 razem ze schematem.

Błędy:

| HTTP | Kod | Kiedy |
|---|---|---|
| 400 | `INVALID_REQUEST` | błędny JSON lub pola (błędy walidacji FastAPI, domyślnie 422, są mapowane na ten kod) |
| 413 | `PAYLOAD_TOO_LARGE` | przekroczony limit body, tekstu lub stron |
| 422 | `NO_TEXT` | żadna strona nie ma tekstu |
| 429 | `RATE_LIMITED` | przekroczony limit żądań |
| 502 | `AI_INVALID_RESPONSE` | odpowiedź modelu niezgodna ze schematem po ponownej próbie |
| 503 | `AI_UNAVAILABLE` | błąd lub limit po stronie Vertex AI |
| 504 | `AI_TIMEOUT` | przekroczony budżet czasu |

Treść błędu: `{"error": {"code": "…", "message": "…"}}`. Frontend pokazuje komunikat po polsku na podstawie kodu.

### `GET /healthz`

`200 {"status": "ok"}`. Bez wywołania modelu.

## Granice zaufania

| Granica | Co sprawdzamy |
|---|---|
| Plik od użytkownika → frontend | typ, rozmiar; parsowanie w pdf.js (worker, poza głównym wątkiem) |
| Frontend → backend | CORS (tylko domena demo), limity rozmiaru i liczby żądań, walidacja Pydantic. CORS nie jest uwierzytelnieniem: endpoint jest publiczny, więc chronią go limity i `max-instances`. |
| Tekst dokumentu → model | tekst to dane: osobna tura, unikalne ograniczniki, instrukcja systemowa mówi wprost, że polecenia z dokumentu się ignoruje |
| Model → backend | schemat odpowiedzi + walidacja Pydantic + sprawdzenie wartości względem tekstu źródłowego |
| Backend → frontend | walidacja Zod przed renderem; render wyłącznie jako tekst |

## Konfiguracja

Frontend (zmienne build-time, Vite):

| Zmienna | Przykład |
|---|---|
| `VITE_API_URL` | `https://pdf-insight-api-xxxx.europe-central2.run.app` |

Backend (zmienne środowiskowe Cloud Run):

| Zmienna | Przykład |
|---|---|
| `GOOGLE_CLOUD_PROJECT` | ID projektu GCP (sekret GitHub Actions, nie w repo) |
| `GOOGLE_CLOUD_LOCATION` | `global` lub region UE; ustalany w Etapie 3 razem z modelem (`global` nie gwarantuje rezydencji danych) |
| `GOOGLE_GENAI_USE_VERTEXAI` | `true` |
| `GEMINI_MODEL` | ustalany w Etapie 3 |
| `ALLOWED_ORIGINS` | `https://mrzemieniuk.github.io` |
| `MAX_BODY_BYTES` | `3000000` |
| `MAX_TEXT_CHARS` | `400000` |
| `MAX_PAGES` | `300` |
| `RATE_LIMIT_PER_MINUTE` | `10` |

Wartości limitów są startowe; ostateczne ustalimy po pomiarach w Etapie 3.

## Deploy

- **Frontend:** GitHub Actions → lint › typecheck › test › build → `actions/deploy-pages`.
- **Backend:** GitHub Actions → ruff › mypy › pytest → build obrazu → Artifact Registry → Cloud Run. Uwierzytelnienie przez Workload Identity Federation ograniczone do repozytorium `mrzemieniuk/pdf-insight`; bez kluczy JSON w sekretach.
- **Infrastruktura:** jednorazowy skrypt `infra/setup-gcp.sh` (API, service accounty, WIF, Artifact Registry, budżet). Uruchamia go właściciel projektu.
- **Koszty:** budget alert na projekcie, `max-instances` na Cloud Run, limit żądań w aplikacji. Limiter działa w pamięci jednej instancji, więc przy kilku instancjach jest przybliżony; twardą granicę kosztów dają `max-instances` i budget alert.

## Decyzje

Szczegóły i odrzucone alternatywy: `docs/adr/`.

| ADR | Decyzja |
|---|---|
| [0001](adr/0001-backend-python-cloud-run.md) | Backend w Pythonie (FastAPI) na Cloud Run |
| [0002](adr/0002-vertex-ai-bez-klucza.md) | Gemini przez Vertex AI z uwierzytelnieniem service accountem, bez klucza API |
| [0003](adr/0003-ekstrakcja-w-przegladarce.md) | Ekstrakcja tekstu w przeglądarce (pdf.js) |
| [0004](adr/0004-schemat-w-dwoch-jezykach.md) | Schemat w Pydantic i Zod, spójność pilnowana testami kontraktowymi |
| [0005](adr/0005-obrona-przed-prompt-injection.md) | Obrona przed prompt injection |
