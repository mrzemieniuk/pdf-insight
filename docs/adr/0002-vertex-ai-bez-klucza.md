# ADR 0002: Gemini przez Vertex AI, bez klucza API

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

Klucz API we frontendzie lub w historii repozytorium dyskwalifikuje. Testowy dokument jest oznaczony jako poufny, a w darmowym tierze Gemini Developer API dane mogą być używane do ulepszania produktów Google.

## Decyzja

Gemini wywołujemy przez Vertex AI we własnym projekcie GCP. Backend uwierzytelnia się Application Default Credentials: na Cloud Run jest to service account usługi z rolą `roles/aiplatform.user`, lokalnie `gcloud auth application-default login`. SDK `google-genai` w trybie Vertex (`GOOGLE_GENAI_USE_VERTEXAI=true`). Klucz API nie istnieje w żadnym miejscu.

Wyłączamy cache danych dla modeli Google na poziomie projektu, żeby treść dokumentów nie była przechowywana dłużej niż wymaga tego obsługa żądania.

## Konsekwencje

- Nie ma sekretu, który mógłby wyciec do repozytorium, logów CI lub frontendu.
- Warunki Google Cloud: dane klientów nie są używane do trenowania modeli bez zgody.
- Pozostaje logowanie promptów przez Google w celu wykrywania nadużyć. Opisujemy to w README i w komunikacie przed wgraniem pliku.
- Odstępstwo od briefu: brief zakłada, że wystarczą darmowe limity API. Vertex AI jest płatny i wymaga konta rozliczeniowego. Przyjmujemy to świadomie, żeby poufny dokument nie trafiał do darmowego tieru, a koszt ograniczamy budget alertem, `max-instances` i limitami w aplikacji.
- Lokalizacja: `GOOGLE_CLOUD_LOCATION=global` nie gwarantuje przetwarzania w UE. Region (i model dostępny w tym regionie) wybieramy w Etapie 3; jeśli zostaje `global`, opisujemy to w README.
- Płatność za tokeny; przy ruchu demo to kwoty groszowe. Konkretną cenę sprawdzamy przy wyborze modelu w Etapie 3.

## Alternatywy

- **Klucz Gemini Developer API w Secret Manager.** Darmowy, ale to wciąż długożyjący sekret, a w darmowym tierze dane mogą trafić do ulepszania produktów.
- **Inny dostawca (OpenAI, Anthropic).** Wymagałby klucza API i nie korzysta z IAM w GCP.

## Źródła

- Quickstart Gemini w Vertex AI (ADC, zmienne środowiskowe): https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start
- Data governance i zero data retention: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/data-governance
- Cennik Gemini Developer API (warunki darmowego tieru): https://ai.google.dev/gemini-api/docs/pricing
