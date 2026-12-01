# Supabase 전환 — 설계와 SQL(검토용, Free 플랜 장기 운영 기준)

> 이 폴더의 SQL은 **아직 어디에도 실행하지 않았다.** 승인 후 개발용 Supabase 프로젝트에만 적용한다.
> 현재 앱은 이 폴더를 전혀 사용하지 않으며, 기존 JSON 저장소(`data/db.json`)와 Vercel 읽기 전용 데모(`demo-data/db.json`)로 그대로 동작한다.

## 파일

| 파일 | 내용 | 실행 |
|---|---|---|
| `migrations/20261109000001_schema.sql` | 테이블 10개, 모든 제한값(`app_settings`), 만들자마자 RLS 켜고 권한 회수 | 1번째 |
| `migrations/20261109000002_functions.sql` | 관리자 판별, 가입 트리거(+기존 계정 보충), 역할·소유자 보호, **기록 크기·개수·용량 한도 트리거**, 최초 관리자 지정, 관리자 함수, 용량 보고, AI 사용량 예약·정산 | 2번째 |
| `migrations/20261109000003_rls.sql` | 권한(GRANT)과 행 단위 보안(RLS) 정책, 함수 실행 권한 | 3번째 |
| `migrations/20261110000004_store_support.sql` | SupabaseStore 지원: 삭제 보관(`deleted_records`, 삭제 시 트리거가 자동 복사, 관리자만 읽기), `admin_delete_project`(자료·생성 이력·프로젝트를 한 번에 삭제, 사용자 논문이 있으면 거부), `admin_purge_deleted_records`(7일 이상 지난 보관 기록 정리) | 0003 다음 |
| `setup/set_initial_admin.sql` | 최초 관리자 이메일 입력(소유자가 SQL 편집기에서 1회, 실제 이메일은 커밋하지 않음) | 4번째 |
| `tests/rls_checks.sql` | 권한·한도 검증 78항목, 결과는 표로(가짜 사용자, 끝에서 전부 되돌림). **개발 DB에서만** | 5번째 |
| `tests/store_support_checks.sql` | 0004 검증 12항목(결과 표, 끝에서 전부 되돌림). **개발 DB에서만** | 0004 다음 |
| `monitoring/storage_report.sql` | 용량·사용량 점검(읽기 전용). 주 1회 | 운영 중 |

0001~0003은 **순서대로** 실행한다(중간에 멈추면 테이블은 잠긴 상태로 남아 안전하지만 앱은 동작하지 않음).

| 파일 | 다시 실행 | 의존 |
|---|---|---|
| 0001 | **불가**(테이블이 이미 있으면 오류). 실패하면 개발 프로젝트를 초기화하거나 만든 테이블을 지운 뒤 처음부터 | Supabase `auth.users` |
| 0002 | 가능(함수는 교체, 트리거는 지우고 다시 만듦. 단 이미 만든 함수의 반환 형식이 바뀌었으면 그 함수를 먼저 지워야 함) | 0001의 테이블 |
| 0003 | 가능(정책은 지우고 다시 만듦) | 0001 테이블 + 0002 함수(`is_admin` 등) |
| set_initial_admin | 가능(이메일 덮어쓰기) | 0001 `app_settings`. **이게 없으면 자료·논문·분석 저장과 AI 예약이 모두 오류**로 멈춘다 |

## 운영 한도(모두 DB가 강제)

| 항목 | 값 | 강제 위치 | 초과 시 |
|---|---|---|---|
| 일반 사용자 Gemini | 하루 10회 | `reserve_ai_call` | `user_limit` |
| 관리자 Gemini | 하루 20회 | `reserve_ai_call` | `user_limit` |
| 서비스 전체 Gemini | 하루 50회(모든 사용자 합) | `reserve_ai_call` | `global_limit` |
| 하루 기준 | 한국 시간(Asia/Seoul) 0시 | `app_settings.timezone` | — |
| 사용자별 AI 분석 기록 | 최대 100건 | 트리거 `enforce_record_limits` | 오류 54000 |
| AI 분석 기록 1건 | 최대 128KB | 트리거 | 오류 54000 |
| 논문 1편 | 최대 512KB | 트리거 | 오류 54000 |
| 연구 자료 1건 | 최대 64KB(기존 최대 12.8KB) | 트리거 | 오류 54000 |
| 프로젝트 1개 | 최대 16KB | 트리거 | 오류 54000 |
| 생성 이력 1건 | 최대 16KB | CHECK 제약 | 오류 23514 |
| data 밖의 글자 칸 | id·project_id 200자, kind·status 50자, model 100자 | CHECK 제약 | 오류 23514 |
| 관리자가 바꿀 수 있는 AI 한도 | 전체 ≤ 1000, 기본 한도 ≤ 전체 한도, 사용자별 ≤ 1000 | 관리자 함수 | 오류 22023 |
| DB 전체 | **250MB 경고**, **300MB 차단** | `storage_level()` | 아래 참고 |

