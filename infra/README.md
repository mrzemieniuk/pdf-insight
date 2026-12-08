# Infrastruktura GCP

Jednorazowa konfiguracja projektu GCP dla backendu. Skrypt uruchamia programista na swoim koncie; Claude go przygotowuje, ale nie uruchamia (`gcloud` jest dla niego zablokowany). Decyzje i uzasadnienia: [ADR 0007](../docs/adr/0007-deploy-cloud-run-wif.md).

## Co robi `setup-gcp.sh`

Idempotentny: można go uruchomić ponownie, istniejące zasoby są pomijane.

1. Włącza API: Cloud Run, Artifact Registry, IAM, IAM Credentials, STS, Agent Platform (dawniej Vertex AI), Billing Budgets.
2. Tworzy repozytorium Artifact Registry z polityką czyszczenia (zostają najnowsze obrazy).
3. Tworzy konto uruchomieniowe `pdf-insight-api` (tylko `roles/aiplatform.user`) i konto deployu `pdf-insight-deployer` (`roles/run.admin`, zapis do tego jednego repozytorium obrazów, `serviceAccountUser` tylko na koncie uruchomieniowym).
4. Tworzy pulę i dostawcę Workload Identity Federation z warunkiem: to repozytorium (po stałym numerze) i gałąź `refs/heads/main`.
5. Wyłącza cache Vertex AI w projekcie.
6. Tworzy budżet z alertami przy 50, 90 i 100%.
7. Wypisuje wartości sekretów GitHub oraz gotowe polecenia `gh secret set`.

Skrypt nie tworzy żadnych kluczy i nie zapisuje niczego do pliku. Wszystkie wartości wypisuje na standardowe wyjście.

## Wymagania

- Konto z rolą **Owner** projektu (lub równoważnymi: Service Usage Admin, IAM Admin, Cloud Run Admin, Artifact Registry Admin, Workload Identity Pool Admin).
- Rola **Agent Platform Administrator** (`roles/aiplatform.admin`) do wyłączenia cache.
- Rola **Billing Account Administrator** (lub twórca budżetów) na koncie rozliczeniowym, jeśli podajesz budżet.
- Zalogowany `gcloud` na to konto (zwykłe `gcloud auth login`, bez podszywania się). Opcjonalnie `gh` do odczytu numeru repozytorium.

## Użycie

Najpierw sprawdź, co skrypt zrobi, nic nie zmieniając:

```bash
PROJECT_ID=twoj-projekt BILLING_ACCOUNT_ID=XXXXXX-XXXXXX-XXXXXX BUDGET_AMOUNT=10 infra/setup-gcp.sh --dry-run
```

Potem uruchom naprawdę:

```bash
PROJECT_ID=twoj-projekt BILLING_ACCOUNT_ID=XXXXXX-XXXXXX-XXXXXX BUDGET_AMOUNT=10 infra/setup-gcp.sh
```

| Zmienna | Znaczenie |
|---|---|
| `PROJECT_ID` | ID projektu GCP (wymagane) |
| `BILLING_ACCOUNT_ID` | ID konta rozliczeniowego (wymagane przy budżecie; bez niego budżet jest pomijany) |
| `BUDGET_AMOUNT` | kwota miesięczna w walucie konta rozliczeniowego, np. `10` |
| `GITHUB_REPOSITORY` | domyślnie `mrzemieniuk/pdf-insight` |
| `GITHUB_REPOSITORY_ID` | stały numer repozytorium; jeśli nie podasz, skrypt pobierze go przez `gh api` |
| `REGION` | domyślnie `europe-central2` |

## Sekrety GitHub

Po uruchomieniu skrypt wypisze cztery wartości. Wpisz je w repozytorium (Settings → Secrets and variables → Actions → Secrets) albo poleceniami, które skrypt wypisze. **Nie wklejaj ich do czatu ani do plików w repozytorium.**

| Sekret | Wartość |
|---|---|
| `GCP_PROJECT_ID` | ID projektu |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | pełna nazwa dostawcy WIF |
| `GCP_DEPLOY_SERVICE_ACCOUNT` | e-mail konta `pdf-insight-deployer` |
| `GCP_RUNTIME_SERVICE_ACCOUNT` | e-mail konta `pdf-insight-api` |

Workflow `deploy-backend.yml` zawodzi na kroku uwierzytelnienia, dopóki te sekrety nie są ustawione. To bezpieczne: nic się nie wdraża.

## Po wdrożeniu

- Zmienna (nie sekret) `VITE_API_URL` w repozytorium z adresem usługi Cloud Run, dla frontendu (Etap 6).
- Alerty budżetu przychodzą e-mailem do administratorów konta rozliczeniowego. Budżet **tylko alarmuje**, nie wyłącza usługi.
- Jeśli będziesz chciał to wszystko usunąć: usuń usługę Cloud Run, repozytorium Artifact Registry, pulę WIF, oba konta serwisowe i budżet (skrypt nie ma trybu usuwania).
