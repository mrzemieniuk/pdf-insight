# AI_LOG

Jak powstawał ten projekt i jaką rolę grało w nim AI.

## Podsumowanie

- **Podział ról.** Claude Code napisał kod, testy, dokumentację i opisy PR-ów. Programista zatwierdzał zakres każdego etapu przed pracą, robił code review i merge na GitHubie, ustawiał repozytorium i GCP oraz podejmował decyzje, które zmieniły kierunek (backend na GCP zamiast Cloudflare Worker, Vertex AI bez klucza, OCR w przeglądarce zamiast obrazów do Gemini, odrzucenie przykładowego PDF-a i przewodnika po kodzie w ostatnim etapie).
- **Liczby.** 9 etapów (0–8, część podzielona na a, b, c), 16 PR-ów etapów i poprawek (z tym, plus dwa od Dependabota), 13 ADR-ów, 27 pomyłek AI zapisanych w tabeli niżej, testy: backend 496, frontend 275 (plus 6 pominiętych bez poufnego PDF-a), evale na prawdziwym modelu 289 z 290 sprawdzeń (ADR 0012).
- **Co zadziałało.** Etapy z bramką akceptacji i opisem „jak sprawdzono” w każdym PR-ze. Mierzenie przed budowaniem: pomiar czasu pokazał, że dzielenie długich dokumentów na fragmenty byłoby wolniejsze od jednego wywołania (ADR 0010), a lektura pakietów OCR wychwyciła złą wersję rdzenia i brakujące zbudowanie przed wdrożeniem (ADR 0013). Czytanie wyników, nie samych liczb: „0/5” w evalu okazało się błędem mojego testu. Sprawdzanie na produkcji i w prawdziwej przeglądarce zamiast zakładania (ścieżka `/healthz` zarezerwowana przez Cloud Run, CSP i WebAssembly).
- **Co poszło źle.** Najwięcej pomyłek AI było na początku (kolejność commitów, zależności między dokumentami) i przy zewnętrznych API, których zachowania zakładałem z pamięci (tabela niżej). Po pierwszym etapie każdy commit jest weryfikowany osobno w czystym worktree.
- **Końcowy test akceptacyjny na produkcji** (2026-12-08, czysty stan przeglądarki, Definition of Done z briefu): PDF z tekstem od wyboru pliku do wyniku w 4,5 s, skan (OCR w przeglądarce) w 6,0 s, pobrane pliki `.json` identyczne z podglądem i przechodzące walidację schematem backendu (`AnalysisResult.model_validate_json`). Moduł OCR to około 7 MB transferu (pobrał się w około 1,4 s na łączu, z którego mierzyłem).
- **Czego nie sprawdziłem** (szczegóły w `docs/SECURITY.md` i ADR-ach): ustawienia w GCP (brak dostępu), prawdziwe zdjęcia i skany (próby tylko syntetyczne), słabe urządzenia, czytnik ekranu, drugi model, jakość podsumowań poza sprawdzaniem wartości.

## Narzędzia

- **Claude Code (Anthropic)** w aplikacji desktopowej Claude (zakładka Code), model Claude Sonnet 5.5. Agent działa bezpośrednio w lokalnym repozytorium: czyta i edytuje pliki, uruchamia lint, typy i testy, robi commity i otwiera PR-y. Planowanie, dokumentacja, kod, testy, przegląd wyników.
- **Mechanizmy Claude Code użyte w projekcie:** pliki `CLAUDE.md` (główny, `frontend/`, `backend/`) jako stała instrukcja, skille `/verify` i `/close-stage` w `.claude/skills/`, uprawnienia i zakazy w `.claude/settings.json`.
- **Gemini przez Vertex AI**: model w samej aplikacji (analiza dokumentów).

## Sposób pracy

Praca w etapach z bramką akceptacji (opis w `CLAUDE.md`). Decyzje, review, akceptacja i merge należą do programisty. Claude przygotowuje i wykonuje pracę w uzgodnionym zakresie.

| Krok | Claude | Programista |
|---|---|---|
| 1. Zakres etapu | proponuje zakres | akceptuje, zmienia lub odrzuca |
| 2. Realizacja | pracuje na branchu `stage/<n>-<nazwa>`, uruchamia lint, typy i testy | odpowiada na pytania, podejmuje decyzje |
| 3. Pull request | commituje, pushuje branch etapu, otwiera PR z opisem i sposobem weryfikacji | — |
| 4. Code review | poprawia uwagi w nowych commitach i odpowiada w wątkach | robi review na GitHubie, zgłasza uwagi |
| 5. Merge | — | zatwierdza PR i robi merge do `main` |
| Uprawnienia | nie pushuje do `main`, nie merguje, nie zmienia ustawień repo ani GCP | ustawia repo (Pages, ochrona `main`, zmienne i sekrety), uruchamia skrypty infrastruktury |

Kontekst dla AI jest w repozytorium, nie w mojej głowie: `CLAUDE.md` (zasady i workflow), `docs/BRIEF.md` (wymagania), `docs/PLAN.md` (etapy i status), `docs/adr/` (decyzje). Każda nowa sesja zaczyna od tych plików.

Twarde reguły z `CLAUDE.md` są też egzekwowane narzędziami (ESLint, mypy, testy w CI, `.claude/settings.json`), bo instrukcje dla modelu to kontekst, a nie gwarancja.

## Kluczowe prompty

1. **Start.** Brief i testowy PDF w załącznikach: „Na początek przygotujmy plan działania.” Efekt: plan etapów i lista pułapek w testowym PDF-ie.
2. **Zmiana architektury.** „zrobiłbym backend na GCP w Python” Efekt: odejście od pierwszej propozycji Claude (Cloudflare Worker + darmowy Gemini API) na rzecz Cloud Run i Vertex AI bez klucza API (ADR 0001, 0002).
3. **Workflow.** Dwa prompty, które razem ustaliły sposób pracy: „przed każdym etapem ustalamy, co będziesz robił, ja to akceptuję, a po twoim zrobieniu, ja to sprawdzam i akceptuję commit i jedziemy następny przebieg” oraz „czy lepszym byłoby gdybyś to ty pushował, a ja robił code review na GitHub”. Efekt: etapy z bramką akceptacji; Claude pushuje tylko branche `stage/*` i otwiera PR-y, a review, akceptacja i merge do `main` zostają po stronie programisty (sekcja Workflow w `CLAUDE.md`, tabela wyżej).
4. **Kolejność ma być logiczna.** „no ale zeby brief summary bylo przed architecture decision i przed stworzeniem folderow? mate, kolejnosc na wszystko musi byc logiczna”. Efekt: przebudowa historii commitów Etapu 0 i zasada, że każdy commit przechodzi lint, typy i testy sam, w czystym worktree (od tej pory sprawdzam tak każdy commit każdego PR-a).
5. **Zmiana podejścia do OCR.** Na moją propozycję OCR przez obraz strony wysyłany do Gemini odpowiedź brzmiała po prostu „OCR w przeglądarce”. Efekt: ADR 0013, obrazy stron nie opuszczają przeglądarki, backend dostał tylko opcjonalną flagę `ocr`, a cała weryfikacja kwot i dat działa na tekście z OCR bez zmian.

