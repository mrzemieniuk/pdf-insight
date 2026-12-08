#!/usr/bin/env bash
#
# One-off GCP setup for PDF Insight. Run by the project owner, never by Claude.
# What it does and why: infra/README.md and docs/adr/0007-deploy-cloud-run-wif.md.
#
#   PROJECT_ID=my-project BILLING_ACCOUNT_ID=XXXXXX-XXXXXX-XXXXXX BUDGET_AMOUNT=10 \
#     infra/setup-gcp.sh [--dry-run]
#
# Idempotent: existing resources are kept (and the WIF provider is brought in line with this
# script). Creates no keys and writes nothing to disk except a temporary cleanup policy file.
# Values for the GitHub secrets are printed to the terminal at the end.
#
# Written for bash 3.2 (the macOS default).

set -euo pipefail

usage() {
  cat <<'EOF'
Usage: PROJECT_ID=... [BILLING_ACCOUNT_ID=... BUDGET_AMOUNT=...] infra/setup-gcp.sh [--dry-run]

  --dry-run   print every command without running it and without calling gcloud

Required: PROJECT_ID
Optional: BILLING_ACCOUNT_ID, BUDGET_AMOUNT (without a currency: the currency of the billing
          account is used), GITHUB_REPOSITORY, GITHUB_REPOSITORY_ID, REGION, AR_REPOSITORY,
          POOL_ID, PROVIDER_ID, RUNTIME_SA_ID, DEPLOY_SA_ID, DEPLOY_REF, CACHE_API_LOCATION
EOF
}

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help) usage; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

: "${PROJECT_ID:?Set PROJECT_ID to the GCP project id}"
GITHUB_REPOSITORY="${GITHUB_REPOSITORY:-mrzemieniuk/pdf-insight}"
REGION="${REGION:-europe-central2}"
AR_REPOSITORY="${AR_REPOSITORY:-pdf-insight}"
POOL_ID="${POOL_ID:-github}"
PROVIDER_ID="${PROVIDER_ID:-github-actions}"
RUNTIME_SA_ID="${RUNTIME_SA_ID:-pdf-insight-api}"
DEPLOY_SA_ID="${DEPLOY_SA_ID:-pdf-insight-deployer}"
DEPLOY_REF="${DEPLOY_REF:-refs/heads/main}"
BILLING_ACCOUNT_ID="${BILLING_ACCOUNT_ID:-}"
BUDGET_AMOUNT="${BUDGET_AMOUNT:-}"
# The project-wide cache setting is documented with a us-central1 endpoint. It carries no
# document data, only a configuration flag.
CACHE_API_LOCATION="${CACHE_API_LOCATION:-us-central1}"

RUNTIME_SA="${RUNTIME_SA_ID}@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOY_SA="${DEPLOY_SA_ID}@${PROJECT_ID}.iam.gserviceaccount.com"
BUDGET_NAME="PDF Insight monthly"
POLICY_FILE=""

log() { printf '\n==> %s\n' "$*"; }
note() { printf '    %s\n' "$*"; }

# Print the command; run it unless this is a dry run.
run() {
  # The command line goes to stderr so that redirecting the command's own output
  # (">/dev/null") never hides what is being run.
  {
    printf '+'
    printf ' %q' "$@"
    printf '\n'
  } >&2
  if [ "$DRY_RUN" -eq 0 ]; then
    "$@"
  fi
}

# A new service account or binding can take a few seconds to become visible.
retry() {
  local attempt=1
  while ! run "$@"; do
    if [ "$DRY_RUN" -eq 1 ] || [ "$attempt" -ge 6 ]; then
      return 1
    fi
    note "not ready yet, retrying in 5 s (attempt $attempt of 6)"
    attempt=$((attempt + 1))
    sleep 5
  done
}

# True when the resource is missing or this is a dry run (so the create command is shown).
missing() {
  if [ "$DRY_RUN" -eq 1 ]; then
    return 0
  fi
  ! "$@" >/dev/null 2>&1
}

cleanup() {
  if [ -n "$POLICY_FILE" ] && [ -f "$POLICY_FILE" ]; then
    rm -f "$POLICY_FILE"
  fi
}
trap cleanup EXIT

if [ "$DRY_RUN" -eq 1 ]; then
  log "DRY RUN: nothing is executed and gcloud is not called"
  PROJECT_NUMBER="<PROJECT_NUMBER>"
  REPO_ID="${GITHUB_REPOSITORY_ID:-<GITHUB_REPOSITORY_ID>}"
