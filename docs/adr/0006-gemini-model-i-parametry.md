# ADR 0006: Model Gemini, parametry i schemat odpowiedzi

- Status: w toku (model zostanie wybrany po pomiarze w Etapie 3b)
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

**Model:** wybór na podstawie pomiaru. Skrypt `backend/tests/evals/` puszcza ten sam tekst testowego PDF-a przez trzech kandydatów i wypisuje tylko metadane: czas odpowiedzi, zużyte tokeny, ostrzeżenia, wynik walidacji. Kryteria w kolejności: poprawny JSON bez ponownej próby, trafność na pułapkach E-01…E-12 (polecenie w treści, kwoty w różnych walutach, odmiana nazwisk), czas poniżej około 15 s, dopiero potem cena. Wynik i wybór zostaną dopisane do tego ADR-a.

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

- Wynik zależy od dostępności modeli: po dacie wycofania zmiana modelu to zmiana zmiennej `GEMINI_MODEL`, bez zmiany kodu. Test pomiarowy da się powtórzyć.
- Ręczny schemat dla modelu trzeba utrzymywać razem ze schematem wyniku (Pydantic i Zod); rozjazd wychodzi w testach.
- Pomiar na jednym dokumencie nie wyczerpuje oceny jakości. Pełne evale E-01…E-12 są w Etapie 7.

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
