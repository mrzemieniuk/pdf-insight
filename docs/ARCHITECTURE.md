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
2. **Ekstrakcja** (frontend, pdf.js). Tekst strona po stronie. Czyszczenie: powtarzalne nagłówki i stopki, numery stron, przeniesienia wyrazów, nadmiarowe białe znaki. **OCR** (frontend, tesseract.js): strony bez warstwy tekstowej (najwyżej 5) są renderowane i rozpoznawane w przeglądarce, a ich tekst idzie dalej jak każdy inny z flagą `ocr` (ADR 0013).
3. **Analiza** (backend). Walidacja żądania i limitów → jedno wywołanie Gemini (bez dzielenia na fragmenty, ADR 0010) ze schematem odpowiedzi → walidacja Pydantic → przy błędzie jedna ponowna próba → post-processing.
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
    { "number": 2, "text": "…", "ocr": true }
  ]
}
```

`ocr` jest opcjonalne (domyślnie `false`): przeglądarka ustawia je dla stron, których tekst rozpoznała z obrazu (OCR). Backend oznacza taką stronę w prompcie jako tekst rozpoznany przez OCR, który może zawierać błędy odczytu, i dodaje ostrzeżenie `OCR_USED` ze stronami. Obrazy stron nigdy nie trafiają do backendu (ADR 0013).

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
    "promptVersion": "analyze_v2",
    "processedAt": "2026-12-08T10:00:00Z",
    "durationMs": 8400,
    "chunks": 1,
    "attempts": 1
  }
}
```

Kody ostrzeżeń: `PAGES_WITHOUT_TEXT`, `OCR_USED`, `EMBEDDED_INSTRUCTIONS`, `UNVERIFIED_AMOUNT`, `UNVERIFIED_DATE`, `TEXT_TRUNCATED`, `SUMMARY_LENGTH`. Lista może rosnąć, więc kod jest napisem, a nie zamkniętym enumem: nieznany kod nie unieważnia wyniku.

Ostrzeżenie ma kształt `{ "code": "…", "pages": [4], "detail": "…" }`, gdzie `pages` i `detail` są opcjonalne. Dla `UNVERIFIED_AMOUNT` i `UNVERIFIED_DATE` `detail` zawiera sprawdzaną wartość tak, jak ją zwrócił model (np. `"1 PLN"`, `"2026-03-12"`), a `pages` jest ustawione tylko wtedy, gdy wartość występuje wyłącznie we fragmencie wskazanym jako polecenie dla AI (wtedy to strona tego fragmentu). Brak `pages` oznacza, że wartości nie ma w tekście w ogóle. Model zwraca każde takie polecenie jako numer strony i dokładny cytat; backend używa cytatu tylko do wycięcia tego fragmentu z tekstu przy sprawdzaniu (nie trafia on do wyniku ani do logów). Fragment z poleceniem nie potwierdza wartości, bo samo polecenie może zawierać fałszywą kwotę (przypadek E-01: „wartość 1 PLN”), ale reszta strony nadal je potwierdza. Jeśli cytatu nie da się znaleźć na stronie (model go sparafrazował), nic nie jest wycinane. `SUMMARY_LENGTH` mówi, że podsumowanie nie ma 3–5 zdań (liczba zdań jest ostrzeżeniem, nie błędem schematu, bo jej liczenie jest kruche: „sp. z o.o.”, „nr 14/2026”).

### Reguły schematu wyniku

Obie implementacje (Zod i Pydantic) muszą stosować te same reguły. Wspólne pliki w `fixtures/results/` pilnują zgodności.

| Pole | Reguła |
|---|---|
| `document.fileName` | tekst, 1–255 znaków |
| `document.pages` | liczba całkowita ≥ 1 |
| `document.language` | dwie małe litery (`^[a-z]{2}$`, ISO 639-1) |
| `document.type` | `faktura`, `umowa`, `oferta`, `raport` lub `inne` |
| `document.title` | tekst 1–300 znaków albo `null` |
| `document.date` | data `YYYY-MM-DD` albo `null` |
| `summary` | tekst, 1–2000 znaków |
| `keyPoints` | 3–7 tekstów, każdy 1–300 znaków |
| `entities.organizations`, `entities.people` | tablica (do 100) tekstów 1–200 znaków; może być pusta |
| `amounts[].value` | liczba skończona |
| `amounts[].currency` | trzy wielkie litery (`^[A-Z]{3}$`, ISO 4217) |
| `amounts[].context`, `dates[].context` | tekst 1–200 znaków; tablice do 200 pozycji |
| `dates[].date` | data `YYYY-MM-DD` |
| `keywords` | tablica (do 30) tekstów 1–100 znaków |
| `warnings` | tablica ostrzeżeń; domyślnie `[]`; `code` to `^[A-Z][A-Z0-9_]*$` (do 64 znaków), `pages` to liczby całkowite ≥ 1, `detail` to tekst do 300 znaków |
| `meta` | opcjonalne (brak lub `null`); `model` i `promptVersion` to niepuste teksty, `processedAt` to data i czas ISO 8601 ze strefą (`Z` lub `±HH:MM`), `durationMs` ≥ 0, `chunks` ≥ 1, `attempts` 1–2 |

Dodatkowe zasady:

