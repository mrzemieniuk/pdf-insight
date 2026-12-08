# ADR 0003: Ekstrakcja tekstu w przeglądarce

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

PDF trzeba zamienić na tekst przed wysłaniem do modelu. Można to zrobić w przeglądarce albo na backendzie.

## Decyzja

Tekst wyciąga pdf.js w przeglądarce, strona po stronie. Backend dostaje JSON z tekstem stron, nie plik.

## Konsekwencje

- Plik PDF nie opuszcza urządzenia użytkownika. Do API trafia tylko tekst.
- Żądania są małe (kilkadziesiąt KB zamiast do 10 MB), więc limit body na backendzie może być niski.
- Backend nie parsuje binarnych plików od anonimowych użytkowników, co zmniejsza powierzchnię ataku.
- Backend zna numery stron i może wskazać strony bez tekstu (skany).
- Jakość ekstrakcji zależy od pdf.js: układ wielokolumnowy może pomieszać kolejność tekstu. Sprawdzamy to na testowym PDF-ie.
- OCR (F-10) w tym ADR-ze zakładał wysłanie obrazu strony do backendu. **Zmienione w ADR 0013:** OCR działa w przeglądarce, więc obraz strony nadal nie opuszcza przeglądarki, a backend dostaje tylko tekst.

## Alternatywy

- **Parsowanie na backendzie (pypdf, pdfplumber).** Odrzucone: większe żądania, parsowanie niezaufanych plików na serwerze, brak zysku jakościowego.
- **Wysłanie całego PDF do Gemini jako pliku.** Model czyta też skany, ale tracimy kontrolę nad treścią, deterministyczne sprawdzanie wyników względem tekstu i przewidywalny koszt.
