# ADR 0009: Interfejs, klient API i polityka CSP

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

Etap 6 łączy odczyt PDF (ADR 0008) z backendem i pokazuje wynik. Przeglądarka pokazuje tekst pochodzący od modelu, który przetwarzał niezaufany dokument, a aplikacja jest publiczna i działa na GitHub Pages, gdzie nie da się ustawić nagłówków HTTP.

## Decyzja

**Klient API** (`src/api/analyze.ts`) to jedyne miejsce z `fetch`. Adres tylko z `import.meta.env.VITE_API_URL`. Odpowiedź przechodzi przez Zod, zanim cokolwiek zostanie wyrenderowane; niezgodna odpowiedź to błąd `INVALID_RESPONSE`, nigdy częściowy widok. Kody błędów backendu przechodzą bez zmian, a klient dodaje trzy własne: `NETWORK_ERROR`, `CLIENT_TIMEOUT` (35 s, czyli limit Cloud Run; backend mieści się w 28 s) i `INVALID_RESPONSE`. Komunikat błędu nie cytuje treści odpowiedzi. Nieznany kod z backendu daje komunikat ogólny.

**Stany** to unia `idle | extracting | analyzing | done | error`. Błąd analizy zachowuje odczytany tekst, więc „Spróbuj ponownie” nie czyta pliku od nowa; błąd odczytu wymaga ponownego wyboru pliku. Wynik starszego pliku jest ignorowany, gdy użytkownik wybrał nowy.

**Render.** Cały tekst od modelu jest renderowany jako tekst Reacta. Bez `dangerouslySetInnerHTML` i bez markdownu. Test podaje ładunek HTML w każdym polu wyniku. Ostrzeżenia mają polskie opisy według kodu; nieznany kod pokazuje się ogólnym zdaniem, a `detail` od modelu pokazujemy jako tekst.

**CSP przez `<meta>`.** GitHub Pages nie pozwala ustawiać nagłówków, więc polityka trafia do `index.html` podczas budowania (wtyczka Vite `transformIndexHtml`) i zawiera adres API wyliczony z `VITE_API_URL`: `default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' <origin API>; base-uri 'none'; form-action 'none'`. W trybie deweloperskim polityki nie ma (HMR potrzebuje inline). Ograniczenie: `<meta>` nie obsługuje `frame-ancestors`, `report-uri` ani `sandbox`, więc ochrona przed osadzeniem w ramce nie jest możliwa na tym hostingu.

**Fail closed.** Build zatrzymuje się, gdy `VITE_API_URL` nie jest ustawione albo nie jest adresem `https://` (wyjątek: `http://localhost` i `http://127.0.0.1` do pracy lokalnej). Workflow Pages czyta wartość ze zmiennej Actions `vars.VITE_API_URL` (to nie jest sekret: adres jest publiczny).

**Dostępność.** Strefa wgrywania to prawdziwy `<input type="file">` z etykietą (klawiatura i czytnik ekranu działają bez własnego kodu), przeciąganie jest dodatkiem. Zmiany stanu w `aria-live`, fokus przenoszony na nagłówek wyniku lub błąd. Test `axe-core` w każdym stanie (nowa zależność deweloperska, przypięta dokładnie).

**Poza zakresem etapu:** historia (F-09) i długie dokumenty (F-08) to Etap 7, OCR (F-10) to Etap 8.
