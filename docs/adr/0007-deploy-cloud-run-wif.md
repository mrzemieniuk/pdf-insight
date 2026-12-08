# ADR 0007: Deploy na Cloud Run przez Workload Identity Federation

- Status: przyjęta
- Data: 2026-12-08

## Kontekst

Backend ma działać publicznie przez co najmniej 14 dni, wdrażany z GitHub Actions, bez długożyjących kluczy. Endpoint jest anonimowy i płaci za model (około 4 centów za analizę, ADR 0006), więc ważne są trzy rzeczy: kto może wdrażać, kto może wywoływać model i ile maksymalnie można wydać. Konfigurację GCP robi programista jednorazowym skryptem; Claude jej nie uruchamia.

## Decyzja

**Dwa konta serwisowe o minimalnych rolach**

| Konto | Do czego | Role |
|---|---|---|
| `pdf-insight-api` (uruchomieniowe) | tożsamość usługi Cloud Run, wywołuje Gemini przez ADC | tylko `roles/aiplatform.user` na projekcie |
| `pdf-insight-deployer` (deploy) | tożsamość GitHub Actions | `roles/run.admin` na projekcie (wymagane do wdrożenia i ustawienia dostępu), `roles/artifactregistry.writer` tylko na jednym repozytorium obrazów, `roles/iam.serviceAccountUser` tylko na koncie uruchomieniowym |

Brak kluczy JSON: GitHub uwierzytelnia się przez Workload Identity Federation (WIF), a akcja `google-github-actions/auth` wymienia token OIDC na krótkotrwały token konta deployu.

**WIF ograniczone do jednego repozytorium i jednej gałęzi.** Dostawca WIF ma warunek atrybutu (wymóg z dokumentacji akcji `auth`): `assertion.repository_id == '<ID>' && assertion.ref == 'refs/heads/main'`. Stały numer repozytorium zamiast nazwy chroni przed przejęciem nazwy po usunięciu lub zmianie repozytorium. Warunek na `refs/heads/main` oznacza, że token z gałęzi PR nie może wdrażać ani wypchnąć obrazu. Rolę `roles/iam.workloadIdentityUser` na koncie deployu dostaje wyłącznie ta pula, ograniczona do repozytorium.

**Dostęp publiczny przez `--no-invoker-iam-check`.** Dokumentacja Cloud Run zaleca to rozwiązanie zamiast roli `allUsers`, a wskazuje je wprost dla projektów pod ograniczeniem domen (domain restricted sharing), które blokuje `allUsers`. Twoje konto jest w domenie firmowej, więc to działa niezależnie od polityki organizacji.

**Limity Cloud Run:** `max-instances=2`, `min-instances=0`, `concurrency=2`, 1 CPU, 512 MiB, `--cpu-boost`, limit czasu żądania 35 s (budżet analizy to 28 s, ADR 0006). Przy czasie analizy około 14 s daje to najwyżej około 17 analiz na minutę, czyli około $0,7 na minutę przy trwałym, rozproszonym ataku. Rate limit w aplikacji (10 na minutę na adres) jest przybliżony, bo działa w pamięci instancji (ADR 0004, `ARCHITECTURE.md`).

**Koszty:** budżet z alertami przy 50, 90 i 100% (e-mail do administratorów konta rozliczeniowego). Budżet tylko alarmuje, nie wyłącza usługi. Zostaje ryzyko, że trwały atak między alertem a reakcją kosztuje kilkadziesiąt dolarów na godzinę; przyjmujemy je świadomie na czas demo i ograniczamy `max-instances` i `concurrency`. Automatyczne wyłączanie po przekroczeniu budżetu (Pub/Sub plus funkcja) pomijamy jako zbyt rozbudowane.

**Cache Vertex wyłączony** na poziomie projektu (`PATCH .../projects/PROJECT_ID/cacheConfig` z `{"disableCache": true}`), żeby treść dokumentów nie była buforowana (ADR 0002). Wymaga roli `roles/aiplatform.admin` na koncie programisty.

