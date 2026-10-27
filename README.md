# AI WIKI — 한중 음식문화 연구 관리 시스템

한국외대 한중문화 AI 데이터 분석 대학원 수업 과제로 개발한 연구 지원 웹앱입니다.
연구 주제인 **한중 음식문화 비교연구**를 위해 연구 프로젝트와 참고 자료를 관리하고,
AI 글쓰기 구상을 도와주는 화면을 제공합니다.

## 주요 기능

- **홈 화면**: 앱 소개와 처음 사용자를 위한 시작 가이드
- **연구 프로젝트 관리**: 프로젝트명·연구 주제·설명 입력, 목록/상세 조회, 생성일 기록
- **연구 자료 관리**: 논문 제목·저자·발행 연도·키워드·초록·연구 메모를 프로젝트별로 등록·조회
- **AI 글쓰기 화면**: 연구 주제, 글의 종류, 핵심 내용을 입력하면 Google Gemini가 초안을
  작성해 화면에 보여줍니다. 서버에 API 키가 설정되어 있지 않으면 실제 AI를 호출하지 않고
  "연결되지 않음" 상태를 그대로 보여줍니다(현재 단계에서는 연구 자료 자동 연동, Drive/옵시디언
  저장, HWPX 출력은 포함되지 않습니다).
- **옵시디언 연동**: 옵시디언 보관함(Vault) 경로를 설정하고, 프로젝트 상세 화면에서 버튼 한 번으로
  해당 프로젝트를 `AI-WIKI/프로젝트명/` 폴더에 `프로젝트 정보.md`, `연구 메모.md`, `논문 자료.md`로
  내보냅니다. 이미 존재하는 파일은 절대 덮어쓰지 않고 건너뜁니다.
- **Google Drive 연동**: Google 계정을 OAuth로 연결하면, Drive의 `AI-WIKI/프로젝트명/` 폴더에
  옵시디언과 동일한 3개 Markdown 파일을 업로드합니다. `drive.file` 권한만 사용하며(앱이 만든
  파일에만 접근), Drive에 같은 이름의 파일이 있으면 덮어쓰지 않고 건너뜁니다. Google Docs 형식
  저장은 선택지는 있지만 아직 구현되지 않았습니다(다음 단계 예정).

## 기술 스택