## Gdzie AI się pomyliło i jak to poprawiłem

| Etap | Co poszło źle | Jak wykryłem | Poprawka |
|---|---|---|---|
| 0 | ADR 0001 podawał, że Python 3.14 ma status bugfix do 2030-10 | Przegląd stage-0 z porównaniem do devguide.python.org i PEP 745 | Bugfix do 2027-10, bezpieczeństwo i koniec życia 2030-10 |
| 0 | Skill `/verify` skanował sekrety tylko przez `git diff`, więc pomijał nowe pliki i zacommitowane zmiany | Przegląd stage-0 przed pierwszym commitem | Skan obejmuje `git diff HEAD`, pliki nieśledzone i `git diff main...HEAD`; gitleaks w CI od Etapu 1 |
| 0 | Walidacja uploadu wymagała MIME `application/pdf`, który przy drag & drop bywa pusty | Przegląd stage-0 | Rozstrzyga nagłówek `%PDF` w pierwszym 1 KB, MIME i rozszerzenie to tylko podpowiedź |
| 2 | Pierwsza wersja schematu Zod liczyła długość tekstu w jednostkach UTF-16, a Pydantic w punktach kodowych | Analiza różnic JavaScriptu i Pythona przy pisaniu schematu, potem fixture z emoji | Zod liczy punkty kodowe; fixture `boundary-values.json` pilnuje zgodności |
| 3a | Limit rozmiaru body zwracał 400 zamiast 413 dla strumienia bez `Content-Length`: FastAPI zamienia każdy wyjątek z odczytu body na 400 | Test z body wysyłanym w kawałkach | Limit rzuca wyjątek HTTP, który FastAPI przepuszcza, a handler mapuje go na `PAYLOAD_TOO_LARGE` |
| 3a | Commit z ustawieniami zawierał `conftest.py` importujący fabrykę z późniejszego commita, więc nie przechodził sam | Uruchomienie każdego commita w czystym worktree | Pomocnik `make_settings` wydzielony do `tests/support.py`, `conftest.py` w commicie z fabryką |
| 3b | Serializacja odpowiedzi dopisywała `"detail": null` do ostrzeżeń bez szczegółów, a schemat Zod w tym polu null odrzuca, więc frontend odrzuciłby poprawną odpowiedź | Test porównujący odpowiedź API z fixture | `response_model_exclude_unset`, test odpowiedzi równej fixture co do znaku |
| 3b | ADR 0005 zakładał, że porównanie z tekstem wyłapie podrzuconą kwotę „1 PLN”, ale polecenie samo ją zawiera | Test jednostkowy z tekstem polecenia | Fragment z poleceniem nie potwierdza wartości; ADR 0005 poprawiony |
| 3b | Pierwsza poprawka wykluczała ze sprawdzania całą stronę z poleceniem, co dało 12 fałszywych ostrzeżeń dla prawdziwych kwot z tej samej strony | Pierwsze wywołanie prawdziwego modelu | Model zwraca dokładny cytat polecenia, a backend wycina tylko ten fragment |
| 3b | Brak limitu wyjścia: modele wypisywały 23 do 58 kwot i 28 do 40 dat, `gemini-3.5-flash` potrzebował 18,9 s, a `gemini-3.8-flash` zwrócił błąd 504 | Pomiar trzech modeli | `maxItems` w schemacie, wskazówki w prompcie i zakaz dat budowanych z samego miesiąca; czasy spadły do 7–18 s |
| 3b | Odczyt liczb nie obsługiwał końca wiersza w środku liczby (`295⏎200,00`), więc prawdziwa kwota dostawała ostrzeżenie | Wynik prawdziwego modelu | Znak nowej linii jako separator tysięcy w rozpoznawaniu liczb |
| 4 | Tryb `--dry-run` skryptu GCP nie pokazywał poleceń z przekierowaniem `>/dev/null` (nadawanie ról), bo wydruk polecenia szedł na ten sam strumień | Przegląd wydruku trybu `--dry-run`: brakowało kilku poleceń | Wydruk polecenia na stderr; CI sprawdza, że plan zawiera kluczowe role i warunek WIF |
| 4 | Pierwszy deploy po merge'u zatrzymał skan Trivy: 7 podatności Debiana (`openssl`, `libzstd1`) i 5 z bibliotek wbudowanych w `pip` z obrazu bazowego, wszystkie z dostępną poprawką. W PR zapisałem ten wynik jako „niesprawdzony” | Pierwszy przebieg `Deploy backend` po merge'u | `apt-get upgrade` i usunięcie `pip` w obrazie uruchomieniowym; lokalny skan Trivy tym samym progiem: 0 znalezisk |
| 4 | Zakładałem, że `GET /healthz` zadziała na Cloud Run. Front Google przechwytuje tę ścieżkę i zwraca własną stronę 404 w HTML, zanim żądanie trafi do aplikacji | Test dymny pierwszego deployu, który przeszedł skan, a potem `curl` na publiczny adres (inne ścieżki odpowiadały naszym JSON-em) | Punkt kontrolny pod `/health`; dokumentacja, testy i workflow zaktualizowane |
| 5 | W ADR 0008 napisałem, że skrypty w PDF wyłącza parametr `enableScripting: false` w `getDocument` (CVE-2026-16633). To opcja warstwy adnotacji i przeglądarki dokumentów, nie `getDocument` | Czytanie typów pakietu `pdfjs-dist` przed napisaniem kodu | ADR poprawiony: nie używamy przeglądarki dokumentów, a test zawodzi, gdy w kodzie pojawi się `PDFViewer`, `AnnotationLayer`, `PDFScriptingManager` lub `enableScripting` |
| 5 | Próg rozpoznawania znacznika przypisu (poniżej 80% wielkości tekstu) przyjąłem z założenia. W testowym dokumencie znacznik ma 83% (8,0 pt przy 9,6 pt), więc nie był usuwany | Test na prawdziwym dokumencie (`PDF_INSIGHT_SAMPLE`); testy na PDF-ach generowanych przeszły | Próg 90% (nadal wymagane uniesienie i przyleganie do słowa), test z liczbami z dokumentu |
| 5 | Narzędzie do zapisu plików zamieniało `\u00ad`, `\u2028` i podobne sekwencje na niewidoczne znaki wprost w kodzie, co psuło wyrażenie regularne | Błąd parsowania przy lincie | Znaki specjalne zapisane jako jawne escape'y, a w testach przez `String.fromCharCode` |
| 6 | Commit klienta API zrobiłem mimo błędu lintu: `npm run lint \| tail && git commit` zwraca kod wyjścia `tail`, więc potok ukrył porażkę | Przeczytałem wynik lintu po commicie | `fixup` i `rebase --autosquash` przed publikacją, a sprawdzanie kodu wyjścia bez potoku |
| 6 | Napisałem niedokończony test „ignoruje wynik pliku, który nie jest już wybrany”: po wyborze pliku interfejs ukrywa strefę wgrywania, więc taka sytuacja nie występuje w tym ekranie | Przegląd własnego testu przed commitem | Test usunięty. Ochrona przed starym wynikiem została w hooku (`generation`), ale nie udaję, że ekran ją testuje |
| 7a | W propozycji etapu oszacowałem, że map → reduce zmieści się w około 18 s (10 s fragmenty plus 8 s łączenie), czyli że dzielenie pomoże przy długich dokumentach. Pomiar pokazał, że szacunek pomijał rozrzut: pojedyncze wywołanie ma 11–25 s niezależnie od długości wejścia, a dwa etapy po sobie z takim ogonem są wolniejsze od jednego | Pomiar na prawdziwym modelu przed implementacją (11 wywołań na 11–132 stronach) | Zostaje jedno wywołanie, limit pojedynczego wywołania 27 s zamiast 24 s, a F-08 spełnione co do celu, nie co do litery (ADR 0010) |
| 7c | Eval „brak tytułu” dla dokumentu bez danych dał 0/5, ale model miał rację: pierwsza linia mojego dokumentu testowego była nagłówkiem, czyli tytułem. Zły wzorzec odpowiedzi był w teście, nie w modelu | Przeczytałem wyniki przebiegów zamiast poprzestać na liczbie (tytuł identyczny we wszystkich 5) | Nagłówek usunięty z dokumentu, przypadek powtórzony: 5/5 |
| 7c | Zakładałem, że backend zweryfikuje daty w dokumencie po niemiecku, więc „dobry wynik” w teście zawierał je jako potwierdzone | Własny test: wartości z dobrego wyniku są wyszukiwane w tekście matcherami backendu, a niemieckie `12. Januar 2026` się nie znalazło | Sprawdzenie „wartości znalezione w tekście” usunięte z tego przypadku, luka opisana w ADR 0012 i README (backend zna tylko polskie i angielskie miesiące) |
| 8a | Moje wcześniejsze skany przed commitami sprawdzały treść zmian (`git diff`), ale nie metadane commitów. Służbowy adres e-mail w autorze pierwszego commita wyszedł dopiero przy skanie całej historii | Skan wszystkich 94 commitów, w tym nagłówków `git log` | Zgłoszone w `docs/SECURITY.md` (S-13) do decyzji właściciela, bo usunięcie wymaga przepisania historii; skan historii jest teraz częścią przeglądu |
| 8b | Przypiąłem `tesseract.js-core@6.1.2`, bo tak wskazuje tag `latest` w npm, a `tesseract.js` 7.0.0 wymaga rdzenia `^7.0.0`. npm zainstalował drugą, zagnieżdżoną kopię 7.0.0, więc w `package.json` była niezgodna wersja | Przeczytałem listę `node_modules` i zależności biblioteki zamiast zakładać, że przypięcie wystarczy | Rdzeń przypięty do 7.0.0, nagłówek ADR 0013 opisuje tę pułapkę |
| 8b | Plan kopiowania plików OCR zakładał dwa zbudowania rdzenia („SIMD” i zwykłe, jak w dokumentacji `docs/local-installation.md`). Kod `getCore.js` wersji 7 wybiera też trzecie, `relaxedsimd`, więc na nowszych przeglądarkach silnik by się nie załadował | Przeczytałem kod wyboru rdzenia w zainstalowanym pakiecie, nie tylko dokumentację | Kopiowane są trzy zbudowania, a test sprawdza ich listę i istnienie plików |
| 8b | Zakładałem, że WebAssembly wymaga zmiany CSP (`'wasm-unsafe-eval'`) | Sprawdziłem w przeglądarce na buildzie z CSP w `<meta>`: OCR działa bez zmian, bo worker nie podlega polityce z dokumentu | CSP bez zmian, powód i konsekwencja (worker nie jest ograniczony naszą CSP) opisane w ADR 0013 i `docs/SECURITY.md` |
| 8c | Rozmiar pobrania OCR („około 10 MB”) podałem w ADR i w interfejsie z rozmiarów plików w pakietach, a nie z transferu | Pomiar na wdrożonej stronie: GitHub Pages kompresuje JavaScript, więc transfer to około 7,1 MB | Poprawione w interfejsie, ADR 0013 i README, z opisem różnicy |

