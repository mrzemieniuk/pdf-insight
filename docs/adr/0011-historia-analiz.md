# ADR 0011: Historia analiz w localStorage

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

F-09 (SHOULD) chce historii analiz zapisanej lokalnie w przeglądarce. Wynik analizy zawiera podsumowanie i dane z dokumentu (kwoty, osoby, organizacje), więc historia to dane osobowe lub poufne, które po zamknięciu karty zostają na dysku użytkownika. Backend nie ma kont ani bazy i tak ma zostać (ADR 0001).

## Decyzja

**Co zapisujemy.** Ostatnie 10 wyników analizy, najnowszy pierwszy, jako wpis `{id, savedAt, result}` pod kluczem `pdf-insight:history:v1`. Nie zapisujemy pliku ani tekstu dokumentu. Cały wynik (nie same metadane) zapisujemy po to, żeby wpis dało się otworzyć bez backendu i bez ponownej analizy; wpis zajmuje około 3 KB, więc 10 wpisów to kilkadziesiąt KB przy limicie `localStorage` około 5 MB.

**Wersjonowanie.** Klucz ma sufiks `v1`. Zmiana kształtu wpisu niezgodna z poprzednim wymagałaby nowego klucza. Dodawanie pól jest zgodne wstecz, bo schemat wyniku nadaje nowym polom wartości domyślne (Etap 2): starszy wpis bez `warnings` i `meta` nadal się odczytuje (test).

**Odczyt jest nieufny.** `localStorage` to dane, które użytkownik lub inna karta mogły zmienić. Każdy wpis przechodzi przez ten sam schemat Zod co odpowiedź backendu; uszkodzony wpis jest pomijany, a reszta zostaje. Tekst nie będący JSON-em, JSON niebędący listą i więcej niż 10 wpisów dają pustą lub obciętą historię, nigdy wyjątek. Wyniki z historii są pokazywane jako tekst Reacta, tak jak odpowiedzi backendu (test z ładunkiem HTML).

**Błędy magazynu nie psują analizy.** Dostęp do `localStorage` bywa zabroniony (tryb prywatny, polityki), a zapis może się nie udać z powodu pełnego limitu. Każdy odczyt i zapis jest w `try/catch`. Gdy zapis się nie udaje, najstarsze wpisy są usuwane po jednym, aż nowy się zmieści; jeśli nie mieści się sam, nic nie jest zapisywane, a użytkownik widzi krótką informację nad wynikiem. Wynik i pobranie JSON działają tak samo.

**Bez deduplikacji.** Ponowna analiza tego samego pliku daje nowy wpis, bo wynik modelu może się różnić, a użytkownik może chcieć je porównać.

**Prywatność i kontrola użytkownika.** Pod listą jest informacja, że historia jest tylko w tej przeglądarce i zawiera dane z analizowanych dokumentów. Użytkownik może usunąć wpis albo całą historię (z potwierdzeniem w interfejsie, nie przez `window.confirm`). Pusta historia nie pokazuje sekcji. Otwarcie wpisu nie woła backendu i nie zapisuje wpisu po raz drugi.

**Dostępność.** Wpis i „Usuń” to osobne przyciski z pełną nazwą (`Usuń z historii: <nazwa>`). Po usunięciu wpisu fokus przechodzi na nagłówek historii, a po wyczyszczeniu całości na nagłówek strefy wgrywania, bo element z fokusem znika.

## Ograniczenia

- Historia jest per przeglądarka i per profil: nie synchronizuje się między urządzeniami, a wyczyszczenie danych witryny ją usuwa.
- Dane są zapisane jawnym tekstem. Kto ma dostęp do profilu przeglądarki, widzi podsumowania. Szyfrowanie bez klucza po stronie użytkownika nie dałoby realnej ochrony, więc go nie ma.
- Nie ma eksportu całej historii ani wyszukiwania (poza zakresem F-09).
