#!/usr/bin/env bash
set -euo pipefail

PROVIDER_VARS=(PLATFORM_ADMIN_EMAILS SCHOOL_ADMIN_EMAILS SCHOOL_EMAIL_DOMAIN SAFE_BROWSING_API_KEY OPEN_REGISTRATION)
if [[ -n "${ENV_FILE:-}" ]]; then
  [[ -f "$ENV_FILE" ]] || { echo "ENV_FILE $ENV_FILE not found"; exit 1; }
  for v in "${PROVIDER_VARS[@]}"; do
    if [[ -z "${!v:-}" ]]; then
      line="$(grep -E "^${v}=" "$ENV_FILE" | tail -1 || true)"
      if [[ -n "$line" ]]; then
        val="${line#*=}"; val="${val%\"}"; val="${val#\"}"
        if [[ "$v" == "SMTP_URL" && "$val" == *localhost* ]]; then continue; fi
        printf -v "$v" '%s' "$val"
      fi
    fi
  done
fi

: "${PROJECT_ID:?Set PROJECT_ID}"
REGION="${REGION:-asia-northeast3}"          # Seoul. us-central1 is ~15-20% cheaper.
PREFIX="${PREFIX:-wicky}"
SQL_INSTANCE="${SQL_INSTANCE:-${PREFIX}-pg}"
SQL_TIER="${SQL_TIER:-db-f1-micro}"
BUCKET="${BUCKET:-${PROJECT_ID}-${PREFIX}-files}"
REPO="${REPO:-${PREFIX}}"
EMAIL_FROM="${EMAIL_FROM:-WickyChat <no-reply@example.com>}"
WEB_MIN="${WEB_MIN:-1}"
SHARED="${SHARED_PREFIX:-}"
has() { exists gcloud secrets describe "$1"; }
pick() { if has "${PREFIX}-$1"; then echo "${PREFIX}-$1"; elif [[ -n "$SHARED" ]] && has "${SHARED}-$1"; then echo "${SHARED}-$1"; fi; }
TAG="${TAG:-$(git rev-parse --short HEAD 2>/dev/null || date +%s)}"
DRY_RUN="${DRY_RUN:-0}"

API_SA="${PREFIX}-api@${PROJECT_ID}.iam.gserviceaccount.com"
WEB_SA="${PREFIX}-web@${PROJECT_ID}.iam.gserviceaccount.com"
PLUGINS_SA="${PREFIX}-plugins@${PROJECT_ID}.iam.gserviceaccount.com"
REGISTRY="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}"
CONNECTION="${PROJECT_ID}:${REGION}:${SQL_INSTANCE}"

run() {
  echo "+ $*"
  if [[ "$DRY_RUN" != "1" ]]; then "$@"; fi
}
exists() { [[ "$DRY_RUN" == "1" ]] && return 1; "$@" >/dev/null 2>&1; }
secret() {
  local name="$1" value="$2"
  if exists gcloud secrets describe "$name" --project "$PROJECT_ID"; then
    [[ "${3:-}" == "update" ]] || return 0
    echo "+ gcloud secrets versions add $name (value hidden)"
    [[ "$DRY_RUN" == "1" ]] || printf '%s' "$value" | gcloud secrets versions add "$name" --project "$PROJECT_ID" --data-file=-
    return 0
  fi
  echo "+ gcloud secrets create $name (value hidden)"
  if [[ "$DRY_RUN" != "1" ]]; then
    printf '%s' "$value" | gcloud secrets create "$name" --project "$PROJECT_ID" --replication-policy=automatic --data-file=-
  fi
}

cd "$(dirname "$0")/../.."
[[ "$DRY_RUN" == "1" ]] || command -v gcloud >/dev/null || { echo "gcloud CLI not found. Install it: https://cloud.google.com/sdk/docs/install"; exit 1; }
run gcloud config set project "$PROJECT_ID"

echo "== APIs"
run gcloud services enable run.googleapis.com sqladmin.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com cloudbuild.googleapis.com storage.googleapis.com \
  iamcredentials.googleapis.com translate.googleapis.com

echo "== Artifact Registry"
exists gcloud artifacts repositories describe "$REPO" --location "$REGION" ||
  run gcloud artifacts repositories create "$REPO" --repository-format=docker --location "$REGION"