## Dziennik etapów

### Etap 0: Fundamenty (2026-12-08)

- Claude przeczytał brief i testowy PDF, łącznie ze stroną 11 (skan), i wypisał pułapki z numerami stron. Lista trafiła do `docs/PLAN.md` jako przypadki E-01…E-12.
- Decyzje: backend Python na Cloud Run, Gemini przez Vertex AI z ADC, ekstrakcja w przeglądarce, schemat w Pydantic i Zod z testami kontraktowymi, wielowarstwowa obrona przed prompt injection.
- Claude sprawdził w oficjalnej dokumentacji: limity i cennik Cloud Run, uwierzytelnianie Vertex AI przez ADC, warunki przetwarzania danych w Vertex AI, Workload Identity Federation dla GitHub Actions, ładowanie zagnieżdżonych `CLAUDE.md` i składnię uprawnień w `.claude/settings.json`. Źródła są w ADR-ach.
- Wersje sprawdzone w rejestrach npm i PyPI (2026-12-08): React 19.3, Vite 8, Zod 4, Python 3.14. Najnowszy TypeScript to 7.0, ale typescript-eslint deklaruje wsparcie tylko dla TS < 6.1, więc zostajemy przy TS 6.0.
- Przegląd całości przed pierwszym commitem (zgodność z briefem i testowym PDF-em, wersje w rejestrach, spójność dokumentów, uprawnienia) wykrył poprawki z tabeli powyżej oraz: odstępstwo od „darmowych limitów API” zapisane w ADR 0002, otwartą kwestię lokalizacji Vertex AI, ujednolicenie „sekret” zamiast „zmienna” dla identyfikatorów GCP, zaostrzone uprawnienia w `.claude/settings.json`.
- Dostęp Claude Code do GitHuba: `gh` i `git` przez HTTPS, zalogowane przeze mnie (`gh auth login`) fine-grained personal access tokenem ograniczonym do tego repozytorium (Contents i Pull requests, odczyt i zapis, krótka ważność). Token jest w pęku kluczy macOS, a Claude go nie widzi ani nie przetwarza. Wybrałem HTTPS, bo token nie działa z kluczem SSH. Zasady zapisane w `CLAUDE.md` (sekcja GitHub access). Token nie ogranicza gałęzi, więc zakaz pushu do `main` wymaga ochrony gałęzi po stronie GitHuba.

