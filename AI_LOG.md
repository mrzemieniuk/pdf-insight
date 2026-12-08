# AI_LOG

Jak powstawał ten projekt i jaką rolę grało w nim AI.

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

## Gdzie AI się pomyliło i jak to poprawiłem

| Etap | Co poszło źle | Jak wykryłem | Poprawka |
|---|---|---|---|
| 0 | ADR 0001 podawał, że Python 3.14 ma status bugfix do 2030-10 | Przegląd stage-0 z porównaniem do devguide.python.org i PEP 745 | Bugfix do 2027-10, bezpieczeństwo i koniec życia 2030-10 |
| 0 | Skill `/verify` skanował sekrety tylko przez `git diff`, więc pomijał nowe pliki i zacommitowane zmiany | Przegląd stage-0 przed pierwszym commitem | Skan obejmuje `git diff HEAD`, pliki nieśledzone i `git diff main...HEAD`; gitleaks w CI od Etapu 1 |
| 0 | Walidacja uploadu wymagała MIME `application/pdf`, który przy drag & drop bywa pusty | Przegląd stage-0 | Rozstrzyga nagłówek `%PDF` w pierwszym 1 KB, MIME i rozszerzenie to tylko podpowiedź |
| 2 | Pierwsza wersja schematu Zod liczyła długość tekstu w jednostkach UTF-16, a Pydantic w punktach kodowych | Analiza różnic JavaScriptu i Pythona przy pisaniu schematu, potem fixture z emoji | Zod liczy punkty kodowe; fixture `boundary-values.json` pilnuje zgodności |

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
