# AI-WIKI-FOOD 플랫폼 고도화 실행 계획 (2026-11-17)

## 1. 현재 상태 분석 요약

| 영역 | 지금 상태 | 요구사항과의 차이 |
|---|---|---|
| 접근 정책 | `src/proxy.ts` + `isPublicPath()`가 `/login`, `/forbidden`, `/auth/*`만 공개. 실서비스 첫 화면 = 로그인 화면 | 홈·소개·라이브러리 미리보기를 비회원에게 공개해야 함 |
| 회원가입 | Google 로그인 시 `handle_new_user` 트리거가 `role='user'` 프로필 자동 생성. 관리자 승격은 `claim_initial_admin`(환경변수 이메일 일치) + `admin_set_role`만 가능, `guard_profile_update`가 역할 직접 수정 차단 | 사실상 이미 "자유 가입" 구조. 화면에 "회원가입" 진입점이 없음. Supabase Auth의 "신규 가입 허용" 설정은 대시보드에서 확인 필요 |
| 역할 | 비로그인 / user / admin. 자료·프로젝트 쓰기는 관리자만(RLS), 논문·분석은 본인·관리자 | 비회원 공개 범위 정의 필요. AI는 `isAiQuotaReady()=false`라 관리자만 |
| 디자인 | `layout.tsx` slate-50 배경 + indigo 포인트, 11개 메뉴가 한 줄 NavBar, 홈은 5단계 카드 | 흰 배경·딥 네이비 포인트, 공개 헤더/푸터, 홈 7개 섹션 |
| 라이브러리 DB | `materials(id, project_id 단일 FK, data jsonb, created_by, …)`. 검색·정렬은 앱에서 전체 목록(`listAllMaterials`)을 받아 처리 | 수천 건 대비 서버 검색·페이지 나누기, DOI·연도 등 검색용 칸, 태그·분류, 수정 이력 필요 |
| PDF | 코드에 Storage 사용 없음. README상 "업로드 꺼짐, 버킷 없음, storage.objects 정책 없음" | 비공개 버킷, 파일↔자료 연결 테이블, 형식·크기 검증 신규 |
| 프로젝트 연결 | 자료 1건 = 프로젝트 1개(`materials.project_id`, ON DELETE RESTRICT) | 다대다(`project_materials`) 필요, 연결 해제 ≠ 삭제 |
| 삭제 기록 | `deleted_records` + `archive_deleted_row` 트리거 있음 | 수정 이력(revisions)은 없음 |
| 배포 | 이 폴더의 `.vercel/project.json` = `ai-wiki-food`(시연판으로 추정) | 실서비스 배포는 다른 프로젝트 — 배포 시 반드시 대상 확인 |

## 2. 단계별 계획 (각 단계 끝에 회귀 테스트 + 보고)

### 2단계 — 공개 페이지·접근 정책 (코드만, DB 변경 없음)
- `isPublicPath`에 `/`, `/about`, `/features`, `/guide`, `/library/preview` 추가. 나머지는 지금처럼 로그인 필요.
- 공개 페이지는 사용자 데이터·쓰기 버튼·AI 버튼을 렌더링하지 않음. 서버 액션·API는 기존 `getActionDenial`/`getApiDenial` 그대로(비회원 → 401).
- 라이브러리 미리보기 데이터: 비회원(anon)은 `materials`를 못 읽으므로 5단계의 공개용 함수가 생기기 전까지는 "건수·대표 주제" 같은 정적 요약만 표시.

### 3단계 — 자유 회원가입
- 헤더 "회원가입" = 같은 Google 흐름(처음이면 자동 가입, `user` 역할). 로그인 화면 문구 정리.
- 관리자 승격 경로가 기존 두 함수뿐임을 SQL 테스트로 재확인(신규 회원이 `role` 변경 시도 → 거부).
- 사용자 확인 사항: Supabase 대시보드 Auth → "Allow new users to sign up" 켜짐.