### Etap 1: Szkielet frontendu i deploy na Pages (2026-12-08)

- Szkielet Vite 8 + React 19.3 + TypeScript 6.0 `strict` z `base: '/pdf-insight/'`. Po buildzie sprawdziłem w `dist/index.html`, że skrypt, style i favicon mają prefiks `/pdf-insight/`.
- Oficjalny szablon `create-vite` generuje dziś projekt z TypeScript 7 i oxlint. To kłóci się z decyzjami z Etapu 0 (TS 6.0 przez `typescript-eslint`, ESLint wymagany przez brief), więc szkielet napisałem ręcznie na wzór szablonu i przypiąłem TS do `~6.0.3`.
- ESLint 10 (flat config, `typescript-eslint` z regułami typowanymi) i Prettier. Że reguły naprawdę działają, sprawdziłem plikiem testowym z `any`, `console.log` i `dangerouslySetInnerHTML`: wszystkie trzy dały błąd (plik usunięty).
- Vitest z jsdom i jeden test dymny, bo `vitest run` bez testów kończy się błędem.
- Workflow: `ci.yml` (job `Frontend`: lint › typecheck › test › build), `secret-scan.yml` (job `Secret scan`, gitleaks na pełnej historii checkoutu) i `deploy.yml` (te same kroki, potem Pages). Wersje akcji z rejestru wydań: checkout v7, setup-node v7, upload-pages-artifact v5, deploy-pages v5, gitleaks-action v3. Uprawnienia `pages: write` i `id-token: write` oraz środowisko `github-pages` według README `actions/deploy-pages`. gitleaks-action nie wymaga licencji na koncie osobistym (README akcji).
- Sprawdzone lokalnie: lint, typecheck, test, build. Niesprawdzone do czasu PR-a: działanie workflow na GitHubie i deploy na Pages.
- Wynik: CI zielone na PR, deploy sprawdzony na produkcji (HTTP 200 dla strony, JS, CSS i favicony pod `/pdf-insight/`).

### Etap 2: Schemat i testy kontraktowe (2026-12-08)

- Plan i `ARCHITECTURE.md` sprzeczały się w sprawie liczby zdań podsumowania (odrzucenie w schemacie kontra ostrzeżenie). Liczenie zdań identycznie w Pythonie i TypeScripcie jest kruche („sp. z o.o.”, „nr 14/2026”), więc schemat wymusza tylko to, co jednoznaczne, a liczba zdań zostaje ostrzeżeniem `SUMMARY_LENGTH` w Etapie 3. Zmiana opisana w `docs/PLAN.md`.
- Reguły pól spisane w `docs/ARCHITECTURE.md` przed kodem; oba schematy je realizują.
- Przykład z briefu ma jeden punkt w `keyPoints`, co przeczy regule 3–7 z tego samego briefu. Traktuję go jako ilustrację: fixture `brief-shape-no-warnings-no-meta.json` ma ten sam kształt z trzema punktami.
- Różnice JavaScript i Python, które musiały zniknąć, żeby oba schematy zachowywały się tak samo: Pydantic domyślnie konwertuje typy (`"12"` na `12`), więc modele są w trybie `strict`; `\d` w Pythonie obejmuje cyfry Unicode, a `$` dopuszcza końcowy znak nowej linii, więc wyrażenia używają `[0-9]` i `fullmatch` (testy z cyframi arabskimi i `\n`); długość tekstu liczona w punktach kodowych w obu językach.
- Fixtures generowane skryptem z jednej bazy: 6 poprawnych i 52 błędne pliki, każdy błędny różni się od pełnego wyniku dokładnie jednym defektem (sprawdziłem, że żaden nie jest identyczny z bazą). Oba zestawy czytają te same katalogi: Vitest 88 testów, pytest 89.
- `astral-sh/setup-uv` nie ma tagu głównej wersji, więc job `Backend` przypina akcję do SHA wydania v10.4.2 (zalecenie z README akcji).
- Wynik: CI zielone na PR (w tym nowy job `Backend`), `Backend` dodany do wymaganych sprawdzeń w rulesecie.

### Etap 3a: Powłoka API (2026-12-08)