- 크기는 JSON 글자 바이트(`octet_length(data::text)`), 1KB = 1024바이트.
- 관리자는 앱 화면에서 Gemini 한도(사용자별·역할별·전체)만 바꿀 수 있다(`admin_set_ai_limit`, `admin_update_ai_settings`).
  **크기·개수·용량 기준과 최초 관리자 이메일은 프로젝트 소유자가 SQL 편집기에서만** 바꾼다.

### 기존 데이터가 차지할 공간(실측)

| 데이터 | 건수 | JSON 크기 |
|---|---|---|
| 연구 자료 | 109 | 약 253KB(최대 1건 12.8KB) |
| 프로젝트 | 4 | 약 0.8KB |
| 논문 | 1 | 약 3KB |
| AI 분석 | 1 | 약 5KB |
| 생성 이력 | 7 | 약 2.6KB |
| **합계(`db.json` 전체)** | | **약 264KB** |

인덱스·행 오버헤드를 넉넉히 10배로 잡아도 3MB 미만이다. 빈 Supabase 프로젝트 자체(시스템 스키마)가 수십 MB를 쓰므로,
300MB 기준에서 사용자 기록에 쓸 수 있는 공간은 대략 200MB 이상 남는다.
최악의 경우(사용자 1명이 분석 100건 × 128KB = 12.5MB + 논문 4편 × 512KB = 2MB) 약 15MB/사용자이므로,
**최대치를 꽉 채우는 사용자 기준 약 13명**에서 300MB에 닿는다. 실제 평균 기록(분석 5KB, 논문 3KB)이면 수천 명 수준이다.

## DB 용량 보호(250MB 경고 / 300MB 차단)

| 단계 | DB 크기 | 동작 |
|---|---|---|
| `ok` | 250MB 미만 | 정상 |
| `warning` | 250MB 이상 | 쓰기는 정상. 관리자 화면이 `admin_storage_report()`의 `level`을 보고 **경고 배너**를 띄운다(앱 연결 단계에서 구현) |
| `blocked` | 300MB 이상 | **새 Gemini 실행 차단**(`reserve_ai_call` → `storage_limit`), **새 기록 추가와 크기가 커지는 수정 차단**(오류 53100). 읽기·삭제·크기를 줄이는 수정은 허용 → 정리하면 자동으로 풀린다 |

- 측정은 `db_size_bytes()` → `pg_database_size()`(DB 전체 파일 크기). 소유자(postgres) 권한의 정의자 함수 안에서만 부르므로 사용자 권한과 무관하다.
  **크기를 읽지 못하면 `unknown`**(쓰기 허용, 관리자 보고에 표시, Postgres 로그에 WARNING). 오류 하나로 서비스 전체 쓰기가 멈추지 않게 한 선택이며, Free 플랜 500MB 자체 한도가 최후 방어선이다.
- 동시 쓰기: 250MB 이상 구간에서는 크기가 커지는 쓰기마다 전역 권고 잠금(`ai-wiki:storage`)을 잡고 크기를 **다시 측정**한 뒤 저장한다.
  잠금은 트랜잭션 끝까지 유지되므로 동시에 들어온 요청이 함께 통과해 300MB를 넘는 일을 막는다. 250MB 미만은 잠그지 않는다(한 건 최대 512KB라 동시 요청으로 50MB를 한 번에 넘을 수 없음).
  대가: 250MB 이상에서는 쓰기가 한 줄로 처리되어 조금 느려진다(사용자 수가 적어 문제 되지 않는 수준).
- **관리자 경고 보장**: `get_my_ai_quota()`의 `admin_storage_alert`가 관리자에게만 경고 문구를 준다(warning·blocked·**unknown**). 앱은 관리자 화면 공통 레이아웃에서 이 값을 읽어 배너를 띄운다. `admin_storage_report().alert`도 같은 문구.
- 행을 지워도 자동 청소(autovacuum) 전까지는 크기가 바로 줄지 않을 수 있다.
- 사용자 화면에는 `get_my_ai_quota().storage_ok`로 "저장 공간 부족으로 잠시 제한" 안내만 보여 준다(크기 숫자는 관리자만).
- Free 플랜 실제 한도는 500MB. 300MB 기준은 대시보드에서 늦게 알아채도 여유가 남도록 잡은 값이다.

