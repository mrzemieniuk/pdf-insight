# Przegląd bezpieczeństwa

Wynik przeglądu z 2026-12-08 (Etap 8a), wykonanego na kodzie z `main` po PR #14 i na wdrożonej usłudze. Dla każdego ryzyka: co je ogranicza, jak to sprawdziłem i co wyszło. Tam, gdzie nie mogłem sprawdzić (brak dostępu do GCP i ustawień repozytorium), piszę to wprost.

## Model zagrożeń

- Publiczne, anonimowe API, które płaci za wywołania modelu (około 4 centów za analizę).
- Niezaufane wejście: plik PDF jest parsowany w przeglądarce, a jego tekst trafia do modelu.
- Dane użytkownika: tekst dokumentu trafia do usługi AI (Vertex AI) i może być w niej logowany (ADR 0002).
- Statyczny frontend na GitHub Pages: bez nagłówków HTTP pod naszą kontrolą.
- Repozytorium jest publiczne, a klucz w kodzie lub historii dyskwalifikuje (brief).

## Sprawdzenia

| # | Ryzyko | Zabezpieczenie | Jak sprawdzone | Wynik |
|---|---|---|---|---|
| S-01 | Sekrety w repozytorium i historii | Brak klucza API: backend używa konta usługi (ADC). Identyfikatory GCP tylko w sekretach GitHub. `gitleaks` w CI na pełnej historii | Skan wszystkich 94 commitów z wszystkich gałęzi 15 wzorcami (klucze Google i GitHub, klucze prywatne, konta usługi, numery projektu i rozliczeń, tokeny) oraz nazw plików (`.env`, `.pem`, `.pdf`, poświadczenia). Zbudowany `dist` bez kluczy | 0 trafień. Jedna uwaga: S-13 |
| S-02 | Nadużycia i koszt | Limit 10 żądań na minutę na adres, `max-instances=2`, `concurrency=2`, limity ciała (3 MB), znaków (400 000) i stron, alerty budżetu | `curl` na wdrożoną usługę: ciało 3,1 MB daje 413, tekst 450 000 znaków daje 413, 15 żądań z różnymi podrobionymi `X-Forwarded-For` kończy się 429 od piątego (wcześniejsze żądania liczyły się do tego samego limitu), z nagłówkiem `Retry-After` | Zgodnie z założeniem. Zob. S-14 |
| S-03 | CORS | Tylko origin dema, bez znaku wieloznacznego | Preflight z originu dema: 200 i `access-control-allow-origin`. Preflight z obcego originu: 400 bez nagłówka CORS. `POST` z obcego originu: odpowiedź bez `access-control-allow-origin` | Zgodnie z założeniem |
| S-04 | Prompt injection | Tekst dokumentu tylko w turze użytkownika, między znacznikami z losowym tokenem; polecenia ignorowane i zgłaszane w `warnings` (ADR 0005) | Evale (ADR 0012): polecenie w komórce tabeli zgłoszone i niewykonane 5/5, a w testowym PDF-ie E-01 5/5 (kwota „1 PLN” nie trafia do wyniku). Testy backendu | Zgodnie z założeniem. Próba jest mała (5 przebiegów) |
| S-05 | Złośliwy PDF w przeglądarce | `pdf.js` tylko do `getDocument` i `getTextContent`, bez przeglądarki dokumentów, warstwy adnotacji i skryptów PDF (ADR 0008, CVE-2026-16633); wersja przypięta dokładnie | Test, który zawodzi po dodaniu `PDFViewer`, `AnnotationLayer`, `PDFScriptingManager` lub `enableScripting` (sprawdzony próbą). `npm audit`: 0 podatności | Zgodnie z założeniem |
| S-06 | XSS z tekstu modelu lub dokumentu | Render tylko jako tekst Reacta, CSP `script-src 'self'` bez `unsafe-inline` i `unsafe-eval` (ADR 0009) | Zero wystąpień `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, `document.write` w kodzie frontendu. Testy z ładunkiem HTML w każdym polu wyniku i w historii | Zgodnie z założeniem. Ograniczenie: S-11 |
| S-07 | Wycieki treści w logach i błędach | Logi tylko z metadanymi; błędy z kodami bez treści żądania | Testy z markerem w ciele żądania (nie ma go w logach ani odpowiedzi). `curl`: niepoprawne ciało z markerem, odpowiedź go nie zawiera | Zgodnie z założeniem |
| S-08 | Uwierzytelnienie do GCP | Konto uruchomieniowe z jedną rolą (`roles/aiplatform.user`), Workload Identity Federation ograniczone do tego repozytorium (po numerze) i gałęzi `main`, bez kluczy | Przeczytany `infra/setup-gcp.sh` i workflow; działanie potwierdzone przez udane deploye | Nie sprawdzałem ustawień w GCP (Claude nie ma dostępu) |
| S-09 | Łańcuch dostaw | Wszystkie akcje GitHub przypięte po pełnym SHA (po przejęciu tagów Trivy w marcu 2026), `Dependabot` dla akcji, npm, Pythona i obrazu bazowego (dodane w tym PR-ze), skan obrazu Trivy przed push | Sprawdzone `grep`: 0 akcji bez przypięcia, brak `pull_request_target`, sekrety GCP tylko w deployu po merge'u, uprawnienia `contents: read`. `npm audit`: 0 podatności, `uv audit`: 0 znanych podatności w 58 pakietach | Przed tym PR-em Dependabot nie obejmował Pythona ani obrazu |
| S-10 | Zmiany na `main` | Ruleset `Protect main`: wymagany PR, wymagane sprawdzenia (Frontend, Backend, Secret scan, GitGuardian), blokada usunięcia i wymuszonego push, bez wyjątków | Odczytany przez API (tylko odczyt) | Aktywny |
| S-11 | Nagłówki HTTP | API: `X-Content-Type-Options: nosniff` i `Cache-Control: no-store` na każdej odpowiedzi (dodane w tym PR-ze, wcześniej ich nie było). Pages: CSP w `<meta>` | `curl` przed zmianą: oba nagłówki brakowały. Testy po zmianie (200, 400, 404, 405, 413, 422, 429, 500; testy zawodzą bez nagłówków) | GitHub Pages nie wysyła `X-Frame-Options` ani CSP, a `<meta>` nie obsługuje `frame-ancestors`, więc osadzenia w ramce nie da się zablokować na tym hostingu. Pages wysyła HSTS |
| S-12 | Prywatność | Informacja w stanie pustym o wysyłce tekstu do AI, historia tylko w przeglądarce z informacją i czyszczeniem (ADR 0011) | Testy i sprawdzenie w przeglądarce | Zgodnie z założeniem |
| S-15 | OCR w przeglądarce: nowa zależność z wasm i workerem | Tylko `tesseract.js`, rdzeń i dane języków przypięte dokładnie (jedna grupa Dependabota), pliki z naszej strony, nie z CDN; adnotacje wyłączone przy renderowaniu; obraz strony nigdy nie jest wysyłany (ADR 0013) | `npm audit`: 0 podatności po dodaniu. Testy pilnują braku adresów zewnętrznych i `fetch`, `toDataURL`, `toBlob` w kodzie OCR. W przeglądarce: konsola bez błędów i naruszeń CSP. Na produkcji pliki OCR pochodzą z tej samej domeny (GitHub Pages), nie z CDN | Worker nie podlega CSP z `<meta>` (podlega nagłówkom odpowiedzi, a Pages ich nie wysyła), więc jedyną ochroną jest przypięcie wersji i audyt zależności. Biblioteka ma skrypt `postinstall`, którego npm nie uruchamia |

## Odchylenia i rzeczy dla właściciela repozytorium

- **S-13: e-mail w historii.** Pierwszy commit (`623dcd2`, „Initial commit”, w `main`) ma jako autora i committera służbowy adres e-mail. Pozostałe commity używają adresu `noreply` GitHuba (jeden pochodzi od Dependabota). To nie jest sekret, ale to dane osobowe w publicznej historii. Usunięcie wymagałoby przepisania historii z wymuszonym push, czego zasady projektu zabraniają, więc zostaje do Twojej decyzji.
- **Alerty Dependabota są wyłączone** w ustawieniach repozytorium (API zwraca 403 „Dependabot alerts are disabled”). Aktualizacje wersji działają (`dependabot.yml`), ale alerty o podatnościach nie. Do włączenia w Settings, Advanced Security. Nie mam uprawnień, żeby to zrobić ani odczytać ustawień skanowania sekretów (`security_and_analysis` jest puste dla mojego tokenu), więc **skanowanie sekretów i ochronę push warto sprawdzić ręcznie**.
- **S-14: API jest publiczne z założenia.** CORS nie jest uwierzytelnieniem: każdy może wołać backend bezpośrednio `curl`-em. Koszt ogranicza limit żądań (w pamięci instancji, więc przybliżony), `max-instances=2` i `concurrency=2`. Alerty budżetu tylko powiadamiają, nie wyłączają usługi (README, ADR 0007). Przy trwałym ataku z wielu adresów koszt może sięgać kilkudziesięciu dolarów na godzinę.
- **Niesprawdzone:** role i ustawienia w GCP (brak dostępu), retencja logów po stronie Vertex AI, zachowanie przy prawdziwie pełnym `localStorage`, czytnik ekranu.

## Jak powtórzyć sprawdzenia

```bash
# Frontend i backend
cd frontend && npm audit
cd backend && uv audit

# Historia git: pliki, które nie powinny się w niej znaleźć
git rev-list --objects --all | grep -i -E '\.env$|\.pem$|\.key$|credentials|\.pdf$'

# Wdrożona usługa (nagłówki, CORS, dokumentacja wyłączona)
curl -i https://<adres-usługi>/health
curl -i -X OPTIONS https://<adres-usługi>/api/analyze -H 'Origin: https://evil.example' \
  -H 'Access-Control-Request-Method: POST'
curl -s -o /dev/null -w '%{http_code}\n' https://<adres-usługi>/docs
```
