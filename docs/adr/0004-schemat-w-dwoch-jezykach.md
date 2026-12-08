# ADR 0004: Schemat w Pydantic i Zod, spójność przez testy kontraktowe

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

Brief wymaga walidacji odpowiedzi AI przed wyświetleniem. Backend musi walidować, żeby zrobić ponowną próbę. Frontend musi walidować, bo nie ufa sieci. Backend jest w Pythonie, frontend w TypeScripcie.

## Decyzja

- `backend/app/schema.py` (Pydantic v2) i `frontend/src/lib/schema.ts` (Zod) opisują ten sam kształt.
- `fixtures/results/valid/*.json` i `fixtures/results/invalid/*.json` to wspólne przypadki testowe. pytest i Vitest sprawdzają, że oba schematy akceptują te same poprawne i odrzucają te same błędne pliki.
- Zmiana schematu zawsze w jednym commicie, w obu językach, z nowym przypadkiem w `fixtures/`.

## Konsekwencje

- Dwa miejsca do utrzymania, ale rozjazd wychodzi w CI, a nie w produkcji.
- Typy TS powstają z Zod (`z.infer`), więc we frontendzie nie ma trzeciej kopii.

## Alternatywy

- **Generowanie Zod z JSON Schema eksportowanego z Pydantic.** Jedno źródło prawdy, ale generator to dodatkowa zależność i krok w buildzie, którego trzeba pilnować. Przy jednym schemacie o kilkunastu polach testy kontraktowe są prostsze.
- **Walidacja tylko na backendzie.** Niezgodne z briefem.