else
  command -v gcloud >/dev/null 2>&1 || { echo "gcloud is not installed" >&2; exit 1; }
  ACCOUNT="$(gcloud auth list --filter=status:ACTIVE --format='value(account)')"
  [ -n "$ACCOUNT" ] || { echo "No active gcloud account. Run: gcloud auth login" >&2; exit 1; }
  IMPERSONATED="$(gcloud config get-value auth/impersonate_service_account 2>/dev/null || true)"
  if [ -n "$IMPERSONATED" ]; then
    echo "gcloud is impersonating a service account. Unset it first:" >&2
    echo "  gcloud config unset auth/impersonate_service_account" >&2
    exit 1
  fi
  log "Project $PROJECT_ID, account $ACCOUNT"
  PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"

  REPO_ID="${GITHUB_REPOSITORY_ID:-}"
  if [ -z "$REPO_ID" ] && command -v gh >/dev/null 2>&1; then
    REPO_ID="$(gh api "repos/${GITHUB_REPOSITORY}" --jq .id 2>/dev/null || true)"
  fi
  case "$REPO_ID" in
    '' | *[!0-9]*)
      echo "Set GITHUB_REPOSITORY_ID to the numeric id of ${GITHUB_REPOSITORY}" >&2
      echo "  gh api repos/${GITHUB_REPOSITORY} --jq .id" >&2
      exit 1
      ;;
  esac
fi

# --- 1. APIs -----------------------------------------------------------------------------------
log "Enabling APIs"
run gcloud services enable \
  run.googleapis.com \
  artifactregistry.googleapis.com \
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  sts.googleapis.com \
  cloudresourcemanager.googleapis.com \
  aiplatform.googleapis.com \
  billingbudgets.googleapis.com \
  --project "$PROJECT_ID"

# --- 2. Artifact Registry ----------------------------------------------------------------------
log "Artifact Registry repository $AR_REPOSITORY in $REGION"
if missing gcloud artifacts repositories describe "$AR_REPOSITORY" \
  --location "$REGION" --project "$PROJECT_ID"; then
  run gcloud artifacts repositories create "$AR_REPOSITORY" \
    --repository-format docker \
    --location "$REGION" \
    --description "PDF Insight backend images" \
    --project "$PROJECT_ID"
else
  note "exists, kept"
fi

# Keep the five newest images; delete anything else older than 30 days (a keep policy wins over
# a delete policy). This keeps storage inside the free tier.
log "Cleanup policy for old images"
if [ "$DRY_RUN" -eq 0 ]; then
  POLICY_FILE="$(mktemp)"
  cat >"$POLICY_FILE" <<'EOF'
[
  {"name": "delete-old", "action": {"type": "Delete"}, "condition": {"olderThan": "30d"}},
  {"name": "keep-recent", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 5}}
]
EOF
else
  POLICY_FILE="<policy.json>"
fi
run gcloud artifacts repositories set-cleanup-policies "$AR_REPOSITORY" \
  --location "$REGION" --project "$PROJECT_ID" --policy "$POLICY_FILE"
if [ "$DRY_RUN" -eq 1 ]; then POLICY_FILE=""; fi

# --- 3. Service accounts -----------------------------------------------------------------------
log "Runtime service account $RUNTIME_SA (only calls Gemini)"
if missing gcloud iam service-accounts describe "$RUNTIME_SA" --project "$PROJECT_ID"; then
  run gcloud iam service-accounts create "$RUNTIME_SA_ID" \
    --display-name "PDF Insight API (Cloud Run runtime)" --project "$PROJECT_ID"
else
  note "exists, kept"
fi
retry gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member "serviceAccount:${RUNTIME_SA}" --role roles/aiplatform.user --condition None \
  >/dev/null

log "Deploy service account $DEPLOY_SA (used by GitHub Actions)"
if missing gcloud iam service-accounts describe "$DEPLOY_SA" --project "$PROJECT_ID"; then
  run gcloud iam service-accounts create "$DEPLOY_SA_ID" \
    --display-name "PDF Insight deployer (GitHub Actions)" --project "$PROJECT_ID"
else
  note "exists, kept"
fi
retry gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member "serviceAccount:${DEPLOY_SA}" --role roles/run.admin --condition None >/dev/null
retry gcloud artifacts repositories add-iam-policy-binding "$AR_REPOSITORY" \
  --location "$REGION" --project "$PROJECT_ID" \
  --member "serviceAccount:${DEPLOY_SA}" --role roles/artifactregistry.writer >/dev/null
# The deployer may only act as the runtime account, not as any other account.
retry gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" --project "$PROJECT_ID" \
  --member "serviceAccount:${DEPLOY_SA}" --role roles/iam.serviceAccountUser >/dev/null

# --- 4. Workload Identity Federation -----------------------------------------------------------
log "Workload Identity pool $POOL_ID"
if missing gcloud iam workload-identity-pools describe "$POOL_ID" \
  --location global --project "$PROJECT_ID"; then
  run gcloud iam workload-identity-pools create "$POOL_ID" \
    --location global --display-name "GitHub Actions" --project "$PROJECT_ID"
else
  note "exists, kept"
fi

# Only tokens of this repository (by its stable numeric id, which survives a rename or a re-created
# name) and only from the deploy branch can use the pool.
CONDITION="assertion.repository_id == '${REPO_ID}' && assertion.ref == '${DEPLOY_REF}'"
MAPPING="google.subject=assertion.sub,attribute.repository=assertion.repository"
MAPPING="${MAPPING},attribute.repository_id=assertion.repository_id,attribute.ref=assertion.ref"
log "Workload Identity provider $PROVIDER_ID (condition: repository id $REPO_ID, ref $DEPLOY_REF)"
if missing gcloud iam workload-identity-pools providers describe "$PROVIDER_ID" \
  --workload-identity-pool "$POOL_ID" --location global --project "$PROJECT_ID"; then
  run gcloud iam workload-identity-pools providers create-oidc "$PROVIDER_ID" \
    --workload-identity-pool "$POOL_ID" --location global --project "$PROJECT_ID" \
    --display-name "GitHub Actions" \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "$MAPPING" \
    --attribute-condition "$CONDITION"
