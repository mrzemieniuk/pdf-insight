# ADR 0002: Gemini przez Vertex AI, bez klucza API

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

Klucz API we frontendzie lub w historii repozytorium dyskwalifikuje. Testowy dokument jest oznaczony jako poufny, a w darmowym tierze Gemini Developer API dane mogą być używane do ulepszania produktów Google.

## Decyzja

Gemini wywołujemy przez Vertex AI we własnym projekcie GCP. Backend uwierzytelnia się Application Default Credentials: na Cloud Run jest to service account usługi z rolą `roles/aiplatform.user`, lokalnie `gcloud auth application-default login`. SDK `google-genai` w trybie Vertex: klient tworzony jawnie z `enterprise=True` (starsza nazwa tej flagi to `vertexai`), projektem i lokalizacją, a nie przez zmienną środowiskową. Dzięki temu brak konfiguracji nie może po cichu przełączyć na Developer API i klucz. Klucz API nie istnieje w żadnym miejscu.

Wyłączamy cache danych dla modeli Google na poziomie projektu, żeby treść dokumentów nie była przechowywana dłużej niż wymaga tego obsługa żądania.

## Konsekwencje

- Nie ma sekretu, który mógłby wyciec do repozytorium, logów CI lub frontendu.
- Warunki Google Cloud: dane klientów nie są używane do trenowania modeli bez zgody.
- Pozostaje logowanie promptów przez Google w celu wykrywania nadużyć. Opisujemy to w README i w komunikacie przed wgraniem pliku.
- Odstępstwo od briefu: brief zakłada, że wystarczą darmowe limity API. Vertex AI jest płatny i wymaga konta rozliczeniowego. Przyjmujemy to świadomie, żeby poufny dokument nie trafiał do darmowego tieru, a koszt ograniczamy budget alertem, `max-instances` i limitami w aplikacji.
- Lokalizacja: endpoint `global` nie gwarantuje przetwarzania w UE. Dokumentacja Vertex AI opisuje endpoint wielo-regionalny `eu` (`aiplatform.eu.rep.googleapis.com`), który trzyma przetwarzanie danych w UE, i wymienia na nim modele Gemini 3.x. Wybieramy `GOOGLE_CLOUD_LOCATION=eu`; dostępność wybranego modelu potwierdzimy pierwszym wywołaniem w Etapie 3b. Ceny w regionie innym niż `global` są o 10% wyższe.
- Płatność za tokeny; przy ruchu demo to kwoty groszowe. Konkretną cenę sprawdzamy przy wyborze modelu w Etapie 3.

## Alternatywy

- **Klucz Gemini Developer API w Secret Manager.** Darmowy, ale to wciąż długożyjący sekret, a w darmowym tierze dane mogą trafić do ulepszania produktów.
- **Inny dostawca (OpenAI, Anthropic).** Wymagałby klucza API i nie korzysta z IAM w GCP.

## Źródła

- Quickstart Gemini w Vertex AI (ADC, zmienne środowiskowe): https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start
- Data governance i zero data retention: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/data-governance
- Cennik Gemini Developer API (warunki darmowego tieru): https://ai.google.dev/gemini-api/docs/pricing
- Lokalizacje i endpointy (global, regionalne, wielo-regionalne `eu`): https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/locations
- Wersje modeli i daty wycofania (modele 2.5 wycofane 2026-10-20): https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/model-versions
- Cennik Vertex AI: https://docs.cloud.google.com/vertex-ai/generative-ai/pricing
- Poziomy `thinking_level` dla Gemini 3: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/thinking