## 파일 업로드·공용 자료 등록

- **파일 업로드는 초기 버전에서 끈다.** Storage 버킷을 만들지 않으며, `storage.objects`에는 정책이 없으므로 RLS 기본값으로 모든 업로드가 거부된다.
  `monitoring/storage_report.sql` 8번에서 버킷·파일이 0인지 확인한다. 대시보드에서 버킷을 만들지 않는다.
- **CSV 가져오기·KCI 등록은 관리자만.** 둘 다 결국 `materials`에 쓰는데, `materials` 쓰기는 RLS로 관리자만 허용된다.
  앱에서도 해당 화면·서버 함수 앞에 `requireAdmin()`을 둔다(이중 차단).

## Gemini 사용량: 예약 → 호출 → 정산

순서: **검증 → 예약(`reserve_ai_call`) → Gemini 호출 → 정산(`settle_ai_call`)**

1. 서버가 로그인한 사용자 세션으로 `reserve_ai_call(kind)`를 부른다. `ok`면 `reservation_id`와 `settle_secret`(64자)을 받는다.
2. **`reservation_id`와 `settle_secret`은 서버 함수 안의 변수로만 다루고, 응답·로그·쿠키·화면 어디에도 내보내지 않는다.**
   DB에는 비밀값의 SHA-256 해시만 저장된다.
3. Gemini 호출 뒤 같은 세션으로 `settle_ai_call(reservation_id, settle_secret, outcome, …)`를 부른다.

| 경우 | 차감 |
|---|---|
| 입력 오류·자료 없음·중복 요청·키 없음 등 **예약 전** 실패 | 없음(예약하지 않음) |
| 사용자 한도·전체 한도·DB 용량 초과 | 없음(`user_limit`/`global_limit`/`storage_limit`, 호출 안 함) |
| 응답 성공(`success`) | 유지 |
| 응답은 받았으나 형식 오류·안전 차단·빈 응답(`response_error`) | 유지(토큰 비용 발생 가능) |
| 시간 초과(`timeout`) | 유지(서버에서 처리됐을 수 있음) |
| HTTP 오류로 거절(`http_error`), 연결 실패(`network_error`), 예약 후 호출 안 함(`not_sent`) | **환불** |

**환불 우회 방지**

- 일반 사용자는 `ai_usage_daily`·`ai_usage_global`·`ai_usage_events`를 **읽을 수도 쓸 수도 없다**(RLS: 관리자만 읽기). 본인 사용량은 `get_my_ai_quota()`로만 본다.
- `secret_hash` 칸은 관리자도 읽을 수 없다(칸 단위 권한).
- 정산은 "본인 예약 + 비밀값 일치 + 아직 예약 상태 + 예약 후 15분 이내"일 때 **한 번만** 된다. 정산이 끝나면 해시를 지운다.
  15분이 지난 예약은 정산할 수 없고 차감 상태로 남는다(앱의 Gemini 제한 시간은 15분보다 훨씬 짧게 둔다).
- 오류 메시지에는 예약 ID·비밀값을 넣지 않는다. 앱 서버도 `console.log`·오류 보고에 이 두 값을 넣지 않는다.
- 예약 ID를 알아도, 남의 ID·비밀값을 훔쳐도, 성공 정산 뒤 다시 환불해도 모두 거부된다.
- 사용자가 브라우저에서 직접 `reserve_ai_call`을 불러 비밀값을 받는 것은 가능하지만, 그건 **자기 몫 1회를 쓰는 것**일 뿐 Gemini 호출은 서버만 하므로 공짜 호출로 이어지지 않는다.
- 서버가 예약 후 정산 전에 멈추면 그 예약은 `reserved`로 남아 **차감 상태**로 계산된다(보수적). `monitoring` 7번에서 확인한다.

## 권한 요약

| 대상 | 일반 사용자 | 관리자 |
|---|---|---|
| 프로젝트·연구 자료 | 읽기 | 읽기·등록·수정·삭제 |
| 본인 논문·AI 분석 | 읽기·쓰기·삭제 | 모든 사용자 것 읽기·수정·삭제 |
| 남의 논문·AI 분석 | 불가 | 위와 같음 |
| 프로필 | 본인 것 읽기, 표시 이름만 수정 | 모두 읽기, 역할·한도는 함수로만 |
| 사용량 테이블 | 불가(`get_my_ai_quota`만) | 읽기(비밀값 해시 제외) |
| 서비스 설정·생성 이력 | 불가 | 읽기(설정 변경은 AI 한도만 함수로) |

