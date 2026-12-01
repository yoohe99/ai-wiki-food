# Google Drive `drive.file` 권한 검증 (2026-11-17)

- **이 문서는 검증 결과만 담고 있다.** 코드, DB, Google Cloud 설정은 바꾸지 않았고 실제 API도 호출하지 않았다.
- **근거:** Google 공식 문서와 개발자 공개 실험 기록을 함께 봤다.
- **확인 수준:**
  - "공식": Google 문서에 적혀 있다.
  - "실험": 공식 문서에는 명시가 없고 다른 개발자의 실측 결과다.
  - "추론": 앞의 둘을 바탕으로 판단했다.

## 1. 질문별 결론

| # | 질문 | 결론 | 근거 |
|---|---|---|---|
| 1 | Picker로 고른 폴더의 ID를 얻을 수 있나 | **된다.** `DocsView.setSelectFolderEnabled(true)`로 폴더를 고르면 콜백으로 폴더 ID가 온다. 이 폴더 자체는 "사용자가 앱에 연 항목"이 된다. | 공식(DocsView), 공식(drive.file 정의) |
| 2 | 그 폴더 안의 파일 목록을 Drive API로 조회할 수 있나 | **원칙적으로 안 된다.** `'폴더ID' in parents`로 검색하면 앱이 접근할 수 있는 항목만 나온다. 앱이 만들었거나, 사용자가 Picker로 고른 파일만 해당한다. 사용자가 직접 올린 기존 파일은 빠진다. 실측 사례에서도 폴더만 고르면 빈 목록이 나왔고, `drive.readonly`로 바꾸자 전체 32건이 나왔다. | 실험, 추론. 공식 문서에는 이 경우가 적혀 있지 않다. |
| 3 | 폴더 안 PDF를 서버에서 내려받을 수 있나 | **파일마다 다르다.** 앱이 만든 파일이나 Picker로 고른 파일은 `files.get?alt=media`로 내려받을 수 있다. 고르지 않은 파일은 같은 폴더에 있어도 내려받을 수 없다(찾을 수 없음 처리). Google 문서 형식은 `files.export`로만 받을 수 있고 10MB까지다. | 공식(다운로드 안내), 추론 |
| 4 | 개별 선택과 폴더 탐색은 어떻게 다른가 | 아래 2절에 정리했다. | |
| 5 | `drive.file`로 되는 것과 안 되는 것 | 아래 3절에 정리했다. | |
| 6 | 권한을 넓히지 않고 원하는 경험을 만드는 법 | 아래 5절의 "폴더 기반 Picker" 방식이다. | |

**중요한 함정:** 앱이 만든 `AI-WIKI` 폴더라도, 사용자가 Drive 웹사이트에서 그 안에 직접 넣은 PDF는 앱이 볼 수 없다. 앱이 만든 것은 폴더일 뿐 그 파일은 아니기 때문이다. Picker로 한 번 고르게 해야 한다.

## 2. "개별 선택"과 "폴더 탐색"의 차이

| | Picker로 개별 파일 선택 | 앱이 폴더 안을 직접 탐색 |
|---|---|---|
| 목록을 그리는 쪽 | Google Picker 화면. Google이 사용자 권한으로 그리므로 폴더 안 파일이 모두 보인다. | AI-WIKI 화면. 앱 토큰으로 Drive API를 호출한다. |
| 앱이 얻는 권한 | 고른 파일마다 접근 권한이 생긴다. | 폴더 안 모든 파일을 읽는 권한이 필요하다. |
| 필요한 권한 등급 | `drive.file` (non-sensitive) | `drive.readonly` (restricted) |
| 파일명·유형·수정일 표시 | Picker 안에서 보인다. 고른 뒤에는 AI-WIKI 목록에도 나온다. | AI-WIKI 화면에서 바로 보인다. |

## 3. `drive.file`만으로 가능한 범위와 불가능한 범위

**가능**
- 앱이 `AI-WIKI` 폴더와 하위 폴더를 만들고, 그 폴더 ID를 저장하는 것.
- Picker로 기존 폴더를 골라 ID를 저장하는 것.
- Picker를 연결 폴더에서 바로 열고(`setParent`), 하위 폴더를 오가며 보는 것. 이때 PDF, DOCX, DOC, HWPX만 보이게 거를 수 있다(`setMimeTypes`). 여러 파일을 한 번에 고를 수 있다.
- 고른 파일의 메타데이터를 읽고(이름, 유형, 수정일, 크기, `md5Checksum`), 서버에서 내려받고, Storage에 복사하고, Library에 등록하는 것.
- Picker 업로드 화면으로 Drive의 AI-WIKI 폴더에 새 파일을 올리는 것. 이렇게 올린 파일은 바로 접근할 수 있다.
- 한 번 고른 파일을 나중에 다시 목록으로 보여 주는 것. 앱이 접근 권한을 계속 가지고 있다.

**불가능**
- 폴더만 연결해 두고, 그 안의 기존 파일 전체를 AI-WIKI 화면에 자동으로 보여 주는 것.
- 사용자가 Drive에 나중에 추가한 파일을 앱이 저절로 알아채는 것(자동 동기화).
- 사용자가 고르지 않은 파일을 서버가 내려받는 것.