### 4단계 — 디자인 시스템·홈페이지
- `globals.css`에 색·간격 토큰(흰 배경, 네이비 `#0f2747` 계열, 회색 본문), 공통 `Container/Section/Button` 정도만.
- 공개 헤더(로고·서비스 소개·주요 기능·라이브러리·로그인·회원가입)와 로그인 후 앱 헤더 분리, 모바일 메뉴.
- 홈: Hero → 주요 기능 4개 → 이용 흐름 → 라이브러리 미리보기 → 이용 안내 → Footer. 애니메이션·그라데이션 없음.

### 5단계 — 라이브러리 구조 (DB 마이그레이션 0005)
- `materials`에 검색용 칸 추가(기존 `data` jsonb는 그대로 유지, 값은 `data`에서 채움):
  `title, authors, pub_year, journal, doi, keywords text[], tags text[], category, source, abstract`.
- 인덱스: `lower(doi)` 고유(부분), `pg_trgm` 제목 검색, 연도·등록일 정렬, 태그 GIN.
- `material_revisions`(수정 전 값·수정자·시각) 트리거. 삭제는 기존 `deleted_records`.
- 비회원 미리보기: 서지 정보만 돌려주는 `public_library_preview()` 함수(등록자·이메일 제외).
- `SupabaseStore`에 서버 검색·페이지 나누기 추가(기존 메서드는 유지).
- 기존 109건: 행 삭제·재생성 없이 `UPDATE`로 칸만 채움. 전후 건수·id·`data` 해시 비교.

### 6단계 — PDF 업로드·자료 관리 (Storage)
- 비공개 버킷 `library-pdfs`, PDF만(`application/pdf` + 파일 앞 `%PDF-` 확인), 최대 20MB.
- 경로 `materials/{material_id}/{file_id}.pdf`, 테이블 `material_files(id, material_id FK, object_path 고유, size, sha256, uploaded_by, created_at)` — 같은 sha256 중복 차단.
- 열람은 서버가 만든 짧은 서명 URL(로그인 사용자만). 업로드 권한은 결정 사항 ① 따름.
- DOI 조회(Crossref, 무료·키 없음), PDF 본문에서 DOI·제목 추출, 일괄 등록 + 실패 건 재시도.
- 저장 용량: Free 플랜 1GB → 기존 `storage_level` 경고 방식과 같은 기준으로 업로드 차단.

### 7단계 — 라이브러리·프로젝트 다대다
- `project_materials(project_id, material_id, linked_by, linked_at, PK 둘)` + 기존 `project_id`로 백필.
- 기존 `materials.project_id`는 당분간 남겨 호환(읽기 경로를 순차 전환), 이후 단계에서 정리.
- "프로젝트에서 빼기"(연결만 삭제)와 "라이브러리에서 삭제"(자료 삭제 + 기록 보관) 버튼·확인 문구 분리.
- `admin_delete_project`는 연결만 지우고 자료는 남기도록 수정.

### 8단계 — 전체 회귀·보안 테스트
- 기존 9-1~10-9 + 읽기 전용 회귀, 새 RLS 테스트(비회원/회원/관리자 × 각 테이블·버킷), 업로드 형식·크기, 승격 시도, 109건 체크섬.
- 백업·복구 문서: 마이그레이션 전 `pg_dump`(사용자가 실행) + JSON 내보내기, 되돌리기 SQL 동봉.

## 3. 승인이 필요한 시점
- 실서비스 Supabase에 마이그레이션 적용(5·6·7단계) — SQL은 먼저 파일로만 작성하고 검토 후 승인.
- Storage 버킷 생성, Supabase Auth 설정 확인.
- 외부 API 호출(Crossref·KCI·Gemini), 새 패키지 설치(PDF 해석 라이브러리).
- 커밋·푸시·실서비스 배포. 시연용 Vercel 프로젝트는 손대지 않음.

## 4. 기본값으로 정한 결정 (바꿀 수 있음)
1. 라이브러리 자료 등록·PDF 업로드·수정·삭제: **관리자만**. 회원은 열람·검색·자기 프로젝트 논문에 인용.
2. 비회원 공개 범위: **제목·저자·연도·학술지·키워드**(초록·PDF·등록자 비공개).
3. 일반 회원 AI: **이번 고도화에서는 열지 않음**(별도 단계에서 한도 검증 후).
4. DB 검증: **시험용 Supabase 프로젝트(무료)**에서 먼저 적용·테스트 후 실서비스 적용.
