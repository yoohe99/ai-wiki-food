# Google Drive 연구자료 가져오기: 구현 계획 (2026-11-17)

> 이 문서는 계획이다. 코드, 운영 DB, Google Cloud 설정, 배포는 하나도 바꾸지 않았다.

## 1. 기존 구조 분석

| 항목 | 현재 |
|---|---|
| 로그인 | Supabase Auth의 Google 로그인. Drive 앱과 별개이며 Drive 권한을 요청하지 않는다. 그대로 둔다. |
| Drive OAuth | `src/lib/googleDrive/*`, `/api/auth/google/{login,callback}`. `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI` 사용. 권한은 **`drive.file` 하나**. state 쿠키로 CSRF를 막는다. |
| 토큰 저장 | `data/google-tokens.json` **파일 1개**를 모든 사용자가 같이 쓴다. 평문이다. |
| 로그인 모드 | `isDriveDisabledByLoginMode()` 때문에 실서비스(`AUTH_MODE=supabase`)에서는 Drive가 **꺼져 있다**. 이유는 위의 공용 토큰 파일이다. |
| 기능 | 프로젝트 내보내기, AI 초안 저장. `AI-WIKI` 폴더를 찾고 없으면 만든다(`driveFs.ensureFolder`). |
| 의존성 | `googleapis` 설치되어 있음. Picker는 브라우저에서 Google 스크립트(`apis.google.com/js/api.js`)를 불러 쓴다. |
| 라이브러리·Storage | PDF 저장소(Storage 버킷)와 `material_files` 테이블은 **아직 없다.** 고도화 계획 6단계에 들어 있다. Drive 가져오기는 이것이 먼저 있어야 한다. |

## 2. Google 공식 문서 확인 결과

| 질문 | 공식 문서 내용 | 판단 |
|---|---|---|
| `drive.file`은 어떤 권한인가 | **non-sensitive**로 분류된다. 앱이 만든 파일과, 사용자가 Picker 등으로 앱에 연 파일에만 접근한다. | 심사 부담이 가장 적다. 이것을 쓴다. |
| 넓은 권한(`drive.readonly`, `drive`) | **restricted**로 분류된다. 제한 범위 OAuth 앱 검증을 받아야 하고, 데이터를 서버에 저장하거나 전송하면 **보안 평가(security assessment)** 도 받아야 한다. | 서버에 PDF를 복사하는 이 기능에는 사실상 연간 외부 보안 평가가 필요하다. 쓰지 않는다. |
| 폴더 선택 | `DocsView.setSelectFolderEnabled(true)`로 Picker에서 폴더를 고를 수 있다. | 가능하다. |
| 고른 폴더 **안의 파일**도 `drive.file`로 읽을 수 있나 | 공식 문서에서 **명시적인 문장을 찾지 못했다.** | 확정하지 않는다. 실제 토큰으로 시험해서 확인한다(9단계). |
| 하위 폴더 탐색 | `'폴더ID' in parents` 검색은 직속 자식만 돌려준다. 하위까지 한 번에 찾는 기능은 없다. | 폴더마다 차례로 펼쳐서 보여 준다. |
| Picker 준비물 | 웹용 OAuth Client ID, **API 키**(사이트 주소와 `https://docs.google.com/*`로 제한), **App ID = 프로젝트 번호**. Client ID와 같은 Cloud 프로젝트여야 한다. Picker를 쓰는 동안 사용자는 Google에 로그인되어 있어야 한다. | 새 설정이 필요하다(아래 4절). |

### 결론: 폴더 안 파일 확인 결과에 상관없이 동작하는 설계

- **파일을 고르는 곳은 Google Picker 화면 자체**로 한다. 연결 폴더를 시작 위치로 열고(`setParent(folderId)`), 폴더 탐색과 여러 파일 선택을 켠다.
  - Picker에서 사용자가 고른 파일은 `drive.file`로 확실히 접근할 수 있다.
- AI-WIKI 안의 "폴더 열기" 목록은 **앱이 접근 권한을 가진 파일만** 보여 준다. 앱이 만든 파일, Picker에서 고른 파일이 여기에 해당한다.
  - 시험에서 "폴더를 고르면 안의 파일도 보인다"고 확인되면 이 목록을 폴더 전체로 넓힌다.
- 넓은 권한(restricted)은 쓰지 않는다. 필요해지면 그때 비용과 심사 기간을 먼저 보고한다.

## 3. 요구사항과 충돌하는 점 (먼저 결정 필요)

1. **"Access Token을 클라이언트에 노출하지 않는다"와 Picker는 동시에 지킬 수 없다.**
   - 웹 Picker는 브라우저에서 `setOAuthToken(accessToken)`을 받아야만 동작한다.
   - 대안:
     - (a) 서버가 `drive.file` 범위의 **짧은 수명(최대 1시간) access token만** Picker를 열 때 건넨다. refresh token과 Client Secret은 절대 내보내지 않는다. **(권장)**
     - (b) Picker를 쓰지 않는다. 그러면 `drive.file`로는 기존 파일을 고를 방법이 없어 restricted 권한이 필요하다.