- Przed zakresem sprawdziłem w oficjalnej dokumentacji Vertex AI: modele Gemini 2.5 są wycofane od 2026-10-20, więc odpadają; kandydaci to `gemini-3.5-flash-lite`, `gemini-3.5-flash` i `gemini-3.8-flash`. Endpoint wielo-regionalny `eu` trzyma przetwarzanie w UE, a `global` tego nie gwarantuje. Modele Gemini 3 używają `thinking_level` zamiast `thinking_budget`. Gemini przyjmuje tylko podzbiór JSON Schema. Klient `google-genai` 3.8.0 przyjmuje `enterprise=True` (`vertexai` to starsza nazwa). Źródła w ADR 0002.
- Etap 3 podzieliłem na 3a (API bez modelu, bez GCP) i 3b (Gemini). Decyzje zapisane w `docs/PLAN.md`, `docs/ARCHITECTURE.md` i ADR 0002 przed kodem.
- Powłoka: FastAPI z fabryką `create_app(settings, analyzer)`, konfiguracja wymagana w całości (brak wartości zatrzymuje start, sprawdzone na prawdziwym imporcie), middleware napisane jako czysty ASGI (limit body także dla strumienia, rate limit przed odczytem body, identyfikator żądania, logi bez treści), CORS na zewnątrz, żeby odpowiedzi z błędem miały nagłówki. Dokumentacja OpenAPI wyłączona. Błędy walidacji nie odsyłają treści żądania (test z markerem w body i w logach). Wartości z użytkownika w logach są zapisywane w formie z escapowaniem (test próby sfałszowania wpisu przez ścieżkę).
- Klucz rate limitu to ostatni wpis `X-Forwarded-For`. To założenie wynika z dokumentacji load balancera Google (klient i adres load balancera dopisywane na końcu), a nie z dokumentacji Cloud Run, więc sprawdzimy je na wdrożonej usłudze w Etapie 4.
- Sprawdzone: 187 testów pytest, ruff, mypy `strict`, każdy commit osobno w czystym worktree oraz prawdziwy serwer uvicorn (preflight CORS, oddzielny 413 dla body w kawałkach, `/docs` zwraca 404, brak konfiguracji zatrzymuje start). Do testów klienta zamiast `httpx` użyłem `httpx2`, bo Starlette 1.10 oznacza `httpx` jako przestarzały.
- Niesprawdzone: zachowanie `X-Forwarded-For` na Cloud Run i dostępność modelu na endpoincie `eu` (Etap 3b).

### Etap 3b: Analiza Gemini (2026-12-08)

- Konfiguracja GCP zrobiłem sam z instrukcji Claude'a: ADC jako podszywanie się pod konto serwisowe z jedną rolą (`roles/aiplatform.user`), włączone Agent Platform API (nazwa w konsoli zmieniła się z „Vertex AI API”; identyfikator usługi został `aiplatform.googleapis.com`, co potwierdziło polecenie `gcloud services list`). Claude nie ma dostępu do `gcloud` ani do moich poświadczeń; klasyfikator uprawnień zablokował też próby odczytu `.env` i metadanych ADC, a Claude ich nie obchodził.
- Klient Gemini tworzony jawnie z `enterprise=True`, projektem i lokalizacją `eu` (nie z przełącznika w środowisku). Parametry według dokumentacji Gemini 3: `thinking_level=LOW`, temperatura domyślna, `max_output_tokens` z zapasem, schemat napisany ręcznie z pól obsługiwanych przez Gemini. Źródła w ADR 0006.
- Prompt w pliku `analyze_v1.md`: instrukcja systemowa bez tekstu dokumentu, tekst w turze użytkownika między markerami z losowym tokenem na żądanie (nowy token, jeśli trafi się w dokumencie), test kolejności pól zgodnej ze schematem.
- Analizator: jedna ponowna próba z listą błędów w prompcie (bez cytowania dokumentu), budżet czasu 28 s, pojedyncze wywołanie najwyżej 24 s, ponowna próba tylko przy co najmniej 12 s zapasu. Błędy modelu mapowane na 502, 503 i 504, w logach tylko metadane.
- Post-processing: kwoty i daty porównywane z tekstem (polskie i angielskie formaty liczb i dat), liczba zdań podsumowania jako ostrzeżenie, strony bez tekstu, fragmenty z poleceniami dla AI.
- Prawdziwy pomiar (tekst testowego PDF-a wyciągnięty `pdftotext` do katalogu poza repozytorium): wszystkie trzy modele trafiają we wszystkie pułapki, a o wyborze zadecydowały jakość wyboru treści i czas. Wybrany `gemini-3.5-flash` (12–14 s, około 4 centów na analizę). Tabela i uzasadnienie w ADR 0006. Test od końca do końca przez prawdziwy serwer HTTP: 200 w 13,9 s.
- Dockerfile wieloetapowy: zbudowany lokalnie, uruchomiony z atrapą pliku poświadczeń (`/healthz` 200, `/docs` 404, użytkownik `uid=10001`, brak `tests/` i `.env` w obrazie, start bez konfiguracji zatrzymuje się).
- Niesprawdzone: zachowanie `X-Forwarded-For` na Cloud Run i opóźnienie zimnego startu (Etap 4); jakość na dokumentach innych niż testowy (Etap 7).

### Etap 4: Infrastruktura GCP i deploy (2026-12-08)

- Zanim cokolwiek napisałem, sprawdziłem w dokumentacji: dostęp publiczny (`--no-invoker-iam-check` zamiast `allUsers`, bo organizacja może blokować `allUsers`), wyłączanie cache Vertex (`cacheConfig`), wymóg warunku atrybutu w WIF i flagi `gcloud run deploy` i `gcloud billing budgets create`. Źródła w ADR 0007.
- W repozytorium Trivy znalazłem krytyczną poradę z marca 2026: atakujący przepisali 76 z 77 tagów `trivy-action` na kod kradnący poświadczenia. Skutek: wszystkie akcje zewnętrzne w workflow są teraz przypięte po pełnym SHA, `trivy-action` w wydaniu niezmiennym v0.36.0 (sprawdzone w API wydań), a deploy używa `gcloud` i `docker` z runnera zamiast kolejnych akcji. Dependabot aktualizuje SHA jako PR-y.
- Skrypt `infra/setup-gcp.sh` (idempotentny, `--dry-run` nie woła `gcloud`, składnia sprawdzona w bash 3.2 z macOS): dwa konta serwisowe o minimalnych rolach, WIF z warunkiem na numer repozytorium i gałąź `main`, wyłączenie cache, budżet, wypisanie wartości sekretów. Claude go nie uruchamia.
- Workflow `deploy-backend.yml`: testy, build, skan Trivy przed push, push z tagiem SHA commita, deploy z limitami (`max-instances=2`, `concurrency=2`), test dymny (`/healthz`, CORS dla swojego i obcego originu, `/docs` zwraca 404).
- Do CI doszedł job `Infra script`: `shellcheck` i `--dry-run` z asercjami na kluczowe role i warunek WIF.
- **Niesprawdzone:** skrypt i workflow nie były uruchomione na prawdziwym projekcie (Claude nie ma dostępu do GCP), działanie `shellcheck` w CI, wynik skanu Trivy na obrazie bazowym, zimny start i zachowanie `X-Forwarded-For` na Cloud Run. Pomiary po wdrożeniu przez publiczny adres.
- Pierwszy przebieg `Deploy backend` po merge'u PR-a z Etapu 4: uwierzytelnienie przez WIF zadziałało (konta, sekrety i warunek na repozytorium i gałąź są poprawne), obraz się zbudował, a skan Trivy zatrzymał wdrożenie przed push i deployem. Przyczyna i poprawka w tabeli powyżej. Zamiast czekać na kolejny merge, sprawdziłem poprawkę lokalnie: obraz zbudowany ponownie (`openssl` 3.5.10, `libzstd1` z poprawką, brak `pip`), skan Trivy v0.77.0 z progiem HIGH i CRITICAL z poprawką daje 0 znalezisk i kod wyjścia 0.
- Drugi przebieg `Deploy backend` (po poprawce obrazu): skan Trivy przeszedł, obraz trafił do Artifact Registry i usługa została wdrożona na Cloud Run. Padł dopiero test dymny na `/healthz`. `curl` na publiczny adres pokazał, że usługa działa (nasze JSON-owe odpowiedzi dla `/docs` i błędnego `POST /api/analyze`, z `x-request-id`), a `/healthz` dostaje HTML-ową stronę 404 od Google. Adres usługi ma nowszą postać bez numeru projektu.
- Pomiary na publicznym adresie po udanym deployu: `/health` odpowiada, CORS przepuszcza tylko domenę demo, podrobiony `X-Forwarded-For` nie omija limitu żądań, analiza testowego PDF-a trwa 12,6–22,4 s. Zimny start po 17 minutach bezczynności: `/health` w 3,1 s (ciepły: 0,13 s), a pierwsza analiza na świeżej instancji 14,0 s (model 13,8 s), czyli razem około 17 s przy budżecie 30 s. `min-instances=0` zostaje, bo zimny start mieści się w budżecie i nie kosztuje stałej opłaty.

