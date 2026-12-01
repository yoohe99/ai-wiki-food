#!/bin/sh
# 검증 전용 실행 폴더를 만든다. 실제 data/와 .env.local에서 완전히 분리된 곳에 만든다.
#   사용: sh test-fixtures/gemini-eval/run/prepare-run.sh <새 실행 폴더 경로(아직 없어야 함)>
# 결과:
#   <폴더>/data/db.json  가상 자료 복사본(앱이 읽고 분석 기록을 쓰는 곳)
#   <폴더>/app/          앱 실행용 거울 폴더(.next·node_modules 등만 연결, .env 파일 없음)
#   <폴더>/gemini-guard.mjs, <폴더>/guard-log.jsonl(호출 기록)
# 이미 있는 폴더는 건드리지 않는다(덮어쓰기·삭제 없음).
set -eu

RUN_DIR="${1:?실행 폴더 경로를 지정하세요}"
PROJECT_DIR="$(cd "$(dirname "$0")/../../.." && pwd)"
FIXTURE_DIR="$PROJECT_DIR/test-fixtures/gemini-eval"

if [ -e "$RUN_DIR" ]; then
  echo "이미 있는 경로입니다. 새 경로를 지정하세요: $RUN_DIR" >&2
  exit 1
fi
case "$RUN_DIR" in
  "$PROJECT_DIR"|"$PROJECT_DIR"/*) echo "실행 폴더는 프로젝트 밖에 만들어야 합니다." >&2; exit 1 ;;
esac

mkdir -p "$RUN_DIR/data" "$RUN_DIR/app"
cp "$FIXTURE_DIR/data/db.json" "$RUN_DIR/data/db.json"
cp "$FIXTURE_DIR/run/gemini-guard.mjs" "$RUN_DIR/gemini-guard.mjs"
: > "$RUN_DIR/guard-log.jsonl"

# 거울 폴더: Next는 이 폴더에서 .env 파일을 찾으므로 여기에는 .env 파일을 두지 않는다.
for item in .next node_modules package.json next.config.ts public; do
  ln -s "$PROJECT_DIR/$item" "$RUN_DIR/app/$item"
done

echo "준비 완료: $RUN_DIR"