else
  note "exists, bringing the mapping and condition in line with this script"
  run gcloud iam workload-identity-pools providers update-oidc "$PROVIDER_ID" \
    --workload-identity-pool "$POOL_ID" --location global --project "$PROJECT_ID" \
    --attribute-mapping "$MAPPING" \
    --attribute-condition "$CONDITION"
fi

PRINCIPAL="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global"
PRINCIPAL="${PRINCIPAL}/workloadIdentityPools/${POOL_ID}/attribute.repository/${GITHUB_REPOSITORY}"
retry gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --project "$PROJECT_ID" \
  --member "$PRINCIPAL" --role roles/iam.workloadIdentityUser >/dev/null

# --- 5. Vertex AI (Agent Platform) caching off -------------------------------------------------
log "Turning off Gemini data caching for the project (needs roles/aiplatform.admin)"
CACHE_URL="https://${CACHE_API_LOCATION}-aiplatform.googleapis.com/v1/projects/${PROJECT_ID}/cacheConfig"
CACHE_BODY="{\"name\": \"projects/${PROJECT_ID}/cacheConfig\", \"disableCache\": true}"
if [ "$DRY_RUN" -eq 1 ]; then
  echo "+ curl -X PATCH -H 'Authorization: Bearer <token>' -H 'Content-Type: application/json'" \
    "$CACHE_URL -d '$CACHE_BODY'"
else
  TOKEN="$(gcloud auth print-access-token)"
  # The token is passed through a pipe, not on the command line, so it stays out of `ps`.
  curl -sS -X PATCH -H @<(printf 'Authorization: Bearer %s' "$TOKEN") \
    -H 'Content-Type: application/json' "$CACHE_URL" -d "$CACHE_BODY" >/dev/null
  STATE="$(curl -sS -H @<(printf 'Authorization: Bearer %s' "$TOKEN") "$CACHE_URL")"
  case "$STATE" in
    *'"disableCache": true'* | *'"disableCache":true'*) note "caching is off" ;;
    *) echo "WARNING: could not confirm that caching is off. Check the project setting." >&2 ;;
  esac
  unset TOKEN
fi

# --- 6. Budget ---------------------------------------------------------------------------------
log "Budget alerts"
if [ -n "$BILLING_ACCOUNT_ID" ] && [ -n "$BUDGET_AMOUNT" ]; then
  EXISTING=""
  if [ "$DRY_RUN" -eq 0 ]; then
    EXISTING="$(gcloud billing budgets list --billing-account "$BILLING_ACCOUNT_ID" \
      --filter "displayName=\"${BUDGET_NAME}\"" --format 'value(name)')"
  fi
  if [ -z "$EXISTING" ]; then
    run gcloud billing budgets create \
      --billing-account "$BILLING_ACCOUNT_ID" \
      --display-name "$BUDGET_NAME" \
      --budget-amount "$BUDGET_AMOUNT" \
      --filter-projects "projects/${PROJECT_NUMBER}" \
      --threshold-rule percent=0.5 \
      --threshold-rule percent=0.9 \
      --threshold-rule percent=1.0
    note "A budget only alerts (e-mail to the billing administrators). It does not stop the service."
  else
    note "a budget named '${BUDGET_NAME}' exists, kept (edit its amount in the console if needed)"
  fi
else
  note "skipped: set BILLING_ACCOUNT_ID and BUDGET_AMOUNT to create budget alerts"
fi

# --- 7. Values for GitHub ----------------------------------------------------------------------
PROVIDER="projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/providers/${PROVIDER_ID}"
log "Done. Set these four GitHub Actions secrets (do not paste them into chat or into files):"
cat <<EOF

  GCP_PROJECT_ID                  = ${PROJECT_ID}
  GCP_WORKLOAD_IDENTITY_PROVIDER  = ${PROVIDER}
  GCP_DEPLOY_SERVICE_ACCOUNT      = ${DEPLOY_SA}
  GCP_RUNTIME_SERVICE_ACCOUNT     = ${RUNTIME_SA}

With the GitHub CLI:

  gh secret set GCP_PROJECT_ID --repo ${GITHUB_REPOSITORY} --body '${PROJECT_ID}'
  gh secret set GCP_WORKLOAD_IDENTITY_PROVIDER --repo ${GITHUB_REPOSITORY} --body '${PROVIDER}'
  gh secret set GCP_DEPLOY_SERVICE_ACCOUNT --repo ${GITHUB_REPOSITORY} --body '${DEPLOY_SA}'
  gh secret set GCP_RUNTIME_SERVICE_ACCOUNT --repo ${GITHUB_REPOSITORY} --body '${RUNTIME_SA}'

EOF