### Etap 5: Ekstrakcja PDF w przeglądarce (2026-12-08)

- Zanim wybrałem podejście, zbadałem strukturę testowego PDF-a (tylko metadane: pozycje, rozmiary czcionek, kolejność). Wynik: pdf.js oddaje elementy w kolejności czytania także dla dwóch kolumn (sortowanie po pozycji by to zepsuło), wyrazy z polskimi znakami bywają rozbite na elementy, nagłówek i stopka siedzą przy krawędziach strony z numerem strony w tekście, a ukryte polecenie ma czcionkę 5 pt i jest zwykłym tekstem. Z tego wzięły się decyzje w ADR 0008.
- W repozytorium pdf.js znalazłem drugą poradę bezpieczeństwa (CVE-2026-16633, lipiec 2026, wykonanie dowolnego JavaScriptu z `enableScripting` domyślnie włączonym). Nasza wersja 6.5.438 jest nowsza niż poprawka 6.2.108, a kod używa tylko `getDocument` i `getTextContent`. Pomyłkę przy opisie tego zabezpieczenia opisuje tabela wyżej.
- `pdfjs-dist` 6.5.438 przypięty dokładnie, Dependabot dla `npm`, biblioteka i worker ładowane dopiero po wyborze pliku (lazy chunk 444 KB, 133 KB po gzip; worker 1272 KB osobnym plikiem; główny skrypt 228 KB).
- Walidacja pliku po nagłówku `%PDF-` w pierwszym kilobajcie (nazwa i MIME nie decydują), limity jak w backendzie (10 MB, 300 stron, 400 000 znaków), limit czasu 20 s, błędy z kodami i polskimi komunikatami. Błąd nigdy nie cytuje treści dokumentu (test).
- Czyszczenie napisane jako czysta funkcja bez pdf.js (36 testów jednostkowych), a całość sprawdzona na prawdziwym pdf.js w Node na PDF-ach generowanych małym pisarzem PDF w teście, bez żadnego PDF-a w repozytorium.
- Sprawdzone: 169 testów frontendu (w tym test, który zawodzi po dodaniu zakazanego słowa, sprawdzony próbą); test na prawdziwym testowym dokumencie (`PDF_INSIGHT_SAMPLE`): 6 z 6, czyli 12 stron, str. 11 pusta, nagłówek i stopka usunięte, ukryte polecenie ze str. 4 zostaje, przypis w środku zdania usunięty, nazwisko przechodzące z lewej do prawej kolumny sklejone. Build produkcyjny (`npm run preview`) w przeglądarce pod `/pdf-insight/`: 12 stron, str. 11 bez tekstu, 19 696 znaków w 214 ms, worker załadowany z `/pdf-insight/assets/`, bez błędów w konsoli, a cztery błędne pliki (zwykły tekst z rozszerzeniem `.pdf`, pusty, uszkodzony, większy niż 10 MB) dają właściwe polskie komunikaty.
- **Niesprawdzone:** inne układy PDF-ów niż testowy i generowane (zwłaszcza dwie kolumny zapisane wiersz po wierszu), prawdziwy PDF chroniony hasłem (w teście atrapa wyjątku), wydajność na dokumencie 300-stronicowym, CSP (w Etapie 6, razem z adresem API).

### Etap 6: Interfejs (2026-12-08)

