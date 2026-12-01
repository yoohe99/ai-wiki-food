#!/bin/sh
# 실제 Gemini 검증용 테스트 서버 실행(사용자가 직접 터미널에서 실행).
#   사용: sh test-fixtures/gemini-eval/run/start-live.sh <prepare-run.sh로 만든 실행 폴더> [호출 상한, 기본 12]
# - API 키는 화면에 보이지 않게 입력받아 이 서버 프로세스에만 넘긴다(파일·셸 기록에 남지 않음).
# - .env.local을 읽지 않는 거울 폴더(app/)에서 실행하고, 데이터는 실행 폴더의 data/만 쓴다.
# - gemini-guard가 호출 상한·중복 차단·사용량 기록을 맡는다. 자동 재시도는 없다.
set -eu

RUN_DIR="${1:?실행 폴더 경로를 지정하세요}"
MAX_CALLS="${2:-12}"
PORT=3206
PROJECT_DIR="$(cd "$(dirname "$0")/../../.." && pwd)"

for f in "$RUN_DIR/data/db.json" "$RUN_DIR/gemini-guard.mjs" "$RUN_DIR/app/.next"; do
  [ -e "$f" ] || { echo "실행 폴더가 준비되지 않았습니다: $f 없음" >&2; exit 1; }
done
if ls "$RUN_DIR/app"/.env* >/dev/null 2>&1; then
  echo "실행 폴더의 app/에 .env 파일이 있으면 안 됩니다." >&2; exit 1
fi

printf "Gemini API 키를 입력하세요(화면에 표시되지 않음): "
stty -echo
read -r KEY
stty echo
printf "\n"
[ -n "$KEY" ] || { echo "키가 비어 있습니다." >&2; exit 1; }

echo "실행 폴더: $RUN_DIR"
echo "호출 상한: $MAX_CALLS회 · 기록: $RUN_DIR/guard-log.jsonl · 주소: http://localhost:$PORT"
cd "$RUN_DIR"
GEMINI_API_KEY="$KEY" \
GEMINI_GUARD_MODE=live \
GEMINI_GUARD_MAX_CALLS="$MAX_CALLS" \
GEMINI_GUARD_LOG="$RUN_DIR/guard-log.jsonl" \
NODE_OPTIONS="--import=file://$RUN_DIR/gemini-guard.mjs" \
exec node "$PROJECT_DIR/node_modules/next/dist/bin/next" start "$RUN_DIR/app" -p "$PORT"