## 4. A와 B 비교

| 기준 | A. Picker에서 파일 직접 선택 | B. 폴더 연결 후 앱이 내부 탐색 |
|---|---|---|
| 권한 | `drive.file`. non-sensitive라 일반 검증만 받으면 된다. | `drive.readonly`. restricted다. |
| Google 심사 | 간단한 앱 검증만 필요하다. | 제한 범위 검증을 받아야 한다. 서버에 파일을 저장하므로 연 1회 외부 보안 평가(CASA)도 받아야 한다. 수 주가 걸리고 비용이 든다. 검증 전에는 경고 화면이 뜨고 시험 사용자 100명으로 제한된다. |
| 보안 | 사용자가 고른 파일만 접근한다. 토큰이 새도 피해 범위가 작다. | 사용자 Drive 전체를 읽을 수 있다. 토큰이 새면 피해가 매우 크다. |
| 구현 난이도 | 중간. Picker 연동, 짧은 수명 토큰 전달, 고른 파일 목록 관리가 필요하다. | 중간. 자체 탐색 화면은 쉽다. 하지만 심사와 보안 평가 준비가 훨씬 무겁다. |
| 사용자 편의 | 가져올 때 Picker 창을 한 번 거친다. 폴더 안이 Picker에서 바로 보이므로 큰 차이는 없다. | AI-WIKI 화면에서 바로 본다. 가장 편하다. |
| 자동 동기화 | 불가능하다. | 가능하다. 다만 별도 승인 대상이다. |

## 5. 최종 권장안: "폴더 기반 Picker" (A를 B처럼 보이게)

1. **[폴더 생성]**: 서버가 사용자 Drive에 `AI-WIKI` 폴더를 만들고 ID를 저장한다.
2. **[폴더 선택]**: 기존 폴더를 쓰고 싶으면 Picker에서 폴더를 골라 ID를 저장한다.
3. **[폴더 열기]**: 저장한 폴더에서 Picker를 연다.
   - `setParent`로 시작 위치를 정하고, 하위 폴더를 보이게 하고, 4개 형식만 보이게 하고, 여러 개를 고를 수 있게 한다.
   - 사용자는 폴더 안 모든 파일의 이름, 유형, 수정일을 Picker에서 보고 고른다.
4. **AI-WIKI 목록**: 고른 파일이 "Drive에서 선택한 파일" 표에 나온다. 이름, 유형, 수정일, 중복 여부를 함께 보여 준다.
   - PDF는 서버가 받아서 바로 미리보기로 전달한다. 사용자 토큰은 브라우저에 가지 않는다.
5. **[파일 가져오기]**: 고른 파일을 서버가 내려받아 Storage와 Library에 등록하고 결과를 보여 준다.
6. **[Drive에 올리기]** (선택): Picker 업로드 화면으로 AI-WIKI 폴더에 바로 올린다. 올린 파일은 곧바로 가져올 수 있다.

**지켜야 할 원칙**
- **Access token**: Picker를 열 때만 서버가 발급한다. 수명은 최대 1시간이고 메모리에만 둔다. 저장하지 않는다.
- **Refresh token과 Client Secret**: 서버에만 둔다. Refresh token은 AES-256-GCM으로 암호화해 `drive_connections`에 저장한다.
- **로그인과 Drive 분리**: 로그인(Supabase)과 Drive는 서로 다른 OAuth 클라이언트를 쓴다.
- **App ID**: Picker에 넣는 App ID와 서버 토큰의 OAuth 클라이언트가 같은 Cloud 프로젝트여야 한다. 그래야 Picker에서 준 파일 권한을 서버 토큰이 그대로 쓸 수 있다.

## 6. 실제 확인이 남은 것 (시험용 Google 계정, 승인 후)

| 순서 | 확인할 것 | 예상 결과 |
|---|---|---|
| ① | 폴더만 고른 뒤 `files.list`로 안을 조회 | 빈 목록 |
| ② | Picker에서 `setParent`로 연결 폴더를 열기 | 사용자 파일이 모두 보인다 |
| ③ | Picker로 고른 PDF를 서버 토큰으로 `files.get?alt=media` | 성공 |
| ④ | 앱이 만든 폴더에 Drive 웹에서 직접 넣은 파일 조회 | 보이지 않음 |

## 참고
- 공식 문서
  - DocsView: https://developers.google.com/workspace/drive/picker/reference/picker.docsview
  - Picker 개요: https://developers.google.com/workspace/drive/picker/guides/overview
  - Picker 예제: https://developers.google.com/workspace/drive/picker/guides/sample
  - 권한 등급: https://developers.google.com/workspace/drive/api/guides/api-specific-auth
  - 다운로드: https://developers.google.com/workspace/drive/api/guides/manage-downloads
  - 검색: https://developers.google.com/workspace/drive/api/guides/search-files
- 실측 사례 (비공식)
  - https://github.com/hualinh1012/personal-storage/issues/2
  - https://github.com/shitikanth/calibre-cloud/issues/156