**Łańcuch dostaw GitHub Actions.** Każda akcja zewnętrzna jest przypięta po pełnym SHA commita (z komentarzem z wersją), a nie po tagu. Powód: 19 marca 2026 atakujący przepisali 76 z 77 tagów `aquasecurity/trivy-action` na kod kradnący poświadczenia (GHSA-69fq-xp46-6x23); kto używał tagu, dostał złośliwy kod, a kto SHA sprzed ataku, był bezpieczny. Skan obrazu używa `trivy-action` v0.36.0 (wydanie niezmienne, po incydencie; zależności samej akcji są przypięte po SHA), z jawnie podaną wersją Trivy. Wdrożenie i wypchnięcie obrazu używają `gcloud` i `docker` z runnera, a nie dodatkowych akcji, żeby zmniejszyć liczbę zależności. Dependabot aktualizuje SHA akcji jako zwykłe PR-y.

**Tożsamości w sekretach.** ID projektu, nazwa dostawcy WIF i e-maile kont są sekretami GitHub Actions (zasada z `CLAUDE.md`), nie trafiają do repozytorium. Skrypt `infra/setup-gcp.sh` wypisuje wartości na standardowe wyjście, a programista wpisuje je w GitHub.

## Konsekwencje

- Po stronie GCP jest tylko to, co robi skrypt; nic nie wymaga klucza w repozytorium ani w sekretach.
- Wdrożenie następuje wyłącznie po merge'u do `main`. Zmiana pliku workflow w PR nie może wdrożyć usługi, bo token z gałęzi PR nie przejdzie warunku WIF.
- `roles/run.admin` na całym projekcie jest szerokie, ale projekt jest przeznaczony wyłącznie dla tej aplikacji. Węższa rola własna wymagałaby osobnego utrzymania.
- Pierwszy przebieg workflow może wymagać poprawek, bo skryptu i workflow nie da się w pełni sprawdzić bez prawdziwego projektu; pierwsze uruchomienie skryptu robi programista.
- `X-Forwarded-For` i zimny start sprawdzamy po wdrożeniu na publicznym adresie (`curl`).

## Alternatywy

- **Rola `allUsers` na usłudze.** Odrzucona: blokuje ją polityka ograniczenia domen, a `--no-invoker-iam-check` jest zalecaną drogą.
- **Klucz JSON konta serwisowego w sekrecie GitHub.** Odrzucony: długożyjący sekret, dokładnie to, czego unikamy (ADR 0002).
- **Bezpośrednie WIF bez konta serwisowego.** Działa, ale uprawnienia nadawane są bezpośrednio podmiotowi federacyjnemu i trudniej je audytować niż rolę na koncie serwisowym.
- **Akcja `deploy-cloudrun`.** Odrzucona: dodatkowa zależność zewnętrzna, a `gcloud run deploy` na runnerze robi to samo z jawnymi flagami.
- **Terraform.** Odrzucony: dla jednorazowej konfiguracji jednego projektu skrypt jest krótszy i czytelniejszy.

## Źródła

- Publiczny dostęp do usługi (`--no-invoker-iam-check`, ograniczenie domen): https://docs.cloud.google.com/run/docs/authenticating/public
- Wyłączanie cache Vertex (`cacheConfig`, `disableCache`, wymagana rola): https://docs.cloud.google.com/vertex-ai/generative-ai/docs/data-governance
- WIF dla GitHub Actions (pula, dostawca, obowiązkowy warunek atrybutu, uprawnienia `id-token`): https://github.com/google-github-actions/auth
- Flagi `gcloud run deploy`: https://docs.cloud.google.com/sdk/gcloud/reference/run/deploy
- Budżety (`gcloud billing budgets create`, kwota w walucie konta rozliczeniowego, `--threshold-rule`): https://docs.cloud.google.com/sdk/gcloud/reference/billing/budgets/create
- Przejęcie tagów Trivy i zalecane przypięcie po SHA: https://github.com/aquasecurity/trivy/security/advisories/GHSA-69fq-xp46-6x23
- Regiony Cloud Run (`europe-central2`, Warszawa): https://docs.cloud.google.com/run/docs/locations