- 역할은 JWT 내용이 아니라 매번 `profiles.role`에서 읽는다.
- **최초 관리자**: 서버가 Google 로그인 직후 `INITIAL_ADMIN_EMAIL`과 비교한 뒤 `claim_initial_admin()`을 부르고, DB가 다시
  ① 계정 이메일 인증 ② Google 신원의 같은 이메일 `email_verified = true` ③ `app_settings.initial_admin_email` 일치를 확인한다. 대상은 항상 본인.
- **최초 관리자와 마지막 관리자는 강등할 수 없다.** 관리자 수 확인은 전역 잠금 안에서 해 두 관리자가 동시에 서로를 강등하는 경쟁을 막는다.
- 모든 SECURITY DEFINER 함수는 `search_path = ''`, 스키마 전체 이름 사용, 동적 SQL 없음. 내부용(`storage_level`, 트리거 함수)은 누구에게도 실행 권한이 없다.

## Supabase Free 플랜 한계(반드시 알고 운영)

| 항목 | 내용 | 대응 |
|---|---|---|
| **일시 중지** | 7일 동안 활동이 없으면 프로젝트가 일시 중지된다. 중지 전 이메일 경고가 온다 | 경고 메일 수신 주소 확인, 최소 주 1회 접속(또는 `monitoring` 실행). 중지되면 대시보드에서 수동 재시작 |
| **복구 기한** | 중지된 프로젝트를 대시보드에서 되살릴 수 있는 기간이 정해져 있다(공식 문서·안내 문구에 90일로 적힌 곳과 다른 기간이 적힌 곳이 있어 확정 불가) | 기한에 기대지 말고 아래 백업을 기준으로 삼는다 |
| **자동 백업 없음** | Free 플랜은 자동 일일 백업·시점 복구(PITR)가 없다 | **주 1회 직접 내보내기**: `supabase db dump`(또는 대시보드 SQL 결과 CSV) → 로컬·개인 드라이브에 보관. 기존 `data/db.json`도 계속 보관 |
| DB 용량 | 500MB | 앱 기준 300MB에서 차단, 250MB에서 경고 |
| 프로젝트 수 | 활성 프로젝트 2개 | 개발용 1 + 운영용 1 |
| 기타 | Auth 월간 사용자·대역폭·Storage 1GB 등 한도가 있고 변경될 수 있다 | 가격 페이지(supabase.com/pricing)를 분기마다 확인 |

## 실행 전 확인(실제 적용 단계에서)

1. **auth 스키마 권한**: `auth.users`에 트리거 만들기, `auth.identities` 읽기, 시험에서 `auth.users`에 가짜 행 넣기는
   Supabase의 최신 권한 정책에 따라 막힐 수 있다. 막히면 SQL 편집기 오류 메시지를 그대로 보고하고 진행을 멈춘다.
2. `setup/set_initial_admin.sql`의 이메일은 서버 `INITIAL_ADMIN_EMAIL`과 **같은 소문자**여야 한다(다르면 아무도 관리자가 안 됨 = 안전한 실패).
3. `tests/rls_checks.sql`은 **파일 전체를 붙여 넣고 선택 없이 Run 한 번**. 결과는 아래쪽 **Results 표**(79줄)로 나온다.
   - 번호 0 = 요약: `ALL PASS` 또는 `FAIL`, 통과·실패 수, "시험 데이터 정리 확인됨"
   - 번호 1~78 = 검사별 `PASS`/`FAIL`/`SKIP`, "실패 이유" 칸에 원인. 실패가 있어도 나머지 검사는 계속 실행한다.
     `SKIP`은 먼저 통과해야 하는 검사가 실패해서 확인할 수 없다는 뜻("선행 검사 실패: 이름") → `FAIL`부터 고친다.
   - 0002를 고친 뒤에는 **0002를 다시 실행**하고 시험한다(0002는 다시 실행해도 안전, 기존 데이터·권한 유지).
   - 번호 99 = (있을 때만) 준비 단계 등 검사 밖 오류로 중단된 이유
   - 모든 검사는 임시 함수 안의 되돌림 구역에서 실행되고, 끝나면 그 구역을 통째로 되돌린 뒤 결과만 표로 보여 준다. 성공을 알리려고 오류를 내지 않는다.
