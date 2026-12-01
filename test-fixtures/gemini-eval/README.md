# 실제 Gemini 응답 품질 검증 준비 (STEP 9-14)

6개 AI 분석 기능(자료 요약, 연구 Q&A, 자료 비교, 연구 동향, 연구 공백, 연구 질문)의 **실제 Gemini 응답 품질**을 나중에 검증하기 위한 테스트 전용 폴더입니다.
여기 있는 자료는 모두 **가상**입니다. 실제 논문, 저자, 학술지가 아니며, 사용자의 실제 연구 데이터(`/data/`)와 완전히 분리되어 있습니다.

| 파일 | 내용 |
|---|---|
| `data/db.json` | 가상 프로젝트 2개, 가상 연구 자료 8건(앱 저장 형식 그대로) |
| `expectations.json` | 자료별 정답표(목적·방법·결과·한계·인용문), 함정 설계, 시나리오 입력값 |
| `scenarios.md` | 6개 기능, 15개 시나리오와 기대 결과(사람이 읽는 문서) |
| `criteria.md` | 평가 기준 9개와 통과·부분 통과·실패 판정 규칙 |
| `report-template.md` | 실제 검증 결과를 적는 보고서 양식 |
| `check-fixtures.mjs` | 자료와 기대값이 서로 맞는지 점검(AI 호출·네트워크 없음) |

## 자료 점검 (언제든 안전하게 실행 가능)

```bash
node test-fixtures/gemini-eval/check-fixtures.mjs
```

## 실제 검증 실행 방법 (STEP 9-16에서 준비, 사용자 승인 후에만 실행)

`run/` 폴더에 격리 실행 도구가 있습니다.

| 파일 | 역할 |
|---|---|
| `run/prepare-run.sh` | 프로젝트 밖에 실행 폴더를 만듭니다. 가상 자료 복사본과 `.env` 파일이 없는 앱 거울 폴더를 함께 만듭니다. |
| `run/start-live.sh` | 키를 화면에 보이지 않게 입력받아 테스트 서버(포트 3206)를 실행합니다. |
| `run/gemini-guard.mjs` | 앱 코드를 바꾸지 않고 Gemini 요청을 감시합니다. 호출 상한, 같은 요청 120초 내 재전송 차단, 토큰 사용량(`usageMetadata`)·`finishReason` 기록을 맡습니다. 키·프롬프트·응답 본문은 기록하지 않습니다. |

1. 실제 `data/`의 체크섬을 기록합니다.
2. `npm run build`가 끝난 상태인지 확인합니다.
3. 실행 폴더를 새로 만듭니다(이미 있는 경로는 거부됨).
   ```bash
   sh test-fixtures/gemini-eval/run/prepare-run.sh /tmp/gemini-eval-live
   ```
4. 서버를 켜고, 키 입력 요청이 나오면 키를 입력합니다.
   ```bash
   sh test-fixtures/gemini-eval/run/start-live.sh /tmp/gemini-eval-live 12
   ```
5. `http://localhost:3206`에서 `scenarios.md` 순서대로 버튼을 **한 번씩만** 누르고, 결과를 `report-template.md` 복사본에 적습니다. 토큰 사용량은 `<실행 폴더>/guard-log.jsonl`에서 확인합니다.
6. 끝나면 터미널에서 Ctrl+C로 서버를 끄고, 실제 `data/` 체크섬이 그대로인지 확인합니다.

> 실제 호출은 API 사용량이 발생합니다. 시나리오는 모두 15개이고, 그중 AI를 부르는 것은 12개입니다.