- [Next.js](https://nextjs.org) (App Router) + TypeScript
- Tailwind CSS
- 로컬 JSON 파일 기반 데이터 저장 (`data/db.json`, 최초 실행 시 자동 생성)

데이터 저장(`src/lib/storage`)과 AI 글쓰기(`src/lib/ai`)는 인터페이스로 분리되어 있어,
추후 구글 드라이브 연동, 옵시디언 연동, 실제 AI 모델 연동, HWPX 출력 기능을
기존 화면 구조를 크게 바꾸지 않고 추가할 수 있도록 구성했습니다.

## 실행 방법

### 1. 필요 환경

- Node.js 18 이상 (권장: 20 이상)
- npm

### 2. 패키지 설치

프로젝트 폴더에서 아래 명령어를 실행합니다. (최초 1회만 실행하면 됩니다)

```bash
npm install
```

### 3. 개발 모드로 실행하기

```bash
npm run dev
```

실행 후 브라우저에서 [http://localhost:3000](http://localhost:3000) 으로 접속합니다.

### 4. 운영(프로덕션) 모드로 실행하기

```bash
npm run build
npm run start
```

마찬가지로 [http://localhost:3000](http://localhost:3000) 에서 확인할 수 있습니다.

## 데이터 저장 위치

입력한 연구 프로젝트와 자료는 프로젝트 폴더의 `data/db.json` 파일에 저장됩니다.
이 파일은 앱을 처음 실행하고 프로젝트를 하나 이상 생성하면 자동으로 만들어집니다.
별도의 데이터베이스 서버 설치가 필요하지 않습니다.

> 주의: `data/db.json`을 직접 삭제하면 저장된 모든 연구 프로젝트와 자료가 사라집니다.

옵시디언 저장 경로 설정은 `data/obsidian-settings.json`에 별도로 저장됩니다. 아무 설정도
하지 않으면 기본값으로 `~/Documents/Obsidian Vault`를 사용합니다.

## 옵시디언 연동 사용 방법

1. 상단 메뉴의 **설정**(`/settings/obsidian`)에서 옵시디언 보관함(Vault)의 절대 경로를
   확인하고 저장합니다. 경로가 실제로 존재하고 쓰기 권한이 있는지 자동으로 검증합니다.
2. 연구 프로젝트 상세 화면의 **옵시디언으로 내보내기** 버튼을 누르면, 설정된 Vault 아래
   `AI-WIKI/<프로젝트명>/` 폴더에 다음 3개 파일을 생성합니다.
   - `프로젝트 정보.md` — 프로젝트명, 연구 주제, 설명, 생성일
   - `연구 메모.md` — 등록된 연구 자료의 메모 모음
   - `논문 자료.md` — 등록된 연구 자료 목록(제목·저자·연도·키워드·초록)
3. 같은 이름의 파일이 이미 존재하면 **절대 덮어쓰지 않고 건너뜁니다** — 옵시디언에서 직접
   편집한 내용을 보존하기 위한 의도적인 동작입니다. 화면에는 파일별로 생성/건너뜀/실패 상태가
   표시됩니다.
4. 지정한 경로를 찾을 수 없거나 쓰기 권한이 없으면 원인을 구체적으로 안내하는 오류 메시지가
   표시됩니다.

> 참고: 현재는 "내보내기" 버튼을 눌렀을 때만 동작하는 수동 내보내기 기능입니다. 자료를
> 추가한 뒤 옵시디언 파일에도 반영하려면, 아직 작성되지 않은 상태의 파일(비어 있거나
> 자동 생성된 파일)을 지우고 다시 내보내기를 실행하면 최신 내용으로 새로 생성됩니다.

## Google Drive 연동 설정 방법

### 1. Google Cloud Console 설정 (이미 완료하신 항목 포함)

1. Google Cloud 프로젝트 생성, Drive API 활성화
2. OAuth 동의 화면: User Type **외부**, 상태 **테스트**로 두고 사용할 Google 계정을
   테스트 사용자로 등록 (심사 불필요)
3. OAuth 2.0 클라이언트 ID 생성 (Web application)
   - 승인된 JavaScript 원본: `http://localhost:3000`
   - 승인된 리디렉션 URI: `http://localhost:3000/api/auth/google/callback`
4. 발급된 **클라이언트 ID**와 **클라이언트 보안 비밀(Client Secret)**을 복사해 둡니다.

### 2. 환경변수 설정 (.env.local)

프로젝트 루트에 `.env.local.example`을 복사해 `.env.local`을 만들고, 1번에서 발급받은
값을 직접 입력합니다. **이 파일은 Git과 백업 ZIP에 절대 포함되지 않습니다**
(`.gitignore`의 `.env*` 규칙으로 이미 제외됨).

```bash
cp .env.local.example .env.local
```

```env
GOOGLE_CLIENT_ID=실제_클라이언트_ID
GOOGLE_CLIENT_SECRET=실제_클라이언트_보안_비밀
GOOGLE_REDIRECT_URI=http://localhost:3000/api/auth/google/callback
```

값을 입력한 뒤에는 개발 서버를 **반드시 재시작**해야 환경변수가 반영됩니다.

```bash
npm run dev
```

### 3. 계정 연결 및 테스트

1. 상단 메뉴의 **Google Drive 설정**(`/settings/google-drive`)으로 이동합니다.
2. "Google 계정 연결하기"를 클릭 → Google 동의 화면에서 테스트 사용자로 등록한
   계정으로 로그인하고 권한을 허용합니다.
3. 연결이 완료되면 연결된 계정 이메일이 화면에 표시됩니다.
4. 연구 프로젝트 상세 화면의 **Google Drive로 내보내기** 버튼을 누르면 Drive의
   `AI-WIKI/<프로젝트명>/` 폴더에 3개의 Markdown 파일이 생성됩니다. Drive에서
   직접 열어 내용을 확인하세요.
5. 같은 버튼을 다시 누르면 이미 있는 파일은 "건너뜀"으로 표시되고 덮어쓰지 않습니다.
6. **연결 해제** 버튼을 누르면 로컬에 저장된 토큰이 삭제되고, Drive에 이미 올라간
   파일에는 영향이 없습니다.

### 토큰 저장 위치와 보안

- 인증 토큰은 `data/google-tokens.json`에 저장됩니다 (`.gitignore`의 `/data/` 규칙으로
  Git과 백업 ZIP에서 자동 제외됩니다).
- `.env.local`과 `data/google-tokens.json`은 **절대 다른 사람과 공유하거나 제출용 ZIP에
  포함하지 마세요**. 두 파일 모두 이미 `.gitignore`에 의해 보호됩니다.
- OAuth 동의 화면이 "테스트" 상태인 동안은 refresh token이 7일 후 만료될 수 있습니다.
  만료되면 설정 화면에 "다시 연결해주세요"라는 안내가 표시되며, 같은 방법으로 재연결하면
  됩니다.

## AI 글쓰기 설정 방법

1. [Google AI Studio](https://aistudio.google.com)에서 Gemini API 키를 발급받습니다.
2. `.env.local`에 아래 줄을 추가합니다 (`.env.local.example` 참고).

   ```env
   GEMINI_API_KEY=실제_발급받은_키
   ```

3. 개발 서버를 재시작합니다 (`npm run dev`).
4. `/write` 화면 상단 안내가 "AI 글쓰기 기능이 연결되어 있습니다"로 바뀌면 정상입니다.
5. 연구 주제·글의 종류·핵심 내용을 입력하고 "AI로 초안 생성 요청"을 누르면 실제 AI가
   생성한 초안이 아래에 표시됩니다.

**사용 모델**: `gemini-3.5-flash-lite` (Gemini API 공식 `generateContent` 엔드포인트,
`POST https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent`
사용). 2026년 10월 기준 공식 가격 문서(ai.google.dev/gemini-api/docs/pricing)에서 입출력
토큰이 무료 등급으로 제공됨을 확인한 모델입니다. 다만 정확한 분당/일별 요청 한도는 공식
문서에 표로 공개되어 있지 않으므로, 실제 한도는 [Google AI Studio의 Rate Limits 화면](https://aistudio.google.com/rate-limit)에서
계정별로 직접 확인하세요.

> 참고: 처음에는 공식 문서가 "권장"하는 Interactions API와 `gemini-3.8-flash` 모델을
> 사용했으나, 실제 테스트에서 이 모델이 (API 방식과 무관하게) 과부하로 수십~수백 초가
> 걸려 타임아웃이 발생했습니다. 같은 요청을 `gemini-3.5-flash-lite`로 보내면 1~3초 내에
> 응답해 `generateContent` + 이 모델 조합으로 교체했습니다.
**출처에 대한 주의**: AI에게 "사용자가 입력하지 않은 참고문헌·통계·인용을 만들어내지 말 것"을
명시적으로 지시하지만, AI가 생성한 내용은 항상 참고용 초안으로만 취급하고 인용·출처는
반드시 직접 확인한 뒤 사용해야 합니다.
**API 키가 없을 때**: 외부 API를 전혀 호출하지 않고, 기존과 동일하게 "연결되지 않음"
메시지만 표시합니다(가짜 결과를 보여주지 않습니다).
**오류 구분**: API 키 오류(400/403), 결제 문제(402), 사용량 한도 초과(429), 일시적 서비스
장애(408/503/5xx)를 서로 다른 메시지로 구분해 보여줍니다.
**다음 단계(이번 구현 범위 제외)**: 프로젝트의 연구 자료를 프롬프트에 자동 포함, 생성된
초안을 Drive/옵시디언 "AI 초안" 폴더에 저장하는 기능은 아직 구현되지 않았습니다.

## 폴더 구조 (핵심만)

```
src/
  app/
    page.tsx              # 홈 화면
    projects/              # 연구 프로젝트 목록·생성·상세
    write/                  # AI 글쓰기 화면
    settings/obsidian/      # 옵시디언 연동 설정 화면
    settings/google-drive/  # Google Drive 연동 설정 화면
    api/ai/draft/           # AI 글쓰기 API (키 설정 시 실제 생성, 없으면 미연결 응답)
    api/auth/google/        # Google OAuth 로그인/콜백 라우트
  components/
    NavBar.tsx              # 상단 내비게이션
    ObsidianSettingsForm.tsx       # 옵시디언 경로 설정 폼
    ObsidianExportPanel.tsx        # 프로젝트 상세 화면의 옵시디언 내보내기 버튼/상태 표시
    GoogleDriveConnectionPanel.tsx # Google 계정 연결/해제 UI
    GoogleDriveExportPanel.tsx     # 프로젝트 상세 화면의 Drive 내보내기 버튼/상태 표시
  lib/
    types.ts                # 데이터 타입 정의
    actions.ts              # 프로젝트/자료 생성 서버 액션
    storage/                # 데이터 저장소 인터페이스 (추후 구글 드라이브 등으로 교체 가능)
    ai/                     # AI 글쓰기 Provider (NotConnected / Google Gemini)
    obsidian/                # 옵시디언 내보내기 로직(설정 저장, 경로 검증, 마크다운 생성)
    googleDrive/             # Google OAuth/Drive API 연동 로직(토큰 저장, 폴더/파일 생성)
```

## 다음 개발 단계 (예정)

- Google Docs 형식 저장 (현재는 인터페이스만 존재)
- 옵시디언/Drive 연동 고도화 (자료 추가 시 자동 반영/업데이트 옵션)
- AI 글쓰기에 프로젝트의 연구 자료(논문/메모) 자동 반영
- AI 작성 결과물을 Drive/옵시디언 "AI 초안" 폴더에 저장
- 한국외대 학위논문 형식 HWPX 출력 기능