2. **기존 Drive OAuth 설정을 바꾸지 말라는 규칙.**
   - 실서비스에서 사용자마다 Drive를 연결하려면 다음이 필요하다. 모두 Google Cloud 설정 변경이므로 승인이 필요하다.
     - 실서비스 주소의 Redirect URI 추가
     - JavaScript origin 추가
     - Picker API 사용 설정
     - API 키 발급
     - OAuth 동의 화면을 "프로덕션"으로 전환(non-sensitive 권한만 쓰므로 간단한 검증)
   - 대안: 기존 클라이언트는 그대로 두고, 같은 프로젝트에 **실서비스용 OAuth 클라이언트를 새로 하나 만든다.** 로컬 내보내기 기능에는 영향이 없다. **(권장)**
3. **기존 Drive 내보내기 보존.**
   - 로컬 모드(파일 토큰)는 지금과 똑같이 둔다.
   - 로그인 모드에서만 새 사용자별 토큰 저장소를 쓴다.
   - 그러면 실서비스에서도 내보내기를 다시 켤 수 있다. 다만 이것은 별도 승인 항목이다.

## 4. 필요한 설정과 키 (사용자가 Google Cloud와 Vercel에서 직접)

| 이름 | 위치 | 비고 |
|---|---|---|
| `GOOGLE_DRIVE_CLIENT_ID` / `GOOGLE_DRIVE_CLIENT_SECRET` | 서버 환경변수 | 실서비스용 Drive 클라이언트. 로그인 클라이언트와 다르다. |
| `GOOGLE_DRIVE_REDIRECT_URI` | 서버 | `https://<실서비스>/api/drive/callback` |
| `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY` | 브라우저에 공개된다 | 공개되어도 되는 키다. 사용처를 사이트 주소와 docs.google.com으로, API를 Picker와 Drive로 **반드시 제한**한다. |
| `NEXT_PUBLIC_GOOGLE_APP_ID` | 브라우저에 공개된다 | Cloud 프로젝트 번호 |
| `DRIVE_TOKEN_ENC_KEY` | 서버 | 32바이트 임의값(base64). 토큰 암호화 키. 잃어버리면 모든 사용자가 다시 연결해야 한다. |
| Cloud 콘솔 | — | Drive API와 Picker API 사용 설정, JS origin 추가, 동의 화면에 `drive.file`만 등록 |

비용: Drive API와 Picker API는 무료 할당량 안에서 쓴다. 유료 API는 없다.

## 5. Supabase 설계 (마이그레이션 0008 예정. 파일만 작성하고 검토 후 적용)

```text
drive_connections        사용자당 1행
  user_id uuid PK → profiles(id) on delete cascade
  google_email text, google_sub text
  token_ciphertext text   -- AES-256-GCM(iv|tag|cipher), refresh token 포함 전체
  scopes text, connected_at, updated_at, revoked_at
  RLS: 본인만 select/insert/update/delete. 관리자도 읽지 않음(토큰은 본인 것만).

drive_folders            사용자가 연결한 폴더(여러 개 가능)
  id uuid PK, user_id → profiles, drive_folder_id text, name text,
  created_by_app bool, linked_at
  unique(user_id, drive_folder_id). RLS: 본인만.

drive_imports            가져오기 작업 기록(성공/실패/중복, 재시도용)
  id uuid PK, user_id, drive_file_id, drive_file_name, mime_type, size,
  drive_modified_time, md5_checksum, status ('pending'|'done'|'duplicate'|'failed'),
  error text, material_id → materials(id) on delete set null, created_at
  RLS: 본인 + 관리자 읽기, 쓰기는 서버 액션(본인 행만).

material_files           (고도화 6단계와 같은 테이블. 따로 만들지 않는다)
  + source 'upload'|'drive', drive_file_id, original_name
  unique(sha256)  → 같은 파일 중복 차단
```

- **토큰 암호화**: 서버에서 Node `crypto`(AES-256-GCM)로 암호화한 뒤 저장한다. DB에는 암호문만 있다. 로그인한 사용자 세션으로 저장하므로 Service Role Key는 쓰지 않는다.
- **Storage**: 비공개 버킷 `library-files`를 쓴다.
  - 허용 형식: PDF, DOCX, DOC, HWPX의 MIME과 파일 앞부분 서명(`%PDF-`, ZIP `PK`, DOC `D0CF11E0`)을 둘 다 확인한다.
  - 크기: 최대 20MB.
  - 경로: `materials/{material_id}/{file_id}.{ext}`
  - 정책:
    - 읽기는 로그인 사용자에게만 서명 URL로 허용한다.
    - 업로드는 결정 사항 ②에 따른다.
- **중복 검사(2중)**:
  1. 파일 중복: Drive `md5Checksum`으로 빠르게 1차 확인하고, 내려받은 뒤 sha256으로 확정한다.
  2. 논문 중복: DOI가 같거나, 제목·연도를 정규화한 값이 같으면 기존 CSV/KCI 중복 검사(`analyzeImportCsv`)를 그대로 쓴다.
     - 중복이면 새 자료를 만들지 않는다.
     - 선택 사항: 기존 자료에 파일만 붙인다.