echo "== Service accounts"
for sa in api web plugins; do
  exists gcloud iam service-accounts describe "${PREFIX}-${sa}@${PROJECT_ID}.iam.gserviceaccount.com" ||
    run gcloud iam service-accounts create "${PREFIX}-${sa}" --display-name "WickyChat ${sa}"
done
for role in roles/cloudsql.client roles/secretmanager.secretAccessor; do
  run gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:${API_SA}" --role "$role" --condition=None --quiet >/dev/null
done
for role in roles/cloudsql.client roles/secretmanager.secretAccessor roles/cloudtranslate.user; do
  run gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:${PLUGINS_SA}" --role "$role" --condition=None --quiet >/dev/null
done
run gcloud iam service-accounts add-iam-policy-binding "$API_SA" --member "serviceAccount:${API_SA}" --role roles/iam.serviceAccountTokenCreator --quiet >/dev/null

BUILD_PROJECT_NUMBER="$( [[ "$DRY_RUN" == "1" ]] && echo 0 || gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
run gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member "serviceAccount:${BUILD_PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role roles/cloudbuild.builds.builder --condition=None --quiet >/dev/null

echo "== Cloud Storage"
exists gcloud storage buckets describe "gs://${BUCKET}" ||
  run gcloud storage buckets create "gs://${BUCKET}" --location "$REGION" --uniform-bucket-level-access --public-access-prevention
run gcloud storage buckets add-iam-policy-binding "gs://${BUCKET}" --member "serviceAccount:${API_SA}" --role roles/storage.objectAdmin --quiet >/dev/null

echo "== Cloud SQL (this takes ~10 minutes the first time)"
if ! exists gcloud sql instances describe "$SQL_INSTANCE"; then
  run gcloud sql instances create "$SQL_INSTANCE" --database-version=POSTGRES_17 --edition=ENTERPRISE \
    --tier="$SQL_TIER" --region="$REGION" --storage-size=10 --storage-auto-increase \
    --backup-start-time=18:00 --database-flags=cloudsql.iam_authentication=off
fi
exists gcloud sql databases describe wicky --instance "$SQL_INSTANCE" || run gcloud sql databases create wicky --instance "$SQL_INSTANCE"
if ! exists gcloud secrets describe "${PREFIX}-database-url"; then
  DB_PASSWORD="$(openssl rand -hex 24)"
  echo "+ gcloud sql users create wicky --instance $SQL_INSTANCE --password (hidden)"
  [[ "$DRY_RUN" == "1" ]] || gcloud sql users create wicky --instance "$SQL_INSTANCE" --password "$DB_PASSWORD"
  secret "${PREFIX}-database-url" "postgres://wicky:${DB_PASSWORD}@localhost/wicky"
fi

echo "== Secrets"
secret "${PREFIX}-encryption-key" "$(openssl rand -base64 32)"
secret "${PREFIX}-internal-token" "$(openssl rand -hex 32)"
secret "${PREFIX}-official-plugins-key" "$(openssl rand -hex 32)"
EMAIL_PROVIDER=console

OPTIONAL_SECRETS=""
if [[ -n "${SAFE_BROWSING_API_KEY:-}" ]]; then secret "${PREFIX}-safe-browsing-api-key" "$SAFE_BROWSING_API_KEY" update; fi
if exists gcloud secrets describe "${PREFIX}-safe-browsing-api-key"; then
  OPTIONAL_SECRETS="${OPTIONAL_SECRETS},SAFE_BROWSING_API_KEY=${PREFIX}-safe-browsing-api-key:latest"
fi

echo "== Build API image"
BUILD_DIR="$(mktemp -d)"
trap 'rm -rf "$BUILD_DIR"' EXIT
cat > "$BUILD_DIR/api.yaml" <<EOF
steps:
  - name: gcr.io/cloud-builders/docker
    args: [build, -f, infra/docker/api.Dockerfile, -t, ${REGISTRY}/api:${TAG}, .]
images: [${REGISTRY}/api:${TAG}]
timeout: 1800s
EOF
run gcloud builds submit --region "$REGION" --config "$BUILD_DIR/api.yaml" .

