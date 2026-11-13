#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin

if [[ ${EUID} -ne 0 || $# -ne 2 || ! $1 =~ ^[a-f0-9]{40}$ || ! $2 =~ ^sha256:[a-f0-9]{64}$ ]]; then
  echo '사용법: root 권한의 luna-deploy COMMIT_SHA IMAGE_DIGEST' >&2
  exit 64
fi

REVISION=$1
DIGEST=$2
REGION=ap-northeast-2
REGISTRY=879512791764.dkr.ecr.ap-northeast-2.amazonaws.com
REPOSITORY=$REGISTRY/luna-and-sleep
CANDIDATE=$REPOSITORY@$DIGEST
ROOT=/opt/luna-and-sleep
BASE=$ROOT/deploy/aws/compose.yaml
ENV_FILE=$ROOT/deploy/aws/.env
OVERRIDE=$ROOT/deploy/aws/live-release.yaml
PROBE=/usr/local/lib/luna-deploy/deployment-probe.mjs
STATE=/var/lib/luna-deploy
VOLUME=luna-store-data
ORIGIN=https://lunaandsleep.co.kr
HOST=lunaandsleep.co.kr
PHASE=preflight
CHANGED=0
COMPLETED=0
AUTH_DIRECTORY=
PREVIOUS_IMAGE=
PREVIOUS_REVISION=
PREVIOUS_HEALTH_REVISION=

for command in docker aws python3 curl flock df timeout; do command -v "$command" >/dev/null; done
[[ -f $BASE && ! -L $BASE && -f $ENV_FILE && ! -L $ENV_FILE && -f $PROBE && ! -L $PROBE ]]
install -d -m 0700 "$STATE"
exec 9>"$STATE/deploy.lock"
if ! flock -n 9; then echo '다른 배포가 진행 중입니다. 완료 후 다시 실행해 주세요.' >&2; exit 75; fi
ATTEMPT=$(date -u +%Y%m%dT%H%M%SZ)-$REVISION-$$
LOG=$STATE/$ATTEMPT.jsonl
COMPOSE=(docker compose --project-directory "$ROOT/deploy/aws" --env-file "$ENV_FILE" -f "$BASE")
[[ ! -e $OVERRIDE || ( -f $OVERRIDE && ! -L $OVERRIDE ) ]]
if [[ -f $OVERRIDE ]]; then COMPOSE+=(-f "$OVERRIDE"); fi

record() {
  python3 - "$LOG" "$REVISION" "$DIGEST" "$PHASE" "$1" <<'PY'
import datetime, json, os, sys
path, revision, digest, phase, result = sys.argv[1:]
record = dict(time=datetime.datetime.now(datetime.timezone.utc).isoformat(), revision=revision, digest=digest, phase=phase, result=result)
with open(path, 'a', encoding='utf-8') as file:
    file.write(json.dumps(record, ensure_ascii=False) + '\n')
    file.flush()
    os.fsync(file.fileno())
print(json.dumps(record, ensure_ascii=False))
PY
}

write_override() {
  python3 - "$OVERRIDE" "$1" "$2" <<'PY' || return 1
import json, os, sys, tempfile
path, image, revision = sys.argv[1:]
fd, temporary = tempfile.mkstemp(prefix='.live-release-', dir=os.path.dirname(path))
try:
    with os.fdopen(fd, 'w', encoding='utf-8') as file:
        json.dump({'services': {'app': {'image': image, 'environment': {'SOURCE_REVISION': revision}}}}, file)
        file.write('\n')
        file.flush()
        os.fsync(file.fileno())
    os.replace(temporary, path)
    directory = os.open(os.path.dirname(path), os.O_DIRECTORY)
    try: os.fsync(directory)
    finally: os.close(directory)
finally:
    if os.path.exists(temporary): os.unlink(temporary)
PY
  COMPOSE=(docker compose --project-directory "$ROOT/deploy/aws" --env-file "$ENV_FILE" -f "$BASE" -f "$OVERRIDE")
}

app_id() { "${COMPOSE[@]}" ps -q app; }

inspect_app() {
  docker inspect "$1" --format '{{json .}}' | python3 -c '
import json, re, sys
item = json.load(sys.stdin)
env = dict(value.split("=", 1) for value in item["Config"]["Env"] if "=" in value)
mounts = [m for m in item["Mounts"] if m.get("Destination") == "/data"]
assert len(mounts) == 1 and mounts[0].get("Type") == "volume" and mounts[0].get("Name") == "luna-store-data" and mounts[0].get("RW"), "운영 DB 저장 공간이 다릅니다."
assert env.get("SQLITE_PATH") == "/data/store.sqlite" and env.get("MEDIA_STORAGE") == "s3" and env.get("S3_BUCKET") == "lunaandsleep-prod-media", "운영 저장소 설정이 다릅니다."
assert env.get("APP_ORIGIN") == "https://lunaandsleep.co.kr", "운영 주소가 다릅니다."
assert item["State"]["Running"] and item["State"].get("Health", {}).get("Status") == "healthy", "앱 상태가 정상이 아닙니다."
revision = env.get("SOURCE_REVISION", "")
assert re.fullmatch("[a-f0-9]{40}", revision), "실행 버전을 확인할 수 없습니다."
assert re.fullmatch("sha256:[a-f0-9]{64}", item["Image"])
print(item["Image"])
print(revision)
'
}

probe_image() {
  local seconds=${2:-30}
  [[ $seconds =~ ^[0-9]+$ && $seconds -gt 0 && $seconds -le 30 ]] || return 1
  timeout --signal=TERM --kill-after=5s "${seconds}s" docker run --rm -i --network none --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 256m \
    --mount "type=volume,src=$VOLUME,dst=/data,readonly" --entrypoint node "$1" \
    --input-type=module - /data/store.sqlite /app/drizzle < "$PROBE"
}

health_revision() {
  python3 -c 'import json,sys; data=json.load(sys.stdin); assert data.get("ok") is True; print(data.get("sourceRevision") or "")'
}

remaining_seconds() {
  local remaining=$(($2-SECONDS))
  [[ $remaining -gt 0 ]] || return 1
  if [[ $remaining -gt $1 ]]; then remaining=$1; fi
  printf '%s' "$remaining"
}

wait_healthy() {
  local image=$1 revision=$2 legacy=$3 identifier observed local_revision public_revision seconds deadline=$((SECONDS+150))
  while [[ $SECONDS -lt $deadline ]]; do
    identifier=$(app_id) || true
    if [[ -n $identifier ]]; then
      observed=$(inspect_app "$identifier" 2>/dev/null) || observed=
      if [[ $observed == "$image"$'\n'"$revision" ]]; then
        seconds=$(remaining_seconds 8 "$deadline") || return 1
        local_revision=$(curl --silent --show-error --fail --max-time "$seconds" -H "Host: $HOST" http://127.0.0.1:3000/api/health | health_revision) || local_revision=invalid
        seconds=$(remaining_seconds 12 "$deadline") || return 1
        public_revision=$(curl --silent --show-error --fail --max-time "$seconds" "$ORIGIN/api/health" | health_revision) || public_revision=invalid
        if [[ $local_revision == "$revision" && $public_revision == "$revision" ]] || [[ $legacy == true && -z $local_revision && -z $public_revision ]]; then
          seconds=$(remaining_seconds 30 "$deadline") || return 1
          probe_image "$image" "$seconds" > "$STATE/$ATTEMPT-verified.json" || return 1
          verify_storefront "$deadline" || return 1
          return 0
        fi
      fi
    fi
    sleep 2
  done
  return 1
}

verify_storefront() {
  local deadline=$1 status image_url image_type seconds
  for path in / /admin.html; do
    seconds=$(remaining_seconds 12 "$deadline") || return 1
    status=$(curl --silent --show-error --max-time "$seconds" --output /dev/null --write-out '%{http_code}' "$ORIGIN$path") || return 1
    [[ $status == 200 ]] || return 1
  done
  seconds=$(remaining_seconds 12 "$deadline") || return 1
  status=$(curl --silent --show-error --max-time "$seconds" --output /dev/null --write-out '%{http_code}' "$ORIGIN/api/admin/products") || return 1
  [[ $status == 401 ]] || return 1
  seconds=$(remaining_seconds 12 "$deadline") || return 1
  image_url=$(curl --silent --show-error --fail --max-time "$seconds" "$ORIGIN/api/storefront" | python3 -c '
import json, sys, urllib.parse
data=json.load(sys.stdin)
assert isinstance(data.get("products"), list) and isinstance(data.get("site"), dict)
images=[p.get("image") for p in data["products"] if isinstance(p.get("image"), str) and p.get("image")]
url=next((x for x in images if "/api/media/" in x), images[0] if images else "")
if url:
    url=urllib.parse.urljoin("https://lunaandsleep.co.kr/", url)
    parsed=urllib.parse.urlsplit(url)
    assert parsed.scheme == "https" and parsed.netloc == "lunaandsleep.co.kr" and not parsed.username and not parsed.password
    assert parsed.path.startswith(("/assets/", "/api/media/"))
    print(url)
') || return 1
  if [[ -n $image_url ]]; then
    seconds=$(remaining_seconds 20 "$deadline") || return 1
    image_type=$(curl --silent --show-error --fail --max-time "$seconds" --max-filesize 5242880 --output "$STATE/$ATTEMPT-image-check" --write-out '%{content_type}' "$image_url") || return 1
    [[ $image_type == image/* && -s $STATE/$ATTEMPT-image-check ]] || return 1
    rm -f -- "$STATE/$ATTEMPT-image-check"
  fi
}

finish() {
  local code=$? rollback_ok=false
  trap - EXIT INT TERM
  set +e
  if [[ $COMPLETED -ne 1 && $CHANGED -eq 1 ]]; then
    PHASE=rollback
    record started
    if write_override "$PREVIOUS_IMAGE" "$PREVIOUS_REVISION" && "${COMPOSE[@]}" up -d --no-deps --no-build --pull never app; then
      if wait_healthy "$PREVIOUS_IMAGE" "$PREVIOUS_REVISION" "$([[ -z $PREVIOUS_HEALTH_REVISION ]] && echo true || echo false)"; then rollback_ok=true; fi
    fi
    if [[ $rollback_ok == true ]]; then
      printf '%s\n' "$PREVIOUS_REVISION" > "$ROOT/.deployed-revision.tmp"
      mv -f -- "$ROOT/.deployed-revision.tmp" "$ROOT/.deployed-revision"
      record restored_previous_image
    else
      record rollback_failed_manual_attention_required
    fi
  fi
  if [[ $COMPLETED -ne 1 ]]; then record failed; [[ $code -ne 0 ]] || code=1; fi
  if [[ -n $AUTH_DIRECTORY && $AUTH_DIRECTORY == /run/luna-deploy-auth.* ]]; then rm -rf -- "$AUTH_DIRECTORY"; fi
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

record started
[[ $(df -Pk "$ROOT" | awk 'NR==2 {print $4}') -ge 2097152 ]] || { echo '배포 여유 공간이 2GiB보다 작습니다.' >&2; exit 1; }
docker volume inspect "$VOLUME" >/dev/null
CURRENT=$(app_id)
[[ -n $CURRENT ]]
CURRENT_DETAILS=$(inspect_app "$CURRENT")
PREVIOUS_IMAGE=${CURRENT_DETAILS%%$'\n'*}
PREVIOUS_REVISION=${CURRENT_DETAILS#*$'\n'}
PREVIOUS_HEALTH_REVISION=$(curl --silent --show-error --fail --max-time 12 "$ORIGIN/api/health" | health_revision)
[[ -z $PREVIOUS_HEALTH_REVISION || $PREVIOUS_HEALTH_REVISION == "$PREVIOUS_REVISION" ]]
python3 - "$STATE/$ATTEMPT-previous.json" "$PREVIOUS_IMAGE" "$PREVIOUS_REVISION" <<'PY'
import json, sys
with open(sys.argv[1], 'x', encoding='utf-8') as file:
    json.dump({'imageId': sys.argv[2], 'revision': sys.argv[3]}, file)
    file.write('\n')
PY
probe_image "$PREVIOUS_IMAGE" > "$STATE/$ATTEMPT-before.json"
docker image tag "$PREVIOUS_IMAGE" "luna-and-sleep-rollback:$PREVIOUS_REVISION"

PHASE=pull
record started
AUTH_DIRECTORY=$(mktemp -d /run/luna-deploy-auth.XXXXXX)
aws ecr get-login-password --region "$REGION" | docker --config "$AUTH_DIRECTORY" login --username AWS --password-stdin "$REGISTRY" >/dev/null
timeout --signal=TERM --kill-after=15s 240s docker --config "$AUTH_DIRECTORY" pull --quiet "$CANDIDATE"
CANDIDATE_ID=$(docker image inspect "$CANDIDATE" --format '{{.Id}}')
[[ $(docker image inspect "$CANDIDATE" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') == "$REVISION" ]]
[[ $(df -Pk "$ROOT" | awk 'NR==2 {print $4}') -ge 2097152 ]] || { echo '이미지를 받은 뒤 디스크 여유 공간이 부족합니다.' >&2; exit 1; }
PHASE=validate_schema
probe_image "$CANDIDATE_ID" > "$STATE/$ATTEMPT-candidate.json"

PHASE=backup
record started
timeout --signal=TERM --kill-after=15s 180s docker exec "$CURRENT" node tools/aws-backup.mjs > "$STATE/$ATTEMPT-backup.json"
python3 - "$STATE/$ATTEMPT-backup.json" <<'PY'
import json, re, sys
with open(sys.argv[1], encoding='utf-8') as file: result=json.load(file)
assert result.get('ok') is True and result.get('bucket') == 'lunaandsleep-prod-media'
assert result.get('manifestKey', '').startswith('aws-backups/')
assert re.fullmatch('[a-f0-9]{64}', result.get('database', {}).get('sha256', ''))
assert result['database'].get('versionId') and result['database'].get('size', 0) > 0
PY
PHASE=replace
record started
CHANGED=1
write_override "$CANDIDATE" "$REVISION"
"${COMPOSE[@]}" up -d --no-deps --no-build --pull never app
PHASE=verify
wait_healthy "$CANDIDATE_ID" "$REVISION" false
printf '%s\n' "$REVISION" > "$ROOT/.deployed-revision.tmp"
mv -f -- "$ROOT/.deployed-revision.tmp" "$ROOT/.deployed-revision"
PHASE=complete
record succeeded
COMPLETED=1