- 기존 109건은 읽기만 한다. 새 행만 추가한다.

## 6. 화면 (라이브러리 › Google Drive 탭)

```text
[Google Drive 연결]  연결됨: name@gmail.com · 연결 해제
연결 폴더: AI-WIKI ▾   [폴더 선택] [폴더 생성] [폴더 열기]
┌ 파일 목록 (이름 · 유형 · 수정일 · 상태) ───────────────┐
│ ☐ 논문A.pdf     PDF   2026-10-02   가져올 수 있음 [미리보기] │
│ ☐ 메모.docx     DOCX  2026-09-30   가져올 수 있음          │
│ ☐ 논문B.pdf     PDF   2026-08-11   이미 등록됨(중복)        │
└───────────────────────────────────────────────┘
[Drive에서 파일 고르기(Picker)]   [선택 파일 가져오기 (최대 10건)]
결과: 성공 2 · 중복 1 · 실패 0  [실패 건 다시 시도]
```

- 디자인은 흰 배경, 딥 네이비, 얇은 테두리를 유지한다.
- **PDF 미리보기**: 서버가 사용자 토큰으로 파일을 받아 그대로 전달하는 방식(`/api/drive/files/[id]/preview`)이다. 저장하지 않고, 받을 때 크기 제한을 둔다.
  - 사용자 토큰이 브라우저로 가지 않는다.
  - 대안: Drive `webViewLink`를 새 탭에서 연다.

## 7. 서버 흐름과 권한 확인

1. `/api/drive/connect`:
   - 로그인을 확인한다.
   - state와 PKCE를 만든다. state에 user_id를 서명해 넣는다.
   - `access_type=offline` + `drive.file` + `include_granted_scopes`로 Google에 보낸다.
2. `/api/drive/callback`:
   - state, 쿠키, 현재 로그인 사용자가 같은지 확인한다.
   - 토큰을 암호화해서 `drive_connections`에 저장한다.
3. 모든 Drive 서버 액션:
   - `requireUser()`를 거친다.
   - **현재 사용자 본인의** 연결만 복호화한다. 요청 값에 user_id를 받지 않는다.
   - fileId가 이 사용자의 Picker 선택이나 연결 폴더 목록에 있는 것인지 Drive API로 다시 확인한다.
4. 가져오기 (한 번에 최대 10건, 순서대로 처리):
   - 메타데이터를 확인한다.
   - 1차 중복 검사를 한다.
   - 내려받는다. 20MB가 넘으면 중단한다.
   - 서명과 sha256을 확인한다.
   - Storage에 업로드한다.
   - 메타데이터를 추출한다:
     - PDF: 본문에서 DOI와 제목을 찾는다.
     - DOCX/HWPX: ZIP 안의 XML에서 제목을 찾는다.
     - DOC: 파일명만 쓴다.
   - DOI가 있으면 Crossref를 조회한다. 별도 승인이 있을 때만 한다.
   - `materials`와 `material_files`를 만들고 `drive_imports`에 결과를 남긴다.
   - 실패하면 Storage에 올린 파일을 지워 되돌린다.
5. Drive 원본은 읽기만 한다. 이동, 삭제, 이름 변경을 하지 않는다. 폴더 생성만 쓴다.
6. 연결 해제: Google 토큰을 취소(revoke)하고, 암호문을 지우고, 기록을 남긴다.
7. 자동 동기화와 대량 가져오기는 만들지 않는다. 별도 승인 후에 만든다.

## 8. 구현 순서

| 단계 | 내용 | 필요 승인 |
|---|---|---|
| D0 | 고도화 5·6단계 선행(라이브러리 칸, `material_files`, Storage 버킷) | DB·Storage |
| D1 | 사용자별 토큰 저장소(암호화) + 새 connect/callback. 로컬 파일 방식은 유지 | 마이그레이션 0008 |
| D2 | 폴더 생성/선택(Picker), 연결 폴더 목록·하위 폴더 탐색 | Cloud 설정(API 키·Picker) |
| D3 | 파일 목록·미리보기 | — |
| D4 | 가져오기(PDF 먼저 → DOCX → DOC → HWPX), 중복 검사, 결과·재시도 | — |
| D5 | 시험: 가짜 Drive 응답으로 단위·권한 테스트 → 시험용 계정으로 실제 Drive 1~2건 확인 | 실제 Drive 호출 |
| D6 | 보안 점검(타 사용자 토큰·파일 접근 차단, RLS 테스트), 회귀 테스트 | — |

## 9. 실제 확인이 필요한 것 (시험용 Google 계정)

- Picker로 **폴더만** 고른 뒤, 그 안의 기존 파일을 `files.list`로 볼 수 있는지 확인한다. 결과에 따라 "폴더 열기" 목록 범위를 정한다.
- `md5Checksum`이 일반 파일에 내려오는지, Google 문서(Docs) 형식은 제외되는지 확인한다.
- 동의 화면이 "테스트" 상태일 때 refresh token 유효기간(7일)이 지나 만료되는지 확인한다. 실서비스에서는 "프로덕션" 전환이 필요하다.
