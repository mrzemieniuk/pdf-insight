# Brief — PDF Insight

Streszczenie briefu zadania. Oryginał poza repo.

## Cel

Aplikacja webowa: wczytuje PDF, tworzy krótkie podsumowanie i zamienia treść w uporządkowane dane JSON. Publicznie dostępna na GitHub Pages.

- Stack: React + TypeScript, GitHub Pages, backend dowolny
- Termin: 24 godziny od otrzymania briefu
- Oddanie: publiczne repozytorium + działające demo + `AI_LOG.md`
- Demo musi działać min. 14 dni
- Brief zakłada, że wystarczą darmowe limity API

**Definition of Done:** osoba z zewnątrz otwiera link i bez instrukcji wgrywa własny PDF, w mniej niż 30 sekund widzi podsumowanie i dane, pobiera JSON zgodny ze schematem.

## Wymagania funkcjonalne

| ID | Priorytet | Wymaganie |
|---|---|---|
| F-01 | MUST | Wgrywanie PDF: drag & drop i wybór pliku, tylko PDF, maks. 10 MB |
| F-02 | MUST | Ekstrakcja tekstu z PDF z warstwą tekstową |
| F-03 | MUST | Podsumowanie 3–5 zdań w języku dokumentu, bez zmyślonych informacji |
| F-04 | MUST | Dane zgodne ze schematem, walidowane przed wyświetleniem |
| F-05 | MUST | Czytelne wyniki, podgląd JSON, pobranie pliku `.json` |
| F-06 | MUST | Stany: ładowanie, błąd z opcją ponowienia, stan pusty |
| F-07 | MUST | Publiczne demo pod `https://<user>.github.io/<repo>/` |
| F-08 | SHOULD | Długie dokumenty: dzielenie na fragmenty i łączenie wyników |
| F-09 | SHOULD | Historia analiz zapisana lokalnie w przeglądarce |
| F-10 | COULD | OCR dla skanów bez warstwy tekstowej |

## Schemat wyniku

Pola można dodawać, nie można ich usuwać.

```json
{
  "document": {
    "fileName": "umowa.pdf",
    "pages": 4,
    "language": "pl",
    "type": "umowa",
    "title": "Umowa serwisowa",
    "date": "2026-09-01"
  },
  "summary": "Umowa określa zasady…",
  "keyPoints": ["Okres umowy 12 mies."],
  "entities": {
    "organizations": ["Przykład sp. z o.o."],
    "people": []
  },
  "amounts": [
    { "value": 12500.00, "currency": "PLN", "context": "wynagrodzenie" }
  ],
  "dates": [
    { "date": "2026-10-01", "context": "termin płatności" }
  ],
  "keywords": ["serwis", "SLA"]
}
```

- `language`: ISO 639-1
- `type`: `faktura | umowa | oferta | raport | inne`
- `date`: ISO 8601 lub `null`
- `summary`: 3–5 zdań; `keyPoints`: 3–7 pozycji
- Brak informacji = `null` lub `[]`. Model nie zgaduje.
- Daty ISO 8601, waluty ISO 4217.
- Błędna odpowiedź AI: 1 ponowna próba, potem komunikat błędu.
- Klucze po angielsku, wartości w języku dokumentu.

## Architektura wymagana przez brief

- Frontend: React 18+ z Vite, TypeScript `strict`, GitHub Pages, deploy przez GitHub Actions
- Wywołania AI przez backend, który trzyma poświadczenia
- Walidacja odpowiedzi AI (np. Zod)
- Pułapki GitHub Pages: `base: '/<repo>/'`, routing (HashRouter lub 404.html), adres API w `VITE_API_URL`, poprawna ścieżka do workera pdf.js

## Standardy

**Kod:** TypeScript `strict` bez błędów typów; ESLint + Prettier; brak `any` i `console.log`; struktura `components/ lib/ api/`.

**Git i CI/CD:** Conventional Commits; kilka logicznych commitów; Actions: lint › build › deploy; `.env.example` w repo, `.env` nigdy.

**Bezpieczeństwo:** klucz API nigdy we frontendzie ani w historii Git; CORS ograniczony do domeny demo; limit żądań i rozmiaru pliku; treść PDF to dane, nie instrukcje; bez `dangerouslySetInnerHTML`; informacja, że plik trafia do API AI.

**UX i testy:** responsywność od 360 px; obsługa klawiaturą i czytelny kontrast; komunikaty po polsku; testy jednostkowe walidacji schematu (Vitest).

**README:** link do demo i zrzut ekranu; architektura i decyzje; uruchomienie lokalne i zmienne środowiskowe; znane ograniczenia.

**AI_LOG.md:** użyte narzędzia, 3–5 kluczowych promptów, gdzie AI się pomyliło i jak to poprawiono. Autor musi rozumieć każdą linijkę kodu.

## Do przesłania

- Link do publicznego repozytorium
- Link do demo na GitHub Pages
- Plik `AI_LOG.md` w repozytorium

## Ocena

| Kryterium | Waga |
|---|---|
| Działanie punktów MUST | 35% |
| Jakość wyników AI | 20% |
| Jakość kodu i architektura | 15% |
| Bezpieczeństwo | 15% |
| UX/UI | 10% |
| README i AI_LOG.md | 5% |

**Dyskwalifikacja:** klucz API w kodzie frontendu lub w historii repozytorium; brak działającego demo po 24 godzinach; kod, którego autor nie potrafi wyjaśnić.