4. 대시보드 Authentication에서 **Google 외 로그인(이메일·매직링크 등)을 끈다.**

## 기존 데이터 이전 순서(실제 적용 단계에서)

1. 0001 → 0002 → 0003 → `set_initial_admin.sql` 실행
2. 최초 관리자가 Google로 **한 번 로그인** → `claim_initial_admin()`으로 관리자 지정(프로필이 있어야 논문·분석의 소유자를 정할 수 있음)
3. 로컬 이전 스크립트(service_role)로 프로젝트 4 → 자료 109 → 논문 1·분석 1(소유자 = 최초 관리자) → 생성 이력 7 순서로 넣기
   - 이전 중에도 크기·개수·용량 트리거가 그대로 적용된다(기존 데이터는 모두 한도 안: 자료 최대 12.8KB, 논문 3KB, 분석 5KB).
   - `data.projectId`가 빈 자료는 `project_id = null`. 논문 id는 UUID여야 한다(현재 데이터는 UUID).
4. `monitoring/storage_report.sql` 4번으로 건수 확인, 레코드 내용은 이전 스크립트가 JSON 비교
5. 앱은 기존 기록을 고칠 때 upsert가 아니라 update를 쓴다(100건 상태에서 upsert는 개수 검사에 걸림).

## 동시 요청 검증(앱 연결 단계에서)

SQL 편집기는 한 세션이라 "같은 순간 여러 요청"을 재현할 수 없다. 설계상 보호:
`reserve_ai_call`은 전체 → 사용자 순서로 행을 잠그고 확인·증가를 한 트랜잭션에서 하며, 분석 기록 개수 확인은 사용자별 권고 잠금 안에서 한다.
개수 확인은 READ COMMITTED(Supabase API 기본값)를 전제로 한다. 앱 연결 후 개발 DB에서 **같은 사용자로 예약 30건을 동시에** 보내 정확히 10건만 `ok`인지, **분석 저장 10건을 99건 상태에서 동시에** 보내 1건만 성공하는지 확인한다.

## 앱 연결 구조(다음 단계에서 구현, 지금은 설계만)

기존 기능에 영향이 없도록 **스위치가 켜질 때만** 새 경로를 쓴다.

```
STORAGE_BACKEND=json (기본값, 현재와 동일)  → LocalJsonStore(data/db.json)
STORAGE_BACKEND=supabase                    → SupabaseStore(로그인 사용자 세션 + RLS)
```

| 예정 파일 | 역할 |
|---|---|
| `src/lib/supabase/env.ts` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` 읽기·검증 |
| `src/lib/supabase/server.ts` | 서버용 클라이언트(`@supabase/ssr`의 `createServerClient`, 요청 쿠키의 사용자 세션 사용) |
| `src/lib/supabase/client.ts` | 브라우저용 클라이언트(로그인 버튼에서만 사용) |
| `src/proxy.ts` | 세션 갱신 + 비로그인 요청 차단(화면→로그인 페이지, API→401). Next 16의 `proxy` 규칙 |
| `src/app/auth/*` | 로그인·콜백·로그아웃. 콜백에서 `getUser()`로 재검증 후 `INITIAL_ADMIN_EMAIL`과 비교해 `claim_initial_admin()` 호출 |
| `src/lib/auth/dal.ts` | `getCurrentUser()`, `requireUser()`, `requireAdmin()` — 역할은 매번 DB(`profiles`)에서 읽음 |
| `src/lib/storage/supabaseStore.ts` | 기존 `DataStore`와 같은 함수. 논문·분석 함수만 요청 사용자 기준으로 동작. 분석 id는 서버가 생성 |
| `src/lib/ai/quota.ts` | Gemini 호출 전 `reserve_ai_call`, 호출 후 `settle_ai_call`(비밀값은 이 파일 밖으로 내보내지 않음) |

- **Service Role Key는 앱 코드에서 쓰지 않는다**(Vercel에도 넣지 않음). 로컬 데이터 이전 스크립트에서만 사용하고, 이전 후 키를 교체한다.
- 로그인 OAuth(Supabase Auth, 범위: email·profile)와 Google Drive OAuth는 **다른 Google 앱**이다. 1차 구현에서는 Supabase 모드에서 Drive를 끈다.
- 데이터 이전 후 확인: 자료 109·프로젝트 4·논문 1·AI 분석 1·생성 이력 7건과 각 레코드 내용 일치.