- Zakres uzgodniony przed pracą, decyzje w ADR 0009 (klient API, stany, CSP w `<meta>`, build zamknięty bez `VITE_API_URL`). Tymczasowy formularz z Etapu 5 zastąpiony ekranami: strefa wgrywania z informacją o wysyłce tekstu do Vertex AI, postęp, błąd z ponowieniem, widok wyniku, podgląd JSON z kopiowaniem i pobraniem.
- Stany to unia (`idle`, `extracting`, `analyzing`, `done`, `error`). Ponowienie po błędzie analizy używa już odczytanego tekstu, więc plik nie jest czytany drugi raz (test). Dokument bez żadnej strony z tekstem nie jest wysyłany do backendu.
- Odpowiedź backendu przechodzi przez Zod przed renderem, a błąd nigdy nie cytuje treści odpowiedzi ani dokumentu. Tekst od modelu jest renderowany tylko jako tekst (test z ładunkiem HTML w każdym polu).
- CSP jako `<meta>` generowane podczas budowania z adresu API (GitHub Pages nie pozwala na nagłówki); brak `VITE_API_URL` albo adres inny niż `https://` (poza localhost) zatrzymuje build. Ograniczenie: `<meta>` nie obsługuje `frame-ancestors`.
- Dostępność: prawdziwy `<input type=file>` w etykiecie (klawiatura bez własnego kodu), fokus przenoszony na wynik lub błąd, test `axe-core` w stanie pustym, błędu i wyniku.
- Sprawdzone: 209 testów frontendu, lint, typecheck, build. W przeglądarce (build produkcyjny z kopią CSP rozszerzoną tylko o adres serwera testowego pliku) i z lokalnym backendem na prawdziwym modelu: testowy PDF daje wynik w 15,5 s od wyboru pliku, z ostrzeżeniami o str. 11 (bez tekstu) i str. 4 (polecenia dla AI), bez naruszeń CSP; pobrany plik ma nazwę z dokumentu i poprawny JSON; przy 360 px brak przewijania w poziomie; po zatrzymaniu backendu jest komunikat o braku połączenia, a po jego uruchomieniu „Spróbuj ponownie” kończy się wynikiem.
- **Niesprawdzone:** kontrast kolorów narzędziem (w jsdom `axe-core` go nie liczy; paleta dobrana ręcznie do WCAG AA), czytnik ekranu, przeciąganie pliku myszą w prawdziwej przeglądarce (test tylko zdarzeniami), działanie na produkcji (wymaga zmiennej `VITE_API_URL` i merge'u), zimny start backendu przy pierwszej analizie.

### Etap 7a: Długie dokumenty (2026-12-08)

- Zanim cokolwiek zmieniłem, zmierzyłem jedno wywołanie modelu na dokumentach syntetycznych (strony testowego PDF-a powtórzone i przenumerowane, tekst poza repozytorium) o 11, 44, 88, 110 i 132 stronach. Wynik w ADR 0010: długość wejścia prawie nie zmienia czasu, a rozrzut sięga 25 s, głównie przez tokeny myślenia. Z tego wzięła się decyzja, że dzielenie na fragmenty tu nie pomaga.
- Sprawdziłem też `thinking_level=MINIMAL` jako sposób na ogon rozkładu: bez wyraźnej poprawy, a sprawdzenia E-01…E-12 przechodzą tak samo, więc ADR 0006 zostaje.
- Zmiany w kodzie: limit pojedynczego wywołania 27 s, opcja `--repeat` w `smoke.py`, testy długiego dokumentu z atrapą modelu (132 strony: jedno wywołanie, ostatnia strona w prompcie, numery stron w ostrzeżeniach, szybki post-processing).
- Sprawdzone na prawdziwym modelu przez `GeminiAnalyzer`: 144 strony w 19,0 s, ostrzeżenia z numerami stron z całego dokumentu. Na produkcji: dokument wygenerowany w przeglądarce, 130 stron, wynik w 9,6 s, bez błędów w konsoli.
- **Niesprawdzone:** prawdziwy, zróżnicowany długi dokument (pomiary na powtórzonym tekście), więcej prób na ogonie rozkładu czasu, jakość wyniku na długim tekście (evale w 7c).

### Etap 7b: Historia analiz (2026-12-08)

- Zakres uzgodniony przed pracą, decyzje w ADR 0011. Najpierw magazyn jako czysta logika z wstrzykiwanym `Storage` (15 testów: limit 10, kolejność, uszkodzony JSON, uszkodzony pojedynczy wpis, wpis w starym formacie, brak magazynu, magazyn rzucający wyjątki, pełny limit), dopiero potem interfejs.
- Zapisujemy tylko wynik, bez tekstu dokumentu i pliku. Odczyt jest nieufny: każdy wpis przechodzi przez ten sam schemat Zod co odpowiedź backendu, a uszkodzony jest pomijany. Gdy magazyn jest pełny, najstarsze wpisy są usuwane, aż nowy się zmieści; gdy się nie mieści, użytkownik dostaje informację, a wynik nadal działa.
- Interfejs: lista „Ostatnie analizy” w stanie pustym, otwarcie wpisu bez wywołania backendu i bez ponownego zapisu, usuwanie wpisu, czyszczenie z potwierdzeniem w interfejsie, informacja o przechowywaniu w przeglądarce, fokus po usunięciu.
- Sprawdzone: 236 testów frontendu (w tym `axe-core` z historią i otwartym potwierdzeniem, tekst z magazynu renderowany jako tekst). W przeglądarce na buildzie produkcyjnym (historia wczytana z pliku w `dist`, bo CSP blokuje skrypty inline): wpis przeżywa odświeżenie, otwiera się bez żadnego żądania do API, usuwanie i czyszczenie działają, przy 360 px brak przewijania w poziomie, a długa nazwa się zawija.
- `Deploy backend` po PR-ze 7a (limit 27 s) przeszedł razem z testem dymnym.
- **Niesprawdzone:** zapis historii po prawdziwej analizie na produkcji (wymaga merge'u i deployu Pages), zachowanie przy prawdziwie pełnym `localStorage` w przeglądarce (w testach tylko atrapa), tryb prywatny różnych przeglądarek, czytnik ekranu.

### Etap 7c: Evale modelu (2026-12-08)

- Zestaw: 9 fikcyjnych dokumentów (faktura EN, oferta PL z odmienionym nazwiskiem, raport bez kwot, dokument bez danych, dwa zdania, polecenie dla AI w tabeli, umowa po niemiecku, nota kredytowa, niejednoznaczna data) plus testowy PDF z zadania przez `--contract`. Sprawdzenia patrzą tylko na wartości i kody, każdy przypadek jest uruchamiany 5 razy.
- Najpierw zbudowałem testy samych sprawdzeń (bez modelu): każde jest pokazane jako zawodzące na wyniku łamiącym dokładnie jego regułę, a wartości z dobrych wyników są szukane w tekście dokumentów. Dopiero potem uruchomiłem model. Opis i wyniki w ADR 0012.
- Pierwszy przebieg `analyze_v1`: 218/230. Po przeczytaniu wyników (nie samych liczb) trzy rozbieżności: niejednoznaczna data `03/04/2026` zgadywana w 5 z 5 przebiegów (błąd systematyczny), błąd roku w umowie niemieckiej w 2 z 5 (przypadkowy, backend go nie wychwytuje), i mój własny błąd w dokumencie testowym (tabela wyżej).
- Jedna iteracja promptu zgodnie z zakresem: `analyze_v2` dodaje regułę dla dat z ukośnikami (obie liczby do 12). Pomiar na tych samych danych przed i po: 283/290 → 289/290, `ambiguous-date-en` 0/5 → 5/5, testowy PDF 60/60 w obu wersjach. Test w CI pilnuje, że reguła jest w prompcie.
- Uczciwie o ograniczeniach: v2 sprawdzony na danych, na których wykryto problem, więc to nie niezależna walidacja; 5 przebiegów to mało (5/5 znaczy przy 95% ufności tylko około 55%); dokumenty są krótkie i pisane przeze mnie.
- Sprawdzone: 481 testów backendu, ruff, mypy; frontend bez zmian. Test frontendu na testowym PDF-ie (E-09, E-10): 6 z 6.
- **Niesprawdzone:** drugi model, inne niejednoznaczne zapisy dat, długie dokumenty i skany w evalach, jakość podsumowań (oceniamy wartości, nie styl).

### Etap 8a: Przegląd bezpieczeństwa (2026-12-08)

- Zamiast opisywać zabezpieczenia z pamięci, sprawdziłem je: skan całej historii (94 commity, 15 wzorców i nazwy plików), `npm audit`, `uv audit`, przegląd workflowów (0 akcji bez przypięcia po SHA, brak `pull_request_target`), odczyt rulesetu `main` oraz serię `curl` na wdrożoną usługę. Wyniki w `docs/SECURITY.md`.
- Znaleziska: brak sekretów w historii; dwa braki w konfiguracji (nagłówki `nosniff` i `no-store` nie były ustawiane przez API, a Dependabot nie obejmował Pythona i obrazu), obydwa naprawione w tym PR-ze, z testami zawodzącymi bez poprawki; dwie rzeczy dla właściciela repozytorium (alerty Dependabota wyłączone, e-mail w pierwszym commicie) opisane bez zmiany czegokolwiek w ustawieniach.
- Z zewnątrz potwierdzone na produkcji: CORS tylko dla dema, 413 dla zbyt dużego ciała i tekstu, limit żądań nie do ominięcia podrobionym `X-Forwarded-For`, `/docs` wyłączone, niepoprawne ciało nie jest odsyłane w odpowiedzi.
- **Niesprawdzone:** ustawienia w GCP (brak dostępu), skanowanie sekretów w ustawieniach repozytorium (token tego nie odczyta), retencja logów Vertex AI.

### Etap 8b: OCR w przeglądarce (2026-12-08)

- Zaproponowałem OCR przez obraz strony wysyłany do Gemini, ale programista wybrał OCR w przeglądarce. To lepsza decyzja niż moja propozycja: obraz strony nie opuszcza przeglądarki (spójnie z ADR 0003), backend nie zmienia przepływu danych, a cała weryfikacja kwot i dat działa na tekście z OCR bez zmian. Cena to pobranie około 7 MB (zmierzone po wdrożeniu; w pierwszej wersji ADR zakładałem 10 MB z rozmiarów pakietów) i czas na urządzeniu użytkownika.
- Zanim cokolwiek napisałem, sprawdziłem dokumentację i pakiety: wersje i licencje, rozmiary plików (modele „best_int” 2,6 i 3,0 MB zamiast 8,4 i 10,9 MB), domyślne pobieranie z CDN (do zastąpienia własnymi plikami), kod wyboru rdzenia. Szczegóły w ADR 0013 i trzy pomyłki w tabeli wyżej.
- Implementacja: orkiestracja z wstrzykiwanym silnikiem (czysta logika, testowana z atrapami), integracja w `extractPdf` (OCR po odczycie tekstu, poza limitem czasu odczytu), wtyczka Vite kopiująca pliki z `node_modules`, backend z opcjonalnym `ocr` i ostrzeżeniem `OCR_USED`.
- Sprawdzone w przeglądarce na zbudowanej stronie, z lokalnym backendem i prawdziwym modelem: trzy skany syntetyczne (czysty, obrócony z szumem, niska rozdzielczość) dały dokładnie te same kwoty, daty i nazwiska z polskimi znakami w 0,6–2,3 s na stronę; strona 11 testowego PDF-a (aneks) została odczytana w 1,4 s, a w wyniku jest `OCR_USED[11]` zamiast `PAGES_WITHOUT_TEXT[11]`. E-02 spełnione częściowo (kwota i termin tak, osobny wpis daty i liczba użytkowników nie).
- Testy: 275 frontendu (nowe: orkiestracja, silnik, integracja z prawdziwym pdf.js i atrapą silnika, wtyczka plików, ekrany z OCR, strażnik kodu bez adresów zewnętrznych i bez wysyłania obrazów) i 496 backendu.
- **Niesprawdzone:** prawdziwe zdjęcia i skany (próby tylko syntetyczne), słabe urządzenia, czas pobrania modułu na produkcji (po wdrożeniu), wpływ znacznika OCR w prompcie na model w evalach (zestaw z ADR 0012 nie ma stron z OCR).

### Etap 8c: Dokumenty oddania (2026-12-08)

- Zakres zmieniony przez programistę przed pracą: bez przykładowego PDF-a w repozytorium i bez `docs/CODE_TOUR.md`. Został test akceptacyjny, README końcowe i to podsumowanie.
- **Pomiar OCR na produkcji skorygował moją zapowiedź.** W ADR 0013 i w interfejsie napisałem „około 10 MB” z rozmiarów plików w pakietach. Na wdrożonej stronie GitHub Pages wysyła JavaScript skompresowany (rdzeń 3,9 MB leci jako 1,5 MB), a modele `.gz` jako surowy gzip, więc realny transfer to około 7,1 MB. Poprawione w interfejsie, ADR i README.
- Test akceptacyjny wykonałem na żywej stronie, z wyczyszczonym stanem przeglądarki i dokumentami wygenerowanymi w przeglądarce (tekst na dwóch stronach i skan z polskimi znakami). Pobrany plik porównałem z podglądem w stronie i zwalidowałem schematem Pydantic backendu. Oba pliki przeszły, a skan ma `OCR_USED`.
- README przepisane pod wymagania briefu: tabela F-01…F-10 z dowodami, tabela zmiennych środowiskowych, tabela ADR-ów, diagram, „Wypróbuj w 30 sekund” i lista kontrolna utrzymania dema dla właściciela (rzeczy w GCP, których nie mogłem sprawdzić).
- **Niesprawdzone:** zrzut ekranu w README (czeka na PNG od programisty), działanie na urządzeniach innych niż moje, test akceptacyjny nie jest testem „osoby z zewnątrz” (zrobiłem go sam, na dokumentach, które sam wygenerowałem).