SECRETS_API="DATABASE_URL=${PREFIX}-database-url:latest,ENCRYPTION_KEY=${PREFIX}-encryption-key:latest,INTERNAL_TOKEN=${PREFIX}-internal-token:latest,OFFICIAL_PLUGINS_KEY=${PREFIX}-official-plugins-key:latest"
LK="$(pick livekit-url)"
if [[ -n "$LK" ]]; then
  LK="${LK%-livekit-url}"
  SECRETS_API="${SECRETS_API},LIVEKIT_URL=${LK}-livekit-url:latest,LIVEKIT_API_KEY=${LK}-livekit-key:latest,LIVEKIT_API_SECRET=${LK}-livekit-secret:latest"
  echo "   Voice calls enabled (LiveKit)."
else
  echo "   No LiveKit server yet: voice calls will show as unavailable. Run infra/livekit/deploy.sh to enable them."
fi
SECRETS_API="${SECRETS_API}${OPTIONAL_SECRETS}"

echo "== Migrate database"
exists gcloud run jobs describe "${PREFIX}-migrate" --region "$REGION" && JOB_CMD=update || JOB_CMD=create
run gcloud run jobs "$JOB_CMD" "${PREFIX}-migrate" --region "$REGION" --image "${REGISTRY}/api:${TAG}" \
  --service-account "$API_SA" --set-cloudsql-instances "$CONNECTION" --command node --args dist/migrate.js \
  --set-env-vars "NODE_ENV=production,PGHOST=/cloudsql/${CONNECTION}" --set-secrets "$SECRETS_API" --max-retries 0
run gcloud run jobs execute "${PREFIX}-migrate" --region "$REGION" --wait

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)' 2>/dev/null || echo PROJECT_NUMBER)"
if [[ -z "${WEB_URL:-}" && "$DRY_RUN" != "1" ]]; then
  WEB_URL="$(gcloud run services describe "${PREFIX}-api" --region "$REGION" --format=json 2>/dev/null |
    python3 -c 'import json,sys
try:
  env=json.load(sys.stdin)["spec"]["template"]["spec"]["containers"][0].get("env",[])
  print(next((e["value"] for e in env if e.get("name")=="WEB_ORIGIN"),""))
except Exception: print("")' || true)"
fi
WEB_URL="${WEB_URL:-https://${PREFIX}-web-${PROJECT_NUMBER}.${REGION}.run.app}"
API_URL="https://${PREFIX}-api-${PROJECT_NUMBER}.${REGION}.run.app"
PLUGINS_URL="https://${PREFIX}-plugins-${PROJECT_NUMBER}.${REGION}.run.app"

echo "== Build and deploy the official plugins (${PLUGINS_URL})"
cat > "$BUILD_DIR/plugins.yaml" <<EOF
steps:
  - name: gcr.io/cloud-builders/docker
    args: [build, -f, infra/docker/plugins.Dockerfile, -t, ${REGISTRY}/plugins:${TAG}, .]
images: [${REGISTRY}/plugins:${TAG}]
timeout: 1800s
EOF
run gcloud builds submit --region "$REGION" --config "$BUILD_DIR/plugins.yaml" .
run gcloud run deploy "${PREFIX}-plugins" --region "$REGION" --image "${REGISTRY}/plugins:${TAG}" \
  --service-account "$PLUGINS_SA" --add-cloudsql-instances "$CONNECTION" \
  --allow-unauthenticated --port 8080 --cpu 1 --memory 256Mi --min-instances 0 --max-instances 2 \
  --cpu-boost --set-env-vars "NODE_ENV=production,PGHOST=/cloudsql/${CONNECTION}" \
  --set-secrets "DATABASE_URL=${PREFIX}-database-url:latest,OFFICIAL_PLUGINS_KEY=${PREFIX}-official-plugins-key:latest"