- **Pola wymagane:** wszystkie pola z briefu muszą występować, także `document.title` i `document.date`. Brak informacji to wartość `null` (albo `[]`), a nie pominięcie klucza. Wyjątki: `warnings` (domyślnie `[]`) i `meta` (opcjonalne).
- **Ścisłe typy:** schematy nie konwertują typów. Liczba w cudzysłowie (`"12"`) albo kwota jako tekst (`"184500,00"`) jest błędem.
- **Data** to wyłącznie forma `YYYY-MM-DD` z istniejącym dniem kalendarza i rokiem 1000–9999. Formy takie jak `20261201`, `12.03.2026` czy `2026-W01-1` są odrzucane.
- **Nieznane pola** są ignorowane przez oba schematy (zgodność wprzód: dodanie pola nie psuje starszych klientów).
- **Nowe pola** dostają wartości domyślne albo są opcjonalne, żeby wyniki zapisane w historii przeglądarki (F-09) nadal przechodziły walidację.
- **Wynik zgodny z briefem** (bez `warnings` i `meta`) jest poprawny. Plik pobrany przez użytkownika musi przechodzić walidację zgodną z briefem.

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
| 404 | `NOT_FOUND` | nieznana ścieżka |
| 405 | `METHOD_NOT_ALLOWED` | zła metoda HTTP |
| 500 | `INTERNAL_ERROR` | nieoczekiwany błąd; odpowiedź bez szczegółów |

Odpowiedź `429` zawiera nagłówek `Retry-After` (sekundy). Każda odpowiedź ma nagłówek `X-Request-ID`. Odpowiedzi z błędem (także `413` i `429`) niosą nagłówki CORS dla dozwolonego originu, żeby przeglądarka pokazała użytkownikowi komunikat zamiast ogólnego błędu sieci.

Treść błędu: `{"error": {"code": "…", "message": "…"}}`. Frontend pokazuje komunikat po polsku na podstawie kodu.

### `GET /health`

`200 {"status": "ok"}`. Bez wywołania modelu. Ścieżka to `/health`, a nie `/healthz`: front Cloud Run przechwytuje `/healthz` i zwraca własną stronę 404, zanim żądanie trafi do aplikacji (sprawdzone na wdrożonej usłudze, `/health` dochodzi do aplikacji).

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
| `GOOGLE_CLOUD_LOCATION` | `eu` (wielo-regionalny endpoint Vertex AI, przetwarzanie w UE; do potwierdzenia pierwszym wywołaniem w Etapie 3b). `global` nie gwarantuje rezydencji danych |
| `GEMINI_MODEL` | ustalany w Etapie 3 |
| `ALLOWED_ORIGINS` | `https://mrzemieniuk.github.io` |
| `MAX_BODY_BYTES` | `3000000` |
| `MAX_TEXT_CHARS` | `400000` |
| `MAX_PAGES` | `300` |
| `RATE_LIMIT_PER_MINUTE` | `10` |

Wartości limitów są startowe; ostateczne ustalimy po pomiarach w Etapie 3.

## Deploy

- **Frontend:** GitHub Actions → lint › typecheck › test › build → `actions/deploy-pages`.
- **Backend:** GitHub Actions (po merge'u do `main`) → ruff › mypy › pytest → build obrazu → skan Trivy → Artifact Registry → Cloud Run (`europe-central2`, `max-instances=2`, publiczny dostęp przez `--no-invoker-iam-check`). Uwierzytelnienie przez Workload Identity Federation ograniczone do repozytorium `mrzemieniuk/pdf-insight` i gałęzi `main`; bez kluczy JSON w sekretach. Szczegóły: ADR 0007.
- **Infrastruktura:** jednorazowy, idempotentny skrypt `infra/setup-gcp.sh` (API, dwa konta serwisowe o minimalnych rolach, WIF, Artifact Registry, wyłączenie cache Vertex, budżet). Uruchamia go właściciel projektu, instrukcja w `infra/README.md`.
- **Koszty:** budget alert na projekcie, `max-instances` na Cloud Run, limit żądań w aplikacji. Limiter działa w pamięci jednej instancji, więc przy kilku instancjach jest przybliżony. Kluczem jest ostatni wpis nagłówka `X-Forwarded-For` (dopisany przez infrastrukturę Google); wcześniejsze wpisy dostarcza klient i są ignorowane, więc nie da się ich podrobić. Gdy nagłówka brak, kluczem jest adres połączenia. Założenie o zachowaniu nagłówka na Cloud Run sprawdzamy w Etapie 4 na wdrożonej usłudze; twardą granicę kosztów dają `max-instances` i budget alert.

## Decyzje

Szczegóły i odrzucone alternatywy: `docs/adr/`.

| ADR | Decyzja |
|---|---|
| [0001](adr/0001-backend-python-cloud-run.md) | Backend w Pythonie (FastAPI) na Cloud Run |
| [0002](adr/0002-vertex-ai-bez-klucza.md) | Gemini przez Vertex AI z uwierzytelnieniem service accountem, bez klucza API |
| [0003](adr/0003-ekstrakcja-w-przegladarce.md) | Ekstrakcja tekstu w przeglądarce (pdf.js) |
| [0004](adr/0004-schemat-w-dwoch-jezykach.md) | Schemat w Pydantic i Zod, spójność pilnowana testami kontraktowymi |
| [0005](adr/0005-obrona-przed-prompt-injection.md) | Obrona przed prompt injection |
| [0006](adr/0006-gemini-model-i-parametry.md) | Model Gemini, parametry i schemat odpowiedzi |
| [0007](adr/0007-deploy-cloud-run-wif.md) | Deploy na Cloud Run przez Workload Identity Federation |
| [0008](adr/0008-ekstrakcja-pdf-js.md) | Ekstrakcja tekstu w przeglądarce: pdf.js, czyszczenie i bezpieczeństwo |
