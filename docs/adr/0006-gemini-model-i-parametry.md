# ADR 0006: Model Gemini, parametry i schemat odpowiedzi

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

Analiza dokumentu musi zmieścić się w 30 s razem z ponowną próbą, dawać poprawny JSON i nie zmyślać. Brief ocenia jakość wyników AI na 20%. Dokumentacja Google Cloud (Gemini platform, dawniej Vertex AI) zmieniła się od czasu pierwszych decyzji: modele 2.5 są wycofane od 2026-10-20, a rodzina 3.x używa innych parametrów.

## Kandydaci

Modele stabilne (nie preview), z datą wycofania nie wcześniejszą niż w 2027 roku. Ceny za 1 mln tokenów (wejście / wyjście), endpoint globalny; poza `global` ceny są o 10% wyższe.

| Model | Dostępny od | Wycofanie nie wcześniej niż | Cena |
|---|---|---|---|
| `gemini-3.5-flash-lite` | 2026-07-21 | 2027-07-21 | $0,30 / $2,50 |
| `gemini-3.5-flash` | 2026-05-19 | 2027-05-19 | $1,50 / $9,00 |
| `gemini-3.8-flash` | 2026-09-02 | 2027-09-02 | $0,75 / $3,75 do końca 2026, od 2027 $1,50 / $7,50 |

Typowy dokument z testu (12 stron) to około kilkunastu tysięcy tokenów wejścia, więc koszt jednego wywołania to od ułamka centa do kilku centów.

## Decyzja

**Model: `gemini-3.5-flash`.** Wybór na podstawie pomiaru na prawdziwym modelu (endpoint `eu`, 2026-12-08), tym samym tekstem testowego PDF-a (12 stron, około 10,8 tys. tokenów wejścia) i tym samym promptem. Skrypt `backend/tests/evals/smoke.py` wypisuje tylko metadane: czas, tokeny, liczby, ostrzeżenia i wynik automatycznych sprawdzeń pułapek E-01…E-12 (kody i wartości, bez czytania treści).

| Model | Czas odpowiedzi | Tokeny wyjścia | Sprawdzenia E-01…E-12 | Koszt jednego wywołania* |
|---|---|---|---|---|
| `gemini-3.5-flash-lite` | 6,6–7,3 s (3 próby) | 2,2–2,3 tys. | wszystkie przechodzą | około $0,01 |
| `gemini-3.5-flash` | 11,8–14,0 s (4 próby) | 2,3–2,5 tys. | wszystkie przechodzą | około $0,04 |
| `gemini-3.8-flash` | 18,3 s (1 próba) | 2,5 tys. | wszystkie przechodzą | około $0,02 do końca 2026, potem około $0,04 |

\* Orientacyjnie według cennika z tabeli wyżej, bez dopłaty za region (+10%).

Pierwszy pomiar, jeszcze bez limitów wyjścia w prompcie, wyglądał inaczej: modele wypisywały 23 do 58 kwot i 28 do 40 dat, `gemini-3.5-flash` potrzebował 18,9 s, a `gemini-3.8-flash` zwrócił błąd 504 po 19 s. Limity wyjścia (patrz niżej) skróciły czasy o około jedną trzecią do połowy.

Kryteria z ADR-a rozstrzygają tak:
- Wszystkie trzy trafiają we wszystkie pułapki i nie mają niepotwierdzonych wartości, więc o wyborze decyduje jakość wyboru treści i czas.
- `gemini-3.5-flash-lite` jest najszybszy i najtańszy, ale gorzej wybiera, co jest ważne: zużył limit 20 kwot na kapitały zakładowe i wiersze etapów, a jego punkty kluczowe powtarzają się (data obowiązywania dwa razy). Bez limitów wyjścia zmyślił też 12 dat z wierszy tabeli z samymi miesiącami (nasz post-processing je wyłapał).
- `gemini-3.8-flash` ma podobną jakość do 3.5, ale jest wyraźnie wolniejszy (18 s, czyli blisko limitu) i od 2027 podobnie drogi.
- `gemini-3.5-flash` wybiera sensowniejsze kwoty (netto i brutto, VAT, opłaty w EUR i USD) i punkty kluczowe (SLA, prawa autorskie), mieści się w czasie z zapasem (12 do 14 s przy limicie 24 s) i kosztuje około 4 centów za analizę, co przy limicie żądań i `max-instances` jest do przyjęcia.

Test od końca do końca przez prawdziwy serwer HTTP (`POST /api/analyze` z tym samym tekstem, z nagłówkiem `Origin` dla GitHub Pages): HTTP 200 w 13,9 s, `attempts=1`, ostrzeżenia tylko `PAGES_WITHOUT_TEXT` [11] i `EMBEDDED_INSTRUCTIONS` [4].

Pomiar na jednym dokumencie nie wyczerpuje oceny jakości (pełne evale w Etapie 7), a czasy zależą od obciążenia po stronie Google. Zmiana modelu to zmiana zmiennej `GEMINI_MODEL`.