echo "== Deploy API (${API_URL})"
run gcloud run deploy "${PREFIX}-api" --region "$REGION" --image "${REGISTRY}/api:${TAG}" \
  --service-account "$API_SA" --add-cloudsql-instances "$CONNECTION" \
  --allow-unauthenticated --port 8080 --cpu 1 --memory 512Mi \
  --min-instances 1 --max-instances 1 --concurrency 500 --timeout 3600 --session-affinity \
  --cpu-boost \
  --set-env-vars "^##^NODE_ENV=production##LOG_LEVEL=info##PGHOST=/cloudsql/${CONNECTION}##WEB_ORIGIN=${WEB_URL}##PUBLIC_WS_URL=wss://${API_URL#https://}/ws##STORAGE_DRIVER=gcs##GCS_BUCKET=${BUCKET}##EMAIL_PROVIDER=${EMAIL_PROVIDER}##SKIP_EMAIL_VERIFICATION=true##EMAIL_FROM=${EMAIL_FROM}##JOBS_POLL=true##OPEN_REGISTRATION=${OPEN_REGISTRATION:-true}##BILLING_PROVIDER=none##PLATFORM_ADMIN_EMAILS=${PLATFORM_ADMIN_EMAILS:-}##SCHOOL_ADMIN_EMAILS=${SCHOOL_ADMIN_EMAILS:-teum2032@chadwickschool.org}##SCHOOL_EMAIL_DOMAIN=${SCHOOL_EMAIL_DOMAIN:-chadwickschool.org}##OFFICIAL_PLUGINS_URL=${PLUGINS_URL}##LIVEKIT_PUBLIC_URL=wss://${API_URL#https://}/livekit" \
  --set-secrets "$SECRETS_API"

echo "== Build and deploy web (${WEB_URL})"
cat > "$BUILD_DIR/web.yaml" <<EOF
steps:
  - name: gcr.io/cloud-builders/docker
    args: [build, -f, infra/docker/web.Dockerfile, --build-arg, API_URL=${API_URL}, -t, ${REGISTRY}/web:${TAG}, .]
images: [${REGISTRY}/web:${TAG}]
timeout: 1800s
EOF
run gcloud builds submit --region "$REGION" --config "$BUILD_DIR/web.yaml" .
run gcloud run deploy "${PREFIX}-web" --region "$REGION" --image "${REGISTRY}/web:${TAG}" \
  --service-account "$WEB_SA" --allow-unauthenticated --port 8080 --cpu 1 --memory 512Mi \
  --min-instances "$WEB_MIN" --max-instances 3 --cpu-boost --concurrency 200 --set-env-vars "NODE_ENV=production"

echo "== Scheduler (scheduled messages and webhook retries)"
TOKEN="$( [[ "$DRY_RUN" == "1" ]] && echo '<internal-token>' || gcloud secrets versions access latest --secret "${PREFIX}-internal-token")"
if exists gcloud scheduler jobs describe "${PREFIX}-tick" --location "$REGION"; then
  run gcloud scheduler jobs update http "${PREFIX}-tick" --location "$REGION" --schedule "* * * * *" \
    --uri "${API_URL}/internal/cron/tick" --http-method POST --update-headers "X-Internal-Token=${TOKEN}" --attempt-deadline 60s
else
  run gcloud scheduler jobs create http "${PREFIX}-tick" --location "$REGION" --schedule "* * * * *" \
    --uri "${API_URL}/internal/cron/tick" --http-method POST --headers "X-Internal-Token=${TOKEN}" --attempt-deadline 60s
fi

OFFICIAL_KEY="$( [[ "$DRY_RUN" == "1" ]] && echo key || gcloud secrets versions access latest --secret "${PREFIX}-official-plugins-key")"
CRON_TOKEN="$(printf '%s' cron | openssl dgst -sha256 -hmac "$OFFICIAL_KEY" | awk '{print $NF}')"
if exists gcloud scheduler jobs describe "${PREFIX}-plugins-cron" --location "$REGION"; then
  run gcloud scheduler jobs update http "${PREFIX}-plugins-cron" --location "$REGION" --schedule "* * * * *" \
    --uri "${PLUGINS_URL}/cron" --http-method POST --update-headers "X-Cron-Token=${CRON_TOKEN}" --attempt-deadline 60s
else
  run gcloud scheduler jobs create http "${PREFIX}-plugins-cron" --location "$REGION" --schedule "* * * * *" \
    --uri "${PLUGINS_URL}/cron" --http-method POST --headers "X-Cron-Token=${CRON_TOKEN}" --attempt-deadline 60s
fi

echo
echo "Done. Open ${WEB_URL}"
echo "API health: ${API_URL}/readyz"
echo
