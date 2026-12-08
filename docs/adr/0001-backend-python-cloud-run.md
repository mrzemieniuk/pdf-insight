# ADR 0001: Backend w Pythonie (FastAPI) na Cloud Run

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

GitHub Pages hostuje tylko pliki statyczne, więc wywołania AI muszą iść przez backend, który trzyma poświadczenia. Brief pozwala na dowolny backend. Demo musi działać co najmniej 14 dni w ramach darmowych lub minimalnych kosztów.

## Decyzja

FastAPI (Python 3.14) w kontenerze na Cloud Run, region `europe-central2`. ID projektu GCP nie jest zapisane w repozytorium. Zależności przez `uv` z lockfile'em. Jakość: ruff, mypy `strict`, pytest.

## Konsekwencje

- Python 3.14 ma wydania bugfix do 2027-10, a poprawki bezpieczeństwa i koniec życia w 2030-10 (PEP 745). Jest wspierany przez wszystkie używane biblioteki (FastAPI, Pydantic, google-genai, mypy, ruff). Nowszy 3.15 wyszedł w październiku 2026; wybieramy wersję z rocznym stażem w ekosystemie.
- Darmowy tier Cloud Run (2 mln żądań miesięcznie) pokrywa ruch demo.
- Cold start kontenera Pythona dolicza kilka sekund do pierwszego żądania. Mieści się w budżecie 30 s; zmierzymy w Etapie 4. `min-instances` zostaje na 0, żeby nie płacić za bezczynność.
- Projekt wymaga konta rozliczeniowego, więc ustawiamy budget alert i `max-instances`.
- Schemat wyniku istnieje w dwóch językach (patrz ADR 0004).

## Alternatywy

- **Cloudflare Worker (TypeScript).** Prostszy i z jednym schematem dla frontu i backendu. Odrzucony: Python i chmura są wprost w wymaganiach stanowiska, a Worker by ich nie pokazał.
- **Cloud Run functions.** Mniej konfiguracji, ale słabsza kontrola nad obrazem i lokalnym uruchomieniem.

## Źródła

- Cennik Cloud Run: https://cloud.google.com/run/pricing
- Status wersji Pythona: https://devguide.python.org/versions/
