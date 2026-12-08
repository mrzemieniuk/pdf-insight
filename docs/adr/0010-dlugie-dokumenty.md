# ADR 0010: Długie dokumenty: jedno wywołanie zamiast dzielenia na fragmenty

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

F-08 (SHOULD) mówi o dzieleniu długich dokumentów na fragmenty i łączeniu wyników. Plan zakładał map → reduce, ale tylko jeśli pomiar pokaże, że jedno wywołanie się nie mieści. Limit tekstu w żądaniu to 400 000 znaków (około 130 stron gęstego tekstu), a budżet analizy to 28 s (ADR 0006).

## Pomiar

Prawdziwy model (`gemini-3.5-flash`, endpoint `eu`, `thinking_level=LOW`), jedno wywołanie z promptem `analyze_v1` i schematem odpowiedzi. Dokumenty syntetyczne: strony testowego PDF-a powtórzone i przenumerowane (`tests/evals/smoke.py --repeat N`), tekst poza repozytorium. Czas to czas jednego wywołania; kolumna „myślenie” to tokeny myślenia.

| Strony | Znaki | Tokeny wejścia | Czas | Myślenie |
|---|---|---|---|---|
| 11 | 31 tys. | 10,8 tys. | 10,7 s, 12,1 s, 14,3 s | brak |
| 44 | 125 tys. | 36 tys. | 12,0 s | brak |
| 88 | 250 tys. | 71 tys. | **25,0 s** | 2,8 tys. |
| 110 | 312 tys. | 88 tys. | 17,3 s, 16,0 s, 10,8 s | 0,2 tys., 1,4 tys., brak |
| 132 | 375 tys. | 105 tys. | 15,0 s, 19,4 s, 22,5 s | brak, 0,2 tys., 1,5 tys. |
| 144 (przez `GeminiAnalyzer`) | 400 tys. | 105 tys. | 19,0 s | |

Wnioski:

- **Długość wejścia prawie nie wpływa na czas.** Czas zależy głównie od generowania odpowiedzi (2–4,5 tys. tokenów wyjścia, w tym myślenie), a nie od liczby tokenów wejścia: 132 strony potrafią odpowiedzieć w 15 s, a 88 stron w 25 s.
- **Rozrzut jest duży, ogon sięga 25 s.** Najdłuższe wywołania miały najwięcej tokenów myślenia. Jedno z 12 wywołań (25,0 s) przekroczyłoby dawny limit pojedynczego wywołania (24 s).
- Żadne wywołanie nie zakończyło się błędem długości ani niepoprawnym JSON-em, a liczba kwot, dat i punktów mieściła się w limitach schematu.
- `thinking_level=MINIMAL` (4 wywołania na 132 stronach: 11,8–12,9 s; 3 wywołania na 11 stronach: 14,8–15,2 s) nie dał wyraźnej poprawy. Sprawdzenia E-01…E-12 na testowym dokumencie przechodzą tak samo na LOW i MINIMAL. Próba jest za mała, żeby zmieniać ustawienie z ADR 0006, więc zostaje LOW.
- **Na produkcji** (strona na GitHub Pages, backend na Cloud Run) dokument wygenerowany w przeglądarce, 130 stron i około 354 tys. znaków (428 KB): odczyt pdf.js poniżej 0,3 s, całość do wyniku 9,6 s.

## Decyzja

**Dokument do limitu 400 000 znaków analizujemy jednym wywołaniem.** Dzielenie na fragmenty z łączeniem (map → reduce) byłoby tu wolniejsze, nie szybsze: wymaga dwóch etapów po sobie (fragmenty równolegle, potem wywołanie łączące podsumowanie i punkty kluczowe), każdy z tym samym rozrzutem 10–25 s, a czas równoległych wywołań to czas najwolniejszego z nich. Nie rozwiązuje też żadnego mierzalnego problemu: model przyjmuje całość.

**Limit pojedynczego wywołania rośnie z 24 s do 27 s** (budżet całego żądania zostaje 28 s). Pozwala to przyjąć wolniejsze wywołania z ogona rozkładu (25 s). Reguła ponowienia się nie zmienia: druga próba startuje tylko przy co najmniej 12 s zapasu, więc po wolnej pierwszej próbie jej nie będzie. Limit żądania Cloud Run (35 s) i limit klienta (35 s) bez zmian.

**Ograniczenie jest jawne.** Tekst dłuższy niż limit jest odrzucany przez przeglądarkę (`TEXT_TOO_LONG`) i przez backend (`PAYLOAD_TOO_LARGE`), a nie obcinany po cichu. Kod ostrzeżenia `TEXT_TRUNCATED` zostaje zarezerwowany i nieużywany, a `meta.chunks` jest zawsze 1.

## Kiedy wrócić do dzielenia

- Gdy limit tekstu wzrośnie ponad 400 000 znaków (np. po dodaniu OCR, który zwiększa ilość tekstu).
- Gdy pomiar na prawdziwych długich dokumentach pokaże częste przekroczenia 27 s.

Szkic: fragmenty po stronach liczone równolegle, listy (kwoty, daty, osoby, organizacje, słowa kluczowe) łączone deterministycznie z usuwaniem duplikatów, jedno krótkie wywołanie na podsumowanie i punkty kluczowe z wyników cząstkowych. Weryfikacja kwot i dat zostaje względem pełnego tekstu, a pole `meta.chunks` już istnieje.

## Ograniczenia pomiaru

Dokumenty syntetyczne powtarzają jeden dokument, więc model mógł traktować je inaczej niż prawdziwie zróżnicowany tekst. Próba jest mała (kilkanaście wywołań), a czasy zależą od obciążenia po stronie Google. Prawdziwy długi dokument z nowymi pułapkami to materiał na evale (Etap 7c).