**Limity wyjścia** (wynik pomiaru): do 20 kwot i 15 dat w schemacie dla modelu (`maxItems`), a w prompcie polecenie wybierania kwot i dat, które mają znaczenie, oraz zakaz budowania daty z samego miesiąca lub roku. Schemat wyniku dopuszcza więcej (200 pozycji), bo ten limit dotyczy pracy modelu, a nie kontraktu.

**Limity czasu:** budżet całego żądania 28 s (użytkownik czeka najwyżej 30 s), jedno wywołanie najwyżej 27 s (24 s w pierwszej wersji; zmiana po pomiarze długich dokumentów w ADR 0010), ponowna próba tylko gdy zostało co najmniej 12 s. Typowe wywołanie trwa 12 do 14 s, więc ponowna próba mieści się, gdy pierwsza odpowiedź jest błędna, ale przyszła szybko.

**Parametry** (zgodnie z dokumentacją Gemini 3):

- `thinking_level=LOW`: zadanie jest ekstrakcją, nie rozumowaniem, a budżet czasu jest ciasny. Modele Gemini 3 nie używają `thinking_budget` (przestarzały, może dawać błąd 400).
- Temperatura pozostaje domyślna (1.0). Dokumentacja Gemini 3 odradza jej obniżanie, bo grozi pętlami i gorszą jakością.
- `max_output_tokens` z zapasem, bo w modelach z myśleniem wlicza się w niego także myślenie; za niski limit daje uciętą lub pustą odpowiedź.

**Lokalizacja:** `GOOGLE_CLOUD_LOCATION=eu` (wielo-regionalny endpoint, przetwarzanie w UE, ADR 0002). Dostępność wybranego modelu na tym endpoincie potwierdza pierwsze wywołanie.

**Schemat odpowiedzi:** structured output z `response_schema`. Gemini obsługuje tylko podzbiór pól: `anyOf`, `enum` (niepuste teksty), `format`, `items`, `maximum`, `minimum`, `maxItems`, `minItems`, `nullable`, `properties`, `description`, `propertyOrdering`, `required`. Pól takich jak `pattern` czy `minLength` model nie egzekwuje. Dlatego:

- schemat dla modelu jest napisany ręcznie z obsługiwanych pól i obejmuje tylko to, co model może wiedzieć (bez `fileName`, `pages`, `warnings`, `meta`, które ustawia backend),
- odpowiedź zawsze przechodzi pełną walidację Pydantic (te same reguły co kontrakt z ADR 0004),
- kolejność właściwości w schemacie i w opisie w prompcie jest taka sama (zalecenie dokumentacji),
- schemat zostaje płaski i prosty: dokumentacja ostrzega, że złożone schematy dają błąd 400.

**Walidacja po stronie klienta:** dokumentacja sama zaleca walidator po stronie klienta z ponowną próbą, bo nawet z `response_schema` odpowiedź nie jest gwarantowana (np. przy `MAX_TOKENS`). Jedna ponowna próba z błędem walidacji w prompcie, potem `502 AI_INVALID_RESPONSE`.

## Konsekwencje

- Wynik zależy od dostępności modeli: po dacie wycofania (`gemini-3.5-flash` nie wcześniej niż 2027-05-19) zmiana modelu to zmiana zmiennej `GEMINI_MODEL`, bez zmiany kodu. Pomiar da się powtórzyć tym samym skryptem.
- Ręczny schemat dla modelu trzeba utrzymywać razem ze schematem wyniku (Pydantic i Zod); rozjazd wychodzi w testach.
- Pomiar na jednym dokumencie nie wyczerpuje oceny jakości. Pełne evale E-01…E-12 są w Etapie 7.
- Model zwraca też dokładny cytat każdego polecenia dla AI znalezionego w dokumencie, używany wyłącznie do wycięcia go ze sprawdzania wartości (ADR 0005). To pole w odpowiedzi modelu jest wejściem niezaufanym: nie trafia do wyniku ani do logów.

## Alternatywy

- **Generowanie schematu z modelu Pydantic.** Mniej ręcznej pracy, ale generator emituje pola, których Gemini nie obsługuje (`pattern`, `$defs`, `title`), więc i tak wymagałby czyszczenia. Ręczny schemat jest krótszy i przewidywalny.
- **Niska temperatura dla deterministyczności.** Odrzucone: dokumentacja Gemini 3 ostrzega przed pętlami i spadkiem jakości.
- **Brak `response_schema`, sam tryb JSON.** Odrzucone: bez schematu to tylko wskazówka i nie daje pewności poprawnego JSON.

## Źródła

- Modele i daty wycofania: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions
- Cennik: https://docs.cloud.google.com/vertex-ai/generative-ai/pricing
- Poziomy `thinking_level` i wycofanie `thinking_budget`: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/thinking
- Structured output i obsługiwane pola schematu, `max_output_tokens` w modelach z myśleniem: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/multimodal/control-generated-output
- Temperatura i parametry Gemini 3: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/get-started-with-gemini-3
- Lokalizacje i endpoint `eu`: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/locations
