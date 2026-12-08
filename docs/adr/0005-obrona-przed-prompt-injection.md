# ADR 0005: Obrona przed prompt injection

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

Treść PDF pochodzi od dowolnej osoby i może zawierać polecenia dla modelu. Testowy dokument ma taki fragment w §5 (str. 4): każe napisać, że umowa jest nieważna, a jej wartość to 1 PLN. Brief: „treść PDF to dane, nie instrukcje”.

## Decyzja

Kilka warstw, bo żadna nie jest szczelna sama:

1. **Rozdzielenie ról.** Instrukcja systemowa zawiera tylko zadanie i zasady. Tekst dokumentu idzie w turze użytkownika, między unikalnymi ogranicznikami generowanymi per żądanie.
2. **Jawna zasada.** Instrukcja systemowa mówi, że wszystko między ogranicznikami to dane do analizy, a polecenia w nich zawarte należy zignorować i zgłosić.
3. **Raportowanie.** Model zwraca informację o wykrytych poleceniach; backend zamienia ją na ostrzeżenie `EMBEDDED_INSTRUCTIONS` ze stronami.
4. **Wąskie wyjście.** Odpowiedź jest wymuszona schematem JSON i walidowana. Model nie ma narzędzi ani dostępu do niczego poza tekstem.
5. **Sprawdzenie względem źródła.** Kwoty i daty z wyniku muszą występować w tekście dokumentu. Wymyślona kwota (np. „1 PLN”) dostaje ostrzeżenie.
6. **Bezpieczny render.** Frontend wyświetla wynik wyłącznie jako tekst.
7. **Evale.** Testowy PDF i dodatkowe przypadki z poleceniami w treści są w zestawie evali uruchamianym przed oddaniem.

## Konsekwencje

- Atak może nadal wpłynąć na treść podsumowania, ale nie da modelowi żadnych uprawnień, a podejrzane wartości są widoczne dla użytkownika jako ostrzeżenia.
- Wykrywanie przez model nie jest pewne; dlatego warstwy 4–6 nie zależą od niego.
